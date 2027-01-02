/**
 * Hexahedra and quadrilaterals in flow cases.
 *
 * Kratos 10.4 has flow elements for hexahedra and quadrilaterals in three
 * formulations only, and a solver takes one cell shape per case. Its wall
 * condition in space exists for triangles only. That condition carries the
 * pressure outside an outlet, the friction of a wall law and the like; where a
 * boundary only sets values at its nodes, a condition that does nothing serves
 * as well. So a hexahedral mesh of a Fluid case is solved as it is when nothing
 * needs the wall condition, and cut into tetrahedra otherwise.
 *
 * The solvers beside Fluid have elements for triangles and tetrahedra, and a few
 * for quadrilaterals. Coupled cases cut the cells of the fluid only.
 *
 * Pure: no vscode / DOM / fs.
 */
import type { MdpaModel } from "../parser/types";
import { VtkCellType as C } from "../parser/geometryMap";
import type { Assignment, JsonValue, ProblemtypeDeclaration, ResolvedMeshNaming } from "./types";

export const PLAIN_FACES_MODULE = "kkss_plain_faces";

/** A condition of the Kratos core that adds nothing to the system. */
const PLAIN_FACE = "SurfaceCondition3D4N";

const SHAPES: Partial<Record<number, string>> = {
  [C.TRIANGLE]: "triangles", [C.QUAD]: "quadrilaterals", [C.TETRA]: "tetrahedra", [C.HEXAHEDRON]: "hexahedra", [C.WEDGE]: "wedges", [C.PYRAMID]: "pyramids",
};

/** Boundaries that act at their nodes, whatever the condition on their faces. */
const AT_NODES = new Set(["parts", "initialVelocity", "initialPressure", "initialTemperature", "inlet", "noSlip", "slip", "velocityConstraints", "pressureConstraints", "flowForces", "pressureCoefficient", "integrationStats"]);

export interface FlowCells {
  /** Why the cells have to be cut into triangles or tetrahedra. */
  cut?: string;
  /** True when hexahedra stay, so that their faces need the plain condition and its solver setting. */
  plainFaces?: boolean;
}

/** The form's name of the formulation, and whether Kratos has it for hexahedra and quadrilaterals. */
function formulation(values: Record<string, JsonValue>): { name: string; allShapes: boolean } {
  if (values.strategy === "stokes") return { name: "Stokes", allShapes: true };
  if (values.strategy === "fractional_step") return { name: "Fractional step", allShapes: false };
  if (values.strategy === "vectorized") return { name: "Vectorized", allShapes: false };
  const names: Record<string, string> = { qsvms: "Quasi-static VMS", dvms: "Dynamic VMS", fic: "FIC", vms: "Classic VMS", weakly_compressible: "Weakly compressible", axisymmetric: "Axisymmetric", p2p1: "P2-P1" };
  const element = String(values.elementType ?? "qsvms");
  if (element === "qsvms" && values.timeIntegrated === true) return { name: 'Quasi-static VMS with "Element integrates in time"', allShapes: false };
  return { name: names[element] ?? element, allShapes: element === "qsvms" || element === "fic" };
}

const TRIANGLES_ONLY = new Set(["rans", "twoFluids", "embeddedFluid", "potentialFlow", "romPotentialFlow", "freeSurface"]);

/** The solvers beside Fluid: what the message calls them, and whether Kratos has their elements for quadrilaterals. None has hexahedra. */
function otherSolver(decl: ProblemtypeDeclaration, id: string, values: Record<string, JsonValue>): { name: string; quads: boolean } | undefined {
  if (TRIANGLES_ONLY.has(id)) return { name: decl.name, quads: false };
  if (id === "compressibleFluid") {
    // The element takes quadrilaterals, but this way to find shocks measures triangles and tetrahedra only.
    const shocks = (values.shockCapturing ?? "physics_based") === "physics_based";
    return { name: shocks ? `${decl.name} with "Physics based" shock capturing` : decl.name, quads: !shocks };
  }
  if (id !== "shallowWater") return undefined;
  const solver = values.solver ?? "stabilized_shallow_water_solver";
  // Kratos lists a Boussinesq element with four nodes, but it crashes in the first step that it solves.
  const missing = solver === "stabilized_shallow_water_solver" ? "Shallow water flow" : solver === "boussinesq_solver" ? "Dispersive waves" : values.scheme === "cn" ? "Crank-Nicolson" : undefined;
  return { name: missing ? `${decl.name} with "${missing}"` : decl.name, quads: missing === undefined };
}

