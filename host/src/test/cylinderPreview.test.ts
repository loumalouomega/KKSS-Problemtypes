import assert from "node:assert/strict";
import test from "node:test";

import { conditionGlyphs } from "../parser/conditionGlyphs";
import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";

/** A tube of radius 0.5 about an axis along x through (·, 2, 1), from x = 0 to 3, and a flat lid. */
function shaft() {
  const n = 24, nodes: string[] = [], cells: string[] = [];
  for (let k = 0; k <= 3; k++) for (let i = 0; i < n; i++) nodes.push(`${k * n + i + 1} ${k} ${2 + 0.5 * Math.cos((2 * Math.PI * i) / n)} ${1 + 0.5 * Math.sin((2 * Math.PI * i) / n)}`);
  for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) cells.push(`${cells.length + 1} 0 ${k * n + i + 1} ${k * n + ((i + 1) % n) + 1} ${(k + 1) * n + ((i + 1) % n) + 1} ${(k + 1) * n + i + 1}`);
  const tube = cells.length;
  for (let i = 1; i < n - 1; i += 2) cells.push(`${cells.length + 1} 0 1 ${i + 1} ${i + 2} ${((i + 2) % n) + 1}`);
  const part = (name: string, from: number, to: number) => `Begin SubModelPart ${name}\nBegin SubModelPartConditions\n${Array.from({ length: to - from }, (_, i) => from + i + 1).join("\n")}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  return parseMdpa(`Begin Properties 0\nEnd Properties\nBegin Nodes\n${nodes.join("\n")}\nEnd Nodes\nBegin Conditions SurfaceCondition3D4N\n${cells.join("\n")}\nEnd Conditions\n${part("Seat", 0, tube)}${part("Lid", tube, cells.length)}`);
}
const drawn = (conditionId: string, smpPath: string, values = {}) => conditionGlyphs(shaft(), structural.decl, { ...defaultCaseState(structural.decl), assignments: [{ conditionId, smpPath, values }] });
const close = (actual: ArrayLike<number>, expected: number[]) => {
  assert.equal(actual.length, expected.length);
  expected.forEach((v, i) => assert.ok(Math.abs(actual[i] - v) < 1e-5 * Math.max(1, Math.abs(v)), `${Array.from(actual)}`));
};

test("a bearing load shows the fitted axis and its force before the case is generated", () => {
  const g = drawn("bearingLoad", "Seat", { force: [0, 0, -500], seat: "shaft" });
  close(g.links, [-0.25, 2, 1, 3.25, 2, 1]);
  close(g.remotePoints, [1.5, 2, 1]);
  close(g.arrowVectors, [0, 0, -500]);
  close(g.arrowPoints, [1.5, 2, 0.5]);
  close(drawn("bearingLoad", "Seat", { force: [0, 0, -500], seat: "hole" }).arrowPoints, [1.5, 2, 1]);
});

test("a gear shows the force it puts on the shaft", () => {
  // 100 N·m on a 0.4 m gear is 500 N along the tangent; the pressure angle adds the separating part.
  const g = drawn("gearLoad", "Seat", { diameter: 0.4, torque: 100, pressureAngle: 45, meshDirection: [0, 1, 0] });
  close(g.arrowVectors, [0, -500, 500]);
});

test("a face that is not a cylinder says so and draws nothing", () => {
  const g = drawn("bearingLoad", "Lid", { force: [0, 0, -500] });
  assert.equal(g.links.length + g.arrowPoints.length, 0);
  assert.match(g.notes[0], /Bearing load on Lid: the part is flat, not a cylinder/);
});
