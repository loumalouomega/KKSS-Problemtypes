/** Case meshes for the diffusion solver, and the electrostatics problemtype built on it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { parseMdpa } from "../parser/mdpaParser";
import type { MdpaModel } from "../parser/types";
import { defaultCaseState } from "../problemtype/api";
import { analysisResultRows, readAnalysisResults } from "../problemtype/analysisResults";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { electrostatics } from "../problemtype/builtins/electrostatics";
import { planCaseMesh } from "../problemtype/caseMesh";
import { ELECTROSTATICS_RESULTS, electrostaticSolves, parseElectrostatics, siValue, VACUUM_PERMITTIVITY } from "../problemtype/electrostatics";
import { generateCase } from "../problemtype/generate";
import { splitToSimplices } from "../problemtype/simplexCaseMesh";
import type { CaseState, JsonObject } from "../problemtype/types";

const list = (kind: string, ids: number[]): string => `Begin SubModelPart${kind}\n${ids.join("\n")}\nEnd SubModelPart${kind}\n`;

/** Two unit cubes along x, numbered so that the shared face is not cut the same way by chance. */
const CUBES = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 2 1 0
3 1 0 0
4 1 1 0
5 0 1 0
6 2 0 0
7 0 0 1
8 1 0 1
9 1 1 1
10 0 1 1
11 2 0 1
12 2 1 1
End Nodes
Begin Elements Element3D8N
1 0 1 3 4 5 7 8 9 10
2 0 3 6 2 4 8 11 12 9
End Elements
Begin Conditions SurfaceCondition3D4N
1 0 1 5 4 3
2 0 6 2 12 11
End Conditions
Begin SubModelPart Left
${list("Nodes", [1, 3, 4, 5, 7, 8, 9, 10])}${list("Elements", [1])}End SubModelPart
Begin SubModelPart Right
${list("Nodes", [2, 3, 4, 6, 8, 9, 11, 12])}${list("Elements", [2])}End SubModelPart
Begin SubModelPart Bottom
${list("Nodes", [1, 5, 4, 3])}${list("Conditions", [1])}End SubModelPart
Begin SubModelPart End
${list("Nodes", [6, 2, 12, 11])}${list("Conditions", [2])}End SubModelPart
`;

const elementsOf = (model: MdpaModel): Map<number, number[]> => {
  const out = new Map<number, number[]>();
  for (const b of model.blocks) if (b.kind === "Elements") b.entityIds.forEach((id, c) => out.set(id, Array.from(b.connectivity.subarray(c * b.stride, (c + 1) * b.stride))));
  return out;
};
const partOf = (model: MdpaModel, name: string) => model.subModelParts.find((p) => p.name === name)!;
const at = (model: MdpaModel, id: number): number[] => {
  const i = model.nodeIds.indexOf(id);
  return Array.from(model.coords.subarray(3 * i, 3 * i + 3));
};

test("hexahedra become positive tetrahedra that conform and keep volume, parts and boundary faces", () => {
  const { model, cells } = splitToSimplices(parseMdpa(CUBES));
  assert.equal(cells, 2);
  const tets = elementsOf(model);
  assert.equal(tets.size, 12);
  let volume = 0;
  const faces = new Map<string, number>();
  for (const t of tets.values()) {
    const [o, a, b, c] = t.map((id) => at(model, id));
    const [u, v, w] = [a, b, c].map((p) => p.map((x, k) => x - o[k]));
    const six = u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
    assert.ok(six > 0);
    volume += six / 6;
    for (const skip of t) {
      const key = t.filter((id) => id !== skip).sort((x, y) => x - y).join();
      faces.set(key, (faces.get(key) ?? 0) + 1);
    }
  }
  assert.ok(Math.abs(volume - 2) < 1e-12);
  // Ten outer squares of two triangles each; a cut that did not match would leave more.
  assert.equal([...faces.values()].filter((n) => n === 1).length, 20);
  const boundary = model.blocks.find((b) => b.kind === "Conditions")!;
  assert.equal(boundary.name, "SurfaceCondition3D3N");
  for (let c = 0; c < boundary.count; c++) {
    assert.equal(faces.get(Array.from(boundary.connectivity.subarray(3 * c, 3 * c + 3)).sort((x, y) => x - y).join()), 1);
  }
  assert.equal(partOf(model, "Left").elementIds.length, 6);
  assert.equal(partOf(model, "End").conditionIds.length, 2);
});

const thermal = (kRight: number): CaseState => {
  const state = defaultCaseState(convectionDiffusion.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Left", values: {} },
    { conditionId: "parts", smpPath: "Right", values: {} },
    { conditionId: "temperature", smpPath: "Bottom", values: { value: 300 } },
  ];
  state.materials = [
    { smpPath: "Left", lawId: "thermal", values: { CONDUCTIVITY: 50 } },
    { smpPath: "Right", lawId: "thermal", values: { CONDUCTIVITY: kRight } },
  ];
  return state;
};

test("touching materials get their own tied nodes; one material shares them", () => {
  const plan = planCaseMesh(convectionDiffusion, parseMdpa(CUBES), thermal(1), "cubes", true);
  const model = plan.caseModel;
  assert.equal(plan.shouldWriteMesh, true);
  assert.match(plan.warnings.join(), /cuts 2 elements into triangles or tetrahedra/);
  assert.equal(model.nodeCount, 16);
  const [left, right] = ["Left", "Right"].map((name) => new Set(partOf(model, name).nodeIds));
  assert.equal([...left].filter((id) => right.has(id)).length, 0);
  const tets = elementsOf(model);
  for (const id of partOf(model, "Right").elementIds) for (const node of tets.get(id)!) assert.ok(right.has(node));
  const ties = model.constraints!.flatMap((b) => b.rows).flatMap((r) => (r.kind === "linear" ? [r] : []));
  assert.equal(ties.length, 4);
  for (const tie of ties) assert.deepEqual(at(model, tie.slaveIds[0]), at(model, tie.masterIds[0]));
  // The fixed face touches both materials, so it holds both copies of its two shared nodes.
  assert.equal(partOf(model, "Bottom").nodeIds.length, 6);

  assert.equal(planCaseMesh(convectionDiffusion, parseMdpa(CUBES), thermal(50), "cubes", true).caseModel.nodeCount, 12);
});

test("a body that is held fixed keeps the masters of the ties", () => {
  const state = thermal(1);
  state.assignments[2] = { conditionId: "temperature", smpPath: "Right", values: { value: 300 } };
  const { caseModel } = planCaseMesh(convectionDiffusion, parseMdpa(CUBES), state, "cubes", true);
  const right = new Set(partOf(caseModel, "Right").nodeIds);
  for (const row of caseModel.constraints!.flatMap((b) => b.rows)) if (row.kind === "linear") assert.ok(right.has(row.masterIds[0]) && !right.has(row.slaveIds[0]));
});

test("MPI is refused for tied materials", () => {
  const state = { ...thermal(1), parallel: { type: "mpi" as const } };
  assert.throws(() => planCaseMesh(convectionDiffusion, parseMdpa(CUBES), state, "cubes", true), /touching materials.*use threads/);
});

const capacitor = (): CaseState => {
  const state = defaultCaseState(electrostatics.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Left", values: {} },
    { conditionId: "parts", smpPath: "Right", values: {} },
    { conditionId: "electrode", smpPath: "Bottom", values: { voltage: 5 } },
    { conditionId: "electrode", smpPath: "End", values: {} },
    { conditionId: "bodyCharge", smpPath: "Left", values: { value: 1e-6 } },
  ];
  state.materials = [
    { smpPath: "Left", lawId: "dielectric", values: { RELATIVE_PERMITTIVITY: 2 } },
    { smpPath: "Right", lawId: "dielectric", values: {} },
  ];
  return state;
};

test("an electrostatic case solves once per electrode and names its results electrically", async () => {
  const model = planCaseMesh(electrostatics, parseMdpa(CUBES), capacitor(), "cubes", true).caseModel;
  const generated = await generateCase(electrostatics, model, capacitor(), "cubes_case");
  const document = JSON.parse(generated.projectParameters) as JsonObject & { [key: string]: any };
  assert.deepEqual(document.problem_data.end_time, 2.5);
  assert.equal(document.solver_settings.compute_reactions, true);
  const process = document.processes.list_other_processes.at(-1);
  assert.equal(process.python_module, "kkss_electrostatics");
  assert.deepEqual(process.Parameters.electrodes.map((e: any) => [e.name, e.voltage]), [["Bottom", 5], ["End", 0]]);
  assert.deepEqual(process.Parameters.body_charges, [{ model_part_name: "ElectricModelPart.Left", density: 1e-6 }]);
  const [vtk] = document.output_processes.vtk_output;
  assert.equal(vtk.python_module, "kkss_electrostatics");
  assert.equal(vtk.kratos_module, undefined);
  assert.deepEqual(vtk.Parameters.nodal_solution_step_data_variables, ["TEMPERATURE"]);
  assert.deepEqual(JSON.parse(generated.materials).properties.map((p: any) => p.Material.Variables), [
    { CONDUCTIVITY: 2 * VACUUM_PERMITTIVITY },
    { CONDUCTIVITY: VACUUM_PERMITTIVITY },
  ]);
  assert.ok(generated.extraFiles.some((f) => f.name === "kkss_electrostatics.py" && f.content.includes("ELECTRIC_POTENTIAL")));
});

test("an electrostatic case needs an electrode and a real insulator", async () => {
  const state = capacitor();
  state.assignments = state.assignments.filter((a) => a.conditionId !== "electrode");
  state.materials[0].values.RELATIVE_PERMITTIVITY = 0.5;
  await assert.rejects(generateCase(electrostatics, parseMdpa(CUBES), state, "cubes"), /at least one electrode[\s\S]*"Left".*below 1/);
  assert.equal(electrostaticSolves({ electrodes: [{ name: "a", modelPart: "a", voltage: 1 }], capacitances: true }), 1);
});

test("the results file is read, summed up and dropped when it is older than the case", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "electro-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = {
    version: 1, status: "ok", per_depth: false, energy: 1e-9, free_charge: 0,
    electrodes: [{ name: "A", voltage: 10, charge: 2.24e-10 }, { name: "B", voltage: 0, charge: -2.24e-10 }],
    max_field: { value: 191500, element: 7, at: [0, 0, 0.1] },
    capacitances: [{ between: ["A", "B"], value: 2.24e-11 }],
  };
  fs.writeFileSync(path.join(dir, "ProjectParameters.json"), "{}");
  fs.writeFileSync(path.join(dir, ELECTROSTATICS_RESULTS), JSON.stringify(result));
  const read = readAnalysisResults(dir)!;
  assert.deepEqual(read.electrostatics?.capacitances, [{ between: ["A", "B"], value: 2.24e-11 }]);
  assert.deepEqual(analysisResultRows(read).map((r) => r.label), ["Capacitance: 22.4 pF", "Largest field: 191.5 kV/m"]);
  fs.utimesSync(path.join(dir, ELECTROSTATICS_RESULTS), 1, 1);
  assert.equal(readAnalysisResults(dir), undefined);

  const failed = parseElectrostatics(JSON.stringify({ version: 1, status: "no_result", reason: "touching", energy: 3 }))!;
  assert.equal(failed.energy, 0);
  assert.deepEqual(analysisResultRows({ electrostatics: failed }), [{ label: "No electric field: touching", ok: false }]);
  assert.equal(parseElectrostatics("{"), undefined);
});

test("values carry four figures and an SI prefix", () => {
  assert.deepEqual([2.24e-11, -1e-6, 0, 999.99, 3e12, 5e-18].map((v) => siValue(v, "F")), ["22.4 pF", "-1 µF", "0 F", "1 kF", "3000 GF", "0.005 fF"]);
});
