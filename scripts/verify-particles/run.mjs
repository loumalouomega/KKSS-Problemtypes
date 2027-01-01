#!/usr/bin/env node
// Verification harness for particles on a flexible structure (roadmap item 145,
// problemtype `demStructure`) against a real Kratos installation. A steel ball
// hits a steel plate that is held at its edges:
//   - rebound, peak force and deflection agree with an independent solution (the
//     Hertz law in series with the vibration modes of the plate) and settle as
//     the time step is reduced;
//   - momentum balances: what the ball loses is what the plate and its supports
//     receive;
//   - two contact surfaces that share nodes give the same answer as one;
//   - a solid plate and a part with an initial velocity work;
//   - a ball aimed at a mesh node, where Kratos counts several faces, is reported;
//   - a ball that gets through the plate ends the run as failed, with the reason.
//
// Usage:
//   node scripts/verify-particles/run.mjs --python /path/to/python \
//       [--install ~/src/Kratos/bin/Release] [--timeout 500] [--out DIR]
//
// Requires KratosMultiphysics with DEMApplication, StructuralMechanicsApplication,
// CoSimulationApplication and MappingApplication.
// Exit codes: 0 passed, 1 failed, 2 environment error.

import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = (p) => require(path.join(ROOT, "out", p));

function args(argv) {
  const o = { python: process.env.KRATOS_PYTHON || "python3", install: process.env.KRATOS_INSTALL, timeout: 500, outDir: "" };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--python") o.python = argv[++i];
    else if (argv[i] === "--install") o.install = argv[++i];
    else if (argv[i] === "--timeout") o.timeout = Number(argv[++i]);
    else if (argv[i] === "--out") o.outDir = argv[++i];
    else throw new Error(`unknown flag "${argv[i]}"`);
  }
  return o;
}

const STEEL = { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3 };
const PLATE = 1;
const THICKNESS = 0.01;
const RADIUS = 0.05;
const SPEED = 2;
const MASS = (STEEL.DENSITY * 4 * Math.PI * RADIUS ** 3) / 3;
const plateMass = STEEL.DENSITY * THICKNESS * PLATE ** 2;

const block = (name, rows) => `Begin ${name}\n${rows.join("\n")}\nEnd ${name.split(" ")[0]}\n`;
const part = (name, nodes = [], elements = [], conditions = []) =>
  `Begin SubModelPart ${name}\n${block("SubModelPartNodes", nodes)}${block("SubModelPartElements", elements)}${block("SubModelPartConditions", conditions)}End SubModelPart\n`;

