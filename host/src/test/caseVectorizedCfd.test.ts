import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { fluid } from "../problemtype/builtins/fluid";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { generateCase } from "../problemtype/generate";

function fixture(dim = 2) {
  const mesh = parseMdpa(`Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
${dim === 3 ? "4 0 0 1" : ""}
End Nodes
Begin Elements Element${dim}D${dim + 1}N
1 0 1 2 3${dim === 3 ? " 4" : ""}
End Elements
Begin SubModelPart Fluid
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
Begin SubModelPart Ref
Begin SubModelPartNodes
1
End SubModelPartNodes
End SubModelPart
`);
  const state = defaultCaseState(fluid.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Fluid", values: {} },
    { conditionId: "pressureConstraints", smpPath: "Ref", values: { constrained: true, value: 0 } },
  ];
  state.materials = [{ smpPath: "Fluid", lawId: `newtonian_${dim}d`, values: {} }];
  state.values.problem.strategy = "vectorized";
  return { state, mesh, run: () => generateCase(fluid, mesh, state, "cavity") };
}

test("GPU CFD uses the dedicated stage, property 1 and modeler import", async () => {
  const { run } = fixture();
  const result = await run();
  const p = JSON.parse(result.projectParameters);
  assert.equal(p.analysis_stage, "KratosMultiphysics.FluidDynamicsApplication.vectorized_cfd_stage");
  assert.equal(p.problem_data.parallel_type, "gpu");
  assert.equal(p.problem_data.precision, "float32");
  assert.deepEqual(p.modelers[0].parameters, { input_filename: "cavity", model_part_name: "FluidModelPart" });
  assert.equal(JSON.parse(result.materials).properties[0].properties_id, 1);
  assert.deepEqual(p.solver_settings, {
    domain_size: 2, model_part_name: "FluidModelPart", compute_reactions: false,
    material_import_settings: { materials_filename: "FluidMaterials.json" },
    weak_compressibility: false, time_scheme: "RK4",
    time_stepping: { time_step: 0.01, max_cfl_number: 0.5, max_fourier_number: 0.5 },
    linear_solver_settings: { tolerance: 1e-6, max_iteration: 200 },
  });
  assert.equal(p.processes.boundary_conditions_process_list[0].Parameters.variable_name, "PRESSURE");
  assert.ok(!result.warnings.some(w => w.includes("No condition fixes the pressure")));
  assert.match(result.mainScript, /class KKSSVectorizedCFDStage\(VectorizedCFDStage\)/);
  assert.match(result.mainScript, /cupy.cuda.runtime.getDeviceCount/);
  assert.match(result.mainScript, /part.CreateNewGeometry/);
  assert.match(result.mainScript, /def KeepAdvancingSolutionLoop/);
});

test("OpenMP uses the same vectorized solver and explicit numerical limits", async () => {
  const { state, run } = fixture(3);
  Object.assign(state.values.problem, { cfdBackend: "OpenMP", cfdPrecision: "float64", maxCfl: 0.75,
    maxFourier: 0.4, cfdIterations: 500, cfdTolerance: 0.001, timeStep: 0.1, gravityValue: 9.81 });
  const p = JSON.parse((await run()).projectParameters);
  assert.equal(p.problem_data.parallel_type, "OpenMP");
  assert.equal(p.problem_data.precision, "float64");
  assert.equal(p.solver_settings.domain_size, 3);
  assert.deepEqual(p.solver_settings.time_stepping, { time_step: 0.1, max_cfl_number: 0.75, max_fourier_number: 0.4 });
  assert.deepEqual(p.solver_settings.linear_solver_settings, { tolerance: 0.001, max_iteration: 500 });
  assert.equal(p.processes.gravity[0].Parameters.modulus, 9.81);
});

test("vectorized settings are exclusive to standalone fluid and leave monolithic unchanged", async () => {
  assert.deepEqual(BUILTIN_PROBLEMTYPES.filter(r => JSON.stringify(r.decl).includes('"cfdBackend"')).map(r => r.decl.id), ["fluid"]);
  const { state, run } = fixture();
  state.values.problem.strategy = "monolithic";
  const result = await run();
  assert.equal(JSON.parse(result.projectParameters).solver_settings.solver_type, "Monolithic");
  assert.doesNotMatch(result.mainScript, /VectorizedCFDStage/);
});

test("unsupported vectorized cases fail before writing files", async () => {
  const { state, mesh, run } = fixture();
  state.parallel = { type: "mpi" };
  await assert.rejects(run(), /MPI/);
  delete state.parallel;
  state.values.problem.maxCfl = 0;
  await assert.rejects(run(), /positive maxCfl/);
  state.values.problem.maxCfl = 0.5;
  mesh.blocks[0].stride = 4;
  await assert.rejects(run(), /linear triangle/);
  mesh.blocks[0].stride = 3;
  state.materials = [];
  await assert.rejects(run(), /one constant Newtonian/);
});
