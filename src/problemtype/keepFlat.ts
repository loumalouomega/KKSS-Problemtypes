import type { ConstraintBlock } from "../parser/constraintsParser";

type Vec = [number, number, number];
type Point = { id: number; xyz: Vec };
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const norm = (v: Vec) => Math.hypot(...v);
const dofs = ["DISPLACEMENT_X", "DISPLACEMENT_Y", "DISPLACEMENT_Z"];

/** Small rotations: the normal displacement must be affine in the initial
 * plane. Leave the two tangential components independent at every node. */
export function keepFlatBlock(points: Point[], path: string, firstId: number): ConstraintBlock {
  const label = `Keep flat "${path}"`;
  if (points.length < 4) throw new Error(`${label} needs at least four nodes to constrain a face.`);
  if (points.some(p => !p.xyz.every(Number.isFinite))) throw new Error(`${label} has invalid coordinates.`);

  // Two farthest-point sweeps give a long baseline. Maximise the triangle
  // height in a third pass. Break ties by ID independently of input order.
  function farthest(distance: (p: Vec) => number) {
    let best = points[0], max = -1;
    for (const p of points) {
      const d = distance(p.xyz);
      if (d > max || (d === max && p.id < best.id)) { best = p; max = d; }
    }
    return best;
  }
  const seed = points.reduce((a, b) => a.id < b.id ? a : b, points[0]);
  const a = farthest(p => norm(sub(p, seed.xyz)));
  const b = farthest(p => norm(sub(p, a.xyz)));
  const u = sub(b.xyz, a.xyz);
  const c = farthest(p => norm(cross(u, sub(p, a.xyz))));
  const v = sub(c.xyz, a.xyz);
  const n = cross(u, v);
  const area = norm(n);
  const tolerance = 1e-6 * norm(u);
  if (area <= tolerance * norm(u)) throw new Error(`${label} needs three well-separated non-collinear reference nodes.`);
  let deviation = 0;
  for (const p of points) deviation = Math.max(deviation, Math.abs(dot(n, sub(p.xyz, a.xyz))) / area);
  if (deviation > tolerance) {
    throw new Error(`${label} is not planar. Maximum deviation ${deviation.toPrecision(5)} exceeds ${tolerance.toPrecision(5)} in mesh units.`);
  }

  // Solve n·u_i = sum(lambda_j n·u_j) for the largest normal component.
  // For an inclined face, the other DOFs of node i are also masters.
  const pivot = [1, 2].reduce((i, j) => Math.abs(n[j]) > Math.abs(n[i]) ? j : i, 0);
  const axes = [0, 1, 2].filter(j => n[j] !== 0);
  const local = axes.filter(j => j !== pivot);
  const ratio = (j: number) => n[j] / n[pivot];
  const refs = [a, b, c];
  const rows: ConstraintBlock["rows"] = [];
  for (const p of points) {
    if (refs.includes(p)) continue;
    const w = sub(p.xyz, a.xyz);
    const beta = dot(cross(w, v), n) / (area * area);
    const gamma = dot(cross(u, w), n) / (area * area);
    const lambda = [1 - beta - gamma, beta, gamma];
    rows.push({
      kind: "linear", id: firstId + rows.length, constant: 0, slaveIds: [p.id],
      masterIds: [...refs.flatMap(r => axes.map(() => r.id)), ...local.map(() => p.id)],
      weights: [...lambda.flatMap(value => axes.map(j => value * ratio(j))), ...local.map(j => -ratio(j))],
    });
  }
  const variables = [dofs[pivot], ...refs.flatMap(() => axes.map(j => dofs[j])), ...local.map(j => dofs[j])];
  return { name: "LinearMasterSlaveConstraint", variables, rows };
}
