import { asNum, validateDeclaration } from "../api";
import { MAIN_KRATOS_PY } from "../mainKratosTemplate";
import type { CaseState, GenContext, JsonObject, FieldSpec, ProblemtypeRuntime } from "../types";
import type { MdpaModel } from "../../parser/types";

const vectorized = { field: "strategy", equals: "vectorized" };
const classic = { field: "strategy", oneOf: ["monolithic", "fractional_step", "stokes"] };
function extendField(field: FieldSpec): FieldSpec[] {
  if (field.id === "strategy") {
    const options = [...(field.options ?? []), { value: "vectorized", label: "Vectorized CFD (GPU / OpenMP, RK4)" }];
    return [{ ...field, options }, ...vectorizedFields];
  }
  if (field.group === "linear" || ["considerPeriodic", "dynamicTau", "timeStepMode", "courantTarget", "minDeltaTime", "maxDeltaTime"].includes(field.id)) {
    return [{ ...field, visibleWhen: [classic, ...[field.visibleWhen ?? []].flat()] }];
  }
  return [field];
}

const vectorizedFields: FieldSpec[] = [
  { id: "cfdBackend", label: "Execution backend", type: "enum", default: "gpu", group: "formulation",
    options: [{ value: "gpu", label: "GPU (CuPy)" }, { value: "OpenMP", label: "CPU (OpenMP)" }],
    help: "Requires Kratos VectorizedCFDStage and SciPy. GPU also requires CuPy, PyAMG and a CUDA device." },
  { id: "cfdPrecision", label: "Precision", type: "enum", default: "float32", group: "formulation",
    options: [{ value: "float32", label: "Single (float32)" }, { value: "float64", label: "Double (float64)" }] },
  { id: "maxCfl", label: "Maximum CFL number", type: "number", default: 0.5, min: 0, group: "time" },
  { id: "maxFourier", label: "Maximum Fourier number", type: "number", default: 0.5, min: 0, group: "time" },
  { id: "cfdTolerance", label: "Pressure tolerance", type: "number", default: 1e-6, min: 0, group: "convergence" },
  { id: "cfdIterations", label: "Pressure iterations", type: "int", default: 200, min: 1, group: "convergence" },
];
for (const field of vectorizedFields) field.visibleWhen = vectorized;

export function checkVectorized(ctx: GenContext, state: CaseState, mesh: MdpaModel) {
  const { values: v, domainSize: d, materials } = ctx;
  const errors: string[] = [];
  if (state.parallel || state.restart || state.stages?.length) errors.push("Vectorized CFD does not support MPI, restart or multiple stages. Use a fresh GPU or OpenMP run.");
  if (!["gpu", "OpenMP"].includes(String(v.cfdBackend)) || !["float32", "float64"].includes(String(v.cfdPrecision)))
    errors.push("Choose GPU or OpenMP with float32 or float64 for vectorized CFD.");
  for (const key of ["timeStep", "maxCfl", "maxFourier", "cfdTolerance", "cfdIterations"]) {
    if (!(asNum(v[key], 0) > 0) || (key === "cfdIterations" && !Number.isInteger(v[key])))
      errors.push(`Vectorized CFD requires a positive ${key}.`);
  }
  if (materials.length !== 1 || materials[0].lawId !== `newtonian_${d}d`)
    errors.push("Assign one constant Newtonian fluid for vectorized CFD (property 1).");
  else if (["DENSITY", "DYNAMIC_VISCOSITY"].some(key => asNum(materials[0].values[key] ?? 1, 0) <= 0))
    errors.push("Vectorized CFD requires positive density and dynamic viscosity.");
  if (asNum(v.endTime, 0) <= asNum(v.startTime, 0)) errors.push("Vectorized CFD end time must follow the start time.");
  const supported = new Set(["parts", "inlet", "outlet", "noSlip", "slip", "initialVelocity", "initialPressure", "velocityConstraints", "pressureConstraints"]);
  for (const a of ctx.assignments) {
    if (!supported.has(a.conditionId)) errors.push(`Vectorized CFD does not support ${a.conditionId} on ${a.smpPath}.`);
  }
  const blocks = mesh.blocks.filter(b => b.count > 0);
  if (!blocks.some(b => b.kind === "Elements") || blocks.some(b =>
    b.kind === "Geometries" || b.stride !== (b.kind === "Elements" ? d + 1 : d)))
    errors.push("Vectorized CFD needs linear triangle elements and line conditions in 2D or tetrahedra and triangular conditions in 3D.");
  return errors;
}

