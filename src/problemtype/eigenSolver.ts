/**
 * The solvers a vibration analysis can use, and why choices of earlier versions are
 * refused. Kratos checks the settings of a solver against its own list of keys, so
 * each gets only the keys it knows (checked with Kratos 10.4.3).
 */
import { asNum, asStr } from "./api";
import type { Assignment, JsonObject, JsonValue } from "./types";

type Values = Record<string, JsonValue>;

/** Finds the lowest modes, whatever their frequency. */
export const EIGENSYSTEM = "eigen_eigensystem";
const SHIFTED = "spectra_sym_g_eigs_shift";
/** In ω² units: 0.16 Hz, below the first frequency of almost every part. */
export const DEFAULT_SHIFT = 1;

export const EIGEN_SOLVERS = [
  { value: EIGENSYSTEM, label: "Eigensystem (Spectra shift-invert)" },
  { value: SHIFTED, label: "Spectra shift-invert" },
];

/** Earlier versions offered these, without settings they could run with. Runs with settings of our own showed why none can come back. */
const RETIRED = new Map([
  ["dense_eigensolver", "\"Dense\" cannot run: in Kratos it takes dense matrices only, and a mesh gives a sparse one."],
  ["power_iteration_eigenvalue_solver", "\"Power iteration\" cannot be used: Kratos finds the first frequency only and returns a wrong mode shape, the shape multiplied by the mass."],
  ["power_iteration_highest_eigenvalue_solver", "\"Power iteration (highest)\" cannot be used: Kratos returns a value far above the highest frequency of the mesh."],
]);

/** Conditions that keep a part in place. Links and flat faces only tie its nodes to each other. */
const HOLDS = new Set(["displacement", "spring", "restsOn"]);

const chosen = (values: Values): string => asStr(values.eigenSolver, EIGENSYSTEM);

/** What to change when a saved case asks for a solver that is no longer offered. */
export function eigenSolverProblems(values: Values): string[] {
  const retired = RETIRED.get(chosen(values));
  return retired ? [`The eigensolver ${retired} Choose "${EIGEN_SOLVERS[0].label}".`] : [];
}

/**
 * What the chosen solver cannot find. The shifted one passes over lower modes without
 * a word. The other one needs a stiffness that holds the part: without supports Kratos
 * returns zeros and "nan", also for the modes that bend the part.
 */
export function eigenSolverNotes(values: Values, assignments: Pick<Assignment, "conditionId">[]): string[] {
  if (chosen(values) !== SHIFTED) {
    return assignments.some((a) => HOLDS.has(a.conditionId)) ? [] : [`Nothing holds the part, and the eigensolver "${EIGEN_SOLVERS[0].label}" gives no usable frequencies then. Add supports, or choose "${EIGEN_SOLVERS[1].label}" for the vibrations of the free part.`];
  }
  const shift = asNum(values.eigenShift, DEFAULT_SHIFT), hz = Math.sqrt(Math.max(shift, 0)) / (2 * Math.PI);
  return [`The eigensolver "${EIGEN_SOLVERS[1].label}" finds only frequencies above its shift, here ${Number(hz.toPrecision(3))} Hz. Lower ones are missing from the results without a message from Kratos.`];
}

export function eigenSolverSettings(values: Values): JsonObject {
  const problems = eigenSolverProblems(values);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const solver = chosen(values), shifted = solver === SHIFTED;
  return {
    solver_type: solver,
    max_iteration: asNum(values.eigenMaxIteration, 1000),
    ...(shifted ? {} : { tolerance: asNum(values.eigenTolerance, 1e-6) }),
    number_of_eigenvalues: asNum(values.eigenCount, 5),
    echo_level: 1,
    ...(shifted ? { shift: asNum(values.eigenShift, DEFAULT_SHIFT) } : {}),
  };
}
