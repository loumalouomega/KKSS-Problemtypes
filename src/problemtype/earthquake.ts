/**
 * Earthquake response of a structure from a response spectrum: the vibration modes
 * come from an eigenvalue run, and a stage beside the case reads the spectrum at
 * each period and combines the modes (`earthquakePy.ts`).
 */
import { parseTableText } from "./caseTables";
import { EARTHQUAKE_PY } from "./earthquakePy";
import { stepTableText } from "./stepTable";
import type { CaseState, FieldSpec, JsonObject, JsonValue, SectionSpec, VisibleRule } from "./types";

export const EARTHQUAKE = "response_spectrum";
export const EARTHQUAKE_MODULE = "kkss_earthquake_analysis";
export const EARTHQUAKE_RESULTS = "kkss-earthquake-v1.json";
/** Share of the mass the modes must hold in every direction (EN 1998-1, 4.3.3.3.1). */
export const EARTHQUAKE_MASS_SHARE = 0.9;
/** Set beside the values of an eigenvalue run that goes on to the peak response. */
export const PEAK_RESPONSE = "peakResponse";

/** What the numbers mean, stated with every result. */
export const EARTHQUAKE_SCOPE =
  "Peaks of a linear structure; they have no sign and do not act at the same time. Permanent loads, accidental torsion and second-order effects are not included. This does not replace an engineer's check.";

type Values = Record<string, JsonValue>;
const AXES = ["x", "y", "z"] as const;
export type Axis = (typeof AXES)[number];

const isStructural = (id: string): boolean => id.replace(/_py$/, "") === "structural";
export const isEarthquake = (problemtypeId: string, values: Values | undefined): boolean => isStructural(problemtypeId) && values?.solverType === EARTHQUAKE;

const ON: VisibleRule = { field: "solverType", equals: EARTHQUAKE };
const EC8: VisibleRule = { field: "quakeSpectrum", oneOf: ["ec8_design", "ec8_elastic"] };
const field = (f: Omit<FieldSpec, "group" | "visibleWhen"> & { when?: VisibleRule[] }): FieldSpec => {
  const { when, ...spec } = f;
  return { ...spec, group: "earthquake", visibleWhen: when ? [ON, ...when] : ON };
};

const FIELDS: FieldSpec[] = [
  field({ id: "quakeX", label: "Along X", type: "bool", default: true }),
  field({ id: "quakeY", label: "Along Y", type: "bool", default: false }),
  field({ id: "quakeZ", label: "Along Z", type: "bool", default: false }),
  field({
    id: "quakeUp", label: "Vertical axis", type: "enum", default: "auto",
    options: [{ value: "auto", label: "Z, or Y in 2D" }, { value: "x", label: "X" }, { value: "y", label: "Y" }, { value: "z", label: "Z" }],
    help: "The ground moves less and faster along the vertical axis, so it gets its own spectrum.",
  }),
  field({
    id: "quakeSpectrum", label: "Spectrum", type: "enum", default: "ec8_design",
    options: [{ value: "ec8_design", label: "EN 1998-1, design" }, { value: "ec8_elastic", label: "EN 1998-1, elastic" }, { value: "table", label: "Table" }],
    help: "The design spectrum is reduced by the behaviour factor q. The values are the recommended ones of EN 1998-1:2004; a national annex can set others, which a table can hold.",
  }),
  field({
    id: "quakeType", label: "Spectrum type", type: "enum", default: "1", when: [EC8],
    options: [{ value: "1", label: "Type 1 (strong, distant earthquakes)" }, { value: "2", label: "Type 2 (magnitude up to 5.5)" }],
  }),
  field({
    id: "quakeGround", label: "Ground type", type: "enum", default: "B", when: [EC8],
    options: [
      { value: "A", label: "A: rock" },
      { value: "B", label: "B: very dense sand, gravel or very stiff clay" },
      { value: "C", label: "C: dense sand, gravel or stiff clay" },
      { value: "D", label: "D: loose soil or soft clay" },
      { value: "E", label: "E: a soft layer of 5 to 20 m over rock" },
    ],
  }),
  field({
    id: "quakeAg", label: "Ground acceleration on rock", type: "number", default: 0, min: 0, unit: "m/s²", when: [EC8],
    help: "a_g: the reference value of the seismic zone times the importance factor of the building.",
  }),
  field({
    id: "quakeTable", label: "Spectrum table", type: "number", default: 0, table: true, solverTable: true, unit: "m/s²", when: [{ field: "quakeSpectrum", equals: "table" }],
    help: "Pairs of period [s] and acceleration. Beyond its ends the table keeps its last value.",
  }),
  field({
    id: "quakeTableUp", label: "Spectrum table, vertical", type: "number", default: 0, table: true, solverTable: true, unit: "m/s²", when: [{ field: "quakeSpectrum", equals: "table" }],
    help: "Needed only when the earthquake also acts along the vertical axis.",
  }),
  field({
    id: "quakeQ", label: "Behaviour factor q", type: "number", default: 1.5, min: 1, when: [{ field: "quakeSpectrum", oneOf: ["ec8_design", "table"] }],
    help: "Divides the forces, because a ductile structure yields, and multiplies the displacements. 1.5 needs no ductile details. Vertical shaking uses at most 1.5. With a table, enter the factor it was already divided by, or 1.",
  }),
  field({
    id: "quakeDamping", label: "Damping ratio", type: "number", default: 0.05, min: 0.001, max: 0.3,
    help: "0.05 for most buildings. It scales the elastic spectrum and sets how strongly close modes act together.",
  }),
  field({
    id: "quakeModes", label: "Combine modes", type: "enum", default: "cqc", options: [{ value: "cqc", label: "CQC" }, { value: "srss", label: "SRSS" }],
    help: "CQC also counts modes of close frequencies that peak together. SRSS is correct only when the frequencies are well apart.",
  }),
  field({
    id: "quakeDirections", label: "Combine directions", type: "enum", default: "srss",
    options: [{ value: "srss", label: "Root of the sum of squares" }, { value: "percent", label: "100 % of one and 30 % of the others" }],
  }),
];