/** A square plate of n × n cells and one ball above (x, y): triangles, or bricks cut in tetrahedra when `solid`. */
function mesh(n, x, y, { solid = false, halves = false } = {}) {
  const layers = solid ? 3 : 1;
  const id = (i, j, k = 0) => 1 + i + (n + 1) * (j + (n + 1) * k);
  const nodes = [];
  for (let k = 0; k < layers; k++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) nodes.push([id(i, j, k), (i * PLATE) / n, (j * PLATE) / n, solid ? ((k - 2) * THICKNESS) / 2 : 0]);
  const cells = Array.from({ length: n * n }, (_, c) => [c % n, Math.floor(c / n)]);
  const top = layers - 1;
  const triangles = cells.flatMap(([i, j]) => [[id(i, j, top), id(i + 1, j, top), id(i + 1, j + 1, top)], [id(i, j, top), id(i + 1, j + 1, top), id(i, j + 1, top)]]);
  const tetrahedra = !solid ? [] : cells.flatMap(([i, j]) => [0, 1].flatMap((k) => {
    const [a, b, c, d, e, f, g, h] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([p, q, r]) => id(i + p, j + q, k + r));
    return [[a, b, c, g], [a, c, d, g], [a, d, h, g], [a, h, e, g], [a, e, f, g], [a, f, b, g]];
  }));
  const ball = nodes.length + 1;
  const all = nodes.map((r) => r[0]);
  const edge = nodes.filter((r) => [r[1], r[2]].some((v) => v < 1e-9 || v > PLATE - 1e-9)).map((r) => r[0]);
  const ids = (count, from = 1) => Array.from({ length: count }, (_, c) => c + from);
  const faces = ids(triangles.length);
  const first = tetrahedra.length;
  const cellRows = solid
    ? block("Elements Element3D4N", tetrahedra.map((t, c) => `${c + 1} 0 ${t.join(" ")}`)) + block("Conditions SurfaceCondition3D3N", triangles.map((t, c) => `${c + 1} 0 ${t.join(" ")}`))
    : block("Elements Element3D3N", triangles.map((t, c) => `${c + 1} 0 ${t.join(" ")}`));
  const own = (list) => [...new Set(list.flatMap((f) => triangles[f - 1]))];
  const side = (left) => faces.filter((f) => (cells[(f - 1) >> 1][0] < n / 2) === left);
  const top3 = own(faces);
  return "Begin Properties 0\nEnd Properties\n" +
    block("Nodes", [...nodes, [ball, x, y, RADIUS + 1e-4]].map((r) => r.map((v) => Number(v.toPrecision(12))).join(" "))) + cellRows +
    block("Elements Sphere3D1N", [`${900000} 0 ${ball}`]) +
    `Begin NodalData RADIUS\n${ball} 0 ${RADIUS}\nEnd NodalData\n` +
    part("Plate", all, solid ? ids(first) : faces) + part("Edge", edge) + part("Ball", [ball], [900000]) +
    (solid ? part("Top", top3, [], faces) : "") +
    (halves ? part("Left", own(side(true)), side(true)) + part("Right", own(side(false)), side(false)) : "");
}

function ballCase(timeStep, { surfaces = ["Plate"], solid = false, endTime = 0.008, speed = SPEED } = {}) {
  const { defaultCaseState } = out("problemtype/api.js");
  const { demStructure } = out("problemtype/builtins/demStructure.js");
  const state = defaultCaseState(demStructure.decl);
  Object.assign(state.values.coupling, { timeStep, endTime });
  Object.assign(state.values.particles, { p_gravity: [0, 0, 0], p_restitution: 1, p_staticFriction: 0, p_dynamicFriction: 0 });
  Object.assign(state.values.structure, { s_elementBase: solid ? "SmallDisplacementElement" : "ShellThinElementCorotational" });
  state.assignments = [
    { conditionId: "p_particles", smpPath: "Ball", values: { initialVelocity: [0, 0, -speed] } },
    { conditionId: "s_parts", smpPath: "Plate", values: {} },
    { conditionId: "s_displacement", smpPath: "Edge", values: {} },
    ...surfaces.map((smpPath) => ({ conditionId: "contactSurface", smpPath, values: {} })),
  ];
  const variables = { ...STEEL, ...(solid ? {} : { THICKNESS }) };
  state.materials = [
    { smpPath: "Plate", lawId: solid ? "linear_elastic_3d" : "linear_elastic_plane_stress", values: variables },
    // The probe's reference has a ball a hundred times softer than the plate.
    { smpPath: "Ball", lawId: "sphereMaterial", values: { PARTICLE_DENSITY: STEEL.DENSITY, YOUNG_MODULUS: STEEL.YOUNG_MODULUS / 100, POISSON_RATIO: 0.3 } },
  ];
  state.output = { ...state.output, controlType: "time", interval: endTime / 4 };
  return state;
}

/**
 * The same impact without finite elements: the ball presses with the Hertz force on
 * a plate described by its first 39 × 39 simply supported vibration modes.
 */
