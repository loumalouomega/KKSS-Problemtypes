import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState, resolveMeshNaming } from "../problemtype/api";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { structural } from "../problemtype/builtins/structural";
import { generateCase } from "../problemtype/generate";
import type { ExecutionReceipt } from "../problemtype/runReceipt";
import { collectExecutionArtifacts } from "../problemtype/runReceiptWriter";
import { BUCKLING_SCOPE, parseBucklingResults, parseLoadedFrequencies } from "../problemtype/stability";
import { readAnalysisResults, analysisResultRows } from "../problemtype/analysisResults";
import type { Assignment, CaseState, JsonObject, JsonValue } from "../problemtype/types";

const model = parseMdpa(`Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin Elements Element3D4N
1 0 1 2 3 4
End Elements
Begin SubModelPart Parts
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
Begin SubModelPart Fixed
Begin SubModelPartNodes
1
2
3
End SubModelPartNodes
End SubModelPart
Begin SubModelPart Loaded
Begin SubModelPartNodes
4
End SubModelPartNodes
End SubModelPart
`);

const load: Assignment = { conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: 350, direction: [0, 0, -1] } };

function caseState(problem: Record<string, JsonValue>, extra: Assignment[] = [load]): CaseState {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, { elementBase: "TotalLagrangianElement" }, problem);
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    ...extra,
  ];
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: {} }];
  return s;
}
const generate = (s: CaseState) => generateCase(structural, model, s, "part");
const refusal = async (s: CaseState): Promise<string> => {
  try {
    await generate(s);
  } catch (e) {
    return (e as Error).message;
  }
  return "";
};
const buckling = { solverType: "buckling" };
const loadedModes = { solverType: "eigen_value", eigenPreload: true };

test("a buckling case raises every load with the clock and runs its own stage", async () => {
  const centrifugal: Assignment = { conditionId: "centrifugal", smpPath: "Parts", values: { axis: "z", omega: 2 } };
  const moved: Assignment = { conditionId: "displacement", smpPath: "Loaded", values: { value: [0.001, 0, 0], constrained: true } };
  const g = await generate(caseState({ ...buckling, eigenCount: 2 }, [load, centrifugal, moved]));
  const doc = JSON.parse(g.projectParameters) as Record<string, JsonObject>;
  assert.equal(doc.analysis_stage, "kkss_buckling_analysis");
  assert.equal(doc.output_processes, undefined);
  assert.equal(doc.kkss_buckling.modes, 2);
  assert.equal(doc.kkss_buckling.scope, BUCKLING_SCOPE);
  assert.equal(doc.solver_settings.solver_type, "Static");
  assert.equal(doc.solver_settings.analysis_type, "non_linear");
  const parameters = (list: string, variable: string) =>
    (doc.processes[list] as { Parameters: JsonObject }[]).map((p) => p.Parameters).filter((p) => p.variable_name === variable);
  assert.equal(parameters("loads_process_list", "POINT_LOAD")[0].modulus, "350*t");
  assert.deepEqual(parameters("loads_process_list", "VOLUME_ACCELERATION")[0].value, ["(4*x)*t", "(4*y)*t", 0]);
  assert.deepEqual(parameters("constraints_process_list", "DISPLACEMENT").map((p) => p.value), [[0, 0, 0], ["0.001*t", 0, 0]]);
  assert.ok(g.applications?.includes("LinearSolversApplication"));
  assert.ok(g.extraFiles.some((f) => f.name === "kkss_buckling_analysis.py" && f.content.includes("class KkssBucklingAnalysis")));
});

test("frequencies under load run three stages on one mesh, the loads only from the second", async () => {
  const mass: Assignment = { conditionId: "pointMass", smpPath: "Loaded", values: { mass: 2 } };
  const g = await generate(caseState(loadedModes, [load, mass]));
  const doc = JSON.parse(g.projectParameters) as { stages: Record<string, { stage_settings: Record<string, JsonObject> }> };
  assert.deepEqual(Object.keys(doc.stages), ["unloaded", "preload", "loaded"]);
  const stage = (name: string) => doc.stages[name].stage_settings;
  const loads = (name: string) => stage(name).processes.loads_process_list as { Parameters: JsonObject }[];
  assert.deepEqual(loads("unloaded"), []);
  assert.equal(loads("preload")[0].Parameters.modulus, "350*t");
  assert.equal(loads("loaded")[0].Parameters.modulus, 350);
  assert.equal(stage("preload").solver_settings.analysis_type, "non_linear");
  assert.deepEqual([stage("preload").problem_data.start_time, stage("preload").problem_data.end_time], [-0.1, 0.95]);
  const folder = (name: string) =>
    (stage(name).processes.list_other_processes as { python_module: string; Parameters: JsonObject }[]).find((p) => p.python_module === "postprocess_eigenvalues_process")
      ?.Parameters.folder_name;
  assert.deepEqual([folder("unloaded"), folder("loaded")], ["EigenResults_unloaded", "EigenResults"]);
  const wrapper = g.extraFiles.find((f) => f.name === "kkss_multistage_stages.py")?.content ?? "";
  assert.match(wrapper, /self\._kkss_after_solve\(solver_result\)\n {8}return solver_result/);
});

