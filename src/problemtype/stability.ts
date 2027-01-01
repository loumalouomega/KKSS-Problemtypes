// Stability analyses of the structural problemtype: the load factor at which a
// loaded part buckles, and the natural frequencies of a part under load. Both
// need the stiffness of the deformed, stressed shape, so they share one list of
// element formulations whose tangent was checked against Euler's load and the
// frequencies of a prestressed beam (scripts/verify-structural, items 120 and 154).

import { isFieldSourceValue } from "./fieldSource";
import { rampDocumentLoads } from "./loadSteps";
import { BUCKLING_PY } from "./stabilityPy";
import type { CaseState, FieldSpec, GenContext, JsonObject, JsonValue, SectionSpec, StageState, VisibleRule } from "./types";

export const BUCKLING = "buckling";
export const EIGEN_PRELOAD = "eigenPreload";
export const BUCKLING_MODULE = "kkss_buckling_analysis";
export const BUCKLING_RESULTS = "kkss-buckling-v1.json";
export const PRELOAD_RESULTS = "kkss-frequencies-v1.json";
export const UNLOADED_STAGE = "unloaded";
export const PRELOAD_STAGE = "preload";
export const LOADED_STAGE = "loaded";

/** What a load factor means, stated with every result. */
export const BUCKLING_SCOPE =
  "The factor multiplies every load of the case, self weight included. Imperfections and yielding are not included, so a real part can buckle earlier.";

/** Formulations whose tangent follows the load, by space dimension. */
const GEOMETRIC_FORMULATIONS: Record<2 | 3, readonly string[]> = {
  2: ["TotalLagrangianElement", "CrBeamElement"],
  3: [
    "TotalLagrangianElement",
    "CrBeamElement",
    "ShellThinElementCorotational",
    "MITCThickShellCorotationalElement",
    "CSDSG3ThickShellCorotationalElement",
  ],
};

const LINEAR_LAWS = new Set(["linear_elastic_3d", "linear_elastic_plane_strain", "linear_elastic_plane_stress", "beam_2d", "beam_3d", "shell"]);

/** Conditions no stability analysis can take, with the reason. */
const UNSUPPORTED: Record<string, string> = {
  movingLoad: "a moving load has no single position",
  imaginaryPointLoad: "an imaginary load belongs to a harmonic analysis",
  baseExcitation: "a base excitation belongs to a harmonic analysis",
  temperature: "thermal loads are not verified here",
};
/** Constraint equations are not part of the reduced system both analyses solve. */
const CONSTRAINT_EQUATIONS = new Set(["rigidLink", "cyclicLink", "keepFlat", "rollerXY"]);
/** Listed with the loads but part of the structure: they stay in the unloaded stage. */
const STRUCTURE_LOADS = new Set(["spring", "pointMass"]);

const isStructural = (id: string): boolean => id.replace(/_py$/, "") === "structural";
const flag = (v: JsonValue | undefined): boolean => v === true;

export function isBuckling(problemtypeId: string, values: Record<string, JsonValue>): boolean {
  return isStructural(problemtypeId) && values.solverType === BUCKLING;
}

/** True for a single-stage eigenvalue case that asks for the effect of its loads. */
export function hasEigenPreload(problemtypeId: string, values: Record<string, JsonValue>): boolean {
  return isStructural(problemtypeId) && values.solverType === "eigen_value" && flag(values[EIGEN_PRELOAD]);
}

const PLANAR_BEAM = "CrBeamElement";

/**
 * True for a flat beam frame in a stability analysis. Its case mesh uses the 3D
 * beam, held in the plane of the model.
 *
 * Kratos's 2D one has the right forces but a wrong stiffness: it adds the axial
 * force N to the sideways stiffness where N divided by the element's length
 * belongs (10.4.3, compared with the derivative of its own forces). A clamped
 * column of 16 elements then buckled at 16 times Euler's load.
 */