function vectorizedSettings(ctx: GenContext): JsonObject {
  const v = ctx.values;
  return {
    model_part_name: ctx.modelPartName, domain_size: ctx.domainSize,
    material_import_settings: { materials_filename: ctx.materialsFileName },
    compute_reactions: v.computeReactions === true,
    weak_compressibility: false,
    time_scheme: "RK4",
    time_stepping: { time_step: Number(v.timeStep), max_cfl_number: Number(v.maxCfl), max_fourier_number: Number(v.maxFourier) },
    linear_solver_settings: { tolerance: Number(v.cfdTolerance), max_iteration: Number(v.cfdIterations) },
  };
}

function configureVectorized(pp: JsonObject, ctx: GenContext) {
  pp.analysis_stage = "KratosMultiphysics.FluidDynamicsApplication.vectorized_cfd_stage";
  Object.assign(pp.problem_data as JsonObject, { parallel_type: ctx.values.cfdBackend, precision: ctx.values.cfdPrecision });
  pp.modelers = [{
    name: "Modelers.KratosMultiphysics.ImportMDPAModeler",
    parameters: { input_filename: ctx.mdpaStem, model_part_name: ctx.modelPartName },
  }];
  const processes = pp.processes as JsonObject;
  processes.boundary_conditions_process_list = processes.constraints_process_list;
  delete processes.constraints_process_list;
}

// The upstream stage iterates ModelPart.Geometries. KKSS writes typed
// Elements and Conditions, which must also remain available for VTK and BCs.
export const vectorizedDriver = MAIN_KRATOS_PY.replace(
  "    analysis_stage_module = importlib.import_module(analysis_stage_module_name)\n    analysis_stage_class = getattr(analysis_stage_module, analysis_stage_class_name)",
  String.raw`    try:
        from KratosMultiphysics.FluidDynamicsApplication.vectorized_cfd_stage import VectorizedCFDStage
        KratosMultiphysics.TensorAdaptors.GeometriesTensorAdaptor.DatumType.Normals
    except (ImportError, AttributeError) as error:
        raise RuntimeError("Vectorized CFD requires a matching Kratos core and FluidDynamicsApplication with VectorizedCFDStage (Kratos #14412), NumPy and SciPy.") from error
    if parameters["problem_data"]["parallel_type"].GetString() == "gpu":
        try:
            import cupy
            import pyamg
            if cupy.cuda.runtime.getDeviceCount() < 1:
                raise RuntimeError("No CUDA device found")
        except Exception as error:
            raise RuntimeError("Vectorized CFD GPU requires CuPy, PyAMG and an accessible CUDA device. Select OpenMP to run on CPU.") from error

    class KKSSVectorizedCFDStage(VectorizedCFDStage):
        def ModifyInitialGeometry(self):
            super().ModifyInitialGeometry()
            part = self.GetComputingModelPart()
            # The vectorized stage sets STEP after VTK checks its controller.
            part.ProcessInfo[KratosMultiphysics.STEP] = 0
            part.ProcessInfo[KratosMultiphysics.TIME] = self.project_parameters["problem_data"]["start_time"].GetDouble()
            dim = part.ProcessInfo[KratosMultiphysics.DOMAIN_SIZE]
            if part.NumberOfGeometries() or not part.NumberOfElements():
                raise RuntimeError("Vectorized CFD expects a KKSS element mesh without separate geometry blocks.")
            geometry_id = 0
            for entities, name, size in (
                (part.Elements, "Triangle2D3" if dim == 2 else "Tetrahedra3D4", dim + 1),
                (part.Conditions, "Line2D2" if dim == 2 else "Triangle3D3", dim),
            ):
                for entity in entities:
                    ids = [node.Id for node in entity.GetNodes()]
                    if len(ids) != size:
                        raise RuntimeError(f"Expected {name} connectivity for entity {entity.Id}")
                    geometry_id += 1
                    part.CreateNewGeometry(name, geometry_id, ids)

    analysis_stage_class = KKSSVectorizedCFDStage`
);

export function withVectorizedCfd(base: ProblemtypeRuntime): ProblemtypeRuntime {
  const decl = {
    ...base.decl,
    sections: base.decl.sections.map(section => ({ ...section, fields: section.fields.flatMap(extendField) })),
  };
  const errors = validateDeclaration(decl);
  if (errors.length) throw Error(errors.join("\n"));
  return {
    ...base,
    decl,
    solverSettings: async (v, ctx) => v.strategy === "vectorized" ? vectorizedSettings(ctx) : base.solverSettings(v, ctx),
    postProcess: async (pp, ctx) => {
      if (ctx.values.strategy === "vectorized") configureVectorized(pp, ctx);
      return base.postProcess(pp, ctx);
    },
  };
}
