import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseMdpa } from "../parser/mdpaParser";
import { planCaseMesh } from "../problemtype/caseMesh";
import { generateCase } from "../problemtype/generate";
import { resolveFieldSources } from "../problemtype/fieldSourceResolve";
import { ROM_PARAMETERS, romStructural } from "../problemtype/builtins/rom";
import { newEntry } from "../problemtype/collections";
import { orientPressureEdges } from "../problemtype/edgePressure";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import type { CaseState, JsonObject } from "../problemtype/types";

// Two unit squares side by side. Edge 1 runs the way its element does, edge 2
// against it, and edge 3 is the one the squares share.
const MESH = `Begin Nodes
1 0 0 0
2 1 0 0
3 2 0 0
4 0 1 0
5 1 1 0
6 2 1 0
7 2 0.5 0
End Nodes
Begin Elements Element2D4N
1 0 1 2 5 4
2 0 2 3 6 5
End Elements
Begin Conditions LineCondition2D3N
1 0 3 6 7
End Conditions
Begin Conditions LineCondition2D2N
2 0 1 4
3 0 2 5
End Conditions
Begin SubModelPart Left
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
Begin SubModelPart Right
Begin SubModelPartElements
2
End SubModelPartElements
End SubModelPart
Begin SubModelPart Ends
Begin SubModelPart EndRight
Begin SubModelPartConditions
1
End SubModelPartConditions
End SubModelPart
Begin SubModelPart EndLeft
Begin SubModelPartConditions
2
End SubModelPartConditions
End SubModelPart
End SubModelPart
Begin SubModelPart Inside
Begin SubModelPartConditions
3
End SubModelPartConditions
End SubModelPart
`;

const plate = (pressureOn: string, value: number | string, thickness: [number, number], over: Partial<CaseState> = {}): CaseState => {
  const state = defaultCaseState(structural.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Left", values: {} },
    { conditionId: "parts", smpPath: "Right", values: {} },
    { conditionId: "surfacePressure", smpPath: pressureOn, values: { value } },
  ];
  state.materials = (["Left", "Right"] as const).map((smpPath, i) => ({
    smpPath, lawId: "linear_elastic_plane_stress",
    values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0.3, THICKNESS: thickness[i] },
  }));
  return { ...state, ...over };
};
const generated = async (state: CaseState): Promise<{ value: unknown; warnings: string[] }> => {
  const out = await generateCase(structural, parseMdpa(MESH), state, "plate");
  const processes = (JSON.parse(out.projectParameters) as { processes: { loads_process_list: JsonObject[] } }).processes.loads_process_list;
  return { value: (processes[0].Parameters as JsonObject).value, warnings: out.warnings };
};
const edges = (model: ReturnType<typeof parseMdpa>): number[][] =>
  model.blocks.filter((b) => b.kind === "Conditions").flatMap((b) => Array.from({ length: b.count }, (_, i) => [...b.connectivity.slice(i * b.stride, (i + 1) * b.stride)]));

test("edges under a pressure run against their element, whatever order the file has", () => {
  const model = parseMdpa(MESH);
  const out = orientPressureEdges(model, ["Ends"]);
  assert.equal(out.turned, 1);
  assert.deepEqual(edges(out.model), [[6, 3, 7], [1, 4], [2, 5]]);
  assert.deepEqual(edges(model), [[3, 6, 7], [1, 4], [2, 5]], "the source stays as it was");
  assert.equal(orientPressureEdges(out.model, ["Ends"]).turned, 0);
});

test("edges inside the body and edges in contact keep their direction and are counted", () => {
  const model = parseMdpa(MESH);
  const inside = orientPressureEdges(model, ["Inside"]);
  assert.deepEqual([inside.model === model, inside.turned, inside.inside], [true, 0, 1]);
  const contact = orientPressureEdges(model, ["Ends"], ["Ends/EndRight"]);
  assert.deepEqual([contact.model === model, contact.touching], [true, 1]);
});