function reference(x, y, endTime = 0.008) {
  const { YOUNG_MODULUS: E, POISSON_RATIO: nu, DENSITY: rho } = STEEL;
  const D = (E * THICKNESS ** 3) / (12 * (1 - nu ** 2));
  const compliance = (1 - nu ** 2) / (E / 100) + (1 - nu ** 2) / E;
  const K = (4 / 3) * Math.sqrt(RADIUS) / compliance;
  const modes = [];
  for (let a = 1; a < 40; a++) for (let b = 1; b < 40; b++) {
    modes.push({ w: Math.sqrt(D / (rho * THICKNESS)) * Math.PI ** 2 * (a * a + b * b), shape: Math.sin(a * Math.PI * x) * Math.sin(b * Math.PI * y), q: 0, v: 0 });
  }
  const dt = 2e-7;
  const step = modes.map(({ w }) => [Math.cos(w * dt), Math.sin(w * dt)]);
  let z = 1e-4, speed = -SPEED, deepest = 0, peak = 0;
  for (let t = 0; t < endTime; t += dt) {
    let u = 0;
    for (const m of modes) u += m.q * m.shape;
    const press = Math.max(0, u - z);
    const force = K * press ** 1.5;
    peak = Math.max(peak, force);
    deepest = Math.min(deepest, u);
    speed += (force / MASS) * dt;
    z += speed * dt;
    // Exact step of every mode under a constant force; the modal mass is a quarter of the plate.
    modes.forEach((m, i) => {
      const rest = (-force * m.shape) / ((plateMass / 4) * m.w ** 2);
      const [c, s] = step[i];
      const [q, v] = [m.q - rest, m.v];
      m.q = rest + q * c + (v * s) / m.w;
      m.v = v * c - q * m.w * s;
    });
  }
  return { rebound: speed, peak, deepest: -deepest };
}

