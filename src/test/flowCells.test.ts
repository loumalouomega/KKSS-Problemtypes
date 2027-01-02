import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { compressibleFluid } from "../problemtype/builtins/compressibleFluid";
import { cosim } from "../problemtype/builtins/cosim";
import { embeddedFluid } from "../problemtype/builtins/embeddedFluid";
import { fluid } from "../problemtype/builtins/fluid";
import { freeSurface } from "../problemtype/builtins/freeSurface";
import { fsi } from "../problemtype/builtins/fsi";
import { potentialFlow } from "../problemtype/builtins/potentialFlow";
import { rans } from "../problemtype/builtins/rans";
import { romFluid, romPotentialFlow } from "../problemtype/builtins/rom";
import { shallowWater } from "../problemtype/builtins/shallowWater";
import { twoFluids } from "../problemtype/builtins/twoFluids";
import { planCaseMesh } from "../problemtype/caseMesh";
import { generateCase } from "../problemtype/generate";
import type { Assignment, CaseState, JsonObject, JsonValue, ProblemtypeRuntime } from "../problemtype/types";

const list = (name: string, ids: number[]): string => `Begin SubModelPart${name}\n${ids.join("\n")}\nEnd SubModelPart${name}\n`;
const part = (name: string, nodes: number[], kind: string, ids: number[]): string => `Begin SubModelPart ${name}\n${list("Nodes", nodes)}${list(kind, ids)}End SubModelPart\n`;

/** One or two cells behind each other along x, with an inlet, an outlet and a wall. */
const HEX = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
5 0 0 1
6 1 0 1
7 1 1 1
8 0 1 1
End Nodes
Begin Elements Element3D8N
1 0 1 2 3 4 5 6 7 8
End Elements
Begin Conditions SurfaceCondition3D4N
1 0 1 5 8 4
2 0 2 3 7 6
3 0 1 2 6 5
End Conditions
${part("Body", [1, 2, 3, 4, 5, 6, 7, 8], "Elements", [1])}${part("Inlet", [1, 4, 5, 8], "Conditions", [1])}${part("Outlet", [2, 3, 6, 7], "Conditions", [2])}${part("Wall", [1, 2, 5, 6], "Conditions", [3])}`;

const MIXED = HEX.replace("8 0 1 1\nEnd Nodes", "8 0 1 1\n9 0.5 1.5 0.5\nEnd Nodes").replace("End Elements", "End Elements\nBegin Elements Element3D5N\n2 0 4 3 7 8 9\nEnd Elements");

const FLAT = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
End Nodes
Begin Elements Element2D4N
1 0 1 2 3 4
End Elements
Begin Conditions LineCondition2D2N
1 0 4 1
2 0 2 3
3 0 1 2
End Conditions
${part("Body", [1, 2, 3, 4], "Elements", [1])}${part("Inlet", [1, 4], "Conditions", [1])}${part("Outlet", [2, 3], "Conditions", [2])}${part("Wall", [1, 2], "Conditions", [3])}`;

function flow(problem: Record<string, JsonValue> = {}, more: Assignment[] = [], outlet: Record<string, JsonValue> = {}, law = "newtonian_3d"): CaseState {
  const s = defaultCaseState(fluid.decl);
  Object.assign(s.values.problem, problem);
  s.assignments = [
    { conditionId: "parts", smpPath: "Body", values: {} },
    { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1 } },
    { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, ...outlet } },
    { conditionId: "noSlip", smpPath: "Wall", values: {} },
    ...more,
  ];
  s.materials = [{ smpPath: "Body", lawId: law, values: {} }];
  return s;
}

/** The block names of the case mesh, the reason of a cut, and whether the driver keeps plain faces. */
async function solved(text: string, state: CaseState): Promise<{ blocks: string[]; why?: string; plain: boolean }> {
  const plan = planCaseMesh(fluid, parseMdpa(text), state, "case", true);
  const out = await generateCase(fluid, plan.caseModel, state, plan.caseStem);
  const why = plan.warnings.map((w) => /^The case mesh cuts \d+ elements into triangles or tetrahedra, because (.*)\. The source mesh is unchanged\.$/.exec(w)?.[1]).find(Boolean);
  const plain = out.extraFiles.some((f) => f.name === "kkss_plain_faces.py");
  assert.equal(plain, /from kkss_plain_faces import PlainFacesAnalysis/.test(out.mainScript));
  return { blocks: plan.caseModel.blocks.map((b) => b.name), why, plain };
}

const KEPT = { blocks: ["Element3D8N", "SurfaceCondition3D4N"], why: undefined, plain: true };
const CUT = ["Element3D4N", "WallCondition3D3N"];

