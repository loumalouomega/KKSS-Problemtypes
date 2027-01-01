/** Loads on axisymmetric bodies act on the whole circumference (2πr). */
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { generateCase } from "../problemtype/generate";
import { defaultCaseState, resolveMeshNaming } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { optimization } from "../problemtype/builtins/optimization";
import { thermoMechanical } from "../problemtype/builtins/thermoMechanical";
import type { JsonValue } from "../problemtype/types";

// One square from radius 1 to 2; the loaded line is its top edge.
const MDPA = `Begin Properties 0
End Properties
Begin Nodes
1 1 0 0
2 2 0 0
3 2 1 0
4 1 1 0
End Nodes
Begin Elements Element2D4N
1 0 1 2 3 4
End Elements
Begin Conditions LineCondition2D2N
1 0 3 4
End Conditions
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
Begin SubModelPart Top
  Begin SubModelPartNodes
  3
  4
  End SubModelPartNodes
  Begin SubModelPartConditions
  1
  End SubModelPartConditions
End SubModelPart
`;

async function modulusFor(elementBase: string, lawId: string): Promise<number> {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, { elementBase });
  s.assignments = [
    { conditionId: "parts", smpPath: "Body", values: {} },
    { conditionId: "lineLoad", smpPath: "Top", values: { modulus: 600, direction: [0, 1, 0], loadMode: "total" } },
  ];
  s.materials = [{ smpPath: "Body", lawId, values: {} }];
  const result = await generateCase(structural, parseMdpa(MDPA), s, "case");
  const doc = JSON.parse(result.projectParameters);
  return doc.processes.loads_process_list[0].Parameters.modulus;
}

test("line loads take the axisymmetric condition only on axisymmetric bodies", () => {
  const conditions = (elementBase: string, size: 2 | 3) => resolveMeshNaming(structural.decl, { elementBase }, size).conditions?.base;
  assert.equal(conditions("AxisymSmallDisplacementElement", 2), "AxisymLineLoadCondition");
  assert.equal(conditions("AxisymTotalLagrangianElement", 2), "AxisymLineLoadCondition");
  assert.equal(conditions("SmallDisplacementElement", 2), "LineLoadCondition");
  assert.equal(conditions("SmallDisplacementElement", 3), "SurfaceLoadCondition");
});

test("a pressure does not turn with its face in a linear analysis", () => {
  const load = (values: Record<string, JsonValue>, size: 2 | 3 = 3, decl = structural.decl) =>
    resolveMeshNaming(decl, { elementBase: "SmallDisplacementElement", s_elementBase: "SmallDisplacementElement", ...values }, size).conditions?.base;
  assert.equal(load({ analysisType: "linear" }), "SmallDisplacementSurfaceLoadCondition");
  assert.equal(load({ analysisType: "linear" }, 2), "SmallDisplacementLineLoadCondition");
  assert.equal(load({ analysisType: "linear", solverType: "eigen_value" }), "SmallDisplacementSurfaceLoadCondition");
  assert.equal(load({ s_analysisType: "linear" }, 3, thermoMechanical.decl), "SmallDisplacementSurfaceLoadCondition");
  // These need the stiffness of the load, or have no such condition.
  assert.equal(load({ analysisType: "non_linear" }), "SurfaceLoadCondition");
  assert.equal(load({ analysisType: "linear", solverType: "buckling" }), "SurfaceLoadCondition");
  assert.equal(load({ analysisType: "linear", solverType: "eigen_value", eigenPreload: true }), "SurfaceLoadCondition");
  assert.equal(load({ analysisType: "linear" }, 3, optimization.decl), "SurfaceLoadCondition");
  assert.equal(load({ analysisType: "linear", elementBase: "AxisymSmallDisplacementElement" }, 2), "AxisymLineLoadCondition");
});

test("a total force is spread over the area the line sweeps", async () => {
  assert.ok(Math.abs((await modulusFor("AxisymSmallDisplacementElement", "linear_elastic_axisym")) - 600 / (3 * Math.PI)) < 1e-9);
  assert.equal(await modulusFor("SmallDisplacementElement", "linear_elastic_plane_strain"), 600);
});
