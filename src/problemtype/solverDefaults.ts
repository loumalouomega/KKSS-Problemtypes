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
import ast, difflib, importlib, json, os, re, sys
import KratosMultiphysics as KM

struct = "StructuralMechanicsApplication"
fluid = "FluidDynamicsApplication"
heat = "ConvectionDiffusionApplication"
water = "ShallowWaterApplication"
contact = "ContactStructuralMechanicsApplication"
fsi = "FSIApplication"
moving = "MeshMovingApplication"
# (application, solver_type in lower case without "_", variant) -> (application, module, class)
solvers = {
    (struct, "static", ""): (struct, "structural_mechanics_static_solver", "StaticMechanicalSolver"),
    (struct, "eigenvalue", ""): (struct, "structural_mechanics_eigensolver", "EigenSolver"),
    (struct, "dynamic", ""): (struct, "structural_mechanics_implicit_dynamic_solver", "ImplicitMechanicalSolver"),
    (struct, "dynamic", "explicit"): (struct, "structural_mechanics_explicit_dynamic_solver", "ExplicitMechanicalSolver"),
    (struct, "harmonicanalysis", ""): (struct, "structural_mechanics_harmonic_analysis_solver", "HarmonicAnalysisSolver"),
    (struct, "prebuckling", ""): (struct, "structural_mechanics_prebuckling_solver", "PrebucklingSolver"),
    (struct, "formfinding", ""): (struct, "structural_mechanics_formfinding_solver", "FormfindingMechanicalSolver"),
    (struct, "static", "contact_settings"): (contact, "contact_structural_mechanics_static_solver", "ContactStaticMechanicalSolver"),
    (struct, "dynamic", "contact_settings"): (contact, "contact_structural_mechanics_implicit_dynamic_solver", "ContactImplicitMechanicalSolver"),
    (struct, "static", "mpc_contact_settings"): (contact, "mpc_contact_structural_mechanics_static_solver", "MPCContactStaticSolver"),
    (struct, "dynamic", "mpc_contact_settings"): (contact, "mpc_contact_structural_mechanics_implicit_dynamic_solver", "MPCContactImplicitMechanicalSolver"),
    (heat, "stationary", ""): (heat, "convection_diffusion_stationary_solver", "ConvectionDiffusionStationarySolver"),
    (heat, "transient", ""): (heat, "convection_diffusion_transient_solver", "ConvectionDiffusionTransientSolver"),
    (heat, "thermallycoupled", ""): (heat, "coupled_fluid_thermal_solver", "CoupledFluidThermalSolver"),
    (heat, "thermomechanicallycoupled", ""): (heat, "coupled_structural_thermal_solver", "CoupledThermoMechanicalSolver"),
    (heat, "conjugateheattransfer", ""): (heat, "conjugate_heat_transfer_solver", "ConjugateHeatTransferSolver"),
    (fluid, "monolithic", ""): (fluid, "navier_stokes_monolithic_solver", "NavierStokesMonolithicSolver"),
    (fluid, "fractionalstep", ""): (fluid, "navier_stokes_solver_fractionalstep", "NavierStokesSolverFractionalStep"),
    (fluid, "embedded", ""): (fluid, "navier_stokes_embedded_solver", "NavierStokesEmbeddedMonolithicSolver"),
    (fluid, "twofluids", ""): (fluid, "navier_stokes_two_fluids_solver", "NavierStokesTwoFluidsSolver"),
    (fluid, "lowmach", ""): (fluid, "navier_stokes_low_mach_solver", "NavierStokesLowMachSolver"),
    (fluid, "compressibleexplicit", ""): (fluid, "navier_stokes_compressible_explicit_solver", "NavierStokesCompressibleExplicitSolver"),
    (fluid, "alefluid", ""): (moving, "ale_fluid_solver", "AleFluidSolver"),
    (fsi, "partitioned", ""): (fsi, "partitioned_fsi_base_solver", "PartitionedFSIBaseSolver"),
    (fsi, "partitionedembedded", ""): (fsi, "partitioned_embedded_fsi_base_solver", "PartitionedEmbeddedFSIBaseSolver"),
    (moving, "laplacian", ""): (moving, "mesh_solver_laplacian", "MeshSolverLaplacian"),
    (moving, "structuralsimilarity", ""): (moving, "mesh_solver_structural_similarity", "MeshSolverStructuralSimilarity"),
    (water, "stabilizedshallowwatersolver", ""): (water, "stabilized_shallow_water_solver", "StabilizedShallowWaterSolver"),
    (water, "boussinesqsolver", ""): (water, "boussinesq_solver", "BoussinesqSolver"),
    ("PoromechanicsApplication", "poromechanicsuplsolver", ""): ("PoromechanicsApplication", "poromechanics_U_Pl_solver", "UPlSolver"),
}
# Solvers a coupled solver creates from a section of its own settings.
nested = {
    "fluid_solver_settings": fluid, "thermal_solver_settings": heat, "structure_solver_settings": struct,
    "structural_solver_settings": struct, "mesh_solver_settings": moving, "mesh_motion_solver_settings": moving,
    "fluid_domain_solver_settings": heat, "solid_domain_solver_settings": None,
}
stages = {
    "structural_mechanics_analysis": struct,
    "fluid_dynamics_analysis": fluid,
    "convection_diffusion_analysis": heat,
    "fsi_analysis": fsi,
    "shallow_water_analysis": water,
    "poromechanics_analysis": "PoromechanicsApplication",
}
catalog = {}
def defaults(spec):
    if spec not in catalog:
        try:
            app, module, name = spec
            owner = importlib.import_module("KratosMultiphysics." + app + "." + module) if app else KM
            catalog[spec] = json.loads(getattr(owner, name).GetDefaultParameters().WriteJsonString())
        except Exception:
            catalog[spec] = None
    return catalog[spec]

