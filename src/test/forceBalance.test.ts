import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { electrostatics } from "../problemtype/builtins/electrostatics";
import { structural } from "../problemtype/builtins/structural";
import { ELECTROSTATICS_MODULE } from "../problemtype/electrostatics";
import { addForceBalance, balanced, FORCE_BALANCE_MODULE } from "../problemtype/forceBalance";
import { generateCase } from "../problemtype/generate";
import type { JsonObject, JsonValue } from "../problemtype/types";

const MDPA = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin Elements SmallDisplacementElement3D4N
1 0 1 2 3 4
End Elements
Begin SubModelPart Solid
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

async function generated(problem: Record<string, JsonValue>) {
  const state = defaultCaseState(structural.decl);
  state.assignments = [{ conditionId: "parts", smpPath: "Solid", values: {} }];
  state.materials = [{ smpPath: "Solid", lawId: "linear_elastic_3d", values: {} }];
  state.values.problem = { ...state.values.problem, ...problem };
  const out = await generateCase(structural, parseMdpa(MDPA), state, "part");
  const parameters = JSON.parse(out.projectParameters) as { solver_settings: JsonObject; processes: Record<string, JsonObject[]> };
  const last = Object.values(parameters.processes).flat().filter((p) => p.python_module === FORCE_BALANCE_MODULE);
  return { linear: parameters.solver_settings.linear_solver_settings as JsonObject | undefined, last, file: out.extraFiles.some((f) => f.name === `${FORCE_BALANCE_MODULE}.py`) };
}

test("multigrid is written with settings that solve a quadratic or curved solid", async () => {
  const { linear } = await generated({ linearSolver: "amgcl" });
  assert.equal(linear?.krylov_type, "lgmres");
  assert.equal(linear?.smoother_type, "spai0");
  assert.ok(Number(linear?.max_iteration) >= 1000);
});

test("a linear run with an iterative solver checks the balance of its forces", async () => {
  for (const linearSolver of ["amgcl", "cg", "bicgstab"]) {
    const { last, file } = await generated({ linearSolver });
    assert.equal(last.length, 1, linearSolver);
    assert.ok(file, linearSolver);
  }
  // A direct solver solves the equations, and a nonlinear run has its own criterion.
  const others: Record<string, JsonValue>[] = [{}, { linearSolver: "LinearSolversApplication.sparse_lu" }, { linearSolver: "cg", analysisType: "non_linear" }];
  for (const problem of others) {
    const { last, file } = await generated(problem);
    assert.deepEqual([last.length, file], [0, false], JSON.stringify(problem));
  }
});

test("a linear heat run checks the balance of its heat, unless something in it follows the temperature", async () => {
  const checks = async (problem: Record<string, JsonValue> = {}, face?: Record<string, JsonValue>, material: Record<string, JsonValue> = {}) => {
    const state = defaultCaseState(convectionDiffusion.decl);
    state.assignments = [{ conditionId: "parts", smpPath: "Solid", values: {} }, { conditionId: "initialTemperature", smpPath: "Solid", values: { value: 300 } }];
    if (face) state.assignments.push({ conditionId: "thermalFace", smpPath: "Solid", values: face });
    state.materials = [{ smpPath: "Solid", lawId: "thermal", values: { DENSITY: 1, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1, ...material } }];
    state.values.problem = { ...state.values.problem, ...problem };
    const out = await generateCase(convectionDiffusion, parseMdpa(MDPA), state, "part");
    const last = (Object.values(JSON.parse(out.projectParameters).processes) as JsonObject[][]).flat().filter((p) => p.python_module === FORCE_BALANCE_MODULE);
    assert.equal(out.extraFiles.some((f) => f.name === `${FORCE_BALANCE_MODULE}.py`), last.length > 0);
    return last.map((p) => [p.process_name, (p.Parameters as JsonObject).what]);
  };
  // Automatic is AMGCL in Kratos's heat solvers.
  for (const linearSolver of ["automatic", "amgcl", "cg"]) for (const solverType of ["transient", "stationary"]) {
    assert.deepEqual(await checks({ linearSolver, solverType }), [["HeatBalanceProcess", "heat"]], `${linearSolver} ${solverType}`);
  }
  assert.deepEqual(await checks({ linearSolver: "LinearSolversApplication.sparse_lu" }), []);
  assert.deepEqual(await checks({ analysisType: "non_linear" }), []);
  assert.deepEqual(await checks({}, { addRadiation: true, emissivity: 0.9 }), []);
  assert.equal((await checks({}, { addConvection: true, convectionCoefficient: 10 })).length, 1);
});

test("an electrostatic run checks its charges before it reports them", () => {
  const state = defaultCaseState(electrostatics.decl);
  assert.equal(balanced("electrostatics", state), "charge");
  const document: JsonObject = { solver_settings: { solver_type: "stationary", analysis_type: "linear" }, processes: { list_other_processes: [{ python_module: "other" }, { python_module: ELECTROSTATICS_MODULE }] } };
  assert.equal(addForceBalance(document, "ElectricModelPart", "charge"), true);
  assert.deepEqual(((document.processes as JsonObject).list_other_processes as JsonObject[]).map((p) => p.python_module), ["other", FORCE_BALANCE_MODULE, ELECTROSTATICS_MODULE]);
  assert.equal(balanced("fluid", state), undefined);
});