export function usesPlanarBeams(problemtypeId: string, values: Record<string, JsonValue>, domainSize: number): boolean {
  return domainSize === 2 && values.elementBase === PLANAR_BEAM && (isBuckling(problemtypeId, values) || hasEigenPreload(problemtypeId, values));
}

/** Gives a planar beam the section values the 3D element reads; the held directions never use them. */
export function completePlanarSection(variables: JsonObject): void {
  for (const key of ["I22", "TORSIONAL_INERTIA"]) variables[key] ??= variables.I33;
}

/** Holds every node in the plane of the model. */
function holdInPlane(document: JsonObject, modelPart: string): JsonObject {
  const hold = (variable: string, constrained: boolean[]): JsonObject => ({
    python_module: "assign_vector_variable_process",
    kratos_module: "KratosMultiphysics",
    process_name: "AssignVectorVariableProcess",
    Parameters: { model_part_name: modelPart, variable_name: variable, interval: [0, "End"], constrained, value: constrained.map((c) => (c ? 0 : null)) },
  });
  const processes = (document.processes ?? {}) as Record<string, JsonValue>;
  const constraints = (processes.constraints_process_list ?? []) as JsonObject[];
  return {
    ...document,
    processes: {
      ...processes,
      constraints_process_list: [...constraints, hold("DISPLACEMENT", [false, false, true]), hold("ROTATION", [true, true, false])],
    },
  };
}

const ENERGY_FIELD: FieldSpec = {
  id: "energyBalance",
  label: "Record the energy balance",
  type: "bool",
  default: false,
  group: "dynamic",
  visibleWhen: { field: "solverType", equals: "dynamic" },
  help: "Write the moving, stored, put in and lost energy at every step. Their total must not change, so its drift shows whether the time step is small enough. Takes extra time.",
};

/**
 * The structural problem section with the stability analyses added. The coupled,
 * reduced-order and optimization types keep the section without them.
 */
export function withStabilityAnalyses(section: SectionSpec): SectionSpec {
  const eigen: VisibleRule = { field: "solverType", equals: "eigen_value" };
  const timed: VisibleRule = { field: "solverType", oneOf: ["static", "dynamic", "eigen_value", "harmonic_analysis"] };
  const fields = section.fields.flatMap((f): FieldSpec[] => {
    if (f.id === "solverType") {
      const options = (f.options ?? []).flatMap((o) => (o.value === "eigen_value" ? [o, { value: BUCKLING, label: "Buckling" }] : [o]));
      return [{ ...f, options, help: "Buckling finds how many times the loads can grow before the part becomes unstable." }];
    }
    if (["startTime", "timeStep", "endTime"].includes(f.id)) return [{ ...f, visibleWhen: timed }];
    if (f.id === "rayleighBeta") return [f, ENERGY_FIELD];
    if (f.id === "eigenCount") {
      return [
        {
          id: EIGEN_PRELOAD,
          label: "Include the effect of the loads",
          type: "bool",
          default: false,
          group: "eigen",
          visibleWhen: eigen,
          help: "Solve the loads first and take the frequencies of the loaded part: tension raises them, compression lowers them. The frequencies without load are listed beside them. Needs a large displacement formulation.",
        },
        { ...f, visibleWhen: { field: "solverType", oneOf: ["eigen_value", BUCKLING] } },
      ];
    }
    return [f];
  });
  return { ...section, fields };
}

