/**
 * Hinged ends of beam members (roadmap item 131).
 *
 * Kratos' linear corotational beam releases an end rotation listed in the
 * element's `CONDENSED_DOF_LIST`. The user picks a part made of members; this
 * module finds where each member ends, writes the list for those elements, and
 * refuses a frame that the hinges leave free to move, by naming the node.
 */
import type { MdpaModel } from "../parser/types";
import { beamLocalAxesTs } from "../parser/render/sections";
import { collectIds, findSubModelPart, subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { Assignment, CaseState, GenContext, JsonObject } from "./types";

export const MEMBER_HINGES = "memberHinges";
export const MEMBER_HINGES_MODULE = "kkss_member_hinges";

type Vec = readonly [number, number, number];
interface Bar { id: number; nodes: [number, number]; frame: [Vec, Vec, Vec] }
/** One released end: the element, which of its two nodes, and the local axes (1 = y, 2 = z). */
export interface HingedEnd { element: number; end: 0 | 1; node: number; axes: (1 | 2)[] }

/** Two elements in line, within about one degree, are one member. */
const IN_LINE = Math.cos(Math.PI / 180);
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const inLine = (a: Bar, b: Bar): boolean => Math.abs(dot(a.frame[0], b.frame[0])) > IN_LINE;

function bars(model: MdpaModel): Bar[] {
  const { x, y, z, order } = beamLocalAxesTs(model);
  const at = (v: Float32Array, i: number): Vec => [v[3 * i], v[3 * i + 1], v[3 * i + 2]];
  return order.map(({ block, index }, i) => ({
    id: block.entityIds[index],
    nodes: [block.connectivity[index * block.stride], block.connectivity[index * block.stride + 1]],
    frame: [at(x, i), at(y, i), at(z, i)],
  }));
}

function byNode(list: Bar[]): Map<number, Bar[]> {
  const out = new Map<number, Bar[]>();
  for (const b of list) for (const n of b.nodes) out.set(n, [...(out.get(n) ?? []), b]);
  return out;
}

function coordinates(model: MdpaModel): (node: number) => Vec {
  const row = new Map<number, number>();
  model.nodeIds.forEach((id, i) => row.set(id, i));
  return (node) => { const i = 3 * row.get(node)!; return [model.coords[i], model.coords[i + 1], model.coords[i + 2]]; };
}

/** The ends one assignment releases, or why there are none. */
export function hingedEnds(model: MdpaModel, a: Pick<Assignment, "smpPath" | "values">, domainSize: 2 | 3): HingedEnd[] | string {
  const part = findSubModelPart(model, a.smpPath);
  const sets = { elements: new Set<number>(), conditions: new Set<number>(), geometries: new Set<number>(), nodes: new Set<number>() };
  if (part) collectIds(part, sets);
  const mine = bars(model).filter((b) => sets.elements.has(b.id));
  if (mine.length === 0) return "the part has no beam elements. Pick the part that holds the members, not their end nodes.";
  const at = coordinates(model), near = byNode(mine);
  /** The member's next element across `node`, when it goes straight on. */
  const next = (b: Bar, node: number): Bar | undefined => {
    const both = near.get(node)!;
    const other = both.length === 2 ? both.find((o) => o !== b) : undefined;
    return other && inLine(b, other) ? other : undefined;
  };
  const farEnd = (b: Bar, from: number): number => {
    let bar = b, node = from;
    for (let steps = 0; steps <= mine.length; steps++) {
      node = bar.nodes[0] === node ? bar.nodes[1] : bar.nodes[0];
      const on = next(bar, node);
      if (!on) break;
      bar = on;
    }
    return node;
  };
  const isLower = (p: Vec, q: Vec): boolean => {
    const tolerance = 1e-6 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    for (let k = 0; k < 3; k++) if (Math.abs(p[k] - q[k]) > tolerance) return p[k] < q[k];
    return true;
  };
  const which = a.values.ends ?? "both";
  const axes: (1 | 2)[] = domainSize === 2 || a.values.axes === "z" ? [2] : a.values.axes === "y" ? [1] : [1, 2];
  const out: HingedEnd[] = [];
  for (const b of mine) {
    for (const end of [0, 1] as const) {
      const node = b.nodes[end];
      if (next(b, node)) continue;
      if (which !== "both" && isLower(at(node), at(farEnd(b, node))) !== (which === "low")) continue;
      out.push({ element: b.id, end, node, axes });
    }
  }
  return out;
}

const AXES = ["X", "Y", "Z"];
/** Supports the stability check does not follow. */
const OTHER_HOLDS = new Set(["spring", "rollerXY", "rigidLink", "cyclicLink", "keepFlat", "restsOn"]);
const MAX_JOINTS = 600;

/** How a frame with these hinges can still move, if it can; `unchecked` says why that is not known. */
export function frameMotion(model: MdpaModel, assignments: Assignment[], ends: HingedEnd[], domainSize: 2 | 3): { motion?: string; unchecked?: string } {
  if (assignments.some((a) => OTHER_HOLDS.has(a.conditionId))) return { unchecked: "it has springs, links or other special supports" };
  const all = bars(model), at = coordinates(model), near = byNode(all);
  if (model.blocks.some((b) => b.kind === "Elements" && b.count > 0) && all.length !== model.blocks.reduce((n, b) => n + (b.kind === "Elements" ? b.count : 0), 0)) {
    return { unchecked: "it is not made of beams only" };
  }
  const held = new Map<number, boolean[]>();
  for (const a of assignments) {
    if (a.conditionId !== "displacement" && a.conditionId !== "rotation") continue;
    const c = a.values.constrained ?? true, shift = a.conditionId === "rotation" ? 3 : 0;
    for (const n of subModelPartNodeIds(model, a.smpPath) ?? []) {
      const h = held.get(n) ?? new Array<boolean>(6).fill(false);
      for (const k of [0, 1, 2]) if (Array.isArray(c) ? c[k] : c) h[shift + k] = true;
      held.set(n, h);
    }
  }
  const released = new Map<string, Set<number>>();
  for (const e of ends) {
    const key = `${e.element}:${e.end}`, axes = released.get(key) ?? new Set<number>();
    e.axes.forEach((x) => axes.add(x));
    released.set(key, axes);
  }
  const endOf = (b: Bar, node: number): 0 | 1 => (b.nodes[0] === node ? 0 : 1);
  // A node inside a straight, unhinged and unsupported stretch changes nothing.
  const joint = (n: number): boolean => {
    const both = near.get(n)!;
    return both.length !== 2 || held.has(n) || !inLine(both[0], both[1]) || Math.abs(dot(both[0].frame[1], both[1].frame[1])) < IN_LINE || both.some((b) => released.has(`${b.id}:${endOf(b, n)}`));
  };
  const joints = [...near.keys()].filter(joint);
  if (joints.length > MAX_JOINTS) return { unchecked: `it has more than ${MAX_JOINTS} joints` };
  const index = new Map(joints.map((n, i) => [n, i]));
  const size = Math.max(...[0, 1, 2].map((k) => model.bounds.max[k] - model.bounds.min[k])) || 1;
  const count = 6 * joints.length;
  const K = Array.from({ length: count }, () => new Float64Array(count));
  const seen = new Set<Bar>();
  for (const start of joints) {
    for (const first of near.get(start)!) {
      if (seen.has(first)) continue;
      seen.add(first);
      let bar = first, node = start;
      for (;;) {
        node = bar.nodes[0] === node ? bar.nodes[1] : bar.nodes[0];
        if (index.has(node)) break;
        bar = near.get(node)!.find((o) => o !== bar)!;
        seen.add(bar);
      }
      const p = at(start), q = at(node), length = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / size;
      const x: Vec = [(q[0] - p[0]) / size / length, (q[1] - p[1]) / size / length, (q[2] - p[2]) / size / length];
      const same = dot(x, first.frame[0]) > 0 ? 1 : -1, y = first.frame[1], z = first.frame[2].map((v) => v * same) as unknown as Vec;
      const free = [...(released.get(`${first.id}:${endOf(first, start)}`) ?? [])].map((a) => 3 + a).concat([...(released.get(`${bar.id}:${endOf(bar, node)}`) ?? [])].map((a) => 9 + a));
      addBar(K, 6 * index.get(start)!, 6 * index.get(node)!, [x, y, z], barStiffness(length, free));
    }
  }
  const fixed = (n: number, k: number): boolean => held.get(n)?.[k] === true || (domainSize === 2 && (k === 2 || k === 3 || k === 4));
  const loose = firstFreeMotion(K, joints.flatMap((n) => [0, 1, 2, 3, 4, 5].map((k) => fixed(n, k))));
  if (loose === undefined) return {};
  const node = joints[Math.floor(loose / 6)], k = loose % 6;
  const where = at(node).map((v) => Number(v.toPrecision(4))).join(", ");
  return { motion: `Node ${node} at (${where}) can ${k < 3 ? `move along ${AXES[k]}` : `turn about ${AXES[k - 3]}`} without resistance` };
}

/** 12 × 12 stiffness of a beam with unit section, in its own axes, with the `free` rotations condensed out. */
function barStiffness(L: number, free: number[]): Float64Array[] {
  const k = Array.from({ length: 12 }, () => new Float64Array(12));
  const put = (i: number, j: number, v: number): void => { k[i][j] = v; k[j][i] = v; };
  for (const i of [0, 3]) { put(i, i, 1 / L); put(i + 6, i + 6, 1 / L); put(i, i + 6, -1 / L); }
  for (const [u, r, s] of [[1, 5, 1], [2, 4, -1]]) {
    put(u, u, 12 / L ** 3); put(u + 6, u + 6, 12 / L ** 3); put(u, u + 6, -12 / L ** 3);
    put(u, r, (s * 6) / L ** 2); put(u, r + 6, (s * 6) / L ** 2); put(u + 6, r, (-s * 6) / L ** 2); put(u + 6, r + 6, (-s * 6) / L ** 2);
    put(r, r, 4 / L); put(r + 6, r + 6, 4 / L); put(r, r + 6, 2 / L);
  }
  for (const f of free) {
    const pivot = k[f][f], row = Float64Array.from(k[f]);
    if (pivot > 1e-9 / L) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) k[i][j] -= (row[i] * row[j]) / pivot;
    for (let i = 0; i < 12; i++) k[i][f] = k[f][i] = 0;
  }
  return k;
}

