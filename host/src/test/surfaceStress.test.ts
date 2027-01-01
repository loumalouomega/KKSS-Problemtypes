import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { generateCase } from "../problemtype/generate";
import { parseCaseJson, serializeCase } from "../problemtype/caseCodec";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import type { CaseState, JsonObject, JsonValue } from "../problemtype/types";

const MESH = `Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
End Nodes
Begin Elements Element2D4N
1 0 1 2 3 4
End Elements
Begin SubModelPart Body
Begin SubModelPartNodes
1
2
3
4
End SubModelPartNodes
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
`;

const plate = (problem: Record<string, JsonValue> = {}, output: Partial<CaseState["output"]> = {}, lawId = "linear_elastic_plane_stress"): CaseState => {
  const state = defaultCaseState(structural.decl);
  Object.assign(state.values.problem, problem);
  Object.assign(state.output, output);
  state.assignments = [{ conditionId: "parts", smpPath: "Body", values: {} }];
  state.materials = [{ smpPath: "Body", lawId, values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0.3, THICKNESS: 1, YIELD_STRESS: 1e8 } }];
  return state;
};
const generated = async (state: CaseState) => {
  const out = await generateCase(structural, parseMdpa(MESH), state, "plate");
  const pp = JSON.parse(out.projectParameters) as JsonObject;
  const found: JsonObject[] = [], results: unknown[] = [];
  const visit = (v: JsonValue): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== "object") return;
    if (v.python_module === "kkss_surface_stress") found.push(v.Parameters as JsonObject);
    if (v.python_module === "vtk_output_process") results.push((v.Parameters as JsonObject).nodal_data_value_variables);
    Object.values(v).forEach(visit);
  };
  visit(pp);
  return { found, results, file: out.extraFiles.find((f) => f.name === "kkss_surface_stress.py")?.content, warnings: out.warnings };
};

test("a static solid writes the stress at its nodes beside Kratos's own value", async () => {
  const { found, results, file } = await generated(plate());
  assert.deepEqual(found, [{ model_part_name: "Structure", plane_strain: false }]);
  assert.deepEqual(results, [["RECOVERED_STRESS"]]);
  assert.match(file!, /class SurfaceStressProcess/);
});

test("plane strain reports the stress across the plane, and a law that cannot is left out", async () => {
  assert.deepEqual((await generated(plate({}, {}, "linear_elastic_plane_strain"))).found, [{ model_part_name: "Structure", plane_strain: true }]);
  const silent = await generated(plate({}, {}, "damage_iso_plane_strain"));
  assert.deepEqual([silent.found, silent.results, silent.file], [[], [[]], undefined]);
  assert.ok(!silent.warnings.some((w) => w.includes("stress at the nodes")));
  const asked = await generated(plate({}, { surfaceStress: true }, "damage_iso_plane_strain"));
  assert.deepEqual(asked.found, []);
  assert.ok(asked.warnings.some((w) => /The stress at the nodes is not written: a plane strain law other than/.test(w)), asked.warnings.join("\n"));
});

test("it can be switched off, and is off in a dynamic run unless asked for", async () => {
  assert.deepEqual((await generated(plate({}, { surfaceStress: false }))).found, []);
  assert.deepEqual((await generated(plate({ solverType: "dynamic" }))).found, []);
  assert.equal((await generated(plate({ solverType: "dynamic" }, { surfaceStress: true }))).found.length, 1);
  const warned = await generated(plate({ solverType: "eigen_value" }, { surfaceStress: true }));
  assert.deepEqual(warned.found, []);
  assert.ok(warned.warnings.some((w) => /needs a static or dynamic analysis/.test(w)));
});

test("every stage of a case writes it", async () => {
  const state = { ...plate(), stages: [{ label: "load" }, { label: "release" }] };
  const { found, results } = await generated(state);
  assert.equal(found.length, 2);
  assert.ok(results.length === 2 && results.every((r) => JSON.stringify(r) === '["RECOVERED_STRESS"]'), JSON.stringify(results));
});

test("the choice is kept in the case file", () => {
  for (const surfaceStress of [true, false]) {
    assert.equal(parseCaseJson(serializeCase(plate({}, { surfaceStress }))).state!.output.surfaceStress, surfaceStress);
  }
});
