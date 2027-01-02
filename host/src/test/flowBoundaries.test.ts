import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { buoyancy } from "../problemtype/builtins/buoyancy";
import { fluid } from "../problemtype/builtins/fluid";
import { fsi } from "../problemtype/builtins/fsi";
import { rans } from "../problemtype/builtins/rans";
import { planCaseMesh } from "../problemtype/caseMesh";
import { FLOW_BOUNDARIES_MODULE, joinFlowBoundaries } from "../problemtype/flowBoundaries";
import { flowElementProblems } from "../problemtype/flowCells";
import { generateCase } from "../problemtype/generate";
import { writeHydrostaticOutlets } from "../problemtype/hydrostaticOutlet";
import type { Assignment, CaseState, JsonObject, JsonValue, ProblemtypeRuntime } from "../problemtype/types";

const list = (name: string, ids: number[]): string => `Begin SubModelPart${name}\n${ids.join("\n")}\nEnd SubModelPart${name}\n`;
const part = (name: string, nodes: number[], kind: string, ids: number[]): string => `Begin SubModelPart ${name}\n${list("Nodes", nodes)}${list(kind, ids)}End SubModelPart\n`;
const mesh = (element: string, cell: string, face: string, rows: string[], nodes: string): string => `Begin Properties 0
End Properties
Begin Nodes
${nodes}
End Nodes
Begin Elements ${element}
1 0 ${cell}
End Elements
Begin Conditions ${face}
${rows.map((r, i) => `${i + 1} 0 ${r}`).join("\n")}
End Conditions
${part("Body", cell.split(" ").map(Number), "Elements", [1])}${["Wall", "Left", "Right", "Outlet"].map((name, i) => part(name, rows[i].split(" ").map(Number), "Conditions", [i + 1])).join("")}`;

const CORNERS = "1 0 0 0\n2 1 0 0\n3 0 1 0\n4 0 0 1";
const LINEAR = mesh("Element3D4N", "1 2 3 4", "SurfaceCondition3D3N", ["1 3 2", "1 4 3", "1 2 4", "2 3 4"], CORNERS);
const QUADRATIC = mesh("Element3D10N", "1 2 3 4 5 6 7 8 9 10", "SurfaceCondition3D6N", ["1 3 2 7 6 5", "1 4 3 8 10 7", "1 2 4 5 9 8", "2 3 4 6 10 9"], `${CORNERS}\n5 .5 0 0\n6 .5 .5 0\n7 0 .5 0\n8 0 0 .5\n9 .5 0 .5\n10 0 .5 .5`);

const on = (conditionId: string, smpPath: string, values: Record<string, JsonValue> = {}): Assignment => ({ conditionId, smpPath, values });

