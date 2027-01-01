import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { parseMdpa } from "../parser/mdpaParser";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { fluid } from "../problemtype/builtins/fluid";
import { structural } from "../problemtype/builtins/structural";
import { sharedNodeConflicts } from "../problemtype/nodeConflicts";
import { defaultCaseState } from "../problemtype/api";
import { planCaseMesh } from "../problemtype/caseMesh";
import { generateCase as genCase } from "../problemtype/generate";
import { resolveStateExpressions } from "../problemtype/caseExpressions";
import { collectFieldSources, fieldSourceField, isFieldSourceValue, parseFieldSource } from "../problemtype/fieldSource";
import { resolveFieldSources } from "../problemtype/fieldSourceResolve";
import type { CaseState } from "../problemtype/types";

const SQUARE = `Begin Properties 0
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
Begin SubModelPart Parts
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
`;

const target = parseMdpa(SQUARE) as unknown as import("../parser/types").MdpaModel;

function thermalState(): CaseState {
  const s = defaultCaseState(convectionDiffusion.decl);
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "initialTemperature", smpPath: "Parts", values: { value: 293.15, constrained: false } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "thermal", values: { DENSITY: 1000, CONDUCTIVITY: 0.6, SPECIFIC_HEAT: 4184 } }];
  return s;
}

test("a field source marker is detected and parsed; bad specs refuse by name", () => {
  assert.equal(isFieldSourceValue({ fieldSource: { file: "a.vtu", field: "T" } } as never), true);
  assert.equal(isFieldSourceValue(3 as never), false);
  const spec = parseFieldSource({ fieldSource: { file: "src.vtu", field: "TEMPERATURE", match: "same" } } as never, "here");
  assert.equal(spec.file, "src.vtu");
  assert.equal(spec.match, "same");
  assert.throws(() => parseFieldSource({ fieldSource: { file: "", field: "T" } } as never, "here"), /names no file/);
  assert.throws(() => parseFieldSource({ fieldSource: { file: "a", field: "" } } as never, "here"), /names no field/);
  assert.throws(() => parseFieldSource({ fieldSource: { file: "a", field: "T", match: "near" } } as never, "here"), /match must be/);
});

test("expression initial conditions already resolve through item 56 (part a)", () => {
  const s = thermalState();
  s.assignments[1].values.value = "300 + 10*x" as never;
  const resolved = resolveStateExpressions(convectionDiffusion.decl, s);
  assert.equal(resolved.state.assignments[1].values.value, "300 + 10*x");
  assert.deepEqual(resolved.warnings, []);
});

test("collect accepts a field source on non-initial conditions; mixed vectors still refuse", () => {
  const s = thermalState();
  s.assignments.push({ conditionId: "temperature", smpPath: "Parts", values: { value: { fieldSource: { file: "a", field: "T" } } as never } });
  const uses = collectFieldSources(convectionDiffusion.decl, s);
  assert.equal(uses.length, 1);
  assert.equal(uses[0].conditionId, "temperature");
  const v = defaultCaseState(structural.decl);
  v.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "initialVelocity", smpPath: "Parts", values: { value: [0, 0, 0], constrained: false } },
  ];
  v.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 2e11 } }];
  (v.assignments[1].values.value as unknown[])[0] = { fieldSource: { file: "a", field: "V", match: "same" } } as never;
  assert.throws(() => collectFieldSources(structural.decl, v), /not a mix/);
});