test("an eigenvalue case without the option is unchanged", async () => {
  const g = await generate(caseState({ solverType: "eigen_value" }));
  assert.equal((JSON.parse(g.projectParameters) as JsonObject).stages, undefined);
  assert.ok(!g.extraFiles.some((f) => f.name.startsWith("kkss_buckling")));
});

test("both analyses refuse what they cannot solve, each by name", async () => {
  for (const mode of [buckling, loadedModes]) {
    assert.match(await refusal(caseState({ ...mode, elementBase: "SmallDisplacementElement" })), /"SmallDisplacementElement" formulation does not follow the load/);
    assert.match(await refusal(caseState(mode, [])), /needs at least one load/);
    assert.match(await refusal(caseState(mode, [{ conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: "350*t", direction: [0, 0, -1] } }])), /POINT_LOAD on Structure\.Loaded.*depends on time/);
    assert.match(await refusal(caseState(mode, [load, { conditionId: "rigidLink", smpPath: "Loaded", values: { masterPart: "Fixed" } }])), /cannot take "rigidLink"/);
    const plastic = caseState(mode);
    plastic.materials[0].lawId = "plasticity_iso_3d";
    assert.match(await refusal(plastic), /use a linear elastic material/);
    const saved = caseState(mode);
    saved.restart = { save: { frequency: 1, controlType: "step" } } as CaseState["restart"];
    assert.match(await refusal(saved), /restart/);
  }
  const contact = caseState(buckling);
  contact.contact = { pairs: [{ slave: "Fixed", master: "Loaded", formulation: "tie" }] } as unknown as CaseState["contact"];
  assert.match(await refusal(contact), /"buckling" analysis has no contact solver/);
});

test("the types built on the structural one do not offer these analyses", () => {
  for (const { decl } of BUILTIN_PROBLEMTYPES) {
    const fields = decl.sections.flatMap((s) => s.fields);
    const offers = fields.some((f) => f.id.endsWith("eigenPreload") || (f.id.endsWith("solverType") && f.options?.some((o) => o.value === "buckling")));
    assert.equal(offers, decl.id === "structural", decl.id);
  }
});

test("a factor is read only from a run that found one, always with its scope", () => {
  const ok = parseBucklingResults(JSON.stringify({ version: 1, status: "ok", factors: [34.5, 310], scope: "other" }));
  assert.deepEqual(ok, { status: "ok", factors: [34.5, 310], scope: BUCKLING_SCOPE });
  const none = parseBucklingResults(JSON.stringify({ version: 1, status: "no_result", factors: [12], reason: "tension" }));
  assert.deepEqual(none, { status: "no_result", factors: [], reason: "tension", scope: BUCKLING_SCOPE });
  assert.equal(parseBucklingResults(JSON.stringify({ version: 1, status: "ok", factors: [] }))?.status, "no_result");
  assert.equal(parseBucklingResults(JSON.stringify({ version: 2 })), undefined);
  assert.equal(parseBucklingResults("{"), undefined);
});

test("loaded frequencies are read once both sets are known", () => {
  assert.deepEqual(parseLoadedFrequencies(JSON.stringify({ version: 1, unloaded: [45.8], loaded: [55.2] })), { unit: "Hz", unloaded: [45.8], loaded: [55.2] });
  assert.equal(parseLoadedFrequencies(JSON.stringify({ version: 1, unloaded: [45.8], loaded: [] })), undefined);
});

test("results older than the case settings are not shown", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stability-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = path.join(dir, "ProjectParameters.json"), results = path.join(dir, "kkss-buckling-v1.json");
  fs.writeFileSync(results, JSON.stringify({ version: 1, status: "ok", factors: [2] }));
  assert.equal(readAnalysisResults(dir), undefined);
  fs.writeFileSync(settings, "{}");
  fs.utimesSync(settings, 100, 100);
  assert.deepEqual(readAnalysisResults(dir)?.buckling?.factors, [2]);
  fs.utimesSync(results, 50, 50);
  assert.equal(readAnalysisResults(dir), undefined);
});

