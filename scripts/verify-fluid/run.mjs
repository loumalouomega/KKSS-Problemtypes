#!/usr/bin/env node
// Verification harness for the fluid problemtypes (former roadmap item 20, delivered 2026-10-17): one small case per fluid formulation
// family through the existing Run path (`caseRun`: generate + spawn + status),
// reporting pass/fail/skip per family. Skips cleanly when the Kratos
// installation lacks an application the family needs.
//
// Usage:
//   node scripts/verify-fluid/run.mjs --list
//   node scripts/verify-fluid/run.mjs [--python /usr/bin/python3] [--install ~/src/Kratos/bin/Release]
//       [--timeout 120] [--keep] [--out /tmp/verify-fluid] [--family fluid-monolithic,...]
//
// Environment: KRATOS_PYTHON and KRATOS_INSTALL override the flags.
// Exit codes: 0 = every family passed or skipped, 1 = a family failed,
//   2 = environment error (no Kratos at all, bad flags).
//
// The same harness also covers (former roadmap item 21, delivered 2026-10-20): the three RANS models on the wizard's
// body-fitted sphere (first row in the logarithmic layer, y+ read back and compared
// with the report's), periodic pairs for the core Fluid process and the exact nodal
// RANS one (the pairing is checked on the result, not only accepted), and the stop
// behavior (`case_run` then `case_stop`: the cooperative sentinel rung, `cancelled`
// status, partial outputs and log readable). They run with the other families.
//
// Each family uses a tiny hand-built mesh (a few tetrahedra, all parts the
// case needs, DISTANCE included so the embedded and two-fluids families
// generate) and a short run (a handful of steps). These are smoke cases: they
// prove the generated ProjectParameters, materials and driver the extension
// writes are accepted by the solver and run to completion — not physics
// benchmarks. The wind-tunnel sphere family additionally proves the tunnel
// mesh the wizard builds reads in the solver with its named parts.
//
// Five groups do compare with an exact answer: `hexahedra-*` (a channel: speed,
// pressure and wall force), `edges-*` (the same where boundaries meet, with the
// force on the wall or on a structure), `slip-*` (a bend with one wall without
// friction), `shallow-water` (`shallowWater.mjs`) and `formulas` (the same value in Kratos as in the form). `balance`
// cuts linear solvers off and expects the run to stop.

import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkShallowWater, stepOf } from "./shallowWater.mjs";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = (p) => require(path.join(ROOT, "out", p));

const { probeKratosApplications } = out("problemtype/kratosAppProbe.js");
const { describeMissingApplications } = out("problemtype/applications.js");
const { defaultCaseState } = out("problemtype/api.js");
const { serializeCase } = out("problemtype/caseFile.js");
const { caseRun, caseStatus, caseStop } = out("mcp/caseTools.js");
const { latestResultFile } = out("problemtype/runCore.js");
const { parseMeshFile } = out("parser/meshFileParser.js");
const { fluid } = out("problemtype/builtins/fluid.js");
const { embeddedFluid } = out("problemtype/builtins/embeddedFluid.js");
const { twoFluids } = out("problemtype/builtins/twoFluids.js");
const { rans } = out("problemtype/builtins/rans.js");

const PASS = "pass";
const FAIL = "fail";
const SKIP = "skip";
// A run that fails with the signature of a documented upstream Kratos bug: reported, not a failure of this repository.
const KNOWN = "known-upstream-bug";

// A 2-tetra box, 1 x 1 x 1, with volume/skin parts. The DISTANCE field is
// appended only for the families whose solver reads it (embedded, two
// fluids): the plain Fluid solver refuses unknown nodal variables.
const MESH_BASE = `Begin Properties 0
End Properties
Begin Nodes
1 0.0 0.0 0.0
2 0.0 0.0 1.0
3 0.0 1.0 0.0
4 0.0 1.0 1.0
5 1.0 0.0 0.0
6 1.0 0.0 1.0
7 1.0 1.0 0.0
8 1.0 1.0 1.0
9 2.0 0.0 0.0
10 2.0 0.0 1.0
11 2.0 1.0 0.0
12 2.0 1.0 1.0
End Nodes
Begin Elements Element3D4N
1 0 1 5 7 8
2 0 1 6 5 8
3 0 1 7 3 8
4 0 1 3 4 8
5 0 1 2 6 8
6 0 1 4 2 8
7 0 5 9 11 12
8 0 5 10 9 12
9 0 5 11 7 12
10 0 5 7 8 12
11 0 5 6 10 12
12 0 5 8 6 12
End Elements
Begin Conditions SurfaceCondition3D3N
1 0 1 5 7
2 0 1 6 5
3 0 1 7 3
4 0 7 3 8
5 0 1 3 4
6 0 3 4 8
7 0 1 2 6
8 0 2 6 8
9 0 1 4 2
10 0 4 2 8
11 0 5 9 11
12 0 9 11 12
13 0 5 10 9
14 0 10 9 12
15 0 5 11 7
16 0 11 7 12
17 0 7 8 12
18 0 5 6 10
19 0 6 10 12
20 0 8 6 12
End Conditions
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
10
11
12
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
9
10
11
12
End SubModelPartElements
End SubModelPart
Begin SubModelPart Inlet
Begin SubModelPartNodes
1
2
3
4
End SubModelPartNodes
Begin SubModelPartConditions
5
9
End SubModelPartConditions
End SubModelPart
Begin SubModelPart Outlet
Begin SubModelPartNodes
9
10
11
12
End SubModelPartNodes
Begin SubModelPartConditions
12
14
End SubModelPartConditions
End SubModelPart
Begin SubModelPart Walls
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
10
11
12
End SubModelPartNodes
Begin SubModelPartConditions
1
2
3
4
6
7
8
10
11
13
15
16
17
18
19
20
End SubModelPartConditions
End SubModelPart
`;
const MESH = MESH_BASE;
const MESH_DISTANCE = MESH_BASE + `Begin NodalData DISTANCE
1 0 -0.4
2 0 -0.4
3 0 -0.4
4 0 -0.4
5 0 -0.4
6 0 -0.4
7 0 -0.4
8 0 -0.4
9 0 0.4
10 0 0.4
11 0 0.4
12 0 0.4
End NodalData
`;


// --- reading a case's results back through the extension's own reader -------------------------

/** The newest result file of a case, parsed by the same reader the preview uses. */
async function readLatest(caseDir, { excludeNewest = false } = {}) {
  const dir = path.join(caseDir, "vtk_output");
  if (!fs.existsSync(dir)) return undefined;
  const latest = latestResultFile(fs.readdirSync(dir), { excludeNewest });
  if (!latest) return undefined;
  return { fileName: latest.fileName, model: await parseMeshFile(path.join(dir, latest.fileName)) };
}

const nodalField = (model, variable) => model.fields.find((f) => f.variable === variable && f.kind === "Nodal");

/** Share and mean of the positive values of a scalar (the y+ is 0 off the wall). */
function wallStats(model, variable) {
  const f = model.fields.find((x) => x.variable === variable);
  if (!f) return undefined;
  const v = Array.from(f.values).filter((x) => Number.isFinite(x) && x > 0);
  if (v.length === 0) return { count: 0, mean: NaN, inLog: 0 };
  return { count: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, inLog: v.filter((x) => x >= 30 && x <= 300).length / v.length };
}

/**
 * Largest difference between each node on y = 0 and its partner on y = 1 (same x and z),
 * relative to max(1, |value|), for the given nodal variables. A periodic pair holds the same
 * value on both sides, so this is the check that the pairing really constrained the solve.
 */
function periodicMismatch(model, variables) {
  const c = model.coords;
  const n = model.nodeIds.length;
  const key = (i) => `${c[3 * i].toFixed(6)}|${c[3 * i + 2].toFixed(6)}`;
  const top = new Map();
  for (let i = 0; i < n; i++) if (Math.abs(c[3 * i + 1] - 1) < 1e-6) top.set(key(i), i);
  const worst = {};
  let pairs = 0;
  for (const name of variables) {
    const f = nodalField(model, name);
    if (!f) throw new Error(`the result has no ${name}`);
    const row = new Map(Array.from(f.ids, (id, i) => [id, i]));
    let worstHere = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(c[3 * i + 1]) > 1e-6) continue;
      const j = top.get(key(i));
      if (j === undefined) throw new Error(`node at (${key(i)}) has no partner on y = 1`);
      if (name === variables[0]) pairs++;
      const a = row.get(model.nodeIds[i]);
      const b = row.get(model.nodeIds[j]);
      for (let k = 0; k < f.components; k++) {
        const va = f.values[a * f.components + k];
        const vb = f.values[b * f.components + k];
        worstHere = Math.max(worstHere, Math.abs(va - vb) / Math.max(1, Math.abs(va), Math.abs(vb)));
      }
    }
    worst[name] = worstHere;
  }
  return { pairs, worst };
}

/**
 * MESH_BASE with the side walls split into the periodic pair (YMin and YMax, the y = 0 and y = 1
 * faces) and Walls (the z faces only). Inlet and Outlet are rebuilt the same way, from the
 * facets' own coordinates, so the pairing needs no hand-kept id lists.
 *
 * Condition ids matter to the RANS periodic path: its formulation numbers the periodic conditions
 * it creates k+1 .. k+m (k = the conditions of the skin parts, m = the slave nodes) and the process
 * has already added m root conditions after the largest id, so an id in that range collides
 * ("a condition with the same Id already exists"). `gap` numbers the skin facets 1..k and puts the
 * pair's own facets far above, which leaves that range free; without it the ids are contiguous 1..N.
 */
