import test from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { beamLocalAxes, buildBeamDrawing } from "../parser/render/sections";
import { caseBeamProfiles, matchBeamProfiles, sweepBeamProfiles } from "../parser/caseBeamProfiles";
import { sectionProperties } from "../problemtype/beamSection";
import type { MaterialAssignment } from "../problemtype/types";

const model = parseMdpa(`Begin Nodes
1 0 0 0
2 2 0 0
3 4 0 0
End Nodes
Begin Elements CrLinearBeamElement3D2N
7 1 1 1
8 1 1 2
9 2 2 3
End Elements
Begin Conditions LineCondition3D2N
8 1 1 2
End Conditions
Begin ElementalData LOCAL_AXIS_2
8 [3](0, 0, 1)
End ElementalData
Begin SubModelPart Frame
  Begin SubModelPartElements
    8
  End SubModelPartElements
End SubModelPart`);
const options = { includeConditions: true, fallbackDiameter: 1 };
const frames = beamLocalAxes(model, options);
const drawing = buildBeamDrawing(model, options);
const material: MaterialAssignment = {
  lawId: "beam_3d", smpPath: "Frame",
  values: { sectionShape: "box", sectionHeight: 0.4, sectionWidth: 0.2, sectionWall: 0.02 },
};

test("a rolled hollow section replaces just its element, skipping degenerate lines and same-ID conditions", () => {
  const profiles = caseBeamProfiles(model, [material], 16);
  const matched = matchBeamProfiles(profiles, frames, drawing.profiles.length);
  assert.deepEqual([...matched.keys()], [0]);
  const { points, polys } = sweepBeamProfiles(drawing, frames, matched, 1);
  assert.equal(points.length, 16 * 3);
  assert.equal(polys.length, 32 * 4);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6);
  near(points[1], 0.1);
  near(points[2], -0.2);
  near(points[8 * 3 + 1], 0.08);
  near(points[8 * 3 + 2], -0.18);
  // A watertight sweep has a reverse edge for every directed edge.
  const edges = new Set<string>();
  for (let i = 0; i < polys.length; i += 4) {
    assert.equal(polys[i], 3);
    const [a, b, c] = polys.subarray(i + 1, i + 4);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      assert.ok(u < 16 && u !== v);
      edges.add(u + ":" + v);
    }
  }
  assert.equal(edges.size, 96);
  for (const edge of edges) assert.ok(edges.has(edge.split(":").reverse().join(":")));
});

test("an I and a channel section sweep to closed solids of their own volume", () => {
  const dimensions = { sectionWidth: 0.2, sectionHeight: 0.4, sectionWall: 0.02, sectionFlange: 0.03 };
  for (const [sectionShape, sectionRadius, corners] of [["i", 0, 12], ["i", 0.02, 28], ["u", 0, 8], ["u", 0.02, 16]] as const) {
    const values = { ...dimensions, sectionShape, sectionRadius };
    const matched = matchBeamProfiles(caseBeamProfiles(model, [{ ...material, values }], 16), frames, drawing.profiles.length);
    const { points, polys } = sweepBeamProfiles(drawing, frames, matched, 1);
    const used = new Set(polys.filter((_, i) => i % 4)), at = (i: number): number[] => [...points.subarray(3 * i, 3 * i + 3)];
    assert.ok(used.size <= 2 * corners + 8 && used.size >= 2 * corners, `${sectionShape}: ${used.size} corners`);
    const edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < polys.length; i += 4) {
      const t = [...polys.subarray(i + 1, i + 4)], [a, b, c] = t.map(at);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      t.forEach((u, k) => edges.set(`${u}:${t[(k + 1) % 3]}`, (edges.get(`${u}:${t[(k + 1) % 3]}`) ?? 0) + 1));
    }
    for (const [edge, count] of edges) assert.equal(count + (edges.get(edge.split(":").reverse().join(":")) ?? 0), 2);
    const area = sectionProperties(values)!.CROSS_AREA;
    assert.ok(Math.abs(volume / (2 * area) - 1) < 2e-3, `${sectionShape}: ${volume} for ${2 * area}`);
  }
});

test("solid and hollow sweeps follow a warped chord, scaling only the transverse dimensions", () => {
  const warp = { ...options, coordOf: (id: number) => [0, id === 1 ? 0 : 6, 0] as const };
  const beam = buildBeamDrawing(model, warp);
  const axes = beamLocalAxes(model, warp);
  for (const sectionShape of ["rectangle", "ellipse", "circle", "pipe"]) {
    const values = { ...material.values, sectionShape, sectionDiameter: 0.4 };
    const profiles = caseBeamProfiles(model, [{ ...material, values }], 16);
    const matched = matchBeamProfiles(profiles, axes, beam.profiles.length);
    const { points, polys } = sweepBeamProfiles(beam, axes, matched, 2);
    assert.equal(polys.length / 4, sectionShape === "rectangle" ? 12 : sectionShape === "pipe" ? 128 : 60);
    assert.equal(Math.max(...points.filter((_, i) => i % 3 === 1)), 6);
    assert.ok(Math.abs(Math.max(...points.filter((_, i) => i % 3 === 2)) - 0.4) < 1e-6);
  }
});

test("unresolved, ambiguous, custom and invalid profiles leave the native drawing alone", () => {
  for (const materials of [[material, material], [{ ...material, smpPath: "Unknown" }],
    [{ ...material, values: { sectionShape: "custom" } }],
    [{ ...material, values: { ...material.values, sectionWall: 0 } }]]) {
    assert.equal(caseBeamProfiles(model, materials, 16).size, 0);
  }
});
