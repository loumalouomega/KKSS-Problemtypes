import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { embeddedFluid } from "../problemtype/builtins/embeddedFluid";
import { fluid } from "../problemtype/builtins/fluid";
import { fsi } from "../problemtype/builtins/fsi";
import { rans } from "../problemtype/builtins/rans";
import { twoFluids } from "../problemtype/builtins/twoFluids";
import { generateCase } from "../problemtype/generate";
import type { Assignment, JsonObject, JsonValue } from "../problemtype/types";
import { WALL_FORCES, wallForceProblems } from "../problemtype/wallForces";

const force: Assignment[] = [{ conditionId: "noSlip", smpPath: "Wall", values: {} }, { conditionId: "flowForces", smpPath: "Wall", values: {} }];
const of = (decl: typeof fluid.decl, values: Record<string, JsonValue>, assignments = force): string[] => wallForceProblems(decl, values, assignments);

test("the force on a wall is refused where Kratos gets it wrong, with a way out", () => {
  assert.deepEqual(of(fluid.decl, { strategy: "monolithic", elementType: "weakly_compressible" }), [
    '"Forces and moments on a body" on "Wall" needs the force of the flow on the wall, and Kratos gives a wrong one here, because its elements integrate in time themselves. Use Quasi-static VMS, or remove it.',
  ]);
  assert.match(of(fluid.decl, { strategy: "stokes", elementType: "qsvms" })[0], /Use Quasi-static VMS, or remove it\.$/);
  assert.match(of(fluid.decl, { strategy: "monolithic", elementType: "qsvms", timeIntegrated: true })[0], /Turn off "Element integrates in time", or remove it\.$/);
  assert.match(of(rans.decl, { flowSolver: "fractional_step" })[0], /its fractional step writes no reactions\. Use the monolithic flow solver, or remove it\.$/);
  for (const { decl } of [twoFluids, embeddedFluid]) assert.match(of(decl, {})[0], /themselves\. Remove it\.$/);
});

test("nothing is said where the force is right, or not asked for", () => {
  for (const elementType of ["qsvms", "dvms", "fic", "vms"]) assert.deepEqual(of(fluid.decl, { strategy: "monolithic", elementType }), []);
  assert.deepEqual(of(fluid.decl, { strategy: "fractional_step" }), []);
  assert.deepEqual(of(rans.decl, { flowSolver: "monolithic" }), []);
  assert.deepEqual(of(fluid.decl, { strategy: "stokes" }, [force[0]]), []);
});

test("every problemtype that offers Stokes flow and a wall force refuses the two together", () => {
  const offers = BUILTIN_PROBLEMTYPES.filter(({ decl }) => decl.conditions.some((c) => WALL_FORCES.has(c.id)) && JSON.stringify(decl).includes('"stokes"'));
  assert.deepEqual(offers.map(({ decl }) => decl.id).sort(), ["buoyancy", "conjugateHeatTransfer", "fluid", "romFluid"]);
  for (const { decl } of offers) assert.equal(of(decl, { strategy: "stokes" }).length, 1, decl.id);
});

test("a structure is not loaded with a wrong force", () => {
  assert.deepEqual(of(fsi.decl, { f_strategy: "monolithic", f_elementType: "qsvms", f_timeIntegrated: false }, []), []);
  assert.deepEqual(of(fsi.decl, { f_strategy: "monolithic", f_elementType: "axisymmetric" }, []), [
    "The structure is loaded with the force of the flow on its walls, and Kratos gives a wrong one with this fluid formulation, because its elements integrate in time themselves. Use Quasi-static VMS.",
  ]);
});

const MESH = `Begin Properties 0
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
Begin Conditions SurfaceCondition3D3N
1 0 1 2 3
End Conditions
Begin NodalData DISTANCE
1 0 1
2 0 1
3 0 1
4 0 1
End NodalData
Begin SubModelPart Body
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
Begin SubModelPart Wall
Begin SubModelPartNodes
1
2
3
End SubModelPartNodes
Begin SubModelPartConditions
1
End SubModelPartConditions
End SubModelPart
`;

const generated = async (runtime: typeof fluid, assignments: Assignment[], values: Record<string, JsonValue> = {}): Promise<JsonObject> => {
  const state = defaultCaseState(runtime.decl);
  Object.assign(state.values.problem, values);
  state.assignments = [{ conditionId: "parts", smpPath: "Body", values: {} }, ...assignments];
  state.materials = [{ smpPath: "Body", lawId: "newtonian_3d", values: {} }];
  return JSON.parse((await generateCase(runtime, parseMdpa(MESH), state, "case")).projectParameters) as JsonObject;
};

test("the fractional step computes reactions when a force is read from them", async () => {
  const on = async (assignments: Assignment[]): Promise<JsonValue> => ((await generated(fluid, assignments, { strategy: "fractional_step" })).solver_settings as JsonObject).compute_reactions;
  assert.equal(await on([force[0]]), false);
  assert.equal(await on(force), true);
});

test("an embedded case keeps the outputs that its conditions ask for", async () => {
  const list = ((await generated(embeddedFluid, [force[0], { conditionId: "pressureCoefficient", smpPath: "Wall", values: {} }])).processes as JsonObject).auxiliar_process_list as JsonObject[];
  assert.deepEqual(list.map((p) => p.process_name), ["ComputePressureCoefficientProcess", "ApplyDistanceModificationProcess"]);
});