# Most Python processes keep their defaults inside their constructor. Their
# source is read, never run: a key is reported only when the class validates its
# settings and neither its defaults nor any other text of its files names the key.
class Unknown(Exception):
    pass

trees = {}
def tree(module):
    """Syntax tree of an installed Kratos module, given below KratosMultiphysics."""
    if module not in trees:
        trees[module] = None
        if re.fullmatch(r"\w+(\.\w+)*", module):
            for root in KM.__path__:
                path = os.path.join(root, *module.split(".")) + ".py"
                if os.path.isfile(path):
                    with open(path, encoding="utf-8") as file:
                        trees[module] = ast.parse(file.read())
                    break
    return trees[module]

def imports(module):
    """Names a module gives to other Kratos modules and to what it takes from them."""
    names = {}
    for node in ast.walk(tree(module)):
        if isinstance(node, ast.Import):
            for item in node.names:
                if item.asname and item.name.startswith("KratosMultiphysics."):
                    names[item.asname] = (item.name[19:], None)
        elif isinstance(node, ast.ImportFrom) and node.module and node.module.split(".")[0] == "KratosMultiphysics":
            base = node.module[19:]
            for item in node.names:
                inner = (base + "." if base else "") + item.name
                names[item.asname or item.name] = (inner, None) if tree(inner) else (base, item.name)
    return names

def find_class(module, node):
    """The Python class an expression names, as (module, definition); None for a compiled one."""
    if isinstance(node, ast.Name):
        for item in tree(module).body:
            if isinstance(item, ast.ClassDef) and item.name == node.id:
                return module, item
        module, name = imports(module).get(node.id, (None, None))
    elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
        module, name = imports(module).get(node.value.id, (None, None))[0], node.attr
    else:
        return None
    if not module or not name or not tree(module):
        return None
    return find_class(module, ast.Name(id=name))

def chain(module, node, seen):
    """A class and the Python classes it derives from."""
    found = find_class(module, node)
    if not found or found[1] in [c for _, c in seen]:
        return seen
    seen.append(found)
    for base in found[1].bases:
        chain(found[0], base, seen)
    return seen