test("hexahedra stay where Kratos has the element and no boundary needs its wall condition", async () => {
  for (const problem of [{}, { oss: true }, { elementType: "fic" }, { strategy: "stokes" }] as Record<string, JsonValue>[]) assert.deepEqual(await solved(HEX, flow(problem)), KEPT, JSON.stringify(problem));
  assert.deepEqual(await solved(HEX, flow({}, [{ conditionId: "slip", smpPath: "Wall", values: {} }, { conditionId: "flowForces", smpPath: "Wall", values: {} }])), KEPT);
});

test("hexahedra are cut, with the reason, where the formulation has none", async () => {
  for (const [problem, name] of [
    [{ elementType: "dvms" }, "Dynamic VMS"],
    [{ elementType: "vms" }, "Classic VMS"],
    [{ strategy: "fractional_step" }, "Fractional step"],
    [{ timeIntegrated: true }, 'Quasi-static VMS with "Element integrates in time"'],
  ] as [Record<string, JsonValue>, string][]) {
    assert.deepEqual(await solved(HEX, flow(problem)), { blocks: CUT, why: `Kratos has no hexahedra for the formulation "${name}"`, plain: false });
  }
});

test("hexahedra are cut where a boundary acts through the wall condition", async () => {
  const no = "and Kratos' wall condition has no faces with four nodes";
  assert.deepEqual(await solved(HEX, flow({}, [], { value: 5 })), { blocks: CUT, why: `the outlet pressure on "Outlet" is not zero, ${no}`, plain: false });
  assert.deepEqual(await solved(HEX, flow({}, [], { hydrostatic: true })), { blocks: CUT, why: `the outlet pressure on "Outlet" is not zero, ${no}`, plain: false });
  assert.deepEqual(await solved(HEX, flow({}, [{ conditionId: "yPlus", smpPath: "Wall", values: {} }])), { blocks: CUT, why: `"Wall y+" is set on "Wall", ${no}`, plain: false });
});

test("a mesh of several cell shapes is cut, because Kratos takes one", async () => {
  const { blocks, why } = await solved(MIXED, flow());
  assert.deepEqual(blocks, ["Element3D4N", "Element3D4N", "WallCondition3D3N"]);
  assert.equal(why, "a flow case in Kratos takes one cell shape, and this mesh has hexahedra and pyramids");
});

test("quadrilaterals stay with two formulations and are cut with the others", async () => {
  assert.deepEqual((await solved(FLAT, flow({}, [], {}, "newtonian_2d"))).blocks, ["Element2D4N", "WallCondition2D2N"]);
  const cut = await solved(FLAT, flow({ elementType: "vms" }, [], {}, "newtonian_2d"));
  assert.deepEqual(cut, { blocks: ["Element2D3N", "WallCondition2D2N"], why: 'Kratos has no quadrilaterals for the formulation "Classic VMS"', plain: false });
});

