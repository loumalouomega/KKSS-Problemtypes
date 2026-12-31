import { execFile } from "node:child_process";

export interface DefaultsReport {
  version?: string;
  checked: string[];
  unchecked: string[];
  different: string[];
  warnings: string[];
}

const marker = "KKSS_DEFAULTS ";

function validReport(value: DefaultsReport): boolean {
  return typeof value?.version === "string" &&
    [value.checked, value.unchecked, value.different, value.warnings].every(
      list => Array.isArray(list) && list.every(item => typeof item === "string")
    );
}

// Case data goes over stdin. Never import an analysis stage or process named
// by the document. Only these installed Kratos classes may be queried.
const script = String.raw`
import difflib, importlib, json, sys
import KratosMultiphysics as KM

struct = "StructuralMechanicsApplication"
fluid = "FluidDynamicsApplication"
heat = "ConvectionDiffusionApplication"
water = "ShallowWaterApplication"
solvers = {
    (struct, "static"): ("structural_mechanics_static_solver", "StaticMechanicalSolver"),
    (struct, "eigen_value"): ("structural_mechanics_eigensolver", "EigenSolver"),
    (struct, "dynamic"): ("structural_mechanics_implicit_dynamic_solver", "ImplicitMechanicalSolver"),
    (struct, "explicit"): ("structural_mechanics_explicit_dynamic_solver", "ExplicitMechanicalSolver"),
    (heat, "stationary"): ("convection_diffusion_stationary_solver", "ConvectionDiffusionStationarySolver"),
    (heat, "transient"): ("convection_diffusion_transient_solver", "ConvectionDiffusionTransientSolver"),
    (fluid, "monolithic"): ("navier_stokes_monolithic_solver", "NavierStokesMonolithicSolver"),
    (fluid, "embedded"): ("navier_stokes_embedded_solver", "NavierStokesEmbeddedMonolithicSolver"),
    (fluid, "twofluids"): ("navier_stokes_two_fluids_solver", "NavierStokesTwoFluidsSolver"),
    (fluid, "low_mach"): ("navier_stokes_low_mach_solver", "NavierStokesLowMachSolver"),
    (fluid, "compressibleexplicit"): ("navier_stokes_compressible_explicit_solver", "NavierStokesCompressibleExplicitSolver"),
    (water, "stabilized_shallow_water_solver"): ("stabilized_shallow_water_solver", "StabilizedShallowWaterSolver"),
    (water, "boussinesq_solver"): ("boussinesq_solver", "BoussinesqSolver"),
    ("PoromechanicsApplication", "poromechanics_u_pl_solver"): ("poromechanics_U_Pl_solver", "UPlSolver"),
}
stages = {
    "structural_mechanics_analysis": struct,
    "fluid_dynamics_analysis": fluid,
    "convection_diffusion_analysis": heat,
    "shallow_water_analysis": water,
    "poromechanics_analysis": "PoromechanicsApplication",
}
catalog = {}
def defaults(app, spec):
    if not spec:
        return None
    if spec not in catalog:
        try:
            module, name = spec
            owner = importlib.import_module("KratosMultiphysics." + app + "." + module) if app else KM
            catalog[spec] = json.loads(getattr(owner, name).GetDefaultParameters().WriteJsonString())
        except Exception:
            catalog[spec] = None
    return catalog[spec]

def kind(value):
    return {str:"string", int:"number", float:"number", bool:"boolean",
            list:"array", dict:"object", type(None):"null"}[type(value)]

def inspect(doc, filename, result):
    prefix = "" if filename == "ProjectParameters.json" else filename + "."
    def compare(path, values, schema):
        if not isinstance(values, dict) or not isinstance(schema, dict) or not schema:
            result["unchecked"].append(prefix + path)
            return
        result["checked"].append(prefix + path)
        for key, value in values.items():
            field = filename + "." + path + "." + key
            if key not in schema:
                match = difflib.get_close_matches(key[:128], schema, n=1, cutoff=0.75)
                hint = " Did you mean " + match[0] + "?" if match else ""
                result["warnings"].append(field + " is absent from the installed defaults." + hint)
            elif kind(value) != kind(schema[key]):
                result["warnings"].append(field + " expects " + kind(schema[key]) + ", got " + kind(value) + ".")
            elif value != schema[key]:
                result["different"].append(field)
    settings = doc.get("solver_settings", {})
    stage = doc.get("analysis_stage")
    app = next((a for name, a in stages.items() if stage == "KratosMultiphysics." + a + "." + name), None)
    solver = str(settings.get("solver_type", "")).lower() if isinstance(settings, dict) else ""
    if stage == "kkss_buckling_analysis":
        app = struct
    if app == struct and solver == "dynamic" and settings.get("time_integration_method") == "explicit":
        solver = "explicit"
    # The structural wrapper switches modules for contact. Never validate
    # a specialized or MPI solver against the corresponding serial base.
    problem = doc.get("problem_data", {})
    serial = isinstance(problem, dict) and problem.get("parallel_type", "OpenMP") == "OpenMP"
    special = isinstance(settings, dict) and ("contact_settings" in settings or "mpc_contact_settings" in settings)
    schema = defaults(app, solvers.get((app, solver))) if serial and not special else None
    if schema and app == struct:
        # MechanicalSolver converts these legacy switches before validation.
        schema = {"line_search": False, "block_builder": True, **schema}
    compare("solver_settings", settings, schema)
    if serial and app == fluid and solver == "ale_fluid":
        inner = settings.get("fluid_solver_settings")
        inner_type = str(inner.get("solver_type", "")).lower() if isinstance(inner, dict) else ""
        compare("solver_settings.fluid_solver_settings", inner, defaults(fluid, solvers.get((fluid, inner_type))))
    for group in ("processes", "output_processes"):
        lists = doc.get(group, {})
        if not isinstance(lists, dict):
            result["unchecked"].append(prefix + group)
            continue
        for category, entries in lists.items():
            if not isinstance(entries, list):
                result["unchecked"].append(prefix + group + "." + category)
                continue
            for i, entry in enumerate(entries):
                path = f"{group}.{category}[{i}].Parameters"
                if not isinstance(entry, dict):
                    result["unchecked"].append(prefix + path)
                    continue
                schema = None
                module, name = entry.get("kratos_module"), entry.get("python_module")
                if module == "KratosMultiphysics" and name == "vtk_output_process":
                    schema = defaults(None, ("", "VtkOutput"))
                elif module == "KratosMultiphysics." + fluid and name == "apply_slip_process":
                    schema = defaults(fluid, (name, "ApplySlipProcess"))
                compare(path, entry.get("Parameters"), schema)

result = dict(version=KM.Kernel.Version(), checked=[], unchecked=[], different=[], warnings=[])
for document in json.load(sys.stdin.buffer):
    try:
        data = json.loads(document["content"])
    except ValueError:
        data = None
    if isinstance(data, dict):
        inspect(data, document["name"], result)
    else:
        result["unchecked"].append(document["name"])
print("\nKKSS_DEFAULTS " + json.dumps(result))
`;

export function checkSolverDefaults(
  python: string,
  envDelta: Record<string, string>,
  parameters?: string | readonly { name: string; content: string }[]
): Promise<DefaultsReport> {
  const documents = typeof parameters === "string" ? [{ name: "ProjectParameters.json", content: parameters }] : parameters;
  const unchecked = documents?.length ? documents.map(d => d.name) : ["ProjectParameters.json"];
  const skipped: DefaultsReport = { checked: [], unchecked, warnings: [], different: [] };
  if (!documents?.length || !python || python.includes("\0")) return Promise.resolve(skipped);
  return new Promise(resolve => {
    const child = execFile(python, ["-c", script], {
      env: { ...process.env, ...envDelta, PYTHONSAFEPATH: "1" }, timeout: 30000, windowsHide: true,
    }, (error, stdout) => {
      const line = stdout.split(/\r?\n/).find(s => s.startsWith(marker));
      if (error || !line) return resolve(skipped);
      try {
        const report = JSON.parse(line.slice(marker.length));
        resolve(validReport(report) ? report : skipped);
      } catch {
        resolve(skipped);
      }
    });
    child.stdin?.on("error", () => resolve(skipped));
    child.stdin?.end(JSON.stringify(documents));
  });
}
