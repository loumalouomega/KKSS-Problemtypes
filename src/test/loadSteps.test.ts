import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLoadSteps, cutsFailedSteps } from "../problemtype/loadSteps";

const document = () => ({
  problem_data: { start_time: 0, end_time: 1 },
  solver_settings: { time_stepping: { time_step: 0.1 } },
  processes: {
    constraints_process_list: [{ Parameters: { variable_name: "DISPLACEMENT", value: [0, 0.01, null] } }],
    loads_process_list: [
      { Parameters: { variable_name: "POINT_LOAD", modulus: 350 } },
      { Parameters: { variable_name: "LINE_LOAD", modulus: "10*x" } },
    ],
  },
});
const values = { solverType: "static", analysisType: "non_linear", loadSteps: 10 };

test("loads and prescribed movements ramp, ending half a step short so no extra step is taken", () => {
  const warnings: string[] = [];
  const out = applyLoadSteps(document(), values, warnings) as ReturnType<typeof document>;
  assert.deepEqual(out.problem_data, { start_time: 0, end_time: 0.95 });
  assert.deepEqual(out.solver_settings, { time_stepping: { time_step: 0.1 } });
  assert.deepEqual(out.processes.constraints_process_list[0].Parameters.value, [0, "0.01*t", null]);
  assert.equal(out.processes.loads_process_list[0].Parameters.modulus, "350*t");
  assert.equal(out.processes.loads_process_list[1].Parameters.modulus, "10*x");
  assert.match(warnings[1], /LINE_LOAD/);
});

test("nothing changes without load steps, or for a linear case", () => {
  const given = document();
  assert.equal(applyLoadSteps(given, { ...values, loadSteps: 1 }, []), given);
  assert.equal(applyLoadSteps(given, { ...values, analysisType: "linear" }, []), given);
});

test("failed steps are cut only in the plain structural analysis, and not for corotational beams", () => {
  const structural = { analysis_stage: "KratosMultiphysics.StructuralMechanicsApplication.structural_mechanics_analysis" };
  const asked = { ...values, loadStepCuts: true, elementBase: "TotalLagrangianElement" };
  assert.equal(cutsFailedSteps(structural, asked), true);
  assert.equal(cutsFailedSteps(structural, values), false);
  assert.equal(cutsFailedSteps(structural, { ...asked, loadSteps: 1 }), false);
  assert.equal(cutsFailedSteps(structural, { ...asked, elementBase: "CrBeamElement" }), false);
  assert.equal(cutsFailedSteps({ analysis_stage: "KratosMultiphysics.ContactStructuralMechanicsApplication.contact_structural_mechanics_analysis" }, asked), false);
});