test("a run's receipt owns its load factors, and not those of an earlier case", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stability-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const meshPath = path.join(dir, "column.mdpa"), results = path.join(dir, "kkss-buckling-v1.json");
  fs.writeFileSync(meshPath, "");
  fs.writeFileSync(path.join(dir, "ProjectParameters.json"), "{}");
  fs.writeFileSync(results, JSON.stringify({ version: 1, status: "ok", factors: [2] }));
  const receipt = { version: 1, state: "running", meshPath, runDirectory: dir, artifacts: [] } as unknown as ExecutionReceipt;
  const owned = async (): Promise<string[]> => (await collectExecutionArtifacts(receipt)).filter((a) => a.role === "stability").map((a) => a.path);
  assert.deepEqual(await owned(), [results]);
  fs.utimesSync(results, 50, 50);
  assert.deepEqual(await owned(), []);
});

test("a finished run states its answer, or why it has none", () => {
  const labels = (r: Parameters<typeof analysisResultRows>[0]): [string, boolean][] => analysisResultRows(r).map((x) => [x.label, x.ok]);
  assert.deepEqual(labels({ buckling: { status: "ok", factors: [34.5492], scope: BUCKLING_SCOPE } }), [["Buckles at 34.55 times the loads", true]]);
  assert.deepEqual(labels({ buckling: { status: "ok", factors: [0.5], scope: BUCKLING_SCOPE } }), [["Buckles at 0.5000 times the loads", false]]);
  assert.deepEqual(labels({ buckling: { status: "no_result", factors: [], reason: "tension", scope: BUCKLING_SCOPE } }), [["No buckling load: tension", false]]);
  assert.deepEqual(labels({ loadedFrequencies: { unit: "Hz", unloaded: [45.837], loaded: [55.288] } }), [["First frequency: 45.84 Hz without load, 55.29 Hz under load", true]]);
  assert.deepEqual(labels({}), []);
});

test("a flat beam frame is solved with 3D beams held in its plane", async () => {
  const frame = parseMdpa(`Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 0 2 0
End Nodes
Begin Elements Element2D2N
1 0 1 2
End Elements
Begin SubModelPart Parts
Begin SubModelPartNodes
1
2
End SubModelPartNodes
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
Begin SubModelPart Fixed
Begin SubModelPartNodes
1
End SubModelPartNodes
End SubModelPart
Begin SubModelPart Loaded
Begin SubModelPartNodes
2
End SubModelPartNodes
End SubModelPart
`);
  const beams = (problem: Record<string, JsonValue>): CaseState => {
    const s = caseState({ elementBase: "CrBeamElement", ...problem }, [{ ...load, values: { modulus: 350, direction: [0, -1, 0] } }]);
    s.materials = [{ smpPath: "Parts", lawId: "beam_2d", values: { CROSS_AREA: 2e-3, I33: 6e-8 } }];
    return s;
  };
  const held = (document: JsonObject): JsonValue[] =>
    ((document.processes as JsonObject).constraints_process_list as JsonObject[])
      .map((p) => p.Parameters as JsonObject)
      .filter((p) => p.model_part_name === "Structure")
      .map((p) => [p.variable_name, p.constrained]);
  const plane = [["DISPLACEMENT", [false, false, true]], ["ROTATION", [true, true, false]]];

  const buckling = await generateCase(structural, frame, beams({ solverType: "buckling" }), "frame");
  assert.deepEqual(held(JSON.parse(buckling.projectParameters)), plane);
  const section = JSON.parse(buckling.materials).properties[0].Material.Variables;
  assert.equal(section.I22, 6e-8);
  assert.equal(section.TORSIONAL_INERTIA, 6e-8);
  assert.equal(resolveMeshNaming(structural.decl, { solverType: "buckling", elementBase: "CrBeamElement" }, 2).elements?.shapes?.["2D2N"], "CrBeamElement3D2N");

  // A static case has no use for the replacement: the 2D beam's forces are right.
  const still = await generateCase(structural, frame, beams({ solverType: "static" }), "frame");
  assert.deepEqual(held(JSON.parse(still.projectParameters)), []);
  assert.equal(resolveMeshNaming(structural.decl, { solverType: "static", elementBase: "CrBeamElement" }, 2).elements?.shapes?.["2D2N"], "CrBeamElement2D2N");
});
