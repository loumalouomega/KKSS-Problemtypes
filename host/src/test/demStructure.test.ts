import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseMdpa } from "../parser/mdpaParser";
import { writeMdpa } from "../parser/writers/mdpaWriter";
import { defaultCaseState } from "../problemtype/api";
import { analysisResultRows, readAnalysisResults } from "../problemtype/analysisResults";
import { dem } from "../problemtype/builtins/dem";
import { demStructure } from "../problemtype/builtins/demStructure";
import { planCaseMesh } from "../problemtype/caseMesh";
import { generateCase } from "../problemtype/generate";
import { discoverOutputs } from "../problemtype/outputDiscovery";
import { PARTICLE_CONTACT_RESULTS, parseParticleContact } from "../problemtype/particleStructure";
import type { CaseState } from "../problemtype/types";

const part = (name: string, nodes: number[], elements: number[] = []): string =>
  `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\nEnd SubModelPart\n`;

/** A plate of two halves that share nodes 2 and 5, a tetrahedron, and one ball above. */
const MESH = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 2 0 0
4 0 1 0
5 1 1 0
6 2 1 0
7 0.7 0.4 0.2
8 0 0 -1
End Nodes
Begin Elements Element3D3N
1 0 1 2 5
2 0 1 5 4
3 0 2 3 6
4 0 2 6 5
End Elements
Begin Elements Sphere3D1N
9 0 7
End Elements
Begin Elements Element3D4N
10 0 1 2 4 8
End Elements
Begin NodalData RADIUS
7 0 0.1
End NodalData
${part("Plate", [1, 2, 3, 4, 5, 6], [1, 2, 3, 4])}${part("Left", [1, 2, 4, 5], [1, 2])}${part("Right", [2, 3, 5, 6], [3, 4])}${part("Edge", [1, 4])}${part("Ball", [7], [9])}${part("Block", [1, 2, 4, 8], [10])}`;

const STEEL = { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, THICKNESS: 0.01 };

function impact(surfaces = ["Left", "Right"]): CaseState {
  const state = defaultCaseState(demStructure.decl);
  Object.assign(state.values.structure, { s_elementBase: "ShellThinElementCorotational" });
  Object.assign(state.values.coupling, { timeStep: 2e-5, endTime: 0.01 });
  state.assignments = [
    { conditionId: "p_particles", smpPath: "Ball", values: { initialVelocity: [0, 0, -2] } },
    { conditionId: "s_parts", smpPath: "Plate", values: {} },
    { conditionId: "s_displacement", smpPath: "Edge", values: {} },
    ...surfaces.map((smpPath) => ({ conditionId: "contactSurface", smpPath, values: {} })),
  ];
  state.materials = [
    { smpPath: "Plate", lawId: "linear_elastic_plane_stress", values: STEEL },
    { smpPath: "Ball", lawId: "sphereMaterial", values: { PARTICLE_DENSITY: 2600 } },
  ];
  return state;
}

test("a particle case on a structure writes both solvers' meshes from one source", () => {
  const plan = planCaseMesh(demStructure, parseMdpa(MESH), impact(), "impact", true);
  assert.deepEqual([...plan.domainMeshes, ...plan.splitMeshes].map((m) => m.stem), ["impact_Structural", "impactDEM", "impactDEM_FEM_boundary"]);
  const [structure] = plan.domainMeshes;
  const [balls, walls] = plan.splitMeshes.map((m) => m.model);
  assert.deepEqual(walls.blocks.map((b) => [b.kind, b.name, b.count]), [["Conditions", "RigidFace3D3N", 4]]);
  assert.deepEqual([...walls.nodeIds], [1, 2, 3, 4, 5, 6], "the walls keep the structure's node numbers");
  const points = structure.model.blocks.filter((b) => b.name === "PointLoadCondition3D1N");
  assert.deepEqual(points.flatMap((b) => [...b.connectivity]).sort(), [1, 2, 3, 4, 5, 6], "shared nodes are loaded once");
  assert.match(writeMdpa(balls), /Begin NodalData VELOCITY_Z\s+7 0 -2/);
});

test("the documents couple the two solvers once per step", async () => {
  const model = parseMdpa(MESH);
  const state = impact();
  const out = await generateCase(demStructure, planCaseMesh(demStructure, model, state, "impact", true).caseModel, state, "impact");
  const file = (name: string): any => JSON.parse(out.extraFiles.find((f) => f.name === name)!.content);
  const coupling = JSON.parse(out.projectParameters).solver_settings;
  assert.deepEqual(coupling.solvers.particles.solver_wrapper_settings.move_mesh_model_part, ["RigidFacePart.Left", "RigidFacePart.Right"]);
  assert.deepEqual(coupling.coupling_sequence[1].input_data_list.map((d: any) => [d.data, d.data_transfer_operator_options]), [["force_1", ["use_transpose"]], ["force_2", ["use_transpose"]]]);
  const particles = file("ProjectParametersDEM.json");
  const structure = file("ProjectParametersCSM.json");
  assert.deepEqual([particles.problem_name, particles.MaxTimeStep, particles.FinalTime, particles.NeighbourSearchFrequency], ["impact", 2e-5, 0.01, 1]);
  assert.deepEqual([structure.solver_settings.solver_type.toLowerCase(), structure.solver_settings.time_stepping.time_step], ["dynamic", 2e-5]);
  assert.match(JSON.stringify(structure.processes), /kkss_lumped_mass/);
  const materials = file("MaterialsDEM.json");
  const wall = materials.materials.find((m: any) => m.Variables.YOUNG_MODULUS === 2.1e11);
  assert.equal(wall?.Variables.POISSON_RATIO, 0.3, "the contact takes the plate's material");
  assert.equal(materials.material_assignation_table.length, 3);
  assert.match(out.materials, /Structure\.Plate/);
  assert.ok(out.extraFiles.some((f) => f.name === "kkss_particle_contact.py"));
});

test("a case that cannot be coupled names the reason", async () => {
  const model = parseMdpa(MESH);
  const run = (state: CaseState): Promise<unknown> => generateCase(demStructure, model, state, "impact");
  await assert.rejects(run(impact([])), /assign the faces that particles can hit/);
  const mixed = impact();
  mixed.materials.push({ smpPath: "Left", lawId: "linear_elastic_plane_stress", values: { ...STEEL, YOUNG_MODULUS: 7e10 } });
  await assert.rejects(run(mixed), /several materials. Enter its Contact Young modulus/);
  mixed.assignments.filter((a) => a.conditionId === "contactSurface").forEach((a) => (a.values = { youngModulus: 7e10 }));
  await run(mixed);
  const both = impact();
  both.assignments.push({ conditionId: "p_wall", smpPath: "Left", values: {} });
  await assert.rejects(run(both), /both a rigid wall and a particle contact surface/);
  assert.throws(() => planCaseMesh(demStructure, model, impact(["Block"]), "impact", true), /"Block" has no faces that particles can touch/);
});

test("particles over rigid walls can start with a velocity too", () => {
  const state = defaultCaseState(dem.decl);
  state.assignments = [
    { conditionId: "particles", smpPath: "Ball", values: { initialVelocity: [1, 0, -3] } },
    { conditionId: "wall", smpPath: "Plate", values: {} },
  ];
  const balls = writeMdpa(planCaseMesh(dem, parseMdpa(MESH), state, "impact", true).splitMeshes[0].model);
  assert.match(balls, /VELOCITY_X\s+7 0 1\b[\s\S]*VELOCITY_Z\s+7 0 -3/);
  state.assignments[0].values = {};
  assert.doesNotMatch(writeMdpa(planCaseMesh(dem, parseMdpa(MESH), state, "impact", true).splitMeshes[0].model), /VELOCITY/);
});

test("the contact results are read, summed up and dropped after a failure", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "impact-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = {
    version: 1, status: "ok", reason: null, time: 0.01, particles: 1, impulse: [0, 0, -9.95], several_faces: 0,
    max_force: { value: 10737.4, time: 0.0009 }, max_displacement: { value: 0.0024012, time: 0.006, at: [0.5, 0.5, 0] },
  };
  fs.writeFileSync(path.join(dir, "ProjectParametersCoSim.json"), "{}");
  fs.writeFileSync(path.join(dir, PARTICLE_CONTACT_RESULTS), JSON.stringify(result));
  assert.deepEqual(analysisResultRows(readAnalysisResults(dir)!).map((r) => r.label), ["Largest contact force: 10.74 kN", "Contact surface moves by up to 2.401 mm"]);
  const rows = (change: object): { label: string; ok: boolean }[] => analysisResultRows({ particleContact: parseParticleContact(JSON.stringify({ ...result, ...change }))! });
  assert.match(rows({ several_faces: 0.7 })[2].label, /several faces at once/);
  assert.deepEqual(rows({ status: "failed", reason: "A particle went through" }), [{ label: "No result: A particle went through", ok: false }]);
  assert.deepEqual(rows({ max_force: { value: 0, time: 0 } }), [{ label: "No particle touched the structure", ok: false }]);
  // Both solvers' files belong to the run.
  fs.writeFileSync(path.join(dir, "ProjectParametersDEM.json"), JSON.stringify({ problem_name: "impact" }));
  for (const [folder, name] of [["impact_Post_Files", "impact_0.01.post.bin"], ["vtk_output", "Structure_0_1.vtk"]]) {
    fs.mkdirSync(path.join(dir, folder));
    fs.writeFileSync(path.join(dir, folder, name), "");
  }
  assert.deepEqual(discoverOutputs(dir).results.map((f) => path.basename(f)).sort(), ["Structure_0_1.vtk", "impact_0.01.post.bin"]);
});