function addBar(K: Float64Array[], a: number, b: number, frame: [Vec, Vec, Vec], k: Float64Array[]): void {
  const base = [a, a + 3, b, b + 3];
  for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let v = 0;
    for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) v += frame[m][i] * k[3 * p + m][3 * q + n] * frame[n][j];
    K[base[p] + i][base[q] + j] += v;
  }
}

/** The first unknown that nothing resists once the ones before it are eliminated. */
function firstFreeMotion(K: Float64Array[], fixed: boolean[]): number | undefined {
  const diagonal = K.map((r, i) => r[i]);
  for (let p = 0; p < K.length; p++) {
    if (fixed[p]) continue;
    if (!(K[p][p] > 1e-9 * diagonal[p])) return p;
    for (let i = p + 1; i < K.length; i++) {
      if (fixed[i] || K[i][p] === 0) continue;
      const f = K[i][p] / K[p][p];
      for (let j = p + 1; j < K.length; j++) K[i][j] -= f * K[p][j];
    }
  }
  return undefined;
}

export interface MemberHingesPlan { ends: HingedEnd[]; problems: string[]; notes: string[] }

export function planMemberHinges(model: MdpaModel, ctx: GenContext, state: CaseState): MemberHingesPlan {
  const plan: MemberHingesPlan = { ends: [], problems: [], notes: [] };
  const mine = state.assignments.filter((a) => a.conditionId === MEMBER_HINGES);
  if (mine.length === 0) return plan;
  if (ctx.values.elementBase !== "CrLinearBeamElement") plan.problems.push("Hinged ends need the element formulation “Beam small displacements (corotational)”. Kratos ignores them on every other beam.");
  if (ctx.values.solverType !== "static" || ctx.values.analysisType !== "linear") plan.problems.push("Hinged ends work in linear static analyses only.");
  if (ctx.values.portal || state.parallel || (state.stages?.length ?? 0) > 1) plan.problems.push("Hinged ends cannot be combined with portal frames, parallel runs or stages.");
  const domainSize = ctx.domainSize === 2 ? 2 : 3;
  for (const a of mine) {
    const ends = hingedEnds(model, a, domainSize);
    if (typeof ends === "string") plan.problems.push(`Hinged ends "${a.smpPath}": ${ends}`);
    else plan.ends.push(...ends);
  }
  if (plan.problems.length > 0) return plan;
  const { motion, unchecked } = frameMotion(model, state.assignments, plan.ends, domainSize);
  if (motion) plan.problems.push(`The frame is not stable: ${motion}. Remove a hinge there, or add a support.`);
  else if (unchecked) plan.notes.push(`The frame's stability was not checked, because ${unchecked}. A frame with too many hinges gives no result or a meaningless one.`);
  plan.notes.push(`Hinged ends: ${new Set(plan.ends.map((e) => `${e.element}:${e.end}`)).size} member ends turn freely.`);
  return plan;
}