async function main() {
  const opts = args(process.argv.slice(2));
  const root = opts.outDir ? path.resolve(opts.outDir) : fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "verify-particles-"));
  fs.mkdirSync(root, { recursive: true });
  const { probeKratosApplications } = out("problemtype/kratosAppProbe.js");
  const { computeKratosEnv } = out("problemtype/kratosEnv.js");
  const { serializeCase, caseFilePath } = out("problemtype/caseFile.js");
  const { readAnalysisResults } = out("problemtype/analysisResults.js");
  const { SEVERAL_FACES_LIMIT } = out("problemtype/particleStructure.js");
  const { caseRun } = out("mcp/caseTools.js");
  const applications = ["DEMApplication", "StructuralMechanicsApplication", "CoSimulationApplication", "MappingApplication"];
  const envDelta = computeKratosEnv({ platform: process.platform, installPath: opts.install ?? "", extraEnv: {}, base: {} });
  const probe = await probeKratosApplications({ python: opts.python, envDelta, applications, cwd: root, timeoutMs: 60000 });
  if (probe.unavailable || probe.missing.length > 0) {
    console.error(`Kratos needs ${applications.join(", ")}: ${probe.unavailable ?? `missing ${probe.missing.join(", ")}`}`);
    process.exitCode = 2;
    return;
  }
  const checks = [];
  const add = (name, pass, detail) => {
    checks.push({ name, pass: !!pass, detail });
    console.log(`${pass ? "PASS" : "FAIL"} ${name} ${JSON.stringify(detail)}`);
  };
  const run = async (label, text, state) => {
    const dir = path.join(root, label);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const meshPath = path.join(dir, "case.mdpa");
    fs.writeFileSync(meshPath, text);
    fs.writeFileSync(caseFilePath(meshPath), serializeCase(state));
    const started = Date.now();
    const reply = await caseRun({ meshPath, python: opts.python, ...(opts.install ? { installPath: opts.install } : {}), waitSeconds: opts.timeout, generate: true, force: true, problemtype: "demStructure" });
    const log = path.join(dir, "case.kratosrun.log");
    const results = readAnalysisResults(dir)?.particleContact;
    if (reply.status !== "finished" && !results) throw new Error(`${label}: ${reply.status} ${reply.message ?? ""}\n${fs.existsSync(log) ? fs.readFileSync(log, "utf8").slice(-3000) : ""}`);
    return { dir, reply, results, seconds: Math.round((Date.now() - started) / 1000) };
  };
  const near = (a, b, tolerance) => Math.abs(a / b - 1) <= tolerance;
  const n = 20;
  // Beside the centre of the plate, away from the mesh lines.
  const [x, y] = [0.505, 0.503];
  const exact = reference(x, y);
  const rebound = (r) => r.results.impulse[2] / -MASS - SPEED;
  const row = (r) => ({ rebound: rebound(r), peak: r.results.maxForce.value, deflection: r.results.maxDisplacement.value, seconds: r.seconds });
  const series = [];
  for (const dt of [4e-5, 2e-5, 1e-5]) series.push(await run(`shell-${dt}`, mesh(n, x, y), ballCase(dt)));
  const rows = series.map(row);
  const fine = rows[2];
  add("a ball on a shell plate agrees with the Hertz and modal solution", near(fine.rebound, exact.rebound, 0.03) && near(fine.peak, exact.peak, 0.03) && near(fine.deflection, exact.deepest, 0.01), { fine, exact });
  const change = (key) => [Math.abs(rows[1][key] - rows[0][key]), Math.abs(rows[2][key] - rows[1][key])];
  add("rebound and deflection settle as the time step is halved",
    ["rebound", "deflection"].every((k) => change(k)[1] <= Math.max(change(k)[0], 1e-3 * Math.abs(rows[2][k])) && change(k)[1] < 0.01 * Math.abs(rows[2][k])), rows);

  // Momentum: read both solvers' last files.
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const last = (dir, pattern) => path.join(dir, fs.readdirSync(dir).filter((f) => pattern.test(f)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1));
  const folder = path.join(series[2].dir, "case_Post_Files");
  const balls = await parseMeshFile(last(folder, /\.post\.bin$/));
  const v = balls.fields.find((f) => f.kind === "Nodal" && f.variable === "VELOCITY" );
  // Kratos numbers the particles afresh; the file holds one.
  const speed = v?.values[v.ids.indexOf(balls.nodeIds[0]) * 3 + 2];
  add("the momentum the ball loses is what the structure receives", v !== undefined && near(speed, fine.rebound, 0.002), { ballVelocity: speed, fromForces: fine.rebound });
  const vtk = await parseMeshFile(last(path.join(series[2].dir, "vtk_output"), /^Structure_0_.*\.vtk$/));
  add("structure results are written beside the particles", vtk.fields.some((f) => f.variable === "DISPLACEMENT"), { frames: fs.readdirSync(path.join(series[2].dir, "vtk_output")).length });

  const halves = await run("two-surfaces", mesh(n, x, y, { halves: true }), ballCase(2e-5, { surfaces: ["Left", "Right"] }));
  add("two contact surfaces that share nodes act as one", near(rebound(halves), rows[1].rebound, 1e-3) && near(halves.results.maxForce.value, rows[1].peak, 1e-3), row(halves));

  const solid = await run("solid", mesh(10, 0.51, 0.505, { solid: true }), ballCase(2e-5, { surfaces: ["Top"], solid: true }));
  add("a ball bounces off the faces of a solid", rebound(solid) > 0 && rebound(solid) < SPEED && solid.results.maxDisplacement.value > 5e-5, row(solid));

  const centred = await run("on-a-node", mesh(n, 0.5, 0.5), ballCase(2e-5, { endTime: 0.004 }));
  add("a ball aimed at a mesh node is reported, because Kratos adds the force of every face around it",
    centred.results.severalFaces > SEVERAL_FACES_LIMIT && [...series, halves, solid].every((r) => r.results.severalFaces <= SEVERAL_FACES_LIMIT),
    { ...row(centred), severalFaces: centred.results.severalFaces, others: [...series, halves, solid].map((r) => r.results.severalFaces) });

  const miss = await run("too-large-step", mesh(n, x, y), ballCase(2e-3, { endTime: 0.4, speed: 50 }));
  add("a ball that gets through the plate ends the run with the reason", miss.reply.status !== "finished" && miss.results.status === "failed" && /went through|diverged/.test(miss.results.reason), { status: miss.reply.status, results: miss.results });

  fs.writeFileSync(path.join(root, "verify-particles.json"), JSON.stringify({ probe, exact, checks }, null, 2) + "\n");
  console.log(`report: ${path.join(root, "verify-particles.json")}`);
  process.exitCode = checks.every((c) => c.pass) ? 0 : 1;
}

await main();
