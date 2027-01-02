import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { cosim } from "../problemtype/builtins/cosim";
import { embeddedFluid } from "../problemtype/builtins/embeddedFluid";
import { fluid } from "../problemtype/builtins/fluid";
import { fsi } from "../problemtype/builtins/fsi";
import { rans } from "../problemtype/builtins/rans";
import { twoFluids } from "../problemtype/builtins/twoFluids";
import { generateCase } from "../problemtype/generate";
import type { Assignment, JsonObject, JsonValue } from "../problemtype/types";
import { WALL_FORCES, wallForceProblems, weakCouplingNotes } from "../problemtype/wallForces";

const force: Assignment[] = [{ conditionId: "noSlip", smpPath: "Wall", values: {} }, { conditionId: "flowForces", smpPath: "Wall", values: {} }];
const of = (decl: typeof fluid.decl, values: Record<string, JsonValue>, assignments = force): string[] => wallForceProblems(decl, values, assignments);

const loose: Assignment[] = [force[1]];

test("the force on a wall is refused where Kratos gives none, with a way out", () => {
  assert.deepEqual(of(fluid.decl, { strategy: "monolithic", elementType: "qsvms", timeIntegrated: true }), [
    '"Forces and moments on a body" on "Wall" needs the force of the flow on the wall, and Kratos gives a wrong one here, because Quasi-static VMS writes no reactions when it integrates in time itself. Turn off "Element integrates in time", or remove it.',
  ]);
  assert.match(of(fluid.decl, { strategy: "monolithic", elementType: "p2p1" })[0], /because P2-P1 writes no reactions\. Use Quasi-static VMS on a mesh of linear cells, or remove it\.$/);
  assert.match(of(rans.decl, { flowSolver: "fractional_step" })[0], /its fractional step writes no reactions\. Use the monolithic flow solver, or remove it\.$/);
});

test("elements that integrate in time themselves give the force on a no-slip wall only", () => {
  for (const values of [{ strategy: "stokes" }, { strategy: "monolithic", elementType: "weakly_compressible" }, { strategy: "monolithic", elementType: "axisymmetric" }] as Record<string, JsonValue>[]) {
    assert.deepEqual(of(fluid.decl, values), [], JSON.stringify(values));
    assert.match(of(fluid.decl, values, loose)[0], /Give "Wall" the condition "No-slip wall", or use Quasi-static VMS, or remove it\.$/);
  }
  for (const { decl } of [twoFluids, embeddedFluid]) {
    assert.deepEqual(of(decl, {}), []);
    assert.match(of(decl, {}, loose)[0], /Give "Wall" the condition "No-slip wall", or remove it\.$/);
  }
  const inside: Assignment[] = [{ conditionId: "noSlip", smpPath: "Skin/Wall", values: {} }, { conditionId: "flowForces", smpPath: "Skin/Wall/Left", values: {} }];
  assert.deepEqual(of(fluid.decl, { strategy: "stokes" }, inside), []);
  assert.equal(of(fluid.decl, { strategy: "stokes" }, [inside[0], { ...inside[1], smpPath: "Skin/Wall 2" }]).length, 1);
});

test("nothing is said where the force is right, or not asked for", () => {
  for (const elementType of ["qsvms", "dvms", "fic", "vms"]) for (const on of [force, loose]) assert.deepEqual(of(fluid.decl, { strategy: "monolithic", elementType }, on), []);
  assert.deepEqual(of(fluid.decl, { strategy: "fractional_step" }), []);
  assert.deepEqual(of(rans.decl, { flowSolver: "monolithic" }), []);
  assert.deepEqual(of(fluid.decl, { strategy: "monolithic", elementType: "p2p1" }, [force[0]]), []);
});

test("every problemtype that offers Stokes flow and a wall force needs the wall to hold the flow", () => {
  const offers = BUILTIN_PROBLEMTYPES.filter(({ decl }) => decl.conditions.some((c) => WALL_FORCES.has(c.id)) && JSON.stringify(decl).includes('"stokes"'));
  assert.deepEqual(offers.map(({ decl }) => decl.id).sort(), ["buoyancy", "conjugateHeatTransfer", "fluid", "romFluid"]);
  for (const { decl } of offers) assert.deepEqual([of(decl, { strategy: "stokes" }).length, of(decl, { strategy: "stokes" }, loose).length], [0, 1], decl.id);
});

