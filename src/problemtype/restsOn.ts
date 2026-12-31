/**
 * "Rests on": a support that pushes but does not pull.
 *
 * The part's nodes are held at a rigid floor. After each solve, a node the floor
 * would have to pull is released and a free node that went into the floor is held
 * again, until nothing changes. Holding a node is an ordinary fixed displacement,
 * so there is no contact stiffness to choose.
 */
import type { MdpaModel } from "../parser/types";
import { subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { Assignment, CaseState, GenContext, JsonObject, JsonValue } from "./types";

export const RESTS_ON = "restsOn";
export const RESTS_ON_MODULE = "kkss_rests_on";
export const RESTS_ON_RESULTS = "kkss-rests-on-v1.json";

const AXES = ["X", "Y", "Z"] as const;

/** The floor a part rests on: across `axis`, on the side `sign` of the part, `gap` away. */
export interface Floor {
  smpPath: string;
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  gap: number;
}

export interface RestsOnResults {
  steps: { time: number; supports: { part: string; nodes: number; touching: number; force: number }[] }[];
  /** Why the run gave no result, when it did not. */
  reason?: string;
}

const partNodes = (model: MdpaModel, smpPath: string): number[] => [...(subModelPartNodeIds(model, smpPath) ?? [])];

/** The floor of one assignment, or why it cannot be found. */
export function floorOf(model: MdpaModel, a: Pick<Assignment, "smpPath" | "values">, domainSize: 2 | 3): Floor | string {
  const gap = a.values.gap ?? 0;
  if (typeof gap !== "number" || !Number.isFinite(gap) || gap < 0) return "the gap must be 0 or more.";
  const chosen = /^([+-])([XYZ])$/.exec(String(a.values.floorSide ?? "auto"));
  if (chosen) {
    const axis = AXES.indexOf(chosen[2] as "X");
    return axis < domainSize ? { smpPath: a.smpPath, axis: axis as Floor["axis"], sign: chosen[1] === "+" ? 1 : -1, gap } : "a 2D case has no Z direction.";
  }
  const row = new Map<number, number>();
  model.nodeIds.forEach((id, i) => row.set(id, i));
  const at = (id: number, axis: number) => model.coords[row.get(id)! * 3 + axis];
  const ids = partNodes(model, a.smpPath).filter((id) => row.has(id));
  const size = Math.max(...[0, 1, 2].map((axis) => { let lo = Infinity, hi = -Infinity; for (let i = axis; i < model.nodeCount * 3; i += 3) { lo = Math.min(lo, model.coords[i]); hi = Math.max(hi, model.coords[i]); } return hi - lo; }));
  const flat = [0, 1, 2].slice(0, domainSize).filter((axis) => ids.length > 1 && ids.every((id) => Math.abs(at(id, axis) - at(ids[0], axis)) <= 1e-6 * size));
  // The part's own elements lie on the other side of the face than the floor.
  const inPart = new Set(ids);
  const offset = [0, 0, 0];
  for (const block of model.blocks) {
    if (block.kind !== "Elements") continue;
    for (let e = 0; e + block.stride <= block.connectivity.length; e += block.stride) {
      const cell = Array.from(block.connectivity.subarray(e, e + block.stride));
      if (!cell.some((id) => inPart.has(id))) continue;
      for (const axis of flat) for (const id of cell) offset[axis] += at(id, axis) - at(ids[0], axis);
    }
  }
  const sides = flat.filter((axis) => Math.abs(offset[axis]) > 1e-6 * size);
  if (sides.length !== 1) return "its floor cannot be found from the shape. Choose the side the floor is on, or a flat face across X, Y or Z.";
  return { smpPath: a.smpPath, axis: sides[0] as Floor["axis"], sign: offset[sides[0]] > 0 ? -1 : 1, gap };
}

/** Conditions that hold a part in ways the check below does not follow. */
const OTHER_HOLDS = new Set(["spring", "rollerXY", "rigidLink", "cyclicLink", "keepFlat"]);

/** The way the part can still move although it rests on its floors, if any. */
export function freeMotion(model: MdpaModel, assignments: Assignment[], floors: Floor[], domainSize: 2 | 3): string | undefined {
  if (assignments.some((a) => OTHER_HOLDS.has(a.conditionId))) return undefined;
  const row = new Map<number, number>();
  model.nodeIds.forEach((id, i) => row.set(id, i));
  const first = [0, 1, 2].map((axis) => model.coords[axis]);
  let size = 0;
  for (let i = 0; i < model.nodeCount * 3; i++) size = Math.max(size, Math.abs(model.coords[i] - first[i % 3]));
  // Motions: three translations, then three turns, with lengths in units of the part.
  const gram = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  const add = (r: number[]) => r.forEach((x, i) => r.forEach((y, j) => (gram[i][j] += x * y)));
  const hold = (id: number, axis: number) => {
    const i = row.get(id);
    if (i === undefined) return;
    const [x, y, z] = [0, 1, 2].map((k) => (model.coords[i * 3 + k] - first[k]) / (size || 1));
    add([axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, ...[[0, z, -y], [-z, 0, x], [y, -x, 0]][axis]]);
  };
  for (const f of floors) for (const id of partNodes(model, f.smpPath)) hold(id, f.axis);
  for (const a of assignments) {
    if (a.conditionId !== "displacement" && a.conditionId !== "rotation") continue;
    const c = a.values.constrained ?? true;
    for (const axis of [0, 1, 2]) {
      if (!(Array.isArray(c) ? c[axis] : c)) continue;
      if (a.conditionId === "displacement") for (const id of partNodes(model, a.smpPath)) hold(id, axis);
      else add([0, 0, 0, 0, 0, 0].map((_, i) => (i === 3 + axis ? 1 : 0)));
    }
  }
  const motions = domainSize === 2 ? [0, 1, 5] : [0, 1, 2, 3, 4, 5];
  const loose = motions.filter((i) => i < 3 && gram[i][i] < 1e-12);
  if (loose.length > 0) return `slide along ${loose.map((i) => AXES[i]).join(" and ")}`;
  const m = motions.map((i) => motions.map((j) => gram[i][j]));
  for (let k = 0; k < m.length; k++) {
    let p = k;
    for (let i = k + 1; i < m.length; i++) if (m[i][i] > m[p][p]) p = i;
    [m[k], m[p]] = [m[p], m[k]];
    for (const r of m) [r[k], r[p]] = [r[p], r[k]];
    if (m[k][k] < 1e-9) return "turn";
    for (let i = k + 1; i < m.length; i++) { const f = m[i][k] / m[k][k]; for (let j = k; j < m.length; j++) m[i][j] -= f * m[k][j]; }
  }
  return undefined;
}

export interface RestsOnPlan {
  floors: Floor[];
  problems: string[];
}

export function planRestsOn(model: MdpaModel, ctx: GenContext, state: CaseState): RestsOnPlan {
  const mine = state.assignments.filter((a) => a.conditionId === RESTS_ON);
  const problems: string[] = [];
  if (mine.length === 0) return { floors: [], problems };
  if (ctx.values.solverType !== "static") problems.push("Rests on works in static analyses only.");
  if (state.contact || state.parallel || state.restart || (state.stages?.length ?? 0) > 1) problems.push("Rests on cannot be combined with contact, parallel runs, restarts or stages.");
  const domainSize = ctx.domainSize === 2 ? 2 : 3;
  const floors: Floor[] = [];
  for (const a of mine) {
    const floor = floorOf(model, a, domainSize);
    if (typeof floor === "string") problems.push(`Rests on "${a.smpPath}": ${floor}`);
    else floors.push(floor);
  }
  if (problems.length === 0) {
    const motion = freeMotion(model, state.assignments, floors, domainSize);
    if (motion) problems.push(`The part can still ${motion}: resting on a floor does not stop that. Hold it there, for example by fixing one direction at a few nodes.`);
  }
  return { floors, problems };
}

/** Whether something other than the floors holds the part, so that it may lift off completely. */
export const heldWithoutFloors = (model: MdpaModel, state: CaseState, domainSize: 2 | 3): boolean => freeMotion(model, state.assignments, [], domainSize) === undefined;

export const restsOnSettings = (floors: Floor[], held: boolean): JsonObject => ({
  held,
  floors: floors.map((f) => ({ part: f.smpPath, axis: f.axis, sign: f.sign, gap: f.gap })) as unknown as JsonValue,
});

export function parseRestsOn(text: string): RestsOnResults | undefined {
  try {
    const raw = JSON.parse(text) as RestsOnResults;
    if (!Array.isArray(raw.steps)) return undefined;
    const good = raw.steps.every((s) => Number.isFinite(s.time) && Array.isArray(s.supports) && s.supports.every((p) => typeof p.part === "string" && [p.nodes, p.touching, p.force].every(Number.isFinite)));
    return good ? { steps: raw.steps, ...(typeof raw.reason === "string" ? { reason: raw.reason } : {}) } : undefined;
  } catch {
    return undefined;
  }
}

/** The module; `base` is the import line of the analysis it extends. */
export function restsOnPy(settings: JsonObject, base: { module: string; name: string }): string {
  return `# Generated by the Kratos MDPA Preview case generator: supports that push but do not
# pull. Nodes the floor would have to pull are released, nodes that go into the floor
# are held, and the step is solved again until nothing changes.
import json
import os

import KratosMultiphysics as KM
from ${base.module} import ${base.name} as Base

SETTINGS = json.loads(${JSON.stringify(JSON.stringify(settings))})
RESULTS = "${RESTS_ON_RESULTS}"
MAX_CHANGES = 60
U = (KM.DISPLACEMENT_X, KM.DISPLACEMENT_Y, KM.DISPLACEMENT_Z)
R = (KM.REACTION_X, KM.REACTION_Y, KM.REACTION_Z)
# Middle nodes of the edges of quadratic solids: (corner, corner) of each, in node order.
RING = [(0, 1), (1, 2), (2, 3), (3, 0)]
EDGES = {
    10: (4, [(0, 1), (1, 2), (2, 0), (0, 3), (1, 3), (2, 3)]),
    15: (6, [(0, 1), (1, 2), (2, 0), (0, 3), (1, 4), (2, 5), (3, 4), (4, 5), (5, 3)]),
    20: (8, RING + [(i, i + 4) for i in range(4)] + [(a + 4, b + 4) for a, b in RING]),
}


class Floor:
    def __init__(self, part, settings):
        self.name, self.part = settings["part"], part
        self.u, self.r = U[settings["axis"]], R[settings["axis"]]
        self.sign, self.gap = settings["sign"], settings["gap"]
        # A node something else holds in this direction is left to it.
        self.nodes = [n for n in part.Nodes if not n.IsFixed(self.u)]
        self.held = {n.Id for n in self.nodes}
        self.middles = {}
        self.byId = {n.Id: n for n in self.nodes}

    def ReadEdges(self, elements):
        mine = {n.Id for n in self.nodes}
        for element in elements:
            ids = [n.Id for n in element.GetNodes()]
            if len(ids) not in EDGES or element.GetGeometry().WorkingSpaceDimension() != 3 or not mine.intersection(ids):
                continue
            corners, edges = EDGES[len(ids)]
            for i, (a, b) in enumerate(edges):
                middle = ids[corners + i]
                if middle in mine and ids[a] in mine and ids[b] in mine:
                    self.middles.setdefault(ids[a], set()).add(middle)
                    self.middles.setdefault(ids[b], set()).add(middle)

    def Hold(self):
        for n in self.nodes:
            if n.Id in self.held:
                n.Fix(self.u)
                n.SetSolutionStepValue(self.u, self.sign * self.gap)

    def Push(self, node):
        return -self.sign * node.GetSolutionStepValue(self.r)

    def Pressed(self, node):
        """Under an even pressure a corner of a quadratic face is pulled with a quarter of the
        push on a middle node beside it, so corners are judged with a share of those."""
        return self.Push(node) + 0.25 * sum(self.Push(self.byId[i]) for i in self.middles.get(node.Id, ()) if i in self.held)

    def Changes(self, force, length):
        release, hold = [], []
        for n in self.nodes:
            if n.Id in self.held:
                if self.Pressed(n) < -1e-7 * force:
                    release.append(n)
            elif self.sign * n.GetSolutionStepValue(self.u) - self.gap > 1e-9 * length:
                hold.append(n)
        return release, hold


class RestsOnAnalysis(Base):
    def Initialize(self):
        super().Initialize()
        solver = self._GetSolver()
        part = solver.GetComputingModelPart()
        main = solver.main_model_part
        self.rests_steps = []
        if os.path.exists(RESULTS):
            os.remove(RESULTS)
        self.floors = None
        lengths = [max(c) - min(c) for c in zip(*((n.X0, n.Y0, n.Z0) for n in main.Nodes))]
        length = max(lengths)
        solve = solver.SolveSolutionStep

        def Solve():
            if self.floors is None:
                self.floors = [Floor(main.GetSubModelPart(f["part"].replace("/", ".")), f) for f in SETTINGS["floors"]]
                for f in self.floors:
                    f.ReadEdges(part.Elements)
            self.Prepare()
            for _ in range(MAX_CHANGES):
                if solve() is False:
                    return False
                force = max((abs(f.Push(n)) for f in self.floors for n in f.nodes if n.Id in f.held), default=0.0)
                changes = [f.Changes(force, length) for f in self.floors]
                if not any(release or hold for release, hold in changes):
                    return True
                for f, (release, hold) in zip(self.floors, changes):
                    for n in release:
                        n.Free(f.u)
                        n.SetSolutionStepValue(f.r, 0.0)
                    f.held.difference_update(n.Id for n in release)
                    f.held.update(n.Id for n in hold)
                if not SETTINGS["held"] and not any(f.held for f in self.floors):
                    self.Stop("the part lifts off every floor it rests on. Check the direction of the loads.")
                self.Prepare()
            KM.Logger.PrintWarning("Rests on", "The touching nodes still change after 60 solves.")
            return False

        solver.SolveSolutionStep = Solve

    def Prepare(self):
        """The fixed nodes changed, so the strategy sets its system up again."""
        for f in self.floors:
            f.Hold()
        strategy = self._GetSolver()._GetSolutionStrategy()
        strategy.Clear()
        self._GetSolver().InitializeSolutionStep()

    def Stop(self, reason):
        self.Write(reason)
        raise Exception("Rests on: " + reason)

    def Write(self, reason=None):
        with open(RESULTS, "w") as file:
            json.dump({"steps": self.rests_steps, **({"reason": reason} if reason else {})}, file)

    def FinalizeSolutionStep(self):
        super().FinalizeSolutionStep()
        self.rests_steps.append({
            "time": self.time,
            "supports": [{"part": f.name, "nodes": len(f.nodes), "touching": len(f.held), "force": sum(f.Push(n) for n in f.nodes if n.Id in f.held)} for f in self.floors],
        })
        self.Write()
`;
}