function periodicMeshText({ gap = true } = {}) {
  const nodeBlock = MESH_BASE.slice(MESH_BASE.indexOf("Begin Nodes"), MESH_BASE.indexOf("End Nodes"));
  const xyz = new Map();
  for (const line of nodeBlock.split("\n")) {
    const t = line.trim().split(/\s+/);
    if (t.length === 4 && /^\d+$/.test(t[0])) xyz.set(Number(t[0]), t.slice(1).map(Number));
  }
  const condStart = MESH_BASE.indexOf("Begin Conditions");
  const condBlock = MESH_BASE.slice(MESH_BASE.indexOf("\n", condStart), MESH_BASE.indexOf("End Conditions"));
  const parts = { Inlet: [], Outlet: [], Walls: [], YMin: [], YMax: [] };
  for (const line of condBlock.split("\n")) {
    const t = line.trim().split(/\s+/).map(Number);
    if (t.length !== 5 || t.some((x) => !Number.isFinite(x))) continue;
    const [, , ...ns] = t;
    const pts = ns.map((nid) => xyz.get(nid));
    const flat = (axis, v) => pts.every((q) => Math.abs(q[axis] - v) < 1e-9);
    const cond = { ns };
    if (flat(0, 0)) parts.Inlet.push(cond);
    else if (flat(0, 2)) parts.Outlet.push(cond);
    else if (flat(1, 0)) parts.YMin.push(cond);
    else if (flat(1, 1)) parts.YMax.push(cond);
    else if (flat(2, 0) || flat(2, 1)) parts.Walls.push(cond);
    else throw new Error("a facet lies on no box face");
  }
  // Skin facets first (1..k), then the pair's facets: contiguous, or a gap of 1000 above the skin.
  let next = 1;
  for (const name of ["Inlet", "Outlet", "Walls"]) for (const c of parts[name]) c.id = next++;
  next = gap ? 1001 : next;
  for (const name of ["YMin", "YMax"]) for (const c of parts[name]) c.id = next++;
  const head = MESH_BASE.slice(0, condStart);
  const middle = MESH_BASE.slice(MESH_BASE.indexOf("Begin SubModelPart Parts"), MESH_BASE.indexOf("Begin SubModelPart Inlet"));
  let out = `${head}Begin Conditions SurfaceCondition3D3N\n`;
  for (const name of Object.keys(parts)) for (const c of parts[name]) out += `${c.id} 0 ${c.ns.join(" ")}\n`;
  out += `End Conditions\n${middle}`;
  for (const [name, conds] of Object.entries(parts)) {
    const nodes = [...new Set(conds.flatMap((c) => c.ns))].sort((x, y) => x - y);
    out += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.join("\n")}\nEnd SubModelPartNodes\n`;
    out += `Begin SubModelPartConditions\n${conds.map((c) => c.id).join("\n")}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  }
  return out;
}

const FLUID_MATS = [{ smpPath: "Parts", lawId: "newtonian_3d", values: {} }];

/** Short run: a few small steps, adaptive stepping off. */
function shortTime(state) {
  Object.assign(state.values.problem, {
    timeStepMode: "fixed",
    timeStep: 0.01,
    startTime: 0,
    endTime: 0.03,
  });
  return state;
}

function fluidState(problem = {}, extraAssignments = []) {
  const s = defaultCaseState(fluid.decl);
  shortTime(s);
  Object.assign(s.values.problem, problem);
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1, direction: "x" } },
    { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
    { conditionId: "noSlip", smpPath: "Walls", values: {} },
    { conditionId: "flowForces", smpPath: "Walls", values: { referencePoint: [0, 0, 0], writeMoments: false } },
    {
      conditionId: "aerodynamicCoefficients", smpPath: "Walls",
      values: { referenceArea: 1, referenceChord: 1, dynamicPressure: 0.6, referencePoint: [0, 0, 0] },
    },
    { conditionId: "pressureCoefficient", smpPath: "Walls", values: {} },
    { conditionId: "yPlus", smpPath: "Walls", values: {} },
    ...extraAssignments,
  ];
  s.materials = FLUID_MATS;
  return s;
}


// --- half a channel of hexahedra -------------------------------------------------------------
// A wall at y = 0, a plane of symmetry at y = 1 and slip at the sides. The exact flow is
// u = 2y - y², with a pressure drop of 2 μ per metre and a wall force of 2 μ per square metre.
// Kratos leaves the flow free to spread behind the outlet, so the last 0.75 m are left out.
// Options: turned by `tilt`, cut into tetrahedra of order 1 or 2, a DISTANCE at every node, the
// sides apart from the top (`split`), and a plate of its own under the wall (`plate`).
const CHANNEL = { length: 2, width: 0.5, cells: [8, 16, 2], viscosity: 1, from: 0.25, to: 1.25 };
// With `deep`, the top of the outlet lies 1 m under the surface of a fluid of 1 kg/m³.
const GRAVITY = 9.81;