/** The volume blocks of the planned mesh and the reason of a cut, for a problemtype with its own defaults. */
function planned(runtime: ProblemtypeRuntime, text: string, problem: Record<string, JsonValue> = {}): { cells: string[]; why?: string } {
  const state = defaultCaseState(runtime.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = [{ conditionId: runtime.decl.partsCondition as string, smpPath: "Body", values: {} }];
  const plan = planCaseMesh(runtime, parseMdpa(text), state, "case", true);
  const why = plan.warnings.map((w) => /^The case mesh cuts \d+ elements into triangles or tetrahedra, because (.*)\. The source mesh is unchanged\.$/.exec(w)?.[1]).find(Boolean);
  return { cells: plan.caseModel.blocks.filter((b) => b.kind === "Elements").map((b) => `${b.stride}`), why };
}

test("the solvers beside Fluid get triangles and tetrahedra, with the reason", () => {
  for (const runtime of [rans, twoFluids, embeddedFluid, potentialFlow, romPotentialFlow, freeSurface]) {
    const name = runtime.decl.name;
    assert.deepEqual(planned(runtime, HEX), { cells: ["4"], why: `Kratos has no hexahedra for ${name}` }, name);
    if (runtime.decl.domainSizes?.includes(2) !== false) assert.deepEqual(planned(runtime, FLAT), { cells: ["3"], why: `Kratos has no quadrilaterals for ${name}` }, name);
  }
  assert.deepEqual(planned(compressibleFluid, FLAT), { cells: ["3"], why: 'Kratos has no quadrilaterals for Compressible Fluid with "Physics based" shock capturing' });
  for (const shockCapturing of ["none", "entropy_based"]) assert.deepEqual(planned(compressibleFluid, FLAT, { shockCapturing }), { cells: ["4"], why: undefined }, shockCapturing);
  assert.deepEqual(planned(romFluid, HEX), { cells: ["4"], why: "Kratos' wall condition has no faces with four nodes" });
  assert.deepEqual(planned(romFluid, FLAT), { cells: ["4"], why: undefined });
});

test("shallow water keeps quadrilaterals for the waves that Kratos solves on them", () => {
  const why = (name: string): string => `Kratos has no quadrilaterals for Shallow Water with "${name}"`;
  assert.deepEqual(planned(shallowWater, FLAT), { cells: ["3"], why: why("Shallow water flow") });
  assert.deepEqual(planned(shallowWater, FLAT, { solver: "wave_solver", scheme: "cn" }), { cells: ["3"], why: why("Crank-Nicolson") });
  assert.deepEqual(planned(shallowWater, FLAT, { solver: "boussinesq_solver" }), { cells: ["3"], why: why("Dispersive waves") });
  assert.deepEqual(planned(shallowWater, FLAT, { solver: "wave_solver" }), { cells: ["4"], why: undefined });
});

/** The cube of fluid on a cube of structure, with a mesh of its own on each side of the wall. */
const ON_A_PLATE = HEX.replace("8 0 1 1\nEnd Nodes", "8 0 1 1\n9 0 -1 0\n10 1 -1 0\n11 1 0 0\n12 0 0 0\n13 0 -1 1\n14 1 -1 1\n15 1 0 1\n16 0 0 1\nEnd Nodes")
  .replace("End Elements", "2 0 9 10 11 12 13 14 15 16\nEnd Elements")
  .replace("End Conditions", "4 0 12 16 15 11\nEnd Conditions") + part("Plate", [9, 10, 11, 12, 13, 14, 15, 16], "Elements", [2]) + part("Top", [11, 12, 15, 16], "Conditions", [4]);

test("coupled cases cut the fluid and leave the structure as it is", () => {
  for (const runtime of [fsi, cosim]) {
    const plan = (values: Record<string, JsonValue> = {}) => {
      const state = defaultCaseState(runtime.decl);
      Object.assign(state.values.fluid, values);
      state.assignments = [["f_parts", "Body"], ["fluidInterface", "Wall"], ["f_inlet", "Inlet"], ["f_outlet", "Outlet"], ["s_parts", "Plate"], ["structureInterface", "Top"]].map(([conditionId, smpPath]) => ({ conditionId, smpPath, values: {} }));
      return planCaseMesh(runtime, parseMdpa(ON_A_PLATE), state, "case", true);
    };
    const blocks = (at: number, from = plan()) => from.domainMeshes![at].model.blocks.map((b) => `${b.kind} ${b.stride} x ${b.count}`);
    assert.deepEqual(blocks(0), ["Elements 4 x 6", "Conditions 3 x 6"], runtime.decl.id);
    // Kratos copies the interface of an FSI structure as triangles; CoSimulation maps it as it is.
    assert.deepEqual(blocks(1).slice(0, 2), ["Elements 8 x 1", runtime === fsi ? "Conditions 3 x 2" : "Conditions 4 x 1"], runtime.decl.id);
    assert.ok(plan().warnings.includes("Fluid: The case mesh cuts 1 elements into triangles or tetrahedra, because Kratos' wall condition has no faces with four nodes. The source mesh is unchanged."), plan().warnings.join("\n"));
    assert.ok(plan({ f_strategy: "fractional_step" }).warnings.some((w) => w.includes('because Kratos has no hexahedra for the formulation "Fractional step"')));
  }
});

const settingsOf = async (state: CaseState): Promise<JsonObject> => {
  const plan = planCaseMesh(fluid, parseMdpa(HEX), state, "case", true);
  return JSON.parse((await generateCase(fluid, plan.caseModel, state, plan.caseStem)).projectParameters) as JsonObject;
};

test("a slip wall is written without the correction that loads it with the shear of the flow", async () => {
  const processes = (await settingsOf(flow({}, [{ conditionId: "slip", smpPath: "Wall", values: {} }]))).processes as Record<string, JsonObject[]>;
  const slip = processes.constraints_process_list.find((p) => p.python_module === "apply_slip_process")!;
  assert.deepEqual(slip.Parameters, { model_part_name: "FluidModelPart.Wall", slip_tangential_correction: false });
});

test("elements that integrate in time themselves get the scheme Kratos has for them", async () => {
  const scheme = async (problem: Record<string, JsonValue>) => ((await settingsOf(flow(problem))).solver_settings as JsonObject).time_scheme;
  assert.equal(await scheme({}), "bossak");
  assert.equal(await scheme({ elementType: "weakly_compressible" }), "bdf2");
  assert.equal(await scheme({ timeIntegrated: true }), "bdf2");
  assert.equal(await scheme({ strategy: "stokes" }), undefined);
});
