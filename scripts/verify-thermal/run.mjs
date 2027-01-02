#!/usr/bin/env node
// Verification harness for the thermal, thermo-mechanical and multi-stage
// roadmap items whose code shipped without a real solve (former roadmap items
// 57, 58, 68, 108 and 109):
//
//   57  Multi-stage: structural and convection-diffusion stage sequences run
//       through Kratos' SequentialOrchestrator (one shared model; staged frames
//       match the single-stage reference), and a SubModelPart removed from the
//       mesh is refused by the ordinary preflight assignment check.
//   58  Initial field: a transient thermal case started from a linear field —
//       as an expression and as a spatial field source on a finer mesh — reports
//       that linear field on its first output frame through a real solve, and a
//       fixed temperature taken from a field is held like a typed one.
//   68  Thermo-mechanical: a one-way thermal-elastic free bar expands at αΔT
//       with zero stress; the clamped bar reads −EαΔT; a material without a
//       thermal expansion coefficient is refused by name; and the two-way
//       staggered problemtype preflights clean and solves the steady linear
//       temperature and expansion through the shared mesh.
//   108 Still air: the 100 × 100 × 2 mm vertical plate at 5 W matches a hand
//       calculation of the same correlations (plate temperature within 0.1 K
//       and mean h) with and without radiation, and tilting it 90° switches to
//       the horizontal correlations, through a stationary multi-step solve.
//   109 Thermal contact layer: two blocks in series between fixed temperatures
//       carry ΔT / (L₁/k₁A + R/A + L₂/k₂A) within 1 %; the R = 0 conforming
//       perfect-contact case reproduces linear conduction to round-off; R = 0
//       as a layer is refused by name.
//   128 Electrostatics: concentric spheres match 4πε·ab/(b−a) within 2 % and
//       improve on refinement; two dielectrics in series, a body charge in part
//       of a slab and a face charge match their closed forms; the stored energy
//       is ½CV²; touching electrodes at different voltages are refused; and no
//       result still carries a thermal name.
//   135 Resistive heating: FreeCAD's insulated wire reaches 351.09 K after 50 s;
//       a wire with held ends is σV²/8k warmer in the middle; a cooled wire whose
//       resistance grows with temperature settles at the hand balance, for a given
//       current and for a given voltage; a current no cooling can balance and a
//       terminal on an insulator are refused with the reason.
//   160 Coupled thermal cases conduct correctly through hexahedra and through
//       layers of 50 : 1: thermo-mechanical (steady), buoyancy (still fluid) and
//       conjugate heat transfer (two-material wall). The last needs FSIApplication
//       and MappingApplication.
//
// Usage:
//   node scripts/verify-thermal/run.mjs [--python /usr/bin/python3]
//       [--install ~/src/Kratos/bin/Release] [--timeout 180]
//       [--out /tmp/verify-thermal] [--item 57,58,68,108,109,128,135,160,hanging,steps,balance] [--list]
//
// Environment: KRATOS_PYTHON and KRATOS_INSTALL override the flags.
// Requires KratosMultiphysics with StructuralMechanicsApplication,
// ConvectionDiffusionApplication, LinearSolversApplication and
// ConstitutiveLawsApplication.
// Exit codes: 0 = every wanted item passed, 1 = an item failed, 2 = environment
// error (no usable Kratos, bad flags).

import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = (p) => require(path.join(ROOT, "out", p));

const ITEMS = [
  { id: "57", describe: "structural and convection-diffusion multi-stage sequences run; removed SubModelPart refused" },
  { id: "58", describe: "a thermal case started from a linear field reports it on its first output frame" },
  { id: "68", describe: "one-way free/clamped thermal bar closed forms and the two-way staggered shared-mesh solve" },
  { id: "108", describe: "still-air plate matches the hand correlations with/without radiation and tilted 90°" },
  { id: "109", describe: "thermal contact layer carries series conduction and R=0 is the perfect-contact limit" },
  { id: "128", describe: "electrostatics: concentric spheres, layered capacitor, body and face charges, refusals and names" },
  { id: "135", describe: "resistive heating: insulated, end-cooled and side-cooled wires, temperature-dependent resistance, refusals" },
  { id: "hanging", describe: "hexahedra and quadrilaterals refined in one place: linear temperatures, layers of two materials and the heat through a wall" },
  { id: "steps", describe: "long time steps: swings that Crank-Nicolson leaves are named, gone with backward Euler, and gone with the step the case proposes" },
  { id: "balance", describe: "a linear solver that gave up stops the run, and runs without supports or without any heat flow end" },
  { id: "160", describe: "coupled thermal cases: layers of different conductivity and hexahedral meshes conduct correctly" },
];

function args(argv) {
  const o = { python: process.env.KRATOS_PYTHON, install: process.env.KRATOS_INSTALL, timeout: 180, outDir: "", items: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--python") o.python = argv[++i];
    else if (a === "--install") o.install = argv[++i];
    else if (a === "--timeout") o.timeout = Number(argv[++i]);
    else if (a === "--out") o.outDir = argv[++i];
    else if (a === "--item" || a === "--items") o.items = argv[++i];
    else if (a === "--list") o.list = true;
    else if (a === "--help" || a === "-h") o.help = true;
    else throw new Error(`unknown flag "${a}"`);
  }
  return o;
}

function usage() {
  return `verify-thermal: run the generated thermal, thermo-mechanical and multi-stage cases for items ${ITEMS.map((it) => it.id).join(", ")} through caseRun.
Flags: --python PATH --install DIR [--timeout SECONDS] [--out DIR] [--item ${ITEMS.map((it) => it.id).join(",")}] --list`;
}

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function parseProject(caseDir) {
  return JSON.parse(fs.readFileSync(path.join(caseDir, "ProjectParameters.json"), "utf8"));
}

function lastLog(caseDir) {
  const log = path.join(caseDir, "case.kratosrun.log");
  return fs.existsSync(log) ? fs.readFileSync(log, "utf8").slice(-4000) : "(no log)";
}

function vtkSteps(caseDir, subdir = "vtk_output") {
  const dir = path.join(caseDir, subdir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(vtk|vtu)$/i.test(f))
    .map((f) => ({ file: f, step: Number(f.match(/_(\d+)\.(?:vtk|vtu)$/i)?.[1] ?? 0) }))
    .sort((a, b) => a.step - b.step);
}

async function readVtkFile(file) {
  const { parseMeshFile } = out("parser/meshFileParser.js");
  return parseMeshFile(file);
}

async function readVtkFrames(caseDir, subdir = "vtk_output") {
  const frames = [];
  for (const s of vtkSteps(caseDir, subdir)) {
    frames.push({ ...s, model: await readVtkFile(path.join(caseDir, subdir, s.file)) });
  }
  return frames;
}

function nodalField(model, variable) {
  return model.fields.find((f) => f.kind === "Nodal" && f.variable === variable);
}

function nodeCoords(model) {
  const map = new Map();
  for (let i = 0; i < model.nodeCount; i++) map.set(model.nodeIds[i], [model.coords[i * 3], model.coords[i * 3 + 1], model.coords[i * 3 + 2]]);
  return map;
}

function nodalRow(model, field, id) {
  const i = field.ids.indexOf(id);
  if (i < 0) throw new Error(`field ${field.variable} has no row for node ${id}`);
  const coords = nodeCoords(model);
  return { id, coords: coords.get(id), values: Array.from(field.values.subarray(i * field.components, (i + 1) * field.components)) };
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
}

function makeRunner(opts, root) {
  const { serializeCase, caseFilePath } = out("problemtype/caseFile.js");
  const { caseRun } = out("mcp/caseTools.js");
  let serial = 0;
  const run = async (label, mesh, state, extraFiles = {}) => {
    const dir = path.join(root, `${String(++serial).padStart(2, "0")}-${label.replace(/[^A-Za-z0-9._-]+/g, "-")}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const meshPath = path.join(dir, "case.mdpa");
    writeFile(meshPath, mesh);
    for (const [name, content] of Object.entries(extraFiles)) writeFile(path.join(dir, name), content);
    writeFile(caseFilePath(meshPath), serializeCase(state));
    const started = Date.now();
    const reply = await caseRun({
      meshPath,
      ...(opts.python ? { python: opts.python } : {}),
      ...(opts.install ? { installPath: opts.install } : {}),
      waitSeconds: Math.min(Math.max(30, opts.timeout), 600),
      generate: true,
      force: true,
      problemtype: state.problemtypeId,
    });
    const status = String(reply.status ?? "?");
    if (status !== "finished" || (reply.exitCode !== undefined && reply.exitCode !== 0)) {
      throw new Error(`${label} ended ${status}${reply.exitCode !== undefined ? ` (exit ${reply.exitCode})` : ""}: ${reply.message ?? "no message"}\n${lastLog(dir)}`);
    }
    return { dir, meshPath, seconds: Math.round((Date.now() - started) / 10) / 100, reply };
  };
  return Object.assign(run, { root });
}

function passChecks() {
  const checks = [];
  const add = (name, pass, detail) => {
    checks.push({ name, pass: !!pass, ...(detail !== undefined ? { detail } : {}) });
    console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ""}`);
  };
  return { checks, add };
}

// ---------------------------------------------------------------------------
// Shared meshes
// ---------------------------------------------------------------------------

const TETRA_MESH = `Begin Properties 0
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
Begin SubModelPart Parts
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
Begin SubModelPart Fixed
Begin SubModelPartNodes
1
2
3
End SubModelPartNodes
End SubModelPart
Begin SubModelPart Loaded
Begin SubModelPartNodes
4
End SubModelPartNodes
End SubModelPart
`;