function channelMeshText({ tilt = 0, tetrahedra = 0, distance, split = false, plate = false, oneWall = plate } = {}) {
  const [nx, ny, nz] = CHANNEL.cells;
  const id = (i, j, k) => 1 + i + (nx + 1) * (j + (ny + 1) * k);
  const turn = ([n, x, y, z]) => [n, x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), z];
  const nodes = [];
  const cells = [];
  const plateCells = [];
  const faces = { Inlet: [], Outlet: [], Wall: [], ...(plate ? { PlateTop: [], PlateBottom: [] } : {}), ...(oneWall ? {} : { WallEnds: [] }), Slip: [], ...(split ? { Side: [] } : {}) };
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push([id(i, j, k), (i / nx) * CHANNEL.length, j / ny, (k / nz) * CHANNEL.width]);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = [id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1)];
    cells.push(c);
    const face = (name, at) => faces[name].push(at.map((n) => c[n]));
    if (i === 0) face("Inlet", [0, 4, 7, 3]);
    if (i === nx - 1) face("Outlet", [1, 2, 6, 5]);
    const x = ((i + 0.5) / nx) * CHANNEL.length;
    if (j === 0) face(oneWall || (x > CHANNEL.from && x < CHANNEL.to) ? "Wall" : "WallEnds", [0, 1, 5, 4]);
    if (j === ny - 1) face("Slip", [3, 7, 6, 2]);
    if (k === 0) face(split ? "Side" : "Slip", [0, 3, 2, 1]);
    if (k === nz - 1) face(split ? "Side" : "Slip", [4, 5, 6, 7]);
  }
  if (plate) {
    const first = nodes.length;
    const at = (i, j, k) => first + 1 + i + (nx + 1) * (j + 3 * k);
    for (let k = 0; k <= nz; k++) for (let j = 0; j <= 2; j++) for (let i = 0; i <= nx; i++) nodes.push([at(i, j, k), (i / nx) * CHANNEL.length, 0.1 * (j - 2), (k / nz) * CHANNEL.width]);
    for (let k = 0; k < nz; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < nx; i++) {
      const c = [at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k), at(i, j, k + 1), at(i + 1, j, k + 1), at(i + 1, j + 1, k + 1), at(i, j + 1, k + 1)];
      plateCells.push(c);
      if (j === 0) faces.PlateBottom.push([0, 1, 5, 4].map((n) => c[n]));
      if (j === 1) faces.PlateTop.push([3, 7, 6, 2].map((n) => c[n]));
    }
  }
  const rows = (list) => list.join("\n");
  let next = 0;
  let [cell, side] = ["Element3D8N", "SurfaceCondition3D4N"];
  if (tetrahedra > 0) {
    // Six tetrahedra per cell around its long diagonal; those of order 2 have a node in the middle of every edge.
    [cell, side] = tetrahedra === 1 ? ["Element3D4N", "SurfaceCondition3D3N"] : ["Element3D10N", "SurfaceCondition3D6N"];
    const middles = new Map();
    const middle = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!middles.has(key)) {
        const [p, q] = [nodes[a - 1], nodes[b - 1]];
        nodes.push([nodes.length + 1, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, (p[3] + q[3]) / 2]);
        middles.set(key, nodes.length);
      }
      return middles.get(key);
    };
    const edges = (at, pairs) => (tetrahedra === 1 ? at : [...at, ...pairs.map(([i, j]) => middle(at[i], at[j]))]);
    const inSix = (list) => list.splice(0, list.length, ...list.flatMap((c) => [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]].map((t) => edges(t.map((i) => c[i]), [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]]))));
    inSix(cells);
    inSix(plateCells);
    // A face is cut along the diagonal that its two tetrahedra use, which joins its lowest and highest node.
    const cut = (face) => {
      const low = face.indexOf(Math.min(...face));
      const [a, b, c, d] = [0, 1, 2, 3].map((i) => face[(low + i) % 4]);
      return [[a, b, c], [a, c, d]].map((t) => edges(t, [[0, 1], [1, 2], [2, 0]]));
    };
    for (const name of Object.keys(faces)) faces[name] = faces[name].flatMap(cut);
  }
  const conditions = [];
  const body = (name, list, first) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${rows([...new Set(list.flat())].sort((a, b) => a - b))}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${rows(list.map((_, i) => first + i))}\nEnd SubModelPartElements\nEnd SubModelPart`;
  const parts = [body("Parts", cells, 1), ...(plate ? [body("Plate", plateCells, cells.length + 1)] : [])];
  for (const [name, list] of Object.entries(faces)) {
    const ids = list.map((face) => {
      conditions.push(`${++next} 0 ${face.join(" ")}`);
      return next;
    });
    parts.push(`Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${rows([...new Set(list.flat())].sort((a, b) => a - b))}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${rows(ids)}\nEnd SubModelPartConditions\nEnd SubModelPart`);
  }
  const level = distance === undefined ? "" : `Begin NodalData DISTANCE\n${rows(nodes.map((n) => `${n[0]} 0 ${distance}`))}\nEnd NodalData\n`;
  return `Begin Properties 0\nEnd Properties\nBegin Nodes\n${rows(nodes.map((n) => turn(n).join(" ")))}\nEnd Nodes\nBegin Elements ${cell}\n${rows([...cells, ...plateCells].map((c, i) => `${i + 1} 0 ${c.join(" ")}`))}\nEnd Elements\nBegin Conditions ${side}\n${rows(conditions)}\nEnd Conditions\n${level}${parts.join("\n")}\n`;
}

function channelState({ decl = fluid.decl, problem = {}, outlet = 0, force = true, tilt = 0, split = false, held = false, deep = false, phases = false }) {
  const s = defaultCaseState(decl);
  Object.assign(s.values.problem, { timeStepMode: "fixed", timeStep: 0.5, startTime: 0, endTime: 5, relVelTol: 1e-6, relPresTol: 1e-6, ...(deep ? { gravityValue: GRAVITY, gravityDirection: [0, -1, 0] } : {}), ...problem });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    ...(held
      ? [["Slip", 1], ["Side", 2]].map(([smpPath, axis]) => ({ conditionId: "velocityConstraints", smpPath, values: { value: [0, 0, 0], constrained: [0, 1, 2].map((i) => i === axis) } }))
      : ["Slip", ...(split ? ["Side"] : [])].map((smpPath) => ({ conditionId: "slip", smpPath, values: {} }))),
    { conditionId: "outlet", smpPath: "Outlet", values: { value: outlet, hydrostatic: deep, hTop: deep ? 1 : 0 } },
    { conditionId: "inlet", smpPath: "Inlet", values: tilt ? { modulus: `2*(${Math.cos(tilt)}*y-${Math.sin(tilt)}*x)-(${Math.cos(tilt)}*y-${Math.sin(tilt)}*x)^2`, direction: "automatic_inwards_normal" } : { modulus: "2*y-y*y", direction: "x" } },
    { conditionId: "noSlip", smpPath: "Wall", values: {} },
    { conditionId: "noSlip", smpPath: "WallEnds", values: {} },
    ...(force ? [{ conditionId: "flowForces", smpPath: "Wall", values: { referencePoint: [0, 0, 0], writeMoments: false } }] : []),
  ];
  s.materials = (phases ? ["phase_1_3d", "phase_2_3d"] : ["newtonian_3d"]).map((lawId) => ({ smpPath: "Parts", lawId, values: { DENSITY: 1, DYNAMIC_VISCOSITY: CHANNEL.viscosity } }));
  s.output = { ...s.output, controlType: "step", interval: 1 };
  return s;
}

/** The force in the last row of the force file of a run. */
function wallForce(caseDir) {
  const found = [];
  for (const entry of fs.readdirSync(caseDir, { recursive: true })) if (/drag|forces/i.test(path.basename(String(entry))) && String(entry).endsWith(".dat")) found.push(String(entry));
  if (found.length !== 1) throw new Error(`expected one force file, found ${found.join(", ") || "none"}`);
  const rows = fs.readFileSync(path.join(caseDir, found[0]), "utf8").trim().split("\n").filter((line) => !line.startsWith("#"));
  return rows[rows.length - 1].trim().split(/\s+/).slice(1, 4).map(Number);
}

async function checkChannel({ keeps, outlet = 0, force = true, tilt = 0, deep = false }, { caseDir }) {
  const used = JSON.parse(fs.readFileSync(path.join(caseDir, "ProjectParameters.json"), "utf8")).solver_settings.model_import_settings.input_filename;
  const text = fs.readFileSync(path.join(caseDir, `${used}.mdpa`), "utf8");
  const kept = /Begin Elements \w+3D8N/.test(text);
  if (kept !== keeps) throw new Error(`the case mesh ${kept ? "keeps its hexahedra" : "is cut"}`);
  const { model } = await readLatest(caseDir);
  const { from, to, viscosity, width, cells } = CHANNEL;
  const velocity = valuesById(nodalField(model, "VELOCITY"));
  const pressure = valuesById(nodalField(model, "PRESSURE"));
  const back = (x, y) => [x * Math.cos(tilt) + y * Math.sin(tilt), y * Math.cos(tilt) - x * Math.sin(tilt)];
  let speedError = 0;
  const at = { [from]: [], [to]: [] };
  for (let i = 0; i < model.nodeIds.length; i++) {
    const [x, y] = back(model.coords[3 * i], model.coords[3 * i + 1]);
    if (x > to + 1e-5) continue;
    const [vx, vy, w] = velocity.get(model.nodeIds[i]);
    const [u, v] = back(vx, vy);
    speedError = Math.max(speedError, Math.abs(u - (2 * y - y * y)), Math.abs(v), Math.abs(w));
    for (const end of [from, to]) if (Math.abs(x - end) < 1e-5) at[end].push(pressure.get(model.nodeIds[i])[0] - (deep ? GRAVITY * (2 - y) : 0));
  }
  const gradient = (mean(at[from]) - mean(at[to])) / (to - from);
  // The level of the pressure, which a wrong outlet moves by several Pa without touching the gradient.
  // The flow that spreads behind the outlet lowers it by 0.2 Pa, or 0.4 Pa with FIC.
  const level = mean(at[to]) - outlet - 2 * viscosity * (CHANNEL.length - to);
  const problems = [];
  if (!(speedError <= 0.03)) problems.push("speed");
  if (!(Math.abs(level) <= 0.5)) problems.push("pressure");
  if (!(Math.abs(gradient / (2 * viscosity) - 1) <= 0.025)) problems.push("pressure gradient");
  let found = `largest speed error ${speedError.toFixed(4)} m/s, pressure gradient ${gradient.toFixed(4)} of ${2 * viscosity} Pa/m, level ${level.toFixed(2)} Pa off`;
  if (force) {
    // The force is summed at the nodes, so the part reaches half a cell past its own edges.
    const exact = 2 * viscosity * width * (to - from + 2 / cells[0]);
    const [fx, fy] = wallForce(caseDir);
    const [along, across] = back(fx, fy);
    found += `, wall force ${along.toFixed(4)} of ${exact} N, across ${across.toFixed(4)}`;
    if (!(Math.abs(along / exact - 1) <= 0.03)) problems.push("wall force");
  }
  if (problems.length > 0) throw new Error(`${problems.join(" and ")} out of tolerance: ${found}`);
  return `${found}, outlet at ${outlet} Pa`;
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const valuesById = (f) => new Map(Array.from(f.ids, (id, i) => [id, Array.from(f.values.subarray(i * f.components, (i + 1) * f.components))]));

// --- a bend with a wall without friction -----------------------------------------------------
// A quarter of a ring, r from 1 to 2, driven around by pressure. One wall holds the fluid and the
// other lets it slip, so the shear there is zero: u = C r ln r + A r + B / r, with the pressure
// falling by 2 μ |C| per radian. The inlet is the exact profile, written with ln.
const BEND = { rings: 16, steps: 38, viscosity: 1 };

function bendProfile(slip) {
  const B = slip === "inner" ? -0.5 : -2;
  const A = slip === "inner" ? 2 * Math.log(2) / 2 - B / 4 : -B;
  const u = (r) => -r * Math.log(r) + A * r + B / r;
  const top = Math.max(...Array.from({ length: 51 }, (_, k) => Math.abs(u(1 + k / 50)))) * Math.sign(u(1.5));
  return { C: -1 / top, A: A / top, B: B / top, u: (r) => u(r) / top };
}

function bendMeshText(slip) {
  const { rings: n, steps: m } = BEND;
  const id = (i, j) => 1 + i + (n + 1) * j;
  const rows = (list) => list.join("\n");
  const nodes = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) nodes.push(`${id(i, j)} ${(1 + i / n) * Math.cos((Math.PI / 2) * (j / m))} ${(1 + i / n) * Math.sin((Math.PI / 2) * (j / m))} 0`);
  const cells = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
    cells.push(...((i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]));
  }
  const along = (count, edge) => Array.from({ length: count }, (_, k) => edge(k));
  const outer = along(m, (j) => [id(n, j), id(n, j + 1)]);
  const inner = along(m, (j) => [id(0, j + 1), id(0, j)]);
  const sides = {
    Inlet: along(n, (i) => [id(i, 0), id(i + 1, 0)]),
    Outlet: along(n, (i) => [id(i + 1, m), id(i, m)]),
    Wall: slip === "inner" ? outer : inner,
    Slip: slip === "inner" ? inner : outer,
  };
  let next = 0;
  const conditions = [];
  const parts = [`Begin SubModelPart Parts\nBegin SubModelPartNodes\n${rows(nodes.map((_, i) => i + 1))}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${rows(cells.map((_, i) => i + 1))}\nEnd SubModelPartElements\nEnd SubModelPart`];
  for (const [name, edges] of Object.entries(sides)) {
    const ids = edges.map((e) => (conditions.push(`${++next} 0 ${e.join(" ")}`), next));
    parts.push(`Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${rows([...new Set(edges.flat())].sort((a, b) => a - b))}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${rows(ids)}\nEnd SubModelPartConditions\nEnd SubModelPart`);
  }
  return `Begin Properties 0\nEnd Properties\nBegin Nodes\n${rows(nodes)}\nEnd Nodes\nBegin Elements Element2D3N\n${rows(cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`))}\nEnd Elements\nBegin Conditions LineCondition2D2N\n${rows(conditions)}\nEnd Conditions\n${parts.join("\n")}\n`;
}

function bendState(slip) {
  const { C, A, B } = bendProfile(slip);
  const s = defaultCaseState(fluid.decl);
  Object.assign(s.values.problem, { timeStepMode: "fixed", timeStep: 0.5, startTime: 0, endTime: 5, relVelTol: 1e-6, relPresTol: 1e-6 });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "slip", smpPath: "Slip", values: {} },
    { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
    { conditionId: "inlet", smpPath: "Inlet", values: { modulus: `${C}*x*log(x) + ${A}*x + ${B}/x`, direction: "y" } },
    { conditionId: "noSlip", smpPath: "Wall", values: {} },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "newtonian_2d", values: { DENSITY: 1, DYNAMIC_VISCOSITY: BEND.viscosity } }];
  s.output = { ...s.output, controlType: "step", interval: 1 };
  return s;
}

async function checkBend(slip, { caseDir }) {
  const { model } = await readLatest(caseDir);
  const { C, u } = bendProfile(slip);
  const velocity = valuesById(nodalField(model, "VELOCITY"));
  const pressure = valuesById(nodalField(model, "PRESSURE"));
  let speedError = 0;
  const middle = [];
  for (let i = 0; i < model.nodeIds.length; i++) {
    const [x, y] = [model.coords[3 * i], model.coords[3 * i + 1]];
    const [r, angle] = [Math.hypot(x, y), Math.atan2(y, x)];
    if (angle < 0.2 || angle > 0.9) continue;
    const [vx, vy] = velocity.get(model.nodeIds[i]);
    speedError = Math.max(speedError, Math.abs((vy * x - vx * y) / r - u(r)), Math.abs((vx * x + vy * y) / r));
    if (Math.abs(r - 1.5) < 1e-5) middle.push([angle, pressure.get(model.nodeIds[i])[0]]);
  }
  middle.sort((a, b) => a[0] - b[0]);
  const [first, last] = [middle[0], middle[middle.length - 1]];
  const fall = (first[1] - last[1]) / (last[0] - first[0]);
  const exact = 2 * BEND.viscosity * Math.abs(C);
  const found = `largest speed error ${speedError.toFixed(4)} m/s, pressure falls by ${fall.toFixed(4)} of ${exact.toFixed(4)} Pa per radian`;
  if (speedError > 0.02 || Math.abs(fall / exact - 1) > 0.02) throw new Error(found);
  return found;
}

