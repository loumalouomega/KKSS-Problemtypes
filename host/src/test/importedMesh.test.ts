import { test } from "node:test";
import assert from "node:assert/strict";
import { finalizeModel } from "../parser/modelBuilder";
import type { EntityBlock, MdpaModel, SubModelPart } from "../parser/types";
import { defaultCaseState } from "../problemtype/api";
import { planCaseMesh } from "../problemtype/caseMesh";
import { prepareImportedMesh } from "../problemtype/importedMesh";
import { generateCase } from "../problemtype/generate";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";

const none = new Int32Array(0);
const part = (name: string, elementIds: number[]): SubModelPart => ({
  name, path: name, nodeIds: none, elementIds: Int32Array.from(elementIds), conditionIds: none, geometryIds: none, constraintIds: none, children: [],
});
const block = (name: string, vtkCellType: number, first: number, stride: number, connectivity: number[]): EntityBlock => {
  const count = connectivity.length / stride;
  return { kind: "Elements", name, vtkCellType, count, stride, entityIds: Int32Array.from({ length: count }, (_, i) => first + i), connectivity: Int32Array.from(connectivity) };
};

/** One tetrahedron with two faces and a point, as a MED or Gmsh file gives them: all elements, no group nodes. */
function imported(parts: SubModelPart[]): MdpaModel {
  return finalizeModel({
    nodeCount: 4,
    coords: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    blocks: [block("tetra", 10, 1, 4, [1, 2, 3, 4]), block("triangle", 5, 2, 3, [1, 3, 2, 1, 2, 4]), block("vertex", 1, 4, 1, [4])],
    fields: [{ kind: "Elemental", variable: "med_num", components: 1, ids: Int32Array.from([1, 2]), values: Float64Array.from([7, 8]) }],
    diagnostics: [],
    subModelParts: parts,
  });
}

const runtime = BUILTIN_PROBLEMTYPES.find((p) => p.decl.id === "structural")!;
const study = (support = "Fixed end") => {
  const state = defaultCaseState(runtime.decl);
  state.materials = [{ smpPath: "Beam", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 210e9, POISSON_RATIO: 0.3 } }];
  state.assignments = [
    { conditionId: "parts", smpPath: "Beam", values: {} },
    { conditionId: "displacement", smpPath: support, values: { value: [0, 0, 0], constrained: true } },
  ];
  return state;
};

test("faces of an imported mesh become conditions, and groups get their nodes", async () => {
  const model = imported([part("Beam", [1]), part("Fixed end", [2]), part("Load", [3]), part("Tip", [4])]);
  const plan = planCaseMesh(runtime, model, study(), "beam", false);
  assert.deepEqual(plan.caseModel.blocks.map((b) => [b.kind, b.stride, b.count]), [["Elements", 4, 1], ["Conditions", 3, 2]]);
  const parts = plan.caseModel.subModelParts.map((p) => [[...p.nodeIds], [...p.elementIds], [...p.conditionIds]]);
  assert.deepEqual(parts, [[[1, 2, 3, 4], [1], []], [[1, 2, 3], [], [1]], [[1, 2, 4], [], [2]], [[4], [], []]]);
  assert.deepEqual(plan.caseModel.fields, []);
  assert.match(plan.warnings.join("\n"), /med_num/);
  assert.equal(model.blocks.length, 3, "the source model is not changed");

  const out = await generateCase(runtime, plan.caseModel, study(), plan.caseStem);
  assert.match(out.projectParameters, /"Structure\.Fixed_end"/);
  assert.doesNotMatch(out.projectParameters, /Fixed end/);
});

test("faces with a material of their own stay elements", () => {
  const model = imported([part("Beam", [1]), part("Skin", [2]), part("Everything", [1, 2, 3])]);
  const state = study("Skin");
  state.materials.push({ ...state.materials[0], smpPath: "Everything" });
  assert.equal(prepareImportedMesh(model, runtime.decl, state).model.blocks.filter((b) => b.kind === "Elements" && b.stride === 3).length, 0, "a part that also holds the volume is not a shell");
  state.materials.push({ ...state.materials[0], smpPath: "Skin" });
  const mixed = prepareImportedMesh(model, runtime.decl, state).model;
  assert.deepEqual(mixed.blocks.map((b) => [b.kind, b.stride, [...b.entityIds]]), [["Elements", 4, [1]], ["Elements", 3, [2]], ["Conditions", 3, [1]]]);
});

test("an .mdpa source is left as it is, and names that would clash are refused", async () => {
  const model = imported([part("Beam", [1]), part("Fixed end", [2]), part("Fixed_end", [3])]);
  assert.throws(() => planCaseMesh(runtime, model, study(), "beam", true), /Element block "triangle"/);
  await assert.rejects(generateCase(runtime, model, study(), "beam"), /"Fixed end" and "Fixed_end" would both be called "Fixed_end"/);
});