/** The first boundary that Kratos can only apply with its own condition on the faces. */
function needsFaceCondition(decl: ProblemtypeDeclaration, assignments: readonly Assignment[]): string | undefined {
  for (const a of assignments) {
    if (AT_NODES.has(a.conditionId)) continue;
    if (a.conditionId === "outlet" && atZero(a)) continue;
    const label = decl.conditions.find((c) => c.id === a.conditionId)?.label ?? a.conditionId;
    return a.conditionId === "outlet" ? `the outlet pressure on "${a.smpPath}" is not zero` : `"${label}" is set on "${a.smpPath}"`;
  }
  return undefined;
}

/** The shapes of the cells, and the first one that is no triangle and no tetrahedron. */
function cellShapes(model: MdpaModel, domainSize: 2 | 3): { shapes: number[]; other?: number } {
  const found = new Set(model.blocks.filter((b) => b.kind === "Elements" && b.count > 0).map((b) => b.vtkCellType));
  const shapes = (domainSize === 3 ? [C.TETRA, C.HEXAHEDRON, C.WEDGE, C.PYRAMID] : [C.TRIANGLE, C.QUAD]).filter((type) => found.has(type));
  return { shapes, other: shapes.find((type) => type !== C.TETRA && type !== C.TRIANGLE) };
}

const NO_SQUARE_FACES = "Kratos' wall condition has no faces with four nodes";

/** How a case solves the cells of its mesh. Coupled cases are asked for the mesh of their fluid, with `part` as its id. */
export function flowCells(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, assignments: readonly Assignment[], model: MdpaModel, domainSize: 2 | 3, part?: string): FlowCells {
  const id = decl.id.replace(/_py$/, "");
  const coupled = PREFIXED.has(id);
  if (coupled && part !== "fluid") return {};
  const other = otherSolver(decl, id, values);
  if (!coupled && !other && id !== "fluid" && id !== "romFluid") return {};
  const { shapes, other: shape } = cellShapes(model, domainSize);
  if (shape === undefined) return {};
  if (shapes.length > 1) return { cut: `a flow case in Kratos takes one cell shape, and this mesh has ${shapes.map((s) => SHAPES[s]).join(" and ")}` };
  if (other) return other.quads && shape === C.QUAD ? {} : { cut: `Kratos has no ${SHAPES[shape]} for ${other.name}` };
  const { name, allShapes } = formulation(coupled ? { strategy: values.f_strategy, elementType: values.f_elementType, timeIntegrated: values.f_timeIntegrated } : values);
  if (!allShapes || (shape !== C.HEXAHEDRON && shape !== C.QUAD)) return { cut: `Kratos has no ${SHAPES[shape]} for the formulation "${name}"` };
  if (domainSize === 2) return {};
  if (id !== "fluid") return { cut: NO_SQUARE_FACES };
  const needs = needsFaceCondition(decl, assignments);
  return needs ? { cut: `${needs}, and ${NO_SQUARE_FACES}` } : { plainFaces: true };
}

/**
 * The names of the faces in a flow case, where Kratos reads no wall condition: on
 * hexahedra, and on the quadratic cells of P2-P1, whose solver puts its own there.
 */
export function flowNaming(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, flow: FlowCells, naming: ResolvedMeshNaming): ResolvedMeshNaming {
  if (flow.plainFaces) return { ...naming, conditions: { shapes: { "3D4N": PLAIN_FACE } } };
  const p2p1 = ONE_FLOW.has(decl.id.replace(/_py$/, "")) && (values.strategy ?? "monolithic") === "monolithic" && values.elementType === "p2p1";
  return p2p1 ? { ...naming, conditions: { shapes: { ...LINEAR_WALLS, "2D3N": "LineCondition2D3N", "3D6N": "SurfaceCondition3D6N" } } } : naming;
}

/** Named as before, so that a mesh with linear cells reaches the check that says what is wrong with it. */
const LINEAR_WALLS = { "2D2N": "WallCondition2D2N", "3D3N": "WallCondition3D3N" };

/** Problemtypes that solve the whole mesh with the element of the Fluid form. */
const ONE_FLOW = new Set(["fluid", "buoyancy", "romFluid"]);