/** Reasons a buckling or loaded-frequency case cannot be generated (empty = it can). */
export function stabilityProblems(ctx: GenContext, state: CaseState): string[] {
  const buckling = isBuckling(ctx.problemtypeId ?? "structural", ctx.values);
  const what = buckling ? "Buckling" : "Frequencies under load";
  const out: string[] = [];
  const base = String(ctx.values.elementBase);
  const allowed = GEOMETRIC_FORMULATIONS[ctx.domainSize === 2 ? 2 : 3];
  if (!allowed.includes(base)) {
    out.push(`${what}: the "${base}" formulation does not follow the load in ${ctx.domainSize}D. Pick one of ${allowed.join(", ")}.`);
  }
  for (const m of state.materials) {
    if (!LINEAR_LAWS.has(m.lawId)) out.push(`${what} on "${m.smpPath}": use a linear elastic material (this one is "${m.lawId}").`);
  }
  if ((state.stages?.length ?? 0) > 0) out.push(`${what} is a single analysis and takes no stages.`);
  if (state.contact && state.contact.pairs.length > 0) out.push(`${what} has no contact solver.`);
  if (state.parallel) out.push(`${what} has no distributed strategy; turn the MPI variant off.`);
  if (state.restart?.save || state.restart?.from) out.push(`${what} cannot use the restart options.`);
  let loaded = false;
  for (const a of ctx.assignments) {
    const reason = UNSUPPORTED[a.conditionId];
    if (reason) out.push(`${what} cannot take "${a.conditionId}" on "${a.smpPath}": ${reason}.`);
    if (CONSTRAINT_EQUATIONS.has(a.conditionId)) {
      out.push(`${what} cannot take "${a.conditionId}" on "${a.smpPath}": constraint equations are not part of the reduced system.`);
    }
    if (isLoad(ctx, a.conditionId) || movesSupport(a.conditionId, a.values.value)) loaded = true;
  }
  if (!loaded) out.push(`${what} needs at least one load.`);
  return out;
}

/** A prescribed movement loads the part as much as a force does. */
const movesSupport = (conditionId: string, value: JsonValue | undefined): boolean =>
  ["displacement", "rotation"].includes(conditionId) && (isFieldSourceValue(value) || (Array.isArray(value) && value.some((v) => v !== 0 && v !== null)));

function isLoad(ctx: GenContext, conditionId: string): boolean {
  return (ctx.loadConditionIds ?? []).includes(conditionId) && !STRUCTURE_LOADS.has(conditionId);
}

/** Loads with a history of their own have no single factor; an interval ends in the clock's units. */
function refuseTimed(document: JsonObject, left: readonly string[], why: string): void {
  const timed = new Set(left);
  const processes = (document.processes ?? {}) as Record<string, JsonValue>;
  for (const list of ["loads_process_list", "constraints_process_list"]) {
    for (const entry of (processes[list] ?? []) as JsonObject[]) {
      const p = (entry.Parameters ?? {}) as JsonObject;
      if (Array.isArray(p.interval) && (p.interval[0] !== 0 || p.interval[1] !== "End")) {
        timed.add(`${String(p.variable_name)} on ${String(p.model_part_name)}`);
      }
    }
  }
  if (timed.size > 0) throw new Error(`${why}, so no case files were written: ${[...timed].join(", ")} depends on time or on a table.`);
}

/**
 * Settings both analyses find equilibrium with. The displacement criterion ends
 * the iteration where the loads are too small for the residual one to be met, and
 * the elimination builder keeps the stiffness free of rows for the supports.
 */
function equilibriumSettings(settings: JsonObject, timeStep: number): JsonObject {
  const solver = { ...settings };
  for (const key of ["line_search", "use_old_stiffness_in_first_iteration"]) delete solver[key];
  return {
    ...solver,
    solver_type: "Static",
    analysis_type: "non_linear",
    time_stepping: { time_step: timeStep },
    convergence_criterion: "or_criterion",
    residual_relative_tolerance: 1e-6,
    residual_absolute_tolerance: 1e-9,
    displacement_relative_tolerance: 1e-7,
    displacement_absolute_tolerance: 1e-14,
    max_iteration: 30,
    linear_solver_settings: { solver_type: "LinearSolversApplication.sparse_lu" },
    builder_and_solver_settings: { use_block_builder: false },
    multi_point_constraints_used: false,
  };
}

/**
 * Turns the static document the structural hook writes for an unknown analysis
 * into the buckling one: the clock becomes the load factor, every load rises
 * with it, and the stage in BUCKLING_PY drives the solver.
 */