/** The process that marks the elements before the first solve. */
export function memberHingesProcess(ends: HingedEnd[], domainSize: 2 | 3, modelPartName: string): JsonObject {
  const elements: Record<string, number[]> = {};
  for (const e of ends) {
    const dofs = domainSize === 2 ? [3 * e.end + 2] : e.axes.map((axis) => 6 * e.end + 3 + axis);
    elements[e.element] = [...new Set([...(elements[e.element] ?? []), ...dofs])].sort((a, b) => a - b);
  }
  return { python_module: MEMBER_HINGES_MODULE, process_name: "MemberHingesProcess", Parameters: { model_part_name: modelPartName, elements } };
}

export function memberHingesPy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: hinged ends of beam members.
# Each element lists the end rotations that transmit no moment.
import KratosMultiphysics as Kratos
import KratosMultiphysics.StructuralMechanicsApplication as KratosSM


def Factory(settings, model):
    return MemberHingesProcess(model, settings["Parameters"])


class MemberHingesProcess(Kratos.Process):
    def __init__(self, model, settings):
        super().__init__()
        self.model_part = model[settings["model_part_name"].GetString()]
        self.elements = settings["elements"]

    def ExecuteInitialize(self):
        for element_id, dofs in self.elements.items():
            element = self.model_part.GetElement(int(element_id))
            free = set(dofs.GetVector())
            if element.Has(KratosSM.CONDENSED_DOF_LIST):  # hinges the mesh brought along
                free.update(element.GetValue(KratosSM.CONDENSED_DOF_LIST))
            element.SetValue(KratosSM.CONDENSED_DOF_LIST, Kratos.Vector(sorted(free)))
`;
}
