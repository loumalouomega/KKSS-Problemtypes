/**
 * The force of a flow on a wall, and what is made from it: moments,
 * coefficients, the wall y+ and the load on a structure.
 *
 * Kratos adds it up from `REACTION` at the nodes of the wall. In a channel with
 * a known answer (Kratos 10.4.3, `verify-fluid`) that is right for the elements
 * that leave the time integration to the solver, and for the fractional step once
 * the solver computes reactions. The elements that integrate in time themselves
 * give half of it, and the fractional step of the turbulent solver gives zero.
 * Such a case is refused rather than run to a wrong number.
 *
 * Pure module: no vscode / DOM imports.
 */
import type { Assignment, JsonValue, ProblemtypeDeclaration } from "./types";

/** Elements that leave the time integration to the solver; the others have their own, which is BDF2. */
export const CLASSIC_ELEMENTS: readonly string[] = ["qsvms", "dvms", "fic", "vms"];

/** Conditions that read the force of the flow at the nodes of a wall. */
export const WALL_FORCES: ReadonlySet<string> = new Set(["flowForces", "aerodynamicCoefficients", "yPlus"]);

/** True when the formulation of the Fluid form integrates in time inside its elements. */
export function stepsItself(v: Record<string, JsonValue>): boolean {
  if ((v.strategy ?? "monolithic") !== "monolithic") return v.strategy === "stokes";
  const element = String(v.elementType ?? "qsvms");
  return !CLASSIC_ELEMENTS.includes(element) || (element === "qsvms" && v.timeIntegrated === true);
}

/** Problemtypes whose form holds the formulations of the Fluid form under the same names. */
const FLUID_FORMS: ReadonlySet<string> = new Set(["fluid", "buoyancy", "conjugateHeatTransfer", "romFluid"]);

const OWN_TIME = "its elements integrate in time themselves";

/** Why the walls of this case have no right force, and what to do about it. */
function noForce(id: string, v: Record<string, JsonValue>): { why: string; instead?: string } | undefined {
  if (id === "twoFluids" || id === "embeddedFluid") return { why: OWN_TIME };
  if (id === "rans") return v.flowSolver === "fractional_step" ? { why: "its fractional step writes no reactions", instead: "Use the monolithic flow solver" } : undefined;
  const coupled = id === "fsi" || id === "cosim", at = coupled ? "f_" : "";
  if (!coupled && !FLUID_FORMS.has(id)) return undefined;
  const own = { strategy: v[`${at}strategy`], elementType: v[`${at}elementType`], timeIntegrated: v[`${at}timeIntegrated`] } as Record<string, JsonValue>;
  const inElement = own.elementType === "qsvms" || own.elementType === undefined;
  return stepsItself(own) ? { why: OWN_TIME, instead: own.strategy === "stokes" || !inElement ? "Use Quasi-static VMS" : 'Turn off "Element integrates in time"' } : undefined;
}

/** What a case asks of the force on its walls that Kratos cannot give. */
export function wallForceProblems(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, assignments: readonly Assignment[]): string[] {
  const id = decl.id.replace(/_py$/, ""), none = noForce(id, values);
  if (!none) return [];
  const { why, instead } = none;
  if (id === "fsi" || id === "cosim") return [`The structure is loaded with the force of the flow on its walls, and Kratos gives a wrong one with this fluid formulation, because ${why}. ${instead}.`];
  return assignments.filter((a) => WALL_FORCES.has(a.conditionId)).map((a) => {
    const label = decl.conditions.find((c) => c.id === a.conditionId)?.label ?? a.conditionId;
    return `"${label}" on "${a.smpPath}" needs the force of the flow on the wall, and Kratos gives a wrong one here, because ${why}. ${instead ? `${instead}, or remove it` : "Remove it"}.`;
  });
}
