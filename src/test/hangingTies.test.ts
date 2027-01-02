import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { refineModelTs } from "../parser/refineMesh";
import type { MdpaModel } from "../parser/types";
import { defaultCaseState } from "../problemtype/api";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { fluid } from "../problemtype/builtins/fluid";
import { structural } from "../problemtype/builtins/structural";
import { thermoMechanical } from "../problemtype/builtins/thermoMechanical";
import { planCaseMesh } from "../problemtype/caseMesh";
import { generateCase } from "../problemtype/generate";
import { hangingCount, hangingNodes } from "../problemtype/hangingTies";
import { preflightCase } from "../problemtype/preflight";
import { TIED_REACTIONS_MODULE } from "../problemtype/tiedNodes";
import type { CaseState, JsonObject, JsonValue, ProblemtypeRuntime } from "../problemtype/types";

/** n³ unit hexahedra, or n² unit quadrilaterals. Parts Body, Left and Right (two halves), X0 and X1. */
function grid(n: number, flat: boolean, split: number[] = [1]): MdpaModel {
  const at = (i: number, j: number, k: number): number => 1 + i + (n + 1) * (j + (n + 1) * k);
  const nodes: number[][] = [], cells: number[][] = [], levels = flat ? 0 : n;
  for (let k = 0; k <= levels; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) nodes.push([at(i, j, k), i, j, k]);
  for (let k = 0; k < Math.max(1, levels); k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const low = [at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k)];
    cells.push(flat ? low : [...low, ...low.map((id) => id + (n + 1) ** 2)]);
  }
  const part = (name: string, ids: number[], elements: number[] = []): string =>
    `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${ids.join("\n")}\nEnd SubModelPartNodes\n${elements.length ? `Begin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\n` : ""}End SubModelPart\n`;
  const half = (left: boolean): [number[], number[]] => {
    const ids = cells.flatMap((c, i) => ((nodes[c[0] - 1][1] < n / 2) === left ? [i + 1] : []));
    return [[...new Set(ids.flatMap((e) => cells[e - 1]))].sort((a, b) => a - b), ids];
  };
  const model = parseMdpa(
    `Begin Properties 0\nEnd Properties\nBegin Nodes\n${nodes.map((x) => x.join(" ")).join("\n")}\nEnd Nodes\n` +
      `Begin Elements ${flat ? "Element2D4N" : "Element3D8N"}\n${cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`).join("\n")}\nEnd Elements\n` +
      part("Body", nodes.map((x) => x[0]), cells.map((_, i) => i + 1)) + part("Left", ...half(true)) + part("Right", ...half(false)) +
      part("X0", nodes.filter((x) => x[1] === 0).map((x) => x[0])) + part("X1", nodes.filter((x) => x[1] === n).map((x) => x[0]))
  );
  return split.length ? refineModelTs(model, { select: { by: "ids", kind: "Elements", ids: split } }).model : model;
}

function caseOf(runtime: ProblemtypeRuntime, problem: Record<string, JsonValue>, rows: [string, string, Record<string, JsonValue>?][], materials: CaseState["materials"] = []): CaseState {
  const state = defaultCaseState(runtime.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = rows.map(([conditionId, smpPath, values = {}]) => ({ conditionId, smpPath, values }));
  state.materials = materials;
  return state;
}
const solid = (flat: boolean, problem: Record<string, JsonValue> = {}, more: [string, string, Record<string, JsonValue>?][] = []): CaseState =>
  caseOf(structural, { elementBase: "SmallDisplacementElement", ...problem }, [["parts", "Body"], ["displacement", "X0", { value: [0, 0, 0], constrained: true }], ...more], [{ smpPath: "Body", lawId: flat ? "linear_elastic_plane_strain" : "linear_elastic_3d", values: {} }]);
const heat = (problem: Record<string, JsonValue> = {}, materials: CaseState["materials"] = [{ smpPath: "Body", lawId: "thermal", values: {} }]): CaseState =>
  caseOf(convectionDiffusion, problem, [...materials.map((m): [string, string] => ["parts", m.smpPath]), ["temperature", "X0", { value: 300 }], ["temperature", "X1", { value: 400 }]], materials);
const plan = (runtime: ProblemtypeRuntime, model: MdpaModel, state: CaseState): MdpaModel => planCaseMesh(runtime, model, state, "case", true).caseModel;
const rowsOf = (model: MdpaModel) => (model.constraints ?? []).flatMap((b) => b.rows.flatMap((r) => (r.kind === "linear" ? [{ ...r, variables: b.variables }] : [])));
const point = (model: MdpaModel, id: number): number[] => Array.from(model.coords.slice(3 * model.nodeIds.indexOf(id), 3 * model.nodeIds.indexOf(id) + 3));

test("the case mesh ties hanging nodes in what the case solves for", () => {
  for (const flat of [true, false]) {
    const model = grid(2, flat), count = hangingCount(model);
    assert.equal(count, flat ? 2 : 12);
    assert.deepEqual([...new Set(rowsOf(plan(structural, model, solid(flat))).map((r) => r.variables[0]))], ["DISPLACEMENT_X", "DISPLACEMENT_Y", ...(flat ? [] : ["DISPLACEMENT_Z"])]);
    const hot = plan(convectionDiffusion, model, heat());
    assert.deepEqual([...new Set(rowsOf(hot).flatMap((r) => r.variables))], ["TEMPERATURE"]);
    assert.equal(new Set(rowsOf(hot).flatMap((r) => r.slaveIds)).size, count);
    assert.equal(model.constraints?.[0].variables[0], "DISPLACEMENT_X", "the mesh itself keeps its ties");
  }
});

test("a case type whose ties were not proven is refused by name", () => {
  const model = grid(2, false);
  const refused = (runtime: ProblemtypeRuntime, state: CaseState, want: RegExp): void =>
    assert.throws(() => plan(runtime, model, state), (e: Error) => /12 hanging node\(s\)/.test(e.message) && /no case files were written/.test(e.message) && want.test(e.message));
  refused(fluid, caseOf(fluid, {}, []), /was not checked/);
  refused(thermoMechanical, caseOf(thermoMechanical, {}, []), /was not checked/);
  refused(structural, solid(false, { solverType: "dynamic", timeIntegration: "explicit" }), /explicit run/);
  refused(structural, solid(false, { solverType: "buckling" }), /Only static/);
  refused(structural, solid(false, { solverType: "harmonic_analysis" }), /Only static/);
  refused(structural, solid(false, { elementBase: "ShellThinElementCorotational" }), /ShellThinElementCorotational/);
  refused(structural, solid(false, { elementBase: "UpdatedLagrangianElement" }), /UpdatedLagrangianElement/);
  refused(structural, solid(false, {}, [["restsOn", "X1", {}]]), /only pushes/);
  refused(convectionDiffusion, caseOf(convectionDiffusion, {}, [["parts", "Body"], ["contactResistance", "X1", {}]]), /contact resistance/i);
  const mpi = solid(false);
  mpi.parallel = { type: "mpi", processes: 2 } as CaseState["parallel"];
  refused(structural, mpi, /MPI/);
  // Without hanging nodes the same cases go on.
  assert.doesNotThrow(() => plan(structural, grid(2, false, []), solid(false, { solverType: "buckling" })));
});

test("hexahedra cut for a thermal case keep a linear temperature across the ties", () => {
  for (const split of [[1], [1, 14], [14]]) {
    const model = grid(3, false, split), hot = plan(convectionDiffusion, model, heat());
    const cells = hot.blocks.find((b) => b.kind === "Elements")!;
    assert.equal(cells.stride, 4);
    const edges = new Set<string>();
    for (let c = 0; c < cells.count; c++) {
      const ids = Array.from(cells.connectivity.subarray(4 * c, 4 * c + 4));
      for (const a of ids) for (const b of ids) if (a < b) edges.add(`${a}-${b}`);
    }
    const slaves = new Set(hangingNodes(model).map((h) => h.node)), ties = rowsOf(hot);
    assert.equal(ties.length, slaves.size);
    for (const tie of ties) {
      // Two ends of an edge of the coarse tetrahedra, which the linear field runs along.
      assert.equal(tie.masterIds.length, 2);
      assert.deepEqual(tie.weights, [0.5, 0.5]);
      const [a, b] = [...tie.masterIds].sort((p, q) => p - q);
      assert.ok(edges.has(`${a}-${b}`), `${a}-${b} is an edge`);
      assert.deepEqual(point(hot, tie.slaveIds[0]), point(hot, a).map((v, k) => (v + point(hot, b)[k]) / 2));
    }
  }
});

test("the copies of a hanging node between two materials follow the same corners", () => {
  const two = (model: MdpaModel): MdpaModel => plan(convectionDiffusion, model, heat({}, ["Left", "Right"].map((smpPath, i) => ({ smpPath, lawId: "thermal", values: { CONDUCTIVITY: i ? 1 : 50 } }))));
  const model = grid(4, true, [2, 3]), hot = two(model), hanging = new Set(hangingNodes(model).map((h) => h.node));
  const at = (x: number[]): number[] => Array.from(hot.nodeIds).filter((id) => point(hot, id).every((v, k) => Math.abs(v - x[k]) < 1e-12));
  // (2, 1.5) splits nothing here; (1.5, 1) and (2.5, 1) hang inside one material, and every interface node is doubled.
  assert.equal(at([2, 0.5, 0]).length, 2);
  assert.equal(at([1.5, 1, 0]).length, 1);
  const ties = rowsOf(hot);
  assert.equal(new Set(ties.flatMap((r) => r.slaveIds)).size, ties.length, "no node follows twice");
  const masters = new Set(ties.flatMap((r) => r.masterIds));
  assert.ok(ties.every((r) => !masters.has(r.slaveIds[0])), "no chain");
  for (const h of hanging) assert.ok(ties.some((r) => r.slaveIds[0] === h));

  // Refined on one side only, the nodes on the interface itself hang and are doubled if both materials use them.
  const one = grid(4, false, [22]), cut = two(one), rows = rowsOf(cut), onFace = hangingNodes(one).filter((h) => point(one, h.node)[0] === 2);
  assert.ok(onFace.length > 0);
  for (const h of onFace) assert.equal(rows.filter((r) => r.slaveIds[0] === h.node).length, 1);
  const users = new Map(["Left", "Right"].map((name) => [name, new Set(cut.subModelParts.find((p) => p.path === name)!.nodeIds)]));
  for (const h of onFace) assert.ok(!users.get("Right")!.has(h.node), "the other material is not written onto it");
});

const problemOf = async (model: MdpaModel, state: CaseState) => {
  const out = await generateCase(structural, plan(structural, model, state), state, "case");
  return { out, doc: JSON.parse(out.projectParameters) as { solver_settings: JsonObject; processes: { list_other_processes: JsonObject[] } } };
};

test("an eigenvalue case with tied nodes keeps them in the system", async () => {
  for (const [model, want] of [[grid(2, true), { type: "block" }], [grid(2, true, []), { use_block_builder: false }]] as const) {
    const { doc } = await problemOf(model, solid(true, { solverType: "eigen_value" }));
    assert.deepEqual(doc.solver_settings.builder_and_solver_settings, want);
  }
  const linked = solid(false, { solverType: "eigen_value" }, [["rigidLink", "X1", { masterPart: "X0" }]]);
  assert.deepEqual((await problemOf(grid(2, false, []), linked)).doc.solver_settings.builder_and_solver_settings, { type: "block" });
});

test("an explicit run with links is refused, an implicit one is not", async () => {
  const model = grid(2, false, []), links: [string, string, Record<string, JsonValue>][] = [["rigidLink", "X1", { masterPart: "X0" }]];
  await assert.rejects(() => problemOf(model, solid(false, { solverType: "dynamic", timeIntegration: "explicit" }, links)), /ties 9 node\(s\).*explicit/);
  await assert.doesNotReject(() => problemOf(model, solid(false, { solverType: "dynamic" }, links)));
  await assert.doesNotReject(() => problemOf(model, solid(false, { solverType: "dynamic", timeIntegration: "explicit" })));
});

test("reactions of tied nodes are moved to the nodes they follow", async () => {
  const has = async (model: MdpaModel, state: CaseState): Promise<boolean> => {
    const { out, doc } = await problemOf(model, state);
    const entry = doc.processes.list_other_processes.findIndex((p) => p.python_module === TIED_REACTIONS_MODULE);
    assert.equal(out.extraFiles.some((f) => f.name === `${TIED_REACTIONS_MODULE}.py`), entry >= 0);
    assert.ok(entry <= 0, "before anything that reads them");
    return entry === 0;
  };
  assert.ok(await has(grid(2, false), solid(false)));
  assert.ok(!(await has(grid(2, false, []), solid(false))));
  assert.ok(!(await has(grid(2, false), solid(false, { solverType: "eigen_value" }))));
  for (const computeReactions of [true, false]) {
    const model = grid(2, false), state = heat({ computeReactions }), out = await generateCase(convectionDiffusion, plan(convectionDiffusion, model, state), state, "case");
    assert.equal(out.extraFiles.some((f) => f.name === `${TIED_REACTIONS_MODULE}.py`), computeReactions);
  }
});

test("a hanging node between held corners is no conflict, a linked one is", async () => {
  const codes = async (model: MdpaModel): Promise<string[]> => (await preflightCase(structural, model, solid(false), "case")).findings.map((f) => f.code);
  assert.ok(!(await codes(grid(2, false))).includes("constraint-slave-fixed"));
  const model = grid(2, false, []), held = model.subModelParts.find((p) => p.path === "X0")!.nodeIds[0], free = model.subModelParts.find((p) => p.path === "X1")!.nodeIds[0];
  const tied = { ...model, constraints: [{ name: "LinearMasterSlaveConstraint", variables: ["DISPLACEMENT_X", "DISPLACEMENT_X"], rows: [{ kind: "linear" as const, id: 1, constant: 0, weights: [1], slaveIds: [held], masterIds: [free] }] }] };
  assert.ok((await codes(tied)).includes("constraint-slave-fixed"));
});
