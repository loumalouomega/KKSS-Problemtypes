import assert from "node:assert/strict";
import test from "node:test";

import { conditionGlyphs } from "../parser/conditionGlyphs";
import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { generateCase } from "../problemtype/generate";
import { frameMotion, hingedEnds, memberHingesProcess } from "../problemtype/memberHinges";
import type { CaseState } from "../problemtype/types";

const part = (name: string, nodes: number[], elements: number[] = []) =>
  `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.join("\n")}\nEnd SubModelPartNodes\n${elements.length ? `Begin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\n` : ""}End SubModelPart\n`;
/** A portal in the XZ plane: two columns of two elements and a beam of two; the right half of the beam runs backwards. */
const PORTAL = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 0 0 1
3 0 0 2
4 1.5 0 2
5 3 0 2
6 3 0 1
7 3 0 0
End Nodes
Begin Elements Element3D2N
1 0 1 2
2 0 2 3
3 0 3 4
4 0 5 4
5 0 5 6
6 0 6 7
End Elements
${part("Frame", [1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6])}${part("Columns", [1, 2, 3, 5, 6, 7], [1, 2, 5, 6])}${part("Beam", [3, 4, 5], [3, 4])}${part("Feet", [1, 7])}`;
const model = parseMdpa(PORTAL);
const hinge = (smpPath: string, values = {}) => ({ conditionId: "memberHinges", smpPath, values });
const clamp = (conditionId: string, constrained = [true, true, true]) => ({ conditionId, smpPath: "Feet", values: { value: [0, 0, 0], constrained } });
const FIXED = [clamp("displacement"), clamp("rotation")];
const ends = (smpPath: string, values = {}) => {
  const found = hingedEnds(model, hinge(smpPath, values), 3);
  if (typeof found === "string") throw new Error(found);
  return found;
};
const stateWith = (assignments: CaseState["assignments"], problem = {}): CaseState => {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "CrLinearBeamElement", ...problem });
  s.assignments = [{ conditionId: "parts", smpPath: "Frame", values: {} }, ...assignments];
  s.materials = [{ smpPath: "Frame", lawId: "beam_3d", values: {} }];
  return s;
};

test("elements in line are one member, whichever way they run", () => {
  assert.deepEqual(ends("Beam").map((e) => [e.element, e.end, e.node]), [[3, 0, 3], [4, 0, 5]]);
  assert.deepEqual(ends("Beam", { ends: "low" }).map((e) => e.node), [3]);
  assert.deepEqual(ends("Beam", { ends: "high" }).map((e) => e.node), [5]);
  assert.deepEqual(ends("Columns", { ends: "low" }).map((e) => e.node), [1, 7]);
  // Corners end a member even inside one part.
  assert.deepEqual(ends("Frame").map((e) => e.node).sort(), [1, 3, 3, 5, 5, 7]);
});

test("a part without members is refused", () => {
  assert.match(String(hingedEnds(model, hinge("Feet"), 3)), /no beam elements/);
});

test("the process lists the end rotations Kratos condenses", () => {
  const elements = (list: ReturnType<typeof ends>, dim: 2 | 3) => (memberHingesProcess(list, dim, "S").Parameters as { elements: unknown }).elements;
  assert.deepEqual(elements(ends("Beam"), 3), { 3: [4, 5], 4: [4, 5] });
  assert.deepEqual(elements(ends("Columns", { ends: "high", axes: "y" }), 3), { 2: [10], 5: [4] });
  assert.deepEqual(elements(ends("Columns", { ends: "low" }), 2), { 1: [2], 6: [5] });
});

test("a loose frame is found and its node named", () => {
  assert.deepEqual(frameMotion(model, FIXED, ends("Beam"), 3), {});
  // Hinged at every joint and at the feet, the portal folds sideways.
  assert.match(String(frameMotion(model, FIXED, [...ends("Beam"), ...ends("Columns")], 3).motion), /^Node [35] at/);
  // Hinges on both sides of one corner leave the node itself free to turn.
  assert.match(String(frameMotion(model, FIXED, [...ends("Beam", { ends: "low" }), ...ends("Columns", { ends: "high" })], 3).motion), /^Node 3 at \(0, 0, 2\) can turn/);
  assert.match(String(frameMotion(model, [], ends("Beam"), 3).motion), /without resistance/);
  assert.match(String(frameMotion(model, [...FIXED, { conditionId: "spring", smpPath: "Feet", values: {} }], ends("Beam"), 3).unchecked), /springs/);
});

test("a generated case marks the elements before the run", async () => {
  const out = await generateCase(structural, model, stateWith([...FIXED, hinge("Beam")]), "case");
  const list = (JSON.parse(out.projectParameters).processes as { constraints_process_list: { python_module: string }[] }).constraints_process_list;
  assert.equal(list.filter((p) => p.python_module === "kkss_member_hinges").length, 1);
  assert.ok(out.extraFiles.some((f) => f.name === "kkss_member_hinges.py"));
  assert.ok(out.warnings.some((w) => /2 member ends turn freely/.test(w)));
});

test("cases in which Kratos would ignore the hinges are refused", async () => {
  const generate = (problem: object, extra: CaseState["assignments"] = [hinge("Beam")]) => generateCase(structural, model, stateWith([...FIXED, ...extra], problem), "case");
  await assert.rejects(generate({ elementBase: "CrBeamElement" }), /Kratos ignores them/);
  await assert.rejects(generate({ analysisType: "non_linear" }), /linear static analyses only/);
  await assert.rejects(generate({ solverType: "dynamic" }), /linear static analyses only/);
  await assert.rejects(generate({}, [hinge("Beam"), hinge("Columns")]), /not stable: Node/);
});

test("the preview marks the hinged ends", () => {
  const glyphs = conditionGlyphs(model, structural.decl, stateWith([hinge("Beam")]));
  assert.deepEqual([...glyphs.supports], [0, 0, 2, 3, 0, 2]);
});
