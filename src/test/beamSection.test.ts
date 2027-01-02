import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionProperties } from "../problemtype/beamSection";

const near = (a: number, b: number, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${a} != ${b}`);

test("section properties match the textbook values", () => {
  const rect = sectionProperties({ sectionShape: "rectangle", sectionWidth: 0.1, sectionHeight: 0.2 })!;
  near(rect.CROSS_AREA, 0.02);
  near(rect.I33, (0.1 * 0.2 ** 3) / 12);
  near(rect.I22, (0.2 * 0.1 ** 3) / 12);
  // Timoshenko's table: k = 0.229 for a 2:1 rectangle, 0.1406 for a square.
  near(rect.TORSIONAL_INERTIA, 0.229 * 0.2 * 0.1 ** 3, 0.01);
  near(sectionProperties({ sectionShape: "rectangle", sectionWidth: 1, sectionHeight: 1 })!.TORSIONAL_INERTIA, 0.1406, 0.01);
  const circle = sectionProperties({ sectionShape: "circle", sectionDiameter: 0.1 })!;
  near(circle.TORSIONAL_INERTIA, (Math.PI * 0.1 ** 4) / 32);
  const pipe = sectionProperties({ sectionShape: "pipe", sectionDiameter: 0.1, sectionWall: 0.01 })!;
  near(pipe.I22, (Math.PI * (0.1 ** 4 - 0.08 ** 4)) / 64);
  const ellipse = sectionProperties({ sectionShape: "ellipse", sectionWidth: 0.1, sectionHeight: 0.1 })!;
  near(ellipse.TORSIONAL_INERTIA, circle.TORSIONAL_INERTIA);
  near(sectionProperties({ sectionShape: "box", sectionWidth: 0.1, sectionHeight: 0.1, sectionWall: 0.001 })!.TORSIONAL_INERTIA, 0.099 ** 3 * 0.001);
  assert.equal(sectionProperties({ CROSS_AREA: 1 }), undefined);
});

test("a wall thicker than the section allows is refused", () => {
  assert.throws(() => sectionProperties({ sectionShape: "pipe", sectionDiameter: 0.1, sectionWall: 0.05 }), /does not fit/);
  assert.throws(() => sectionProperties({ sectionShape: "rectangle", sectionWidth: 0, sectionHeight: 1 }), /positive number/);
});

test("sectionProfilePolygon returns true outer and inner contours for beam shapes (item 129)", async () => {
  const { sectionProfilePolygon } = await import("../problemtype/beamSection");
  assert.equal(sectionProfilePolygon({ sectionShape: "custom" }), undefined);
  const rect = sectionProfilePolygon({ sectionShape: "rectangle", sectionWidth: 0.2, sectionHeight: 0.4 })!;
  assert.equal(rect.outer.length, 4);
  assert.equal(rect.inner, undefined);
  const pipe = sectionProfilePolygon({ sectionShape: "pipe", sectionDiameter: 0.1, sectionWall: 0.01 }, 16)!;
  assert.equal(pipe.outer.length, 16);
  assert.equal(pipe.inner?.length, 16);
  const box = sectionProfilePolygon({ sectionShape: "box", sectionWidth: 0.2, sectionHeight: 0.1, sectionWall: 0.01 })!;
  assert.equal(box.outer.length, 4);
  assert.equal(box.inner?.length, 4);
});

test("CAD-Preview handoff sections populate structural beam fields without typing (item 129)", async () => {
  const { parseHandoff, handoffSectionToFields } = await import("../problemtype/handoff");
  const { suggestHandoffAssignments, applyHandoffSuggestions } = await import("../problemtype/handoffSuggestions");
  const { structural } = await import("../problemtype/builtins/structural");
  const { defaultCaseState } = await import("../problemtype/api");
  const { parseMdpa } = await import("../parser/mdpaParser");

  const manifest = parseHandoff(JSON.stringify({
    version: 1,
    kind: "cad-preview-handoff",
    source: { path: "frame.step", format: "step", sha256: "abc" },
    replay: { fingerprint: "fp" },
    unit: { unit: "m", scaleFactor: 1 },
    mesh: { nodeCount: 2, elementCount: 1 },
    outputs: [],
    parts: [{ name: "BeamCol", status: "resolved", groups: [] }],
    sections: [
      { part: "BeamCol", shape: "box", width: 0.2, height: 0.3, wall: 0.01 },
    ],
    coverage: { emptyParts: [], unresolvedParts: [], unassignedSurfaceCount: 0, unassignedSurfaceTags: [], overlaps: [] },
    notes: [],
  }))!;
  assert.equal(manifest.sections?.length, 1);
  assert.deepEqual(handoffSectionToFields(manifest.sections![0]), {
    sectionShape: "box",
    sectionWidth: 0.2,
    sectionHeight: 0.3,
    sectionWall: 0.01,
  });

  const model = parseMdpa(`Begin Nodes
1 0 0 0
2 1 0 0
End Nodes
Begin Elements Element3D2N
1 0 1 2
End Elements
Begin SubModelPart BeamCol
Begin SubModelPartNodes
1
2
End SubModelPartNodes
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
`);
  const state = defaultCaseState(structural.decl);
  const report = suggestHandoffAssignments(manifest, structural.decl, model, state);
  const secSuggestion = report.suggestions.find((s) => s.kind === "material" && s.part === "BeamCol");
  assert.ok(secSuggestion && secSuggestion.kind === "material");
  assert.equal(secSuggestion.values.sectionShape, "box");
  assert.equal(secSuggestion.values.sectionWidth, 0.2);
  assert.equal(secSuggestion.values.sectionHeight, 0.3);
  assert.equal(secSuggestion.values.sectionWall, 0.01);

  const applied = applyHandoffSuggestions(state, structural.decl, report);
  assert.equal(applied.state.materials.length, 1);
  assert.equal(applied.state.materials[0].values.sectionShape, "box");
});

const IPE300 = { sectionShape: "i", sectionWidth: 0.15, sectionHeight: 0.3, sectionWall: 0.0071, sectionFlange: 0.0107, sectionRadius: 0.015 };
const UPE200 = { sectionShape: "u", sectionWidth: 0.08, sectionHeight: 0.2, sectionWall: 0.006, sectionFlange: 0.011, sectionRadius: 0.013 };

test("I and channel sections reach the constants of EN 10365", () => {
  const ipe = sectionProperties(IPE300)!, upe = sectionProperties(UPE200)!;
  for (const [v, ref] of [[ipe.CROSS_AREA, 53.81e-4], [ipe.I33, 8356e-8], [ipe.I22, 603.8e-8], [ipe.TORSIONAL_INERTIA, 20.12e-8],
    [upe.CROSS_AREA, 29e-4], [upe.I33, 1909e-8], [upe.I22, 187.3e-8], [upe.TORSIONAL_INERTIA, 8.89e-8]]) near(v, ref, 2e-3);
  assert.throws(() => sectionProperties({ ...IPE300, sectionFlange: 0.16 }), /do not fit/);
  assert.throws(() => sectionProperties({ ...IPE300, sectionRadius: -1 }), /Root radius/);
});

test("the outline of an I and a channel section encloses its area about its centroid", async () => {
  const { sectionProfilePolygon } = await import("../problemtype/beamSection");
  for (const values of [IPE300, UPE200, { ...IPE300, sectionRadius: 0 }, { ...UPE200, sectionRadius: 0 }]) {
    const { outer, inner } = sectionProfilePolygon(values)!;
    assert.equal(inner, undefined);
    let area = 0, y = 0, z = 0;
    outer.forEach(([y0, z0], i) => {
      const [y1, z1] = outer[(i + 1) % outer.length], c = y0 * z1 - y1 * z0;
      area += c / 2; y += ((y0 + y1) * c) / 6; z += ((z0 + z1) * c) / 6;
    });
    // Four chords stand for each fillet, and add this area to it.
    const extra = (values.sectionShape === "i" ? 4 : 2) * values.sectionRadius ** 2 * (Math.PI / 4 - 2 * Math.sin(Math.PI / 8));
    near(Math.abs(area), sectionProperties(values)!.CROSS_AREA + extra, 1e-9);
    assert.ok(Math.hypot(y / area, z / area) < 1e-4, `centroid at ${y / area}, ${z / area}`);
  }
  // CAD-Preview puts the web of a channel on this side of a frame member.
  const z = sectionProfilePolygon({ ...UPE200, sectionRadius: 0 })!.outer.map((p) => p[1]);
  assert.ok(Math.max(...z) < -Math.min(...z));
});

test("the results keep the dimensions and the steel grade, and Kratos gets neither", async () => {
  const { sectionRecord, writeSection } = await import("../problemtype/beamSection");
  const values = { ...IPE300, steelGrade: "S355", CROSS_AREA: 1 };
  assert.deepEqual(sectionRecord(values), { grade: "S355", profile: { shape: "i", width: 0.15, height: 0.3, wall: 0.0071, flange: 0.0107, radius: 0.015 } });
  assert.deepEqual(sectionRecord({ sectionShape: "pipe", sectionDiameter: 0.1, sectionWidth: 3, steelGrade: "" }), { profile: { shape: "pipe", diameter: 0.1, wall: 0.005 } });
  assert.deepEqual(sectionRecord({}), {});
  const written: Record<string, number | string> = { ...values, I22: 0, I33: 0 };
  writeSection(written, values);
  assert.deepEqual(Object.keys(written).sort(), ["CROSS_AREA", "I22", "I33"]);
});

test("a CAD handoff carries flange and root radius", async () => {
  const { parseHandoff, handoffSectionToFields } = await import("../problemtype/handoff");
  const section = { part: "Column", shape: "i", width: 0.15, height: 0.3, wall: 0.0071, flange: 0.0107, radius: 0.015 };
  const manifest = parseHandoff(JSON.stringify({ version: 1, kind: "cad-preview-handoff", source: { path: "a.step", format: "step", sha256: "a" }, replay: { fingerprint: "b" }, unit: { unit: "m", scaleFactor: 1 }, mesh: { nodeCount: 2, elementCount: 1 }, outputs: [], parts: [], sections: [section], coverage: { emptyParts: [], unresolvedParts: [], unassignedSurfaceCount: 0, unassignedSurfaceTags: [], overlaps: [] }, notes: [] }))!;
  assert.deepEqual(handoffSectionToFields(manifest.sections![0]), IPE300);
});