const SQUARE_PARTS = `Begin Properties 0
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

const SQUARE_LEFT = SQUARE_PARTS + `Begin SubModelPart Left
Begin SubModelPartNodes
1
4
End SubModelPartNodes
End SubModelPart
`;

// 9-node square (4 coarse corners + mid-edge and centre nodes) used as the
// spatial field-source target in item 58.
const FINE_SQUARE_LEFT = `Begin Properties 0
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
Begin SubModelPart Left
Begin SubModelPartNodes
1
4
8
End SubModelPartNodes
End SubModelPart
`;

const SOURCE_COARSE = SQUARE_PARTS + `Begin NodalData TEMPERATURE
1 0 300
2 0 310
3 0 310
4 0 300
End NodalData
`;

function smp(name, nodes, elems) {
  return [
    `Begin SubModelPart ${name}`,
    "  Begin SubModelPartNodes",
    ...nodes.map((x) => `  ${x}`),
    "  End SubModelPartNodes",
    ...(elems ? ["  Begin SubModelPartElements", ...elems.map((x) => `  ${x}`), "  End SubModelPartElements"] : []),
    "End SubModelPart",
  ].join("\n");
}

/**
 * Structured tetrahedral bar along x: [0,L] × [0,h] × [0,h], nx cells long,
 * 1×1 cells across, each hex cell split into six Kuhn tetrahedra with positive
 * orientation. SubModelParts: Parts, X0, XL, Y0, Z0 (the symmetry planes).
 */
function boxBarMesh({ L = 1, h = 0.1, nx = 4 } = {}) {
  const xs = Array.from({ length: nx + 1 }, (_, i) => (L * i) / nx);
  const id = (i, j, k) => (i * 2 + j) * 2 + k + 1;
  const coords = (i, j, k) => [xs[i], j * h, k * h];
  const corner = (i, j, k, local) => id(i + (local & 1), j + ((local >> 1) & 1), k + ((local >> 2) & 1));
  const tetVol = (p) => {
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const w = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]];
    return (u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6;
  };
  const kuhn = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];
  const lines = ["Begin Properties 0", "End Properties", "Begin Nodes"];
  for (let i = 0; i <= nx; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) lines.push(`${id(i, j, k)} ${coords(i, j, k).join(" ")}`);
  lines.push("End Nodes", "Begin Elements Element3D4N");
  let eid = 1;
  const elems = [];
  for (let i = 0; i < nx; i++) {
    for (const t of kuhn) {
      let nodes = t.map((l) => corner(i, 0, 0, l));
      if (tetVol(t.map((l) => coords(i + (l & 1), (l >> 1) & 1, (l >> 2) & 1))) < 0) nodes = [nodes[0], nodes[2], nodes[1], nodes[3]];
      lines.push(`${eid} 0 ${nodes.join(" ")}`);
      elems.push(eid++);
    }
  }
  lines.push("End Elements");
  const all = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) all.push(id(i, j, k));
  const x0 = [0, 1, 2, 3].map((q) => id(0, q >> 1, q & 1));
  const xL = [0, 1, 2, 3].map((q) => id(nx, q >> 1, q & 1));
  const y0 = [], z0 = [];
  for (let i = 0; i <= nx; i++) {
    for (let k = 0; k < 2; k++) y0.push(id(i, 0, k));
    for (let j = 0; j < 2; j++) z0.push(id(i, j, 0));
  }
  lines.push(smp("Parts", all, elems), smp("X0", x0), smp("XL", xL), smp("Y0", y0), smp("Z0", z0));
  return lines.join("\n");
}

/** A plate of `cells` hexahedra per direction with outward-oriented quad conditions on its six faces. */
function hexPlateMesh(Lx, Ly, Lz, cells = [1, 1, 1]) {
  const L = [Lx, Ly, Lz], [nx, ny, nz] = cells;
  const id = (i, j, k) => (k * (ny + 1) + j) * (nx + 1) + i + 1;
  const nodes = [], elements = [], faces = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push([i, j, k].map((v, d) => (L[d] * v) / cells[d]));
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([a, b, d]) => id(i + a, j + b, k + d));
    elements.push(c);
    const onBoundary = [k === 0, k === nz - 1, j === 0, i === nx - 1, j === ny - 1, i === 0];
    [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach((f, side) => {
      if (onBoundary[side]) faces.push(f.map((n) => c[n]));
    });
  }
  const all = nodes.map((_, i) => i + 1);
  const text = [
    "Begin Properties 0", "End Properties", "Begin Nodes", ...nodes.map((p, i) => `${i + 1} ${p.join(" ")}`), "End Nodes",
    "Begin Elements Element3D8N", ...elements.map((e, i) => `${i + 1} 0 ${e.join(" ")}`), "End Elements",
    "Begin Conditions SurfaceCondition3D4N", ...faces.map((f, i) => `${i + 1} 0 ${f.join(" ")}`), "End Conditions",
    smp("Parts", all, elements.map((_, i) => i + 1)),
    ["Begin SubModelPart Faces", "  Begin SubModelPartNodes", ...all.map((x) => `  ${x}`), "  End SubModelPartNodes",
      "  Begin SubModelPartConditions", ...faces.map((_, i) => `  ${i + 1}`), "  End SubModelPartConditions", "End SubModelPart"].join("\n"),
  ].join("\n");
  return { text, volume: Lx * Ly * Lz, area: 2 * (Lx * Ly + Ly * Lz + Lx * Lz) };
}

/**
 * Two unit blocks in series along x (A: 0..1, B: 1..2), split into structured
 * tetrahedra; Parts A/B plus Left (x=0) and Right (x=2) node SubModelParts.
 */
function twoBlockTetMesh() {
  const nx = 4, ny = 1, nz = 1, Lx = 2, Ly = 1, Lz = 1;
  const xs = Array.from({ length: nx + 1 }, (_, i) => (Lx * i) / nx);
  const ys = [0, Ly];
  const zs = [0, Lz];
  const nid = (i, j, k) => (i * (ny + 1) + j) * (nz + 1) + k + 1;
  const pos = (i, j, k) => [xs[i], ys[j], zs[k]];
  const corner = (i, j, k, local) => nid(i + (local & 1), j + ((local >> 1) & 1), k + ((local >> 2) & 1));
  const tetVol = (p) => {
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const w = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]];
    return (u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6;
  };
  const kuhn = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];
  const lines = ["Begin Properties 0", "End Properties", "Begin Nodes"];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) lines.push(`${nid(i, j, k)} ${pos(i, j, k).join(" ")}`);
  lines.push("End Nodes", "Begin Elements Element3D4N");
  let eid = 1;
  const aElems = [], bElems = [], aNodes = new Set(), bNodes = new Set();
  for (let i = 0; i < nx; i++) {
    const targetElems = i < nx / 2 ? aElems : bElems;
    const targetNodes = i < nx / 2 ? aNodes : bNodes;
    for (const t of kuhn) {
      let nodes = t.map((l) => corner(i, 0, 0, l));
      if (tetVol(t.map((l) => pos(i + (l & 1), (l >> 1) & 1, (l >> 2) & 1))) < 0) nodes = [nodes[0], nodes[2], nodes[1], nodes[3]];
      lines.push(`${eid} 0 ${nodes.join(" ")}`);
      targetElems.push(eid++);
      for (const n of nodes) targetNodes.add(n);
    }
  }
  lines.push("End Elements");
  const left = [0, 1, 2, 3].map((q) => nid(0, q >> 1, q & 1));
  const rightIndex = nx;
  const right = [0, 1, 2, 3].map((q) => nid(rightIndex, q >> 1, q & 1));
  lines.push(
    smp("A", [...aNodes].sort((x, y) => x - y), aElems),
    smp("B", [...bNodes].sort((x, y) => x - y), bElems),
    smp("Left", left),
    smp("Right", right)
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Item 57 — Multi-stage structural and convection-diffusion sequences
// ---------------------------------------------------------------------------

function structuralStageState() {
  const { defaultCaseState } = out("problemtype/api.js");
  const { structural } = out("problemtype/builtins/structural.js");
  const s = defaultCaseState(structural.decl);
  s.values.problem.timeStep = 0.1;
  s.values.problem.startTime = 0;
  s.values.problem.endTime = 0.4;
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: 1000, direction: [0, 0, -1] } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 2e11, POISSON_RATIO: 0.3 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
  s.stages = [
    { label: "linear", solverType: "static", analysisType: "linear", startTime: 0, endTime: 0.2 },
    { label: "nonlinear", solverType: "static", analysisType: "non_linear", startTime: 0.2, endTime: 0.4 },
  ];
  return s;
}

function thermalStageState(stages, endTime = 0.4) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js");
  const s = defaultCaseState(convectionDiffusion.decl);
  s.values.problem.solverType = "transient";
  s.values.problem.analysisType = "linear";
  s.values.problem.timeStep = 0.1;
  s.values.problem.startTime = 0;
  s.values.problem.endTime = endTime;
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "initialTemperature", smpPath: "Parts", values: { value: 300 } },
    { conditionId: "heatFlux", smpPath: "Parts", values: { value: 1000 } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "thermal", values: { DENSITY: 1, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["TEMPERATURE"] };
  if (stages) s.stages = stages;
  return s;
}

function removeSubModelPart(meshText, name) {
  const re = new RegExp(`Begin SubModelPart ${name}[\\s\\S]*?End SubModelPart\\s*`);
  return meshText.replace(re, "");
}

async function verify57(run) {
  const { checks, add } = passChecks();
  const sState = structuralStageState();
  const s = await run("57-structural-stages", TETRA_MESH, sState);
  const stageFrames = (label) => {
    const folder = `vtk_output_${label}`;
    const steps = vtkSteps(s.dir, folder);
    if (steps.length === 0) return { folder, count: 0, u: NaN };
    return { folder, count: steps.length, steps };
  };
  const linearFolder = stageFrames("linear");
  const nonlinearFolder = stageFrames("nonlinear");
  const linearLast = await readVtkFile(path.join(s.dir, "vtk_output_linear", linearFolder.steps.at(-1).file));
  const nonlinearLast = await readVtkFile(path.join(s.dir, "vtk_output_nonlinear", nonlinearFolder.steps.at(-1).file));
  const uzLinear = nodalRow(linearLast, nodalField(linearLast, "DISPLACEMENT"), 4).values[2];
  const uzNonlinear = nodalRow(nonlinearLast, nodalField(nonlinearLast, "DISPLACEMENT"), 4).values[2];
  const conv = fs.existsSync(path.join(s.dir, "kkss-convergence-v2.jsonl"))
    ? fs.readFileSync(path.join(s.dir, "kkss-convergence-v2.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
  const linearSteps = conv.filter((r) => r.event === "step" && r.stage === "linear").length;
  const nonlinearSteps = conv.filter((r) => r.event === "step" && r.stage === "nonlinear").length;
  const linearEnds = conv.filter((r) => r.event === "end" && r.stage === "linear").length;
  const nonlinearEnds = conv.filter((r) => r.event === "end" && r.stage === "nonlinear").length;
  const sameStructural = Number.isFinite(uzLinear) && Number.isFinite(uzNonlinear) && Math.abs(uzLinear - uzNonlinear) / Math.max(Math.abs(uzLinear), 1e-30) < 1e-6;
  add(
    "structural stages run through the orchestrator, write one output folder per stage and carry the stage labels",
    linearFolder.count > 0 && nonlinearFolder.count > 0 && linearSteps > 0 && nonlinearSteps > 0 && linearEnds > 0 && nonlinearEnds > 0 && sameStructural,
    {
      folders: { linear: linearFolder.count, nonlinear: nonlinearFolder.count },
      stageSteps: { linear: linearSteps, nonlinear: nonlinearSteps },
      endEvents: { linear: linearEnds, nonlinear: nonlinearEnds },
      tipUz: { linear: uzLinear, nonlinear: uzNonlinear },
      relativeDifference: Math.abs(uzLinear - uzNonlinear) / Math.max(Math.abs(uzLinear), 1e-30),
    }
  );

  // Convection-diffusion stages: uniform volumetric heating 300, 400, 500, 600
  // ... each 0.1 s step, split across two stages; the staged sequence must match
  // the single-stage reference frame by frame (one shared model carrying state).
  const stagedStages = [
    { label: "heat", solverType: "transient", analysisType: "linear", startTime: 0, endTime: 0.2 },
    { label: "hold", solverType: "transient", analysisType: "linear", startTime: 0.2, endTime: 0.4 },
  ];
  const staged = await run("57-thermal-stages", SQUARE_PARTS, thermalStageState(stagedStages));
  const single = await run("57-thermal-single", SQUARE_PARTS, thermalStageState(undefined));
  const frameMean = async (frame) => mean(Array.from(nodalField(frame.model, "TEMPERATURE").values));
  const stagedMeans = [];
  for (const sub of ["vtk_output_heat", "vtk_output_hold"]) {
    for (const f of await readVtkFrames(staged.dir, sub)) stagedMeans.push(await frameMean(f));
  }
  const singleMeans = [];
  for (const f of await readVtkFrames(single.dir)) singleMeans.push(await frameMean(f));
  const stagedMatch = stagedMeans.length === 4 && singleMeans.length === 4 && stagedMeans.every((v, i) => Math.abs(v - singleMeans[i]) <= 1e-3);
  const progression = stagedMeans.every((v, i) => i === 0 || v > stagedMeans[i - 1]);
  add(
    "convection-diffusion stages run through the orchestrator and continue the shared state",
    stagedMatch && progression && Math.abs(stagedMeans[0] - 400) < 1e-3,
    { stagedMeans, singleStageReference: singleMeans, framesInStageFolders: ["vtk_output_heat", "vtk_output_hold"] }
  );

  // Removing a SubModelPart still named by an assignment is refused by the
  // ordinary preflight assignment check.
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { preflightCase } = out("problemtype/preflight.js");
  const { structural } = out("problemtype/builtins/structural.js");
  const removed = removeSubModelPart(TETRA_MESH, "Loaded");
  const state = structuralStageState();
  const report = await preflightCase(structural, parseMdpa(removed), state, "57-removed", { quality: false });
  const missing = report.findings.find((f) => f.severity === "error" && f.code === "smp-missing" && /Loaded/.test(f.message));
  add(
    "a SubModelPart removed from the mesh is refused by the ordinary assignment check",
    report.ok === false && !!missing,
    { ok: report.ok, error: missing?.message ?? report.findings.map((f) => `${f.severity}:${f.code}:${f.message}`).join(" | ") }
  );
  return checks;
}

// ---------------------------------------------------------------------------
// Item 58 — Initial field through a real thermal solve
// ---------------------------------------------------------------------------

function initialFieldState(value, extra) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js");
  const s = defaultCaseState(convectionDiffusion.decl);
  s.values.problem.solverType = "transient";
  s.values.problem.analysisType = "linear";
  s.values.problem.startTime = 0;
  s.values.problem.timeStep = 1e-9;
  s.values.problem.endTime = 1e-9;
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "initialTemperature", smpPath: "Parts", values: { value } },
    { conditionId: "temperature", smpPath: "Left", values: { value: 300 } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "thermal", values: { DENSITY: 1000, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1000 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["TEMPERATURE"] };
  return s;
}

async function firstTemperatureFrame(caseDir) {
  const frames = await readVtkFrames(caseDir);
  if (frames.length === 0) throw new Error(`the run wrote no VTK frames in ${caseDir}`);
  const field = nodalField(frames[0].model, "TEMPERATURE");
  if (!field) throw new Error("the first output frame carries no Nodal TEMPERATURE field");
  const byId = new Map();
  for (let i = 0; i < field.ids.length; i++) byId.set(field.ids[i], field.values[i]);
  return { frame: frames[0].file, byId, coords: nodeCoords(frames[0].model) };
}

async function verify58(run) {
  const { checks, add } = passChecks();
  const expectedLinear = (x) => 300 + 10 * x;

  const exprState = initialFieldState("300 + 10*x");
  const expr = await run("58-expression", SQUARE_LEFT, exprState);
  const exprProject = parseProject(expr.dir);
  const initialProcess = (exprProject.processes.initial_conditions_process_list ?? []).find((p) => p.Parameters?.variable_name === "TEMPERATURE");
  const exprFrame = await firstTemperatureFrame(expr.dir);
  const exprErrors = [];
  let exprMaxErr = 0;
  for (let i = 0; i < exprFrame.byId.size; i++) {
    const id = [...exprFrame.byId.keys()][i];
    const [x] = exprFrame.coords.get(id);
    const err = Math.abs(exprFrame.byId.get(id) - expectedLinear(x));
    exprMaxErr = Math.max(exprMaxErr, err);
    exprErrors.push({ id, x, got: exprFrame.byId.get(id), expected: expectedLinear(x) });
  }
  add(
    "a thermal case whose initial temperature is an expression reports the linear field on its first output frame",
    initialProcess?.Parameters?.value === "300 + 10*x" && exprFrame.byId.size === 4 && exprMaxErr <= 1e-3,
    { processValue: initialProcess?.Parameters?.value, frame: exprFrame.frame, maxAbsError: exprMaxErr, values: exprErrors }
  );

  const sourceState = initialFieldState({ fieldSource: { file: "source.mdpa", field: "TEMPERATURE", match: "spatial" } });
  const source = await run("58-field-source", FINE_SQUARE_LEFT, sourceState, { "source.mdpa": SOURCE_COARSE });
  const sourceProject = parseProject(source.dir);
  const prep = JSON.parse(fs.readFileSync(path.join(source.dir, "kkss-preparation-v1.json"), "utf8"));
  const sourceStats = prep.fieldSources?.[0];
  const sourceFrame = await firstTemperatureFrame(source.dir);
  let sourceMaxErr = 0;
  const sourceErrors = [];
  for (const [id, value] of sourceFrame.byId) {
    const [x] = sourceFrame.coords.get(id);
    const err = Math.abs(value - expectedLinear(x));
    sourceMaxErr = Math.max(sourceMaxErr, err);
    sourceErrors.push({ id, x, got: value, expected: expectedLinear(x) });
  }
  const assignOmitted = (sourceProject.processes.initial_conditions_process_list ?? []).length === 0;
  add(
    "a thermal case whose initial temperature comes from a spatial field source reports the sampled linear field on its first output frame",
    sourceStats?.file === "source.mdpa" && sourceStats?.match === "spatial" && sourceStats?.covered === 9 && sourceStats?.total === 9 &&
      fs.existsSync(path.join(source.dir, "case_case.mdpa")) &&
      assignOmitted && sourceFrame.byId.size === 9 && sourceMaxErr <= 1e-3,
    {
      fieldSource: sourceStats,
      assignProcessOmitted: assignOmitted,
      caseMeshWritten: fs.existsSync(path.join(source.dir, "case_case.mdpa")),
      frame: sourceFrame.frame,
      maxAbsError: sourceMaxErr,
      values: sourceErrors,
    }
  );

  // A support that comes from a field must act like the typed one: 300 K on the
  // left and 400 K on the right leave 350 K between them, not 300 K everywhere.
  const heldMesh = FINE_SQUARE_LEFT + "Begin SubModelPart Right\nBegin SubModelPartNodes\n2\n3\n6\nEnd SubModelPartNodes\nEnd SubModelPart\n";
  const hot = SQUARE_PARTS + "Begin NodalData TEMPERATURE\n1 0 400\n2 0 400\n3 0 400\n4 0 400\nEnd NodalData\n";
  const heldRuns = {};
  for (const [name, value] of [["typed", 400], ["field", { fieldSource: { file: "source.mdpa", field: "TEMPERATURE", match: "spatial" } }]]) {
    const s = initialFieldState(300);
    s.values.problem.solverType = "stationary";
    s.assignments.push({ conditionId: "temperature", smpPath: "Right", values: { value } });
    const held = await run(`58-held-${name}`, heldMesh, s, { "source.mdpa": hot });
    const frames = await readVtkFrames(held.dir);
    const field = nodalField(frames.at(-1).model, "TEMPERATURE");
    heldRuns[name] = Object.fromEntries([...field.ids].map((id, i) => [id, field.values[i]]));
  }
  const at = { 1: 300, 8: 300, 4: 300, 5: 350, 9: 350, 7: 350, 2: 400, 6: 400, 3: 400 };
  add(
    "a fixed temperature taken from a field is held during the solve, like a typed one",
    Object.values(heldRuns).every((r) => Object.entries(at).every(([id, v]) => Math.abs(r[id] - v) <= 1e-3)),
    heldRuns
  );
  return checks;
}

// ---------------------------------------------------------------------------
// Item 68 — Thermo-mechanical one-way and two-way cases
// ---------------------------------------------------------------------------

const THERMO_E = 2e11;
const THERMO_NU = 0.3;
const THERMO_ALPHA = 1.2e-5;
const THERMO_TREF = 293.15;
const THERMO_DT = 10;

function oneWayThermalState(kind) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { structural } = out("problemtype/builtins/structural.js");
  const s = defaultCaseState(structural.decl);
  s.values.problem.solverType = "static";
  s.values.problem.analysisType = "linear";
  s.values.problem.timeStep = 1;
  s.values.problem.startTime = 0;
  s.values.problem.endTime = 1;
  s.materials = [{
    smpPath: "Parts",
    lawId: "thermal_elastic_3d",
    values: { YOUNG_MODULUS: THERMO_E, POISSON_RATIO: THERMO_NU, THERMAL_EXPANSION_COEFFICIENT: THERMO_ALPHA, REFERENCE_TEMPERATURE: THERMO_TREF },
  }];
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "temperature", smpPath: "Parts", values: { value: THERMO_TREF + THERMO_DT } },
    { conditionId: "displacement", smpPath: "X0", values: { value: [0, 0, 0], constrained: [true, false, false] } },
    { conditionId: "displacement", smpPath: "Y0", values: { value: [0, 0, 0], constrained: [false, true, false] } },
    { conditionId: "displacement", smpPath: "Z0", values: { value: [0, 0, 0], constrained: [false, false, true] } },
    ...(kind === "clamped" ? [{ conditionId: "displacement", smpPath: "XL", values: { value: [0, 0, 0], constrained: [true, false, false] } }] : []),
  ];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
  return s;
}

function twoWayState() {
  const { defaultCaseState } = out("problemtype/api.js");
  const { thermoMechanical } = out("problemtype/builtins/thermoMechanical.js");
  const s = defaultCaseState(thermoMechanical.decl);
  s.values.problem.timeStep = 1e10;
  s.values.problem.startTime = 0;
  s.values.problem.endTime = 1e10;
  s.values.structure.s_solverType = "static";
  s.values.structure.s_analysisType = "linear";
  s.values.thermal.t_solverType = "stationary";
  s.values.thermal.t_analysisType = "non_linear";
  s.assignments = [
    { conditionId: "s_parts", smpPath: "Parts", values: {} },
    { conditionId: "s_displacement", smpPath: "X0", values: { value: [0, 0, 0], constrained: [true, false, false] } },
    { conditionId: "s_displacement", smpPath: "Y0", values: { value: [0, 0, 0], constrained: [false, true, false] } },
    { conditionId: "s_displacement", smpPath: "Z0", values: { value: [0, 0, 0], constrained: [false, false, true] } },
    { conditionId: "t_parts", smpPath: "Parts", values: {} },
    { conditionId: "t_temperature", smpPath: "X0", values: { value: 300 } },
    { conditionId: "t_temperature", smpPath: "XL", values: { value: 400 } },
  ];
  s.materials = [
    {
      smpPath: "Parts",
      lawId: "s_thermal_elastic_3d",
      values: { YOUNG_MODULUS: THERMO_E, POISSON_RATIO: THERMO_NU, THERMAL_EXPANSION_COEFFICIENT: THERMO_ALPHA, REFERENCE_TEMPERATURE: THERMO_TREF, DENSITY: 7850 },
    },
    { smpPath: "Parts", lawId: "t_thermal", values: { DENSITY: 1000, CONDUCTIVITY: 50, SPECIFIC_HEAT: 1000 } },
  ];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "TEMPERATURE"] };
  return s;
}

async function verify68(run) {
  const { checks, add } = passChecks();
  const mesh = boxBarMesh({ L: 1, h: 0.1, nx: 4 });
  const strain = THERMO_ALPHA * THERMO_DT;
  const expectedStress = THERMO_E * strain;

  const free = await run("68-free-bar", mesh, oneWayThermalState("free"));
  const freeModel = (await readVtkFrames(free.dir)).at(-1).model;
  const freeU = nodalField(freeModel, "DISPLACEMENT");
  const freeS = nodalField(freeModel, "VON_MISES_STRESS");
  const freeCoords = nodeCoords(freeModel);
  let freeStrainErr = 0;
  let freeAxial = 0;
  for (let r = 0; r < freeU.ids.length; r++) {
    const [x, y, z] = freeCoords.get(freeU.ids[r]);
    const u = Array.from(freeU.values.subarray(r * 3, (r + 1) * 3));
    if (x > 0) freeStrainErr = Math.max(freeStrainErr, Math.abs(u[0] / x - strain) / strain);
    if (y > 0) freeStrainErr = Math.max(freeStrainErr, Math.abs(u[1] / y - strain) / strain);
    if (z > 0) freeStrainErr = Math.max(freeStrainErr, Math.abs(u[2] / z - strain) / strain);
    if (Math.abs(x - 1) < 1e-12) freeAxial = u[0];
  }
  let freeStressMax = 0;
  for (const v of freeS.values) freeStressMax = Math.max(freeStressMax, Math.abs(v));
  add(
    "a free thermal-elastic bar expands at αΔT with zero stress",
    freeStrainErr <= 1e-5 && freeStressMax <= 1e-6 * expectedStress && Math.abs(freeAxial - strain) / strain <= 1e-5,
    {
      alphaDeltaT: strain,
      maxRelativeStrainError: freeStrainErr,
      axialTipDisplacement: freeAxial,
      expectedAxial: strain,
      maxAbsVonMisesStress: freeStressMax,
      stressRelativeToEAlphaDeltaT: freeStressMax / expectedStress,
    }
  );

  const clamped = await run("68-clamped-bar", mesh, oneWayThermalState("clamped"));
  const clampedModel = (await readVtkFrames(clamped.dir)).at(-1).model;
  const clampedS = nodalField(clampedModel, "VON_MISES_STRESS");
  const stressValues = Array.from(clampedS.values);
  const maxStressErr = Math.max(...stressValues.map((v) => Math.abs(Math.abs(v) - expectedStress) / expectedStress));
  add(
    "a clamped thermal-elastic bar reads |σ| = EαΔT within 1 %",
    maxStressErr <= 0.01,
    {
      expectedStress,
      minStress: Math.min(...stressValues),
      maxStress: Math.max(...stressValues),
      maxRelativeError: maxStressErr,
    }
  );

  // A material without an expansion coefficient (a plain elastic law on the
  // thermo-mechanical problemtype) is refused by name.
  const { generateCase } = out("problemtype/generate.js");
  const { thermoMechanical } = out("problemtype/builtins/thermoMechanical.js");
  const { parseMdpa } = out("parser/mdpaParser.js");
  const bad = twoWayState();
  bad.materials[0] = { smpPath: "Parts", lawId: "s_linear_elastic_3d", values: { YOUNG_MODULUS: THERMO_E, POISSON_RATIO: THERMO_NU } };
  let refusal = "";
  try {
    await generateCase(thermoMechanical, parseMdpa(mesh), bad, "thermo-refusal");
  } catch (e) {
    refusal = e instanceof Error ? e.message : String(e);
  }
  add(
    "a thermo-mechanical material without a thermal expansion coefficient is refused by name",
    /Thermal constitutive law/.test(refusal) && /THERMAL_EXPANSION_COEFFICIENT/.test(refusal),
    { refusal: refusal.split("\n")[0] }
  );

  const two = twoWayState();
  const { preflightCase } = out("problemtype/preflight.js");
  const pre = await preflightCase(thermoMechanical, parseMdpa(mesh), two, "68-preflight", { quality: false });
  const twoRun = await run("68-two-way", mesh, two);
  const twoModel = (await readVtkFrames(twoRun.dir)).at(-1).model;
  const T = nodalField(twoModel, "TEMPERATURE");
  const U = nodalField(twoModel, "DISPLACEMENT");
  const coords = nodeCoords(twoModel);
  let maxTErr = 0;
  for (let r = 0; r < T.ids.length; r++) {
    const [x] = coords.get(T.ids[r]);
    maxTErr = Math.max(maxTErr, Math.abs(T.values[r] - (300 + 100 * x)));
  }
  const tipUx = [];
  for (let r = 0; r < U.ids.length; r++) {
    const [x] = coords.get(U.ids[r]);
    if (Math.abs(x - 1) < 1e-12) tipUx.push(U.values[r * 3]);
  }
  const tipUxMean = mean(tipUx);
  const expectedTip = THERMO_ALPHA * ((300 - THERMO_TREF) * 1 + 0.5 * 100 * 1);
  const tipErr = Math.abs(tipUxMean - expectedTip) / expectedTip;
  add(
    "the two-way staggered thermo-mechanical case preflights clean and solves the steady linear temperature and expansion",
    pre.ok === true && pre.counts.error === 0 && maxTErr <= 0.01 && tipUx.length > 0 && tipErr <= 0.01 && !!U && !!T,
    {
      preflight: { ok: pre.ok, errors: pre.counts.error, warnings: pre.counts.warning },
      maxTemperatureError: maxTErr,
      expectedTemperatureAtX: "300 + 100*x",
      tipUxMean,
      expectedTipUx: expectedTip,
      tipRelativeError: tipErr,
      tipUxNodes: tipUx.length,
      seconds: twoRun.seconds,
    }
  );
  return checks;
}

// ---------------------------------------------------------------------------
// Item 108 — Still air plate correlations
// ---------------------------------------------------------------------------

const STILL_AIR_AMBIENT = 300;
const STILL_AIR_POWER = 5;
const STILL_AIR_EMISSIVITY = 0.9;
const STILL_AIR_SIGMA = 5.670374419e-8;

function plateState(info, { radiation, steps = 15, ambient = STILL_AIR_AMBIENT }) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js");
  const s = defaultCaseState(convectionDiffusion.decl);
  s.values.problem.solverType = "stationary";
  s.values.problem.analysisType = radiation ? "non_linear" : "linear";
  s.values.problem.startTime = 0;
  s.values.problem.timeStep = 1;
  s.values.problem.endTime = steps;
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    // Starting a little above ambient gives the natural-convection correlation a
    // positive Ra on the first fixed-point step; at exactly ΔT = 0 the correlation
    // is zero and a radiation-free pure-flux system would be singular.
    { conditionId: "initialTemperature", smpPath: "Parts", values: { value: ambient + 1 } },
    { conditionId: "heatFlux", smpPath: "Parts", values: { value: STILL_AIR_POWER / info.volume } },
    {
      conditionId: "thermalFace",
      smpPath: "Faces",
      values: {
        ambientTemperature: ambient,
        addRadiation: radiation,
        emissivity: radiation ? STILL_AIR_EMISSIVITY : 0,
        addConvection: true,
        convectionCoefficient: 5,
        stillAir: true,
        gravity: [0, -9.81, 0],
      },
    },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "thermal", values: { DENSITY: 1000, CONDUCTIVITY: 400, SPECIFIC_HEAT: 1000 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["TEMPERATURE"] };
  return s;
}

function stillAirFaceClasses(orientation) {
  const A = 0.1 * 0.1 * 2 + 0.1 * 0.002 * 4; // total surface area = 0.0208 m²
  if (orientation === "vertical") {
    // 100 × 100 mm faces and the two x sides vertical (L = 0.1 m); the two
    // 0.1 × 0.002 m edges horizontal (L = A/P).
    return {
      area: A,
      faces: [
        { area: 2 * 0.1 * 0.1 + 2 * 0.1 * 0.002, char: 0.1, cls: "vertical" },
        { area: 0.1 * 0.002, char: (0.1 * 0.002) / (2 * (0.1 + 0.002)), cls: "horizontalUp" },
        { area: 0.1 * 0.002, char: (0.1 * 0.002) / (2 * (0.1 + 0.002)), cls: "horizontalDown" },
      ],
    };
  }
  // The plate laid flat (tilted 90°): the two 100 × 100 mm faces are horizontal
  // (L = A/P = 0.1²/(2·0.2) = 0.025 m) and the four 0.1 × 0.002 m edges vertical
  // (L = gravity extent = 0.002 m).
  return {
    area: A,
    faces: [
      { area: 0.1 * 0.1, char: (0.1 * 0.1) / (2 * (0.1 + 0.1)), cls: "horizontalUp" },
      { area: 0.1 * 0.1, char: (0.1 * 0.1) / (2 * (0.1 + 0.1)), cls: "horizontalDown" },
      { area: 4 * 0.1 * 0.002, char: 0.002, cls: "vertical" },
    ],
  };
}

function stillAirHand(orientation, radiation) {
  const { airProperties, nusselt } = out("parser/stillAir.js");
  const { faces, area } = stillAirFaceClasses(orientation);
  const hAt = (T) => {
    const film = 0.5 * (T + STILL_AIR_AMBIENT);
    const p = airProperties(film);
    const beta = 1 / film;
    let weighted = 0;
    let areaSum = 0;
    for (const f of faces) {
      const ra = (9.81 * beta * Math.abs(T - STILL_AIR_AMBIENT) * f.char ** 3) / (p.nu * p.alpha);
      const nu = nusselt(f.cls, ra, p.pr, 0);
      const h = (nu * p.k) / f.char;
      weighted += f.area * h;
      areaSum += f.area;
    }
    return weighted / areaSum;
  };
  let lo = STILL_AIR_AMBIENT;
  let hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const q = hAt(mid) * area * (mid - STILL_AIR_AMBIENT) +
      (radiation ? STILL_AIR_EMISSIVITY * STILL_AIR_SIGMA * area * (mid ** 4 - STILL_AIR_AMBIENT ** 4) : 0);
    if (q < STILL_AIR_POWER) lo = mid;
    else hi = mid;
  }
  const T = (lo + hi) / 2;
  return { T, h: hAt(T), area: faces.reduce((s, f) => s + f.area, 0) };
}

async function verify108(run) {
  const { checks, add } = passChecks();
  const area = stillAirFaceClasses("vertical").area;
  const cases = [
    { label: "vertical-no-radiation", dims: [0.1, 0.1, 0.002], orientation: "vertical", radiation: false },
    { label: "vertical-radiation", dims: [0.1, 0.1, 0.002], orientation: "vertical", radiation: true },
    { label: "flat-no-radiation", dims: [0.1, 0.002, 0.1], orientation: "flat", radiation: false },
    { label: "flat-radiation", dims: [0.1, 0.002, 0.1], orientation: "flat", radiation: true },
    { label: "vertical-refined", dims: [0.1, 0.1, 0.002], cells: [8, 8, 1], orientation: "vertical", radiation: false },
    { label: "flat-refined", dims: [0.1, 0.002, 0.1], cells: [8, 1, 8], orientation: "flat", radiation: false },
  ];
  const handByKey = {};
  for (const c of cases) {
    const info = hexPlateMesh(...c.dims, c.cells);
    const r = await run(`108-${c.label}`, info.text, plateState(info, { radiation: c.radiation }));
    const model = (await readVtkFrames(r.dir)).at(-1).model;
    const T = nodalField(model, "TEMPERATURE");
    const solverT = mean(Array.from(T.values));
    const qRad = c.radiation ? STILL_AIR_EMISSIVITY * STILL_AIR_SIGMA * area * (solverT ** 4 - STILL_AIR_AMBIENT ** 4) : 0;
    const hSolver = (STILL_AIR_POWER - qRad) / (area * (solverT - STILL_AIR_AMBIENT));
    const hand = stillAirHand(c.orientation, c.radiation);
    handByKey[`${c.orientation}:${c.radiation}`] = hand;
    const dT = Math.abs(solverT - hand.T);
    const dh = Math.abs(hSolver - hand.h);
    let switchOk = true;
    let verticalReference = undefined;
    if (c.orientation === "flat") {
      const verticalHand = stillAirHand("vertical", c.radiation);
      verticalReference = verticalHand;
      switchOk = Math.abs(hand.h - verticalHand.h) > 1 && Math.abs(hand.T - verticalHand.T) > 1;
    }
    add(
      c.cells
        ? `the ${c.orientation} plate gives the same result on a mesh of 8 × 8 cells`
        : c.orientation === "flat"
        ? `the plate tilted 90° (${c.radiation ? "with" : "without"} radiation) reads the horizontal correlations`
        : `the vertical plate ${c.radiation ? "with" : "without"} radiation matches the hand calculation of the correlations`,
      dT <= 0.1 && dh <= 0.1 && switchOk,
      {
        solverMeanTemperatureK: solverT,
        handTemperatureK: hand.T,
        temperatureDifferenceK: dT,
        solverMeanH: hSolver,
        handMeanH: hand.h,
        meanHDifference: dh,
        ...(verticalReference ? { verticalBranchHandTemperatureK: verticalReference.T, verticalBranchHandMeanH: verticalReference.h } : {}),
        steps: 15,
        seconds: r.seconds,
      }
    );
  }
  return checks;
}

// ---------------------------------------------------------------------------
// Item 109 — Thermal contact layer
// ---------------------------------------------------------------------------

function contactLayerState({ layer = true, resistance = 0.01, thickness = 0.001 } = {}) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js");
  const s = defaultCaseState(convectionDiffusion.decl);
  s.values.problem.solverType = "stationary";
  s.values.problem.analysisType = "linear";
  s.values.problem.startTime = 0;
  s.values.problem.timeStep = 1;
  s.values.problem.endTime = 1;
  s.assignments = [
    { conditionId: "parts", smpPath: "A", values: {} },
    { conditionId: "parts", smpPath: "B", values: {} },
    ...(layer ? [{ conditionId: "contactResistance", smpPath: "A", values: { partnerPart: "B", thickness, resistance } }] : []),
    { conditionId: "temperature", smpPath: "Left", values: { value: 300 } },
    { conditionId: "temperature", smpPath: "Right", values: { value: 400 } },
  ];
  s.materials = [
    { smpPath: "A", lawId: "thermal", values: { DENSITY: 1000, CONDUCTIVITY: 50, SPECIFIC_HEAT: 1000 } },
    { smpPath: "B", lawId: "thermal", values: { DENSITY: 1000, CONDUCTIVITY: 50, SPECIFIC_HEAT: 1000 } },
  ];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["TEMPERATURE"] };
  return s;
}

async function verify109(run) {
  const { checks, add } = passChecks();
  const mesh = twoBlockTetMesh();
  const k = 50;
  const thickness = 0.001;
  const resistance = 0.01;
  const deltaT = 100;
  const area = 1; // unit cross-section, per unit depth in 1D series conduction

  const layer = await run("109-contact-layer", mesh, contactLayerState({ layer: true, resistance, thickness }));
  const layerModel = (await readVtkFrames(layer.dir)).at(-1).model;
  const layerT = nodalField(layerModel, "TEMPERATURE");
  const layerCoords = nodeCoords(layerModel);
  const materials = JSON.parse(fs.readFileSync(path.join(layer.dir, "ConvectionDiffusionMaterials.json"), "utf8"));
  const layerMaterial = materials.properties.find((p) => /AContactLayer$/.test(p.model_part_name));
  const L1 = 1;
  const L2 = 2 - (1 + thickness); // B runs from 1 + t (the moved copies) to its far face at x = 2
  const resistanceTotal = L1 / (k * area) + resistance / area + L2 / (k * area);
  const qAnalytic = deltaT / resistanceTotal;
  const T_A = (x) => 300 + (qAnalytic / k) * x;
  const T_B = (x) => 400 - (qAnalytic / k) * (2 - x);
  let maxTempErr = 0;
  let T_Ainterface = 0;
  let T_Binterface = 0;
  let nA = 0;
  let nB = 0;
  for (let r = 0; r < layerT.ids.length; r++) {
    const [x] = layerCoords.get(layerT.ids[r]);
    const inB = x > 1 + thickness * 0.5;
    const expect = inB ? T_B(x) : T_A(x);
    maxTempErr = Math.max(maxTempErr, Math.abs(layerT.values[r] - expect));
    if (!inB && Math.abs(x - 1) < 1e-5) {
      T_Ainterface += layerT.values[r];
      nA++;
    }
    if (inB && Math.abs(x - (1 + thickness)) < 1e-5) {
      T_Binterface += layerT.values[r];
      nB++;
    }
  }
  T_Ainterface /= Math.max(1, nA);
  T_Binterface /= Math.max(1, nB);
  const qMeasured = (T_Binterface - T_Ainterface) / resistance;
  const qError = Math.abs(qMeasured - qAnalytic) / qAnalytic;
  const layerConductivity = layerMaterial?.Material?.Variables?.CONDUCTIVITY;
  add(
    "two blocks in series with a contact resistance carry ΔT/(L₁/k₁A + R/A + L₂/k₂A) within 1 %",
    layerMaterial !== undefined && Math.abs(layerConductivity - thickness / resistance) <= 1e-12 && nA > 0 && nB > 0 &&
      qError <= 0.01 && maxTempErr <= 0.1,
    {
      layerMaterialPart: layerMaterial?.model_part_name,
      layerConductivity,
      expectedLayerConductivity: thickness / resistance,
      analyticHeatFlux: qAnalytic,
      measuredHeatFlux: qMeasured,
      relativeHeatFluxError: qError,
      interfaceTemperatures: { A: T_Ainterface, B: T_Binterface, drop: T_Binterface - T_Ainterface },
      maxTemperatureError: maxTempErr,
      L1,
      L2,
      seconds: layer.seconds,
    }
  );

  // Two materials that share their interface nodes. Kratos reads the conductivity at the
  // nodes, so without nodes of their own the layer beside the interface would mix the two.
  const series = contactLayerState({ layer: false });
  series.materials[1] = { ...series.materials[1], values: { ...series.materials[1].values, CONDUCTIVITY: 1 } };
  const twoMaterials = await run("109-two-materials", mesh, series);
  const twoModel = (await readVtkFrames(twoMaterials.dir)).at(-1).model;
  const twoT = nodalField(twoModel, "TEMPERATURE"), twoCoords = nodeCoords(twoModel);
  const qSeries = deltaT / (1 / k + 1);
  let seriesError = 0;
  twoT.ids.forEach((id, row) => {
    const [x] = twoCoords.get(id);
    seriesError = Math.max(seriesError, Math.abs(twoT.values[row] - (x <= 1 ? 300 + (qSeries / k) * x : 400 - qSeries * (2 - x))));
  });
  add("two touching materials (50 : 1) follow the exact piecewise linear profile", seriesError < 1e-3, { maxTemperatureError: seriesError });

  // R = 0 is the perfect-contact limit: two blocks sharing their interface nodes
  // (no layer assignment) reproduce the linear conduction profile to output
  // precision.
  const conforming = await run("109-perfect-contact", mesh, contactLayerState({ layer: false }));
  const confModel = (await readVtkFrames(conforming.dir)).at(-1).model;
  const confT = nodalField(confModel, "TEMPERATURE");
  const confCoords = nodeCoords(confModel);
  const qPerfect = deltaT / ((1 + 1) / (k * area));
  let maxConfErr = 0;
  for (let r = 0; r < confT.ids.length; r++) {
    const [x] = confCoords.get(confT.ids[r]);
    maxConfErr = Math.max(maxConfErr, Math.abs(confT.values[r] - (300 + (qPerfect / k) * x)));
  }
  add(
    "the R = 0 perfect-contact limit reproduces linear conduction to round-off",
    maxConfErr <= 1e-3,
    {
      analyticHeatFlux: qPerfect,
      maxTemperatureError: maxConfErr,
      toleranceK: 1e-3,
      seconds: conforming.seconds,
    }
  );

  const { planCaseMesh } = out("problemtype/caseMesh.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js");
  const { parseMdpa } = out("parser/mdpaParser.js");
  let refusal = "";
  try {
    planCaseMesh(convectionDiffusion, parseMdpa(mesh), contactLayerState({ layer: true, resistance: 0, thickness }), "contact-zero", true);
  } catch (e) {
    refusal = e instanceof Error ? e.message : String(e);
  }
  add(
    "a contact resistance layer with R = 0 is refused by name (R = 0 is the conforming perfect-contact case)",
    /resistance must be greater than zero/.test(refusal),
    { refusal: refusal.split("\n")[0] }
  );
  return checks;
}

/**
 * Tetrahedra between copies of one triangulated layer: `levels` holds the coordinates
 * of the layer's nodes at each level, `faces` its triangles. Every prism is cut along
 * the sorted node numbers, so neighbours conform. Returns the nodes and the elements
 * (rows of 0-based nodes, one prism level after the other).
 */
function extrude(levels, faces) {
  const m = levels[0].length, nodes = levels.flat(), elements = [];
  for (let l = 0; l < levels.length - 1; l++) for (const f of faces) {
    const [p, q, r] = [...f].sort((x, y) => x - y).map((x) => x + l * m);
    for (const t of [[p, q, r, r + m], [p, q, q + m, r + m], [p, p + m, q + m, r + m]]) {
      const [o, u, v, w] = t.map((k) => nodes[k]);
      const [e, g, h] = [u, v, w].map((x) => x.map((c, d) => c - o[d]));
      const volume = e[0] * (g[1] * h[2] - g[2] * h[1]) - e[1] * (g[0] * h[2] - g[2] * h[0]) + e[2] * (g[0] * h[1] - g[1] * h[0]);
      elements.push(volume > 0 ? t : [t[0], t[2], t[1], t[3]]);
    }
  }
  return { nodes, elements };
}

const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from + 1);
const meshText = ({ nodes, elements }, rest) => [
  "Begin Properties 0", "End Properties", "Begin Nodes", ...nodes.map((p, i) => `${i + 1} ${p.join(" ")}`), "End Nodes",
  "Begin Elements Element3D4N", ...elements.map((t, i) => `${i + 1} 0 ${t.map((k) => k + 1).join(" ")}`), "End Elements", ...rest,
].join("\n");

/** The gap between two concentric spheres: a refined octahedron in `layers` graded shells. */
function sphereGapMesh(a, b, n, layers) {
  const points = [], index = new Map(), faces = [];
  const node = (i, j, k) => {
    const key = `${i},${j},${k}`;
    if (!index.has(key)) {
      const r = Math.hypot(i, j, k);
      index.set(key, points.push([i / r, j / r, k / r]) - 1);
    }
    return index.get(key);
  };
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    const at = (i, j) => node(sx * i, sy * j, sz * (n - i - j));
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      faces.push([at(i, j), at(i + 1, j), at(i, j + 1)]);
      if (i + j < n - 1) faces.push([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
    }
  }
  const m = points.length;
  const mesh = extrude(Array.from({ length: layers + 1 }, (_, l) => points.map((p) => p.map((x) => x * a * (b / a) ** (l / layers)))), faces);
  return meshText(mesh, [smp("Gap", upTo(mesh.nodes.length), upTo(mesh.elements.length)), smp("Inner", upTo(m)), smp("Outer", upTo(m, layers * m))]);
}

/** A 1 m² slab along x of thickness `L` in `n` layers: parts A (first half) and B, faces X0 and XL. */
function slabMesh(L, n) {
  const faces = [[0, 1, 2], [0, 2, 3]];
  const mesh = extrude(Array.from({ length: n + 1 }, (_, i) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([y, z]) => [(L * i) / n, y, z])), faces);
  const side = (level) => faces.map((f) => f.map((k) => 4 * level + k + 1));
  const part = (name, level, conditions) => [`Begin SubModelPart ${name}`, "Begin SubModelPartNodes", ...upTo(4, 4 * level), "End SubModelPartNodes", "Begin SubModelPartConditions", ...conditions, "End SubModelPartConditions", "End SubModelPart"].join("\n");
  return meshText(mesh, [
    "Begin Conditions SurfaceCondition3D3N", ...[...side(0).map((f) => f.reverse()), ...side(n)].map((f, i) => `${i + 1} 0 ${f.join(" ")}`), "End Conditions",
    smp("A", upTo(4 * (n / 2 + 1)), upTo(3 * n)), smp("B", upTo(4 * (n / 2 + 1), 2 * n), upTo(3 * n, 3 * n)),
    part("X0", 0, [1, 2]), part("XL", n, [3, 4]),
  ]);
}

async function verify128(run) {
  const { checks, add } = passChecks();
  const { electrostatics } = out("problemtype/builtins/electrostatics.js");
  const { defaultCaseState } = out("problemtype/api.js");
  const { ELECTROSTATICS_RESULTS, VACUUM_PERMITTIVITY: e0, parseElectrostatics } = out("problemtype/electrostatics.js");
  const solve = async (label, mesh, permittivity, assignments, problem = {}) => {
    const state = defaultCaseState(electrostatics.decl);
    Object.assign(state.values.problem, problem);
    state.assignments = [...Object.keys(permittivity).map((p) => ["parts", p, {}]), ...assignments].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    state.materials = Object.entries(permittivity).map(([smpPath, value]) => ({ smpPath, lawId: "dielectric", values: { RELATIVE_PERMITTIVITY: value } }));
    const { dir } = await run(label, mesh, state);
    return { dir, ...parseElectrostatics(fs.readFileSync(path.join(dir, ELECTROSTATICS_RESULTS), "utf8")) };
  };
  const off = (value, exact) => Math.abs(value / exact - 1);
  const electrode = (part, voltage) => ["electrode", part, { voltage }];

  const exact = (4 * Math.PI * e0 * 0.1 * 0.2) / 0.1;
  const errors = [];
  let spheres;
  for (const [n, layers] of [[6, 5], [12, 10]]) {
    spheres = await solve(`electro-spheres-${n}`, sphereGapMesh(0.1, 0.2, n, layers), { Gap: 1 }, [electrode("Inner", 10), electrode("Outer", 0)]);
    errors.push(off(spheres.capacitances[0].value, exact));
  }
  add("concentric spheres match 4πε·ab/(b−a) within 2 % and improve on refinement", errors[1] < 0.02 && errors[1] < errors[0], { exact, errors });
  add("the stored energy is ½CV² and the charge CV", off(spheres.energy, 50 * spheres.capacitances[0].value) < 1e-6 && off(spheres.electrodes[0].charge, 10 * spheres.capacitances[0].value) < 1e-6, { energy: spheres.energy });
  add("the largest field is at the inner sphere, near V·ab/(b−a)/a²", off(spheres.maxField.value, 200) < 0.1 && Math.hypot(...spheres.maxField.at) < 0.11, spheres.maxField);

  const [frame] = await readVtkFrames(spheres.dir);
  const names = frame.model.fields.map((f) => f.variable).sort();
  add("one result frame with electrical names only", vtkSteps(spheres.dir).length === 1 && names.join() === "ELECTRIC_ENERGY_DENSITY,ELECTRIC_FIELD,ELECTRIC_POTENTIAL", { names });

  const slab = slabMesh(0.2, 4);
  const layered = await solve("electro-layers", slab, { A: 2, B: 5 }, [electrode("X0", 100), electrode("XL", 0)]);
  const series = e0 / (0.1 / 2 + 0.1 / 5);
  add("two dielectrics in series give ε₀A/(d₁/ε₁+d₂/ε₂)", off(layered.capacitances[0].value, series) < 1e-6 && off(layered.energy, 0.5 * series * 1e4) < 1e-6, { value: layered.capacitances[0].value, series });

  const iterative = [];
  for (const linearSolver of ["cg", "bicgstab", "amgcl"]) iterative.push((await solve(`electro-layers-${linearSolver}`, slab, { A: 2, B: 5 }, [electrode("X0", 100), electrode("XL", 0)], { linearSolver })).capacitances[0].value);
  add("CG, BiCGStab and Multigrid give the same capacitance", iterative.every((value) => off(value, series) < 1e-5), { iterative, series });

  const conductor = await solve("electro-solid-electrode", slab, { A: 2, B: 5 }, [electrode("A", 100), electrode("XL", 0)]);
  add("a meshed conductor holds its voltage up to the next material", off(conductor.capacitances[0].value, (5 * e0) / 0.1) < 1e-6 && off(conductor.electrodes[0].charge, 500 * e0 / 0.1) < 1e-6, conductor.electrodes);

  const charged = await solve("electro-body-charge", slabMesh(0.2, 40), { A: 1, B: 1 }, [electrode("X0", 0), electrode("XL", 0), ["bodyCharge", "A", { value: 1e-6 }]]);
  // ρ in the first half between grounded plates: three quarters of the image charge sits on the nearer one.
  add("a body charge keeps its total and splits 3 : 1 between grounded plates", off(charged.freeCharge, 1e-7) < 1e-6 && off(charged.electrodes[0].charge, -0.75e-7) < 0.01, { free: charged.freeCharge, plates: charged.electrodes });

  const face = await solve("electro-face-charge", slab, { A: 1, B: 1 }, [electrode("X0", 0), ["surfaceCharge", "XL", { value: 1e-9 }]]);
  add("a face charge gives the field σ/ε₀", off(face.maxField.value, 1e-9 / e0) < 1e-6 && off(face.electrodes[0].charge, -1e-9) < 1e-6 && face.capacitances.length === 0, { field: face.maxField.value });

  let refusal = "";
  try {
    await solve("electro-touching", slab, { A: 1, B: 1 }, [electrode("X0", 0), electrode("A", 5), electrode("XL", 0)]);
  } catch (e) {
    refusal = e instanceof Error ? e.message : String(e);
  }
  add("electrodes that touch at different voltages are refused by name", /"X0" and "A" touch each other/.test(refusal), { refusal: refusal.split("\n").filter((l) => /touch/.test(l)).pop() });
  const cube = await solve("electro-hexahedron", hexPlateMesh(1, 1, 1).text.replace(/$/, `\n${smp("Low", [1, 2, 3, 4])}\n${smp("High", [5, 6, 7, 8])}`), { Parts: 1 }, [electrode("Low", 0), electrode("High", 1)]);
  add("a hexahedron is cut into tetrahedra and gives ε₀A/d", off(cube.capacitances[0].value, e0) < 1e-6, { value: cube.capacitances[0].value });
  return checks;
}

/** A straight round wire along z with parts Wire, Bottom (z = 0), Top and Side. */
function wireMesh(radius, length, rings, layers) {
  const points = [[0, 0]], faces = [];
  const first = (r) => 1 + 3 * r * (r - 1);
  for (let r = 1; r <= rings; r++) for (let i = 0; i < 6 * r; i++) {
    const a = (2 * Math.PI * i) / (6 * r);
    points.push([(radius * r * Math.cos(a)) / rings, (radius * r * Math.sin(a)) / rings]);
  }
  const at = (r, i) => (r === 0 ? 0 : first(r) + (i % (6 * r)));
  for (let r = 1; r <= rings; r++) for (let s = 0; s < 6; s++) for (let i = 0; i < r; i++) {
    faces.push([at(r, s * r + i), at(r, s * r + i + 1), at(r - 1, s * (r - 1) + i)]);
    if (i < r - 1) faces.push([at(r, s * r + i + 1), at(r - 1, s * (r - 1) + i + 1), at(r - 1, s * (r - 1) + i)]);
  }
  const m = points.length;
  const mesh = extrude(Array.from({ length: layers + 1 }, (_, l) => points.map(([x, y]) => [x, y, (length * l) / layers])), faces);
  const sides = [];
  for (let l = 0; l < layers; l++) for (let i = 0; i < 6 * rings; i++) {
    const [a, b, c, d] = [at(rings, i), at(rings, i + 1)].flatMap((p) => [p + l * m, p + (l + 1) * m]);
    sides.push(...(at(rings, i) < at(rings, i + 1) ? [[a, c, d], [a, d, b]] : [[a, c, b], [c, d, b]]));
  }
  const area = 3 * rings * radius ** 2 * Math.sin((2 * Math.PI) / (6 * rings));
  const text = meshText(mesh, [
    "Begin Conditions SurfaceCondition3D3N", ...sides.map((f, i) => `${i + 1} 0 ${f.map((k) => k + 1).join(" ")}`), "End Conditions",
    smp("Wire", upTo(mesh.nodes.length), upTo(mesh.elements.length)), smp("Bottom", upTo(m)), smp("Top", upTo(m, layers * m)),
    ["Begin SubModelPart Side", "Begin SubModelPartNodes", ...new Set(sides.flat().map((k) => k + 1)), "End SubModelPartNodes", "Begin SubModelPartConditions", ...upTo(sides.length), "End SubModelPartConditions", "End SubModelPart"].join("\n"),
  ]);
  return { text, area, perimeter: 12 * rings * radius * Math.sin(Math.PI / (6 * rings)) };
}

async function verify135(run) {
  const { checks, add } = passChecks();
  const { jouleHeating } = out("problemtype/builtins/jouleHeating.js");
  const { defaultCaseState } = out("problemtype/api.js");
  const { JOULE_RESULTS, jouleResistance, parseJoule } = out("problemtype/jouleHeating.js");
  const steel = { DENSITY: 7850, CONDUCTIVITY: 16, SPECIFIC_HEAT: 490, ELECTRICAL_CONDUCTIVITY: 1.45e6 };
  const solve = async (label, mesh, problem, materials, assignments) => {
    const state = defaultCaseState(jouleHeating.decl);
    Object.assign(state.values.problem, problem);
    state.assignments = [...Object.keys(materials).map((p) => ["parts", p, {}]), ...assignments].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    state.materials = Object.entries(materials).map(([smpPath, values]) => ({ smpPath, lawId: "thermal", values }));
    const { dir } = await run(label, mesh, state);
    return { dir, ...parseJoule(fs.readFileSync(path.join(dir, JOULE_RESULTS), "utf8")) };
  };
  const refusal = async (...args) => {
    try {
      await solve(...args);
      return "";
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
  const off = (value, exact) => Math.abs(value / exact - 1);
  const volt = (part, voltage) => ["terminal", part, { drive: "voltage", voltage }];
  const amp = (part, current) => ["terminal", part, { drive: "current", current }];
  const start = (part, value = 300) => ["initialTemperature", part, { value }];
  const temperatures = async (dir) => nodalField((await readVtkFrames(dir)).at(-1).model, "TEMPERATURE").values;

  // The insulated wire of FreeCAD's Joule heating example: 2387324 A/m² for 50 s gives 351.09 K.
  const wire = wireMesh(0.002, 0.06, 4, 30);
  const density = 2387324;
  const rise = (density ** 2 / steel.ELECTRICAL_CONDUCTIVITY) * 50 / (steel.DENSITY * steel.SPECIFIC_HEAT);
  const heated = await solve("joule-wire", wire.text, { timeStep: 5, endTime: 50 }, { Wire: steel }, [start("Wire"), volt("Bottom", 0), amp("Top", density * wire.area)]);
  const T = await temperatures(heated.dir);
  add("an insulated wire warms by J²t/(σρc), FreeCAD's 351.09 K after 50 s", off(rise, 51.09) < 1e-3 && T.every((v) => Math.abs(v - 300 - rise) < 0.01), { exact: 300 + rise, min: Math.min(...T), max: Math.max(...T) });
  const R = 0.06 / (steel.ELECTRICAL_CONDUCTIVITY * wire.area);
  add("the resistance is L/(σA), the heat V·I, and the energy heat times time", off(jouleResistance(heated), R) < 1e-6 && off(heated.power, heated.terminals[1].voltage * heated.terminals[1].current) < 1e-9 && off(heated.energy, heated.power * 50) < 1e-9, { resistance: jouleResistance(heated), R, power: heated.power });
  const frame = (await readVtkFrames(heated.dir)).at(-1).model;
  const names = [...new Set(frame.fields.map((f) => f.variable))].sort((a, b) => a.localeCompare(b));
  add("results carry electrical names", ["CURRENT_DENSITY", "ELECTRIC_POTENTIAL", "JOULE_HEAT", "TEMPERATURE"].every((n) => names.includes(n)) && !names.some((n) => /GRADIENT|PROJECTED|NODAL_AREA/.test(n)), { names });

  // Steady, ends held at 300 K: the middle is σV²/(8k) warmer, whatever the length.
  const volts = 0.02, middle = (steel.ELECTRICAL_CONDUCTIVITY * volts ** 2) / (8 * steel.CONDUCTIVITY);
  const ends = [["temperature", "Bottom", { value: 300 }], ["temperature", "Top", { value: 300 }], volt("Bottom", 0), volt("Top", volts)];
  const held = await solve("joule-held", wire.text, { solverType: "stationary" }, { Wire: steel }, ends);
  add("a wire with cooled ends is σV²/8k warmer in the middle", off(held.maxTemperature.value - 300, middle) < 0.01 && Math.abs(held.maxTemperature.at[2] - 0.03) < 0.0021, { exact: middle, found: held.maxTemperature });

  // Cooled sides and a resistance that grows with temperature: lumped balance h·S·θ = I²R(1+αθ).
  const copper = { DENSITY: 8960, CONDUCTIVITY: 390, SPECIFIC_HEAT: 385, ELECTRICAL_CONDUCTIVITY: 5.8e7, RESISTANCE_TEMPERATURE_COEFFICIENT: 0.0039 };
  const h = 20, I = 60, Rc = 0.06 / (copper.ELECTRICAL_CONDUCTIVITY * wire.area), hS = h * wire.perimeter * 0.06;
  const cooled = ["thermalFace", "Side", { ambientTemperature: 293.15, addConvection: true, convectionCoefficient: h }];
  const lumped = (I ** 2 * Rc) / (hS - 0.0039 * I ** 2 * Rc);
  const warm = await solve("joule-feedback", wire.text, { solverType: "stationary" }, { Wire: copper }, [cooled, volt("Bottom", 0), amp("Top", I)]);
  add("a resistance that grows with temperature settles at the lumped balance", off(warm.maxTemperature.value - 293.15, lumped) < 0.005, { exact: lumped, found: warm.maxTemperature.value - 293.15, constant: (I ** 2 * Rc) / hS });
  // Fixed voltage, where more temperature means less heat.
  const U = 0.01, a = 0.0039 * hS, theta = (-hS + Math.sqrt(hS ** 2 + (4 * a * U ** 2) / Rc)) / (2 * a);
  const limited = await solve("joule-fixed-voltage", wire.text, { solverType: "stationary" }, { Wire: copper }, [cooled, volt("Bottom", 0), volt("Top", U)]);
  add("at a fixed voltage the same wire limits its own heat", off(limited.maxTemperature.value - 293.15, theta) < 0.005, { exact: theta, found: limited.maxTemperature.value - 293.15 });
  const runaway = await refusal("joule-runaway", wire.text, { solverType: "stationary" }, { Wire: copper }, [cooled, volt("Bottom", 0), amp("Top", 400)]);
  add("a current no cooling can balance is refused with the reason", /carry away|without limit/.test(runaway), { runaway: runaway.split("\n").filter((l) => /NoResult/.test(l)).pop() });

  // Two conductors in series, the second in an insulating half, and a source that varies in time.
  const slab = slabMesh(0.2, 4), lead = { DENSITY: 1, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1, ELECTRICAL_CONDUCTIVITY: 2 };
  const series = await solve("joule-series", slab, { timeStep: 0.125, endTime: 1 }, { A: lead, B: { ...lead, ELECTRICAL_CONDUCTIVITY: 6 } }, [start("A"), start("B"), volt("X0", "2*t"), volt("XL", 0)]);
  const Rs = 0.1 / 2 + 0.1 / 6;
  add("two conductors in series share the voltage, and the energy of a rising one is ∫V²/R", off(jouleResistance(series), Rs) < 1e-6 && off(series.power, 4 / Rs) < 1e-6 && off(series.energy, (4 / 3 / Rs) * (1 + 0.5 * 0.125 ** 2)) < 1e-6, { resistance: jouleResistance(series), Rs, energy: series.energy });
  const square = ["Begin Properties 0", "End Properties", "Begin Nodes", "1 0 0 0", "2 1 0 0", "3 1 1 0", "4 0 1 0", "End Nodes",
    "Begin Elements Element2D4N", "1 0 1 2 3 4", "End Elements", smp("Plate", upTo(4), [1]), smp("Left", [1, 4]), smp("Right", [2, 3])].join("\n");
  const plate = await solve("joule-2d", square, { solverType: "stationary" }, { Plate: lead }, [["temperature", "Left", { value: 300 }], amp("Left", 3), volt("Right", 0)]);
  add("a 2D plate gives resistance and heat per metre of depth", plate.perDepth && off(jouleResistance(plate), 0.5) < 1e-6 && off(plate.power, 4.5) < 1e-6, { resistance: jouleResistance(plate), power: plate.power });
  const apart = ["Begin Properties 0", "End Properties", "Begin Nodes", "1 0 0 0", "2 1 0 0", "3 1 1 0", "4 0 1 0", "5 2 0 0", "6 3 0 0", "7 3 1 0", "8 2 1 0", "End Nodes",
    "Begin Elements Element2D4N", "1 0 1 2 3 4", "2 0 5 6 7 8", "End Elements", smp("Plates", upTo(8), [1, 2]), smp("Left", [1, 4]), smp("Right", [6, 7])].join("\n");
  const open = await refusal("joule-gap", apart, { solverType: "stationary" }, { Plates: lead }, [["temperature", "Plates", { value: 300 }], volt("Left", 1), volt("Right", 0)]);
  add("an open circuit is refused by name", /No current can flow through the terminal "Left"/.test(open), {});
  const half = await refusal("joule-insulator", slab, {}, { A: lead, B: { ...lead, ELECTRICAL_CONDUCTIVITY: 0 } }, [start("A"), start("B"), volt("X0", 1), volt("XL", 0)]);
  add("a terminal on an insulator is refused by name", /"XL" does not touch a conducting body/.test(half), {});
  return checks;
}

/**
 * A 1 × 0.5 × 0.5 bar per named part along x, of n × m × m hexahedra each. Has the face
 * parts X0 and XL, the nodes of the lateral faces of each part ("ASides") and one part of quadrilaterals per
 * interface, e.g. "A_B".
 */
function layeredBar(names, n, m) {
  const nx = n * names.length, id = (i, j, k) => (i * (m + 1) + j) * (m + 1) + k + 1;
  const nodes = [], elements = names.map(() => []), sides = names.map(() => new Set());
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= m; j++) for (let k = 0; k <= m; k++) {
    nodes.push([i / n, (0.5 * j) / m, (0.5 * k) / m]);
    if (j % m === 0 || k % m === 0) for (const p of [Math.ceil(i / n) - 1, Math.floor(i / n)]) sides[p]?.add(id(i, j, k));
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < m; j++) for (let k = 0; k < m; k++)
    elements[Math.floor(i / n)].push([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([a, b, c]) => id(i + a, j + b, k + c)));
  const layer = (i) => Array.from({ length: (m + 1) ** 2 }, (_, q) => id(i, Math.floor(q / (m + 1)), q % (m + 1)));
  const quads = names.slice(1).map((_, p) => {
    const out = [];
    for (let j = 0; j < m; j++) for (let k = 0; k < m; k++) out.push([[0, 0], [1, 0], [1, 1], [0, 1]].map(([b, c]) => id((p + 1) * n, j + b, k + c)));
    return out;
  });
  let e = 0, q = 0;
  return [
    "Begin Properties 0", "End Properties", "Begin Nodes", ...nodes.map((p, i) => `${i + 1} ${p.join(" ")}`), "End Nodes",
    "Begin Elements Element3D8N", ...elements.flat().map((c, i) => `${i + 1} 0 ${c.join(" ")}`), "End Elements",
    ...(quads.length ? ["Begin Conditions SurfaceCondition3D4N", ...quads.flat().map((c, i) => `${i + 1} 0 ${c.join(" ")}`), "End Conditions"] : []),
    ...names.map((name, p) => smp(name, [...new Set(elements[p].flat())], elements[p].map(() => ++e))),
    ...quads.map((cs, p) => ["Begin SubModelPart " + names[p] + "_" + names[p + 1], "Begin SubModelPartNodes", ...layer((p + 1) * n), "End SubModelPartNodes", "Begin SubModelPartConditions", ...cs.map(() => ++q), "End SubModelPartConditions", "End SubModelPart"].join("\n")),
    smp("X0", layer(0)), smp("XL", layer(nx)), ...names.map((name, p) => smp(`${name}Sides`, [...sides[p]])),
  ].join("\n");
}

/** The largest difference to steady conduction through 1 m layers in series between 300 and 400 K, over the last result files. */
async function seriesError(dir, conductivities) {
  const flux = 100 / conductivities.reduce((sum, k) => sum + 1 / k, 0);
  const exact = (x) => conductivities.reduce((T, k, i) => T + (flux / k) * Math.min(1, Math.max(0, x - i)), 300);
  const steps = vtkSteps(dir), last = Math.max(...steps.map((s) => s.step));
  let error = 0, nodes = 0;
  for (const { file } of steps.filter((s) => s.step === last)) {
    const model = await readVtkFile(path.join(dir, "vtk_output", file));
    const T = nodalField(model, "TEMPERATURE"), at = nodeCoords(model);
    T?.ids.forEach((id, i) => {
      nodes += 1;
      error = Math.max(error, Math.abs(T.values[i] - exact(at.get(id)[0])));
    });
  }
  if (nodes === 0) throw new Error("no temperatures were written");
  return error;
}

async function verify160(run) {
  const { checks, add } = passChecks();
  const { conjugateHeatTransfer } = out("problemtype/builtins/conjugateHeatTransfer.js");
  const { buoyancy } = out("problemtype/builtins/buoyancy.js");
  const { defaultCaseState } = out("problemtype/api.js");
  const thermal = (CONDUCTIVITY) => ({ DENSITY: 1, CONDUCTIVITY, SPECIFIC_HEAT: 1 });
  const fluid = (CONDUCTIVITY) => ({ DENSITY: 1, DYNAMIC_VISCOSITY: 1, CONDUCTIVITY, SPECIFIC_HEAT: 1 });
  const assign = (state, rows) => (state.assignments = rows.map(([conditionId, smpPath, values = {}]) => ({ conditionId, smpPath, values })));
  const measure = async (label, mesh, state, conductivities) => {
    try {
      return await seriesError((await run(label, mesh, state)).dir, conductivities);
    } catch (e) {
      return e instanceof Error ? e.message.slice(0, 300) : String(e);
    }
  };
  const good = (value, limit) => typeof value === "number" && value < limit;

  const structure = (parts, conductivities) => {
    const state = twoWayState();
    assign(state, [
      ...parts.flatMap((p) => [["s_parts", p], ["t_parts", p]]),
      ["s_displacement", "X0", { value: [0, 0, 0], constrained: [true, true, true] }],
      ["t_temperature", "X0", { value: 300 }], ["t_temperature", "XL", { value: 400 }],
    ]);
    const [solid, heat] = state.materials;
    state.materials = parts.flatMap((smpPath, i) => [{ ...solid, smpPath }, { ...heat, smpPath, values: thermal(conductivities[i]) }]);
    return state;
  };
  const one = await measure("160-structure-hexahedra", layeredBar(["A"], 6, 4), structure(["A"], [5]), [5]);
  add("thermo-mechanical: a steady hexahedral mesh conducts correctly", good(one, 0.01), { maxError: one });
  const two = await measure("160-structure-layers", layeredBar(["A", "B"], 3, 2), structure(["A", "B"], [50, 1]), [50, 1]);
  add("thermo-mechanical: two layers of 50 : 1 follow the exact profile", good(two, 0.01), { maxError: two });

  // One side of the interface is held at a temperature; the other must follow.
  const held = structure(["A", "B"], [50, 1]);
  held.assignments = held.assignments.filter((a) => a.conditionId !== "t_temperature").concat(["ASides", "XL"].map((smpPath) => ({ conditionId: "t_temperature", smpPath, values: { value: 350 } })));
  const heldRun = await run("160-structure-held", layeredBar(["A", "B"], 3, 2), held);
  const heldT = nodalField((await readVtkFrames(heldRun.dir)).at(-1).model, "TEMPERATURE").values;
  add("thermo-mechanical: a temperature fixed up to an interface holds on both sides", heldT.every((v) => Math.abs(v - 350) < 1e-3), { min: Math.min(...heldT), max: Math.max(...heldT) });

  const still = (decl, extra) => {
    const state = defaultCaseState(decl);
    Object.assign(state.values.problem, { timeStep: 0.1, endTime: 4, gravityVector: [0, 0, 0] }, extra);
    return state;
  };
  const cavity = still(buoyancy.decl);
  const noSlip = buoyancy.decl.conditions.find((c) => /noSlip/i.test(c.id)).id;
  assign(cavity, [["parts", "A"], [noSlip, "X0"], [noSlip, "XL"], [noSlip, "ASides"], ["t_initialTemperature", "A", { value: 300 }], ["t_temperature", "X0", { value: 300 }], ["t_temperature", "XL", { value: 400 }]]);
  cavity.materials = [{ smpPath: "A", lawId: buoyancy.decl.materialLaws[0].id, values: fluid(1) }];
  const fluidOnly = await measure("160-buoyancy-hexahedra", layeredBar(["A"], 4, 3), cavity, [1]);
  add("buoyancy: still fluid on hexahedra conducts correctly", good(fluidOnly, 0.05), { maxError: fluidOnly });

  const coupled = still(conjugateHeatTransfer.decl, { timeStep: 0.25, endTime: 15, chtMaxIteration: 50, chtTolerance: 1e-8 });
  assign(coupled, [
    ["parts", "F"], [noSlip, "X0"], [noSlip, "F_A"], [noSlip, "FSides"], ["t_initialTemperature", "F", { value: 300 }], ["t_temperature", "X0", { value: 300 }], ["fluidThermalInterface", "F_A"],
    ["s_parts", "A"], ["s_parts", "B"], ["s_initialTemperature", "A", { value: 300 }], ["s_initialTemperature", "B", { value: 300 }], ["s_temperature", "XL", { value: 400 }], ["solidThermalInterface", "F_A"],
  ]);
  const laws = conjugateHeatTransfer.decl.materialLaws, solidLaw = laws.find((l) => l.domain === "solid").id;
  coupled.materials = [{ smpPath: "F", lawId: laws.find((l) => l.domain === "fluid").id, values: fluid(1) }, { smpPath: "A", lawId: solidLaw, values: thermal(50) }, { smpPath: "B", lawId: solidLaw, values: thermal(1) }];
  const wall = await measure("160-conjugate-layers", layeredBar(["F", "A", "B"], 3, 2), coupled, [1, 50, 1]);
  add("conjugate heat transfer: a two-material wall beside still fluid follows the exact profile", good(wall, 0.2), { maxError: wall });
  return checks;
}

/**
 * Hexahedra and quadrilaterals refined in one place. Thermal runs cut them into
 * simplices, so the ties must follow the cut (simplexCaseMesh.ts).
 */
/** A block of n x n x n hexahedra with the parts Body (all of it), Skin (its boundary) and X0 (the faces of one side). */
function heatBlock(n, size) {
  const id = (i, j, k) => 1 + i + (n + 1) * (j + (n + 1) * k), nodes = [], cells = [], faces = [];
  for (let k = 0; k <= n; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) nodes.push([i, j, k].map((v) => (v * size) / n));
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const low = [id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k)];
    cells.push([...low, ...low.map((v) => v + (n + 1) ** 2)]);
    if (i === 0) faces.push([id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k)]);
  }
  const rows = (kind, name, list) => `Begin ${kind} ${name}\n${list.map((c, i) => `${i + 1} 0 ${c.join(" ")}`).join("\n")}\nEnd ${kind}`;
  const on = (pick) => nodes.flatMap((x, i) => (pick(x) ? [i + 1] : []));
  const smp = (name, ids) => [`Begin SubModelPart ${name}`, ...Object.entries(ids).map(([kind, list]) => `Begin SubModelPart${kind}\n${list.join("\n")}\nEnd SubModelPart${kind}`), "End SubModelPart"].join("\n");
  const mesh = ["Begin Properties 0\nEnd Properties\nBegin Nodes", ...nodes.map((x, i) => `${i + 1} ${x.join(" ")}`), "End Nodes", rows("Elements", "Element3D8N", cells), rows("Conditions", "SurfaceCondition3D4N", faces),
    smp("Body", { Nodes: on(() => true), Elements: cells.map((_, i) => i + 1) }), smp("Skin", { Nodes: on((x) => x.some((v) => v === 0 || v === size)) }), smp("X0", { Nodes: on((x) => x[0] === 0), Conditions: faces.map((_, i) => i + 1) }), ""].join("\n");
  return { mesh, nodes };
}

async function verifyBalance(run) {
  const { checks, add } = passChecks();
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js"), { defaultCaseState } = out("problemtype/api.js");
  const { mesh } = heatBlock(12, 1);
  const solve = async (name, problem, rows, conductivity = 50) => {
    const s = defaultCaseState(convectionDiffusion.decl);
    Object.assign(s.values.problem, { timeStep: 60, endTime: 120, ...problem });
    s.assignments = [["parts", "Body", {}], ["initialTemperature", "Body", { value: 300 }], ...rows].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Body", lawId: "thermal", values: { DENSITY: 7850, CONDUCTIVITY: conductivity, SPECIFIC_HEAT: 500 } }];
    try {
      const { dir } = await run(`balance-${name}`, mesh, s);
      return { dir };
    } catch (e) {
      return { stopped: /The linear solver did not solve this step[^\n]*/.exec(e.message)?.[0], message: e.message.slice(0, 200) };
    }
  };
  const sloped = [["temperature", "Skin", { value: "300+100*x" }]];
  for (const linearSolver of ["cg", "bicgstab"]) {
    const few = await solve(`${linearSolver}-few`, { solverType: "stationary", linearSolver, linearMaxIteration: 5 }, sloped);
    add(`${linearSolver} with 5 iterations stops with the reason`, /of the heat is left over/.test(few.stopped ?? ""), few);
    const enough = await solve(`${linearSolver}-enough`, { solverType: "stationary", linearSolver, linearMaxIteration: 500 }, sloped);
    add(`${linearSolver} with enough iterations ends`, enough.dir !== undefined, enough);
  }
  const healthy = {
    "one side cooled by air, nothing held": [["thermalFace", "X0", { ambientTemperature: 350, addConvection: true, convectionCoefficient: 10 }]],
    "heated inside, nothing held": [["heatFlux", "Body", { value: 1e4 }]],
    "an even temperature": [["temperature", "Skin", { value: 300 }]],
    "a jump to an even temperature": [["temperature", "Skin", { value: 400 }]],
    "nothing at all": [],
  };
  for (const [name, rows] of Object.entries(healthy)) {
    for (const solverType of ["stationary", "transient"]) {
      if (solverType === "stationary" && !rows.some(([id]) => id === "temperature" || id === "thermalFace")) continue;
      for (const linearSolver of ["automatic", "cg"]) {
        const ended = await solve(`${name}-${solverType}-${linearSolver}`, { solverType, linearSolver, linearMaxIteration: 1000, endTime: solverType === "transient" ? 600 : 60 }, rows, linearSolver === "cg" ? 50 : 0.5);
        add(`${name}, ${solverType}, ${linearSolver}: ends`, ended.dir !== undefined, ended);
      }
    }
  }
  // An electrostatic run must not leave a result behind that looks sound.
  const { electrostatics } = out("problemtype/builtins/electrostatics.js"), { ELECTROSTATICS_RESULTS } = out("problemtype/electrostatics.js");
  for (const linearMaxIteration of [5, 500]) {
    const s = defaultCaseState(electrostatics.decl);
    Object.assign(s.values.problem, { linearSolver: "cg", linearMaxIteration });
    s.assignments = [["parts", "Body", {}], ["electrode", "X0", { voltage: 10 }], ["bodyCharge", "Body", { value: 1e-9 }]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Body", lawId: "dielectric", values: { RELATIVE_PERMITTIVITY: 2 } }];
    let message = "";
    try { await run(`balance-electrostatics-${linearMaxIteration}`, mesh, s); } catch (e) { message = /The linear solver did not solve this step[^\n]*/.exec(e.message)?.[0] ?? e.message.slice(0, 300); }
    const folder = fs.readdirSync(run.root).filter((d) => d.endsWith(`balance-electrostatics-${linearMaxIteration}`)).at(-1);
    const file = JSON.parse(fs.readFileSync(path.join(run.root, folder, ELECTROSTATICS_RESULTS), "utf8"));
    add(`electrostatics with ${linearMaxIteration} iterations ${linearMaxIteration > 5 ? "ends" : "stops without a result"}`, linearMaxIteration > 5 ? message === "" && file.status === "ok" : /of the charge is left over/.test(message) && file.status !== "ok", { message, status: file.status });
  }
  return checks;
}

async function verifySteps(run) {
  const { checks, add } = passChecks();
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js"), { thermoMechanical } = out("problemtype/builtins/thermoMechanical.js");
  const { defaultCaseState } = out("problemtype/api.js"), { heatStepNotes } = out("problemtype/heatSteps.js"), { parseMdpa } = out("parser/mdpaParser.js");
  // 4 m wide, with a linear temperature set on its boundary.
  const { mesh, nodes } = heatBlock(16, 4);
  const exact = (x) => 300 + 10 * x[0] - 4 * x[1] + 7 * x[2];
  const error = async (name, problem, decl = convectionDiffusion.decl, p = "") => {
    const s = defaultCaseState(decl);
    const { timeStep, endTime, ...scheme } = problem;
    Object.assign(s.values.problem, { timeStep, endTime });
    Object.assign(s.values[p ? "thermal" : "problem"], { [`${p}solverType`]: "transient", ...scheme });
    s.assignments = [[`${p}parts`, "Body", {}], [`${p}initialTemperature`, "Body", { value: 300 }], [`${p}temperature`, "Skin", { value: "300+10*x-4*y+7*z" }]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Body", lawId: `${p}thermal`, values: { DENSITY: 1, CONDUCTIVITY: 1, SPECIFIC_HEAT: 1 } }];
    if (p) {
      s.assignments.push({ conditionId: "s_parts", smpPath: "Body", values: {} }, { conditionId: "s_displacement", smpPath: "Skin", values: { value: [0, 0, 0], constrained: true } });
      s.materials.push({ smpPath: "Body", lawId: "s_thermal_elastic_3d", values: { DENSITY: 1, YOUNG_MODULUS: 1e6, POISSON_RATIO: 0.3, THERMAL_EXPANSION_COEFFICIENT: 0 } });
    }
    s.output = { ...s.output, controlType: "step", interval: Math.round(problem.endTime / problem.timeStep), nodalVariables: ["TEMPERATURE"] };
    const { dir } = await run(`steps-${name}`, mesh, s);
    const folder = ["vtk_output", "vtk_output/thermal"].find((f) => vtkSteps(dir, f).length > 0) ?? fs.readdirSync(dir).find((f) => vtkSteps(dir, f).length > 0);
    const T = nodalField((await readVtkFrames(dir, folder)).at(-1).model, "TEMPERATURE");
    // By node, because the output of a coupled case holds the deformed positions.
    return { error: Math.max(...Array.from(T.ids, (v, i) => Math.abs(T.values[i] - exact(nodes[v - 1])))), notes: heatStepNotes(parseMdpa(mesh), { ...s.values.problem, ...s.values.thermal }, s.materials), solved: parseProject(dir).solver_settings.thermal_solver_settings?.solver_type };
  };
  const long = { timeStep: 1, endTime: 100 }, damped = { timeScheme: "backward_euler" };
  const swinging = await error("crank-nicolson", long);
  const proposed = Number(/at most ([\d.e+-]+) s/.exec(swinging.notes[0] ?? "")?.[1]);
  add("100 steps of 1 s with Crank-Nicolson still swing, and the case says so", swinging.error > 0.01 && proposed > 0, swinging);
  const still = await error("backward-euler", { ...long, ...damped });
  add("with backward Euler the linear temperature is exact", still.error < 1e-6 && still.notes.length === 0, still);
  const shorter = await error("proposed-step", { timeStep: 100 / Math.ceil(100 / proposed), endTime: 100 });
  add("with the step the case proposes Crank-Nicolson ends there too", shorter.error < 1e-3 && shorter.notes.length === 0, { proposed, ...shorter });
  const coupled = await error("thermo-mechanical", { timeStep: 1, endTime: 20, t_timeScheme: "backward_euler" }, thermoMechanical.decl, "t_");
  add("a thermo-mechanical case takes the same setting", coupled.solved === "transient" && coupled.error < 1e-6 && coupled.notes.length === 0, coupled);
  return checks;
}

async function verifyHanging(run) {
  const { checks, add } = passChecks();
  const { refineModel } = out("parser/refineMesh.js"), { parseMdpa } = out("parser/mdpaParser.js"), { writeMdpa } = out("parser/writers/mdpaWriter.js");
  const { convectionDiffusion } = out("problemtype/builtins/convectionDiffusion.js"), { thermoMechanical } = out("problemtype/builtins/thermoMechanical.js");
  const { defaultCaseState } = out("problemtype/api.js");
  /** Splits the cells inside each box in turn. */
  const refine = async (text, boxes) => {
    let model = parseMdpa(text), hanging = 0;
    for (const [lo, hi] of boxes) {
      const at = new Map(Array.from(model.nodeIds, (id, i) => [id, 3 * i])), cells = model.blocks.find((b) => b.kind === "Elements"), ids = [];
      for (let c = 0; c < cells.count; c++) {
        const corners = Array.from(cells.connectivity.subarray(c * cells.stride, (c + 1) * cells.stride), (id) => at.get(id));
        if (corners.every((o) => [0, 1, 2].every((k) => model.coords[o + k] > lo[k] - 1e-9 && model.coords[o + k] < hi[k] + 1e-9))) ids.push(cells.entityIds[c]);
      }
      ({ model, hangingNodes: hanging = 0 } = await refineModel(model, { select: { by: "ids", kind: "Elements", ids } }));
    }
    if (boxes.length > 0 && hanging === 0) throw new Error("the mesh has no hanging nodes");
    return { text: writeMdpa(model), hanging };
  };
  /** A 4 x 4 (x 4) block with its whole boundary as one part. */
  const block = (dim) => {
    const n = 4, id = (i, j, k) => 1 + i + (n + 1) * (j + (n + 1) * k), nodes = [], cells = [], levels = dim === 3 ? n : 0;
    for (let k = 0; k <= levels; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) nodes.push([i, j, k]);
    for (let k = 0; k < Math.max(1, levels); k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const low = [id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k)];
      cells.push(dim === 3 ? [...low, ...low.map((v) => v + (n + 1) ** 2)] : low);
    }
    const on = (pick) => nodes.flatMap((x, i) => (pick(x) ? [i + 1] : []));
    return ["Begin Properties 0", "End Properties", "Begin Nodes", ...nodes.map((x, i) => `${i + 1} ${x.join(" ")}`), "End Nodes", `Begin Elements ${dim === 3 ? "Element3D8N" : "Element2D4N"}`, ...cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`), "End Elements",
      smp("Body", on(() => true), cells.map((_, i) => i + 1)), smp("Skin", on((x) => x.slice(0, dim).some((v) => v === 0 || v === n))), smp("X0", on((x) => x[0] === 0)), smp("XL", on((x) => x[0] === n))].join("\n");
  };
  const heat = (problem, rows, materials) => {
    const state = defaultCaseState(convectionDiffusion.decl);
    Object.assign(state.values.problem, { solverType: "stationary", timeStep: 1, endTime: 1, ...problem });
    state.assignments = rows.map(([conditionId, smpPath, values = {}]) => ({ conditionId, smpPath, values }));
    state.materials = materials.map(([smpPath, CONDUCTIVITY]) => ({ smpPath, lawId: "thermal", values: { DENSITY: 1, CONDUCTIVITY, SPECIFIC_HEAT: 1 } }));
    return state;
  };
  const corner = (dim, a, b) => [Array(3).fill(a), dim === 3 ? Array(3).fill(b) : [b, b, 0]].map((v) => (dim === 3 ? v : [v[0], v[1], 0]));
  for (const dim of [3, 2]) {
    const exact = (x) => 300 + 10 * x[0] - 4 * x[1] + (dim === 3 ? 7 * x[2] : 0), want = `300+10*x-4*y${dim === 3 ? "+7*z" : ""}`;
    for (const [where, boxes] of Object.entries({ "one corner": [corner(dim, 0, 1)], "two levels": [corner(dim, 1, 3), corner(dim, 1, 2)] })) {
      const mesh = await refine(block(dim), boxes);
      // Kratos steps with theta = 0.5, which rings for hundreds of steps when they are long for the smallest cell.
      for (const [solverType, problem, limit] of [["stationary", {}, 1e-6], ["transient", { timeStep: 0.05, endTime: 10 }, 1e-3]]) {
        const { dir } = await run(`hanging-${dim}d-${where}-${solverType}`, mesh.text, heat({ solverType, ...problem }, [["parts", "Body"], ["initialTemperature", "Body", { value: 300 }], ["temperature", "Skin", { value: want }]], [["Body", 1]]));
        const model = (await readVtkFrames(dir)).at(-1).model, T = nodalField(model, "TEMPERATURE"), at = nodeCoords(model);
        const error = Math.max(...Array.from(T.ids, (id, i) => Math.abs(T.values[i] - exact(at.get(id)))));
        add(`${dim === 3 ? "hexahedra" : "quadrilaterals"}, ${where}, ${solverType}: a linear temperature is exact with ${mesh.hanging} hanging nodes`, error < limit, { error, cells: model.blocks.find((b) => b.kind === "Elements")?.count });
      }
    }
  }
  // Two materials: a node hanging between them is doubled, and both copies follow the same corners.
  for (const [where, box] of Object.entries({ "on the conductor": [[0.5, 0, 0], [1, 0.25, 0.25]], "on the insulator": [[1, 0, 0], [1.5, 0.25, 0.25]], "on both sides": [[0.5, 0, 0], [1.5, 0.25, 0.25]] })) {
    const mesh = await refine(layeredBar(["A", "B"], 2, 2), [box]);
    const { dir } = await run(`hanging-layers-${where}`, mesh.text, heat({ computeReactions: true }, [["parts", "A"], ["parts", "B"], ["temperature", "X0", { value: 300 }], ["temperature", "XL", { value: 400 }]], [["A", 50], ["B", 1]]));
    const error = await seriesError(dir, [50, 1]);
    add(`two layers of 50 : 1 refined ${where} follow the exact profile`, error < 1e-4, { error, hanging: mesh.hanging });
  }
  // The heat through a wall, read at a face with hanging nodes on it.
  const wall = await refine(layeredBar(["A"], 4, 4), [[[0, 0, 0], [0.25, 0.25, 0.25]]]);
  const state = heat({ computeReactions: true }, [["parts", "A"], ["temperature", "X0", { value: 300 }], ["temperature", "XL", { value: 400 }]], [["A", 5]]);
  state.output.nodalVariables = ["TEMPERATURE", "REACTION_FLUX"];
  const walled = (await readVtkFrames((await run("hanging-wall", wall.text, state)).dir)).at(-1).model, flux = nodalField(walled, "REACTION_FLUX"), place = nodeCoords(walled);
  const through = (x) => Array.from(flux.ids).reduce((sum, id, i) => sum + (Math.abs(place.get(id)[0] - x) < 1e-9 ? flux.values[i] : 0), 0), q = (5 * 100 * 0.25) / 1;
  add("the heat through both faces of a wall is k·A·ΔT/L, also on the face with hanging nodes", Math.abs(Math.abs(through(0)) - q) < 1e-4 * q && Math.abs(Math.abs(through(1)) - q) < 1e-4 * q, { x0: through(0), xL: through(1), want: q });

  let message = "";
  const coupled = defaultCaseState(thermoMechanical.decl);
  coupled.assignments = [["s_parts", "A"], ["t_parts", "A"]].map(([conditionId, smpPath]) => ({ conditionId, smpPath, values: {} }));
  try { await run("hanging-refused", wall.text, coupled); } catch (e) { message = e.message; }
  add("a coupled case is refused with hanging nodes", /hanging node/.test(message) && /no case files were written/.test(message), { message: message.slice(0, 300) });
  return checks;
}