/** Fields of the eigenvalue solver that an earthquake case uses too. */
const SHARED = new Set(["eigenCount", "eigenMaxIteration", "eigenTolerance", "eigenSolver"]);

/** The structural problem section with the earthquake analysis added. */
export function withEarthquake(section: SectionSpec): SectionSpec {
  const fields = section.fields.flatMap((f): FieldSpec[] => {
    if (f.id === "solverType") {
      const options = (f.options ?? []).flatMap((o) => (o.value === "harmonic_analysis" ? [o, { value: EARTHQUAKE, label: "Earthquake (response spectrum)" }] : [o]));
      return [{ ...f, options, help: `${f.help ?? ""} Earthquake takes the vibration modes and a design spectrum and gives the peak displacements, the force on the ground and the forces in beams.`.trim() }];
    }
    if (SHARED.has(f.id)) return [{ ...f, visibleWhen: { field: "solverType", oneOf: [...solvers(f.visibleWhen), EARTHQUAKE] } }];
    return [f];
  });
  const at = fields.findIndex((f) => f.group === "eigen");
  fields.splice(at < 0 ? fields.length : at, 0, ...FIELDS);
  const groups = section.groups?.flatMap((g) => (g.id === "eigen" ? [{ id: "earthquake", label: "Earthquake", icon: "ptLoad" }, g] : [g]));
  return { ...section, ...(groups ? { groups } : {}), fields };
}

const solvers = (rule: FieldSpec["visibleWhen"]): JsonValue[] => {
  const one = Array.isArray(rule) ? undefined : rule;
  return one?.oneOf ? [...one.oneOf] : one?.equals !== undefined ? [one.equals] : [];
};

/** Kept with a structure that shakes: they stiffen or weigh it. Everything else among the loads is left out. */
const STRUCTURE = new Set(["spring", "pointMass"]);
/** Constraint equations are not part of the reduced system the modes are found in. */
const EQUATIONS = new Set(["rigidLink", "cyclicLink", "keepFlat", "rollerXY", "restsOn"]);

/**
 * The case an earthquake analysis solves: its vibration modes, once, without the
 * loads. Every rule of an eigenvalue case then applies to it unchanged.
 */