function flow(runtime: ProblemtypeRuntime, problem: Record<string, JsonValue>, sides: Assignment[], law = "newtonian_3d"): CaseState {
  const state = defaultCaseState(runtime.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = [on("parts", "Body"), ...sides];
  state.materials = [{ smpPath: "Body", lawId: law, values: {} }];
  return state;
}

/** What is added to a case, each with the process that it follows, and whether its file comes with it. */
async function added(state: CaseState, text = LINEAR): Promise<JsonValue[][]> {
  const plan = planCaseMesh(fluid, parseMdpa(text), state, "case", true);
  const out = await generateCase(fluid, plan.caseModel, state, plan.caseStem);
  const lists = Object.values((JSON.parse(out.projectParameters) as { processes: Record<string, JsonObject[]> }).processes);
  const found = lists.flatMap((processes) => processes.flatMap((p, i) => (p.python_module === FLOW_BOUNDARIES_MODULE ? [[p.process_name, p.Parameters, processes[i - 1].python_module]] : [])));
  assert.equal(out.extraFiles.some((f) => f.name === `${FLOW_BOUNDARIES_MODULE}.py`), found.length > 0);
  return found;
}

const wall = on("noSlip", "Wall"), force = on("flowForces", "Wall"), left = on("slip", "Left"), right = on("slip", "Right"), outlet = on("outlet", "Outlet", { value: 0 });

test("slip sides that may share an edge get a common direction there", async () => {
  assert.deepEqual(await added(flow(fluid, {}, [wall, left, right])), [["SlipNormalsProcess", { slip_parts: ["FluidModelPart.Left", "FluidModelPart.Right"] }, "apply_slip_process"]]);
  assert.deepEqual(await added(flow(fluid, {}, [wall, left])), []);
  assert.deepEqual(await added(flow(fluid, {}, [wall, left, left])), []);
  const law = on("wallLaw", "Right");
  assert.deepEqual((await added(flow(fluid, {}, [wall, left, law]))).map(([, parameters]) => parameters), [{ slip_parts: ["FluidModelPart.Left", "FluidModelPart.Right"] }]);
});

test("a wall keeps its force where a slip side or an outlet under pressure takes from it", async () => {
  const kept = [["WallNodesProcess", { wall_parts: ["FluidModelPart.Wall"] }, "apply_slip_process"]];
  assert.deepEqual(await added(flow(fluid, { strategy: "stokes" }, [wall, left, force])), kept);
  assert.deepEqual(await added(flow(fluid, { strategy: "stokes" }, [wall, outlet, force])), []);
  assert.deepEqual((await added(flow(fluid, { strategy: "stokes" }, [wall, on("outlet", "Outlet", { value: 5 }), force]))).map(([name]) => name), ["WallNodesProcess"]);
  assert.deepEqual((await added(flow(fluid, { strategy: "stokes" }, [wall, left, right, force]))).map(([name]) => name), ["SlipNormalsProcess", "WallNodesProcess"]);
  // Bossak writes the reactions of a flow again at the end of a step.
  assert.deepEqual(await added(flow(fluid, {}, [wall, left, force])), []);
});

test("the surface of a structure counts as a wall, and only the slip sides of a flow are joined", () => {
  const process = (python_module: string, model_part_name: string, kratos_module = "KratosMultiphysics.FluidDynamicsApplication"): JsonObject => ({ python_module, kratos_module, Parameters: { model_part_name } });
  const document = (module?: string): JsonObject => ({
    solver_settings: { coupling_settings: { fluid_interfaces_list: ["FluidModelPart.Plate"] } },
    processes: { fluid_boundary_conditions_process_list: [process("apply_slip_process", "F.A", module), process("apply_slip_process", "F.B", module)], other: [process("apply_noslip_process", "F.Floor", module)] },
  });
  const coupled = document();
  assert.equal(joinFlowBoundaries(coupled, true), true);
  const { fluid_boundary_conditions_process_list: first, other } = coupled.processes as Record<string, JsonObject[]>;
  assert.deepEqual(first.slice(2).map((p) => p.Parameters), [{ slip_parts: ["F.A", "F.B"] }, { wall_parts: ["F.Floor", "FluidModelPart.Plate"] }]);
  assert.equal(other.length, 1);
  const water = document("KratosMultiphysics.ShallowWaterApplication");
  assert.equal(joinFlowBoundaries(water, true), true, "two banks of a basin leak at the corner they share as well");
  assert.deepEqual((water.processes as Record<string, JsonObject[]>).fluid_boundary_conditions_process_list[2].Parameters, { slip_parts: ["F.A", "F.B"] });
  const particles = document("KratosMultiphysics.PfemFluidDynamicsApplication");
  assert.equal(joinFlowBoundaries(particles, true), false);
  assert.deepEqual(particles, document("KratosMultiphysics.PfemFluidDynamicsApplication"));
});

const problems = (runtime: ProblemtypeRuntime, problem: Record<string, JsonValue>, sides: Assignment[], text = LINEAR): string[] => {
  const state = flow(runtime, problem, sides);
  return flowElementProblems(runtime.decl, state.values.problem, state.assignments, parseMdpa(text));
};

test("an outlet under pressure is refused where Kratos leaves it out or multiplies it", () => {
  const under = on("outlet", "Outlet", { value: 20 }), deep = on("outlet", "Outlet", { value: 0, hydrostatic: true });
  for (const [runtime, values, says] of [
    [fluid, { strategy: "fractional_step" }, /several times that pressure inside\. Choose the monolithic strategy, or set it to 0/],
    [fluid, { elementType: "axisymmetric" }, /leaves it out of the flow with the axisymmetric element\. Set it to 0/],
    [rans, { flowSolver: "monolithic" }, /leaves it out of a turbulent flow, which then runs to wild speeds\. Set it to 0/],
    [rans, { flowSolver: "fractional_step" }, /wild speeds/],
  ] as [ProblemtypeRuntime, Record<string, JsonValue>, RegExp][]) {
    for (const side of [under, deep]) {
      const found = problems(runtime, values, [side]);
      assert.equal(found.length, 1);
      assert.match(found[0], says);
    }
    assert.deepEqual(problems(runtime, values, [outlet]), []);
  }
  for (const values of [{}, { elementType: "fic" }, { elementType: "weakly_compressible" }, { strategy: "stokes" }] as Record<string, JsonValue>[]) for (const runtime of [fluid, buoyancy]) assert.deepEqual(problems(runtime, values, [under]), []);
});

const outletOf = async (runtime: ProblemtypeRuntime, problem: Record<string, JsonValue>, values: Record<string, JsonValue>, density?: number): Promise<JsonObject> => {
  const state = flow(runtime, problem, [wall, on("outlet", "Outlet", values)]);
  if (density !== undefined) state.materials[0].values = { DENSITY: density };
  const document = JSON.parse((await generateCase(runtime, parseMdpa(LINEAR), state, "case")).projectParameters) as { processes: Record<string, JsonObject[]> };
  return Object.values(document.processes).flat().find((p) => p.python_module === "apply_outlet_process")!.Parameters as JsonObject;
};

test("a hydrostatic outlet becomes a formula, because Kratos finds no density at the nodes", async () => {
  const gravity = { gravityValue: 10, gravityDirection: [0, -2, 0] }, deep = { value: 0, hydrostatic: true, hTop: 3 };
  // The highest node of the outlet is at y = 1, and 2 kg/m³ weigh 20 N/m³.
  const plain = await outletOf(fluid, gravity, deep, 2);
  assert.equal(plain.value, "(80) + (-20)*y");
  assert.equal(plain.hydrostatic_outlet, false);
  assert.equal((await outletOf(fluid, gravity, { ...deep, value: 5 }, 2)).value, "(5) + (80) + (-20)*y");
  assert.equal((await outletOf(fluid, gravity, { ...deep, value: "7*t" }, 2)).value, "(7*t) + (80) + (-20)*y");
  assert.equal((await outletOf(fluid, { gravityValue: 0 }, { ...deep, value: 5 }, 2)).value, 5);
  await assert.rejects(outletOf(fluid, gravity, { ...deep, value: { table: "0, 1\n1, 2" } }, 2), /takes its pressure from a table or a field, and the weight of the fluid cannot be added to that/);
  await assert.rejects(outletOf(fluid, gravity, deep, 0), /needs one fluid material with a positive density/);
  // In coupled cases the fields of the fluid have a prefix.
  const coupled = { ...flow(fsi, {}, [on("f_parts", "Body"), on("f_outlet", "Outlet", deep)]), materials: [{ smpPath: "Body", lawId: "f_newtonian_3d", values: { DENSITY: 2 } }] };
  const written = writeHydrostaticOutlets(fsi.decl, coupled, { f_gravityValue: 10, f_gravityDirection: [0, -1, 0] }, parseMdpa(LINEAR));
  assert.deepEqual([written.problems, written.state.assignments[2].values], [[], { value: "(80) + (-20)*y", hydrostatic: false, hTop: 3 }]);
  // The density of a buoyant flow is at its nodes, and its gravity follows the temperature.
  const state = flow(buoyancy, gravity, [on("outlet", "Outlet", deep)]);
  assert.equal(writeHydrostaticOutlets(buoyancy.decl, state, state.values.problem, parseMdpa(LINEAR)).state, state);
});

test("P2-P1 takes second-order cells and no slip side, and the other elements take linear cells", async () => {
  const p2p1 = { elementType: "p2p1" };
  assert.match(problems(fluid, p2p1, [wall])[0], /^"P2-P1 continuous \(quadratic\)" needs triangles or tetrahedra with a node in the middle of every edge, and this mesh has linear cells\./);
  assert.match(problems(fluid, {}, [wall], QUADRATIC)[0], /with the element "P2-P1 continuous \(quadratic\)" only\. Choose it, or mesh the part with linear cells\.$/);
  assert.deepEqual(problems(fluid, p2p1, [wall, outlet], QUADRATIC), []);
  assert.match(problems(fluid, p2p1, [wall, left], QUADRATIC)[0], /^"Slip wall" on "Left" cannot be used with "P2-P1/);

  const state = flow(fluid, p2p1, [wall, outlet]);
  const plan = planCaseMesh(fluid, parseMdpa(QUADRATIC), state, "case", true);
  // Kratos registers no wall condition with six nodes, and its solver puts its own there.
  assert.deepEqual(plan.caseModel.blocks.map((b) => b.name), ["Element3D10N", "SurfaceCondition3D6N"]);
  const solver = (JSON.parse((await generateCase(fluid, plan.caseModel, state, plan.caseStem)).projectParameters) as { solver_settings: JsonObject }).solver_settings;
  assert.deepEqual(solver.linear_solver_settings, { solver_type: "LinearSolversApplication.sparse_lu" });
});

test("settings that make Kratos stop or lose the friction are refused", () => {
  assert.match(problems(fluid, { timeIntegrated: true, computeReactions: true }, [wall])[0], /Turn off "Compute reactions" or "Element integrates in time"\.$/);
  assert.match(problems(fluid, { elementType: "axisymmetric" }, [on("wallLaw", "Wall")])[0], /loses its friction with the axisymmetric element/);
});