const P2P1 = "P2-P1 continuous (quadratic)";

/** An outlet without a pressure outside. */
const atZero = (a: Assignment): boolean => Number(a.values.value ?? 0) === 0 && a.values.hydrostatic !== true;

/** Coupled problemtypes hold the fields and the boundaries of the Fluid form with a prefix. */
const PREFIXED = new Set(["fsi", "cosim"]);

/** What the chosen formulation cannot solve: cells of the wrong order, and boundaries that Kratos leaves out or gets wrong. */
export function flowElementProblems(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, assignments: readonly Assignment[], model: MdpaModel): string[] {
  const id = decl.id.replace(/_py$/, ""), at = PREFIXED.has(id) ? "f_" : "";
  if (!ONE_FLOW.has(id) && !at && id !== "conjugateHeatTransfer" && id !== "rans") return [];
  const strategy = values[`${at}strategy`] ?? "monolithic", element = strategy === "monolithic" ? values[`${at}elementType`] ?? "qsvms" : undefined;
  const named = (a: Assignment): string => `"${decl.conditions.find((c) => c.id === a.conditionId)?.label ?? a.conditionId}" on "${a.smpPath}"`;
  const on = (...ids: string[]): Assignment[] => assignments.filter((a) => ids.some((c) => a.conditionId === at + c));
  const problems: string[] = [];
  if (ONE_FLOW.has(id)) {
    const volume = model.blocks.filter((b) => b.kind === "Elements" && b.count > 0 && b.vtkCellType !== undefined);
    const quadratic = volume.some((b) => b.vtkCellType === C.QUADRATIC_TRIANGLE || b.vtkCellType === C.QUADRATIC_TETRA);
    if (element === "p2p1" && (!quadratic || volume.some((b) => SHAPES[b.vtkCellType as number] !== undefined))) {
      problems.push(`"${P2P1}" needs triangles or tetrahedra with a node in the middle of every edge, and this mesh has linear cells. Mesh the part with second-order cells, or choose another element.`);
    } else if (quadratic && element !== "p2p1") {
      problems.push(`This mesh has cells with a node in the middle of every edge, and Kratos solves a flow on them with the element "${P2P1}" only. Choose it, or mesh the part with linear cells.`);
    }
  }
  if (element === "p2p1") {
    for (const a of on("slip", "wallLaw")) problems.push(`${named(a)} cannot be used with "${P2P1}": Kratos crashes on it, because the nodes in the middle of the edges have no pressure. Choose another element, or remove it.`);
  }
  if (element === "qsvms" && values[`${at}timeIntegrated`] === true && values[`${at}computeReactions`] === true) {
    problems.push('Kratos stops in the first step when Quasi-static VMS has to compute reactions while the element integrates in time. Turn off "Compute reactions" or "Element integrates in time".');
  }
  if (element === "axisymmetric") {
    for (const a of on("wallLaw")) problems.push(`${named(a)} loses its friction with the axisymmetric element, because Kratos has no wall condition for it. Use a no-slip wall, or remove it.`);
  }
  const wrong = id === "rans"
    ? "Kratos leaves it out of a turbulent flow, which then runs to wild speeds. Set"
    : element === "axisymmetric"
      ? "Kratos leaves it out of the flow with the axisymmetric element. Set"
      : strategy === "fractional_step" ? "with the fractional step Kratos gives several times that pressure inside. Choose the monolithic strategy, or set" : undefined;
  for (const a of wrong ? on("outlet").filter((a) => !atZero(a)) : []) problems.push(`${named(a)} asks for a pressure other than zero, and ${wrong} it to 0 and add the pressure to the results.`);
  return problems;
}

/** The analysis that stops the solver from looking for its wall condition on four-node faces. */
export function plainFacesPy(): string {
  return `"""Flow through hexahedra.

Kratos' wall condition exists for triangles only. Every boundary of this case sets
values at its nodes, so its faces keep a condition that adds nothing to the system.
"""
from KratosMultiphysics.FluidDynamicsApplication.fluid_dynamics_analysis import FluidDynamicsAnalysis


class PlainFacesAnalysis(FluidDynamicsAnalysis):

    def _CreateSolver(self):
        solver = super()._CreateSolver()
        solver.condition_name = "SurfaceCondition"
        return solver
`;
}