export function asModalCase(state: CaseState, loads: ReadonlySet<string>): { state: CaseState; notes: string[] } {
  const left = state.assignments.filter((a) => loads.has(a.conditionId) && !STRUCTURE.has(a.conditionId));
  return {
    state: {
      ...state,
      values: { ...state.values, problem: { ...state.values.problem, solverType: "eigen_value", eigenPreload: false, eigenModalDecomposition: false, eigenNormalizeEigenvectors: true, startTime: 0, endTime: 1, timeStep: 1, timeStepTable: 0 } },
      assignments: state.assignments.filter((a) => !left.includes(a)),
    },
    notes: left.length
      ? [`The earthquake response leaves out the loads on ${[...new Set(left.map((a) => `"${a.smpPath}"`))].join(", ")}. Run them as a Static case and add both in the steel member check. Weight that shakes with the structure must be in the densities or point masses.`]
      : [],
  };
}

interface Shape { S: number; tb: number; tc: number; td: number }
/** EN 1998-1:2004 tables 3.2, 3.3 and 3.4. */
const shape = (S: number, tb: number, tc: number, td: number): Shape => ({ S, tb, tc, td });
export const EC8_SHAPES: Record<"1" | "2", Record<string, Shape> & { up: Shape }> = {
  "1": { A: shape(1, 0.15, 0.4, 2), B: shape(1.2, 0.15, 0.5, 2), C: shape(1.15, 0.2, 0.6, 2), D: shape(1.35, 0.2, 0.8, 2), E: shape(1.4, 0.15, 0.5, 2), up: shape(1, 0.05, 0.15, 1) },
  "2": { A: shape(1, 0.05, 0.25, 1.2), B: shape(1.35, 0.05, 0.25, 1.2), C: shape(1.5, 0.1, 0.25, 1.2), D: shape(1.8, 0.1, 0.3, 1.2), E: shape(1.6, 0.05, 0.25, 1.2), up: shape(1, 0.05, 0.15, 1) },
};
const UP_SHARE = { "1": 0.9, "2": 0.45 };
const LARGEST_UP_Q = 1.5;
/** Lower bound of the design spectrum as a share of a_g. */
const FLOOR = 0.2;

