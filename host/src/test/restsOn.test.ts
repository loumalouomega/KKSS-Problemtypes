import assert from "node:assert/strict";
import test from "node:test";

import { conditionGlyphs } from "../parser/conditionGlyphs";
import { parseMdpa } from "../parser/mdpaParser";
import { analysisResultRows } from "../problemtype/analysisResults";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { generateCase } from "../problemtype/generate";
import { floorOf, freeMotion, parseRestsOn } from "../problemtype/restsOn";
import type { CaseState } from "../problemtype/types";

const part = (name: string, nodes: number[], elements: number[] = []) =>
  `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.join("\n")}\nEnd SubModelPartNodes\n${elements.length ? `Begin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\n` : ""}End SubModelPart\n`;
const CUBE = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
5 0 0 1
6 1 0 1
7 1 1 1
8 0 1 1
End Nodes
Begin Elements Element3D8N
1 0 1 2 3 4 5 6 7 8
End Elements
${part("Body", [1, 2, 3, 4, 5, 6, 7, 8], [1])}${part("Bottom", [1, 2, 3, 4])}${part("Side", [2, 3, 6, 7])}${part("Edge", [1, 2])}${part("Corner", [1])}`;
const model = parseMdpa(CUBE);
const rests = (smpPath: string, values = {}) => ({ conditionId: "restsOn", smpPath, values });
const fix = (smpPath: string, constrained: boolean[]) => ({ conditionId: "displacement", smpPath, values: { value: [0, 0, 0], constrained } });
const stateWith = (assignments: CaseState["assignments"], problem = {}): CaseState => {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, problem);
  s.assignments = [{ conditionId: "parts", smpPath: "Body", values: {} }, ...assignments];
  s.materials = [{ smpPath: "Body", lawId: "linear_elastic_3d", values: {} }];
  return s;
};

test("the floor lies on the side of the face away from the part", () => {
  assert.deepEqual(floorOf(model, rests("Bottom"), 3), { smpPath: "Bottom", axis: 2, sign: -1, gap: 0 });
  assert.deepEqual(floorOf(model, rests("Side", { gap: 0.1 }), 3), { smpPath: "Side", axis: 0, sign: 1, gap: 0.1 });
  assert.match(String(floorOf(model, rests("Edge"), 3)), /cannot be found/);
  assert.deepEqual(floorOf(model, rests("Edge", { floorSide: "-Y" }), 3), { smpPath: "Edge", axis: 1, sign: -1, gap: 0 });
  assert.match(String(floorOf(model, rests("Bottom", { gap: -1 }), 3)), /0 or more/);
});

test("a part that can still slide or turn is named", () => {
  const floor = [floorOf(model, rests("Bottom"), 3)].filter((f): f is Exclude<typeof f, string> => typeof f !== "string");
  assert.equal(freeMotion(model, [], floor, 3), "slide along X and Y");
  assert.equal(freeMotion(model, [fix("Corner", [true, true, false])], floor, 3), "turn");
  assert.equal(freeMotion(model, [fix("Corner", [true, true, false]), fix("Edge", [false, true, false])], floor, 3), undefined);
});

test("Generate writes the driver, and refuses analyses it cannot serve", async () => {
  const held = [rests("Bottom"), fix("Corner", [true, true, false]), fix("Edge", [false, true, false])];
  const out = await generateCase(structural, model, stateWith(held), "cube");
  assert.match(out.mainScript, /from kkss_rests_on import RestsOnAnalysis as analysis_stage_class/);
  assert.match(out.extraFiles.find((f) => f.name === "kkss_rests_on.py")!.content, /StructuralMechanicsAnalysis as Base/);
  const cut = await generateCase(structural, model, stateWith(held, { analysisType: "non_linear", loadSteps: 4, loadStepCuts: true }), "cube");
  assert.match(cut.extraFiles.find((f) => f.name === "kkss_rests_on.py")!.content, /from kkss_step_cuts import StepCutsAnalysis as Base/);
  assert.equal(cut.mainScript.match(/as analysis_stage_class/g)!.length, 1);
  await assert.rejects(generateCase(structural, model, stateWith(held, { solverType: "dynamic" }), "cube"), /static analyses only/);
  await assert.rejects(generateCase(structural, model, stateWith([rests("Bottom")]), "cube"), /can still slide along X and Y/);
});

test("the run list shows the touching nodes and the force; a bad file is ignored", () => {
  const restsOn = parseRestsOn(JSON.stringify({ steps: [{ time: 1, supports: [{ part: "Bottom", nodes: 4, touching: 2, force: 1500 }] }] }))!;
  assert.deepEqual(analysisResultRows({ restsOn }), [{ label: "Rests on Bottom: 2 of 4 nodes touch, 1.5 kN", ok: true }]);
  assert.equal(analysisResultRows({ restsOn: { steps: [], reason: "it lifts" } })[0].ok, false);
  assert.equal(parseRestsOn('{"steps":[{"time":1,"supports":[{"part":"A"}]}]}'), undefined);
});

test("the condition overlay points towards the floor", () => {
  const glyphs = JSON.stringify(conditionGlyphs(model, structural.decl, stateWith([rests("Bottom")])));
  assert.match(glyphs, /-0\.0866/);
});
