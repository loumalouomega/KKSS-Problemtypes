/**
 * The force of a flow on a wall, and what is made from it: moments,
 * coefficients, the wall y+ and the load on a structure.
 *
 * Kratos adds it up from `REACTION` at the nodes of the wall. In a channel with
 * a known answer (Kratos 10.4.3, `verify-fluid`) that is right at a no-slip wall
 * for almost every formulation, once the nodes it shares with a slip side are its
 * own (see `flowBoundaries.ts`). Three have no reactions: the fractional step of the
 * turbulent solver, P2-P1, and Quasi-static VMS that integrates in time itself. The
 * other elements that integrate in time themselves write no force across a wall where the
 * flow slips. Such a case is refused rather than run to a wrong number.
 *
 * Pure module: no vscode / DOM imports.
 */
import type { Assignment, CaseState, JsonValue, ProblemtypeDeclaration } from "./types";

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

const OWN_TIME = "its elements integrate in time themselves and write no force across a wall where the flow slips";

const NO_REACTIONS_OWN_TIME = "Quasi-static VMS writes no reactions when it integrates in time itself";
const NO_REACTIONS_P2P1 = "P2-P1 writes no reactions";

/** What loses the force of the flow on a wall: the walls where it slips, or every wall. Undefined when nothing does. */
function lost(id: string, v: Record<string, JsonValue>): { slipping?: true; why: string; instead?: string } | undefined {
  if (id === "twoFluids" || id === "embeddedFluid") return { slipping: true, why: OWN_TIME };
  if (id === "rans") return v.flowSolver === "fractional_step" ? { why: "its fractional step writes no reactions", instead: "Use the monolithic flow solver" } : undefined;
  if (!FLUID_FORMS.has(id) || !stepsItself(v)) return undefined;
  if (v.strategy !== "stokes" && (v.elementType ?? "qsvms") === "qsvms") return { why: NO_REACTIONS_OWN_TIME, instead: 'Turn off "Element integrates in time"' };
  if (v.strategy !== "stokes" && v.elementType === "p2p1") return { why: NO_REACTIONS_P2P1, instead: "Use Quasi-static VMS on a mesh of linear cells" };
  return { slipping: true, why: OWN_TIME, instead: "Use Quasi-static VMS" };
}

/** True for a case that reads the force of a wall before, or without, a scheme that corrects it; see `joinFlowBoundaries`. */
export function readsWallsEarly(id: string, values: Record<string, JsonValue>): boolean {
  return id === "fsi" || id === "cosim" || lost(id, values)?.slipping === true;
}

/** Why the force of the flow cannot load a structure with this fluid formulation. */
function noLoad(v: Record<string, JsonValue>): { why: string; instead: string } | undefined {
  const own = { strategy: v.f_strategy, elementType: v.f_elementType, timeIntegrated: v.f_timeIntegrated } as Record<string, JsonValue>;
  if (!stepsItself(own) || own.strategy === "stokes") return undefined;
  const element = own.elementType ?? "qsvms";
  if (element === "qsvms") return { why: NO_REACTIONS_OWN_TIME, instead: 'Turn off "Element integrates in time"' };
  if (element === "p2p1") return { why: NO_REACTIONS_P2P1, instead: "Use Quasi-static VMS" };
  return element === "axisymmetric" ? { why: "the axisymmetric element turns the flow about the x-axis, and the structure does not turn with it", instead: "Use Quasi-static VMS" } : undefined;
}

/**
 * A weak coupling answers each movement of the structure one step late. With a light fluid that
 * does not matter. A fluid as dense as the structure moves with it, and then the movement swings
 * too far: 4.8 mm instead of 1.2 mm after one step of the channel over a slab in the KKSS tutorial.
 */
export function weakCouplingNotes(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, state: Pick<CaseState, "assignments" | "materials">): string[] {
  if (decl.id.replace(/_py$/, "") !== "cosim" || values.couplingType !== "weak" || values.aleMesh !== true) return [];
  const densities = (parts: string): number[] => state.assignments.filter((a) => a.conditionId === parts).flatMap((a) => state.materials.filter((m) => m.smpPath === a.smpPath).map((m) => Number(m.values.DENSITY))).filter((d) => d > 0);
  const fluid = Math.max(...densities("f_parts")), structure = Math.min(...densities("s_parts"));
  if (!(Number.isFinite(fluid) && fluid / structure > 0.1)) return [];
  return [`The fluid (${fluid} kg/m³) is not light next to the structure (${structure} kg/m³), and with weak coupling the structure can then swing much too far. Choose strong coupling.`];
}

/** What a case asks of the force on its walls that Kratos cannot give. */
export function wallForceProblems(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, assignments: readonly Assignment[]): string[] {
  const id = decl.id.replace(/_py$/, "");
  if (id === "fsi" || id === "cosim") {
    const refused = noLoad(values);
    return refused ? [`The structure is loaded with the force of the flow on its walls, and Kratos gives none that fits with this fluid formulation, because ${refused.why}. ${refused.instead}.`] : [];
  }
  const none = lost(id, values);
  if (!none) return [];
  const { slipping, why, instead } = none;
  const held = assignments.filter((a) => a.conditionId === "noSlip").map((a) => a.smpPath);
  const isHeld = (path: string): boolean => held.some((wall) => path === wall || path.startsWith(`${wall}/`));
  return assignments.filter((a) => WALL_FORCES.has(a.conditionId) && !(slipping && isHeld(a.smpPath))).map((a) => {
    const label = decl.conditions.find((c) => c.id === a.conditionId)?.label ?? a.conditionId;
    const ways = [...(slipping ? [`Give "${a.smpPath}" the condition "No-slip wall"`] : []), ...(instead ? [instead] : []), "remove it"];
    const way = ways.map((w, i) => (i === 0 ? w : w[0].toLowerCase() + w.slice(1))).join(", or ");
    return `"${label}" on "${a.smpPath}" needs the force of the flow on the wall, and Kratos gives a wrong one here, because ${why}. ${way}.`;
  });
}