// --- a pipe ----------------------------------------------------------------------------------
// The axis is y = 0 and the wall y = 1: u = 1 - y², with a pressure drop of 4 μ per metre. The
// shear on the wall is 2 μ, and the force is the one on the whole circumference.
function pipeMeshText() {
  const [nx, ny] = [16, 16];
  const id = (i, j) => 1 + i + (nx + 1) * j;
  const rows = (list) => list.join("\n");
  const nodes = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push(`${id(i, j)} ${(i / nx) * CHANNEL.length} ${j / ny} 0`);
  const cells = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
    cells.push(...((i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]));
  }
  const along = (count, edge) => Array.from({ length: count }, (_, k) => edge(k));
  const middle = (i) => ((i + 0.5) / nx) * CHANNEL.length;
  const top = along(nx, (i) => i);
  const measured = (i) => middle(i) > CHANNEL.from && middle(i) < CHANNEL.to;
  const sides = {
    Inlet: along(ny, (j) => [id(0, j + 1), id(0, j)]),
    Outlet: along(ny, (j) => [id(nx, j), id(nx, j + 1)]),
    Axis: along(nx, (i) => [id(i, 0), id(i + 1, 0)]),
    Wall: top.filter(measured).map((i) => [id(i + 1, ny), id(i, ny)]),
    WallEnds: top.filter((i) => !measured(i)).map((i) => [id(i + 1, ny), id(i, ny)]),
  };
  let next = 0;
  const conditions = [];
  const parts = [`Begin SubModelPart Parts\nBegin SubModelPartNodes\n${rows(nodes.map((_, i) => i + 1))}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${rows(cells.map((_, i) => i + 1))}\nEnd SubModelPartElements\nEnd SubModelPart`];
  for (const [name, edges] of Object.entries(sides)) {
    const ids = edges.map((e) => (conditions.push(`${++next} 0 ${e.join(" ")}`), next));
    parts.push(`Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${rows([...new Set(edges.flat())].sort((a, b) => a - b))}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${rows(ids)}\nEnd SubModelPartConditions\nEnd SubModelPart`);
  }
  return `Begin Properties 0\nEnd Properties\nBegin Nodes\n${rows(nodes)}\nEnd Nodes\nBegin Elements Element2D3N\n${rows(cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`))}\nEnd Elements\nBegin Conditions LineCondition2D2N\n${rows(conditions)}\nEnd Conditions\n${parts.join("\n")}\n`;
}

function pipeState() {
  const s = channelState({ problem: { elementType: "axisymmetric" } });
  s.assignments.find((a) => a.conditionId === "slip").smpPath = "Axis";
  s.assignments.find((a) => a.conditionId === "inlet").values.modulus = "1-y*y";
  s.materials[0].lawId = "newtonian_2d";
  return s;
}

async function checkPipe({ caseDir }) {
  const { model } = await readLatest(caseDir);
  const velocity = valuesById(nodalField(model, "VELOCITY"));
  const pressure = valuesById(nodalField(model, "PRESSURE"));
  const { from, to, viscosity } = CHANNEL;
  let speedError = 0;
  const at = { [from]: [], [to]: [] };
  for (let i = 0; i < model.nodeIds.length; i++) {
    const [x, y] = [model.coords[3 * i], model.coords[3 * i + 1]];
    if (x > to + 1e-5) continue;
    const [u, v] = velocity.get(model.nodeIds[i]);
    speedError = Math.max(speedError, Math.abs(u - 1 + y * y), Math.abs(v));
    for (const end of [from, to]) if (Math.abs(x - end) < 1e-5) at[end].push(pressure.get(model.nodeIds[i])[0]);
  }
  const fall = (mean(at[from]) - mean(at[to])) / (to - from);
  // The part reaches half a cell past its own edges, as in the channel.
  const exact = 2 * viscosity * 2 * Math.PI * (to - from + 1 / 8);
  const [force] = wallForce(caseDir);
  const found = `largest speed error ${speedError.toFixed(4)} m/s, pressure falls by ${fall.toFixed(4)} of ${4 * viscosity} Pa/m, wall force ${force.toFixed(4)} of ${exact.toFixed(4)} N`;
  if (!(speedError <= 0.03 && Math.abs(fall / (4 * viscosity) - 1) <= 0.025 && Math.abs(force / exact - 1) <= 0.03)) throw new Error(found);
  return found;
}

// --- a plate under the channel ---------------------------------------------------------------
/** The load on the plate is the pressure on it, 20 Pa from the outlet and 2 μ per metre on top, over 1 m². */
async function checkPlate(python, root, tetrahedra = 1) {
  const { caseGenerate } = out("mcp/caseTools.js");
  const { fsi } = out("problemtype/builtins/fsi.js");
  const { cosim } = out("problemtype/builtins/cosim.js");
  const exact = 22;
  const loads = [];
  for (const [name, runtime, group, values, fluidValues = {}] of [
    ["FSI", fsi, "problem", { nlTol: 1e-6 }],
    ["FSI with Stokes", fsi, "problem", { nlTol: 1e-6 }, { f_strategy: "stokes" }],
    ["weak coupling", cosim, "coupling", { couplingType: "weak" }],
    ["strong coupling", cosim, "coupling", { couplingType: "strong", aleMesh: true }],
  ]) {
    const dir = path.join(root, name.replace(/\W+/g, "-")), meshPath = path.join(dir, "case.mdpa");
    fs.mkdirSync(dir);
    fs.writeFileSync(meshPath, channelMeshText({ tetrahedra, split: true, plate: true }));
    const s = defaultCaseState(runtime.decl);
    Object.assign(s.values[group], { startTime: 0, endTime: 5, ...values });
    Object.assign(s.values.fluid, { f_timeStepMode: "fixed", f_timeStep: 0.5, f_relVelTol: 1e-6, f_relPresTol: 1e-6, ...fluidValues });
    const on = (conditionId, smpPath, given = {}) => ({ conditionId, smpPath, values: given });
    const moves = runtime === fsi || values.aleMesh === true;
    s.assignments = [
      on("f_parts", "Parts"), on("f_slip", "Slip"), on("f_slip", "Side"), on("f_outlet", "Outlet", { value: 20, hydrostatic: false }), on("f_inlet", "Inlet", { modulus: "2*y-y*y", direction: "x" }), on("fluidInterface", "Wall"),
      ...(moves ? ["Inlet", "Outlet", "Slip", "Side"].map((side) => on("aleMeshBC", side)) : []),
      on("s_parts", "Plate"), on("s_displacement", "PlateBottom", { value: [0, 0, 0], constrained: true }), on("structureInterface", "PlateTop"),
    ];
    s.materials = [
      { smpPath: "Parts", lawId: "newtonian_3d", values: { DENSITY: 1, DYNAMIC_VISCOSITY: CHANNEL.viscosity } },
      { smpPath: "Plate", lawId: "linear_elastic_3d", values: { DENSITY: 1, YOUNG_MODULUS: 1e4, POISSON_RATIO: 0.3 } },
    ];
    s.output = { ...s.output, controlType: "step", interval: 1 };
    fs.writeFileSync(meshPath.replace(/\.mdpa$/, ".kratoscase.json"), serializeCase(s));
    const made = await caseGenerate({ meshPath, problemtype: runtime.decl.id });
    const driver = ["MainKratos.py", "MainKratosCoSim.py"].find((f) => fs.existsSync(path.join(dir, f)));
    if (!driver) throw new Error(`${name}: Generate wrote no case (${JSON.stringify(made).slice(0, 300)})`);
    const reply = spawnSync(python, [driver], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
    if (reply.status !== 0) throw new Error(`${name} stopped: ${`${reply.stdout}\n${reply.stderr}`.trim().split("\n").slice(-3).join(" ").slice(-400)}`);
    const results = fs.readdirSync(path.join(dir, "vtk_output")).filter((f) => /^Structure.*\.vtk$/.test(f));
    const last = results.sort((a, b) => stepOf(a) - stepOf(b)).pop();
    const model = await parseMeshFile(path.join(dir, "vtk_output", last));
    const reaction = valuesById(nodalField(model, "REACTION"));
    const load = Array.from(model.nodeIds).reduce((sum, n, i) => (model.coords[3 * i + 1] < -0.199 ? sum + reaction.get(n)[1] : sum), 0);
    loads.push([name, load]);
    if (!moves) continue;
    // The plate moves by half a millimetre, and the fluid has to end every step where the plate is.
    for (const file of results) {
      const plate = await parseMeshFile(path.join(dir, "vtk_output", file)), step = stepOf(file);
      const fluid = await parseMeshFile(path.join(dir, "vtk_output", fs.readdirSync(path.join(dir, "vtk_output")).find((f) => f.startsWith("Fluid") && f.endsWith(`_${step}.vtk`))));
      const motion = (model, field) => {
        const of = valuesById(nodalField(model, field));
        return new Map(Array.from(model.nodeIds, (n, i) => [[0, 1, 2].map((a) => model.coords[3 * i + a].toFixed(5)).join(), of.get(n)[1]]));
      };
      const solid = motion(plate, "DISPLACEMENT"), mesh = motion(fluid, "MESH_DISPLACEMENT");
      const shared = [...solid.keys()].filter((at) => mesh.has(at));
      const gap = Math.max(...shared.map((at) => Math.abs(solid.get(at) - mesh.get(at)))), moved = Math.max(...shared.map((at) => Math.abs(solid.get(at))));
      if (!(shared.length > 0 && moved > 0 && gap <= 0.01 * moved)) throw new Error(`${name}: in step ${step} the fluid ends ${((100 * gap) / moved).toFixed(1)} % away from the motion of the plate (${shared.length} shared nodes)`);
    }
  }
  const found = `${loads.map(([name, load]) => `${name} ${load.toFixed(3)}`).join(", ")} of ${exact} N`;
  if (!loads.every(([, load]) => Math.abs(load / exact - 1) <= 0.02)) throw new Error(found);
  return found;
}

// --- formulas --------------------------------------------------------------------------------
/** Each formula in Kratos, as Generate writes it, against the value the form's plot shows. */
function checkFormulas(python, root) {
  const { kratosFunctionPlan } = out("problemtype/caseExpressions.js");
  const { parseSizeExpr } = require(require.resolve("kkss-common/sizeExpr", { paths: [ROOT] }));
  const at = { x: 2.5, y: 0.7, z: -1.3, t: 4 };
  const typed = ["-x^2", "3-2*-x^2", "log(x)", "2^3^y", "min(x,1)", "max(x,y,t)", "clamp(z,-1,1)", "round(x+y)", "-(x-y)^2/2", "x%2", "1E-3*exp(-t)", "sin(2*pi*t)+cos(Y)", "log(x^2)^2", "-abs(z)^3", "2*x-y^2-z^2"];
  const rows = typed.map((text) => ({ text, sent: kratosFunctionPlan(text, undefined, new Map(), [0]).text, value: parseSizeExpr(text, ["x", "y", "z", "t"]).evaluate(at) }));
  const script = path.join(root, "formulas.py");
  fs.writeFileSync(script, "import json, sys\nimport KratosMultiphysics as KM\nprint('FORMULAS ' + json.dumps([KM.GenericFunctionUtility(f).CallFunction(*a, *a[:3]) for f, a in [(f, (2.5, 0.7, -1.3, 4.0)) for f in json.loads(sys.argv[1])]]))\n");
  const reply = spawnSync(python, [script, JSON.stringify(rows.map((r) => r.sent))], { encoding: "utf8" });
  const line = (reply.stdout ?? "").split("\n").find((l) => l.startsWith("FORMULAS "));
  if (!line) throw new Error(`Kratos refused a formula: ${(reply.stderr ?? "").slice(-400)}`);
  const values = JSON.parse(line.slice(9));
  const wrong = rows.filter((r, i) => Math.abs(values[i] - r.value) > 1e-9 * Math.max(1, Math.abs(r.value)));
  if (wrong.length > 0) throw new Error(wrong.map((r) => `${r.text} (sent as ${r.sent}) is ${r.value}, Kratos reads ${values[rows.indexOf(r)]}`).join("; "));
  return `${rows.length} formulas have the same value in Kratos as in the form`;
}
/** Runs the generated bend with a linear solver that solves it, and with one that stops early. */
async function checkBalance(python, root) {
  const { caseGenerate } = out("mcp/caseTools.js");
  const amgcl = (max_iteration) => ({ solver_type: "amgcl", max_iteration, tolerance: 1e-6 });
  const loose = { relVelTol: 1e-3, relPresTol: 1e-3 }, stokes = { strategy: "stokes" }, fractional = { strategy: "fractional_step" };
  const krylov = (linearSolver, linearMaxIteration) => ({ linearSolver, linearMaxIteration, preconditioner: "diagonal" });
  const left = /did not solve this step: at node \d+ a force of \S+ is left over/, lost = /no longer a number/;
  const runs = [
    ["as generated", loose],
    ["with tolerances of 5 %", { relVelTol: 0.05, relPresTol: 0.05 }],
    ["BiCGStab", { ...loose, ...krylov("bicgstab", 2000) }],
    ["Dynamic VMS", { ...loose, elementType: "dvms" }],
    ["FIC", { ...loose, elementType: "fic" }],
    ["orthogonal subscales", { ...loose, oss: true }],
    ["weakly compressible", { ...loose, elementType: "weakly_compressible", soundVelocity: 1000 }],
    ["steady scheme", { ...loose, timeScheme: "steady" }],
    ["Stokes", stokes],
    ["fractional step", fractional],
    ["gravity and an outlet under pressure", { ...loose, gravityValue: 9.81 }],
    ["two nonlinear iterations at most", { ...loose, maxIterations: 2 }],
    ["AMGCL cut off", loose, left, amgcl(1)],
    ["FIC, AMGCL cut off", { ...loose, elementType: "fic" }, left, amgcl(1)],
    ["Stokes, AMGCL cut off", stokes, left, amgcl(1)],
    ["Stokes, BiCGStab cut off", { ...stokes, ...krylov("bicgstab", 10) }, left],
    ["BiCGStab cut off until it overflows", { ...loose, ...krylov("bicgstab", 10), endTime: 50 }, left],
  ];
  const one = async ([name, problem, stops, solver]) => {
    const dir = path.join(root, name.replace(/\W+/g, "-")), meshPath = path.join(dir, "case.mdpa");
    fs.mkdirSync(dir);
    fs.writeFileSync(meshPath, bendMeshText("outer"));
    const state = bendState("outer");
    Object.assign(state.values.problem, problem);
    if (problem.gravityValue) state.assignments.find((a) => a.conditionId === "outlet").values.value = 50;
    if (problem.elementType === "weakly_compressible") state.values.problem.timeScheme = "bdf2";
    fs.writeFileSync(meshPath.replace(/\.mdpa$/, ".kratoscase.json"), serializeCase(state));
    const made = await caseGenerate({ meshPath, problemtype: "fluid" });
    const file = path.join(dir, "ProjectParameters.json");
    if (!fs.existsSync(file)) return `${name}: Generate wrote no case (${JSON.stringify(made).slice(0, 300)})`;
    if (solver) {
      const parameters = JSON.parse(fs.readFileSync(file, "utf8"));
      parameters.solver_settings.linear_solver_settings = solver;
      fs.writeFileSync(file, JSON.stringify(parameters));
    }
    const reply = spawnSync(python, ["MainKratos.py"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
    const said = `${reply.stdout}\n${reply.stderr}`, found = left.exec(said)?.[0] ?? lost.exec(said)?.[0];
    if (stops ? reply.status !== 0 && stops.test(said) : reply.status === 0 && !found) return undefined;
    return `${name}: ${stops ? "should stop" : "should end"}, but it ${reply.status === 0 ? "ended" : `stopped${found ? ` (${found})` : `: ${said.trim().split("\n").slice(-3).join(" ").slice(-300)}`}`}`;
  };
  const wrong = [];
  for (const run of runs) wrong.push(await one(run));
  const problems = wrong.filter(Boolean);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return `${runs.filter((r) => !r[2]).length} solved runs end, and ${runs.filter((r) => r[2]).length} that were cut off stop with the node`;
}

/** A steady RANS channel case on the 2-tetra box (Walls is the wall-function part). */
function ransState(model, { assignments, wall = "Walls" } = {}) {
  const s = defaultCaseState(rans.decl);
  Object.assign(s.values.problem, {
    flowSolver: "monolithic",
    elementType: "vms",
    turbulenceModel: model,
    scheme: "steady",
    freestreamSpeed: 1,
    turbulenceIntensity: 0.01,
    turbulenceLength: 0.1,
    timeStepMode: "fixed",
    timeStep: 1,
    endTime: 3,
    maxIterations: 5,
    turbulenceIterations: 1,
    couplingIterations: 1,
  });
  s.assignments = assignments ?? [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1, direction: "x" } },
    { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
    { conditionId: "slip", smpPath: "Outlet", values: {} },
    { conditionId: "ransWall", smpPath: "Walls", values: {} },
    { conditionId: "flowForces", smpPath: "Walls", values: { referencePoint: [0, 0, 0], writeMoments: false } },
    { conditionId: "yPlus", smpPath: "Walls", values: {} },
  ];
  s.materials = [
    { smpPath: "Parts", lawId: "rans_newtonian_3d", values: {} },
    { smpPath: wall, lawId: "rans_wall", values: {} },
  ];
  return s;
}

/** No closed form here: the mesh is cut, and the flow through every section is the one at the inlet. */
async function checkTurbulentChannel({ caseDir }) {
  const used = JSON.parse(fs.readFileSync(path.join(caseDir, "ProjectParameters.json"), "utf8")).solver_settings.model_import_settings.input_filename;
  if (/Begin Elements \w+3D8N/.test(fs.readFileSync(path.join(caseDir, `${used}.mdpa`), "utf8"))) throw new Error("the case mesh keeps its hexahedra");
  const { model } = await readLatest(caseDir);
  const velocity = valuesById(nodalField(model, "VELOCITY"));
  const through = new Map();
  for (let i = 0; i < model.nodeIds.length; i++) {
    const [x, y, z] = model.coords.slice(3 * i, 3 * i + 3), at = x.toFixed(4);
    const share = (y < 1e-6 || y > 1 - 1e-6 ? 0.5 : 1) * (z < 1e-6 || z > CHANNEL.width - 1e-6 ? 0.5 : 1);
    const [flow, area] = through.get(at) ?? [0, 0];
    through.set(at, [flow + share * velocity.get(model.nodeIds[i])[0], area + share]);
  }
  const speeds = [...through.entries()].sort((a, b) => a[0] - b[0]).map(([, [flow, area]]) => flow / area);
  const off = Math.max(...speeds.map((u) => Math.abs(u / speeds[0] - 1)));
  const text = `the flow through ${speeds.length} sections is within ${(100 * off).toFixed(2)} % of ${speeds[0].toFixed(3)} m/s`;
  if (!(speeds[0] > 0.5 && off <= 0.03)) throw new Error(text);
  return text;
}

/** Fluid periodic channel: the y = 0 face is the slave of y = 1, the core periodic process. */
function fluidPeriodicState() {
  const s = defaultCaseState(fluid.decl);
  shortTime(s);
  Object.assign(s.values.problem, { strategy: "monolithic", elementType: "qsvms", timeScheme: "bossak", considerPeriodic: true });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1, direction: "x" } },
    { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
    // No no-slip walls: every inlet node of this box lies on a z face, so a wall there would zero the whole flow.
    // The translation runs from the master (y = 1) to the slave (y = 0), for both periodic processes. The sign was
    // once documented the other way round; a pair that does not match creates zero constraints and still "runs".
    { conditionId: "periodic", smpPath: "YMin", values: { master: "YMax", translation: [0, -1, 0], magnitude: 1 } },
  ];
  s.materials = FLUID_MATS;
  s.output = { ...s.output, controlType: "step", interval: 1 };
  return s;
}

/** RANS periodic channel: the exact nodal process ties the turbulence variables as well. */
function ransPeriodicState(model, translation) {
  const s = ransState(model, {
    assignments: [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1, direction: "x" } },
      { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
      { conditionId: "ransWall", smpPath: "Walls", values: {} },
      { conditionId: "periodic", smpPath: "YMin", values: { master: "YMax", translation, magnitude: 1 } },
    ],
  });
  s.values.problem.considerPeriodic = true;
  s.output = { ...s.output, controlType: "step", interval: 1 };
  return s;
}

/** A case that runs far longer than the harness waits, writing a result every few steps. */
function longRunState(kind) {
  const s = kind === "rans" ? ransState("k_epsilon") : fluidState({ strategy: "monolithic", elementType: "qsvms", timeScheme: "bossak" });
  // A steady RANS run stops itself at convergence within a few steps; a transient one keeps going.
  if (kind === "rans") Object.assign(s.values.problem, { scheme: "bossak", timeStepMode: "fixed", timeStep: 1e-3, endTime: 1000, maxIterations: 5 });
  else Object.assign(s.values.problem, { timeStepMode: "fixed", timeStep: 1e-4, endTime: 1000 });
  s.output = { ...s.output, controlType: "step", interval: 2 };
  return s;
}

/**
 * What a wind-tunnel family's solver output says about the wall: the y+ the report planned for the
 * first row against the y+ the solver wrote on the wall (printed, so a drift is visible; the pass
 * criterion is that the variable exists and is finite, not a tolerance this harness would invent).
 */
async function checkTunnelWall(fam, { caseDir, built }) {
  // The y+ is a CONDITION variable in Kratos (ComputeYPlusProcess sets it on
  // the wall's faces), so it is written by the wall's own condition-typed
  // output — a second file beside the volume output. The volume output has
  // no y+ at all, and asking it for one as nodal data yields a column of
  // zeros, which is what this check used to find.
  const dir = path.join(caseDir, "vtk_output");
  if (!fs.existsSync(dir)) throw new Error("no vtk_output directory");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".vtk") || f.endsWith(".vtp"));
  let stats;
  let fileName;
  for (const f of files) {
    const model = await parseMeshFile(path.join(dir, f));
    const s = wallStats(model, "Y_PLUS");
    if (s && s.count > 0) {
      stats = s;
      fileName = f;
      break;
    }
  }
  if (!stats) {
    throw new Error(`Y_PLUS is zero on every node of every file in ${dir}: the wall y+ monitor was never evaluated in this case`);
  }
  const planned = built.report.firstLayer?.yPlus;
  const ratio = planned ? stats.mean / planned : NaN;
  return `Y_PLUS mean ${stats.mean.toFixed(1)} on ${stats.count} nodes in ${fileName}, ${(stats.inLog * 100).toFixed(0)}% in 30–300; report y+ ${planned?.toFixed(1) ?? "?"} (solver/report ${Number.isFinite(ratio) ? ratio.toFixed(2) : "?"})`;
}

async function checkPeriodic(fam, { caseDir }) {
  const latest = await readLatest(caseDir);
  if (!latest) throw new Error("no readable result in vtk_output");
  const { pairs, worst } = periodicMismatch(latest.model, fam.pairedVariables);
  const speed = Math.max(...Array.from(nodalField(latest.model, "VELOCITY").values, Math.abs));
  if (!(speed > 0)) throw new Error("the velocity is zero everywhere: the solve did not run");
  const bad = Object.entries(worst).filter(([, w]) => !(w < 1e-6));
  if (bad.length > 0) throw new Error(`the pair differs: ${bad.map(([k, w]) => `${k} ${w.toExponential(2)}`).join(", ")} over ${pairs} node pairs`);
  return `${pairs} node pairs agree (${Object.entries(worst).map(([k, w]) => `${k} ${w.toExponential(1)}`).join(", ")})`;
}

// These require a recent Kratos core and (for GPU) a CUDA interpreter.
// Keep them opt-in so stable-wheel and CPU-only runs remain useful.
function vectorizedFamily(backend) {
  return {
    id: "fluid-vectorized-" + backend.toLowerCase(),
    explicit: true,
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "vectorized RK4, float32, " + backend + " (explicit --family only)",
    state: () => {
      const state = fluidState({ strategy: "vectorized", cfdBackend: backend });
      state.assignments = state.assignments.filter(a => ["parts", "inlet", "outlet", "noSlip"].includes(a.conditionId));
      state.output = { ...state.output, controlType: "step", interval: 1 };
      return state;
    },
    check: async (_family, { caseDir }) => {
      const latest = await readLatest(caseDir);
      if (!latest) throw new Error("no readable vectorized CFD result");
      for (const name of ["VELOCITY", "PRESSURE"]) {
        const field = nodalField(latest.model, name);
        if (!field?.values.length || !field.values.every(Number.isFinite)) throw new Error("missing or non-finite " + name);
      }
      return "finite velocity and pressure in " + latest.fileName;
    },
  };
}

const FAMILIES = [
  vectorizedFamily("gpu"),
  vectorizedFamily("OpenMP"),
  {
    id: "fluid-monolithic",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "monolithic QSVMS, Bossak, fixed step",
    state: () => fluidState({ strategy: "monolithic", elementType: "qsvms", timeScheme: "bossak" }),
  },
  {
    id: "fluid-fractional-step",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "fractional step, fixed step",
    state: () => fluidState({ strategy: "fractional_step", timeOrder: 1, useSlipConditions: true }),
  },
  {
    id: "fluid-stokes",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "stokes (linear, steady-forced)",
    state: () => fluidState({ strategy: "stokes", forceSteadyState: true }),
  },
  {
    id: "fluid-weakly-compressible",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "monolithic weakly-compressible element",
    state: () => {
      // The weakly compressible element integrates in time, so BDF2 (which a
      // classic element must not use, see the monolithic family) applies here.
      const s = fluidState({ strategy: "monolithic", elementType: "weakly_compressible", soundVelocity: 10, timeScheme: "bdf2" });
      s.materials = [{ smpPath: "Parts", lawId: "newtonian_3d", values: {} }];
      return s;
    },
  },
  {
    id: "embedded",
    apps: ["FluidDynamicsApplication"],
    problemtype: "embeddedFluid",
    describe: "embedded (continuous), distance from the mesh",
    needsDistance: true,
    state: () => {
      const s = defaultCaseState(embeddedFluid.decl);
      shortTime(s);
      s.assignments = [{ conditionId: "parts", smpPath: "Parts", values: {} }];
      s.materials = [{ smpPath: "Parts", lawId: "newtonian_3d", values: {} }];
      return s;
    },
  },
  {
    id: "two-fluids",
    apps: ["FluidDynamicsApplication"],
    problemtype: "twoFluids",
    describe: "two fluids, level set from the mesh DISTANCE",
    needsDistance: true,
    state: () => {
      const s = defaultCaseState(twoFluids.decl);
      shortTime(s);
      s.assignments = [{ conditionId: "parts", smpPath: "Parts", values: {} }];
      s.materials = [
        { smpPath: "Parts", lawId: "phase_1_3d", values: {} },
        { smpPath: "Parts", lawId: "phase_2_3d", values: {} },
      ];
      return s;
    },
  },
  ...["k_epsilon", "k_omega", "k_omega_sst"].map((model) => ({
    id: `rans-${model.replace(/_/g, "-")}`,
    apps: ["FluidDynamicsApplication", "RANSApplication"],
    problemtype: "rans",
    describe: `RANS ${model}, steady, wall function on Walls`,
    state: () => ransState(model),
  })),
  {
    id: "tunnel-sphere",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    windTunnel: true,
    describe: "body-fitted tunnel sphere (wizard mesh + Fluid case)",
    // The planner estimates 43,000.
    maxTetrahedra: 60000,
    state: null,
    check: checkTunnelWall,
  },
  // The three RANS models on the wizard's sphere (former roadmap item 21, delivered 2026-10-20). The first row targets y+ 50 (the logarithmic
  // layer), so the wall function sees the layer it assumes; the report's y+ is compared with the solver's.
  ...["k_epsilon", "k_omega", "k_omega_sst"].map((model) => ({
    id: `tunnel-sphere-rans-${model.replace(/_/g, "-")}`,
    apps: ["FluidDynamicsApplication", "RANSApplication"],
    problemtype: "rans",
    windTunnel: true,
    turbulence: model,
    timeout: 1800,
    endTime: 6,
    maxTetrahedra: 150000,
    describe: `body-fitted tunnel sphere, RANS ${model}, first row at y+ 50`,
    state: null,
    check: checkTunnelWall,
  })),
  // Periodic pairs (former roadmap item 21, delivered 2026-10-20). The mesh splits the side walls into the pair; the result is read back and
  // every y = 0 node must equal its y = 1 partner.
  {
    id: "fluid-periodic",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "channel with a periodic y pair, core ApplyPeriodicConditionProcess",
    mesh: periodicMeshText,
    state: fluidPeriodicState,
    pairedVariables: ["VELOCITY", "PRESSURE"],
    check: checkPeriodic,
  },
  ...["k_epsilon", "k_omega"].map((model) => ({
    id: `rans-periodic-${model.replace(/_/g, "-")}`,
    apps: ["FluidDynamicsApplication", "RANSApplication"],
    problemtype: "rans",
    describe: `RANS ${model} channel with a periodic y pair, ApplyExactNodalPeriodicConditionProcess`,
    mesh: periodicMeshText,
    state: () => ransPeriodicState(model, [0, -1, 0]),
    pairedVariables: ["VELOCITY", "PRESSURE", "TURBULENT_KINETIC_ENERGY"],
    check: checkPeriodic,
  })),
  // Upstream watch (former roadmap item 21, delivered 2026-10-20): monolithic BDF2 with a classic element segfaults stock Kratos 10.4.3 and 10.4.4 after the
  // first step starts. The generator keeps BDF2 as an option (it is what Kratos' own tests use) and defaults to Bossak;
  // this family says when Kratos fixes it. A crash is KNOWN; a completed run means the guard can be revisited.
  {
    id: "watch-bdf2-classic",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "upstream watch: monolithic BDF2 with the classic QSVMS element (segfaults stock Kratos through 10.4.4)",
    state: () => fluidState({ strategy: "monolithic", elementType: "qsvms", timeScheme: "bdf2" }),
    upstreamBug: {
      note: "monolithic BDF2 with a classic element segfaults stock Kratos in the first time step",
      // The crash kills the process during the analysis stage's setup, BEFORE
      // the "Fluid Dynamics Analysis: STEP" banner is ever printed — so the
      // banner is NOT a marker for it. The signal the run actually reports
      // is the segfault itself, and a run that dies on SIGSEGV with the
      // analysis never started is this bug.
      matches: ({ log, message }) => /SIGSEGV|segmentation fault/i.test(`${message ?? ""} ${log}`) && !/Analysis -END-/.test(log),
    },
  },
  // Hexahedra: half a channel, solved as it is where Kratos can and cut into tetrahedra where it cannot.
  ...[
    { id: "qsvms", keeps: true, describe: "Quasi-static VMS" },
    { id: "oss", keeps: true, describe: "Quasi-static VMS with orthogonal subscales", problem: { oss: true } },
    { id: "fic", keeps: true, describe: "FIC", problem: { elementType: "fic" } },
    { id: "stokes", keeps: true, describe: "Stokes", problem: { strategy: "stokes" }, force: false },
    { id: "dvms", keeps: false, describe: "Dynamic VMS, which has no hexahedron", problem: { elementType: "dvms" } },
    { id: "fractional", keeps: false, describe: "fractional step, which has no hexahedron", problem: { strategy: "fractional_step" } },
    { id: "pressure", keeps: false, describe: "an outlet at 5 Pa, which needs the wall condition", outlet: 5 },
    { id: "embedded", keeps: false, describe: "Embedded Fluid, far from its body", decl: embeddedFluid.decl, distance: 1 },
    { id: "two-fluids", keeps: false, describe: "Two Fluids with the same fluid twice", decl: twoFluids.decl, distance: 1, phases: true },
  ].map(({ distance, ...c }) => ({
    id: `hexahedra-${c.id}`,
    apps: ["FluidDynamicsApplication"],
    problemtype: c.decl?.id ?? "fluid",
    describe: `hexahedra in a channel, ${c.describe}: ${c.keeps ? "kept" : "cut into tetrahedra"}, exact profile and pressure${c.force === false ? "" : ", and the force on the wall"}`,
    mesh: () => channelMeshText({ distance }),
    state: () => channelState(c),
    check: (fam, run) => checkChannel(c, run),
  })),
  {
    id: "hexahedra-rans",
    apps: ["FluidDynamicsApplication", "RANSApplication"],
    problemtype: "rans",
    describe: "hexahedra in a turbulent channel (k-epsilon): cut into tetrahedra, and what flows in flows out",
    mesh: () => channelMeshText({ oneWall: true }),
    state: () => ransState("k_epsilon", { assignments: [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "inlet", smpPath: "Inlet", values: { modulus: 1, direction: "x" } },
      { conditionId: "outlet", smpPath: "Outlet", values: { value: 0, hydrostatic: false } },
      { conditionId: "slip", smpPath: "Slip", values: {} },
      { conditionId: "ransWall", smpPath: "Wall", values: {} },
    ], wall: "Wall" }),
    check: (fam, run) => checkTurbulentChannel(run),
  },
  // Where boundaries meet: a wall between two slip sides, slip sides in two parts, and an outlet under pressure.
  ...[
    { id: "stokes", keeps: true, describe: "Stokes, in a channel turned by 30 degrees", problem: { strategy: "stokes" }, tilt: Math.PI / 6 },
    { id: "pressure", describe: "Stokes with an outlet at 5 Pa", problem: { strategy: "stokes" }, outlet: 5 },
    { id: "weakly-compressible", describe: "the weakly compressible element", problem: { elementType: "weakly_compressible", soundVelocity: 1000 } },
    { id: "embedded", describe: "Embedded Fluid, far from its body", decl: embeddedFluid.decl, mesh: { tetrahedra: 1, distance: 1 } },
    { id: "two-fluids", describe: "Two Fluids with the same fluid twice", decl: twoFluids.decl, mesh: { tetrahedra: 1, distance: 1 }, phases: true },
    { id: "parts", keeps: true, describe: "the slip sides in two parts", split: true },
    { id: "parts-pressure", describe: "the slip sides in two parts and an outlet at 20 Pa", split: true, outlet: 20 },
    { id: "parts-fractional", describe: "the slip sides in two parts, with the fractional step", split: true, problem: { strategy: "fractional_step" } },
    { id: "deep", describe: "gravity and a hydrostatic outlet", deep: true },
    { id: "quadratic", describe: "P2-P1 on quadratic tetrahedra, with the sides held by velocity constraints", split: true, held: true, outlet: 20, force: false, problem: { elementType: "p2p1" }, mesh: { tetrahedra: 2 } },
  ].map(({ keeps = false, mesh, ...c }) => ({
    id: `edges-${c.id}`,
    apps: ["FluidDynamicsApplication"],
    problemtype: c.decl?.id ?? "fluid",
    describe: `a channel with ${c.describe}: exact profile and pressure${c.force === false ? "" : ", and the force on the wall"}`,
    mesh: () => channelMeshText({ ...mesh, tilt: c.tilt, split: c.split }),
    state: () => channelState(c),
    check: (fam, run) => checkChannel({ keeps, ...c }, run),
  })),
  {
    id: "edges-pipe",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "half a section of a pipe with the axisymmetric element: exact profile, pressure and force on the whole wall",
    mesh: () => pipeMeshText(),
    state: () => pipeState(),
    check: (fam, run) => checkPipe(run),
  },
  {
    id: "edges-plate",
    apps: ["FluidDynamicsApplication", "FSIApplication", "CoSimulationApplication", "StructuralMechanicsApplication", "MeshMovingApplication", "ConstitutiveLawsApplication"],
    problemtype: "fsi",
    describe: "a stiff plate under the channel with an outlet at 20 Pa: fluid-structure interaction and both couplings of CoSimulation load it with the same force, and where the mesh moves it ends every step on the plate",
    direct: (python, root) => checkPlate(python, root),
  },
  {
    id: "hexahedra-plate",
    apps: ["FluidDynamicsApplication", "FSIApplication", "CoSimulationApplication", "StructuralMechanicsApplication", "MeshMovingApplication", "ConstitutiveLawsApplication"],
    problemtype: "fsi",
    describe: "the same plate and channel on hexahedra: the fluid is cut into tetrahedra, the plate keeps its cells, and the load is the same",
    direct: (python, root) => checkPlate(python, root, 0),
  },
  {
    id: "shallow-water",
    apps: ["ShallowWaterApplication"],
    problemtype: "shallowWater",
    describe: "every shallow water solver on quadrilaterals against closed forms: a standing wave, a wave through a side, water at rest over a slope",
    direct: (python, root) => checkShallowWater({ python, root, out, nodalField, valuesById }),
  },
  // A wall without friction: Kratos' own default puts the shear of the flow back on it, and is 35 % off here.
  ...["inner", "outer"].map((slip) => ({
    id: `slip-${slip}`,
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: `viscous flow around a bend whose ${slip} wall lets it slip: exact profile and pressure`,
    mesh: () => bendMeshText(slip),
    state: () => bendState(slip),
    check: (fam, run) => checkBend(slip, run),
  })),
  {
    id: "formulas",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "formulas of x, y, z and t mean the same in Kratos as in the form",
    direct: checkFormulas,
  },
  {
    id: "balance",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "a linear solver that stood still stops the run, and solved runs of every solver and element end",
    direct: checkBalance,
  },
  // Stop behavior (former roadmap item 21, delivered 2026-10-20), through case_run and case_stop.
  {
    id: "stop-fluid",
    apps: ["FluidDynamicsApplication"],
    problemtype: "fluid",
    describe: "case_run then case_stop on a long Fluid run: sentinel rung, cancelled, outputs and log readable",
    stop: true,
    state: () => longRunState("fluid"),
  },
  {
    id: "stop-rans",
    apps: ["FluidDynamicsApplication", "RANSApplication"],
    problemtype: "rans",
    describe: "case_run then case_stop on a long RANS run (the RANS driver honours the sentinel too)",
    stop: true,
    state: () => longRunState("rans"),
  },
];

function args(argv) {
  const out = { python: process.env.KRATOS_PYTHON, install: process.env.KRATOS_INSTALL, timeout: 180, keep: false, outDir: "", families: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--python") out.python = argv[++i];
    else if (a === "--install") out.install = argv[++i];
    else if (a === "--timeout") out.timeout = Number(argv[++i]);
    else if (a === "--keep") out.keep = true;
    else if (a === "--out") out.outDir = argv[++i];
    else if (a === "--family" || a === "--families") out.families = argv[++i];
    else if (a === "--list") out.list = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else throw new Error(`unknown flag "${a}"`);
  }
  return out;
}

function usage() {
  return `verify-fluid: run one small case per fluid family through caseRun.
