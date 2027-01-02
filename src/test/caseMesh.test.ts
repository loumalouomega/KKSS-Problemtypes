import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { refineModel } from "../parser/refineMesh";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { CaseState } from "../problemtype/types";
import { keepFlatBlock } from "../problemtype/keepFlat";
import { planCaseMesh } from "../problemtype/caseMesh";

// One tetrahedron (3D) with SubModelParts — same shape as mcpTools.test.ts.
const MDPA_3D = `Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
2 1.0 0.0 0.0
3 0.0 1.0 0.0
4 0.0 0.0 1.0
End Nodes

Begin Elements Element3D4N
1 0 1 2 3 4
End Elements

Begin SubModelPart Parts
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
End SubModelPart
`;

function structuralState(): CaseState {
  const state = defaultCaseState(structural.decl);
  state.assignments = [{ conditionId: "parts", smpPath: "Parts/Solid", values: {} }];
  state.materials = [
    { smpPath: "Parts/Solid", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 2.0e11 } },
  ];
  return state;
}

test("an .mdpa source is referenced directly when no rename occurred", () => {
  // Point-only fixture: stride-1 blocks are kept as-is, so nothing renames.
  const model = parseMdpa(`Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
End Nodes

Begin SubModelPart P
  Begin SubModelPartNodes
  1
  End SubModelPartNodes
End SubModelPart
`);
  const plan = planCaseMesh(structural, model, defaultCaseState(structural.decl), "beam", true);
  assert.equal(plan.shouldWriteMesh, false);
  assert.equal(plan.caseStem, "beam");
  assert.deepEqual(plan.renames, []);
});

test("an .mdpa source needing renames writes a _case copy", () => {
  const model = parseMdpa(MDPA_3D);
  const plan = planCaseMesh(structural, model, structuralState(), "beam", true);
  assert.ok(plan.renames.length > 0);
  assert.equal(plan.shouldWriteMesh, true);
  assert.equal(plan.caseStem, "beam_case");
});

test("a refined mesh reaches Kratos without the notes refining leaves on its cells", () => {
  const model = refineModel(parseMdpa(MDPA_3D), { levels: 1 }).model;
  assert.ok(model.fields.some((f) => f.variable === "REFINE_LEVEL"));
  const plan = planCaseMesh(structural, { ...model, fields: [...model.fields, { kind: "Elemental", variable: "DENSITY", components: 1, ids: Int32Array.of(1), values: Float64Array.of(7850) }] }, structuralState(), "beam", true);
  assert.deepEqual(plan.caseModel.fields.map((f) => f.variable), ["DENSITY"]);
  // Even when nothing else about the mesh changes.
  const points = { ...model, blocks: [], subModelParts: [] };
  assert.equal(planCaseMesh(structural, points, defaultCaseState(structural.decl), "beam", true).shouldWriteMesh, true);
});

test("a non-.mdpa source is always converted, even with nothing to rename", () => {
  const model = parseMdpa(`Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
End Nodes

Begin SubModelPart P
  Begin SubModelPartNodes
  1
  End SubModelPartNodes
End SubModelPart
`);
  const plan = planCaseMesh(structural, model, defaultCaseState(structural.decl), "beam", false);
  assert.equal(plan.shouldWriteMesh, true);
  assert.equal(plan.caseStem, "beam_case");
});

test("a mesh with no SubModelParts warns when assignments exist, not otherwise", () => {
  const model = parseMdpa(`Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
2 1.0 0.0 0.0
3 0.0 1.0 0.0
4 0.0 0.0 1.0
End Nodes

Begin Elements Element3D4N
1 0 1 2 3 4
End Elements
`);
  assert.equal(model.subModelParts.length, 0);
  const withAssignments = planCaseMesh(structural, model, structuralState(), "beam", true);
  assert.ok(withAssignments.warnings.some((w) => w.includes("no SubModelParts")));
  const bare = planCaseMesh(structural, model, defaultCaseState(structural.decl), "beam", true);
  assert.ok(!bare.warnings.some((w) => w.includes("no SubModelParts")));
});

test("planCaseMesh refuses a block the selected formulation has no shape for", () => {
  const decl = {
    ...structural.decl,
    meshNaming: {
      elements: {
        field: "elementBase",
        names: { ShellThinElementCorotational: { 3: { 3: "ShellThinElementCorotational3D3N", 4: "ShellThinElementCorotational3D4N" } } },
      },
    },
  };
  const runtime = { ...structural, decl };
  const state = defaultCaseState(decl);
  state.values.problem.elementBase = "ShellThinElementCorotational";
  const model = parseMdpa(`Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
2 1.0 0.0 0.0
3 0.0 1.0 0.0
4 0.0 0.0 1.0
5 1.0 1.0 1.0
6 0.0 1.0 1.0
7 0.0 0.0 1.0
8 1.0 0.0 1.0
End Nodes

Begin Elements Element3D8N
1 0 1 2 3 4 5 6 7 8
End Elements
`);
  assert.throws(
    () => planCaseMesh(runtime, model, state, "beam", true),
    /Element block "Element3D8N" \(3D8N\) has no "ShellThinElementCorotational" variant/
  );
});