test("the case mesh carries the turned edges and says so; without a pressure nothing is rewritten", () => {
  const plan = planCaseMesh(structural, parseMdpa(MESH), plate("Ends", 1000, [1, 1]), "plate", true);
  assert.deepEqual(edges(plan.caseModel), [[6, 3, 7], [1, 4], [2, 5]]);
  assert.ok(plan.warnings.some((w) => /^The case mesh turns 1 edge\(s\) around so that a positive pressure pushes/.test(w)), plan.warnings.join("\n"));
  const bare = plate("Ends", 1000, [1, 1]);
  bare.assignments.pop();
  assert.deepEqual(edges(planCaseMesh(structural, parseMdpa(MESH), bare, "plate", true).caseModel), [[3, 6, 7], [1, 4], [2, 5]]);
});

test("a pressure in Pa reaches the solver as a force per length of edge", async () => {
  assert.equal((await generated(plate("Ends", 1000, [1, 1]))).value, 1000);
  assert.equal((await generated(plate("Ends", 1000, [0.25, 0.25]))).value, 250);
  assert.equal((await generated(plate("Ends", "1000*t", [0.25, 0.25]))).value, "(1000*t)*0.25");
  assert.equal((await generated(plate("Ends/EndLeft", 1000, [0.25, 0.5]))).value, 250);
  assert.equal((await generated(plate("Ends/EndRight", 1000, [0.25, 0.5]))).value, 500);
});

test("one pressure on bodies of different thickness is refused by name", async () => {
  await assert.rejects(generated(plate("Ends", 1000, [0.25, 0.5])), /Surface pressure on Ends: .*different thickness \(0\.25, 0\.5 m\).*a part of their own/);
});

test("a mapped pressure is multiplied by the thickness too", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-edge-pressure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const nodes = MESH.slice(0, MESH.indexOf("Begin Elements"));
  const values = Array.from({ length: 7 }, (_, i) => `${i + 1} 0 ${100 * (i + 1)}`).join("\n");
  fs.writeFileSync(path.join(dir, "flow.mdpa"), `${nodes}Begin NodalData PRESSURE\n${values}\nEnd NodalData\n`);
  const mapped = async (thickness: number): Promise<Record<number, number>> => {
    const state = plate("Ends/EndLeft", 0, [thickness, 1]);
    state.assignments[2].values = { value: { fieldSource: { file: "flow.mdpa", field: "PRESSURE", match: "same" } } };
    const plan = planCaseMesh(structural, parseMdpa(MESH), state, "plate", true);
    const { model } = await resolveFieldSources(dir, plan.caseModel, state, structural.decl);
    const field = model.fields.find((f) => f.variable === "POSITIVE_FACE_PRESSURE")!;
    return Object.fromEntries([...field.ids].map((id, i) => [id, field.values[i]]));
  };
  assert.deepEqual(await mapped(1), { 1: 100, 4: 400 });
  assert.deepEqual(await mapped(0.25), { 1: 25, 4: 100 });
});

test("a parameter study finds both the pressure and the thickness in the load", async () => {
  const study = async (target: string): Promise<unknown> => {
    const state = plate("Ends/EndLeft", 1000, [1, 1]);
    const entry = newEntry(ROM_PARAMETERS, "range", "p");
    Object.assign(entry.values, { target, min: 1, max: 2 });
    const out = await generateCase(romStructural, parseMdpa(MESH), { ...defaultCaseState(romStructural.decl), ...state, problemtypeId: romStructural.decl.id, values: defaultCaseState(romStructural.decl).values, collections: { parameters: [entry] } }, "plate");
    const samples = JSON.parse(out.extraFiles.find((f) => f.name === "RomSamples.json")!.content) as { parameters: { paths: { path: unknown[]; kind: string; template?: string }[] }[] };
    return samples.parameters[0].paths.map((p) => [p.path[p.path.length - 1], p.template ?? p.kind]);
  };
  assert.deepEqual(await study("assignment:surfacePressure@Ends/EndLeft/value"), [["value", "{mu}*1"]]);
  assert.deepEqual(await study("material:Left/THICKNESS"), [["value", "1000*{mu}"], ["THICKNESS", "number"]]);
});
