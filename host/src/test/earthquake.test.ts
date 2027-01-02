import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { analysisResultRows } from "../problemtype/analysisResults";
import { structural } from "../problemtype/builtins/structural";
import { EARTHQUAKE_SCOPE, EC8_SHAPES, parseEarthquake, spectrumOf } from "../problemtype/earthquake";
import { generateCase } from "../problemtype/generate";
import type { Assignment, CaseState, JsonObject, JsonValue } from "../problemtype/types";

const column = (last: number[]): string => `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 ${last.join(" ")}
End Nodes
Begin Elements Element${last[2] ? "3D" : "2D"}2N
1 0 1 2
End Elements
${Object.entries({ Parts: [1, 2], Fixed: [1], Top: [2] }).map(([name, ids]) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${ids.join("\n")}\nEnd SubModelPartNodes\n${name === "Parts" ? "Begin SubModelPartElements\n1\nEnd SubModelPartElements\n" : ""}End SubModelPart`).join("\n")}
`;
const model = parseMdpa(column([0, 0, 3]));

function caseState(problem: Record<string, JsonValue> = {}, extra: Assignment[] = []): CaseState {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, { solverType: "response_spectrum", elementBase: "CrLinearBeamElement", quakeAg: 2, ...problem });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "rotation", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    ...extra,
  ];
  s.materials = [{ smpPath: "Parts", lawId: "beam_3d", values: { CROSS_AREA: 1e-2, I22: 8e-6, I33: 8e-6, TORSIONAL_INERTIA: 1e-5 } }];
  return s;
}
const generate = (s: CaseState, mesh = model) => generateCase(structural, mesh, s, "part");
const document = async (s: CaseState): Promise<Record<string, JsonObject>> => JSON.parse((await generate(s)).projectParameters);
const refusal = async (s: CaseState, mesh = model): Promise<string> => generate(s, mesh).then(() => "", (e: Error) => e.message);

test("an earthquake case solves for the vibration modes once and runs its own stage", async () => {
  const load: Assignment = { conditionId: "pointLoad", smpPath: "Top", values: { modulus: 350, direction: [1, 0, 0] } };
  const mass: Assignment = { conditionId: "pointMass", smpPath: "Top", values: { mass: 500 } };
  const g = await generate(caseState({ eigenCount: 7, quakeY: true, quakeZ: true, timeStep: 0.1, endTime: 9 }, [load, mass]));
  const doc = JSON.parse(g.projectParameters) as Record<string, JsonObject>;
  assert.equal(doc.analysis_stage, "kkss_earthquake_analysis");
  assert.equal(doc.solver_settings.solver_type, "eigen_value");
  assert.equal(doc.solver_settings.normalize_eigenvectors_with_mass_matrix, true);
  assert.equal((doc.solver_settings.eigensolver_settings as JsonObject).number_of_eigenvalues, 7);
  assert.deepEqual([doc.problem_data.start_time, doc.problem_data.end_time, (doc.solver_settings.time_stepping as JsonObject).time_step], [0, 1, 1]);
  assert.deepEqual(doc.processes.loads_process_list, []);
  const quake = doc.kkss_earthquake as unknown as { directions: { axis: string; spectrum: Record<string, number> }[]; displacement_factors: number[]; modes_rule: string };
  assert.deepEqual(quake.directions.map((d) => d.axis), ["x", "y", "z"]);
  assert.deepEqual(quake.directions[0].spectrum, quake.directions[1].spectrum);
  assert.equal(quake.directions[2].spectrum.tc, 0.15);
  assert.equal(quake.modes_rule, "cqc");
  const vtk = (doc.output_processes.vtk_output as { Parameters: JsonObject }[])[0].Parameters;
  assert.deepEqual(vtk.nodal_solution_step_data_variables, ["DISPLACEMENT", "REACTION"]);
  assert.deepEqual(vtk.gauss_point_variables_extrapolated_to_nodes, []);
  assert.ok(g.warnings.some((w) => /leaves out the loads on "Top"/.test(w)));
  assert.ok(g.extraFiles.some((f) => f.name === "kkss_earthquake_analysis.py" && f.content.includes("class KkssEarthquakeAnalysis")));
  assert.match(g.mainScript, /self\.kkss_members\(_beam_frame, _BEAM_PATH\)/);
  assert.doesNotMatch((await generate(caseState({ elementBase: "CrBeamElement" }))).mainScript, /kkss_members/);
});

test("the spectra are those of EN 1998-1", () => {
  const near = (a: unknown, b: number): void => assert.ok(Math.abs(Number(a) - b) < 1e-9 * Math.max(1, b), `${String(a)} is not ${b}`);
  const design = spectrumOf({ quakeSpectrum: "ec8_design", quakeType: "1", quakeGround: "C", quakeAg: 2, quakeQ: 4 }, false);
  // 3.2.2.5: 2/3·a_g·S at T = 0, 2.5/q·a_g·S on the plateau, and at least 0.2·a_g.
  near(design.start, (2 / 3) * 2 * 1.15);
  near(design.plateau, (2.5 / 4) * 2 * 1.15);
  near(design.floor, 0.4);
  const elastic = spectrumOf({ quakeSpectrum: "ec8_elastic", quakeType: "2", quakeGround: "D", quakeAg: 1, quakeDamping: 0.02 }, false);
  near(elastic.plateau, 2.5 * 1.8 * Math.sqrt(10 / 7));
  near(elastic.floor, 0);
  near(spectrumOf({ quakeSpectrum: "ec8_elastic", quakeAg: 1, quakeDamping: 0.3 }, false).plateau, 2.5 * 1.2 * 0.55);
  // Vertical: a_vg = 0.9 or 0.45 a_g, no soil factor, 3.0 instead of 2.5, and q no higher than 1.5.
  near(spectrumOf({ quakeSpectrum: "ec8_elastic", quakeType: "1", quakeGround: "E", quakeAg: 2, quakeDamping: 0.05 }, true).plateau, 0.9 * 2 * 3);
  near(spectrumOf({ quakeSpectrum: "ec8_design", quakeType: "2", quakeGround: "E", quakeAg: 2, quakeQ: 4 }, true).plateau, (0.45 * 2 * 2.5) / 1.5);
  assert.deepEqual(EC8_SHAPES["1"].B, { S: 1.2, tb: 0.15, tc: 0.5, td: 2 });
});

test("the displacements grow by the behaviour factor, and the vertical axis follows the model", async () => {
  const factors = async (problem: Record<string, JsonValue>) => ((await document(caseState(problem))).kkss_earthquake as unknown as { displacement_factors: number[] }).displacement_factors;
  assert.deepEqual(await factors({ quakeQ: 4, quakeZ: true }), [4, 1.5]);
  assert.deepEqual(await factors({ quakeQ: 4, quakeZ: true, quakeUp: "x" }), [1.5, 4]);
  assert.deepEqual(await factors({ quakeQ: 4, quakeSpectrum: "ec8_elastic" }), [1]);
  assert.deepEqual(await factors({ quakeQ: 3, quakeSpectrum: "table", quakeTable: { table: "0,2; 1,5; 2,1" } }), [3]);
  const flat = await generate({ ...caseState({ quakeY: true, quakeZ: true }), materials: [{ smpPath: "Parts", lawId: "beam_2d", values: { CROSS_AREA: 1e-2, I33: 8e-6 } }] }, parseMdpa(column([0, 3, 0])));
  const quake = (JSON.parse(flat.projectParameters) as { kkss_earthquake: { directions: { axis: string; spectrum: { tc: number } }[] } }).kkss_earthquake;
  assert.deepEqual(quake.directions.map((d) => [d.axis, d.spectrum.tc]), [["x", 0.5], ["y", 0.15]]);
});

test("a case without a spectrum or with parts it cannot shake is refused with the reason", async () => {
  assert.match(await refusal(caseState({ quakeAg: 0 })), /Ground acceleration on rock: enter a value above 0/);
  assert.match(await refusal(caseState({ quakeX: false })), /choose at least one direction/);
  assert.match(await refusal(caseState({ quakeSpectrum: "table" })), /Spectrum table: enter pairs of period and acceleration/);
  assert.match(await refusal(caseState({ quakeSpectrum: "table", quakeTable: { table: "1,2; 0.5,3" } })), /Spectrum table: row 2/);
  assert.match(await refusal(caseState({ quakeSpectrum: "table", quakeZ: true, quakeTable: { table: "0,2; 1,3" } })), /Spectrum table, vertical: enter pairs/);
  assert.match(await refusal(caseState({}, [{ conditionId: "rigidLink", smpPath: "Top", values: {} }])), /Earthquake cannot take "rigidLink" on "Top"/);
  assert.match(await refusal(caseState({ elementBase: "LinearTimoshenkoBeamElement" })), /no mass/);
});

test("the results are read only when complete, and too few modes are named", () => {
  const good = {
    version: 1, status: "ok", axes: ["x", "y"], mass: { total: [10, 10], moving: [9, 9] },
    modes: [{ frequency: 2, period: 0.5, participation: [2.5, 0], mass: [6.3, 0], share: [0.7, 0] }],
    directions: [{ axis: "x", share: 0.7, complete: false, accelerations: [5], groundForce: 31e3 }],
    groundForce: [31e3, 0], displacement: [{ node: 4, value: 0.0125 }, { node: 1, value: 0 }], outsideTable: [],
  };
  const read = parseEarthquake(JSON.stringify(good))!;
  assert.equal(read.status, "ok");
  assert.equal(read.scope, EARTHQUAKE_SCOPE);
  assert.deepEqual(analysisResultRows({ earthquake: read }).map((r) => [r.label, r.ok]), [
    ["Incomplete along X: the modes hold 70 % of the mass and need 90 %. Ask for more modes", false],
    ["Along X: 31 kN on the ground, moves by up to 12.5 mm", false],
  ]);
  assert.equal(parseEarthquake(JSON.stringify({ ...good, modes: [] }))!.status, "no_result");
  assert.equal(parseEarthquake('{"version":1,"status":"running"}')!.status, "running");
  const none = parseEarthquake(JSON.stringify({ version: 1, status: "no_result", reason: "the part can move freely" }))!;
  assert.deepEqual(analysisResultRows({ earthquake: none }), [{ label: "No earthquake response: the part can move freely", ok: false }]);
  assert.equal(parseEarthquake("{"), undefined);
});