async function main() {
  const argv = process.argv.slice(2);
  let opts;
  try {
    opts = args(argv);
  } catch (e) {
    console.error(String(e.message));
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(usage());
    return;
  }
  if (opts.list) {
    for (const it of ITEMS) console.log(`${it.id}\t${it.describe}`);
    return;
  }
  const wanted = opts.items ? String(opts.items).split(",").map((x) => x.trim()).filter(Boolean) : ITEMS.map((it) => it.id);
  const unknown = wanted.filter((id) => !ITEMS.some((it) => it.id === id));
  if (unknown.length > 0) {
    console.error(`unknown items: ${unknown.join(", ")}`);
    process.exitCode = 2;
    return;
  }
  const root = opts.outDir ? path.resolve(opts.outDir) : fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "verify-thermal-"));
  fs.mkdirSync(root, { recursive: true });
  const python = opts.python || "python3";
  const { probeKratosApplications } = out("problemtype/kratosAppProbe.js");
  const { computeKratosEnv } = out("problemtype/kratosEnv.js");
  const envDelta = computeKratosEnv({ platform: process.platform, installPath: opts.install ?? "", extraEnv: {}, base: {} });
  let probe = { missing: [], unavailable: undefined };
  const requiredApps = ["StructuralMechanicsApplication", "ConvectionDiffusionApplication", "LinearSolversApplication", "ConstitutiveLawsApplication"];
  try {
    probe = await probeKratosApplications({ python, envDelta, applications: requiredApps, cwd: root, timeoutMs: 60000 });
  } catch (e) {
    probe = { missing: [], unavailable: String(e.message ?? e) };
  }
  if (probe.missing.includes("KratosMultiphysics") || probe.unavailable || requiredApps.some((app) => probe.missing.includes(app))) {
    console.log(JSON.stringify({ status: "environment-error", python, probe }, null, 2));
    console.error(
      probe.unavailable
        ? `cannot probe Kratos (${probe.unavailable}); pass --python/--install for a Python with KratosMultiphysics, StructuralMechanicsApplication, ConvectionDiffusionApplication, LinearSolversApplication and ConstitutiveLawsApplication.`
        : `Kratos installation lacks ${probe.missing.join(", ")}; pass --python/--install with those applications.`
    );
    process.exitCode = 2;
    return;
  }
  const runners = { "57": verify57, "58": verify58, "68": verify68, "108": verify108, "109": verify109, "128": verify128, "135": verify135, "160": verify160, hanging: verifyHanging, steps: verifySteps, balance: verifyBalance };
  const run = makeRunner({ ...opts, python }, root);
  const results = [];
  for (const id of wanted) {
    try {
      const checks = await runners[id](run);
      const passed = checks.every((c) => c.pass);
      results.push({ item: id, status: passed ? "pass" : "fail", checks });
      console.log(`${id}: ${passed ? "PASS" : "FAIL"} (${checks.filter((c) => c.pass).length}/${checks.length} checks)`);
    } catch (e) {
      results.push({ item: id, status: "fail", error: e instanceof Error ? e.message : String(e), checks: [] });
      console.log(`${id}: FAIL — ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  writeFile(path.join(root, "verify-thermal.json"), JSON.stringify({ python, install: opts.install, probe, results }, null, 2) + "\n");
  console.log(`report: ${path.join(root, "verify-thermal.json")}`);
  process.exitCode = results.some((r) => r.status === "fail") ? 1 : 0;
}

await main();
