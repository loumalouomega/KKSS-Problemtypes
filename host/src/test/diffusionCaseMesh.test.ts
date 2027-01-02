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
import { jouleHeating } from "../problemtype/builtins/jouleHeating";
import { buoyancy } from "../problemtype/builtins/buoyancy";
import { conjugateHeatTransfer } from "../problemtype/builtins/conjugateHeatTransfer";
import { romThermal } from "../problemtype/builtins/rom";
import { thermoMechanical } from "../problemtype/builtins/thermoMechanical";
import { planCaseMesh } from "../problemtype/caseMesh";
import { JOULE_RESULTS, jouleResistance, parseJoule } from "../problemtype/jouleHeating";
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

test("a reduced-order case warns about touching materials, which it cannot separate", () => {
  const touching = (k: number) => planCaseMesh(romThermal, parseMdpa(CUBES), { ...defaultCaseState(romThermal.decl), assignments: thermal(k).assignments, materials: thermal(k).materials }, "cubes", true);
  assert.equal(touching(1).caseModel.nodeCount, 12);
  assert.match(touching(1).warnings.join("\n"), /Materials touch at 4 nodes/);
  assert.doesNotMatch(touching(50).warnings.join("\n"), /Materials touch/);
});

test("conjugate heat transfer cuts both meshes and separates the materials of the solid only", () => {
  const state = defaultCaseState(conjugateHeatTransfer.decl);
  const lawOf = (domain: string) => conjugateHeatTransfer.decl.materialLaws.find((l) => l.domain === domain)!.id;
  state.assignments = ["Left", "Right"].map((smpPath) => ({ conditionId: "s_parts", smpPath, values: {} }));
  state.materials = [
    { smpPath: "Left", lawId: lawOf("solid"), values: { CONDUCTIVITY: 50 } },
    { smpPath: "Right", lawId: lawOf("solid"), values: { CONDUCTIVITY: 1 } },
  ];
  const solidOf = (s: CaseState) => planCaseMesh(conjugateHeatTransfer, parseMdpa(CUBES), s, "cubes", true).domainMeshes.find((m) => m.domainId === "solid")!.model;
  const solid = solidOf(state);
  assert.equal(solid.nodeCount, 16);
  assert.ok(solid.blocks.filter((b) => b.kind === "Elements").every((b) => b.stride === 4));
  assert.equal(solid.constraints?.flatMap((b) => b.rows).length, 4);

  state.assignments[0] = { conditionId: "parts", smpPath: "Left", values: {} };
  state.materials[0] = { smpPath: "Left", lawId: lawOf("fluid"), values: {} };
  assert.equal(solidOf(state).nodeCount, 8, "the fluid beside the solid has a mesh of its own");
});

