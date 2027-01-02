import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { shallowWater } from "../problemtype/builtins/shallowWater";
import { generateCase } from "../problemtype/generate";
import type { JsonObject, JsonValue } from "../problemtype/types";

// Two triangles on a square: the walls Left and Top meet at node 4, and Slant is the diagonal.
const SQUARE = parseMdpa(`Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
End Nodes
Begin Elements Element2D3N
1 0 1 2 3
2 0 1 3 4
End Elements
Begin Conditions LineCondition2D2N
1 0 4 1
2 0 3 4
3 0 2 3
4 0 1 3
End Conditions
Begin SubModelPart Water
Begin SubModelPartNodes
1
2
3
4
End SubModelPartNodes
Begin SubModelPartElements
1
2
End SubModelPartElements
End SubModelPart
${[["Left", 4, 1, 1], ["Top", 3, 4, 2], ["Right", 2, 3, 3], ["Slant", 1, 3, 4]].map(([name, a, b, id]) => `Begin SubModelPart ${name}
Begin SubModelPartNodes
${a}
${b}
End SubModelPartNodes
Begin SubModelPartConditions
${id}
End SubModelPartConditions
End SubModelPart
`).join("")}`);

const on = (conditionId: string, smpPath: string, values: Record<string, JsonValue> = {}) => ({ conditionId, smpPath, values });

async function made(problem: Record<string, JsonValue>, assignments: ReturnType<typeof on>[]) {
  const state = defaultCaseState(shallowWater.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = [on("parts", "Water"), ...assignments];
  state.materials = [{ smpPath: "Water", lawId: "manning", values: {} }];
  const out = await generateCase(shallowWater, SQUARE, state, "pool");
  const document = JSON.parse(out.projectParameters);
  const boundaries: JsonObject[] = document.processes.boundary_conditions_process_list;
  return { ...out, solver: document.solver_settings as JsonObject, boundaries, modules: out.extraFiles.map((f) => f.name).filter((name) => name.startsWith("kkss_")) };
}

test("the wave solvers hold the velocity across their walls, and a velocity of the case goes first", async () => {
  const walls = [on("slip", "Left"), on("slip", "Top"), on("imposedVelocity", "Right", { value: [0.1, 0, 0] })];
  const waves = await made({ solver: "wave_solver" }, walls);
  assert.deepEqual(waves.boundaries.map((p) => p.process_name), ["AssignVectorVariableProcess", "WaveWallsProcess"]);
  assert.deepEqual(waves.boundaries[1].Parameters, { wall_parts: ["main_model_part.Left", "main_model_part.Top"], held_parts: ["main_model_part.Right"] });
  assert.deepEqual(waves.modules, ["kkss_shallow_boundaries.py"]);
  // The stabilized solver keeps Kratos' own wall, with the directions of both walls at the corner.
  const flow = await made({}, [on("slip", "Left"), on("slip", "Top")]);
  assert.deepEqual(flow.boundaries.map((p) => p.process_name), ["ApplySlipProcess", "ApplySlipProcess", "SlipNormalsProcess"]);
  assert.deepEqual(flow.modules, ["kkss_flow_boundaries.py"]);
});

test("a flow through a side holds the two components that shallow water has", async () => {
  const { boundaries, modules } = await made({}, [on("imposedFlowRate", "Right", { value: [0.1, 0.2, 0] })]);
  assert.deepEqual((boundaries[0].Parameters as JsonObject).value, [0.1, 0.2, null]);
  assert.deepEqual(modules, []);
});

test("the chosen time scheme reaches Kratos, and one that the solution type lacks is named", async () => {
  const scheme = async (problem: Record<string, JsonValue>) => {
    const { solver, warnings } = await made(problem, []);
    return [solver.time_integration_scheme, warnings.some((w) => w.includes("runs with BDF"))];
  };
  assert.deepEqual(await scheme({}), [undefined, false]);
  assert.deepEqual(await scheme({ solver: "wave_solver" }), ["bdf", false]);
  assert.deepEqual(await scheme({ solver: "wave_solver", scheme: "cn" }), ["crank_nicolson", false]);
  assert.deepEqual(await scheme({ solver: "wave_solver", scheme: "Adams-Moulton" }), ["bdf", true]);
  assert.deepEqual(await scheme({ solver: "boussinesq_solver" }), ["bdf", false]);
  assert.deepEqual(await scheme({ solver: "boussinesq_solver", scheme: "Adams-Moulton" }), ["Adams-Moulton", false]);
  assert.deepEqual(await scheme({ scheme: "cn" }), [undefined, true]);
});

test("what a solution type does not read, or gets wrong, stops Generate", async () => {
  await assert.rejects(made({ solver: "wave_solver" }, [on("imposedFlowRate", "Right", { value: [1, 0, 0] })]), /"Imposed flow rate" on "Right" has no effect, because this solution type solves for the velocity\. Use "Imposed velocity"\./);
  await assert.rejects(made({}, [on("imposedVelocity", "Right", { value: [1, 0, 0] })]), /solves for the flow rate\. Use "Imposed flow rate"\./);
  await assert.rejects(made({ solver: "boussinesq_solver" }, [on("slip", "Left"), on("slip", "Slant")]), /"Slip wall" on "Slant" has edges that lie neither along x nor along y/);
  await made({ solver: "boussinesq_solver" }, [on("slip", "Left"), on("slip", "Top")]);
  await made({ solver: "wave_solver" }, [on("slip", "Slant")]);
});