Flags: --python PATH --install DIR [--timeout SECONDS] [--keep] [--out DIR]
       [--family id[,id...]]   --list lists the families.`;
}

async function main() {
  let opts;
  try {
    opts = args(process.argv.slice(2));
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
    for (const f of FAMILIES) console.log(`${f.id}\t${f.describe}\tneeds ${f.apps.join("+")}`);
    return;
  }
  const wanted = opts.families
    ? String(opts.families).split(",").map((s) => s.trim()).filter(Boolean)
    : FAMILIES.filter((f) => !f.explicit).map((f) => f.id);
  const unknown = wanted.filter((id) => !FAMILIES.some((f) => f.id === id));
  if (unknown.length > 0) {
    console.error(`unknown families: ${unknown.join(", ")}`);
    process.exitCode = 2;
    return;
  }
  const python = opts.python || "python3";
  const root = opts.outDir ? path.resolve(opts.outDir) : fs.mkdtempSync(path.join(os.tmpdir(), "verify-fluid-"));
  fs.mkdirSync(root, { recursive: true });

  // Probe once for the union of the wanted families' applications.
  const needed = [...new Set(wanted.flatMap((id) => FAMILIES.find((f) => f.id === id).apps))];
  let probe = { missing: [], unavailable: undefined };
  try {
    const { computeKratosEnv } = out("problemtype/kratosEnv.js");
    const envDelta = computeKratosEnv({ platform: process.platform, installPath: opts.install ?? "", extraEnv: {}, base: {} });
    probe = await probeKratosApplications({ python, envDelta, applications: needed, cwd: root, timeoutMs: 60000 });
  } catch (e) {
    probe = { missing: [], unavailable: String(e.message ?? e) };
  }
  if (probe.missing.includes("KratosMultiphysics") || probe.unavailable) {
    console.log(JSON.stringify({ status: "environment-error", python, probe }, null, 2));
    console.error(
      probe.unavailable
        ? `cannot probe Kratos (${probe.unavailable}); pass --python/--install for a Python with KratosMultiphysics.`
        : `KratosMultiphysics is not importable with ${python}; pass --python/--install for a Kratos Python.`
    );
    process.exitCode = 2;
    return;
  }

  const results = [];
  for (const id of wanted) {
    const fam = FAMILIES.find((f) => f.id === id);
    const missing = fam.apps.filter((a) => probe.missing.includes(a));
    if (missing.length > 0) {
      results.push({ family: id, status: SKIP, reason: describeMissingApplications(missing) });
      console.log(`${id}: SKIP (${missing.join(", ")} not installed)`);
      continue;
    }
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await runFamily(fam, { python, install: opts.install, timeout: Math.max(opts.timeout, fam.timeout ?? 0), root });
      results.push(r);
      console.log(`${id}: ${r.status.toUpperCase()}${r.detail ? ` — ${r.detail}` : ""}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      results.push({ family: id, status: FAIL, detail: message });
      console.log(`${id}: FAIL — ${message}`);
    }
  }
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "verify-fluid.json"), JSON.stringify({ python, probe, results }, null, 2) + "\n");
  const failed = results.filter((r) => r.status === FAIL);
  if (!opts.keep && !opts.outDir) {
    // Keep the report; drop the per-family run directories on success only.
    if (failed.length === 0) for (const r of results) if (r.dir) fs.rmSync(r.dir, { recursive: true, force: true });
  }
  console.log(`report: ${path.join(root, "verify-fluid.json")}`);
  process.exitCode = failed.length > 0 ? 1 : 0;
}