test("same-mesh sampling copies by id; generate omits the process and forces a _case mesh", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-same-"));
  try {
    const srcText = SQUARE + `Begin NodalData TEMPERATURE
1 0 300
2 0 310
3 0 320
4 0 330
End NodalData
`;
    const srcPath = path.join(dir, "src.mdpa");
    fs.writeFileSync(srcPath, srcText);
    const tgtPath = path.join(dir, "case.mdpa");
    fs.writeFileSync(tgtPath, SQUARE);
    const s = thermalState();
    (s.assignments[1].values as Record<string, never>).value = { fieldSource: { file: "src.mdpa", field: "TEMPERATURE", match: "same" } } as never;
    const plan = planCaseMesh(convectionDiffusion as never, target, s, "case", true);
    assert.equal(plan.shouldWriteMesh, true);
    assert.equal(plan.caseStem, "case_case");
    const resolved = await resolveFieldSources(dir, target, s, convectionDiffusion.decl);
    assert.equal(resolved.stats[0].covered, 4);
    assert.equal(resolved.stats[0].uncovered, 0);
    const out = await genCase(convectionDiffusion as never, resolved.model, s, "case_case");
    const doc = JSON.parse(out.projectParameters) as { processes: { initial_conditions_process_list: unknown[] } };
    assert.deepEqual(doc.processes.initial_conditions_process_list, []);
    const temp = resolved.model.fields.find((f) => f.kind === "Nodal" && f.variable === "TEMPERATURE")!;
    assert.deepEqual([...temp.ids].sort((a, b) => a - b), [1, 2, 3, 4]);
    assert.deepEqual([...temp.values], [300, 310, 320, 330]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("spatial sampling reproduces a linear field from a half-resolution mesh exactly", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-spatial-"));
  try {
    // Source: unit square, 2 triangles, T = 300 + 10*x (linear).
    const srcText = SQUARE + `Begin NodalData TEMPERATURE
1 0 300
2 0 310
3 0 310
4 0 300
End NodalData
`;
    const srcPath = path.join(dir, "coarse.mdpa");
    fs.writeFileSync(srcPath, srcText);
    // Target: same square with mid-edge and centre nodes (9 nodes, 8 triangles).
    const fine = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
5 0.5 0 0
6 1 0.5 0
7 0.5 1 0
8 0 0.5 0
9 0.5 0.5 0
End Nodes
Begin Elements Element2D3N
1 0 1 5 9
2 0 5 2 9
3 0 2 6 9
4 0 6 3 9
5 0 3 7 9
6 0 7 4 9
7 0 4 8 9
8 0 8 1 9
End Elements
Begin SubModelPart Parts
  Begin SubModelPartNodes
  1
  2
  3
  4
  5
  6
  7
  8
  9
  End SubModelPartNodes
  Begin SubModelPartElements
  1
  2
  3
  4
  5
  6
  7
  8
  End SubModelPartElements
End SubModelPart
`;
    const fineModel = parseMdpa(fine) as unknown as import("../parser/types").MdpaModel;
    const s = thermalState();
    (s.assignments[1].values as Record<string, never>).value = { fieldSource: { file: "coarse.mdpa", field: "TEMPERATURE", match: "spatial" } } as never;
    const resolved = await resolveFieldSources(dir, fineModel, s, convectionDiffusion.decl);
    assert.equal(resolved.stats[0].covered, 9);
    const temp = resolved.model.fields.find((f) => f.kind === "Nodal" && f.variable === "TEMPERATURE")!;
    const byId = new Map<number, number>();
    for (let i = 0; i < temp.ids.length; i++) byId.set(temp.ids[i], temp.values[i]);
    const expect = new Map([[1, 300], [2, 310], [3, 310], [4, 300], [5, 305], [6, 310], [7, 305], [8, 300], [9, 305]]);
    for (const [id, v] of expect) assert.ok(Math.abs(byId.get(id)! - v) < 1e-9, `node ${id} reads ${byId.get(id)} not ${v}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a source that does not cover the part is refused with the uncovered fraction", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-miss-"));
  try {
    // Source far away: the same square shifted by +10 in x.
    const shifted = SQUARE.replaceAll(" 0 0 0", " 10 0 0").replaceAll(" 1 0 0", " 11 0 0").replaceAll(" 1 1 0", " 11 1 0").replaceAll(" 0 1 0", " 10 1 0");
    const srcText = shifted + `Begin NodalData TEMPERATURE
1 0 300
2 0 300
3 0 300
4 0 300
End NodalData
`;
    fs.writeFileSync(path.join(dir, "far.mdpa"), srcText);
    const s = thermalState();
    (s.assignments[1].values as Record<string, never>).value = { fieldSource: { file: "far.mdpa", field: "TEMPERATURE", match: "spatial" } } as never;
    await assert.rejects(() => resolveFieldSources(dir, target, s, convectionDiffusion.decl), /leaves 4\/4 nodes uncovered \(100\.0% exceeds/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("unknown source field names the available Nodal variables", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-unknown-"));
  try {
    const srcText = SQUARE + `Begin NodalData TEMPERATURE
1 0 300
2 0 300
3 0 300
4 0 300
End NodalData
`;
    fs.writeFileSync(path.join(dir, "src.mdpa"), srcText);
    const s = thermalState();
    (s.assignments[1].values as Record<string, never>).value = { fieldSource: { file: "src.mdpa", field: "VELOCITY", match: "same" } } as never;
    await assert.rejects(() => resolveFieldSources(dir, target, s, convectionDiffusion.decl), /has no Nodal field "VELOCITY".*TEMPERATURE/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("non-initial field sources resolve to NodalData and omit the Assign (roadmap item 92)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-noninit-"));
  try {
    const srcText = SQUARE + `Begin NodalData TEMPERATURE
1 0 300
2 0 310
3 0 320
4 0 330
End NodalData
`;
    const srcPath = path.join(dir, "src.mdpa");
    fs.writeFileSync(srcPath, srcText);
    const s = thermalState();
    // temperature is a non-initial (Dirichlet) condition: same NodalData route as item 58.
    s.assignments.push({ conditionId: "temperature", smpPath: "Parts", values: { value: { fieldSource: { file: "src.mdpa", field: "TEMPERATURE", match: "same" } } as never } });
    const resolved = await resolveFieldSources(dir, target, s, convectionDiffusion.decl);
    assert.equal(resolved.stats.length, 1);
    assert.equal(resolved.stats[0].conditionId, "temperature");
    assert.equal(resolved.stats[0].covered, 4);
    const temp = resolved.model.fields.find((f) => f.kind === "Nodal" && f.variable === "TEMPERATURE")!;
    assert.deepEqual([...temp.ids].sort((a, b) => a - b), [1, 2, 3, 4]);
    // Uniform pressure resultant check: mean pressure times the square area (1.0).
    const mean = [...temp.values].reduce((a, b) => a + b, 0) / temp.values.length;
    assert.equal(mean, 315);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const HELD_PARTS = SQUARE + `Begin SubModelPart Edge
  Begin SubModelPartNodes
  2
  3
  End SubModelPartNodes
End SubModelPart
`;
const fromField = (file: string, field: string, match = "same"): never => ({ fieldSource: { file, field, match } }) as never;

async function heldCase(dir: string, decl: typeof structural | typeof convectionDiffusion, s: CaseState, model = parseMdpa(HELD_PARTS)) {
  const resolved = await resolveFieldSources(dir, model, s, decl.decl);
  const out = await genCase(decl as never, resolved.model, s, "case_case");
  const doc = JSON.parse(out.projectParameters) as { processes: Record<string, { python_module: string; process_name: string; Parameters: Record<string, unknown> }[]> };
  return { resolved, out, processes: doc.processes };
}

test("a fixed value from a field is held during the solve; an initial one is not", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-held-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), SQUARE + "Begin NodalData TEMPERATURE\n1 0 300\n2 0 310\n3 0 320\n4 0 330\nEnd NodalData\n");
    const s = thermalState();
    (s.assignments[1].values as Record<string, never>).value = fromField("src.mdpa", "TEMPERATURE");
    s.assignments.push({ conditionId: "temperature", smpPath: "Edge", values: { value: fromField("src.mdpa", "TEMPERATURE") } });
    const { processes, out } = await heldCase(dir, convectionDiffusion, s);
    assert.deepEqual(processes.initial_conditions_process_list, []);
    assert.deepEqual(processes.constraints_process_list, [{
      python_module: "kkss_held_field",
      process_name: "HeldFieldProcess",
      Parameters: {
        model_part_name: "ThermalModelPart.Edge", variable_name: "TEMPERATURE", interval: [0, "End"], constrained: true,
        values_file: "kkss_held_field.json", values_key: "Edge: TEMPERATURE",
      },
    }]);
    const file = (name: string): string => out.extraFiles.find((f) => f.name === name)!.content;
    assert.deepEqual(JSON.parse(file("kkss_held_field.json")), { "Edge: TEMPERATURE": { ids: [2, 3], values: [310, 320] } });
    assert.match(file("kkss_held_field.py"), /class HeldFieldProcess/);
    s.assignments.pop();
    assert.deepEqual((await heldCase(dir, convectionDiffusion, s)).out.extraFiles.filter((f) => /held/.test(f.name)), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function pulledState(values: Record<string, never | boolean>): CaseState {
  const s = defaultCaseState(structural.decl);
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Edge", values: { value: fromField("src.mdpa", "DISPLACEMENT"), ...values } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_plane_stress", values: { YOUNG_MODULUS: 2e11, POISSON_RATIO: 0.3, DENSITY: 7850, THICKNESS: 1 } }];
  return s;
}
const MOVED = (ids: number[]): string =>
  SQUARE + "Begin NodalData DISPLACEMENT_X\n" + ids.map((i) => `${i} 0 0.00${i}`).join("\n") + "\nEnd NodalData\nBegin NodalData DISPLACEMENT_Y\n" +
  ids.map((i) => `${i} 0 0`).join("\n") + "\nEnd NodalData\nBegin NodalData DISPLACEMENT_Z\n" + ids.map((i) => `${i} 0 0`).join("\n") + "\nEnd NodalData\n";

test("a prescribed displacement from a field holds all three components, unless Fixed is off", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-pulled-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), MOVED([1, 2, 3, 4]));
    const { processes, resolved } = await heldCase(dir, structural, pulledState({}));
    const own = processes.constraints_process_list.filter((p) => p.Parameters.variable_name === "DISPLACEMENT");
    assert.equal(own.length, 1);
    assert.equal(own[0].python_module, "kkss_held_field");
    assert.deepEqual(own[0].Parameters.constrained, [true, true, true]);
    assert.equal(own[0].Parameters.model_part_name, "Structure.Edge");
    assert.deepEqual([...resolved.model.fields.find((f) => f.variable === "DISPLACEMENT")!.values], [0.002, 0, 0, 0.003, 0, 0]);
    const free = await heldCase(dir, structural, pulledState({ constrained: false }));
    assert.deepEqual(free.processes.constraints_process_list.filter((p) => p.Parameters.variable_name === "DISPLACEMENT"), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a held value needs every node, whatever fraction the source may leave out", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-gap-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), MOVED([1, 2, 4]));
    const s = pulledState({});
    (s.assignments[1].values.value as unknown as { fieldSource: Record<string, unknown> }).fieldSource.maxUnmatchedFraction = 0.9;
    await assert.rejects(() => heldCase(dir, structural, s), /Displacement on Edge: .*1 of 2 nodes have no value in "src\.mdpa".*every node needs one/);
    s.assignments[1].values.constrained = false;
    assert.equal((await heldCase(dir, structural, s)).resolved.stats[0].uncovered, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only values read at the nodes come from a field: a modulus is refused by name", () => {
  const s = defaultCaseState(structural.decl);
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "pointLoad", smpPath: "Edge", values: { modulus: fromField("src.mdpa", "REACTION"), direction: [1, 0, 0] } },
  ];
  assert.throws(() => collectFieldSources(structural.decl, s), /on Edge: .* is one value for the whole part, so it cannot come from a field\./);
  const ids = (d: typeof structural.decl): string[] => d.conditions.filter((c) => fieldSourceField(c)).map((c) => c.id);
  for (const id of ["displacement", "rotation", "surfacePressure", "initialVelocity"]) assert.ok(ids(structural.decl).includes(id), id);
  for (const id of ["pointLoad", "selfWeight", "centrifugal", "remoteLoad", "movingLoad"]) assert.ok(!ids(structural.decl).includes(id), id);
  for (const id of ["inlet", "outlet"]) assert.ok(!ids(fluid.decl).includes(id), id);
  assert.ok(ids(fluid.decl).includes("velocityConstraints"));
});

test("a value already in the mesh keeps its fixed flags when a field joins it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-flags-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), SQUARE + "Begin NodalData TEMPERATURE\n1 0 300\n2 0 310\n3 0 320\n4 0 330\nEnd NodalData\n");
    const mesh = parseMdpa(HELD_PARTS + "Begin NodalData TEMPERATURE\n4 1 500\n1 0 400\nEnd NodalData\n");
    const s = thermalState();
    s.assignments[1] = { conditionId: "temperature", smpPath: "Edge", values: { value: fromField("src.mdpa", "TEMPERATURE") } };
    const { resolved } = await heldCase(dir, convectionDiffusion, s, mesh);
    const t = resolved.model.fields.find((f) => f.variable === "TEMPERATURE")!;
    assert.deepEqual([...t.ids], [1, 2, 3, 4]);
    assert.deepEqual([...t.values], [400, 310, 320, 500]);
    assert.deepEqual([...t.fixed!], [0, 0, 0, 1]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a held field rises with load steps and with a buckling load; a load stored in the mesh cannot", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-ramp-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), MOVED([1, 2, 3, 4]));
    const s = pulledState({});
    Object.assign(s.values.problem, { solverType: "static", analysisType: "non_linear", loadSteps: 4 });
    const factors = (c: Awaited<ReturnType<typeof heldCase>>): unknown[] =>
      c.processes.constraints_process_list.filter((p) => p.python_module === "kkss_held_field").map((p) => p.Parameters.factor);
    const stepped = await heldCase(dir, structural, s);
    assert.deepEqual(factors(stepped), ["t"]);
    assert.ok(!stepped.out.warnings.some((w) => /Not ramped/.test(w)), stepped.out.warnings.join("\n"));

    Object.assign(s.values.problem, { solverType: "buckling", elementBase: "TotalLagrangianElement" });
    assert.deepEqual(factors(await heldCase(dir, structural, s)), ["t"], "the movement alone loads the part");
    Object.assign(s.values.problem, { solverType: "static" });

    s.assignments.push({ conditionId: "surfacePressure", smpPath: "Edge", values: { value: fromField("src.mdpa", "TEMPERATURE") } });
    fs.appendFileSync(path.join(dir, "src.mdpa"), "Begin NodalData TEMPERATURE\n1 0 1\n2 0 1\n3 0 1\n4 0 1\nEnd NodalData\n");
    const loaded = await heldCase(dir, structural, s);
    assert.ok(loaded.out.warnings.some((w) => /Not ramped, because they come from a field: POSITIVE_FACE_PRESSURE on Edge\./.test(w)), loaded.out.warnings.join("\n"));
    Object.assign(s.values.problem, { solverType: "buckling" });
    await assert.rejects(() => heldCase(dir, structural, s), /cannot be multiplied, so no case files were written: POSITIVE_FACE_PRESSURE on Edge\./);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a held field and a typed value on shared nodes are reported, and the later one wins", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-shared-"));
  try {
    fs.writeFileSync(path.join(dir, "src.mdpa"), SQUARE + "Begin NodalData TEMPERATURE\n1 0 300\n2 0 310\n3 0 320\n4 0 330\nEnd NodalData\n");
    const typed = { conditionId: "temperature", smpPath: "Parts", values: { value: 350 } };
    const held = { conditionId: "temperature", smpPath: "Edge", values: { value: fromField("src.mdpa", "TEMPERATURE") } };
    for (const [pair, values, wins] of [[[typed, held], "350 vs a field", "Edge"], [[held, typed], "a field vs 350", "Parts"]] as const) {
      const s = thermalState();
      s.assignments.splice(1, 1, ...pair);
      const { out, resolved } = await heldCase(dir, convectionDiffusion, s);
      const [finding] = sharedNodeConflicts(resolved.model, out.projectParameters, s.assignments, convectionDiffusion.decl.conditions);
      assert.match(finding.message, new RegExp(`with different values \\(${values}\\).* on "${wins}" is applied later and wins`));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
