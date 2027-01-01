import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { adaptMeshNames } from "../problemtype/meshAdapt";
import { resolveMeshNaming } from "../problemtype/api";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { fluid } from "../problemtype/builtins/fluid";
import { structural } from "../problemtype/builtins/structural";

const mesh = (blocks: string) => parseMdpa(`Begin Nodes
1 0 0 0
2 1 0 0
3 0.5 0 0
4 0 1 0
End Nodes
${blocks}`);
const names = (blocks: string, size: 2 | 3) => {
  const naming = resolveMeshNaming(structural.decl, { elementBase: "MITCThickShellCorotationalElement" }, size);
  return adaptMeshNames(mesh(blocks), { conditions: naming.conditions }, size).model.blocks.map((b) => b.name);
};

test("edges beside faces take the line condition in 3D, faces keep the surface one", () => {
  assert.deepEqual(names(`Begin Conditions LineCondition3D2N
1 0 1 2
End Conditions
Begin Conditions LineCondition3D3N
2 0 1 2 3
End Conditions
Begin Conditions SurfaceCondition3D3N
3 0 1 2 4
End Conditions
`, 3), ["LineLoadCondition3D2N", "LineLoadCondition3D3N", "SurfaceLoadCondition3D3N"]);
});

test("edges beside faces follow the faces' small-displacement name", () => {
  const model = mesh("Begin Conditions LineCondition3D2N\n1 0 1 2\nEnd Conditions\nBegin Conditions SurfaceCondition3D3N\n3 0 1 2 4\nEnd Conditions\n");
  const naming = resolveMeshNaming(structural.decl, { elementBase: "SmallDisplacementElement", analysisType: "linear" }, 3);
  assert.deepEqual(adaptMeshNames(model, { conditions: naming.conditions }, 3).model.blocks.map((b) => b.name), ["SmallDisplacementLineLoadCondition3D2N", "SmallDisplacementSurfaceLoadCondition3D3N"]);
});

test("a flat model's edges are named as before", () => {
  assert.deepEqual(names("Begin Conditions LineCondition2D2N\n1 0 1 2\nEnd Conditions\n", 2), ["LineLoadCondition2D2N"]);
});

test("heat and flow cases leave edges out in 3D and keep their nodes in the part", () => {
  const model = mesh(`Begin Conditions LineCondition3D2N
1 0 1 2
End Conditions
Begin Conditions SurfaceCondition3D3N
2 0 1 2 4
End Conditions
Begin SubModelPart Outer
Begin SubModelPartConditions
1
2
End SubModelPartConditions
Begin SubModelPart Edge
Begin SubModelPartConditions
1
End SubModelPartConditions
End SubModelPart
End SubModelPart
`);
  for (const [decl, face] of [[convectionDiffusion.decl, "SurfaceCondition3D3N"], [fluid.decl, "WallCondition3D3N"]] as const) {
    const out = adaptMeshNames(model, { conditions: resolveMeshNaming(decl, {}, 3).conditions }, 3);
    assert.deepEqual(out.model.blocks.map((b) => b.name), [face]);
    const [outer] = out.model.subModelParts;
    assert.deepEqual([...outer.conditionIds], [2]);
    assert.deepEqual([...outer.children[0].conditionIds], []);
    assert.deepEqual([...outer.children[0].nodeIds], [1, 2]);
    assert.match(out.warnings[0], /^1 edge condition\(s\) left out/);
  }
  assert.equal(model.blocks.length, 2, "the input stays as it was");
});