test("coupled cases conduct through a corrected mesh or a corrected copy", async () => {
  assert.equal(buoyancy.decl.caseMeshSimplices, true);
  assert.equal(thermoMechanical.decl.caseMeshSimplices, undefined, "the structure keeps its hexahedra");
  assert.match(await thermoMechanical.mainScript({} as never), /from kkss_thermal_copy import ThermalCopyAnalysis as analysis_stage_class/);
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

test("an electrostatic case scales its equations for CG and BiCGStab, which take them for solved otherwise", async () => {
  for (const [linearSolver, scaling] of [["cg", true], ["bicgstab", true], ["amgcl", undefined]] as const) {
    const state = capacitor();
    state.values.problem = { ...state.values.problem, linearSolver };
    const { projectParameters } = await generateCase(electrostatics, parseMdpa(CUBES), state, "cubes");
    const { linear_solver_settings } = JSON.parse(projectParameters).solver_settings;
    assert.deepEqual([linear_solver_settings.solver_type, linear_solver_settings.scaling || undefined], [linearSolver, scaling]);
  }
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

const heater = (): CaseState => {
  const state = defaultCaseState(jouleHeating.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Left", values: {} },
    { conditionId: "parts", smpPath: "Right", values: {} },
    { conditionId: "initialTemperature", smpPath: "Left", values: { value: 300 } },
    { conditionId: "initialTemperature", smpPath: "Right", values: { value: 300 } },
    { conditionId: "terminal", smpPath: "Bottom", values: { drive: "current", current: "3*t" } },
    { conditionId: "terminal", smpPath: "End", values: {} },
  ];
  state.materials = [
    { smpPath: "Left", lawId: "thermal", values: { ELECTRICAL_CONDUCTIVITY: 5.8e7, RESISTANCE_TEMPERATURE_COEFFICIENT: 0.0039 } },
    { smpPath: "Right", lawId: "thermal", values: { ELECTRICAL_CONDUCTIVITY: 1e6 } },
  ];
  return state;
};

test("a resistive heating case adds its terminals and conductors to a thermal case", async () => {
  const model = planCaseMesh(jouleHeating, parseMdpa(CUBES), heater(), "cubes", true).caseModel;
  assert.equal(model.nodeCount, 16, "materials that differ only electrically get their own nodes too");
  const generated = await generateCase(jouleHeating, model, heater(), "cubes_case");
  const document = JSON.parse(generated.projectParameters) as JsonObject & { [key: string]: any };
  assert.deepEqual(document.joule_heating.terminals, [
    { name: "Bottom", model_part_name: "ThermalModelPart.Bottom", drive: "current", value: "3*t" },
    { name: "End", model_part_name: "ThermalModelPart.End", drive: "voltage", value: 0 },
  ]);
  assert.deepEqual(document.joule_heating.conductors.map((c: any) => [c.conductivity, c.coefficient]), [[5.8e7, 0.0039], [1e6, 0]]);
  assert.equal(document.output_processes.vtk_output[0].python_module, "kkss_joule_heating");
  assert.equal(document.problem_data.end_time, 1);
  assert.doesNotMatch(generated.materials, /ELECTRICAL|RESISTANCE/, "Kratos has no such variables");
  assert.match(generated.mainScript, /from kkss_joule_heating import JouleHeatingAnalysis as analysis_stage_class/);
  assert.ok(generated.extraFiles.some((f) => f.name === "kkss_joule_heating.py"));

  const steady = heater();
  steady.values.problem.solverType = "stationary";
  steady.values.problem.endTime = 40;
  const once = JSON.parse((await generateCase(jouleHeating, model, steady, "cubes_case")).projectParameters);
  assert.deepEqual([once.problem_data.end_time, once.solver_settings.time_stepping.time_step], [1, 1], "a steady case takes one step");
});

test("a resistive heating case names what is missing", async () => {
  const state = heater();
  state.assignments = state.assignments.filter((a) => a.conditionId === "parts");
  state.materials.forEach((m) => (m.values = {}));
  await assert.rejects(generateCase(jouleHeating, parseMdpa(CUBES), state, "cubes"), /two electric terminals[\s\S]*conducts electricity[\s\S]*0 K/);
  const currents = heater();
  currents.assignments[currents.assignments.length - 1].values = { drive: "current", current: -1 };
  await assert.rejects(generateCase(jouleHeating, parseMdpa(CUBES), currents, "cubes"), /at least one of them a voltage/);
});

test("the results of a current are read and summed up", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "joule-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = {
    version: 1, status: "ok", per_depth: false, time: 50, power: 2.93, energy: 146.5,
    terminals: [{ name: "In", voltage: 0.0988, current: 29.66 }, { name: "Out", voltage: 0, current: -29.66 }],
    max_current_density: { value: 2387324, at: [0, 0, 0.03] },
    max_temperature: { value: 351.0927, at: [0, 0, 0.01], time: 50 },
  };
  fs.writeFileSync(path.join(dir, "ProjectParameters.json"), "{}");
  fs.writeFileSync(path.join(dir, JOULE_RESULTS), JSON.stringify(result));
  const read = readAnalysisResults(dir)!;
  assert.deepEqual(analysisResultRows(read).map((r) => r.label), ["Resistance: 3.331 mΩ", "Heat from the current: 2.93 W", "Highest temperature: 351.09 K"]);
  assert.deepEqual(read.jouleHeating?.maxTemperature, { value: 351.0927, at: [0, 0, 0.01], time: 50 });
  const failed = parseJoule(JSON.stringify({ ...result, status: "no_result", reason: "open circuit" }))!;
  assert.deepEqual([failed.power, failed.terminals], [0, []]);
  assert.deepEqual(analysisResultRows({ jouleHeating: failed }), [{ label: "No resistive heating: open circuit", ok: false }]);
  assert.equal(jouleResistance(parseJoule(JSON.stringify({ ...result, terminals: [...result.terminals, { name: "C", voltage: 0, current: 0 }] }))!), undefined);
});
