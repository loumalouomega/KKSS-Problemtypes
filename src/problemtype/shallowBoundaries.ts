/**
 * What a shallow water case needs at its boundaries and Kratos does not do.
 *
 * **Walls of the wave solvers.** At a slip wall Kratos turns the flow of a node into the directions
 * of the wall, adds the change of the step, and turns it back. Its tool for shallow water always
 * turns the flow rate (`FlowRateSlipUtility`, MOMENTUM), but the linear and the Boussinesq waves
 * solve for the velocity, so the change is added in the wrong directions: a wave in a closed basin
 * grows without limit. Here the velocity across the wall is held at zero instead: directly where
 * the wall lies along an axis, and with a linear constraint between its components elsewhere. The
 * Boussinesq waves also need the dispersion across a wall to be zero, and Kratos only does that for
 * a component that is held, so there the walls have to lie along the axes.
 *
 * **Water levels.** The unknown is the depth. The level of an open boundary is an elevation, so the
 * depth there is the level minus the height of the bed.
 *
 * **Flow through a side.** The unknowns only have an x and a y component, and Kratos stops when a
 * case holds the third one.
 *
 * Pure: no vscode / DOM / fs.
 */
import type { MdpaModel } from "../parser/types";
import { findSubModelPart } from "../parser/subModelPartExtract";
import type { Assignment, JsonObject, JsonValue, ProblemtypeDeclaration } from "./types";

export const SHALLOW_BOUNDARIES_MODULE = "kkss_shallow_boundaries";

const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
const parametersOf = (p: JsonObject): JsonObject => (isObject(p.Parameters) ? p.Parameters : {});
const partsOf = (list: JsonObject[]): JsonValue[] => [...new Set(list.map((p) => parametersOf(p).model_part_name).filter((name) => name !== undefined))];
const writes = (p: JsonObject, variable: string): boolean => parametersOf(p).variable_name === variable;

const WAVES = new Set<JsonValue | undefined>(["wave_solver", "boussinesq_solver"]);
const SOLVERS = new Set<JsonValue | undefined>([...WAVES, "stabilized_shallow_water_solver"]);

/** The same process for the two components that shallow water has. */
function flat(p: JsonObject): JsonObject {
  const { value, constrained } = parametersOf(p);
  const two = (list: JsonValue | undefined, third: JsonValue): JsonValue | undefined => (Array.isArray(list) ? [list[0], list[1], third] : list);
  return { ...p, Parameters: { ...parametersOf(p), value: two(value, null)!, ...(constrained === undefined ? {} : { constrained: two(constrained, false)! }) } };
}

/** Fits the boundaries of a shallow water case to the solver. Returns true when the case needs the module below. */
export function fitShallowBoundaries(document: JsonValue): boolean {
  if (!isObject(document) || !isObject(document.solver_settings) || !SOLVERS.has(document.solver_settings.solver_type) || !isObject(document.processes)) return false;
  const list = document.processes.boundary_conditions_process_list;
  if (!Array.isArray(list)) return false;
  const processes = list as JsonObject[];
  const own = (process_name: string, Parameters: JsonObject): JsonObject => ({ python_module: SHALLOW_BOUNDARIES_MODULE, process_name, Parameters });
  const walls = WAVES.has(document.solver_settings.solver_type) ? processes.filter((p) => p.python_module === "apply_slip_process") : [];
  const fitted = processes.flatMap((p) => {
    if (walls.includes(p)) return [];
    if (p.python_module === "assign_vector_variable_process") return [flat(p)];
    if (p.python_module !== "assign_scalar_variable_process" || !writes(p, "HEIGHT")) return [p];
    const { variable_name: _, ...level } = parametersOf(p);
    return [own("WaterLevelProcess", { level_part: level })];
  });
  if (walls.length > 0) fitted.push(own("WaveWallsProcess", { wall_parts: partsOf(walls), held_parts: partsOf(processes.filter((p) => writes(p, "VELOCITY"))) }));
  document.processes.boundary_conditions_process_list = fitted;
  return fitted.some((p) => p.python_module === SHALLOW_BOUNDARIES_MODULE);
}

/** True when an edge of the part lies neither along x nor along y. */
function slopes(model: MdpaModel, path: string): boolean {
  const own = new Set(findSubModelPart(model, path)?.conditionIds ?? []);
  const at = new Map<number, number>();
  model.nodeIds.forEach((id, i) => at.set(id, 3 * i));
  return model.blocks.some((block) => block.kind === "Conditions" && block.entityIds.some((id, c) => {
    if (!own.has(id)) return false;
    const [a, b] = [0, 1].map((n) => at.get(block.connectivity[c * block.stride + n])!);
    const [x, y] = [0, 1].map((axis) => Math.abs(model.coords[b + axis] - model.coords[a + axis]));
    return Math.min(x, y) > 1e-9 * Math.max(x, y);
  }));
}

/** What the chosen solver would pass over without a word, or get wrong. */
export function shallowWaterProblems(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>, assignments: readonly Assignment[], model: MdpaModel): string[] {
  if (decl.id.replace(/_py$/, "") !== "shallowWater") return [];
  const waves = WAVES.has(values.solver);
  const [ignored, instead] = waves ? ["imposedFlowRate", "imposedVelocity"] : ["imposedVelocity", "imposedFlowRate"];
  const label = (id: string): string => `"${decl.conditions.find((c) => c.id === id)?.label ?? id}"`;
  const named = (list: readonly Assignment[]): string => list.map((a) => `"${a.smpPath}"`).join(", ");
  const unread = assignments.filter((a) => a.conditionId === ignored);
  const sloping = values.solver === "boussinesq_solver" ? assignments.filter((a) => a.conditionId === "slip" && slopes(model, a.smpPath)) : [];
  return [
    ...(unread.length > 0 ? [`${label(ignored)} on ${named(unread)} has no effect, because this solution type solves for the ${waves ? "velocity" : "flow rate"}. Use ${label(instead)}.`] : []),
    ...(sloping.length > 0 ? [`${label("slip")} on ${named(sloping)} has edges that lie neither along x nor along y, and Kratos' Boussinesq solver cannot hold the flow there. Turn the mesh so that its walls follow the axes, or choose "Linear waves".`] : []),
  ];
}

