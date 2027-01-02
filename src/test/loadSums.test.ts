import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { parseMdpa } from "../parser/mdpaParser";
import { addLoadSums, LOAD_SUMS_MODULE, loadSumsPy } from "../problemtype/loadSums";
import { generateCase } from "../problemtype/generate";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import type { JsonObject, JsonValue } from "../problemtype/types";

const part = (name: string, kind: string, ids: number[], nodes: number[], inner = ""): string =>
  `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPart${kind}\n${ids.join("\n")}\nEnd SubModelPart${kind}\n${inner}End SubModelPart\n`;
const mesh = parseMdpa(`Begin Properties 1
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 2 0 0
4 0 1 0
5 1 1 0
6 2 1 0
End Nodes
Begin Elements Element2D4N
1 1 1 2 5 4
2 1 2 3 6 5
End Elements
Begin Conditions LineCondition2D2N
1 1 4 5
2 1 5 6
3 1 1 4
End Conditions
${part("Body", "Elements", [1, 2], [1, 2, 3, 4, 5, 6], part("Left", "Elements", [1], [1, 2, 4, 5]) + part("Right", "Elements", [2], [2, 3, 5, 6]))}${part("Top", "Conditions", [1, 2], [4, 5, 6])}${part("Half", "Conditions", [2], [5, 6])}${part("Side", "Conditions", [3], [1, 4])}`);

const load = (path: string, variable: string, extra: JsonObject = {}, python_module = "assign_vector_by_direction_to_condition_process"): JsonObject =>
  ({ python_module, Parameters: { model_part_name: `Structure.${path}`, variable_name: variable, interval: [0, "End"], modulus: 1, direction: [1, 0, 0], ...extra } });
/** What each load is followed by: a dot for nothing, else the group and its first and last mark. */
const follow = (loads: JsonObject[]): string => {
  const list: JsonValue[] = [...loads];
  addLoadSums({ processes: { loads_process_list: list } }, mesh);
  const groups: string[] = [];
  return loads.map((l) => {
    const p = list[list.indexOf(l) + 1] as JsonObject | undefined;
    if (p?.python_module !== LOAD_SUMS_MODULE) return ".";
    const { group, first, last, model_part_name } = p.Parameters as { group: string; first: boolean; last: boolean; model_part_name: string };
    assert.equal(model_part_name, (l.Parameters as JsonObject).model_part_name);
    if (!groups.includes(group)) groups.push(group);
    return `${first ? "(" : ""}${groups.indexOf(group) + 1}${last ? ")" : ""}`;
  }).join(" ");
};

test("loads of one kind that share a condition are summed, others are left alone", () => {
  assert.equal(follow([load("Top", "LINE_LOAD"), load("Top", "LINE_LOAD")]), "(1 1)");
  assert.equal(follow([load("Top", "LINE_LOAD"), load("Side", "LINE_LOAD"), load("Half", "LINE_LOAD")]), "(1 . 1)");
  assert.equal(follow([load("Top", "LINE_LOAD"), load("Side", "LINE_LOAD")]), ". .");
  assert.equal(follow([load("Top", "LINE_LOAD"), load("Top", "POSITIVE_FACE_PRESSURE", {}, "assign_scalar_variable_to_conditions_process")]), ". .");
  // Only the part written to its own conditions is known by name.
  assert.equal(follow([load("TipPointLoad", "POINT_LOAD"), load("TipPointLoad", "POINT_LOAD"), load("OtherPointLoad", "POINT_LOAD")]), "(1 1) .");
  // Ambient temperatures and coefficients are not amounts.
  assert.equal(follow([load("Top", "AMBIENT_TEMPERATURE"), load("Top", "AMBIENT_TEMPERATURE")]), ". .");
});

test("loads that follow each other in time keep replacing each other", () => {
  const from = (a: number, b: number | string): JsonObject => ({ interval: [a, b] });
  assert.equal(follow([load("Top", "LINE_LOAD", from(0, 1)), load("Top", "LINE_LOAD", from(1, "End"))]), ". .");
  assert.equal(follow([load("Top", "LINE_LOAD", from(0, "End")), load("Top", "LINE_LOAD", from(1, 2))]), "(1 1)");
});

test("bodies that only touch keep their own acceleration, a body inside another gets both", () => {
  const weight = (path: string): JsonObject => load(path, "VOLUME_ACCELERATION", {}, "assign_vector_by_direction_process");
  assert.equal(follow([weight("Body/Left".replace("/", ".")), weight("Body.Right")]), ". .");
  assert.equal(follow([weight("Body"), weight("Body.Right")]), "(1 1)");
});