export function applyBuckling(document: JsonObject, ctx: GenContext): JsonObject {
  if (usesPlanarBeams(ctx.problemtypeId ?? "structural", ctx.values, ctx.domainSize)) document = holdInPlane(document, ctx.modelPartName);
  const { document: ramped, left } = rampDocumentLoads(document, "t", { functions: true });
  refuseTimed(document, left, "Buckling multiplies every load by one factor");
  const out: JsonObject = {
    ...ramped,
    analysis_stage: BUCKLING_MODULE,
    problem_data: { ...(ramped.problem_data as JsonObject), start_time: 0, end_time: 1 },
    solver_settings: equilibriumSettings(ramped.solver_settings as JsonObject, 1),
    kkss_buckling: {
      modes: Math.max(1, Math.round(typeof ctx.values.eigenCount === "number" ? ctx.values.eigenCount : 5)),
      results_file: BUCKLING_RESULTS,
      scope: BUCKLING_SCOPE,
      postprocess: { model_part_name: ctx.modelPartName, result_file_name: ctx.mdpaStem, animation_steps: 20, file_format: "gid", label_type: "load_multiplier" },
    },
  };
  delete out.output_processes;
  return out;
}

export function bucklingFiles(): { name: string; content: string }[] {
  return [{ name: `${BUCKLING_MODULE}.py`, content: BUCKLING_PY }];
}

/**
 * The three stages of a loaded-frequency case, on one shared model part: the
 * frequencies without the loads, the static solution, and the frequencies again,
 * now read from the stiffness of the loaded shape.
 */
export function preloadStages(decl: { conditions: readonly { id: string; category?: string }[] }): StageState[] {
  const unloaded = decl.conditions.filter((c) => c.category !== "loads" || STRUCTURE_LOADS.has(c.id)).map((c) => c.id);
  return [
    { label: UNLOADED_STAGE, solverType: "eigen_value", activeConditions: unloaded },
    { label: PRELOAD_STAGE, solverType: "static", analysisType: "non_linear" },
    { label: LOADED_STAGE, solverType: "eigen_value" },
  ];
}

/** Load steps of the static stage. */
const PRELOAD_STEPS = 10;

/** Fits one stage's document to its place among the three. */
export function preloadStageDocument(document: JsonObject, label: string, ctx: GenContext): JsonObject {
  if (usesPlanarBeams(ctx.problemtypeId ?? "structural", ctx.values, ctx.domainSize)) document = holdInPlane(document, ctx.modelPartName);
  const settings = document.solver_settings as JsonObject;
  if (label === PRELOAD_STAGE) {
    const { document: ramped, left } = rampDocumentLoads(document, "t", { functions: true });
    refuseTimed(document, left, "The loads rise together before the frequencies are taken");
    const step = 1 / PRELOAD_STEPS;
    return {
      ...ramped,
      // One step early, so the first solved state is the unloaded one the
      // stability check compares with; half a step short, as for load steps.
      problem_data: { ...(ramped.problem_data as JsonObject), start_time: -step, end_time: 1 - step / 2 },
      solver_settings: equilibriumSettings(settings, step),
    };
  }
  const out = JSON.parse(JSON.stringify(document)) as JsonObject;
  out.problem_data = { ...(out.problem_data as JsonObject), start_time: 0, end_time: 1 };
  out.solver_settings = { ...(out.solver_settings as JsonObject), time_stepping: { time_step: 1 } };
  const lists = (out.processes ?? {}) as Record<string, JsonValue>;
  for (const entry of Object.values(lists).flatMap((l) => (Array.isArray(l) ? (l as JsonObject[]) : []))) {
    if (entry.python_module === "postprocess_eigenvalues_process") {
      (entry.Parameters as JsonObject).folder_name = label === LOADED_STAGE ? "EigenResults" : "EigenResults_unloaded";
    }
  }
  return out;
}