test("a structure is not loaded where the flow gives no force that fits", () => {
  for (const { decl } of [fsi, cosim]) {
    for (const values of [{ f_elementType: "qsvms" }, { f_elementType: "weakly_compressible" }, { f_strategy: "stokes", f_elementType: "axisymmetric" }, { f_strategy: "fractional_step" }] as Record<string, JsonValue>[]) {
      assert.deepEqual(of(decl, { f_strategy: "monolithic", ...values }, []), [], JSON.stringify(values));
    }
    assert.deepEqual(of(decl, { f_strategy: "monolithic", f_elementType: "qsvms", f_timeIntegrated: true }, []), [
      'The structure is loaded with the force of the flow on its walls, and Kratos gives none that fits with this fluid formulation, because Quasi-static VMS writes no reactions when it integrates in time itself. Turn off "Element integrates in time".',
    ]);
    assert.match(of(decl, { f_strategy: "monolithic", f_elementType: "axisymmetric" }, [])[0], /the structure does not turn with it\. Use Quasi-static VMS\.$/);
    assert.match(of(decl, { f_strategy: "monolithic", f_elementType: "p2p1" }, [])[0], /P2-P1 writes no reactions\. Use Quasi-static VMS\.$/);
  }
});

test("weak coupling with a heavy fluid comes with a warning", () => {
  const notes = (decl: typeof cosim.decl, fluidDensity: number, values: Record<string, JsonValue> = {}): string[] =>
    weakCouplingNotes(decl, { couplingType: "weak", aleMesh: true, ...values }, {
      assignments: [{ conditionId: "f_parts", smpPath: "Water", values: {} }, { conditionId: "s_parts", smpPath: "Slab", values: {} }],
      materials: [{ smpPath: "Water", lawId: "newtonian_3d", values: { DENSITY: fluidDensity } }, { smpPath: "Slab", lawId: "linear_elastic_3d", values: { DENSITY: 7850 } }],
    });
  assert.deepEqual(notes(cosim.decl, 1000), ["The fluid (1000 kg/m³) is not light next to the structure (7850 kg/m³), and with weak coupling the structure can then swing much too far. Choose strong coupling."]);
  assert.deepEqual(notes(cosim.decl, 1.2), []);
  assert.deepEqual(notes(cosim.decl, Number.NaN), []);
  // Without a mesh that moves, the fluid does not feel the structure.
  for (const values of [{ couplingType: "strong" }, { aleMesh: false }] as Record<string, JsonValue>[]) assert.deepEqual(notes(cosim.decl, 1000, values), []);
  assert.deepEqual(notes(fsi.decl, 1000), []);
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

test("a solver that writes reactions on request does so when a force is read from them", async () => {
  const on = async (values: Record<string, JsonValue>, assignments: Assignment[]): Promise<JsonValue> => ((await generated(fluid, assignments, values)).solver_settings as JsonObject).compute_reactions;
  assert.equal(await on({ strategy: "fractional_step" }, [force[0]]), false);
  for (const values of [{ strategy: "fractional_step" }, { strategy: "stokes" }, { elementType: "weakly_compressible" }] as Record<string, JsonValue>[]) assert.equal(await on(values, force), true, JSON.stringify(values));
  // Kratos stops when this element has to write them.
  assert.equal(await on({ elementType: "qsvms", timeIntegrated: true }, [force[0]]), false);
});

test("an embedded case keeps the outputs that its conditions ask for", async () => {
  const list = ((await generated(embeddedFluid, [force[0], { conditionId: "pressureCoefficient", smpPath: "Wall", values: {} }])).processes as JsonObject).auxiliar_process_list as JsonObject[];
  assert.deepEqual(list.map((p) => p.process_name), ["ComputePressureCoefficientProcess", "ApplyDistanceModificationProcess"]);
});