test("Keep flat leaves arbitrary tangential motion free on an inclined face", () => {
  // Plane x + 2y + 3z = 6. Its normal displacement varies affinely,
  // while each of the two tangent components varies independently.
  const points = Array.from({ length: 16 }, (_, i) => {
    const y = i % 4, z = Math.floor(i / 4);
    return { id: i + 1, xyz: [6 - 2*y - 3*z, y, z] as [number, number, number] };
  });
  const block = keepFlatBlock(points, "Cut", 101);
  assert.equal(block.rows.length, points.length - 3);
  assert.equal(block.variables[0], "DISPLACEMENT_Z");
  const values = points.map(({ id, xyz: [, y, z] }) => ({
    DISPLACEMENT_X: 3 + 5*y - z - 2*id**2 - 3*id**3,
    DISPLACEMENT_Y: id**2, DISPLACEMENT_Z: id**3,
  }));
  function dof(id: number, variable: string) {
    return values[id - 1][variable as keyof typeof values[number]];
  }
  for (const [i, row] of block.rows.entries()) {
    assert.ok(row.kind === "linear");
    assert.equal(row.id, 101 + i);
    const predicted = row.masterIds.reduce((v, id, j) => v + row.weights[j] * dof(id, block.variables[j+1]), 0);
    assert.ok(Math.abs(predicted - dof(row.slaveIds[0], block.variables[0])) < 1e-10);
  }
  const reversed = keepFlatBlock([...points].reverse(), "Cut", 101);
  assert.deepEqual(reversed.rows.reverse().map(r => r.kind === "linear" && r.masterIds),
    block.rows.map(r => r.kind === "linear" && r.masterIds));
});

test("Keep flat rejects insufficient, degenerate and non-planar regions", () => {
  const line = [1, 2, 3, 4].map(id => ({ id, xyz: [id, 0, 0] as [number, number, number] }));
  assert.throws(() => keepFlatBlock(line.slice(1), "Cut", 1), /at least four/);
  assert.throws(() => keepFlatBlock(line, "Cut", 1), /non-collinear/);
  const s = structuralState();
  s.assignments.push({ conditionId: "keepFlat", smpPath: "Parts/Solid", values: {} });
  assert.throws(() => planCaseMesh(structural, parseMdpa(MDPA_3D), s, "bar", true),
    /Parts\/Solid.*Maximum deviation [\d.]+ exceeds .*mesh units/);
});

test("Keep flat emits one scalar equation per extra node and checks overlapping supports", () => {
  const mesh = parseMdpa(MDPA_3D.replace("End Nodes", "5 1 1 0\nEnd Nodes") + `
Begin SubModelPart EndFace
  Begin SubModelPartNodes
  1
  2
  3
  5
  End SubModelPartNodes
End SubModelPart
`);
  const s = structuralState();
  s.assignments.push({ conditionId: "keepFlat", smpPath: "EndFace", values: {} });
  const solve = () => planCaseMesh(structural, mesh, s, "bar", true);
  const plan = solve();
  assert.match(plan.warnings.join(" "), /small rotations only/);
  assert.equal(plan.caseModel.constraints!.length, 1);
  assert.deepEqual(plan.caseModel.constraints![0].variables, Array(4).fill("DISPLACEMENT_Z"));
  assert.equal(plan.caseModel.constraints![0].rows.length, 1);
  assert.equal(mesh.constraints?.length ?? 0, 0);
  s.contact = { pairs: [{ master: "EndFace", slave: "Parts/Solid", formulation: "tie" }] };
  assert.throws(solve, /conflicts/);
  delete s.contact;
  s.assignments.push({ conditionId: "rollerXY", smpPath: "EndFace", values: {} });
  assert.throws(solve, /conflicts/);
  s.assignments[1].enabled = false;
  assert.ok(!solve().warnings.some(w => w.includes("Keep flat")));
});

test("Keep flat requires a three-dimensional linear static analysis", () => {
  const state = structuralState();
  state.assignments.push({ conditionId: "keepFlat", smpPath: "Parts/Solid", values: {} });
  const triangle = parseMdpa(MDPA_3D.replace("Element3D4N", "Element2D3N")
    .replace("1 0 1 2 3 4", "1 0 1 2 3").replace("4 0.0 0.0 1.0", "4 1.0 1.0 0.0"));
  assert.throws(() => planCaseMesh(structural, triangle, state, "plate", true), /requires a 3D mesh/);
  state.values.problem = { ...state.values.problem, analysisType: "non_linear" };
  assert.throws(() => planCaseMesh(structural, parseMdpa(MDPA_3D), state, "bar", true), /linear static/);
});