/**
 * Python the multi-stage wrapper runs after a stage has solved a step: it keeps
 * the frequencies of both eigenvalue stages, and refuses a part its loads have
 * buckled, whose lowest squared frequency is negative.
 */
export const PRELOAD_CHECK_PY = `
    def _kkss_after_solve(self, solver_result):
        import ${BUCKLING_MODULE} as stability
        import KratosMultiphysics.StructuralMechanicsApplication as KSM
        if self._kkss_stage == ${JSON.stringify(PRELOAD_STAGE)}:
            if solver_result is False:
                raise RuntimeError("No equilibrium was found under %.3g of the loads, so the frequencies under load are not known. Run a Buckling analysis to see how much the part carries." % self.time)
            if self.time < 0.05:
                self._kkss_unloaded = stability.tangent(self)
            elif self.time > 0.95 and stability.lost_stability(self._kkss_unloaded, stability.tangent(self)):
                raise RuntimeError("The loads are above the buckling load, so the loaded part has no natural frequencies. Run a Buckling analysis for the load factor.")
            return
        values = [float(v) for v in self._GetSolver().GetComputingModelPart().ProcessInfo[KSM.EIGENVALUE_VECTOR]]
        if not values or any(not math.isfinite(v) for v in values):
            raise RuntimeError("The eigenvalue solver found no frequencies.")
        if self._kkss_stage == ${JSON.stringify(LOADED_STAGE)} and min(values) <= 0:
            raise RuntimeError("The eigenvalue solver returned a negative squared frequency for the loaded part.")
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ${JSON.stringify(PRELOAD_RESULTS)})
        record = {"version": 1, "unit": "Hz", "unloaded": [], "loaded": []}
        if self._kkss_stage == ${JSON.stringify(LOADED_STAGE)}:
            with open(path, "r", encoding="utf-8") as handle:
                record = json.load(handle)
        record[self._kkss_stage] = [math.sqrt(max(v, 0.0)) / (2 * math.pi) for v in values]
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(record, handle, indent=2, allow_nan=False)
        if self._kkss_stage == ${JSON.stringify(LOADED_STAGE)}:
            print("Natural frequencies [Hz], lowest first: a mode can change place under load")
            print("  number   without load     under load")
            for number, (before, after) in enumerate(zip(record["unloaded"], record["loaded"]), 1):
                print("  %6d %14.6g %14.6g" % (number, before, after))
            sys.stdout.flush()
`;

export interface BucklingResults {
  status: "ok" | "no_result" | "running";
  factors: number[];
  reason?: string;
  scope: string;
}
export interface LoadedFrequencies {
  unit: "Hz";
  unloaded: number[];
  loaded: number[];
}

const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : []);
const record = (text: string): Record<string, unknown> | undefined => {
  try {
    const v = JSON.parse(text) as unknown;
    return typeof v === "object" && v !== null && (v as { version?: unknown }).version === 1 ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** Reads the results file of a buckling run. Factors are returned only with status "ok". */
export function parseBucklingResults(text: string): BucklingResults | undefined {
  const r = record(text);
  if (!r) return undefined;
  const factors = numbers(r.factors);
  const ok = r.status === "ok" && factors.length > 0;
  return {
    status: ok ? "ok" : r.status === "running" ? "running" : "no_result",
    factors: ok ? factors : [],
    ...(typeof r.reason === "string" ? { reason: r.reason } : {}),
    scope: BUCKLING_SCOPE,
  };
}

/** Reads the frequencies of a part with and without its loads; undefined until both are known. */
export function parseLoadedFrequencies(text: string): LoadedFrequencies | undefined {
  const r = record(text);
  if (!r) return undefined;
  const unloaded = numbers(r.unloaded);
  const loaded = numbers(r.loaded);
  return unloaded.length > 0 && loaded.length > 0 ? { unit: "Hz", unloaded, loaded } : undefined;
}