def called(node):
    return node.func.attr if isinstance(node.func, ast.Attribute) else node.func.id if isinstance(node.func, ast.Name) else ""

def literal(node):
    """The dictionary of a Parameters("...") call."""
    text = node.args[0] if len(node.args) == 1 else None
    if not isinstance(text, ast.Constant) or not isinstance(text.value, str):
        raise Unknown
    return json.loads(KM.Parameters(text.value).WriteJsonString())

def default_method(name, classes):
    """Defaults that the methods of this name return, the base classes' included."""
    found = []
    for _, owner in classes:
        for method in owner.body:
            if isinstance(method, ast.FunctionDef) and method.name == name:
                for node in ast.walk(method):
                    if isinstance(node, ast.Call) and called(node) == "Parameters":
                        found.append(literal(node))
                    elif isinstance(node, ast.Call) and "GetDefault" in called(node) and called(node) != name:
                        raise Unknown
                    elif isinstance(node, ast.Call) and called(node) == name and not re.match(r"super\(|self\.|cls\.", ast.unparse(node.func)):
                        if not find_class(_, getattr(node.func, "value", None)):
                            raise Unknown
    if not found:
        raise Unknown
    return found

def read_defaults(module, entry_names=("Factory", "Create")):
    """(defaults, every text the class can look for) of what a module's factory builds."""
    if not tree(module):
        raise Unknown
    factories = [f for f in tree(module).body if isinstance(f, ast.FunctionDef) and f.name in entry_names]
    classes = []
    for factory in factories:
        for node in ast.walk(factory):
            if isinstance(node, ast.Call):
                chain(module, node.func, classes)
    if not classes:
        raise Unknown
    found, texts = [], set()
    scopes = factories + [m for _, c in classes for m in c.body if isinstance(m, ast.FunctionDef)]
    for scope in scopes:
        for node in ast.walk(scope):
            if not isinstance(node, ast.Call) or called(node) not in ("ValidateAndAssignDefaults", "RecursivelyValidateAndAssignDefaults", "ValidateDefaults"):
                continue
            receiver = ast.unparse(node.func.value)
            if not re.fullmatch(r"(self\.)?\w*(settings|param)\w*", receiver, re.I) or not node.args:
                continue
            given = node.args[0]
            if isinstance(given, ast.Call) and called(given) == "Parameters":
                found.append(literal(given))
            elif isinstance(given, ast.Call) and "GetDefault" in called(given) and re.match(r"self\.|cls\.|super\(", ast.unparse(given.func)):
                found += default_method(called(given), classes)
            elif isinstance(given, ast.Name):
                values = [n.value for n in ast.walk(scope) if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == given.id for t in n.targets)]
                if not values:
                    raise Unknown
                for value in values:
                    if isinstance(value, ast.Call) and called(value) == "Parameters":
                        found.append(literal(value))
                    elif isinstance(value, ast.Call) and "GetDefault" in called(value) and re.match(r"self\.|cls\.|super\(", ast.unparse(value.func)):
                        found += default_method(called(value), classes)
                    else:
                        raise Unknown
            else:
                raise Unknown
    if not found:
        raise Unknown
    def keys(value):
        if isinstance(value, dict):
            for key, inner in value.items():
                texts.add(key)
                keys(inner)
        elif isinstance(value, list):
            for inner in value:
                keys(inner)
    for default in found:
        keys(default)
    for name in {module} | {m for m, _ in classes}:
        texts.update(n.value for n in ast.walk(tree(name)) if isinstance(n, ast.Constant) and isinstance(n.value, str))
    return found, texts