test("stages have sums of their own", () => {
  const stage = (): JsonObject => ({ stage_settings: { processes: { loads_process_list: [load("Top", "LINE_LOAD"), load("Half", "LINE_LOAD")] } } });
  const document = { stages: { a: stage(), b: stage() } };
  assert.equal(addLoadSums(document, mesh), true);
  for (const s of Object.values(document.stages)) assert.equal(((s.stage_settings as JsonObject).processes as { loads_process_list: JsonValue[] }).loads_process_list.length, 4);
});

test("a case with two loads on one part carries the process and its file", async () => {
  const state = defaultCaseState(structural.decl);
  const line = (modulus: number): { conditionId: string; smpPath: string; values: JsonObject } => ({ conditionId: "lineLoad", smpPath: "Top", values: { modulus, direction: [0, -1, 0] } });
  state.assignments = [{ conditionId: "parts", smpPath: "Body", values: {} }, { conditionId: "displacement", smpPath: "Side", values: { value: [0, 0, 0], constrained: true } }, line(1), line(2)];
  state.materials = [{ smpPath: "Body", lawId: "linear_elastic_plane_stress", values: { YOUNG_MODULUS: 1, POISSON_RATIO: 0.3, THICKNESS: 1, DENSITY: 1 } }];
  const files = async (): Promise<{ modules: string[]; names: string[] }> => {
    const out = await generateCase(structural, mesh, state, "case");
    const list = JSON.parse(out.projectParameters).processes.loads_process_list as { python_module: string }[];
    return { modules: list.map((p) => p.python_module), names: out.extraFiles.map((f) => f.name) };
  };
  const assign = "assign_vector_by_direction_to_condition_process", both = await files();
  assert.deepEqual(both.modules, [assign, LOAD_SUMS_MODULE, assign, LOAD_SUMS_MODULE]);
  assert.ok(both.names.includes(`${LOAD_SUMS_MODULE}.py`));
  state.assignments.pop();
  const one = await files();
  assert.deepEqual(one.modules, [assign]);
  assert.ok(!one.names.includes(`${LOAD_SUMS_MODULE}.py`));
});

const python = process.env.KKSS_KRATOS_PYTHON;
test("in Kratos, a load counts while its interval is active", { skip: !python }, () => {
  const out = execFileSync(python!, ["-c", `${loadSumsPy()}
import json
from KratosMultiphysics.assign_vector_by_direction_to_condition_process import Factory as Assign
model = Kratos.Model()
part = model.CreateModelPart("Structure")
part.CreateNewNode(1, 0.0, 0.0, 0.0)
part.CreateNewNode(2, 1.0, 0.0, 0.0)
part.CreateNewCondition("LineCondition2D2N", 7, [1, 2], part.CreateNewProperties(0))
def processes(loads):
    out = []
    for i, (modulus, direction, interval) in enumerate(loads):
        common = {"model_part_name": "Structure", "variable_name": "EXTERNAL_FORCE", "interval": interval}
        out.append(Assign(Kratos.Parameters(json.dumps({"Parameters": {**common, "modulus": modulus, "direction": direction}})), model))
        out.append(Factory(Kratos.Parameters(json.dumps({"Parameters": {**common, "entities": "conditions", "group": "g", "first": i == 0, "last": i == len(loads) - 1}})), model))
    return out
def history(loads):
    list, seen = processes(loads), []
    for step in range(1, 4):
        part.ProcessInfo[Kratos.TIME] = float(step)
        for p in list: p.ExecuteInitializeSolutionStep()
        seen.append([round(v, 9) for v in part.GetCondition(7).GetValue(Kratos.EXTERNAL_FORCE)])
        for p in list: p.ExecuteFinalizeSolutionStep()
    return seen
print("@" + json.dumps([history([[1, [1, 0, 0], [0, "End"]], [2, [0, 1, 0], [1.5, 2.5]]]), history([[1, [1, 0, 0], [0, 1.5]], [2, [0, 1, 0], [1.5, "End"]]])]))
`], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out.split("\n").find((l) => l.startsWith("@"))!.slice(1)), [
    [[1, 0, 0], [1, 2, 0], [1, 0, 0]],
    [[1, 0, 0], [0, 2, 0], [0, 2, 0]],
  ]);
});