/** The scheme that runs when the solution type does not have the chosen one. */
export function shallowWaterNotes(decl: ProblemtypeDeclaration, values: Record<string, JsonValue>): string[] {
  if (decl.id.replace(/_py$/, "") !== "shallowWater") return [];
  const own = values.solver === "boussinesq_solver" ? "Adams-Moulton" : values.solver === "wave_solver" ? "cn" : undefined;
  if (values.scheme === "bdf" || values.scheme === own) return [];
  return ["The solution type does not have the chosen time scheme, so the case runs with BDF."];
}

export function shallowBoundariesPy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: walls and water levels of
# shallow water that Kratos does not hold.
import math

import KratosMultiphysics as Kratos
import KratosMultiphysics.ShallowWaterApplication as Shallow
from KratosMultiphysics.assign_scalar_variable_process import AssignScalarVariableProcess

# Edges that turn by more than this at a node make a corner.
CORNER = math.radians(45.0)


def Factory(settings, model):
    parameters = settings["Parameters"]
    return (WaveWallsProcess if parameters.Has("wall_parts") else WaterLevelProcess)(model, parameters)


class WaveWallsProcess(Kratos.Process):
    """No flow through the walls. Kratos turns the flow rate into the directions of a
    wall, but the wave solvers solve for the velocity."""

    def __init__(self, model, settings):
        super().__init__()
        self.parts = [model[name] for name in settings["wall_parts"].GetStringArray()]
        self.held = [model[name] for name in settings["held_parts"].GetStringArray()]

    def ExecuteBeforeSolutionLoop(self):
        # A velocity that the case sets goes before the wall at a shared node.
        skip = {node.Id for part in self.held for node in part.Nodes}
        across = {}
        for part in self.parts:
            for face in part.Conditions:
                a, b = face.GetNodes()[0], face.GetNodes()[1]
                x, y = b.Y - a.Y, a.X - b.X
                length = math.hypot(x, y)
                for node in (a, b):
                    if node.Id not in skip and length > 0.0:
                        across.setdefault(node.Id, (node, {}))[1][face.Id] = (x / length, y / length, length)
        root = self.parts[0].GetRootModelPart()
        next_id = 1 + max((c.Id for c in root.MasterSlaveConstraints), default=0)
        for node, edges in across.values():
            edges = list(edges.values())
            first = edges[0]
            turn = min(abs(first[0] * e[0] + first[1] * e[1]) for e in edges)
            if turn < math.cos(CORNER):
                node.Fix(Kratos.VELOCITY_X)
                node.Fix(Kratos.VELOCITY_Y)
                continue
            # The nodes of an edge can come in either order.
            signs = [1.0 if first[0] * e[0] + first[1] * e[1] >= 0.0 else -1.0 for e in edges]
            x = sum(s * e[0] * e[2] for s, e in zip(signs, edges))
            y = sum(s * e[1] * e[2] for s, e in zip(signs, edges))
            small = 1e-9 * math.hypot(x, y)
            if abs(y) <= small:
                node.Fix(Kratos.VELOCITY_X)
            elif abs(x) <= small:
                node.Fix(Kratos.VELOCITY_Y)
            else:
                follows, leads, factor = (Kratos.VELOCITY_X, Kratos.VELOCITY_Y, -y / x) if abs(x) > abs(y) else (Kratos.VELOCITY_Y, Kratos.VELOCITY_X, -x / y)
                root.CreateNewMasterSlaveConstraint("LinearMasterSlaveConstraint", next_id, node, leads, node, follows, factor, 0.0)
                next_id += 1


class WaterLevelProcess(Kratos.Process):
    """The depth at an open boundary: the water level minus the height of the bed."""

    def __init__(self, model, settings):
        super().__init__()
        level = settings["level_part"].Clone()
        self.part = model[level["model_part_name"].GetString()]
        self.interval = Kratos.IntervalUtility(level) if level.Has("interval") else None
        level.AddString("variable_name", "FREE_SURFACE_ELEVATION")
        level.AddBool("constrained", False)
        self.level = AssignScalarVariableProcess(model, level)

    def _acts(self):
        return self.interval is None or self.interval.IsInInterval(self.part.ProcessInfo[Kratos.TIME])

    def ExecuteInitializeSolutionStep(self):
        if not self._acts():
            return
        self.level.ExecuteInitializeSolutionStep()
        for node in self.part.Nodes:
            level = node.GetSolutionStepValue(Shallow.FREE_SURFACE_ELEVATION)
            node.SetSolutionStepValue(Shallow.HEIGHT, max(0.0, level - node.GetSolutionStepValue(Shallow.TOPOGRAPHY)))
            node.Fix(Shallow.HEIGHT)

    def ExecuteFinalizeSolutionStep(self):
        if self._acts():
            Kratos.VariableUtils().ApplyFixity(Shallow.HEIGHT, False, self.part.Nodes)
`;
}