const num = (v: JsonValue | undefined, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** The spectrum of one direction: the corners EN 1998-1 draws it from, or the rows of a table. */
export function spectrumOf(values: Values, vertical: boolean): JsonObject {
  const kind = String(values.quakeSpectrum ?? "ec8_design");
  if (kind === "table") return { table: parseTableText({ table: stepTableText(vertical ? values.quakeTableUp : values.quakeTable) ?? "" }) };
  const type = values.quakeType === "2" ? "2" : "1";
  const { S, tb, tc, td } = EC8_SHAPES[type][vertical ? "up" : String(values.quakeGround ?? "B")];
  const ag = num(values.quakeAg, 0) * (vertical ? UP_SHARE[type] : 1);
  if (kind === "ec8_elastic") {
    const eta = Math.max(Math.sqrt(10 / (5 + 100 * num(values.quakeDamping, 0.05))), 0.55);
    return { tb, tc, td, start: ag * S, plateau: ag * S * eta * (vertical ? 3 : 2.5), floor: 0 };
  }
  return { tb, tc, td, start: (ag * S * 2) / 3, plateau: (ag * S * 2.5) / behaviour(values, vertical), floor: FLOOR * ag };
}

const behaviour = (values: Values, vertical: boolean): number => {
  const q = num(values.quakeQ, 1.5);
  return vertical && values.quakeSpectrum !== "table" ? Math.min(q, LARGEST_UP_Q) : q;
};

const upAxis = (values: Values, dimension: number): Axis => (AXES.includes(values.quakeUp as Axis) ? (values.quakeUp as Axis) : dimension === 2 ? "y" : "z");
const chosenAxes = (values: Values, dimension: number): Axis[] => AXES.slice(0, dimension).filter((a) => values[`quake${a.toUpperCase()}`] ?? a === "x");

/** Reasons an earthquake case cannot be generated (empty = it can). */
export function earthquakeProblems(values: Values, dimension: number, state: CaseState): string[] {
  const out: string[] = [];
  const axes = chosenAxes(values, dimension), up = upAxis(values, dimension);
  if (axes.length === 0) out.push("Earthquake: choose at least one direction.");
  if (values.quakeSpectrum === "table") {
    for (const vertical of new Set(axes.map((a) => a === up))) {
      const name = vertical ? "Spectrum table, vertical" : "Spectrum table";
      if (stepTableText(vertical ? values.quakeTableUp : values.quakeTable) === undefined) {
        out.push(`${name}: enter pairs of period and acceleration.`);
        continue;
      }
      try {
        const rows = (spectrumOf(values, vertical) as { table: number[][] }).table;
        if (rows.some(([t, a]) => t < 0 || a < 0)) out.push(`${name}: periods and accelerations cannot be negative.`);
      } catch (e) {
        out.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } else if (!(num(values.quakeAg, 0) > 0)) out.push("Ground acceleration on rock: enter a value above 0.");
  if ((state.stages?.length ?? 0) > 0) out.push("Earthquake is a single analysis and takes no stages.");
  for (const a of state.assignments) {
    if (EQUATIONS.has(a.conditionId)) out.push(`Earthquake cannot take "${a.conditionId}" on "${a.smpPath}": constraint equations are not part of the system the vibration modes are found in.`);
  }
  return out;
}

/** Turns the eigenvalue document into the one that goes on to the peak response. */
export function applyEarthquake(document: JsonObject, values: Values, dimension: number, vtk: JsonObject): JsonObject {
  const up = upAxis(values, dimension);
  const directions = chosenAxes(values, dimension).map((axis) => ({ axis, spectrum: spectrumOf(values, axis === up) }));
  const grow = (axis: Axis): number => (values.quakeSpectrum === "ec8_elastic" ? 1 : behaviour(values, axis === up));
  const output = vtk.Parameters as JsonObject;
  return {
    ...document,
    analysis_stage: EARTHQUAKE_MODULE,
    kkss_earthquake: {
      results_file: EARTHQUAKE_RESULTS,
      dimension,
      directions,
      displacement_factors: directions.map((d) => grow(d.axis)),
      damping: num(values.quakeDamping, 0.05),
      modes_rule: values.quakeModes === "srss" ? "srss" : "cqc",
      directions_rule: values.quakeDirections === "percent" ? "percent" : "srss",
    },
    // A stress read from peak displacements would mean nothing.
    output_processes: {
      vtk_output: [{ ...vtk, Parameters: { ...output, output_control_type: "step", output_interval: 1, nodal_solution_step_data_variables: ["DISPLACEMENT", "REACTION"], gauss_point_variables_extrapolated_to_nodes: [], ...(output.gauss_point_variables_in_elements ? { gauss_point_variables_in_elements: [] } : {}) } }],
    },
  };
}

export const earthquakeFiles = (): { name: string; content: string }[] => [{ name: `${EARTHQUAKE_MODULE}.py`, content: EARTHQUAKE_PY }];

export interface EarthquakeMode {
  frequency: number;
  period: number;
  /** Signed share of a unit ground movement this mode takes, per axis. */
  participation: number[];
  /** Mass that moves with this mode, per axis, and as a share of all the mass that can move. */
  mass: number[];
  share: number[];
}
export interface EarthquakeResults {
  status: "ok" | "no_result" | "running";
  reason?: string;
  scope: string;
  axes: Axis[];
  mass: { total: number[]; moving: number[] };
  modes: EarthquakeMode[];
  directions: { axis: Axis; share: number; complete: boolean; accelerations: number[]; groundForce: number }[];
  /** Peak force on the ground per axis, all directions combined. */
  groundForce: number[];
  /** Largest peak displacement per axis and the node it is at. */
  displacement: { node: number; value: number }[];
  /** Modes whose period lies beyond the ends of the table. */
  outsideTable: number[];
}

/** Reads the results file of an earthquake run. Numbers are returned only with status "ok". */
export function parseEarthquake(text: string): EarthquakeResults | undefined {
  let r: Partial<EarthquakeResults> & { version?: number };
  try {
    r = JSON.parse(text) as typeof r;
  } catch {
    return undefined;
  }
  if (r?.version !== 1) return undefined;
  const empty = { scope: EARTHQUAKE_SCOPE, axes: [], mass: { total: [], moving: [] }, modes: [], directions: [], groundForce: [], displacement: [], outsideTable: [] };
  const complete = r.status === "ok" && [r.axes, r.modes, r.directions, r.groundForce, r.displacement].every((v) => Array.isArray(v) && v.length > 0) && r.mass !== undefined;
  if (!complete) return { ...empty, status: r.status === "running" ? "running" : "no_result", ...(typeof r.reason === "string" ? { reason: r.reason } : {}) };
  return { ...empty, ...(r as EarthquakeResults), scope: EARTHQUAKE_SCOPE };
}
