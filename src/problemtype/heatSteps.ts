/**
 * The time steps of a transient heat case. Kratos steps halfway between the old and
 * the new temperatures (θ = 0.5) unless told otherwise. That is accurate, but a
 * pattern that should have died out within one step keeps its size and changes sign
 * instead, so after a sudden change the temperatures of small cells can swing around
 * the right value for hundreds of steps. With θ = 1 such patterns vanish.
 *
 * Pure: no vscode / DOM / fs.
 */
import { VtkCellType as C } from "../parser/geometryMap";
import { collectIds, findSubModelPart } from "../parser/subModelPartExtract";
import type { MdpaModel } from "../parser/types";
import { asNum, asStr } from "./api";
import { splitToSimplices } from "./simplexCaseMesh";
import type { FieldSpec, JsonObject, JsonValue, MaterialAssignment } from "./types";

const DAMPED = "backward_euler";

export const TIME_SCHEME_FIELD: FieldSpec = {
  id: "timeScheme", label: "Time scheme", type: "enum", default: "crank_nicolson", group: "time", visibleWhen: { field: "solverType", equals: "transient" },
  options: [{ value: "crank_nicolson", label: "Crank-Nicolson (θ = 0.5)" }, { value: DAMPED, label: "Backward Euler (θ = 1)" }],
  help: "Crank-Nicolson is the more accurate of the two with short steps. With long steps its temperatures can swing around the right value; Backward Euler damps that, and suits runs towards a steady state.",
};

/** Left out for θ = 0.5, which is what Kratos does without it. */
export const transientParameters = (values: Record<string, JsonValue>): JsonObject =>
  asStr(values.solverType, "transient") === "transient" && values.timeScheme === DAMPED
    ? { transient_parameters: { dynamic_tau: 1, theta: 1, cross_wind_stabilization_factor: 0 } }
    : {};

/**
 * The part of the fastest pattern that may be left at the end of a run. In Kratos, a
 * block of 16 x 16 x 16 cells heated at once by 100 K on its faces was 0.02 K off
 * where this part was 0.5, and 0.12 K where it was 0.73.
 */
const LEFT = 0.5;

/**
 * An upper bound for the fastest decay of a temperature pattern on a triangle or
 * tetrahedron with a diffusivity of 1, a sixth too high for the pieces of a cube. No
 * pattern on the whole mesh decays faster than on its fastest cell.
 */
function decay(x: ArrayLike<number>, at: number[]): number {
  const solid = at.length === 4, sides = solid ? [0, 1, 2, 1, 3, 2, 0, 2, 3, 0, 3, 1] : [0, 1, 2, 1, 2, 0, 2, 0, 1];
  // The sum of n·nᵀ over the normals of the faces, or over the edges of a triangle.
  let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0, size = 0;
  for (let f = 0; f < sides.length; f += 3) {
    const a = at[sides[f]], b = at[sides[f + 1]], c = at[sides[f + 2]];
    const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
    const px = uy * vz - uz * vy, py = uz * vx - ux * vz, pz = ux * vy - uy * vx;
    const nx = solid ? px : ux, ny = solid ? py : uy, nz = solid ? pz : uz;
    xx += nx * nx; yy += ny * ny; zz += nz * nz; xy += nx * ny; yz += ny * nz; zx += nz * nx;
    // Six times the volume, or twice the area, squared.
    if (f === 0) size = solid ? (px * (x[at[3]] - x[a]) + py * (x[at[3] + 1] - x[a + 1]) + pz * (x[at[3] + 2] - x[a + 2])) ** 2 : px * px + py * py + pz * pz;
  }
  return ((solid ? 20 : 12) * Math.sqrt(xx * xx + yy * yy + zz * zz + 2 * (xy * xy + yz * yz + zx * zx))) / size;
}

/**
 * The fastest decay [1/s] of a temperature pattern on the triangles or tetrahedra
 * that a thermal case solves on, from the materials that can be read; 0 when none can.
 */
export function fastestDecay(mesh: MdpaModel, materials: Pick<MaterialAssignment, "smpPath" | "values">[]): number {
  const { model } = splitToSimplices(mesh);
  const at = new Map(Array.from(model.nodeIds, (id, i) => [id, 3 * i]));
  const cells = model.blocks.filter((b) => b.kind === "Elements" && (b.vtkCellType === C.TRIANGLE || b.vtkCellType === C.TETRA));
  let fastest = 0;
  for (const m of materials) {
    const [k, rho, c] = ["CONDUCTIVITY", "DENSITY", "SPECIFIC_HEAT"].map((id) => asNum(m.values[id], Number.NaN)), part = findSubModelPart(model, m.smpPath);
    if (!part || !(k > 0 && rho > 0 && c > 0)) continue;
    const ids = { elements: new Set<number>(), conditions: new Set<number>(), geometries: new Set<number>(), nodes: new Set<number>() };
    collectIds(part, ids);
    for (const { entityIds, connectivity, stride, count } of cells) {
      const corners = new Array<number>(stride);
      for (let e = 0; e < count; e++) {
        if (!ids.elements.has(entityIds[e])) continue;
        for (let n = 0; n < stride; n++) corners[n] = at.get(connectivity[e * stride + n])!;
        const rate = (k / (rho * c)) * decay(model.coords, corners);
        if (Number.isFinite(rate) && rate > fastest) fastest = rate;
      }
    }
  }
  return fastest;
}

/** Said when swings that start with the run can last until its end. */
export function heatStepNotes(model: MdpaModel, values: Record<string, JsonValue>, materials: Pick<MaterialAssignment, "smpPath" | "values">[]): string[] {
  // Thermo-mechanical cases keep their thermal settings behind a prefix, and the clock in front of it.
  const prefix = "t_timeScheme" in values ? "t_" : "";
  if (!(`${prefix}timeScheme` in values) || values[`${prefix}solverType`] !== "transient" || values[`${prefix}timeScheme`] === DAMPED) return [];
  const step = asNum(values.timeStep, 0.1), time = asNum(values.endTime, 1) - asNum(values.startTime, 0);
  if (!(step > 0 && time > 0)) return [];
  const rate = fastestDecay(model, materials), x = rate * step;
  if (x <= 2 || ((x - 2) / (x + 2)) ** Math.max(1, Math.round(time / step)) <= LEFT) return [];
  // The step with which a tenth of the fastest pattern is left at the end.
  const enough = Math.sqrt((4 * time) / (rate * Math.log(10)));
  return [`Steps of ${step} s are long for the smallest cells. After a sudden change, temperatures there can swing around the right value until the end of the run. Set Time scheme to "${TIME_SCHEME_FIELD.options![1].label}", which damps the swings, or use steps of at most ${Number(Math.min(enough, step / 2).toPrecision(2))} s.`];
}