sources = {}
def from_source(module):
    if module not in sources:
        try:
            sources[module] = read_defaults(module)
        except (Unknown, SyntaxError, ValueError, RuntimeError, OSError, RecursionError):
            sources[module] = None
    return sources[module]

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
    def compare_source(path, values, module):
        read = from_source(module) if isinstance(values, dict) else None
        if not read:
            result["unchecked"].append(prefix + path)
            return
        result["checked"].append(prefix + path)
        defaults_read, texts = read
        names = list(dict.fromkeys(key for d in defaults_read for key in d))
        for key, value in values.items():
            field = filename + "." + path + "." + key
            if key not in texts:
                match = difflib.get_close_matches(key[:128], names, n=1, cutoff=0.75)
                hint = " Did you mean " + match[0] + "?" if match else ""
                result["warnings"].append(field + " is not a setting of the installed " + module.split(".")[-1] + "." + hint)
            elif len(defaults_read) == 1 and key in defaults_read[0] and value != defaults_read[0][key]:
                result["different"].append(field)
    def coordinator(path, values):
        """A CoSimulation solver with everything its settings name by "type"."""
        def one(path, values, folder):
            kind_name = values.get("type") if isinstance(values, dict) else None
            if not isinstance(kind_name, str):
                result["unchecked"].append(prefix + path)
                return
            module = kind_name if kind_name.startswith("KratosMultiphysics.") else "KratosMultiphysics.CoSimulationApplication." + folder + "." + kind_name
            module = module[19:]
            compare_source(path, values, module if tree(module) else module.replace(folder + "." + folder, folder))
        one(path, values, "coupled_solvers")
        for key, folder in (("convergence_accelerators",) * 2, ("convergence_criteria",) * 2, ("predictors",) * 2,
                            ("data_transfer_operators",) * 2, ("coupling_operations",) * 2, ("solvers", "solver_wrappers")):
            given = values.get(key, [])
            items = given.items() if isinstance(given, dict) else enumerate(given) if isinstance(given, list) else ()
            for name, item in items:
                below = path + "." + key + (f"[{name}]" if isinstance(name, int) else "." + name)
                if key == "solvers" and isinstance(item, dict) and "coupling_sequence" in item:
                    coordinator(below, item)
                else:
                    one(below, item, folder)
    settings = doc.get("solver_settings", {})
    stage = doc.get("analysis_stage")
    app = next((a for name, a in stages.items() if stage == "KratosMultiphysics." + a + "." + name), None)
    if stage == "kkss_buckling_analysis":
        app = struct
    # Never validate an MPI solver against its serial base.
    problem = doc.get("problem_data", {})
    serial = isinstance(problem, dict) and problem.get("parallel_type", "OpenMP") == "OpenMP"
    def solver(path, values, app):
        if not isinstance(values, dict):
            result["unchecked"].append(prefix + path)
            return
        # The wrappers choose other modules for these.
        variant = next((k for k in ("contact_settings", "mpc_contact_settings") if k in values), "")
        method = values.get("time_integration_method", "implicit")
        if method != "implicit" and str(values.get("solver_type", "")).lower() in ("dynamic", "transient"):
            variant += str(method)
        name = str(values.get("solver_type", "")).lower().replace("_", "")
        schema = defaults(solvers[app, name, variant]) if serial and (app, name, variant) in solvers else None
        if schema and app == struct:
            # MechanicalSolver converts these legacy switches before validation.
            schema = {"line_search": False, "block_builder": True, **schema}
        if schema and app == heat and name == "transient":
            schema = {"time_integration_method": "implicit", **schema}
        compare(path, values, schema)
        inner(path, values)
    def inner(path, values):
        for key, app in nested.items():
            if isinstance(values.get(key), dict) and values[key]:
                if app:
                    solver(path + "." + key, values[key], app)
                else:
                    inner(path + "." + key, values[key])
    if isinstance(settings, dict) and "type" in settings and not app:
        coordinator("solver_settings", settings)
    else:
        solver("solver_settings", settings, app)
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
                    schema = defaults(("", "", "VtkOutput"))
                elif module == "KratosMultiphysics." + fluid and name == "apply_slip_process":
                    schema = defaults((fluid, name, "ApplySlipProcess"))
                if schema or not re.fullmatch(r"KratosMultiphysics(\.\w+)*", str(module)) or not isinstance(name, str):
                    compare(path, entry.get("Parameters"), schema)
                else:
                    compare_source(path, entry.get("Parameters"), (module[19:] + "." if module[19:] else "") + name)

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