async function runFamily(fam, { python, install, timeout, root }) {
  const dir = fs.mkdtempSync(path.join(root, `${fam.id}-`));
  if (fam.stop) return runStopFamily(fam, { python, install, dir });
  if (fam.direct) return { family: fam.id, status: PASS, dir, detail: await fam.direct(python, dir) };
  let meshPath;
  let tunnelBuilt;
  let problemtype = fam.problemtype;
  if (fam.windTunnel) {
    // A coarse tunnel sphere through the wizard path, kept small on purpose,
    // with the run shortened to a fixed-step smoke (the wizard's own case
    // runs ten adaptive flow-throughs, far too long for a smoke test).
    const { planWindTunnel } = out("problemtype/windTunnel/plan.js");
    const { runWindTunnel } = out("problemtype/windTunnel/run.js");
    const { icosphere } = require(path.join(ROOT, "out", "test", "fixtures", "shapes.js"));
    const { parseCaseJson, caseFilePath } = out("problemtype/caseFile.js");
    const turbulent = fam.turbulence !== undefined;
    // The wizard calls this flow laminar below Re 5e5 and then plans a Blasius layer, never the wall-function path; the
    // turbulent families run at 20 m/s (Re about 1.1e6 on the 0.85 m body) so the y+ 50 first row is the one being checked.
    const speed = turbulent ? 20 : 5;
    const plan = planWindTunnel(
      {
        flow: { speed, ...(turbulent ? { turbulence: fam.turbulence, turbulenceIntensity: 0.01, turbulenceLength: 0.05 } : {}) },
        tunnel: { upstream: 1.5, downstream: 3, side: 2, top: 2, bottom: 2 },
        mesh: {
          surfaceSize: 0.4, farSize: 2.0, growth: 1.3, maxAspect: turbulent ? 50 : 10, wakeLength: 1, wakeSize: 0.8, fit: 0.02,
          maxTetrahedra: fam.maxTetrahedra ?? 20000,
          // A wall function wants the first node in the logarithmic layer; the Fluid smoke keeps its coarse 5 cm row.
          ...(turbulent ? { yPlus: 50 } : { firstHeight: 0.05 }),
        },
      },
      icosphere(0.5, 0)
    );
    if (plan.errors.length > 0) return { family: fam.id, status: FAIL, dir, detail: plan.errors.join("; ") };
    const built = await runWindTunnel(plan, { folder: dir, stem: "tunnel" });
    meshPath = built.files.mesh;
    tunnelBuilt = built;
    const flowThrough = plan.body.size[0] / speed;
    const saved = parseCaseJson(fs.readFileSync(caseFilePath(meshPath), "utf8"));
    if (saved.state && turbulent) {
      // Steady RANS: pseudo-time steps of one; stop at the solver's own convergence or the step cap.
      Object.assign(saved.state.values.problem, { endTime: fam.endTime ?? 60 });
      saved.state.output = { ...saved.state.output, controlType: "step", interval: fam.endTime ? 1 : 20 };
      fs.writeFileSync(caseFilePath(meshPath), serializeCase(saved.state));
    } else if (saved.state) {
      Object.assign(saved.state.values.problem, {
        timeStepMode: "fixed", timeStep: flowThrough * 0.01, endTime: flowThrough * 0.5,
      });
      saved.state.output = { ...saved.state.output, controlType: "time", interval: flowThrough * 0.1 };
      fs.writeFileSync(caseFilePath(meshPath), serializeCase(saved.state));
    }
  } else {
    meshPath = path.join(dir, "case.mdpa");
    fs.writeFileSync(meshPath, fam.mesh ? fam.mesh() : fam.needsDistance ? MESH_DISTANCE : MESH);
    fs.writeFileSync(meshPath.replace(/\.mdpa$/, ".kratoscase.json"), serializeCase(fam.state()));
  }
  const started = Date.now();
  const reply = await caseRun({
    meshPath,
    ...(python ? { python } : {}),
    ...(install ? { installPath: install } : {}),
    // case_run caps its own wait at 600 s (a handoff, not a failure): a longer family polls case_status itself.
    waitSeconds: Math.min(timeout, 600),
    generate: true,
    force: true,
    ...(problemtype ? { problemtype } : {}),
  });
  let status = await caseStatus({ meshPath });
  for (const deadline = Date.now() + timeout * 1000; status.status === "detached" && Date.now() < deadline; ) {
    await new Promise((r) => setTimeout(r, 5000));
    status = await caseStatus({ meshPath });
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  const st = String(status.status ?? reply.status ?? "?");
  if (st !== "finished") {
    if (fam.upstreamBug) {
      const logFile = path.join(path.dirname(meshPath), "case.kratosrun.log");
      const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
      const message = status.message ?? reply.message ?? "";
      if (fam.upstreamBug.matches({ log, status: st, message })) return { family: fam.id, status: KNOWN, dir, detail: fam.upstreamBug.note };
    }
    return { family: fam.id, status: FAIL, dir, detail: `run ended ${st}: ${status.message ?? reply.message ?? "see log"} (${seconds}s)` };
  }
  const fixed = fam.upstreamBug ? "; the upstream bug this family watches did not occur — check whether it is fixed and drop its documentation" : "";
  // The solver's own outputs must read back unchanged.
  const caseDir = path.dirname(meshPath);
  const vtk = path.join(caseDir, "vtk_output");
  const hasVtk = fs.existsSync(vtk) && fs.readdirSync(vtk).length > 0;
  let extra = "";
  if (fam.check) {
    try {
      extra = `; ${await fam.check(fam, { caseDir, meshPath, built: tunnelBuilt })}`;
    } catch (e) {
      return { family: fam.id, status: FAIL, dir, detail: `ran to completion, but ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  return {
    family: fam.id, status: PASS, dir, detail: `${seconds}s${hasVtk ? ", vtk_output present" : ", no vtk_output (check interval)"}${extra}${fixed}`,
  };
}

/**
 * Stop behavior through the MCP pair: start a run that outlasts the harness, wait for a result
 * file, `case_stop`, then read the status, the partial outputs and the log back (twice, so a
 * status that changes under a reader shows up). The stop must take the cooperative rung: the
 * solver leaves its loop, finalizes and exits 0, so the last result is a complete file.
 */
async function runStopFamily(fam, { python, install, dir }) {
  const meshPath = path.join(dir, "case.mdpa");
  fs.writeFileSync(meshPath, MESH);
  fs.writeFileSync(meshPath.replace(/\.mdpa$/, ".kratoscase.json"), serializeCase(fam.state()));
  const started = await caseRun({
    meshPath,
    ...(python ? { python } : {}),
    ...(install ? { installPath: install } : {}),
    waitSeconds: 2,
    generate: true,
    force: true,
    problemtype: fam.problemtype,
  });
  if (started.exitCode !== undefined || ["finished", "failed"].includes(String(started.status))) {
    return { family: fam.id, status: FAIL, dir, detail: `the run ended before it could be stopped (${started.status}${started.message ? `: ${started.message}` : ""})` };
  }
  const caseDir = path.dirname(meshPath);
  const vtk = path.join(caseDir, "vtk_output");
  const t0 = Date.now();
  while (!(fs.existsSync(vtk) && fs.readdirSync(vtk).filter((n) => /\.(vtu|vtm|vtk)$/.test(n)).length >= 2)) {
    if (Date.now() - t0 > 120000) return { family: fam.id, status: FAIL, dir, detail: "no result files within 120 s of starting" };
    await new Promise((r) => setTimeout(r, 500));
  }
  const stopped = await caseStop({ meshPath });
  const first = await caseStatus({ meshPath });
  const second = await caseStatus({ meshPath });
  const problems = [];
  if (stopped.stopped !== true) problems.push(`case_stop reported stopped=${stopped.stopped}`);
  if (stopped.stopRung !== "sentinel") problems.push(`stop rung was ${stopped.stopRung ?? "none"}, not sentinel`);
  if (first.status !== "cancelled") problems.push(`status read ${first.status}, not cancelled`);
  if (first.exitCode !== undefined && first.exitCode !== 0) problems.push(`exit code ${first.exitCode}`);
  if (JSON.stringify([first.status, first.exitCode, first.stopRung]) !== JSON.stringify([second.status, second.exitCode, second.stopRung])) {
    problems.push("the status changed between two reads");
  }
  // Partial outputs: every file the run wrote must parse, the newest included (the sentinel stop finalizes, so no truncation).
  let files = 0;
  try {
    const names = fs.readdirSync(vtk);
    files = names.length;
    const newest = await readLatest(caseDir);
    if (!newest) problems.push("no readable result after the stop");
    else if (newest.model.nodeIds.length === 0) problems.push(`${newest.fileName} has no nodes`);
  } catch (e) {
    problems.push(`a result file does not parse: ${e instanceof Error ? e.message : String(e)}`);
  }
  const log = path.join(caseDir, "case.kratosrun.log");
  const logBytes = fs.existsSync(log) ? fs.statSync(log).size : 0;
  if (logBytes === 0) problems.push("the run log is missing or empty");
  if (problems.length > 0) return { family: fam.id, status: FAIL, dir, detail: problems.join("; ") };
  return {
    family: fam.id, status: PASS, dir,
    detail: `stopped on the ${stopped.stopRung} rung, ${first.status}${first.exitCode !== undefined ? `, exit ${first.exitCode}` : ""}, ${files} result files readable, ${logBytes}-byte log`,
  };
}

await main();
