#!/usr/bin/env node
// Verification harness for the structural roadmap items whose code shipped
// without a real solve (former roadmap items 56, 89, 92, 95, 96, 98, 99, 103,
// 107 and 110):
//
//   56  Time-dependent values: a point load ramped linearly from 0 to P
//       produces a tip displacement history linear in time through a real
//       static solve, and a displacement driven by a generated CSV time table
//       runs through Kratos' csv_table reader.
//   89  Effective modal mass: a mass-normalised cantilever eigen solve has
//       φᵀMφ = 1 under the lumped masses modalMass.ts computes, and its first
//       bending mode carries ~61 % of the mass in the bending direction.
//   92  From-field boundary values: the PRESSURE field of a real fluid solve
//       on the cylinder tutorial mesh, mapped onto a structural surface
//       pressure, reproduces the fluid resultant force on the interface; a
//       source leaving the part uncovered is refused with its count.
//   95  Discrete conditions: a spring to the synthesized ground node adds its
//       stiffness exactly (the ground node's DISPLACEMENT fixed-flag route),
//       a point mass changes a dynamic response through its NODAL_MASS
//       assignment, and a rigid link transfers a point load across a gap.
//   96  Laminate: a symmetric [0/90]s flat plate under uniform edge load
//       matches classical lamination theory's mid-plane strain, and a ply
//       loaded to its supplied strength reads failure index 1.
//   98  Centrifugal load: a rotating annulus's radial stress at the bore
//       matches the closed-form rotating-disc stress within the mesh error.
//   99  Cyclic symmetry: a 45° (1/8) sector of a pressurised ring matches the
//       full ring's hoop stress and the Lamé closed form within mesh error.
//   103 Rayleigh damping: a cantilever released by an initial velocity decays
//       at the damping ratio the computeRayleigh helper was given, fitted from
//       the solver's tip-displacement peaks.
//   107 Stress error: zero to round-off on a constant-stress patch; a
//       two-material bar shows no interface spike; the plate-with-hole quarter
//       model falls monotonically over three refinements with the largest
//       contribution at the hole.
//   110 Shake table: on the cantilever with 2 % damping, the harmonic sweep
//       peaks at the first eigenfrequency within one sweep step with
//       amplification 1/(2ζ) = 25, and the lowest frequency approaches the
//       static deflection under the same acceleration.
//   120 Buckling: a clamped column of shells, of beams and of solids buckles at
//       Euler's load, with the higher modes at 9 and 25 times it and the error
//       falling with the mesh; a deep strip twists sideways at the published
//       lateral-torsional load, and so does FreeCAD's I-beam under a constant
//       moment; flat beam frames buckle in their plane at the closed-form load;
//       a part under tension gets no number.
//   155 Load steps: with too few steps and iterations, shells, solids, rubber and
//       a plastic bar end at the shape of 60 small steps because failed steps are
//       cut; a load the bar cannot carry stops where small steps lose it.
//   154 Frequencies under load: a pinned bar rises under tension and falls under
//       compression as the closed form says, and a load above buckling is
//       refused. A beam model gives the same.
//
// Usage:
//   node scripts/verify-structural/run.mjs [--python /usr/bin/python3]
//       [--install ~/src/Kratos/bin/Release] [--timeout 180]
//       [--out /tmp/verify-structural] [--item 56,89,92,95,96,98,99,103,107,110,120,131,steel,quake,154,155,158,159,axisymmetric,pressure,sums,hanging,eigen,surface,shells,laws]
//       [--list]
//
// Environment: KRATOS_PYTHON and KRATOS_INSTALL override the flags.
// Requires KratosMultiphysics with StructuralMechanicsApplication and
// LinearSolversApplication, plus FluidDynamicsApplication for item 92.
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
  { id: "56", describe: "time-dependent function and csv_table values through a structural static solve" },
  { id: "89", describe: "mass-normalised cantilever eigen solve and first bending effective mass ~61%" },
  { id: "92", describe: "mapped fluid pressure reproduces its resultant force; uncovered source refused" },
  { id: "95", describe: "spring-to-ground, point-mass and rigid-link conditions through a structural solve" },
  { id: "96", describe: "laminate [0/90]s plate matches CLT strain and a ply at strength reads failure index 1" },
  { id: "98", describe: "rotating annulus bore stress matches the closed-form rotating disc" },
  { id: "99", describe: "45-degree cyclic sector matches the full ring hoop stress and Lamé solution" },
  { id: "103", describe: "Rayleigh damping decay of a released cantilever through a structural dynamic solve" },
  { id: "107", describe: "stress-error patch, interface and plate-with-hole refinements through structural solves" },
  { id: "110", describe: "2% damped cantilever shake-table sweep peak, amplification and static limit" },
  { id: "120", describe: "buckling loads against Euler and lateral-torsional theory; tension gives no result" },
  { id: "131", describe: "hinged member ends pass on no moment, and a frame they leave loose is refused" },
  { id: "steel", describe: "steel member checks on solved frames: a published column, a cantilever by hand, factored load cases and turned Timoshenko beams" },
  { id: "154", describe: "frequencies of a bar under tension and compression against the closed form" },
  { id: "155", describe: "load steps that fail are solved again in shorter cuts and reach the same shape" },
  { id: "158", describe: "supports that only push: a beam on three supports, blocks that lift at one end, gaps and refusals" },
  { id: "159", describe: "energy balance of dynamic runs, and beams and shells that keep their energy" },
  { id: "axisymmetric", describe: "line, total, pressure and ring loads on an axisymmetric pipe act on the whole circumference" },
  { id: "pressure", describe: "a pressure keeps its direction in a linear analysis and pushes with its force per area, on a plane and a solid bar" },
  { id: "quake", describe: "earthquake response: one mass on a column, a uniform cantilever, a three-storey frame by hand, directions and spectra" },
  { id: "sums", describe: "loads of one kind on the same faces, points and bodies add up" },
  { id: "hanging", describe: "hexahedra and quadrilaterals refined in one place: linear fields, free fall, vibration modes and bending against whole meshes" },
  { id: "eigen", describe: "every eigenvalue solver finds the same modes of a cantilever, and the retired ones are refused" },
  { id: "surface", describe: "the stress written at the nodes: bent strips, two materials side by side, and NAFEMS LE1" },
  { id: "solver", describe: "iterative linear solvers: multigrid against a direct solver, and a run stopped when the equations are not solved" },
  { id: "zoom", describe: "a closer look at the edge of a hole: a region cut out, refined and driven by the displacements of the whole plate" },
  { id: "shells", describe: "every shell element with every law it is offered for, on a bent strip" },
  { id: "laws", describe: "every solid element gives the right force with every material law it is offered for" },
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
  return `verify-structural: run the generated structural cases for items ${ITEMS.map((it) => it.id).join(", ")} through caseRun.
Flags: --python PATH --install DIR [--timeout SECONDS] [--out DIR] [--item ${ITEMS.map((it) => it.id).join(",")}] --list`;
}

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function baseStructuralState() {
  return out("problemtype/api.js").defaultCaseState(out("problemtype/builtins/structural.js").structural.decl);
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

/** The vtk_output folder of a run (the modal harmonic sweep writes vtk_output_harmonic). */
function vtkSubdir(caseDir) {
  if (vtkSteps(caseDir, "vtk_output").length > 0) return "vtk_output";
  for (const name of fs.readdirSync(caseDir)) {
    if (name.startsWith("vtk_output_") && fs.statSync(path.join(caseDir, name)).isDirectory() && vtkSteps(caseDir, name).length > 0) return name;
  }
  return "vtk_output";
}

async function lastVtkModel(caseDir, subdir) {
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const folder = subdir ?? vtkSubdir(caseDir);
  const steps = vtkSteps(caseDir, folder);
  if (steps.length === 0) throw new Error(`the run wrote no VTK frames in ${folder}`);
  const last = steps[steps.length - 1];
  return { model: await parseMeshFile(path.join(caseDir, folder, last.file)), file: path.join(caseDir, folder, last.file), folder };
}

function nodalField(model, variable) {
  return model.fields.find((f) => f.kind === "Nodal" && f.variable === variable);
}

function nodalValue(model, variable, nodeId, component = 0) {
  const field = nodalField(model, variable);
  if (!field) throw new Error(`result carries no Nodal ${variable} field; fields=${model.fields.map((f) => `${f.kind}:${f.variable}`).join(", ")}`);
  const i = [...field.ids].indexOf(nodeId);
  if (i < 0) throw new Error(`result has no node ${nodeId} in ${variable}`);
  return field.values[i * field.components + component];
}

async function readDisplacementSeries(caseDir, nodeId, component) {
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const dir = path.join(caseDir, "vtk_output");
  const rows = [];
  for (const s of vtkSteps(caseDir)) {
    const model = await parseMeshFile(path.join(dir, s.file));
    const field = model.fields.find((f) => f.kind === "Nodal" && f.variable === "DISPLACEMENT");
    if (!field) throw new Error(`${s.file} carries no Nodal DISPLACEMENT field`);
    const i = [...field.ids].indexOf(nodeId);
    if (i < 0) throw new Error(`${s.file} has no node ${nodeId} in DISPLACEMENT`);
    rows.push({ step: s.step, file: s.file, value: field.values[i * field.components + component] });
  }
  return rows;
}

async function finalDisplacement(caseDir, nodeId) {
  const series = {};
  for (const component of [0, 1, 2]) {
    const rows = await readDisplacementSeries(caseDir, nodeId, component);
    if (rows.length === 0) throw new Error("the run wrote no vtk_output files");
    series[component] = rows[rows.length - 1].value;
  }
  return [series[0], series[1], series[2]];
}

function makeRunner(opts, root) {
  const { serializeCase, caseFilePath } = out("problemtype/caseFile.js");
  const { caseRun } = out("mcp/caseTools.js");
  let serial = 0;
  return async (label, mesh, state) => {
    const dir = path.join(root, `${String(++serial).padStart(2, "0")}-${label.replace(/[^A-Za-z0-9._-]+/g, "-")}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const meshPath = path.join(dir, "case.mdpa");
    writeFile(meshPath, mesh);
    writeFile(caseFilePath(meshPath), serializeCase(state));
    const started = Date.now();
    const reply = await caseRun({
      meshPath,
      ...(opts.python ? { python: opts.python } : {}),
      ...(opts.install ? { installPath: opts.install } : {}),
      waitSeconds: Math.min(Math.max(30, opts.timeout), 600),
      generate: true,
      force: true,
      problemtype: opts.problemtype ?? "structural",
    });
    const status = String(reply.status ?? "?");
    if (status !== "finished" || (reply.exitCode !== undefined && reply.exitCode !== 0)) {
      throw new Error(`${label} ended ${status}${reply.exitCode !== undefined ? ` (exit ${reply.exitCode})` : ""}: ${reply.message ?? "no message"}\n${lastLog(dir)}`);
    }
    return { dir, meshPath, seconds: Math.round((Date.now() - started) / 10) / 100, reply };
  };
}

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

const TETRA_WITH_GAP_NODE = TETRA_MESH.replace(
  "4 0 0 1\nEnd Nodes",
  "4 0 0 1\n5 2 0 1\nEnd Nodes"
).replace(
  "End SubModelPart\nBegin SubModelPart Fixed",
  `End SubModelPart
Begin SubModelPart Master
Begin SubModelPartNodes
4
End SubModelPartNodes
End SubModelPart
Begin SubModelPart Slave
Begin SubModelPartNodes
5
End SubModelPartNodes
End SubModelPart
Begin SubModelPart Fixed`
);

function steelState({ dynamic = false, timeStep = 0.25, endTime = 1 } = {}) {
  const s = baseStructuralState();
  Object.assign(s.values.problem, {
    solverType: dynamic ? "dynamic" : "static",
    ...(dynamic ? { schemeType: "newmark" } : {}),
    timeStep,
    startTime: 0,
    endTime,
  });
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
  return s;
}

function passChecks() {
  const checks = [];
  const add = (name, pass, detail) => {
    checks.push({ name, pass: !!pass, ...(detail !== undefined ? { detail } : {}) });
    console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ""}`);
  };
  return { checks, add };
}

async function verify56(run) {
  const { checks, add } = passChecks();
  // 1. Static ramp: F(t) = 1000*t over the case, solved at t = 0.25, 0.5, 0.75, 1.
  {
    const s = steelState({ timeStep: 0.25, endTime: 1 });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: "1000*t", direction: [0, 0, -1] } },
    ];
    const r = await run("56-ramp-load", TETRA_MESH, s);
    const uz = await readDisplacementSeries(r.dir, 4, 2);
    const first = uz[0]?.value ?? NaN;
    const maxDeviation = Math.max(...uz.map((row, i) => Math.abs(row.value / first - (i + 1)) / (i + 1)));
    add(
      "a point load ramped linearly in t produces a tip displacement linear in time",
      uz.length === 4 && Number.isFinite(first) && first < 0 && maxDeviation < 1e-3,
      { steps: uz.length, values: uz.map((x) => x.value), maxRelativeDeviation: maxDeviation }
    );
  }
  // 2. Table-driven displacement: the generated CSV feeds Kratos' csv_table reader.
  {
    const table = "0,0; 0.5,0.005; 1,0.01";
    const s = steelState({ timeStep: 0.25, endTime: 1 });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "displacement", smpPath: "Loaded", values: { value: [{ table }, 0, 0], constrained: [true, true, true] } },
    ];
    const r = await run("56-csv-table", TETRA_MESH, s);
    const ux = await readDisplacementSeries(r.dir, 4, 0);
    const expected = [0.0025, 0.005, 0.0075, 0.01];
    const maxError = Math.max(...ux.map((row, i) => Math.abs(row.value - expected[i])));
    const csv = fs.readdirSync(r.dir).find((f) => f.endsWith(".csv"));
    const csvText = csv ? fs.readFileSync(path.join(r.dir, csv), "utf8") : "";
    const pp = parseProject(r.dir);
    const value = pp.processes.constraints_process_list
      .flatMap((p) => (Array.isArray(p.Parameters?.value) ? p.Parameters.value : []))
      .find((v) => v && typeof v === "object" && v.name === "csv_table");
    add(
      "a time table written as csv_table + CSV drives the displacement through a real solve",
      ux.length === 4 && maxError < 1e-7 && csvText.trim().split("\n").length === 3 && value?.delimiter === "," && value?.skiprows === 0,
      { steps: ux.length, values: ux.map((x) => x.value), csv, maxError }
    );
  }
  return checks;
}

function cantileverMesh(nx = 16, ny = 2, nz = 2, L = 10, ly = 1, lz = 1) {
  const id = (i, j, k) => 1 + i + (nx + 1) * (j + (ny + 1) * k);
  const nodes = [];
  let s = "Begin Properties 0\nEnd Properties\nBegin Nodes\n";
  for (let k = 0; k <= nz; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        nodes.push({ id: id(i, j, k), i, j, k });
        s += `${id(i, j, k)} ${(i * L) / nx} ${(j * ly) / ny} ${(k * lz) / nz}\n`;
      }
  s += "End Nodes\nBegin Elements Element3D8N\n";
  let e = 1;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = id(i, j, k), b = id(i + 1, j, k), c = id(i + 1, j + 1, k), d = id(i, j + 1, k);
        const e2 = id(i, j, k + 1), f = id(i + 1, j, k + 1), g = id(i + 1, j + 1, k + 1), h = id(i, j + 1, k + 1);
        s += `${e++} 0 ${a} ${b} ${c} ${d} ${e2} ${f} ${g} ${h}\n`;
      }
  s += "End Elements\n";
  s += "Begin SubModelPart Parts\nBegin SubModelPartNodes\n" + nodes.map((n) => n.id).join("\n") + "\nEnd SubModelPartNodes\n";
  s += "Begin SubModelPartElements\n" + Array.from({ length: e - 1 }, (_, i) => i + 1).join("\n") + "\nEnd SubModelPartElements\nEnd SubModelPart\n";
  s += "Begin SubModelPart Fixed\nBegin SubModelPartNodes\n" + nodes.filter((n) => n.i === 0).map((n) => n.id).join("\n") + "\nEnd SubModelPartNodes\nEnd SubModelPart\n";
  const tip = nodes.find((n) => n.i === nx && n.j === 0 && n.k === 0).id;
  return { mesh: s, tip };
}

async function verify89(run) {
  const { checks, add } = passChecks();
  const { mesh } = cantileverMesh();
  const s = baseStructuralState();
  Object.assign(s.values.problem, {
    solverType: "eigen_value",
    eigenCount: 3,
    eigenNormalizeEigenvectors: true,
    eigenSolver: "eigen_eigensystem",
  });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 1, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  const r = await run("89-cantilever-eigen", mesh, s);
  const eigDir = path.join(r.dir, "EigenResults");
  const files = fs.existsSync(eigDir)
    ? fs.readdirSync(eigDir).filter((f) => f.endsWith(".post.bin")).sort((a, b) => {
        const na = Number(a.match(/_(\d+)\.post\.bin$/)?.[1] ?? 0), nb = Number(b.match(/_(\d+)\.post\.bin$/)?.[1] ?? 0);
        return na - nb;
      })
    : [];
  if (files.length === 0) throw new Error(`eigen run wrote no EigenResults/*.post.bin\n${lastLog(r.dir)}`);
  const firstFile = path.join(eigDir, files[0]);
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const model = await parseMeshFile(firstFile);
  const { modalMassTable, lumpedNodalMasses } = out("parser/modalMass.js");
  const table = modalMassTable(
    model,
    model.fields.map((field, i) => ({ label: field.variable, frameIndex: i, field })),
    { density: 1 }
  );
  const rows = table.rows;
  const normsOk = rows.length === 3 && rows.every((row) => row.normalised && Math.abs((row.modalMassNorm ?? 0) - 1) <= 0.05);
  const bending = rows[0]?.fraction ? Math.max(...rows[0].fraction) : NaN;
  const lateral = rows[0]?.fraction ? rows[0].fraction[0] : NaN;
  add(
    "all three solver eigenvectors are mass-normalised (lumped φᵀMφ = 1)",
    normsOk,
    { modes: rows.length, modalMassNorm: rows.map((row) => row.modalMassNorm), totalMass: table.totalMass }
  );
  add(
    "the first bending mode carries ~61 % of the mass in its bending direction",
    Number.isFinite(bending) && Math.abs(bending - 0.6127) <= 0.03 && (lateral ?? 0) < 0.01,
    { fraction: rows[0]?.fraction, closedForm: 0.6127, eigenFiles: files.length }
  );
  // Exercise the public case_modes reader on the same solver-written post file.
  const { caseModes } = out("mcp/tools.js");
  const viaTool = await caseModes({ path: firstFile, density: 1 });
  const toolRow = viaTool.modes[0];
  add(
    "case_modes reads the solver-written eigen post file with the same normalisation and fraction",
    viaTool.modes.length === 1 && toolRow.normalised === true && Math.abs((toolRow.modalMassNorm ?? 0) - 1) <= 0.05 &&
      Math.abs(Math.max(...(toolRow.fraction ?? [0])) - 0.6127) <= 0.03,
    { modalMassNorm: toolRow.modalMassNorm, fraction: toolRow.fraction, totalMass: viaTool.totalMass }
  );
  return checks;
}

async function verify95(run) {
  const { checks, add } = passChecks();
  const F = 1000;
  // 1. Spring to ground: adding the parallel stiffness changes the node displacement exactly.
  const refState = steelState({ timeStep: 0.25, endTime: 1 });
  refState.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: F, direction: [0, 0, -1] } },
  ];
  const ref = await run("95-reference", TETRA_MESH, refState);
  const u0 = (await finalDisplacement(ref.dir, 4))[2];
  const kBody = F / Math.abs(u0);
  const kSpring = 5e10;
  const springState = steelState({ timeStep: 0.25, endTime: 1 });
  springState.assignments = [
    ...refState.assignments,
    { conditionId: "spring", smpPath: "Loaded", values: { stiffness: [0, 0, kSpring] } },
  ];
  const spring = await run("95-spring", TETRA_MESH, springState);
  const u1 = (await finalDisplacement(spring.dir, 4))[2];
  const expectedU1 = -F / (kBody + kSpring);
  const springErr = Math.abs(u1 - expectedU1) / Math.abs(expectedU1);
  const ground = await finalDisplacement(spring.dir, 5);
  const springPP = parseProject(spring.dir);
  const elementAssign = springPP.processes.list_other_processes?.find(
    (p) => p.process_name === "AssignVectorVariableToElementProcess" && p.Parameters?.variable_name === "NODAL_DISPLACEMENT_STIFFNESS"
  );
  add(
    "a spring to ground adds its stiffness exactly; the synthesized ground node is fixed",
    springErr < 1e-3 && ground.every((v) => Math.abs(v) < 1e-15) &&
      Math.abs((elementAssign?.Parameters?.value?.[2] ?? NaN) - kSpring) < 1e-6 &&
      springPP.solver_settings.rotation_dofs === true,
    { u0, u1, expectedU1, relativeError: springErr, groundNode: 5, groundDisplacement: ground, kBody }
  );

  // 2. Point mass: a dynamic solve with NODAL_MASS assigned to the element changes the response.
  const dynamicState = (mass) => {
    const s = steelState({ dynamic: true, timeStep: 1e-4, endTime: 5e-4 });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "pointLoad", smpPath: "Loaded", values: { modulus: F, direction: [0, 0, -1] } },
      ...(mass ? [{ conditionId: "pointMass", smpPath: "Loaded", values: { mass } }] : []),
    ];
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 1e-9, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
    return s;
  };
  const noMass = await run("95-no-point-mass", TETRA_MESH, dynamicState(0));
  const withMass = await run("95-point-mass", TETRA_MESH, dynamicState(10));
  const uNoMass = (await finalDisplacement(noMass.dir, 4))[2];
  const uMass = (await finalDisplacement(withMass.dir, 4))[2];
  const massPP = parseProject(withMass.dir);
  const massAssign = massPP.processes.list_other_processes?.find(
    (p) => p.process_name === "AssignScalarVariableToElementsProcess" && p.Parameters?.variable_name === "NODAL_MASS"
  );
  add(
    "a point mass runs through the structural dynamic solve and changes the response via NODAL_MASS",
    Number.isFinite(uNoMass) && Number.isFinite(uMass) &&
      Math.abs(uMass - uNoMass) / Math.max(Math.abs(uNoMass), 1e-30) > 0.01 &&
      massAssign?.Parameters?.value === 10,
    { withoutMass: uNoMass, withMass: uMass, massProcess: massAssign?.Parameters?.value }
  );

  // 3. Rigid link across a gap: loading the isolated slave node equals loading its fixed-body master.
  const linkState = steelState({ timeStep: 0.25, endTime: 1 });
  linkState.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "pointLoad", smpPath: "Slave", values: { modulus: F, direction: [0, 0, -1] } },
    { conditionId: "rigidLink", smpPath: "Slave", values: { masterPart: "Master" } },
  ];
  const link = await run("95-rigid-link", TETRA_WITH_GAP_NODE, linkState);
  const linkMaster = await finalDisplacement(link.dir, 4);
  const linkSlave = await finalDisplacement(link.dir, 5);
  const refMaster = await finalDisplacement(ref.dir, 4);
  const linkErr = Math.abs(linkSlave[2] - refMaster[2]) / Math.abs(refMaster[2]);
  const masterErr = Math.abs(linkMaster[2] - refMaster[2]) / Math.abs(refMaster[2]);
  add(
    "a rigid link across a gap transfers the point load and ties the slave node to its master",
    Number.isFinite(linkSlave[2]) && linkErr < 1e-4 && masterErr < 1e-4,
    { masterDisplacement: linkMaster, slaveDisplacement: linkSlave, referenceMaster: refMaster, relativeError: linkErr }
  );
  // Two cantilevers end to end, the second one offset, joined by a rigid link: u = u_m + θ_m × d.
  const E = 2e11, I = 1e-7, area = 1e-3, J = 2e-7, G = E / 2.6, offset = [0, 0.3, 0.3], n = 4;
  const beamNodes = [0, 1].flatMap((b) => Array.from({ length: n + 1 }, (_, i) => [1 + i + b * (n + 1), b + i / n, b * offset[1], b * offset[2]]));
  const beams = blockMesh(beamNodes, [0, 1].flatMap((b) => Array.from({ length: n }, (_, i) => [1 + i + b * (n + 1), 2 + i + b * (n + 1)])), "Element3D2N", { Base: ([id]) => id === 1, End: ([id]) => id === n + 1, Start: ([id]) => id === n + 2, Tip: ([id]) => id === 2 * n + 2 });
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], plus = (...v) => [0, 1, 2].map((k) => v.reduce((sum, w) => sum + w[k], 0));
  const cantilever = (F, M) => ({
    move: [F[0] / (E * area), F[1] / (3 * E * I) + M[2] / (2 * E * I), F[2] / (3 * E * I) - M[1] / (2 * E * I)],
    turn: [M[0] / (G * J), M[1] / (E * I) - F[2] / (2 * E * I), M[2] / (E * I) + F[1] / (2 * E * I)],
  });
  for (const F of [[0, 0, -100], [0, 100, 0], [100, 0, 0]]) {
    const s = baseStructuralState(), size = Math.hypot(...F);
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "CrLinearBeamElement", timeStep: 1, endTime: 1 });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Base", { value: [0, 0, 0], constrained: true }], ["rotation", "Base", { value: [0, 0, 0], constrained: true }], ["rigidLink", "Start", { masterPart: "End" }], ["pointLoad", "Tip", { modulus: size, direction: F.map((v) => v / size) }]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Parts", lawId: "beam_3d", values: { YOUNG_MODULUS: E, POISSON_RATIO: 0.3, DENSITY: 7850, CROSS_AREA: area, I22: I, I33: I, TORSIONAL_INERTIA: J } }];
    const { model } = await lastVtkModel((await run(`95-beams-${F.join("-")}`, beams, s)).dir);
    const first = cantilever(F, cross(plus([1, 0, 0], offset), F)), want = plus(first.move, cross(first.turn, plus(offset, [1, 0, 0])), cantilever(F, [0, 0, 0]).move);
    const got = [0, 1, 2].map((k) => nodalValue(model, "DISPLACEMENT", 2 * n + 2, k));
    add(`two beams joined by a rigid link move as by hand under ${F.join(", ")} N`, got.every((v, k) => Math.abs(v - want[k]) < 1e-5 * Math.hypot(...want)), { got, want });
  }
  return checks;
}

async function verify103(run) {
  const { checks, add } = passChecks();
  const { computeRayleigh } = out("problemtype/rayleighHelper.js");
  const { mesh, tip } = cantileverMesh();
  // First bending frequency of this 16x2x2 hexahedron cantilever (E=2e11, rho=7850, L=10).
  const f1 = 8.908;
  const targetZeta = 0.05;
  const coeffs = computeRayleigh({ zeta: targetZeta, f1, f2: 2 * f1 });
  if ("problem" in coeffs) throw new Error(`computeRayleigh refused the test inputs: ${coeffs.problem}`);
  const dt = 0.0025;
  const endTime = 0.6;
  const s = steelState({ dynamic: true, timeStep: dt, endTime });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "initialVelocity", smpPath: "Parts", values: { value: [0, "sin(pi*x/20)", 0], constrained: false } },
  ];
  Object.assign(s.values.problem, { schemeType: "newmark", rayleighAlpha: coeffs.alpha, rayleighBeta: coeffs.beta });
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  s.output = { ...s.output, controlType: "step", interval: 2, nodalVariables: ["DISPLACEMENT"] };
  const r = await run("103-rayleigh-damping", mesh, s);
  const rows = await readDisplacementSeries(r.dir, tip, 1);
  const pp = parseProject(r.dir);
  const settings = pp.solver_settings;
  const values = rows.map((row) => row.value);
  const peaks = [];
  for (let i = 1; i < values.length - 1; i++) {
    if (values[i] > values[i - 1] && values[i] >= values[i + 1] && values[i] > 0) {
      // Parabolic refinement of the peak amplitude and time around the sample.
      const y0 = values[i - 1], y1 = values[i], y2 = values[i + 1];
      const denom = y0 - 2 * y1 + y2;
      const delta = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
      const amp = y1 - 0.25 * (y0 - y2) * delta;
      peaks.push({ t: (rows[i].step + delta) * dt, amp });
    }
  }
  // Regression of ln(amplitude) against time gives the exponential decay rate
  // -zeta*omega_n; use all peaks after the first quarter cycle to skip the
  // startup transient of the initial-velocity release.
  const use = peaks.filter((p) => p.t > 0.05);
  if (use.length >= 3) {
    const xs = use.map((p) => p.t);
    const ys = use.map((p) => Math.log(p.amp));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0, den = 0;
    xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
    const slope = num / den;
    const measured = -slope / (2 * Math.PI * f1);
    const relErr = Math.abs(measured - targetZeta) / targetZeta;
    add(
      "a cantilever released from an initial velocity decays at the helper's damping ratio",
      relErr <= 0.05 && Math.abs(settings.rayleigh_alpha - coeffs.alpha) < 1e-12 && Math.abs(settings.rayleigh_beta - coeffs.beta) < 1e-15,
      {
        targetZeta,
        measuredZeta: measured,
        relativeError: relErr,
        alpha: coeffs.alpha,
        beta: coeffs.beta,
        peaks: use.map((p) => [Number(p.t.toFixed(4)), Number(p.amp.toExponential(4))]),
        steps: rows.length,
        seconds: r.seconds,
      }
    );
  } else {
    add("a cantilever released from an initial velocity decays at the helper's damping ratio", false, { peaks: peaks.length, samples: values.length });
  }
  return checks;
}

/** Shift only the Begin Nodes coordinates of an MDPA (used by item 92's refusal check). */
function shiftedMeshText(text, dx, dy) {
  const lines = text.split(/\r?\n/);
  let inNodes = false;
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^Begin\s+Nodes\b/.test(t)) {
      inNodes = true;
      out.push(line);
      continue;
    }
    if (/^End\s+Nodes\b/.test(t)) {
      inNodes = false;
      out.push(line);
      continue;
    }
    if (inNodes && t && !t.startsWith("//")) {
      const m = /^(\d+)\s+(\S+)\s+(\S+)\s+(\S+)$/.exec(t);
      if (m) {
        out.push(`  ${m[1]} ${Number(m[2]) + dx} ${Number(m[3]) + dy} ${m[4]}`);
        continue;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

/**
 * Plane-stress element stress sampled at each quad centroid from a VTK result's
 * Nodal DISPLACEMENT field. Returns the per-element hoop/radial components in
 * polar coordinates about the origin, plus the centroid (used by items 98/99).
 */
function planeStressQuadRows(model, E, nu) {
  const disp = nodalField(model, "DISPLACEMENT");
  if (!disp) throw new Error("result carries no Nodal DISPLACEMENT field");
  const dRow = new Map();
  for (let i = 0; i < disp.ids.length; i++) dRow.set(disp.ids[i], i);
  const coord = new Map();
  for (let i = 0; i < model.nodeCount; i++) {
    coord.set(model.nodeIds[i], [model.coords[i * 3], model.coords[i * 3 + 1]]);
  }
  const blk = model.blocks.find((b) => b.kind === "Elements");
  if (!blk) throw new Error("result has no Elements block");
  const rows = [];
  for (let e = 0; e < blk.count; e++) {
    const nids = [0, 1, 2, 3].map((k) => blk.connectivity[e * 4 + k]);
    const pts = nids.map((id) => coord.get(id));
    if (pts.some((p) => !p)) throw new Error(`element ${blk.entityIds[e]} references a missing node`);
    const cx = pts.reduce((a, p) => a + p[0], 0) / 4;
    const cy = pts.reduce((a, p) => a + p[1], 0) / 4;
    const r = Math.hypot(cx, cy);
    const th = Math.atan2(cy, cx);
    const dNdxi = [-0.25, 0.25, 0.25, -0.25];
    const dNdeta = [-0.25, -0.25, 0.25, 0.25];
    let j11 = 0, j12 = 0, j21 = 0, j22 = 0;
    const U = [], V = [];
    for (let k = 0; k < 4; k++) {
      j11 += dNdxi[k] * pts[k][0];
      j12 += dNdxi[k] * pts[k][1];
      j21 += dNdeta[k] * pts[k][0];
      j22 += dNdeta[k] * pts[k][1];
      const row = dRow.get(nids[k]);
      if (row === undefined) throw new Error(`node ${nids[k]} has no DISPLACEMENT value`);
      U.push(disp.values[row * disp.components]);
      V.push(disp.values[row * disp.components + 1]);
    }
    const det = j11 * j22 - j12 * j21;
    const inv = 1 / det;
    let exx = 0, eyy = 0, gxy = 0;
    for (let k = 0; k < 4; k++) {
      const dNdx = (j22 * dNdxi[k] - j12 * dNdeta[k]) * inv;
      const dNdy = (-j21 * dNdxi[k] + j11 * dNdeta[k]) * inv;
      exx += dNdx * U[k];
      eyy += dNdy * V[k];
      gxy += dNdy * U[k] + dNdx * V[k];
    }
    const sxx = E / (1 - nu * nu) * (exx + nu * eyy);
    const syy = E / (1 - nu * nu) * (eyy + nu * exx);
    const sxy = E / (2 * (1 + nu)) * gxy;
    const c = Math.cos(th), sn = Math.sin(th);
    const hoop = sxx * sn * sn + syy * c * c - 2 * sxy * sn * c;
    const radial = sxx * c * c + syy * sn * sn + 2 * sxy * sn * c;
    rows.push({ e, r, th, cx, cy, hoop, radial, exx, eyy, gxy });
  }
  return rows;
}

async function verify92(run, ctx) {
  const { checks, add } = passChecks();
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const { caseGenerate } = out("mcp/caseTools.js");
  const { serializeCase, caseFilePath } = out("problemtype/caseFile.js");
  const { defaultCaseState } = out("problemtype/api.js");
  const MESH = fs.readFileSync(path.join(ROOT, "example", "MDPA", "cylinder_Fluid.mdpa"), "utf8");
  const runFluid = ctx.makeRun("fluid");

  // A real fluid solve on the cylinder tutorial mesh, writing PRESSURE.
  const fstate = defaultCaseState(out("problemtype/builtins/fluid.js").fluid.decl);
  Object.assign(fstate.values.problem, {
    strategy: "monolithic",
    elementType: "qsvms",
    timeScheme: "bossak",
    timeStepMode: "fixed",
    timeStep: 0.1,
    startTime: 0,
    endTime: 0.3,
  });
  fstate.assignments = [
    { conditionId: "parts", smpPath: "Parts_Fluid", values: {} },
    { conditionId: "inlet", smpPath: "AutomaticInlet2D_Fluid_Left_Wall", values: { modulus: 0.1, direction: "x" } },
    { conditionId: "outlet", smpPath: "Outlet2D_Fluid_Right_Wall", values: { value: 0, hydrostatic: false } },
    { conditionId: "slip", smpPath: "Slip2D", values: {} },
    { conditionId: "noSlip", smpPath: "NoSlip2D_Fluid_Interface", values: {} },
  ];
  fstate.materials = [{ smpPath: "Parts_Fluid", lawId: "newtonian_2d", values: { DENSITY: 1000, DYNAMIC_VISCOSITY: 0.6 } }];
  fstate.output = { ...fstate.output, controlType: "step", interval: 1, nodalVariables: ["VELOCITY", "PRESSURE"] };
  const fluidRun = await runFluid("92-fluid", MESH, fstate);
  const fluidFolder = vtkSubdir(fluidRun.dir);
  const fluidSteps = vtkSteps(fluidRun.dir, fluidFolder);
  if (fluidSteps.length === 0) throw new Error("the fluid run wrote no vtk_output frames");
  const fluidVtkFile = path.join(fluidRun.dir, fluidFolder, fluidSteps[fluidSteps.length - 1].file);
  const fluidVtk = await parseMeshFile(fluidVtkFile);

  const source = parseMdpa(MESH);
  const nodeCoord = new Map();
  for (let i = 0; i < source.nodeCount; i++) nodeCoord.set(source.nodeIds[i], [source.coords[i * 3], source.coords[i * 3 + 1]]);
  const condBlock = source.blocks.find((b) => b.kind === "Conditions");
  if (!condBlock) throw new Error("cylinder_Fluid.mdpa carries no Conditions block");
  const condStride = condBlock.stride ?? Math.round(condBlock.connectivity.length / condBlock.count);
  const condById = new Map();
  for (let i = 0; i < condBlock.count; i++) {
    condById.set(condBlock.entityIds[i], Array.from({ length: condStride }, (_, k) => condBlock.connectivity[i * condStride + k]));
  }
  const interfacePart = source.subModelParts.find((p) => p.name === "NoSlip2D_Fluid_Interface");
  if (!interfacePart) throw new Error("cylinder_Fluid.mdpa has no NoSlip2D_Fluid_Interface part");
  const pressure = nodalField(fluidVtk, "PRESSURE");
  if (!pressure) throw new Error("fluid result carries no Nodal PRESSURE field");
  const pById = new Map();
  for (let i = 0; i < pressure.ids.length; i++) pById.set(pressure.ids[i], pressure.values[i * pressure.components]);
  const interfaceIds = Array.from(interfacePart.nodeIds);
  const interfaceCoords = interfaceIds.map((id) => nodeCoord.get(id));
  const center = [
    interfaceCoords.reduce((a, p) => a + p[0], 0) / interfaceCoords.length,
    interfaceCoords.reduce((a, p) => a + p[1], 0) / interfaceCoords.length,
  ];
  let fx = 0, fy = 0, perimeter = 0, pAbsMean = 0;
  for (const cid of interfacePart.conditionIds) {
    const conn = condById.get(cid);
    if (!conn || conn.length < 2) continue;
    const A = nodeCoord.get(conn[0]), B = nodeCoord.get(conn[1]);
    const p0 = pById.get(conn[0]), p1 = pById.get(conn[1]);
    if (!A || !B || p0 === undefined || p1 === undefined) throw new Error(`interface condition ${cid} lacks node/pressure data`);
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const len = Math.hypot(dx, dy);
    let nx = dy / len, ny = -dx / len;
    const mx = 0.5 * (A[0] + B[0]), my = 0.5 * (A[1] + B[1]);
    if ((center[0] - mx) * nx + (center[1] - my) * ny < 0) { nx = -nx; ny = -ny; }
    const pAvg = 0.5 * (p0 + p1);
    fx += pAvg * len * nx;
    fy += pAvg * len * ny;
    perimeter += len;
    pAbsMean += Math.abs(pAvg) * len;
  }

  // Structural case mapping the fluid result's PRESSURE onto surface pressure.
  const sstate = baseStructuralState();
  Object.assign(sstate.values.problem, { solverType: "static", elementBase: "SmallDisplacementElement" });
  sstate.assignments = [
    { conditionId: "parts", smpPath: "Parts_Fluid", values: {} },
    { conditionId: "displacement", smpPath: "AutomaticInlet2D_Fluid_Left_Wall", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "displacement", smpPath: "Outlet2D_Fluid_Right_Wall", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "displacement", smpPath: "Slip2D", values: { value: [0, 0, 0], constrained: true } },
    {
      conditionId: "surfacePressure",
      smpPath: "NoSlip2D_Fluid_Interface",
      values: { value: { fieldSource: { file: fluidVtkFile, field: "PRESSURE", match: "same" } } },
    },
  ];
  sstate.materials = [
    { smpPath: "Parts_Fluid", lawId: "linear_elastic_plane_stress", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, THICKNESS: 1 } },
  ];
  sstate.output = { ...sstate.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
  const srun = await run("92-field-pressure", MESH, sstate);
  const { model: svtk } = await lastVtkModel(srun.dir);
  const reaction = nodalField(svtk, "REACTION");
  if (!reaction) throw new Error("structural result carries no Nodal REACTION field");
  const rRow = new Map();
  for (let i = 0; i < reaction.ids.length; i++) {
    rRow.set(reaction.ids[i], [reaction.values[i * reaction.components], reaction.values[i * reaction.components + 1]]);
  }
  const fixedNames = ["AutomaticInlet2D_Fluid_Left_Wall", "Outlet2D_Fluid_Right_Wall", "Slip2D"];
  const fixedNodes = new Set();
  for (const name of fixedNames) {
    const part = source.subModelParts.find((p) => p.name === name);
    if (!part) throw new Error(`cylinder_Fluid.mdpa has no ${name} part`);
    for (const id of part.nodeIds) fixedNodes.add(id);
  }
  let rx = 0, ry = 0;
  for (const id of fixedNodes) {
    const r = rRow.get(id) ?? [0, 0];
    rx += r[0];
    ry += r[1];
  }
  const pp = parseProject(srun.dir);
  const prep = JSON.parse(fs.readFileSync(path.join(srun.dir, "kkss-preparation-v1.json"), "utf8"));
  const inputName = pp.solver_settings?.model_import_settings?.input_filename ?? "case";
  const solverMesh = path.join(srun.dir, inputName.endsWith(".mdpa") ? inputName : `${inputName}.mdpa`);
  const solverMeshText = fs.existsSync(solverMesh) ? fs.readFileSync(solverMesh, "utf8") : "";
  const caseModel = solverMeshText ? parseMdpa(solverMeshText) : undefined;
  const sampledPressure = caseModel ? nodalField(caseModel, "POSITIVE_FACE_PRESSURE") : undefined;
  const sourceStat = Array.isArray(prep.fieldSources) ? prep.fieldSources[0] : undefined;
  const coverageOk = sourceStat && sourceStat.covered === interfaceIds.length && sourceStat.total === interfaceIds.length;
  const relErr = Math.abs(rx - fx) + Math.abs(ry - fy) === 0 ? 0 : Math.hypot(rx - fx, ry - fy) / Math.hypot(fx, fy);
  const mappingOk =
    relErr < 1e-4 &&
    coverageOk &&
    Array.isArray(pp.processes?.loads_process_list) &&
    pp.processes.loads_process_list.length === 0 &&
    !!sampledPressure &&
    sampledPressure.ids.length > 0;
  add(
    "a fluid pressure field mapped from the cylinder tutorial reproduces its resultant force on the structural interface",
    mappingOk,
    {
      interfaceNodes: interfaceIds.length,
      covered: sourceStat?.covered,
      total: sourceStat?.total,
      fluidResultant: [fx, fy],
      structuralReaction: [rx, ry],
      relativeError: relErr,
      loadsProcesses: pp.processes?.loads_process_list?.length,
      sampledNodalData: !!sampledPressure,
      meanAbsPressure: pAbsMean / perimeter,
      perimeter,
    }
  );

  let refusal = "";
  try {
    const dir = path.join(ctx.root, "92-uncovered-refusal");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const meshPath = path.join(dir, "case.mdpa");
    writeFile(meshPath, shiftedMeshText(MESH, 100, 100));
    const bad = baseStructuralState();
    Object.assign(bad.values.problem, { solverType: "static" });
    bad.assignments = [
      { conditionId: "parts", smpPath: "Parts_Fluid", values: {} },
      { conditionId: "displacement", smpPath: "AutomaticInlet2D_Fluid_Left_Wall", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "displacement", smpPath: "Outlet2D_Fluid_Right_Wall", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "displacement", smpPath: "Slip2D", values: { value: [0, 0, 0], constrained: true } },
      {
        conditionId: "surfacePressure",
        smpPath: "NoSlip2D_Fluid_Interface",
        values: { value: { fieldSource: { file: fluidVtkFile, field: "PRESSURE", match: "spatial", maxUnmatchedFraction: 0.05 } } },
      },
    ];
    bad.materials = [
      { smpPath: "Parts_Fluid", lawId: "linear_elastic_plane_stress", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, THICKNESS: 1 } },
    ];
    writeFile(caseFilePath(meshPath), serializeCase(bad));
    await caseGenerate({ meshPath, problemtype: "structural" });
  } catch (e) {
    refusal = e instanceof Error ? e.message : String(e);
  }
  const count = /leaves (\d+)\/(\d+) nodes uncovered/.exec(refusal);
  const refusalOk = !!count && Number(count[1]) === interfaceIds.length && Number(count[2]) === interfaceIds.length && /100\.0% exceeds/.test(refusal);
  add(
    "a non-covering source is refused with the uncovered count",
    refusalOk,
    { uncovered: count ? Number(count[1]) : undefined, total: count ? Number(count[2]) : undefined, message: refusal.slice(0, 320) }
  );

  // A support taken from a result: a bar pulled by 1 mm, then the same bar on a
  // finer mesh whose end takes its displacement from that result.
  const bar = (nx, ny, nz) => {
    const ends = [];
    for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) ends.push(1 + nx + (nx + 1) * (j + (ny + 1) * k));
    return `${cantileverMesh(nx, ny, nz).mesh}Begin SubModelPart Loaded\nBegin SubModelPartNodes\n${ends.join("\n")}\nEnd SubModelPartNodes\nEnd SubModelPart\n`;
  };
  const pulled = async (name, mesh, value, problem) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", elementBase: "SmallDisplacementElement", ...problem });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
      { conditionId: "displacement", smpPath: "Loaded", values: { value } },
    ];
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0 } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
    const r = await run(name, mesh, s);
    const { model, file } = await lastVtkModel(r.dir);
    const reaction = nodalField(model, "REACTION");
    let pull = 0;
    for (let i = 0; i < reaction.ids.length; i++) pull += Math.max(0, reaction.values[i * reaction.components]);
    const { parseMeshFile } = out("parser/meshFileParser.js");
    const moved = [];
    for (const step of vtkSteps(r.dir)) {
      const u = nodalField(await parseMeshFile(path.join(r.dir, vtkSubdir(r.dir), step.file)), "DISPLACEMENT");
      moved.push(Math.max(...u.values));
    }
    return { pull, file, moved };
  };
  const coarse = await pulled("92-pulled-typed", bar(4, 1, 1), [0.001, 0, 0]);
  const fine = await pulled("92-pulled-field", bar(8, 2, 2), { fieldSource: { file: coarse.file, field: "DISPLACEMENT", match: "spatial" } });
  const force = (2.1e11 * 1 * 0.001) / 10; // E·A·u/L
  add(
    "a prescribed displacement taken from another result is held, and pulls with the force E·A·u/L",
    [coarse.pull, fine.pull].every((f) => Math.abs(f / force - 1) < 1e-4),
    { expected: force, typed: coarse.pull, fromField: fine.pull }
  );
  const steps = await pulled("92-pulled-steps", bar(8, 2, 2), { fieldSource: { file: coarse.file, field: "DISPLACEMENT", match: "spatial" } }, { analysisType: "non_linear", loadSteps: 4 });
  add(
    "a displacement taken from another result rises with load steps",
    steps.moved.length === 4 && steps.moved.every((u, i) => Math.abs(u / (0.00025 * (i + 1)) - 1) < 1e-5) && Math.abs(steps.pull / force - 1) < 1e-4,
    { moved: steps.moved, pull: steps.pull }
  );
  return checks;
}

async function verify96(run) {
  const { checks, add } = passChecks();
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { plyFailureModel } = out("parser/plyFailure.js");
  const nx = 4, ny = 4, L = 1, H = 1, h = H / ny;
  const id = (i, j) => 1 + i + (nx + 1) * j;
  const nodes = [];
  let mesh = "Begin Properties 0\nEnd Properties\nBegin Nodes\n";
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      nodes.push({ id: id(i, j), i, j });
      mesh += `${id(i, j)} ${(i * L) / nx} ${(j * H) / ny} 0\n`;
    }
  }
  mesh += "End Nodes\nBegin Elements Element3D4N\n";
  let e = 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
      mesh += `${e++} 0 ${a} ${b} ${c} ${d}\n`;
    }
  }
  mesh += "End Elements\n";
  const part = (name, pred, els = null) => {
    mesh += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.filter(pred).map((n) => n.id).join("\n")}\nEnd SubModelPartNodes\n`;
    if (els) mesh += "Begin SubModelPartElements\n" + els.join("\n") + "\nEnd SubModelPartElements\n";
    mesh += "End SubModelPart\n";
  };
  const allEls = Array.from({ length: e - 1 }, (_, i) => i + 1);
  part("Parts", () => true, allEls);
  part("X0", (n) => n.i === 0);
  part("Y0", (n) => n.j === 0);
  part("LoadedEnds", (n) => n.i === nx && (n.j === 0 || n.j === ny));
  part("LoadedMid", (n) => n.i === nx && n.j > 0 && n.j < ny);
  part("One", (n) => n.i === 0 && n.j === 0);

  const plies = [
    [0.001, 0, 135e9, 10e9, 0.3, 5e9],
    [0.001, 90, 135e9, 10e9, 0.3, 5e9],
    [0.001, 90, 135e9, 10e9, 0.3, 5e9],
    [0.001, 0, 135e9, 10e9, 0.3, 5e9],
  ];
  const PLIES = plies.map((p) => p.join(",")).join("; ");
  const qBar = plies.map(([t, ang, E1, E2, nu12, G12]) => {
    const nu21 = (nu12 * E2) / E1;
    const f = 1 - nu12 * nu21;
    const q11 = E1 / f, q22 = E2 / f, q12 = (nu12 * E2) / f, q66 = G12;
    const th = (ang * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
    return {
      t,
      q11b: q11 * c ** 4 + 2 * (q12 + 2 * q66) * s * s * c * c + q22 * s ** 4,
      q22b: q11 * s ** 4 + 2 * (q12 + 2 * q66) * s * s * c * c + q22 * c ** 4,
      q12b: (q11 + q22 - 4 * q66) * s * s * c * c + q12 * (s ** 4 + c ** 4),
      // q16b/q26b cancel between +0 and +90 plies in a symmetric cross-ply layup.
    };
  });
  const A11 = qBar.reduce((a, p) => a + p.t * p.q11b, 0);
  const A22 = qBar.reduce((a, p) => a + p.t * p.q22b, 0);
  const A12 = qBar.reduce((a, p) => a + p.t * p.q12b, 0);
  const detA = A11 * A22 - A12 * A12;
  const epsXFor = (q) => (A22 * q) / detA;
  const epsYFor = (q) => (-A12 * q) / detA;

  function plateState(q) {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", elementBase: "ShellThickElementCorotational" });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Parts", values: { value: [0, 0, 0], constrained: [false, false, true] } },
      { conditionId: "displacement", smpPath: "One", values: { value: [0, 0, 0], constrained: [false, false, false] } },
      { conditionId: "displacement", smpPath: "X0", values: { value: [0, 0, 0], constrained: [true, false, false] } },
      { conditionId: "displacement", smpPath: "Y0", values: { value: [0, 0, 0], constrained: [false, true, false] } },
      { conditionId: "pointLoad", smpPath: "LoadedEnds", values: { modulus: (q * h) / 2, direction: [1, 0, 0] } },
      { conditionId: "pointLoad", smpPath: "LoadedMid", values: { modulus: q * h, direction: [1, 0, 0] } },
    ];
    s.materials = [{ smpPath: "Parts", lawId: "laminate", values: { DENSITY: 1600, plies: PLIES } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
    return s;
  }

  const q = 100000;
  const runClt = await run("96-clt", mesh, plateState(q));
  const cltVtk = (await lastVtkModel(runClt.dir)).model;
  // Node ids above: (nx,0)=5 and (0,ny)=21 for a 4x4 plate.
  const uxCorner = nodalValue(cltVtk, "DISPLACEMENT", id(nx, 0), 0);
  const uyCorner = nodalValue(cltVtk, "DISPLACEMENT", id(0, ny), 1);
  const epsXClt = epsXFor(q), epsYClt = epsYFor(q);
  const relX = Math.abs(uxCorner / L - epsXClt) / Math.abs(epsXClt);
  const relY = Math.abs(uyCorner / H - epsYClt) / Math.abs(epsYClt);
  const pp = parseProject(runClt.dir);
  const vtkParams = pp.output_processes?.vtk_output?.[0]?.Parameters ?? {};
  const extrap = vtkParams.gauss_point_variables_extrapolated_to_nodes ?? [];
  add(
    "a flat z=0 [0/90]s laminate plate matches CLT mid-plane strain within the mesh error",
    relX < 1e-4 && relY < 1e-4 && pp.solver_settings?.domain_size === 3 && !extrap.includes("VON_MISES_STRESS"),
    {
      epsXMeasured: uxCorner / L,
      epsXClt: epsXClt,
      relativeErrorX: relX,
      epsYMeasured: uyCorner / H,
      epsYClt: epsYClt,
      relativeErrorY: relY,
      domainSize: pp.solver_settings?.domain_size,
      extrapolated: extrap,
    }
  );

  const E1 = 135e9, E2 = 10e9, nu12 = 0.3, G12 = 5e9;
  const nu21 = (nu12 * E2) / E1;
  const Q11 = E1 / (1 - nu12 * nu21);
  const Q22 = E2 / (1 - nu12 * nu21);
  const Q12 = (nu12 * E2) / (1 - nu12 * nu21);
  const Q66 = G12;
  const targetXt = 750e6;
  const sig1Unit = Q11 * epsXFor(1) + Q12 * epsYFor(1); // stress per unit N/m
  const qTarget = targetXt / sig1Unit;
  const runFail = await run("96-ply-strength", mesh, plateState(qTarget));
  const failVtk = (await lastVtkModel(runFail.dir)).model;
  const uxFail = nodalValue(failVtk, "DISPLACEMENT", id(nx, 0), 0);
  const uyFail = nodalValue(failVtk, "DISPLACEMENT", id(0, ny), 1);
  const uyAtX = nodalValue(failVtk, "DISPLACEMENT", id(nx, 0), 1);
  const uxAtY = nodalValue(failVtk, "DISPLACEMENT", id(0, ny), 0);
  const epsX = uxFail / L;
  const epsY = uyFail / H;
  const gammaXY = uyAtX / L + uxAtY / H;
  const sxx = Q11 * epsX + Q12 * epsY;
  const syy = Q12 * epsX + Q22 * epsY;
  const sxy = Q66 * gammaXY;
  const srcModel = parseMdpa(mesh);
  const stressValues = new Float64Array(srcModel.nodeCount * 9);
  for (let i = 0; i < srcModel.nodeCount; i++) {
    stressValues.set([sxx, sxy, 0, sxy, syy, 0, 0, 0, 0], i * 9);
  }
  const stressModel = {
    ...srcModel,
    fields: [
      ...srcModel.fields.filter((f) => !(f.kind === "Nodal" && f.variable === "CAUCHY_STRESS_TENSOR")),
      {
        kind: "Nodal",
        variable: "CAUCHY_STRESS_TENSOR",
        components: 9,
        ids: Int32Array.from(srcModel.nodeIds),
        values: stressValues,
      },
    ],
  };
  const strengths = [{ Xt: targetXt, Xc: 1200e6, Yt: 50e6, Yc: 200e6, S: 70e6 }];
  const fr = plyFailureModel(stressModel, {
    variable: "CAUCHY_STRESS_TENSOR",
    kind: "Nodal",
    layout: "full3x3",
    angles: [0],
    strengths,
  });
  if ("problem" in fr) throw new Error(`plyFailureModel refused the solver stress: ${fr.problem}`);
  const maxIndex = fr.model.fields.find((f) => f.variable === "PLY_MAX_1")?.values[0];
  const tsaiWu = fr.model.fields.find((f) => f.variable === "PLY_TSAIWU_1")?.values[0];
  const reserve = fr.model.fields.find((f) => f.variable === "PLY_RESERVE_1")?.values[0];
  add(
    "a laminate ply loaded to its supplied strength reads failure index 1",
    Number.isFinite(maxIndex) && Math.abs(maxIndex - 1) <= 5e-4 && Number.isFinite(tsaiWu) && Number.isFinite(reserve),
    {
      targetStrength: targetXt,
      loadPerWidth: qTarget,
      plyStress: [sxx, syy, sxy],
      maxStressIndex: maxIndex,
      tsaiWuIndex: tsaiWu,
      reserveFactor: reserve,
    }
  );
  return checks;
}

async function verify98(run) {
  const { checks, add } = passChecks();
  const a = 1, b = 2, nTheta = 32, nR = 8;
  const id = (i, j) => 1 + i + (nR + 1) * j;
  const nodes = [];
  let mesh = "Begin Properties 0\nEnd Properties\nBegin Nodes\n";
  for (let j = 0; j < nTheta; j++) {
    const th = (2 * Math.PI * j) / nTheta;
    for (let i = 0; i <= nR; i++) {
      const r = a + ((b - a) * i) / nR;
      nodes.push({ id: id(i, j), i, j });
      mesh += `${id(i, j)} ${r * Math.cos(th)} ${r * Math.sin(th)} 0\n`;
    }
  }
  mesh += "End Nodes\nBegin Elements Element2D4N\n";
  let e = 1;
  for (let j = 0; j < nTheta; j++) {
    const jp = (j + 1) % nTheta;
    for (let i = 0; i < nR; i++) {
      mesh += `${e++} 0 ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, jp)} ${id(i, jp)}\n`;
    }
  }
  mesh += "End Elements\n";
  const part = (name, pred, els = null) => {
    mesh += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.filter(pred).map((n) => n.id).join("\n")}\nEnd SubModelPartNodes\n`;
    if (els) mesh += "Begin SubModelPartElements\n" + els.join("\n") + "\nEnd SubModelPartElements\n";
    mesh += "End SubModelPart\n";
  };
  part("Parts", () => true, Array.from({ length: e - 1 }, (_, i) => i + 1));
  part("XAxis", (n) => n.j === 0 || n.j === nTheta / 2);
  part("YAxis", (n) => n.j === nTheta / 4 || n.j === (3 * nTheta) / 4);

  const E = 2.1e11, nu = 0.3, rho = 7850, omega = 10;
  const s = baseStructuralState();
  Object.assign(s.values.problem, { solverType: "static", elementBase: "SmallDisplacementElement" });
  s.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "centrifugal", smpPath: "Parts", values: { axis: "z", omega } },
    { conditionId: "displacement", smpPath: "XAxis", values: { value: [0, 0, 0], constrained: [false, true, false] } },
    { conditionId: "displacement", smpPath: "YAxis", values: { value: [0, 0, 0], constrained: [true, false, false] } },
  ];
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_plane_stress", values: { DENSITY: rho, YOUNG_MODULUS: E, POISSON_RATIO: nu, THICKNESS: 1 } }];
  s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
  const r = await run("98-rotating-disc", mesh, s);
  const vtk = (await lastVtkModel(r.dir)).model;
  const rows = planeStressQuadRows(vtk, E, nu);
  const C = (rho * omega * omega * (3 + nu)) / 8;
  const lam = (r0) => ({
    radial: C * (b * b + a * a - (a * a * b * b) / (r0 * r0) - r0 * r0),
    hoop: C * (b * b + a * a + (a * a * b * b) / (r0 * r0) - ((1 + 3 * nu) / (3 + nu)) * r0 * r0),
  });
  const layers = [];
  for (let i = 0; i < nR; i++) {
    const rlo = a + ((b - a) * i) / nR, rhi = a + ((b - a) * (i + 1)) / nR;
    const mid = (rlo + rhi) / 2;
    const arr = rows.filter((x) => x.r >= rlo && x.r <= rhi);
    if (arr.length === 0) throw new Error(`no elements in radial layer ${i}`);
    const avg = (key) => arr.reduce((z, x) => z + x[key], 0) / arr.length;
    const radial = avg("radial"), hoop = avg("hoop");
    const analytic = lam(mid);
    layers.push({
      rMid: mid,
      radial,
      radialClosedForm: analytic.radial,
      radialRelativeError: Math.abs(radial - analytic.radial) / Math.max(Math.abs(analytic.radial), 1e-12),
      hoop,
      hoopClosedForm: analytic.hoop,
      hoopRelativeError: Math.abs(hoop - analytic.hoop) / Math.abs(analytic.hoop),
    });
  }
  const maxRadial = Math.max(...layers.map((l) => l.radialRelativeError));
  const maxHoop = Math.max(...layers.map((l) => l.hoopRelativeError));
  const first = layers[0];
  add(
    "a rotating annulus's radial stress at the bore matches the closed-form rotating disc",
    rows.length === nTheta * nR && first.radialRelativeError < 0.02 && maxRadial < 0.02 && maxHoop < 0.015,
    {
      elements: rows.length,
      firstRingR: first.rMid,
      firstRingRadial: first.radial,
      firstRingRadialClosedForm: first.radialClosedForm,
      firstRingRelativeError: first.radialRelativeError,
      maxRadialRelativeError: maxRadial,
      maxHoopRelativeError: maxHoop,
      C,
    }
  );
  return checks;
}

/** The frequencies of an eigenvalue run in Hz. */
async function modeFrequencies({ dir }) {
  const folder = path.join(dir, "EigenResults"), file = fs.readdirSync(folder).filter((f) => f.endsWith(".post.bin")).sort()[0];
  const model = await out("parser/meshFileParser.js").parseMeshFile(path.join(folder, file));
  return model.fields.map((f) => out("parser/modalMass.js").modeFrequencyHz(f.variable)).filter((f) => f !== undefined);
}

async function verify99(run) {
  const { checks, add } = passChecks();
  function ringMesh({ a = 1, b = 2, angleDeg = 360, nTheta = 8, nR = 4, withCuts = false }) {
    const full = Math.abs(angleDeg - 360) < 1e-9;
    const nJ = nTheta;
    const nRows = full ? nTheta : nTheta + 1;
    const nI = nR;
    const id = (i, j) => 1 + i + (nI + 1) * j;
    const nodes = [];
    let s = "Begin Properties 0\nEnd Properties\nBegin Nodes\n";
    for (let j = 0; j < nRows; j++) {
      const th = ((angleDeg * j) / nJ) * Math.PI / 180;
      for (let i = 0; i <= nI; i++) {
        const r = a + ((b - a) * i) / nI;
        nodes.push({ id: id(i, j), i, j, th });
        s += `${id(i, j)} ${r * Math.cos(th)} ${r * Math.sin(th)} 0\n`;
      }
    }
    s += "End Nodes\nBegin Elements Element2D4N\n";
    let e = 1;
    for (let j = 0; j < nJ; j++) {
      for (let i = 0; i < nI; i++) {
        const jp = full ? (j + 1) % nJ : j + 1;
        s += `${e++} 0 ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, jp)} ${id(i, jp)}\n`;
      }
    }
    s += "End Elements\nBegin Conditions LineLoadCondition2D2N\n";
    const lineIds = [];
    let cond = 1;
    for (let j = 0; j < nJ; j++) {
      const jp = full ? (j + 1) % nJ : j + 1;
      lineIds.push(cond);
      s += `${cond++} 0 ${id(0, j)} ${id(0, jp)}\n`;
    }
    s += "End Conditions\n";
    const part = (name, pred, els = null, conds = null) => {
      s += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.filter(pred).map((n) => n.id).join("\n")}\nEnd SubModelPartNodes\n`;
      if (els) s += "Begin SubModelPartElements\n" + els.join("\n") + "\nEnd SubModelPartElements\n";
      if (conds) s += "Begin SubModelPartConditions\n" + conds.join("\n") + "\nEnd SubModelPartConditions\n";
      s += "End SubModelPart\n";
    };
    part("Parts", () => true, Array.from({ length: e - 1 }, (_, i) => i + 1));
    part("Inner", (n) => n.i === 0, null, lineIds);
    if (!full && withCuts) {
      part("Master", (n) => n.j === 0);
      part("Slave", (n) => n.j === nJ);
    }
    if (full) {
      part("Anchor", (n) => n.j === 0 && n.i === 0);
      part("TopAnchor", (n) => n.j === Math.round(nJ / 4) && n.i === nI);
    }
    return { mesh: s };
  }
  const p = 1000, E = 2.1e11, nu = 0.3, a = 1, b = 2;
  const nThetaSector = 4, nR = 4;
  function stateFor(isSector) {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", elementBase: "SmallDisplacementElement" });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "surfacePressure", smpPath: "Inner", values: { value: p } },
    ];
    if (isSector) {
      s.assignments.push(
        { conditionId: "cyclicLink", smpPath: "Slave", values: { masterPart: "Master", axis: "z", angle: 45, tolerance: 1e-6 } },
        { conditionId: "displacement", smpPath: "Master", values: { value: [0, 0, 0], constrained: [false, true, false] } }
      );
    } else {
      s.assignments.push(
        { conditionId: "displacement", smpPath: "Anchor", values: { value: [0, 0, 0], constrained: [true, true, false] } },
        { conditionId: "displacement", smpPath: "TopAnchor", values: { value: [0, 0, 0], constrained: [true, false, false] } }
      );
    }
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_plane_stress", values: { DENSITY: 7850, YOUNG_MODULUS: E, POISSON_RATIO: nu, THICKNESS: 1 } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
    return s;
  }
  const sec = await run("99-sector", ringMesh({ a, b, angleDeg: 45, nTheta: nThetaSector, nR, withCuts: true }).mesh, stateFor(true));
  const full = await run("99-full", ringMesh({ a, b, angleDeg: 360, nTheta: 8 * nThetaSector, nR }).mesh, stateFor(false));
  const sectorPP = parseProject(sec.dir);
  const repair = sectorPP.processes?.list_other_processes?.find((proc) => proc.process_name === "LinearConstraintRepairProcess");
  const repairFile = fs.existsSync(path.join(sec.dir, "kkss_linear_constraints.py"));
  add(
    "mixed-variable cyclic rows use the runtime constraint repair process",
    !!repair && repairFile,
    { process: repair?.process_name, extraFile: "kkss_linear_constraints.py" }
  );
  const sectorModel = (await lastVtkModel(sec.dir)).model;
  const fullModel = (await lastVtkModel(full.dir)).model;
  const sectorRows = planeStressQuadRows(sectorModel, E, nu);
  const fullRows = planeStressQuadRows(fullModel, E, nu);
  const lameHoop = (r0) => ((a * a * p) / (b * b - a * a)) * (1 + (b * b) / (r0 * r0));
  const layers = [];
  for (let i = 0; i < nR; i++) {
    const rlo = a + ((b - a) * i) / nR, rhi = a + ((b - a) * (i + 1)) / nR;
    const mid = (rlo + rhi) / 2;
    const pick = (rows) => {
      const arr = rows.filter((x) => x.r >= rlo && x.r <= rhi);
      if (arr.length === 0) throw new Error(`no elements in radial layer ${i}`);
      return arr.reduce((z, x) => z + x.hoop, 0) / arr.length;
    };
    const sAvg = pick(sectorRows), fAvg = pick(fullRows), analytic = lameHoop(mid);
    layers.push({
      rMid: mid,
      sectorHoop: sAvg,
      fullHoop: fAvg,
      lameHoop: analytic,
      sectorVsFull: Math.abs(sAvg - fAvg) / Math.abs(fAvg),
      sectorVsLame: Math.abs(sAvg - analytic) / Math.abs(analytic),
      fullVsLame: Math.abs(fAvg - analytic) / Math.abs(analytic),
    });
  }
  const maxSectorVsFull = Math.max(...layers.map((l) => l.sectorVsFull));
  const maxSectorVsLame = Math.max(...layers.map((l) => l.sectorVsLame));
  add(
    "a 45-degree cyclic sector reproduces the full ring hoop stress and the Lamé solution",
    sectorRows.length === nThetaSector * nR && fullRows.length === 8 * nThetaSector * nR && maxSectorVsFull < 1e-4 && maxSectorVsLame < 0.01,
    {
      sectorElements: sectorRows.length,
      fullElements: fullRows.length,
      maxSectorVsFullRelative: maxSectorVsFull,
      maxSectorVsLameRelative: maxSectorVsLame,
      layers,
    }
  );
  // Modes with the same shape in every sector are modes of the full ring too.
  const modal = (isSector) => {
    const st = stateFor(isSector);
    Object.assign(st.values.problem, { solverType: "eigen_value", eigenCount: isSector ? 4 : 120, eigenMaxIteration: 2000 });
    st.assignments = [...st.assignments.filter((q) => ["parts", "cyclicLink"].includes(q.conditionId)), { conditionId: "displacement", smpPath: "Inner", values: { value: [0, 0, 0], constrained: [true, true, false] } }];
    return st;
  };
  const sector = await modeFrequencies(await run("99-modes-sector", ringMesh({ a, b, angleDeg: 45, nTheta: nThetaSector, nR, withCuts: true }).mesh, modal(true)));
  const ring = await modeFrequencies(await run("99-modes-full", ringMesh({ a, b, angleDeg: 360, nTheta: 8 * nThetaSector, nR }).mesh, modal(false)));
  const nearest = sector.map((f) => Math.min(...ring.map((g) => Math.abs(g / f - 1))));
  add("the vibration modes of the sector are modes of the full ring", sector.length === 4 && nearest.every((e) => e < 1e-4), { sector, nearest, ringRange: [ring[0], ring.at(-1)] });
  return checks;
}

async function verify107(run) {
  const { checks, add } = passChecks();
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { estimateStressErrorModel } = out("parser/stressError.js");

  function attachDisplacement(srcModel, vtkModel, varName = "DISPLACEMENT") {
    const f = vtkModel.fields.find((x) => x.kind === "Nodal" && x.variable === varName);
    if (!f) throw new Error(`result carries no Nodal ${varName}`);
    const row = new Map();
    for (let i = 0; i < f.ids.length; i++) row.set(f.ids[i], i);
    const ids = Int32Array.from(srcModel.nodeIds);
    const c = f.components;
    const vals = new Float64Array(ids.length * c);
    for (let i = 0; i < ids.length; i++) {
      const r = row.get(ids[i]);
      if (r === undefined) throw new Error(`node ${ids[i]} missing from ${varName}`);
      for (let k = 0; k < c; k++) vals[i * c + k] = f.values[r * c + k];
    }
    const clean = srcModel.fields.filter((x) => !(x.kind === "Nodal" && x.variable === varName));
    return { ...srcModel, fields: [...clean, { kind: "Nodal", variable: varName, components: c, ids, values: vals }] };
  }

  function quadRect({ nx = 4, ny = 3, L = 2, H = 1, twoMat = false } = {}) {
    const id = (i, j) => 1 + i + (nx + 1) * j;
    const nodes = [];
    let s = "Begin Properties 0\nEnd Properties\nBegin Properties 1\n  YOUNG_MODULUS 2.1e11\n  POISSON_RATIO 0.3\nEnd Properties\n";
    if (twoMat) s += "Begin Properties 2\n  YOUNG_MODULUS 7e10\n  POISSON_RATIO 0\nEnd Properties\n";
    s += "Begin Nodes\n";
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        nodes.push({ id: id(i, j), i, j });
        s += `${id(i, j)} ${(i * L) / nx} ${(j * H) / ny} 0\n`;
      }
    }
    s += "End Nodes\nBegin Elements Element2D4N\n";
    const steel = [], alum = [];
    let e = 1;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
        if (twoMat && i >= nx / 2) { alum.push(e); s += `${e++} 2 ${a} ${b} ${c} ${d}\n`; }
        else { steel.push(e); s += `${e++} 1 ${a} ${b} ${c} ${d}\n`; }
      }
    }
    s += "End Elements\nBegin Conditions LineLoadCondition2D2N\n";
    const lineIds = [];
    for (let j = 0; j < ny; j++) {
      lineIds.push(j + 1);
      s += `${j + 1} 0 ${id(nx, j)} ${id(nx, j + 1)}\n`;
    }
    s += "End Conditions\n";
    const part = (name, pred, els = null, conds = null) => {
      s += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.filter(pred).map((n) => n.id).join("\n")}\nEnd SubModelPartNodes\n`;
      if (els) s += "Begin SubModelPartElements\n" + els.join("\n") + "\nEnd SubModelPartElements\n";
      if (conds) s += "Begin SubModelPartConditions\n" + conds.join("\n") + "\nEnd SubModelPartConditions\n";
      s += "End SubModelPart\n";
    };
    part("Parts", () => true, Array.from({ length: e - 1 }, (_, i) => i + 1));
    if (twoMat) {
      part("Steel", (n) => n.i <= nx / 2, steel);
      part("Aluminium", (n) => n.i >= nx / 2, alum);
    }
    part("Right", (n) => n.i === nx, null, lineIds);
    part("FixX", (n) => n.i === 0);
    part("FixY", (n) => n.i === 0 && n.j === 0);
    return s;
  }

  function holeMesh({ W = 1, H = 1, a = 0.25, nR = 4, nT = 4 }) {
    const id = (i, j) => 1 + i + (nR + 1) * j;
    const nodes = [];
    let s = "Begin Properties 0\nEnd Properties\nBegin Properties 1\n  YOUNG_MODULUS 2.1e11\n  POISSON_RATIO 0.3\nEnd Properties\nBegin Nodes\n";
    const outerR = (th) => Math.min(W / Math.max(Math.cos(th), 1e-300), H / Math.max(Math.sin(th), 1e-300));
    for (let j = 0; j <= nT; j++) {
      const th = (Math.PI / 2) * j / nT;
      const R = outerR(th);
      for (let i = 0; i <= nR; i++) {
        const r = a + ((R - a) * i) / nR;
        const x = r * Math.cos(th), y = r * Math.sin(th);
        nodes.push({ id: id(i, j), i, j, x, y });
        s += `${id(i, j)} ${x} ${y} 0\n`;
      }
    }
    s += "End Nodes\nBegin Elements Element2D4N\n";
    let e = 1;
    for (let j = 0; j < nT; j++) {
      for (let i = 0; i < nR; i++) {
        s += `${e++} 1 ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}\n`;
      }
    }
    s += "End Elements\nBegin Conditions LineLoadCondition2D2N\n";
    const jStart = Math.ceil((Math.atan2(H, W) / (Math.PI / 2)) * nT - 1e-9);
    const topConds = [];
    let cid = 1;
    for (let j = jStart; j < nT; j++) {
      topConds.push(cid);
      s += `${cid++} 0 ${id(nR, j)} ${id(nR, j + 1)}\n`;
    }
    s += "End Conditions\n";
    const part = (name, pred, els = null, conds = null) => {
      s += `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodes.filter(pred).map((n) => n.id).join("\n")}\nEnd SubModelPartNodes\n`;
      if (els) s += "Begin SubModelPartElements\n" + els.join("\n") + "\nEnd SubModelPartElements\n";
      if (conds) s += "Begin SubModelPartConditions\n" + conds.join("\n") + "\nEnd SubModelPartConditions\n";
      s += "End SubModelPart\n";
    };
    part("Parts", () => true, Array.from({ length: e - 1 }, (_, i) => i + 1));
    part("Top", (n) => n.i === nR && Math.abs(n.y - H) < 1e-6, null, topConds);
    part("X0", (n) => Math.abs(n.x) < 1e-8);
    part("Y0", (n) => Math.abs(n.y) < 1e-8);
    return s;
  }

  function baseState(assignments, materials) {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", elementBase: "SmallDisplacementElement" });
    s.assignments = [{ conditionId: "parts", smpPath: "Parts", values: {} }, ...assignments];
    s.materials = materials;
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
    return s;
  }
  function stressResult(runResult, sourceMesh) {
    return (async () => {
      const vtk = (await lastVtkModel(runResult.dir)).model;
      const src = parseMdpa(sourceMesh);
      return estimateStressErrorModel(attachDisplacement(src, vtk), { variable: "DISPLACEMENT" });
    })();
  }
  const planeStress = [{ smpPath: "Parts", lawId: "linear_elastic_plane_stress", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, THICKNESS: 1 } }];

  const patchMesh = quadRect({ nx: 4, ny: 3, L: 2, H: 1 });
  const patchRun = await run(
    "107-patch",
    patchMesh,
    baseState(
      [
        { conditionId: "displacement", smpPath: "FixX", values: { value: [0, 0, 0], constrained: [true, false, false] } },
        { conditionId: "displacement", smpPath: "FixY", values: { value: [0, 0, 0], constrained: [false, true, false] } },
        { conditionId: "lineLoad", smpPath: "Right", values: { modulus: 1e8, direction: [1, 0, 0] } },
      ],
      planeStress
    )
  );
  const patch = await stressResult(patchRun, patchMesh);
  add(
    "the constant-stress patch test reads zero relative stress error to round-off",
    patch.relativeErrorPercent < 1e-4 && patch.numEvaluated === 12 && patch.numSkipped === 0,
    { relativeErrorPercent: patch.relativeErrorPercent, evaluated: patch.numEvaluated, skipped: patch.numSkipped, advice: patch.advice }
  );

  const twoMesh = quadRect({ nx: 4, ny: 2, L: 2, H: 1, twoMat: true });
  const twoRun = await run(
    "107-twomat",
    twoMesh,
    baseState(
      [
        { conditionId: "displacement", smpPath: "FixX", values: { value: [0, 0, 0], constrained: [true, false, false] } },
        { conditionId: "displacement", smpPath: "FixY", values: { value: [0, 0, 0], constrained: [false, true, false] } },
        { conditionId: "lineLoad", smpPath: "Right", values: { modulus: 1e8, direction: [1, 0, 0] } },
      ],
      [
        { smpPath: "Steel", lawId: "linear_elastic_plane_stress", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, THICKNESS: 1 } },
        { smpPath: "Aluminium", lawId: "linear_elastic_plane_stress", values: { DENSITY: 2700, YOUNG_MODULUS: 7e10, POISSON_RATIO: 0.33, THICKNESS: 1 } },
      ]
    )
  );
  const two = await stressResult(twoRun, twoMesh);
  const errs = Array.from(two.model.fields.find((f) => f.variable === "STRESS_ERROR")?.values ?? []);
  const errMean = errs.reduce((a, b) => a + b, 0) / Math.max(errs.length, 1);
  const errMax = Math.max(...errs);
  const maxOverMean = errMean > 0 ? errMax / errMean : NaN;
  add(
    "a two-material bar under uniform tension shows no stress-error spike at the interface",
    two.relativeErrorPercent < 5 && two.numEvaluated === 8 && two.numSkipped === 0 && maxOverMean < 2,
    { relativeErrorPercent: two.relativeErrorPercent, evaluated: two.numEvaluated, skipped: two.numSkipped, maxCellOverMean: maxOverMean, advice: two.advice }
  );

  const holeResults = [];
  for (const n of [4, 6, 8]) {
    const holeSource = holeMesh({ W: 1, H: 1, a: 0.25, nR: n, nT: n });
    const holeRun = await run(
      `107-hole-${n}`,
      holeSource,
      baseState(
        [
          { conditionId: "displacement", smpPath: "X0", values: { value: [0, 0, 0], constrained: [true, false, false] } },
          { conditionId: "displacement", smpPath: "Y0", values: { value: [0, 0, 0], constrained: [false, true, false] } },
          { conditionId: "lineLoad", smpPath: "Top", values: { modulus: 1e8, direction: [0, 1, 0] } },
        ],
        planeStress
      )
    );
    const res = await stressResult(holeRun, holeSource);
    const field = res.model.fields.find((f) => f.variable === "STRESS_ERROR");
    const blk = res.model.blocks.find((b) => b.kind === "Elements");
    const coord = new Map();
    for (let i = 0; i < res.model.nodeCount; i++) coord.set(res.model.nodeIds[i], [res.model.coords[i * 3], res.model.coords[i * 3 + 1]]);
    const bins = Array.from({ length: n }, () => 0);
    let total = 0, maxVal = -1, maxAtRadius = NaN;
    for (let ei = 0; ei < blk.count; ei++) {
      const nids = [0, 1, 2, 3].map((k) => blk.connectivity[ei * 4 + k]);
      const pts = nids.map((id) => coord.get(id));
      const cx = pts.reduce((a, p) => a + p[0], 0) / 4;
      const cy = pts.reduce((a, p) => a + p[1], 0) / 4;
      const rr = Math.hypot(cx, cy);
      const val = field.values[ei];
      const area = Math.abs(
        (pts[0][0] * pts[1][1] - pts[1][0] * pts[0][1]) +
        (pts[1][0] * pts[2][1] - pts[2][0] * pts[1][1]) +
        (pts[2][0] * pts[3][1] - pts[3][0] * pts[2][1]) +
        (pts[3][0] * pts[0][1] - pts[0][0] * pts[3][1])
      ) / 2;
      const energy = val * val * area;
      const bi = Math.min(n - 1, Math.max(0, Math.floor((rr - 0.25) / (0.75 / n))));
      bins[bi] += energy;
      total += energy;
      if (val > maxVal) { maxVal = val; maxAtRadius = rr; }
    }
    const fractions = bins.map((b) => b / total);
    const holeFraction = fractions[0];
    const maxBin = Math.max(...fractions);
    holeResults.push({
      n,
      relativeErrorPercent: res.relativeErrorPercent,
      evaluated: res.numEvaluated,
      skipped: res.numSkipped,
      holeFraction,
      largestAtHole: holeFraction >= maxBin - 1e-12,
      maxErrorAtRadius: maxAtRadius,
      maxErrorWithinHoleLayer: maxAtRadius < 0.25 + 0.75 / n + 1e-6,
    });
  }
  const monotonic = holeResults[0].relativeErrorPercent > holeResults[1].relativeErrorPercent && holeResults[1].relativeErrorPercent > holeResults[2].relativeErrorPercent;
  add(
    "the plate-with-hole stress error falls monotonically over three refinements with the largest contribution at the hole",
    monotonic &&
      holeResults.every((h) => h.evaluated === h.n * h.n && h.skipped === 0 && h.largestAtHole && h.holeFraction > 0.4 && h.maxErrorWithinHoleLayer),
    { refinements: holeResults }
  );
  return checks;
}

async function verify110(run) {
  const { checks, add } = passChecks();
  const { mesh, tip } = cantileverMesh(8, 2, 1, 10, 2, 1);
  const eig = baseStructuralState();
  Object.assign(eig.values.problem, { solverType: "eigen_value", eigenCount: 3, eigenNormalizeEigenvectors: true, eigenSolver: "eigen_eigensystem" });
  eig.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
  ];
  eig.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  const eigRun = await run("110-eigen", mesh, eig);
  const eigDir = path.join(eigRun.dir, "EigenResults");
  const eigFiles = fs.existsSync(eigDir) ? fs.readdirSync(eigDir).filter((f) => f.endsWith(".post.bin")).sort() : [];
  if (eigFiles.length === 0) throw new Error(`eigen run wrote no EigenResults/*.post.bin\n${lastLog(eigRun.dir)}`);
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const eigModel = await parseMeshFile(path.join(eigDir, eigFiles[0]));
  const { modalMassTable } = out("parser/modalMass.js");
  const mt = modalMassTable(eigModel, eigModel.fields.map((f, i) => ({ label: f.variable, frameIndex: i, field: f })), { density: 7850 });
  const f1 = mt.rows[0]?.frequencyHz;
  if (!Number.isFinite(f1)) throw new Error(`modalMassTable did not read a frequency from the Kratos eigen label: ${mt.rows[0]?.label}`);
  const bending = mt.rows[0]?.fraction ? Math.max(...mt.rows[0].fraction) : NaN;
  const { computeRayleigh } = out("problemtype/rayleighHelper.js");
  const coeffs = computeRayleigh({ zeta: 0.02, f1, f2: 2 * f1 });
  if ("problem" in coeffs) throw new Error(`computeRayleigh refused the test inputs: ${coeffs.problem}`);
  const fMin = 0.1, fMax = 12, points = 120;
  const hstate = baseStructuralState();
  Object.assign(hstate.values.problem, {
    timeStep: 1,
    startTime: 0,
    endTime: 1,
    solverType: "harmonic_analysis",
    harmonicType: "modal",
    eigenCount: 20,
    eigenSolver: "eigen_eigensystem",
    rayleighAlpha: coeffs.alpha,
    rayleighBeta: coeffs.beta,
  });
  hstate.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    {
      conditionId: "baseExcitation",
      smpPath: "Fixed",
      values: { axis: "z", amplitude: 1, amplitudeUnit: "ms2", frequencyMin: fMin, frequencyMax: fMax, frequencyPoints: points, density: 7850 },
    },
  ];
  hstate.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  hstate.output = { ...hstate.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
  const harm = await run("110-harmonic", mesh, hstate);
  const folder = vtkSubdir(harm.dir);
  const steps = vtkSteps(harm.dir, folder);
  const df = (fMax - fMin) / (points - 1);
  const doc = parseProject(harm.dir);
  const stage = doc.stages?.harmonic?.stage_settings;
  const dtOmega = (2 * Math.PI * (fMax - fMin)) / (points - 1);
  const sweepOk =
    steps.length === points &&
    !!stage &&
    Math.abs(stage.problem_data.start_time - (2 * Math.PI * fMin - dtOmega)) < 1e-8 &&
    Math.abs(stage.problem_data.end_time - 2 * Math.PI * fMax) < 1e-8 &&
    Math.abs(stage.solver_settings.time_stepping.time_step - dtOmega) < 1e-8;
  const frames = [];
  for (let k = 0; k < steps.length; k++) {
    frames.push({ label: String(steps[k].step), frameIndex: k, model: await parseMeshFile(path.join(harm.dir, folder, steps[k].file)) });
  }
  const freqs = frames.map((_, k) => fMin + k * df);
  const { frequencyResponseTable } = out("parser/frequencyResponse.js");
  const table = frequencyResponseTable(frames, { frequencies: freqs, eigenFrequencies: [f1] });
  const rows = table[0]?.rows ?? [];
  const low = rows[0];
  const peak = table[0]?.peak;
  if (!low || !peak) throw new Error("frequencyResponseTable returned no peak for the harmonic sweep");
  add(
    "the modal harmonic sweep writes one frame per frequency from frequencyMin to frequencyMax",
    sweepOk && rows.length === points,
    {
      points,
      frames: steps.length,
      rows: rows.length,
      harmonicStartTime: stage?.problem_data?.start_time,
      expectedStartTime: 2 * Math.PI * fMin - dtOmega,
      harmonicEndTime: stage?.problem_data?.end_time,
      timeStep: stage?.solver_settings?.time_stepping?.time_step,
      framesFolder: folder,
    }
  );
  add(
    "the 2% damped cantilever peaks at its first eigenfrequency within one sweep step",
    Number.isFinite(f1) && bending > 0.55 && Math.abs(peak.frequencyHz - f1) <= df + 1e-9,
    {
      eigenFrequencyHz: f1,
      eigenLabel: mt.rows[0]?.label,
      firstBendingMassFraction: bending,
      peakFrequencyHz: peak.frequencyHz,
      sweepStepHz: df,
      differenceHz: peak.frequencyHz - f1,
      peakDisplacement: peak.displacementPeak,
    }
  );
  const amplification = peak.displacementPeak / low.displacementPeak;
  const amplificationError = Math.abs(amplification - 25) / 25;
  add(
    "the peak dynamic amplification is 1/(2ζ) = 25 within 5%",
    Number.isFinite(amplification) && amplificationError <= 0.05,
    {
      zeta: 0.02,
      theoretical: 25,
      measured: amplification,
      relativeError: amplificationError,
      rayleighAlpha: coeffs.alpha,
      rayleighBeta: coeffs.beta,
    }
  );
  const stat = baseStructuralState();
  Object.assign(stat.values.problem, { solverType: "static" });
  stat.assignments = [
    { conditionId: "parts", smpPath: "Parts", values: {} },
    { conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } },
    { conditionId: "selfWeight", smpPath: "Parts", values: { modulus: 1, direction: [0, 0, 1] } },
  ];
  stat.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.0e11, POISSON_RATIO: 0.3 } }];
  const statRun = await run("110-static", mesh, stat);
  const statVtk = (await lastVtkModel(statRun.dir)).model;
  const staticTip = Math.abs(nodalValue(statVtk, "DISPLACEMENT", tip, 2));
  const lowVsStatic = Math.abs(low.displacementPeak - staticTip) / staticTip;
  add(
    "the response at the lowest frequency approaches the static deflection under the same acceleration",
    Number.isFinite(staticTip) && staticTip > 0 && lowVsStatic <= 0.01,
    {
      lowestFrequencyHz: low.frequencyHz,
      lowestFrequencyDisplacement: low.displacementPeak,
      staticTipDisplacement: staticTip,
      relativeDifference: lowVsStatic,
      peakAcceleration: peak.accelerationPeak,
    }
  );
  return checks;
}

/**
 * A flat strip in the XY plane of 4-node shells (or 3-node ones), or a line of
 * beams along Z, which makes the case a 3D one. Parts, Start and End.
 */
function stripMesh({ kind = "quad", L = 1, b = 0.1, nx = 16, ny = 2 } = {}) {
  const rows = kind === "beam" ? 0 : ny;
  const id = (i, j) => 1 + i + (nx + 1) * j;
  const nodes = [], cells = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= nx; i++) nodes.push(kind === "beam" ? [id(i, j), 0, 0, (i * L) / nx] : [id(i, j), (i * L) / nx, (j * b) / rows, 0]);
  if (kind === "beam") for (let i = 0; i < nx; i++) cells.push([id(i, 0), id(i + 1, 0)]);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < nx; i++) {
      const q = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
      if (kind === "tri") cells.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
      else cells.push(q);
    }
  }
  return blockMesh(nodes, cells, `Element3D${cells[0].length}N`, { Start: (n) => n[1] + n[3] === 0, End: (n) => n[1] + n[3] === L });
}

/** A flat frame of two-node beams: `lines` are [from, to] points, cut into `n` elements each. */
function flatFrameMesh(lines, groups, n = 16) {
  const ids = new Map(), nodes = [], cells = [];
  const at = (x, y) => {
    const key = `${x.toFixed(9)},${y.toFixed(9)}`;
    if (!ids.has(key)) {
      ids.set(key, nodes.length + 1);
      nodes.push([nodes.length + 1, x, y, 0]);
    }
    return ids.get(key);
  };
  for (const [[x0, y0], [x1, y1]] of lines) {
    const point = (i) => at(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
    for (let i = 0; i < n; i++) cells.push([point(i), point(i + 1)]);
  }
  return blockMesh(nodes, cells, "Element2D2N", groups);
}

/** A solid bar of 20-node hexahedra. */
function solidBarMesh({ L = 1, b = 0.1, h = 0.02, nx = 16 } = {}) {
  const ids = new Map(), nodes = [], cells = [];
  const at = (i, j, k) => {
    const key = `${i},${j},${k}`;
    if (!ids.has(key)) {
      ids.set(key, nodes.length + 1);
      nodes.push([nodes.length + 1, (i * L) / (2 * nx), (j * b) / 2, (k * h) / 2]);
    }
    return ids.get(key);
  };
  const corner = [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 2], [2, 0, 2], [2, 2, 2], [0, 2, 2]];
  const middle = [[1, 0, 0], [2, 1, 0], [1, 2, 0], [0, 1, 0], [0, 0, 1], [2, 0, 1], [2, 2, 1], [0, 2, 1], [1, 0, 2], [2, 1, 2], [1, 2, 2], [0, 1, 2]];
  for (let e = 0; e < nx; e++) cells.push([...corner, ...middle].map(([i, j, k]) => at(2 * e + i, j, k)));
  return blockMesh(nodes, cells, "Element3D20N", { Start: (n) => n[1] === 0, End: (n) => n[1] === L });
}

function blockMesh(nodes, cells, element, groups, bodies = {}) {
  const part = (name, ids, elements = []) =>
    `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${ids.join("\n")}\nEnd SubModelPartNodes\n` +
    (elements.length ? `Begin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\n` : "") +
    "End SubModelPart\n";
  return (
    `Begin Properties 0\nEnd Properties\nBegin Nodes\n${nodes.map((n) => n.join(" ")).join("\n")}\nEnd Nodes\n` +
    `Begin Elements ${element}\n${cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`).join("\n")}\nEnd Elements\n` +
    part("Parts", nodes.map((n) => n[0]), cells.map((_, i) => i + 1)) +
    Object.entries(groups).map(([name, pick]) => part(name, nodes.filter((n) => pick(n)).map((n) => n[0]))).join("") +
    Object.entries(bodies).map(([name, ids]) => part(name, [...new Set(ids.flatMap((i) => cells[i - 1]))], ids)).join("")
  );
}

/** An I-beam along X as the middle surfaces of its web and flanges, all sharing nodes. */
function iBeamMesh({ L, width, height, nx, flange, web }) {
  const ids = new Map(), nodes = [], cells = { Flanges: [], Web: [] };
  const at = (x, y, z) => {
    const key = [x, y, z].map((v) => v.toFixed(9)).join();
    if (!ids.has(key)) {
      ids.set(key, nodes.length + 1);
      nodes.push([nodes.length + 1, x, y, z]);
    }
    return ids.get(key);
  };
  const strip = (group, count, point) => {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < count; j++) {
        cells[group].push([[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, c]) => at((a * L) / nx, ...point(c / count))));
      }
    }
  };
  for (const z of [0, height]) strip("Flanges", flange, (t) => [(t - 0.5) * width, z]);
  strip("Web", web, (t) => [0, t * height]);
  const part = (name, kind, ids, points) =>
    `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${[...new Set(points)].join("\n")}\nEnd SubModelPartNodes\n` +
    `Begin SubModelPart${kind}\n${ids.join("\n")}\nEnd SubModelPart${kind}\nEnd SubModelPart\n`;
  // The end edges of the flanges, cut into the line conditions a line load needs.
  const lines = [], edges = [];
  for (const [name, x, z] of [["PullStart", 0, 0], ["PushStart", 0, height], ["PullEnd", L, 0], ["PushEnd", L, height]]) {
    const row = Array.from({ length: flange + 1 }, (_, j) => at(x, (j / flange - 0.5) * width, z));
    const ids = row.slice(1).map((n, j) => lines.push(`${lines.length + 1} 0 ${row[j]} ${n}`));
    edges.push(part(name, "Conditions", ids, row));
  }
  const elements = [...cells.Flanges, ...cells.Web];
  return blockMesh(nodes, elements, "Element3D4N", {
    Fork: (n) => (n[1] === 0 || n[1] === L) && n[2] === 0,
    Axial: (n) => n[1] === 0 && n[2] === 0 && n[3] === 0,
  }).replace("End Elements\n", `End Elements\nBegin Conditions LineCondition3D2N\n${lines.join("\n")}\nEnd Conditions\n`) + edges.join("") +
    Object.entries(cells).map(([name, list]) => part(name, "Elements", list.map((c) => elements.indexOf(c) + 1), list.flat())).join("");
}

const STEEL = { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0 };
const materialFor = (elementBase, values, { b = 0.1, h = 0.02 } = {}) => {
  if (/^(Total|Updated)LagrangianElement$/.test(elementBase)) return { smpPath: "Parts", lawId: "linear_elastic_3d", values: { ...STEEL, ...values } };
  if (elementBase.endsWith("BeamElement")) {
    return {
      smpPath: "Parts",
      lawId: "beam_3d",
      values: { ...STEEL, CROSS_AREA: b * h, I33: (b * h ** 3) / 12, I22: (h * b ** 3) / 12, TORSIONAL_INERTIA: (b * h ** 3) / 3, ...values },
    };
  }
  const lawId = elementBase.startsWith("ShellThin") ? "linear_elastic_plane_stress" : "shell";
  return { smpPath: "Parts", lawId, values: { ...STEEL, THICKNESS: h, ...values } };
};
const CLAMP = [0, 0, 0];

/** Runs a case expected to fail and returns its log. */
async function failingRun(run, label, mesh, state) {
  try {
    await run(label, mesh, state);
  } catch (e) {
    return String(e.message);
  }
  return "";
}

async function verify120(run, ctx) {
  const { checks, add } = passChecks();
  const L = 1, b = 0.1, h = 0.02, E = STEEL.YOUNG_MODULUS;
  const euler = (Math.PI ** 2 * E * b * h ** 3) / 12 / (4 * L * L);
  const nodeCount = (mesh) => (mesh.match(/Begin SubModelPart End\nBegin SubModelPartNodes\n([\d\n]+)\nEnd/)?.[1] ?? "").split("\n").length;
  const state = (elementBase, mesh, direction, force, extra = {}) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "buckling", elementBase, eigenCount: 3, ...(extra.problem ?? {}) });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Start", values: { value: CLAMP, constrained: true } },
      ...(elementBase === "TotalLagrangianElement" ? [] : [{ conditionId: "rotation", smpPath: "Start", values: { value: CLAMP, constrained: true } }]),
      // The point load acts on every node of the part.
      { conditionId: "pointLoad", smpPath: "End", values: { modulus: force / nodeCount(mesh), direction } },
    ];
    s.materials = [materialFor(elementBase, extra.material ?? {}, extra)];
    return s;
  };
  const factors = (r) => {
    const { parseBucklingResults } = out("problemtype/stability.js");
    return parseBucklingResults(fs.readFileSync(path.join(r.dir, "kkss-buckling-v1.json"), "utf8")).factors;
  };
  const P = 1000;
  for (const [elementBase, kind] of [
    ["ShellThinElementCorotational", "quad"],
    ["ShellThinElementCorotational", "tri"],
    ["MITCThickShellCorotationalElement", "quad"],
    ["CSDSG3ThickShellCorotationalElement", "tri"],
    ["CrBeamElement", "beam"],
  ]) {
    const mesh = stripMesh({ kind, L, b });
    const r = await run(`120-column-${elementBase}-${kind}`, mesh, state(elementBase, mesh, kind === "beam" ? [0, 0, -1] : [-1, 0, 0], P));
    const ratio = (factors(r)[0] * P) / euler;
    const modes = fs.existsSync(path.join(r.dir, "EigenResults")) ? fs.readdirSync(path.join(r.dir, "EigenResults")) : [];
    add(`${elementBase} (${kind}): a clamped column buckles at Euler's load within 1 %`, Math.abs(ratio - 1) < 0.01 && modes.length > 0, { ratio, factors: factors(r), files: modes.slice(0, 3), seconds: r.seconds });
  }
  {
    // Flat frames: a cantilever column of another length than 1, which hid the
    // 2D beam's error, and a portal that sways (kH cot kH = -6 for equal members).
    const flat = (mesh, force) => {
      const s = state("CrBeamElement", mesh, [0, -1, 0], force);
      s.materials = [{ smpPath: "Parts", lawId: "beam_2d", values: { ...STEEL, CROSS_AREA: b * h, I33: (b * h ** 3) / 12 } }];
      return s;
    };
    const H = 2, EI = (E * b * h ** 3) / 12;
    const column = flatFrameMesh([[[0, 0], [0, H]]], { Start: (n) => n[2] === 0, End: (n) => n[2] === H });
    const byColumn = (factors(await run("120-flat-column", column, flat(column, P)))[0] * P) / ((Math.PI ** 2 * EI) / (4 * H * H));
    add("a flat column of 2D beams buckles at Euler's load within 1 %", Math.abs(byColumn - 1) < 0.01, { ratio: byColumn });
    let kH = 2.7;
    for (let i = 0; i < 50; i++) kH -= (kH * Math.cos(kH) + 6 * Math.sin(kH)) / (7 * Math.cos(kH) - kH * Math.sin(kH));
    const portal = flatFrameMesh([[[0, 0], [0, H]], [[0, H], [H, H]], [[H, H], [H, 0]]], { Start: (n) => n[2] === 0, End: (n) => n[2] === H && (n[1] === 0 || n[1] === H) });
    const byPortal = (factors(await run("120-flat-portal", portal, flat(portal, 2 * P)))[0] * P) / ((kH ** 2 * EI) / H ** 2);
    add("a flat portal with clamped feet sways at the closed-form load within 1 %", Math.abs(byPortal - 1) < 0.01, { ratio: byPortal, kH });
  }
  {
    const errors = [];
    for (const nx of [2, 4, 8]) {
      const mesh = solidBarMesh({ L, b, h, nx });
      const r = await run(`120-column-solid-${nx}`, mesh, state("TotalLagrangianElement", mesh, [-1, 0, 0], P));
      errors.push(Math.abs((factors(r)[0] * P) / euler - 1));
    }
    add("a solid column of 20-node hexahedra comes within 2 % of Euler's load, closer with every refinement", errors[2] < 0.02 && errors[0] > errors[1] && errors[1] > errors[2], { errors });
  }
  {
    // A deep strip bent in its own plane by a tip force twists out of it.
    const thin = 0.005;
    const mesh = stripMesh({ kind: "quad", L, b, nx: 40, ny: 4 });
    const J = ((b * thin ** 3) / 3) * (1 - (0.63 * thin) / b);
    const theory = (4.013 * Math.sqrt(((E * b * thin ** 3) / 12) * (E / 2) * J)) / L ** 2;
    const r = await run("120-lateral-torsional", mesh, state("MITCThickShellCorotationalElement", mesh, [0, 1, 0], 100, { b, h: thin }));
    const ratio = (factors(r)[0] * 100) / theory;
    add("a deep cantilever strip buckles sideways within 8 % of the narrow-beam formula", Math.abs(ratio - 1) < 0.08, { ratio, theory });
  }
  {
    // FreeCAD's lateral-torsional example: an I-beam on fork supports under a
    // constant moment, put in as opposite forces on the end edges of its flanges.
    const [length, width, height, tf, tw, nu] = [10, 0.15, 0.2786, 0.0107, 0.0071, 0.3];
    const Iz = (2 * tf * width ** 3 + height * tw ** 3) / 12;
    const GJ = ((E / 2 / (1 + nu)) * (2 * width * tf ** 3 + height * tw ** 3)) / 3;
    const warping = (E * tf * width ** 3 * height ** 2) / 24;
    const theory = (Math.PI / length) * Math.sqrt(E * Iz * (GJ + (Math.PI / length) ** 2 * warping));
    const force = 155350;
    const ratios = [];
    for (const size of [{ nx: 50, flange: 2, web: 4 }, { nx: 100, flange: 4, web: 8 }]) {
      const s = baseStructuralState();
      const elementBase = "MITCThickShellCorotationalElement";
      Object.assign(s.values.problem, { solverType: "buckling", elementBase, eigenCount: 1 });
      const pull = (smpPath, x) => ({ conditionId: "lineLoad", smpPath, values: { modulus: force / width, direction: [x, 0, 0] } });
      s.assignments = [
        { conditionId: "parts", smpPath: "Flanges", values: {} },
        { conditionId: "parts", smpPath: "Web", values: {} },
        { conditionId: "displacement", smpPath: "Fork", values: { value: [null, 0, 0], constrained: [false, true, true] } },
        { conditionId: "displacement", smpPath: "Axial", values: { value: [0, null, null], constrained: [true, false, false] } },
        pull("PullStart", -1), pull("PushStart", 1), pull("PullEnd", 1), pull("PushEnd", -1),
      ];
      s.materials = [["Flanges", tf], ["Web", tw]].map(([smpPath, h]) => ({ ...materialFor(elementBase, { POISSON_RATIO: nu }, { h }), smpPath }));
      const r = await run(`120-i-beam-${size.nx}`, iBeamMesh({ L: length, width, height, ...size }), s);
      ratios.push((factors(r)[0] * force * height) / theory);
    }
    add("an I-beam on fork supports buckles within 2 % of the closed-form moment of FreeCAD's example, 43.28 kNm", Math.abs(theory / 43280 - 1) < 1e-3 && Math.abs(ratios[1] - 1) < 0.02, { ratios, theory });
  }
  {
    // Loads that are not point loads rise with the factor too.
    const beam = stripMesh({ kind: "beam", L });
    const weight = state("CrBeamElement", beam, [0, 0, -1], P);
    weight.assignments[3] = { conditionId: "selfWeight", smpPath: "Parts", values: { modulus: 9.81, direction: [0, 0, -1] } };
    const tallest = (7.8373 * E * b * h ** 3) / 12 / L ** 3 / (STEEL.DENSITY * 9.81 * b * h);
    const byWeight = factors(await run("120-self-weight", beam, weight))[0] / tallest;
    add("a standing column buckles under a multiple of its own weight within 1 % of the closed form", Math.abs(byWeight - 1) < 0.01, { ratio: byWeight });
    const mesh = stripMesh({ kind: "quad", L, b, nx: 32 });
    const pushed = state("MITCThickShellCorotationalElement", mesh, [-1, 0, 0], P);
    // Clamped at both ends and shortened: four times the pinned load.
    pushed.assignments[3] = { conditionId: "displacement", smpPath: "End", values: { value: [-1e-4, 0, 0], constrained: true } };
    pushed.assignments.push({ conditionId: "rotation", smpPath: "End", values: { value: CLAMP, constrained: true } });
    const shortening = ((4 * Math.PI ** 2 * h ** 2) / 12 / L) / 1e-4;
    const byMovement = factors(await run("120-shortened", mesh, pushed))[0] / shortening;
    add("a clamped column pushed together buckles at the closed-form shortening within 1 %", Math.abs(byMovement - 1) < 0.01, { ratio: byMovement });
    // A stiff spring that holds the free end sideways: 8.183 times the load.
    for (const [elementBase, barMesh] of [["MITCThickShellCorotationalElement", mesh], ["TotalLagrangianElement", solidBarMesh({ L, b, h, nx: 16 })]]) {
      const propped = state(elementBase, barMesh, [-1, 0, 0], P);
      propped.assignments.push({ conditionId: "spring", smpPath: "End", values: { stiffness: [0, 0, 1e9] } });
      const bySpring = (factors(await run(`120-propped-${elementBase}`, barMesh, propped))[0] * P) / (8.183 * euler);
      add(`${elementBase}: a column propped by a stiff spring buckles at the closed-form load within 2 %`, Math.abs(bySpring - 1) < 0.02, { ratio: bySpring });
    }
  }
  {
    const mesh = stripMesh({ kind: "quad", L, b });
    const log = await failingRun(run, "120-tension", mesh, state("MITCThickShellCorotationalElement", mesh, [1, 0, 0], P));
    const file = path.join(ctx.root, fs.readdirSync(ctx.root).filter((d) => d.endsWith("120-tension")).pop() ?? "", "kkss-buckling-v1.json");
    const result = out("problemtype/stability.js").parseBucklingResults(fs.readFileSync(file, "utf8"));
    add("a part under tension gets no load factor, and the reason is stated", log.includes("no result") && result.status === "no_result" && result.factors.length === 0, { reason: result.reason });
  }
  return checks;
}

async function verify154(run, ctx) {
  const { checks, add } = passChecks();
  // A pinned bar, axially guided at one end: f = f0 sqrt(1 + N L^2 / (pi^2 E I)).
  const L = 1, b = 0.1, h = 0.02, E = 2.0e11, rho = STEEL.DENSITY, A = b * h, I = (b * h ** 3) / 12;
  const f0 = (Math.PI / 2 / L ** 2) * Math.sqrt((E * I) / (rho * A));
  const euler = (Math.PI ** 2 * E * I) / L ** 2 / A;
  const theory = (stress) => f0 * Math.sqrt(1 + stress / euler);
  const { parseLoadedFrequencies } = out("problemtype/stability.js");
  const state = (elementBase, nodesAtEnd, stress) => {
    const s = baseStructuralState();
    const beam = elementBase === "CrBeamElement";
    const free = [!beam, false, beam];
    Object.assign(s.values.problem, { solverType: "eigen_value", elementBase, eigenCount: 3, eigenPreload: true });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Start", values: { value: CLAMP, constrained: true } },
      { conditionId: "displacement", smpPath: "End", values: { value: free.map((f) => (f ? null : 0)), constrained: free.map((f) => !f) } },
      { conditionId: "pointLoad", smpPath: "End", values: { modulus: (Math.abs(stress) * A) / nodesAtEnd, direction: free.map((f) => (f ? Math.sign(stress) : 0)) } },
    ];
    if (beam) s.assignments.push({ conditionId: "rotation", smpPath: "Start", values: { value: [null, null, 0], constrained: [false, false, true] } });
    s.materials = [materialFor(elementBase, { YOUNG_MODULUS: E }, { b, h })];
    return s;
  };
  for (const [elementBase, kind, atEnd] of [["MITCThickShellCorotationalElement", "quad", 3], ["ShellThinElementCorotational", "tri", 3], ["CrBeamElement", "beam", 1]]) {
    const mesh = stripMesh({ kind, L, b, nx: 24, ny: 2 });
    for (const stress of [30e6, -30e6]) {
      const r = await run(`154-${elementBase}-${stress > 0 ? "tension" : "compression"}`, mesh, state(elementBase, atEnd, stress));
      const f = parseLoadedFrequencies(fs.readFileSync(path.join(r.dir, "kkss-frequencies-v1.json"), "utf8"));
      add(
        `${elementBase}: a pinned bar at ${stress / 1e6} MPa vibrates at the closed-form frequency within 1 %`,
        Math.abs(f.unloaded[0] / f0 - 1) < 0.01 && Math.abs(f.loaded[0] / theory(stress) - 1) < 0.01,
        { unloaded: f.unloaded[0], loaded: f.loaded[0], theory: [f0, theory(stress)], seconds: r.seconds }
      );
    }
  }
  for (const stress of [30e6, -30e6]) {
    // The same bar as a flat model of 2D beams.
    const flat = flatFrameMesh([[[0, 0], [L, 0]]], { Start: (n) => n[1] === 0, End: (n) => n[1] === L }, 24);
    const s = state("CrBeamElement", 1, stress);
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Start", values: { value: CLAMP, constrained: true } },
      { conditionId: "displacement", smpPath: "End", values: { value: [null, 0, null], constrained: [false, true, false] } },
      { conditionId: "pointLoad", smpPath: "End", values: { modulus: Math.abs(stress) * A, direction: [Math.sign(stress), 0, 0] } },
    ];
    s.materials = [{ smpPath: "Parts", lawId: "beam_2d", values: { ...STEEL, YOUNG_MODULUS: E, CROSS_AREA: A, I33: I } }];
    const r = await run(`154-flat-${stress > 0 ? "tension" : "compression"}`, flat, s);
    const f = parseLoadedFrequencies(fs.readFileSync(path.join(r.dir, "kkss-frequencies-v1.json"), "utf8"));
    add(
      `a flat bar of 2D beams at ${stress / 1e6} MPa vibrates at the closed-form frequency within 1 %`,
      Math.abs(f.unloaded[0] / f0 - 1) < 0.01 && Math.abs(f.loaded[0] / theory(stress) - 1) < 0.01,
      { unloaded: f.unloaded[0], loaded: f.loaded[0], theory: [f0, theory(stress)] }
    );
  }
  const mesh = stripMesh({ kind: "quad", L, b, nx: 24, ny: 2 });
  const log = await failingRun(run, "154-above-buckling", mesh, state("MITCThickShellCorotationalElement", 3, -80e6));
  add("compression above Euler's load is refused, not answered", log.includes("above the buckling load"), { euler: euler / 1e6, log: log.slice(-300) });
  return checks;
}

async function verify155(run, ctx) {
  const { checks, add } = passChecks();
  const L = 1, b = 0.1, h = 0.02, bend = (STEEL.YOUNG_MODULUS * b * h ** 3) / 12 / L ** 2;
  const nodeCount = (mesh) => (mesh.match(/Begin SubModelPart End\nBegin SubModelPartNodes\n([\d\n]+)\nEnd/)?.[1] ?? "").split("\n").length;
  const state = (elementBase, mesh, force, problem, material) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "non_linear", elementBase, startTime: 0, endTime: 1, residualRelTol: 1e-7, ...problem });
    s.assignments = [
      { conditionId: "parts", smpPath: "Parts", values: {} },
      { conditionId: "displacement", smpPath: "Start", values: { value: CLAMP, constrained: true } },
      ...(/^(Total|Updated)Lagrangian|^SmallDisp/.test(elementBase) ? [] : [{ conditionId: "rotation", smpPath: "Start", values: { value: CLAMP, constrained: true } }]),
      { conditionId: "pointLoad", smpPath: "End", values: { modulus: force / nodeCount(mesh), direction: elementBase.includes("Beam") ? [0, 1, 0] : [0, 0, 1] } },
    ];
    s.materials = [material ?? materialFor(elementBase, {}, { b, h })];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
    return s;
  };
  const tip = async (dir) => {
    const { model } = await lastVtkModel(dir);
    const id = [...nodalField(model, "DISPLACEMENT").ids].pop();
    return [0, 1, 2].map((c) => nodalValue(model, "DISPLACEMENT", id, c));
  };
  const cutsIn = (dir) => fs.readFileSync(path.join(dir, "case.kratosrun.log"), "utf8").match(/converged in \d+ cuts/g) ?? [];
  const rubber = { smpPath: "Parts", lawId: "hyperelastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3 } };
  const plastic = { smpPath: "Parts", lawId: "plasticity_j2_3d", values: { DENSITY: 7850, YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, YIELD_STRESS: 2.5e8, ISOTROPIC_HARDENING_MODULUS: 2e9 } };
  for (const [name, elementBase, mesh, load, iterations, material, limit = 1e-4, tolerance = 1e-7] of [
    ["thick shell", "MITCThickShellCorotationalElement", stripMesh({ kind: "quad" }), 5, 7],
    ["thin shell", "ShellThinElementCorotational", stripMesh({ kind: "tri" }), 5, 9],
    ["triangular thick shell", "CSDSG3ThickShellCorotationalElement", stripMesh({ kind: "tri" }), 5, 9],
    ["solid, total Lagrangian", "TotalLagrangianElement", solidBarMesh({ nx: 10 }), 5, 9],
    ["rubber, updated Lagrangian", "UpdatedLagrangianElement", solidBarMesh({ nx: 10 }), 5, 9, rubber],
    ["plastic solid", "SmallDisplacementElement", solidBarMesh({ nx: 10 }), 0.19, 4, plastic, 5e-3, 1e-4],
  ]) {
    const make = (problem) => state(elementBase, mesh, load * bend, { ...problem, residualRelTol: tolerance }, material);
    try {
      const fine = await tip((await run(`155-fine-${name}`, mesh, make({ loadSteps: 60, maxIteration: 30 }))).dir);
      const cut = await run(`155-cut-${name}`, mesh, make({ loadSteps: 2, maxIteration: iterations, loadStepCuts: true }));
      const found = await tip(cut.dir);
      const difference = Math.max(...found.map((v, i) => Math.abs(v - fine[i]))) / Math.hypot(...fine);
      const cuts = cutsIn(cut.dir);
      add(`${name}: steps that fail are cut and end at the shape of 60 small steps`, difference < limit && cuts.length > 0, { fine, found, difference, cuts });
    } catch (e) {
      add(name, false, { error: e.message.slice(0, 1200) });
    }
  }
  {
    // A bar that hardly hardens gives way: small fixed steps show at which share.
    const mesh = solidBarMesh({ nx: 10 }), force = (1.6 * 2.5e8 * b * h * h) / 4 / L;
    const weak = { ...plastic, values: { ...plastic.values, ISOTROPIC_HARDENING_MODULUS: 1e6 } };
    const make = (problem) => state("SmallDisplacementElement", mesh, force, { maxIteration: 15, residualRelTol: 1e-4, ...problem }, weak);
    const small = await run("155-collapse-small-steps", mesh, make({ loadSteps: 128 }));
    const records = fs.readFileSync(path.join(small.dir, "kkss-convergence-v2.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const lost = records.find((r) => r.converged === false && r.convergenceRatio > 0.01).time;
    const log = await failingRun(run, "155-collapse", mesh, make({ loadSteps: 4, loadStepCuts: true }));
    const share = Number(log.match(/could not be raised past ([\d.e+-]+) %/)?.[1]) / 100;
    const dir = path.join(ctx.root, fs.readdirSync(ctx.root).filter((d) => d.endsWith("155-collapse")).pop());
    add("a load the bar cannot carry stops where 128 small steps lose it, says so and keeps the complete steps", Math.abs(share - lost) <= 1 / 64 && vtkSteps(dir).length === Math.floor(share * 4), { share, lost, frames: vtkSteps(dir).length });
  }
  return checks;
}

async function verify158(run, ctx) {
  const { checks, add } = passChecks();
  const E = STEEL.YOUNG_MODULUS;
  const results = (dir) => out("problemtype/restsOn.js").parseRestsOn(fs.readFileSync(path.join(dir, "kkss-rests-on-v1.json"), "utf8"));
  const state = (elementBase, assignments, material, problem = {}) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase, startTime: 0, timeStep: 1, endTime: 0.5, ...problem });
    s.assignments = [["parts", "Parts", {}], ...assignments].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [material];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
    return s;
  };
  {
    // A beam of 2 m on supports at 0, 1 and 2 m, loaded at 0.5 m: half the load on each of the first two.
    const P = 1000, nx = 16, L = 2;
    const nodes = Array.from({ length: nx + 1 }, (_, i) => [i + 1, 0, 0, (i * L) / nx]);
    const at = (z) => (n) => Math.abs(n[3] - z) < 1e-9;
    const mesh = blockMesh(nodes, Array.from({ length: nx }, (_, i) => [i + 1, i + 2]), "Element3D2N", { A: at(0), B: at(1), C: at(2), Load: at(0.5) });
    const base = [["displacement", "A", { value: CLAMP, constrained: [true, false, true] }], ["rotation", "A", { value: CLAMP, constrained: [false, false, true] }], ["displacement", "C", { value: CLAMP, constrained: [true, false, false] }], ["pointLoad", "Load", { modulus: P, direction: [0, -1, 0] }]];
    const material = materialFor("CrLinearBeamElement");
    for (const [name, extra] of [["linear", {}], ["non-linear, in load steps that may be cut", { analysisType: "non_linear", elementBase: "CrBeamElement", loadSteps: 4, loadStepCuts: true, endTime: 1 }]]) {
      const r = await run(`158-three-supports-${name}`, mesh, state("CrLinearBeamElement", [...base, ...["A", "B", "C"].map((p) => ["restsOn", p, { floorSide: "-Y" }])], material, extra));
      const last = results(r.dir).steps.pop().supports;
      add(`a beam on three supports, loaded in the first span (${name}), carries half the load on each of the first two`, Math.abs(last[0].force / P - 0.5) < 2e-3 && Math.abs(last[1].force / P - 0.5) < 2e-3 && last[2].touching === 0, last);
    }
    const fixed = await run("158-ordinary-supports", mesh, state("CrLinearBeamElement", [...base, ...["A", "B", "C"].map((p) => ["displacement", p, { value: CLAMP, constrained: [false, true, false] }])], material));
    const pull = nodalValue((await lastVtkModel(fixed.dir)).model, "REACTION", nx + 1, 1) / P;
    add("with ordinary supports the third one pulls with 3/32 of the load", Math.abs(pull + 3 / 32) < 5e-3, { pull });
  }
  {
    // Blocks of three element types under an even pressure stay down on every node; under a pull at one end they lift there.
    const cells = { "20-node hexahedra": solidBarMesh({ L: 1, b: 0.2, h: 0.1, nx: 8 }), "8-node hexahedra": gridBar(8, false), "4-node tetrahedra": gridBar(8, true) };
    for (const [name, text] of Object.entries(cells)) {
      const mesh = withParts(text, { Bottom: (n) => n[3] === 0, Top: (n) => n[3] > 0.0999, Tip: (n) => n[1] === 1 && n[3] > 0.0999, Corner: (n) => n[1] === 0 && n[2] === 0 && n[3] === 0, Edge: (n) => n[1] === 0 && n[3] === 0 });
      const slide = [["displacement", "Edge", { value: CLAMP, constrained: [true, false, false] }], ["displacement", "Corner", { value: CLAMP, constrained: [false, true, false] }]];
      const material = { smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: E, POISSON_RATIO: 0 } };
      const weight = 7850 * 9.81 * 0.02;
      const down = [["restsOn", "Bottom", {}], ["selfWeight", "Parts", { modulus: 9.81, direction: [0, 0, -1] }]];
      const flat = results((await run(`158-weight-${name}`, mesh, state("SmallDisplacementElement", [...slide, ...down], material))).dir).steps[0].supports[0];
      add(`${name}: a block under its own weight rests on every node with its weight`, flat.touching === flat.nodes && Math.abs(flat.force / weight - 1) < 1e-6, { ...flat, weight });
      const tipNodes = 3, lift = 0.4 * weight;
      const r = await run(`158-lifted-${name}`, mesh, state("SmallDisplacementElement", [...slide, ...down, ["pointLoad", "Tip", { modulus: lift / tipNodes, direction: [0, 0, 1] }]], material));
      const up = results(r.dir).steps[0].supports[0];
      const { model } = await lastVtkModel(r.dir), field = nodalField(model, "DISPLACEMENT"), reaction = nodalField(model, "REACTION");
      let lowest = 0, pulled = 0;
      field.ids.forEach((id, i) => { lowest = Math.min(lowest, field.values[i * 3 + 2]); });
      const bottom = new Set(nodeIdsWhere(text, (n) => n[3] === 0));
      const bottomLowest = Math.min(...[...field.ids].map((id, i) => (bottom.has(id) ? field.values[i * 3 + 2] : 0)));
      reaction.ids.forEach((id, i) => { if (bottom.has(id)) pulled = Math.min(pulled, reaction.values[i * 3 + 2]); });
      add(`${name}: pulled up at one end it lifts there, and nothing goes into the floor`, up.touching > 0 && up.touching < 0.5 * up.nodes && bottomLowest > -1e-15 && Math.abs(up.force / (weight - lift) - 1) < 1e-6, { ...up, bottomLowest, pulled, expected: weight - lift });
    }
    const mesh = withParts(cells["8-node hexahedra"], { Bottom: (n) => n[3] === 0, Low: (n) => n[3] === 0 && n[1] === 1, Clamp: (n) => n[1] === 0 });
    const material = { smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: 7850, YOUNG_MODULUS: E, POISSON_RATIO: 0 } };
    const gapState = (force) => state("SmallDisplacementElement", [["displacement", "Clamp", { value: CLAMP, constrained: true }], ["restsOn", "Low", { floorSide: "-Z", gap: 1e-4 }], ["pointLoad", "Low", { modulus: force / 3, direction: [0, 0, -1] }]], material);
    const open = results((await run("158-gap-open", mesh, gapState(10))).dir).steps[0].supports[0];
    const shut = await run("158-gap-closed", mesh, gapState(10000));
    const closed = results(shut.dir).steps[0].supports[0], end = nodalValue((await lastVtkModel(shut.dir)).model, "DISPLACEMENT", nodeIdsWhere(cells["8-node hexahedra"], (n) => n[3] === 0 && n[1] === 1)[0], 2);
    add("a gap stays open under a small load and closes at its size under a large one", open.touching === 0 && closed.touching === closed.nodes && Math.abs(end + 1e-4) < 1e-9, { open, closed, end });
    const lifted = await failingRun(run, "158-lifts-off", withParts(cells["8-node hexahedra"], { Bottom: (n) => n[3] === 0, Side: (n) => n[1] === 0 && n[3] === 0 }), state("SmallDisplacementElement", [["displacement", "Side", { value: CLAMP, constrained: [true, true, false] }], ["restsOn", "Bottom", {}], ["selfWeight", "Parts", { modulus: 9.81, direction: [0, 0, 1] }]], material));
    add("a part pulled off its only floor stops with the reason", /lifts off every floor/.test(lifted), { message: lifted.match(/Rests on: the part.*/)?.[0] });
    const loose = await failingRun(run, "158-loose", mesh, state("SmallDisplacementElement", [["restsOn", "Bottom", {}], ["selfWeight", "Parts", { modulus: 9.81, direction: [0, 0, -1] }]], material));
    add("a part that can still slide is refused before the run", /can still slide along X and Y/.test(loose), { message: loose.match(/The part can still.*/)?.[0] });
  }
  return checks;
}

async function verify159(run) {
  const { checks, add } = passChecks();
  const { parseEnergy, energyDrift, totalEnergy } = out("problemtype/energyBalance.js");
  const L = 1, b = 0.1, h = 0.02, E = 2.1e11, rho = 7850, F = 20, g = 9.81;
  const omega = 1.8751041 ** 2 * Math.sqrt((E * h * h) / (12 * rho)), period = (2 * Math.PI) / omega, T = period;
  const beamNodes = Array.from({ length: 11 }, (_, i) => [i + 1, 0, 0, i / 10]);
  const shellNodes = beamNodes.flatMap(([i, , , z]) => [[2 * i - 1, 0, 0, z], [2 * i, b, 0, z]]);
  const strips = Array.from({ length: 10 }, (_, i) => [2 * i + 1, 2 * i + 3, 2 * i + 4, 2 * i + 2]);
  const ends = { Fixed: (n) => n[3] === 0, Tip: (n) => n[3] === 1 }, solidEnds = { Fixed: (n) => n[1] === 0, Tip: (n) => n[1] === 1 };
  const section = { SECTION_TYPE: "direct", CROSS_AREA: b * h, I22: (b * h ** 3) / 12, I33: (b * h ** 3) / 12, TORSIONAL_INERTIA: 1e-6 };
  const beam = (elementBase) => ({
    elementBase, mesh: blockMesh(beamNodes, Array.from({ length: 10 }, (_, i) => [i + 1, i + 2]), "Element3D2N", ends), tips: 1,
    material: (() => { const m = materialFor(elementBase); return { ...m, values: { ...m.values, ...section, DENSITY: rho, YOUNG_MODULUS: E, POISSON_RATIO: 0 } }; })(),
  });
  const shell = (elementBase, cells, lawId = "linear_elastic_plane_stress") => ({
    elementBase, mesh: blockMesh(shellNodes, cells, `Element3D${cells[0].length}N`, ends), tips: 2,
    material: (() => { const m = materialFor(elementBase); return { ...m, lawId, values: { ...m.values, THICKNESS: h, DENSITY: rho, YOUNG_MODULUS: E, POISSON_RATIO: 0 } }; })(),
  });
  const triangles = strips.flatMap(([p, q, r, s]) => [[p, q, r], [p, r, s]]);
  const solidText = solidBarMesh({ L, b, h, nx: 8 });
  const solid = {
    elementBase: "SmallDisplacementElement", tips: nodeIdsWhere(solidText, solidEnds.Tip).length,
    mesh: withParts(solidText, solidEnds), material: { smpPath: "Parts", lawId: "linear_elastic_3d", values: { DENSITY: rho, YOUNG_MODULUS: E, POISSON_RATIO: 0 } },
  };
  // The load rises over two swings and is dropped, so the part is let go from a bent shape.
  const upTo1 = (x) => `(${x}+1-abs(${x}-1))/2`;
  const pullOver = (T, step = `(${2.505 * T}-t)*${1e6 / T}`) => `${F}*${upTo1(`t/${2 * T}`)}*(1+(${step})/abs(${step}))/2`;
  const drive = async (label, part, { steps = 100, swings = 10, period: T = period, problem = {}, load = pullOver(T), more = [], wall = CLAMP } = {}) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "dynamic", analysisType: "linear", elementBase: part.elementBase, schemeType: "newmark", startTime: 0, timeStep: T / steps, endTime: (2.5 + swings) * T - 0.5 * (T / steps), energyBalance: true, ...problem });
    const flat = part.tips === 1 || part.tips === 2;
    s.assignments = [
      ["parts", "Parts", {}],
      ["displacement", "Fixed", { value: wall, constrained: true }],
      ...(flat ? [["rotation", "Fixed", { value: CLAMP, constrained: true }]] : []),
      ...(load ? [["pointLoad", "Tip", { modulus: typeof load === "string" ? `(${load})/${part.tips}` : load / part.tips, direction: flat ? [0, 1, 0] : [0, 0, 1] }]] : []),
      ...more,
    ].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [part.material];
    s.output = { ...s.output, controlType: "step", interval: 100000, nodalVariables: ["DISPLACEMENT"] };
    const r = await run(`159-${label}`, part.mesh, s);
    const energy = parseEnergy(fs.readFileSync(path.join(r.dir, "kkss-energy-v1.csv"), "utf8"));
    return { ...r, energy, drift: energyDrift(energy), last: energy.rows[energy.rows.length - 1] };
  };
  const bent = (F * F * L ** 3) / (6 * E * ((b * h ** 3) / 12));
  const parts = {
    "solid": solid, "linear beam": beam("CrLinearBeamElement"), "corotational beam": beam("CrBeamElement"),
    "thin shell": shell("ShellThinElement", triangles), "corotational thin shell": shell("ShellThinElementCorotational", triangles),
    "corotational thick shell": shell("ShellThickElementCorotational", strips, "shell"),
  };
  for (const [name, part] of Object.entries(parts)) {
    const nonLinear = part.elementBase === "CrBeamElement" ? { analysisType: "non_linear", residualRelTol: 1e-8 } : {};
    const r = await drive(name.replaceAll(" ", "-"), part, { problem: nonLinear });
    // Fixed supports take in no energy, so the work of the load is what the bent shape holds.
    const put = r.last.external;
    add(`${name}: let go from a bent shape, it keeps its energy over ten swings`, Math.abs(r.drift) < 0.01 && Math.abs(put / bent - 1) < 0.05, { drift: r.drift, put, bent });
  }
  {
    const coarse = await drive("coarse", solid, { steps: 5, problem: { schemeType: "bossak" } });
    add("a time step 20 times larger shows a drift", Math.abs(coarse.drift) > 0.05, { drift: coarse.drift });
    for (const [name, part, problem, complete] of [
      ["mass", parts["linear beam"], { rayleighAlpha: 0.04 * omega }, true],
      ["stiffness", solid, { rayleighBeta: 0.04 / omega }, true],
      ["stiffness", parts["linear beam"], { rayleighBeta: 0.04 / omega }, false],
    ]) {
      const damped = await drive(`damped-${name}-${part.elementBase}`, part, { problem });
      // The highest kinetic energy of the last swing, against that of the undamped beam at the same time.
      const top = damped.energy.rows.filter((r) => r.time > 11.5 * T).reduce((a, r) => (r.kinetic > a.kinetic ? r : a));
      const left = top.kinetic, expected = bent * Math.exp(-2 * 0.02 * omega * (top.time - 2.505 * T));
      const balance = complete ? Math.abs(damped.drift) < 0.01 && damped.energy.missing.length === 0 : damped.drift === undefined && damped.energy.missing.length === 1;
      add(`2% damping by ${name} (${part.elementBase}): the swing dies away as predicted and the ${complete ? "loss balances" : "missing loss is named"}`, balance && Math.abs(left / expected - 1) < 0.1, { drift: damped.drift, missing: damped.energy.missing, left, expected });
    }
    const weight = await drive("weight", parts["thin shell"], { load: null, swings: 4, more: [["selfWeight", "Parts", { modulus: g, direction: [0, -1, 0] }]] });
    add("a shell dropped into its own weight balances the work of gravity", Math.abs(weight.drift) < 0.01 && weight.last.external !== 0, { drift: weight.drift });
    const shaken = await drive("shaken", parts["linear beam"], { load: null, swings: 4, wall: [0, `0.001*sin(${0.7 * omega}*t)`, 0] });
    add("a shaken support puts its work into the balance", Math.abs(shaken.drift) < 0.01 && shaken.energy.missing.length === 0 && Math.max(...shaken.energy.rows.map((r) => r.external)) > 0, { drift: shaken.drift, missing: shaken.energy.missing });
    const bar = gridBar(16, false), stout = { ...solid, tips: nodeIdsWhere(bar, solidEnds.Tip).length, mesh: withParts(bar, solidEnds) };
    const calm = await drive("explicit", stout, { period: T / 5, steps: 2000, swings: 1, problem: { timeIntegration: "explicit" } });
    add("an explicit run with a small step keeps its energy", Math.abs(calm.drift) < 0.02, { drift: calm.drift });
  }
  {
    const beamState = (elementBase, problem, more = []) => {
      const s = baseStructuralState();
      Object.assign(s.values.problem, { solverType: "dynamic", elementBase, ...problem });
      s.assignments = [["parts", "Parts", {}], ["displacement", "Fixed", { value: CLAMP, constrained: true }], ["rotation", "Fixed", { value: CLAMP, constrained: true }], ...more].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
      s.materials = [beam(elementBase).material];
      return s;
    };
    const mesh = parts["linear beam"].mesh;
    const massless = await failingRun(run, "159-massless", mesh, beamState("LinearTimoshenkoBeamElement", {}));
    add("a beam that Kratos gives no mass is refused in a dynamic run", /no mass/.test(massless), { message: massless.slice(0, 200) });
    const inertia = await failingRun(run, "159-inertia", mesh, beamState("CrLinearBeamElement", {}, [["pointMass", "Tip", { mass: 1, inertia: 0.1 }]]));
    add("a rotational inertia that implicit runs would leave out is refused", /rotational inertia/.test(inertia), { message: inertia.slice(0, 200) });
  }
  return checks;
}

const meshNodes = (text) => text.split("Begin Nodes\n")[1].split("\nEnd Nodes")[0].split("\n").map((l) => l.trim().split(/\s+/).map(Number));
const nodeIdsWhere = (text, pick) => meshNodes(text).filter(pick).map((n) => n[0]);
const withParts = (text, groups) => text + Object.entries(groups).map(([name, pick]) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${nodeIdsWhere(text, pick).join("\n")}\nEnd SubModelPartNodes\nEnd SubModelPart\n`).join("");
/** A bar 1 x 0.2 x 0.1 of nx x 2 x 1 hexahedra, or of the tetrahedra they split into. */
function gridBar(nx, tetrahedra) {
  const id = (i, j, k) => 1 + i + (nx + 1) * (j + 3 * k), nodes = [], cells = [];
  for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) for (let i = 0; i <= nx; i++) nodes.push([id(i, j, k), i / nx, 0.1 * j, 0.1 * k]);
  for (let j = 0; j < 2; j++) for (let i = 0; i < nx; i++) {
    const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([a, b, d]) => id(i + a, j + b, d));
    if (tetrahedra) for (const t of [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]]) cells.push(t.map((q) => c[q]));
    else cells.push(c);
  }
  return blockMesh(nodes, cells, `Element3D${tetrahedra ? 4 : 8}N`, {});
}

/** Every solid element with every law it is offered for, one block sheared past yield: the force must be the one of the law. */
async function verifyLaws(run) {
  const { checks, add } = passChecks();
  const { structural } = out("problemtype/builtins/structural.js");
  const square = [[1, 0, 0, 0], [2, 1, 0, 0], [3, 1, 1, 0], [4, 0, 1, 0]], cube = [0, 1].flatMap((z) => square.map(([id, x, y]) => [id + 4 * z, x, y, z]));
  const groups = { Fixed: (n) => n[2] === 0, Loaded: (n) => n[2] === 1 };
  const meshes = {
    2: { "2D4N": blockMesh(square, [[1, 2, 3, 4]], "Element2D4N", groups), "2D3N": blockMesh(square, [[1, 2, 3], [1, 3, 4]], "Element2D3N", groups) },
    3: {
      "3D8N": blockMesh(cube, [[1, 2, 3, 4, 5, 6, 7, 8]], "Element3D8N", groups),
      "3D4N": blockMesh(cube, [[1, 2, 3, 7], [1, 3, 4, 7], [1, 4, 8, 7], [1, 8, 5, 7], [1, 5, 6, 7], [1, 6, 2, 7]], "Element3D4N", groups),
    },
  };
  const formulations = structural.decl.sections.flatMap((x) => x.fields).find((f) => f.id === "elementBase").options.map((o) => o.value);
  for (const law of structural.decl.materialLaws.filter((l) => ["Elastic", "Hyperelastic", "Plasticity", "Damage", "Viscous"].includes(l.group) && !l.id.endsWith("axisym"))) {
    const inelastic = law.group === "Plasticity" || law.group === "Damage", ratios = {}, wrong = [];
    // Shells and the 3D-only solid shell need meshes of their own.
    for (const elementBase of formulations.filter((f) => law.when.oneOf.includes(f) && !f.startsWith("Shell") && !f.startsWith("SolidShell"))) {
      for (const [shape, mesh] of Object.entries(meshes[law.domainSize])) {
        const s = baseStructuralState();
        Object.assign(s.values.problem, { solverType: "static", analysisType: "non_linear", elementBase, timeStep: 0.1, endTime: 0.95, maxIteration: 30 });
        const parts = [["parts", "Parts", {}], ["displacement", "Fixed", { value: CLAMP, constrained: true }], ["displacement", "Loaded", { value: ["0.004*t", 0, 0], constrained: true }]];
        s.assignments = parts.map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
        s.materials = [{ smpPath: "Parts", lawId: law.id, values: { YOUNG_MODULUS: 2.1e11, POISSON_RATIO: 0.3, YIELD_STRESS: 2.5e8, FRACTURE_ENERGY: 1e8 } }];
        s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
        const label = `${elementBase} ${shape}`;
        try {
          const { model } = await lastVtkModel((await run(`laws-${law.id}-${elementBase}-${shape}`, mesh, s)).dir);
          const field = nodalField(model, "REACTION"), top = law.domainSize === 2 ? [3, 4] : [3, 4, 7, 8];
          const force = Math.abs(top.reduce((sum, id) => sum + nodalValue(model, "REACTION", id, 0), 0));
          if (!field) throw new Error("no reactions");
          ratios[label] = force / (inelastic ? 2.5e8 / Math.sqrt(3) : (2.1e11 / 2.6) * 0.004);
          // The Kelvin law creeps up to its load; it only has to run.
          if (law.id !== "viscous_kelvin_3d" && !(Math.abs(ratios[label] - 1) < 0.02)) wrong.push(label);
        } catch (e) {
          // The formulation has no element of this shape.
          if (!/has no ".*" variant/.test(e.message)) wrong.push(`${label}: ${e.message.slice(0, 200)}`);
        }
      }
    }
    add(`${law.id}: ${Object.keys(ratios).length} element shapes give the force of the law`, wrong.length === 0 && Object.keys(ratios).length > 0, { lowest: Math.min(...Object.values(ratios)), highest: Math.max(...Object.values(ratios)), wrong });
  }
  return checks;
}

/** Every shell element with every law it is offered for: the tip of a strip must bend by FL³/3EI. */
/**
 * A beam of length 2 along Z (or X in 2D), clamped at both ends, with a load of 1000 N at
 * midspan. `Left` and `Right` are its halves, each of two elements; the right
 * half runs backwards, so an end is not where its elements start.
 */
async function verify131(run) {
  const { checks, add } = passChecks();
  const L = 2, P = 1000, I = 2e-6, EI = 2.1e11 * I, clamp = { value: CLAMP, constrained: true };
  const nodes = [0, 0.5, 1, 1.5, 2].map((z, i) => [i + 1, 0, 0, z]), cells = [[1, 2], [2, 3], [4, 3], [5, 4]];
  const half = (name, ids, elements) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${ids.join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${elements.join("\n")}\nEnd SubModelPartElements\nEnd SubModelPart\n`;
  const meshOf = (points, element) => blockMesh(points, cells, element, { Clamped: (n) => n[0] === 1 || n[0] === 5, Middle: (n) => n[0] === 3 }) + half("Left", [1, 2, 3], [1, 2]) + half("Right", [3, 4, 5], [3, 4]);
  const solid = meshOf(nodes, "Element3D2N"), flat = meshOf(nodes.map((n) => [n[0], n[3], 0, 0]), "Element2D2N");
  const solve = async (name, hinges, { direction = [0, -1, 0], elementBase = "CrLinearBeamElement", turning = true, plane = false } = {}) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Clamped", clamp], ...(turning ? [["rotation", "Clamped", clamp]] : []), ["pointLoad", "Middle", { modulus: P, direction }], ...hinges.map(([part, values]) => ["memberHinges", part, values])].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    const material = materialFor(elementBase, { I22: I, I33: I });
    s.materials = [plane ? { ...material, lawId: "beam_2d" } : material];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "ROTATION", "REACTION", "REACTION_MOMENT"] };
    const { model } = await lastVtkModel((await run(`131-${name}`, plane ? flat : solid, s)).dir);
    const k = direction[1] ? 1 : 0, about = plane ? 2 : direction[1] ? 0 : 1;
    return { sag: Math.abs(nodalValue(model, "DISPLACEMENT", 3, k)), left: Math.abs(nodalValue(model, "REACTION_MOMENT", 1, about)), right: Math.abs(nodalValue(model, "REACTION_MOMENT", 5, about)) };
  };
  const near = (value, expected) => Math.abs(value / expected - 1) < 1e-3, zero = (value) => value < 1e-6 * P * L;
  const PL3 = (P * L ** 3) / EI;
  const rigid = await solve("rigid", []);
  add("without hinges: PL/8 at both ends and PL³/192EI", near(rigid.left, (P * L) / 8) && near(rigid.right, (P * L) / 8) && near(rigid.sag, PL3 / 192), rigid);
  for (const [name, direction, axes] of [["about both axes, load down", [0, -1, 0], "both"], ["about both axes, load sideways", [-1, 0, 0], "both"]]) {
    const high = await solve(`high-${axes}-${direction[1] ? "y" : "z"}`, [["Parts", { ends: "high", axes }]], { direction });
    add(`hinged at the higher end ${name}: no moment there, 3PL/16 at the other and 7PL³/768EI`, zero(high.right) && near(high.left, (3 * P * L) / 16) && near(high.sag, (7 * PL3) / 768), high);
  }
  const low = await solve("low", [["Parts", { ends: "low" }]]);
  add("hinged at the lower end: the mirror image", zero(low.left) && near(low.right, (3 * P * L) / 16) && near(low.sag, (7 * PL3) / 768), low);
  const both = await solve("both", [["Parts", { ends: "both" }]]);
  add("hinged at both ends: no moments and PL³/48EI", zero(both.left) && zero(both.right) && near(both.sag, PL3 / 48), both);
  const middle = await solve("middle", [["Left", { ends: "high" }]]);
  add("hinged at midspan: two cantilevers, PL/4 and PL³/48EI", near(middle.left, (P * L) / 4) && near(middle.right, (P * L) / 4) && near(middle.sag, PL3 / 48), middle);
  // With the default axes of a beam along Z, local y is global Y and local z is global -X.
  const plane = await solve("plane", [["Parts", { ends: "high" }]], { plane: true });
  add("the same in 2D", zero(plane.right) && near(plane.left, (3 * P * L) / 16) && near(plane.sag, (7 * PL3) / 768), plane);
  const oneAxis = [];
  for (const [axes, direction, free] of [["z", [0, -1, 0], true], ["z", [-1, 0, 0], false], ["y", [-1, 0, 0], true], ["y", [0, -1, 0], false]]) {
    const one = await solve(`one-${axes}-${direction[1] ? "y" : "z"}`, [["Parts", { ends: "high", axes }]], { direction });
    oneAxis.push({ axes, direction, free, ...one, ok: free ? zero(one.right) : near(one.right, (P * L) / 8) });
  }
  add("a hinge about one local axis stays stiff about the other", oneAxis.every((x) => x.ok), oneAxis);
  const refusal = async (...args) => { try { await solve(...args); return "it ran"; } catch (e) { return e.message; } };
  const spinning = await refusal("spinning", [["Left", { ends: "high" }], ["Right", { ends: "low" }]]);
  add("a node hinged from both sides is refused by name", /not stable: Node 3 .*can turn about/.test(spinning), spinning.slice(0, 300));
  const folding = await refusal("folding", [["Left", { ends: "high" }]], { turning: false });
  add("a beam on two pins with a hinge at midspan is refused", /not stable: Node \d/.test(folding), folding.slice(0, 300));
  const ignored = await refusal("ignored", [["Parts", { ends: "high" }]], { elementBase: "CrBeamElement" });
  add("a beam element that ignores hinges is refused", /Kratos ignores them/.test(ignored), ignored.slice(0, 300));
  return checks;
}

/** Steel members of real runs: dimensions, grade, local axes and forces go from the case to the member check. */
async function verifySteel(run) {
  const { checks, add } = passChecks();
  const { readRun } = out("sections/results.js"), { casesOf, checkSteel, parseCombinations } = out("sections/steelCheck.js");
  const near = (value, expected, tolerance = 1e-3) => Math.abs(value / expected - 1) < tolerance;
  const clamp = { value: CLAMP, constrained: true }, HEA260 = { sectionShape: "i", sectionWidth: 0.26, sectionHeight: 0.25, sectionWall: 0.0075, sectionFlange: 0.0125, sectionRadius: 0.024, steelGrade: "S235" };
  const solve = async (name, H, loads, { elementBase = "CrLinearBeamElement", axis, divisions = 3, along = [0, 0, 1] } = {}) => {
    const nodes = Array.from({ length: divisions + 1 }, (_, i) => [i + 1, ...along.map((v) => (v * H * i) / divisions)]);
    // The second element runs backwards, so a member is not read from its numbering.
    const cells = Array.from({ length: divisions }, (_, i) => (i === 1 ? [i + 2, i + 1] : [i + 1, i + 2]));
    // Beside a member along X stands a second one, or the mesh would be flat and the case 2D.
    const n = nodes.length;
    if (!along[2]) { nodes.push([n + 1, 0, 0, 1], [n + 2, H, 0, 1]); cells.push([n + 1, n + 2]); }
    const axes = axis ? `Begin ElementalData LOCAL_AXIS_2\n${cells.map((_, i) => `${i + 1} [3](${axis.join(", ")})`).join("\n")}\nEnd ElementalData\n` : "";
    const mesh = blockMesh(nodes, cells, "Element3D2N", { Base: ([id]) => id === 1 || id === n + 1, Top: ([id]) => id === n }) + axes;
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Base", clamp], ["rotation", "Base", clamp], ...loads.map(([modulus, direction]) => ["pointLoad", "Top", { modulus, direction }])].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    const material = materialFor(elementBase, { I22: 1, I33: 1 });
    const { CROSS_AREA, I22, I33, TORSIONAL_INERTIA, ...rest } = material.values;
    s.materials = [{ ...material, values: { ...rest, ...HEA260, ...(elementBase.includes("Timoshenko") ? { AREA_EFFECTIVE_Y: 2.9e-3, AREA_EFFECTIVE_Z: 5.4e-3 } : {}) } }];
    const { dir } = await run(`steel-${name}`, mesh, s);
    return readRun(fs.readFileSync(path.join(dir, "beam-results.jsonl"), "utf8"));
  };
  const ed = (check, symbol) => check.inputs.find(([name]) => name.startsWith(symbol))[1];

  // Access Steel SX002a: 1000 kN on a 10.5 m column that is held sideways every 3.5 m.
  const column = await solve("column", 10.5, [[1e6, [0, 0, -1]]]);
  const one = checkSteel(casesOf(column), [], { lengths: { 1: { strong: 10.5, weak: 3.5 } } }).members[0];
  add("SX002a: one member of 10.5 m, N_b,Rd 1193 kN and 84% about the strong axis", near(one.length, 10.5) && one.governing?.name === "Buckling about the strong axis" && near(ed(one.governing, "N_b,Rd"), 1193, 0.01) && near(one.utilisation, 0.84, 0.01), { length: one.length, section: one.section, utilisation: one.utilisation, resistance: one.governing && ed(one.governing, "N_b,Rd"), check: one.governing?.name });

  // A cantilever of 3 m with 20 kN sideways and 300 kN down: M = 60 kN m at the clamp.
  const H = 3, side = 2e4, down = 3e5, M = (side * H) / 1e3;
  const bent = {};
  for (const [name, axis, expected] of [["over its height", [1, 0, 0], "M_s,Ed"], ["over its width", undefined, "M_w,Ed"]]) {
    const member = checkSteel(casesOf(await solve(axis ? "strong" : "weak", H, [[side, [1, 0, 0]], [down, [0, 0, -1]]], { axis })), []).members[0];
    const check = member.checks.find((c) => c.name === "Bending with axial force");
    const moments = Object.fromEntries(check.inputs.filter(([s]) => /^M_[sw],Ed/.test(s)).map(([s, v]) => [s, v]));
    bent[name] = member.utilisation;
    add(`a load along X bends the turned section ${name}: 60 kN m at the clamp`, near(moments[expected], M) && near(check.at + 1, 1) && Object.entries(moments).every(([s, v]) => s === expected || Math.abs(v) < 1e-6 * M), { moments, at: check.at, utilisation: member.utilisation });
  }
  add("the same load uses the weak direction more", bent["over its width"] > 1.5 * bent["over its height"], bent);

  // A floor beam: along X, its height pointing up, loaded downwards at the tip.
  const floor = checkSteel(casesOf(await solve("floor", H, [[side, [0, 0, -1]]], { axis: [0, 0, 1], along: [1, 0, 0] })), []).members.find((m) => m.elements.includes(1));
  const bending = floor.checks.find((c) => c.name.startsWith("Bending"));
  add("a floor beam with its height pointing up bends over it: 60 kN m at the clamp", bending !== undefined && near(Math.abs(ed(bending, "M_s,Ed")), M) && near(bending.at + 1, 1), { check: bending?.name, moment: bending && ed(bending, "M_s,Ed"), at: bending?.at });

  // Permanent load down and wind sideways, each in its own run.
  const G = await solve("g", H, [[down, [0, 0, -1]]], { axis: [1, 0, 0] }), Q = await solve("q", H, [[side, [1, 0, 0]]], { axis: [1, 0, 0] });
  const factored = await solve("factored", H, [[1.5 * side, [1, 0, 0]], [1.35 * down, [0, 0, -1]]], { axis: [1, 0, 0] });
  const cases = [{ ...casesOf(G)[0], id: "G" }, { ...casesOf(Q)[0], id: "Q" }];
  const added = checkSteel(cases, parseCombinations("ULS: 1.35*G + 1.5*Q")).members[0], direct = checkSteel(casesOf(factored), []).members[0];
  add("1.35 G + 1.5 Q from two runs equals one run with the factored loads", near(added.utilisation, direct.utilisation, 1e-6) && added.governing.combination === "ULS", { added: added.utilisation, direct: direct.utilisation });

  // Kratos 10.4 turns the 3D linear Timoshenko beam the wrong way.
  const timoshenko = async (name, along) => { try { return await solve(name, H, [[side, along[0] ? [0, 0, -1] : [1, 0, 0]]], { elementBase: "LinearTimoshenkoBeamElement", along }); } catch (e) { return e.message; } };
  const straight = await timoshenko("timoshenko-x", [1, 0, 0]), turned = await timoshenko("timoshenko-z", [0, 0, 1]);
  const member = typeof straight === "string" ? undefined : checkSteel(casesOf(straight), []).members[0];
  add("a Timoshenko beam along X is checked with its own default axes", member && near(ed(member.checks.find((c) => c.name.startsWith("Bending")), "M_w,Ed"), M), typeof straight === "string" ? straight.slice(0, 300) : { utilisation: member.utilisation });
  add("a Timoshenko column stops with a reason, or this Kratos is repaired", typeof turned === "string" ? /wrong stiffness unless they run along global X/.test(turned) : turned.frames[0].members.at(-1).nodes[1].u[0] > 0, typeof turned === "string" ? turned.slice(0, 300) : "it ran");
  return checks;
}

/** Earthquake response against one mass on a spring, a uniform cantilever and a three-storey frame worked by hand. */
async function verifyQuake(run) {
  const { checks, add } = passChecks();
  const { readRun } = out("sections/results.js"), { parseEarthquake } = out("problemtype/earthquake.js");
  const near = (value, expected, tolerance = 1e-3) => Math.abs(value / expected - 1) < tolerance;
  const clamp = { value: CLAMP, constrained: true }, E = 2.1e11, light = 1e-3;
  const shake = (s, problem) => Object.assign(s.values.problem, { solverType: "response_spectrum", elementBase: "CrLinearBeamElement", ...problem });
  const answer = (dir) => parseEarthquake(fs.readFileSync(path.join(dir, "kkss-earthquake-v1.json"), "utf8"));
  const beams = (dir) => readRun(fs.readFileSync(path.join(dir, "beam-results.jsonl"), "utf8")).frames;
  // EN 1998-1 type 1, ground B, a_g 2.5 m/s², q 1.5: written out here, apart from the code under test.
  const ag = 2.5, q = 1.5, design = { quakeAg: ag, quakeQ: q, quakeGround: "B", quakeType: "1" };
  const Sd = (T) => (T < 0.15 ? ag * 1.2 * (2 / 3 + (T / 0.15) * (2.5 / q - 2 / 3)) : Math.max(0.2 * ag, ag * 1.2 * (2.5 / q) * (T <= 0.5 ? 1 : T <= 2 ? 0.5 / T : 1 / T ** 2)));

  /** A column along Z from a clamped foot. */
  const column = async (name, { L = 3, n = 6, density = 7850, section = {}, mass, problem, axis, elementBase = "CrLinearBeamElement" }) => {
    const nodes = Array.from({ length: n + 1 }, (_, i) => [i + 1, 0, 0, (L * i) / n]), cells = nodes.slice(1).map((_, i) => [i + 1, i + 2]);
    const axes = axis ? `Begin ElementalData LOCAL_AXIS_2\n${cells.map((_, i) => `${i + 1} [3](${axis.join(", ")})`).join("\n")}\nEnd ElementalData\n` : "";
    const s = baseStructuralState();
    shake(s, { elementBase, ...design, ...problem });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Base", clamp], ["rotation", "Base", clamp], ...(mass ? [["pointMass", "Top", { mass }]] : [])].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    const material = materialFor(elementBase, { CROSS_AREA: 1e-2, I22: 8e-6, I33: 3.2e-5, TORSIONAL_INERTIA: 1e-5, ...section });
    s.materials = [{ ...material, values: { ...material.values, YOUNG_MODULUS: E, DENSITY: density } }];
    return (await run(`quake-${name}`, blockMesh(nodes, cells, "Element3D2N", { Base: ([id]) => id === 1, Top: ([id]) => id === n + 1 }) + axes, s)).dir;
  };

  // One mass on a light column: everything follows from k = 3EI/L³.
  const L = 3, m = 5000, I = 3.2e-5, k = (3 * E * I) / L ** 3, T = 2 * Math.PI * Math.sqrt(m / k), V = m * Sd(T);
  const oneDir = await column("mass", { mass: m, density: light, section: { I22: I, I33: I }, problem: { eigenCount: 2 } });
  const one = answer(oneDir);
  add("one mass: period, force on the ground m·S_d(T) and movement q·S_d·T²/4π²", near(one.modes[0].period, T) && near(one.groundForce[0], V) && near(one.displacement[0].value, (q * V) / k) && one.directions[0].complete, { T, V, u: (q * V) / k, got: { period: one.modes[0].period, force: one.groundForce[0], u: one.displacement[0].value } });
  const [peak] = beams(oneDir), worst = Math.max(...peak.members.flatMap((b) => b.samples.map((p) => { const a = p.values.slice(4).map(Math.abs); return Math.abs(Math.hypot(...a) / V - (L - p.x[2])) / L; })));
  add("one mass: the bending moment is V·(L − z) along the column, and the frame says it holds peaks", peak.peak === true && worst < 2e-3, { worst });
  const { model } = await lastVtkModel(oneDir);
  add("one mass: the support carries the force on the ground, and the file holds the movement", near(nodalValue(model, "REACTION", 1, 0), V) && near(nodalValue(model, "DISPLACEMENT", 7, 0), (q * V) / k), { reaction: nodalValue(model, "REACTION", 1, 0) });

  // A uniform cantilever: 61.3, 18.8 and 6.5 % of its mass in the first three modes.
  const along = (r, axis) => r.modes.map((x) => x.mass[axis] / r.mass.total[axis]).filter((x) => x > 1e-6);
  const slender = answer(await column("cantilever", { n: 40, L: 6, problem: { eigenCount: 12 } })), shares = along(slender, 0).slice(0, 3);
  add("a uniform cantilever holds 61.3, 18.8 and 6.5 % of its mass in three modes", [0.6131, 0.1883, 0.0647].every((x, i) => Math.abs(shares[i] - x) < 5e-4) && near(slender.mass.total[0], 7850 * 1e-2 * 6) && near(slender.mass.moving[0], 7850 * 1e-2 * 6 * (1 - 1 / 80)), { shares, mass: slender.mass });
  const shell = answer((await shakingPlate(run, { ...design, eigenCount: 8 })).dir), plate = along(shell, 2).filter((x) => x > 1e-3).slice(0, 2);
  add("so does a plate of shells", Math.abs(plate[0] - 0.6131) < 0.01 && Math.abs(plate[1] - 0.1883) < 0.01, { plate });
  // Equal stiffness both ways: each pair of modes can point anywhere, and the answer must not depend on it.
  const both = answer(await column("square", { n: 40, L: 6, section: { I22: I, I33: I }, problem: { eigenCount: 12 } })), turned = answer(await column("square-turned", { n: 40, L: 6, section: { I22: I, I33: I }, axis: [1, 2, 0], problem: { eigenCount: 12 } }));
  add("a square column moves as far whichever way its modes point", near(both.displacement[0].value, turned.displacement[0].value, 1e-6) && both.displacement[1].value < 1e-4 * both.displacement[0].value, { a: both.displacement, b: turned.displacement });

  // The steel check takes the peaks with both signs on top of the weight, whatever axis they bend about.
  const { casesOf, checkSteel, parseCombinations } = out("sections/steelCheck.js"), weight = m * 9.81;
  const standing = (name, loads, problem) => {
    const s = baseStructuralState(), nodes = Array.from({ length: 7 }, (_, i) => [i + 1, 0, 0, (L * i) / 6]), cells = nodes.slice(1).map((_, i) => [i + 1, i + 2]);
    if (problem) shake(s, { ...design, ...problem }); else Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "CrLinearBeamElement" });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Base", clamp], ["rotation", "Base", clamp], ...loads].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    const { CROSS_AREA, I22, I33, TORSIONAL_INERTIA, ...rest } = materialFor("CrLinearBeamElement", { I22: 1, I33: 1 }).values;
    s.materials = [{ smpPath: "Parts", lawId: "beam_3d", values: { ...rest, DENSITY: light, sectionShape: "i", sectionWidth: 0.26, sectionHeight: 0.25, sectionWall: 0.0075, sectionFlange: 0.0125, sectionRadius: 0.024, steelGrade: "S235" } }];
    const axes = `Begin ElementalData LOCAL_AXIS_2\n${cells.map((_, i) => `${i + 1} [3](1, 0, 0)`).join("\n")}\nEnd ElementalData\n`;
    return run(`quake-${name}`, blockMesh(nodes, cells, "Element3D2N", { Base: ([id]) => id === 1, Top: ([id]) => id === 7 }) + axes, s);
  };
  const stands = (await standing("steel-weight", [["pointLoad", "Top", { modulus: weight, direction: [0, 0, -1] }]])).dir, shakes = (await standing("steel-shake", [["pointMass", "Top", { mass: m }]], { eigenCount: 3 })).dir;
  const caseOf = (dir, id) => ({ ...casesOf(readRun(fs.readFileSync(path.join(dir, "beam-results.jsonl"), "utf8")))[0], id });
  const report = checkSteel([caseOf(stands, "G"), caseOf(shakes, "E")], parseCombinations("Quake: G + E")), steel = report.members[0];
  const ed = (check, symbol) => check.inputs.find(([name]) => name.startsWith(symbol))[1], bending = steel.checks.find((c) => c.name === "Bending with axial force"), pressed = steel.checks.find((c) => c.clause.startsWith("6.3.3")), base = answer(shakes).groundForce[0];
  add("the steel check of weight and earthquake finds N = m·g and M = V·L at the foot", bending && pressed && near(ed(pressed, "N_Ed"), weight / 1e3, 2e-3) && near(ed(bending, "M_s,Ed"), (base * L) / 1e3, 2e-3) && near(bending.at + 1, 1) && report.notes.some((note) => /both signs/.test(note)), { utilisation: steel.utilisation, inputs: bending?.inputs, V: base, at: bending?.at });

  // Three equal storeys: ω² = k/m · 2(1 − cos((2n − 1)π/7)), from stiff floors on two columns each.
  const h = 3, w = 5, storey = 20000, Ic = 1e-4, stiff = (2 * 12 * E * Ic) / h ** 3;
  const nodes = [0, 1, 2, 3].flatMap((i) => [[2 * i + 1, 0, i * h, 0], [2 * i + 2, w, i * h, 0]]);
  const cells = [0, 1, 2].flatMap((i) => [[2 * i + 1, 2 * i + 3], [2 * i + 2, 2 * i + 4]]).concat([1, 2, 3].map((i) => [2 * i + 1, 2 * i + 2]));
  const s = baseStructuralState();
  shake(s, { ...design, eigenCount: 3, quakeModes: "srss" });
  s.assignments = [["parts", "Parts", {}], ["displacement", "Base", clamp], ["rotation", "Base", clamp], ["pointMass", "Floors", { mass: storey / 2 }]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
  const made = (smpPath, I33) => ({ smpPath, lawId: "beam_2d", values: { ...STEEL, DENSITY: light, CROSS_AREA: 10, I33 } });
  s.materials = [made("Columns", Ic), made("Beams", 1e4 * Ic)];
  const mesh = blockMesh(nodes, cells, "Element2D2N", { Base: (x) => x[2] === 0, Floors: (x) => x[2] > 0 }, { Columns: [1, 2, 3, 4, 5, 6], Beams: [7, 8, 9] });
  const frameDir = (await run("quake-frame", mesh, s)).dir, frame = answer(frameDir);
  const modes = [1, 2, 3].map((n) => {
    const phi = [1, 2, 3].map((i) => Math.sin((i * (2 * n - 1) * Math.PI) / 7)), sum = phi.reduce((a, b) => a + b, 0), squares = phi.reduce((a, b) => a + b * b, 0);
    const omega = Math.sqrt((2 * stiff * (1 - Math.cos(((2 * n - 1) * Math.PI) / 7))) / storey), period = (2 * Math.PI) / omega, mass = (storey * sum ** 2) / squares;
    return { period, mass, shear: mass * Sd(period), top: (q * (sum / squares) * phi[2] * Sd(period)) / omega ** 2 };
  });
  const srss = (key) => Math.hypot(...modes.map((x) => x[key]));
  add("a three-storey frame has the periods and masses worked out by hand", modes.every((x, i) => near(frame.modes[i].period, x.period, 2e-3) && Math.abs(frame.modes[i].mass[0] - x.mass) < 2e-3 * 3 * storey), { hand: modes, got: frame.modes.map((x) => ({ period: x.period, mass: x.mass[0] })) });
  add("and the same force on the ground and movement of the roof", near(frame.groundForce[0], srss("shear"), 2e-3) && near(frame.displacement[0].value, srss("top"), 2e-3), { hand: { V: srss("shear"), top: srss("top") }, got: { V: frame.groundForce[0], top: frame.displacement[0].value } });
  const foot = beams(frameDir)[0].members.find((b) => b.element === 1), shear = foot.samples[0].values[1], turning = foot.samples[0].values[2];
  add("each ground floor column carries half of it, and bends as far at its foot as V·h/4", near(shear, srss("shear") / 2, 2e-3) && near(turning, (srss("shear") * h) / 4, 2e-3), { shear, turning });

  // Two directions on a section turned by 45°: both bend it equally, so 1.3 and √2 times one of them.
  const moments = {};
  for (const [name, problem] of Object.entries({ x: {}, srss: { quakeY: true }, percent: { quakeY: true, quakeDirections: "percent" } })) {
    const [f] = beams(await column(`turned-${name}`, { mass: m, density: light, axis: [1, 1, 0], problem: { eigenCount: 2, ...problem } }));
    moments[name] = f.members[0].samples[0].values.slice(4);
  }
  add("two directions combine to √2 or 1.3 times one", moments.x.every((x, i) => near(moments.srss[i], Math.SQRT2 * x) && near(moments.percent[i], 1.3 * x)), moments);

  // Vertical shaking has its own spectrum: 0.9 a_g, factor 3.0 and corners at 0.05, 0.15 and 1 s.
  const up = answer(await column("vertical", { mass: 2e6, density: light, problem: { eigenCount: 3, quakeX: false, quakeZ: true, quakeSpectrum: "ec8_elastic" } }));
  const Tz = 2 * Math.PI * Math.sqrt(2e6 / ((E * 1e-2) / L)), plateau = 0.9 * ag * 3, Sz = Tz < 0.15 ? plateau : Tz < 1 ? (plateau * 0.15) / Tz : (plateau * 0.15) / Tz ** 2;
  add("vertical shaking follows the vertical spectrum", near(up.groundForce[2], 2e6 * Sz) && near(up.displacement[2].value, (Sz * Tz ** 2) / (4 * Math.PI ** 2)), { Tz, Sz, got: up.groundForce });
  const table = answer(await column("table", { mass: m, density: light, problem: { eigenCount: 2, quakeSpectrum: "table", quakeTable: { table: "0,2; 0.1,5; 0.2,5" }, quakeQ: 1 } }));
  add("a table is read at the period, and a mode beyond its end is named", near(table.groundForce[0], m * 5) && table.outsideTable.join() === (T > 0.2 ? "1,2" : ""), { force: table.groundForce, outside: table.outsideTable });

  const few = answer(await column("few", { n: 40, L: 6, problem: { eigenCount: 2 } }));
  add("modes that hold less than 90 % of the mass make the answer incomplete", few.directions[0].complete === false && few.directions[0].share < 0.9, few.directions[0]);
  return checks;
}

/** A clamped plate of shells that shakes across its plane. */
function shakingPlate(run, problem) {
  const n = 24, L = 1.2, b = 0.1;
  const nodes = Array.from({ length: n + 1 }, (_, i) => [[2 * i + 1, (L * i) / n, 0, 0], [2 * i + 2, (L * i) / n, b, 0]]).flat(), quads = Array.from({ length: n }, (_, i) => [2 * i + 1, 2 * i + 3, 2 * i + 4, 2 * i + 2]);
  const s = baseStructuralState();
  Object.assign(s.values.problem, { solverType: "response_spectrum", elementBase: "ShellThinElementCorotational", ...problem, quakeX: false, quakeZ: true, quakeUp: "y" });
  const clamp = { value: CLAMP, constrained: true };
  s.assignments = [["parts", "Parts", {}], ["displacement", "Base", clamp], ["rotation", "Base", clamp]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
  s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_plane_stress", values: { ...STEEL, THICKNESS: 0.01 } }];
  return run("quake-plate", blockMesh(nodes, quads, "Element3D4N", { Base: (x) => x[1] === 0 }), s);
}

async function verifyAxisymmetric(run) {
  const { checks, add } = passChecks();
  const a = 1, b = 2, L = 1, n = 12, E = 2.1e11, nu = 0.3, area = Math.PI * (b * b - a * a), id = (i, j) => 1 + i + (n + 1) * j;
  const range = [...Array(n + 1).keys()], cells = range.slice(0, n);
  const lines = { Bottom: cells.map((i) => [id(i, 0), id(i + 1, 0)]), Top: cells.map((i) => [id(i + 1, n), id(i, n)]), Inner: cells.map((j) => [id(0, j + 1), id(0, j)]), Edge: [] };
  const nodesOf = { Parts: range.flatMap((j) => range.map((i) => id(i, j))), Edge: [id(n, n)] };
  let next = 1;
  const conditions = [], parts = [];
  for (const [name, list] of [["Parts", []], ...Object.entries(lines)]) {
    const ids = list.map((c) => (conditions.push(`${next} 0 ${c.join(" ")}`), next++));
    const nodes = nodesOf[name] ?? [...new Set(list.flat())].sort((p, q) => p - q);
    parts.push(`Begin SubModelPart ${name}`, "Begin SubModelPartNodes", ...nodes, "End SubModelPartNodes", "Begin SubModelPartElements", ...(name === "Parts" ? range.slice(0, n).flatMap((j) => cells.map((i) => 1 + i + n * j)) : []), "End SubModelPartElements", "Begin SubModelPartConditions", ...ids, "End SubModelPartConditions", "End SubModelPart");
  }
  const mesh = ["Begin Properties 0", "End Properties", "Begin Nodes", ...range.flatMap((j) => range.map((i) => `${id(i, j)} ${a + ((b - a) * i) / n} ${(L * j) / n} 0`)), "End Nodes", "Begin Elements Element2D4N", ...cells.flatMap((j) => cells.map((i) => `${1 + i + n * j} 0 ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}`)), "End Elements", "Begin Conditions LineCondition2D2N", ...conditions, "End Conditions", ...parts, ""].join("\n");
  const solve = async (name, conditionId, smpPath, values) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "AxisymSmallDisplacementElement" });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Bottom", { value: [null, 0, null], constrained: true }], [conditionId, smpPath, values]].map(([c, part, v]) => ({ conditionId: c, smpPath: part, values: v }));
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_axisym", values: { DENSITY: 7850, YOUNG_MODULUS: E, POISSON_RATIO: nu } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
    const { model } = await lastVtkModel((await run(`axisymmetric-${name}`, mesh, s)).dir);
    return { u: (node, axis) => nodalValue(model, "DISPLACEMENT", node, axis), held: -range.reduce((sum, i) => sum + nodalValue(model, "REACTION", id(i, 0), 1), 0) };
  };
  const near = (value, expected, tolerance = 1e-3) => Math.abs(value / expected - 1) < tolerance;
  const q = 1e6, pull = await solve("line", "lineLoad", "Top", { modulus: q, direction: [0, 1, 0] });
  add("a line load pulls with q times the swept area, and stretches the pipe by qL/E", near(pull.held, q * area) && near(pull.u(id(0, n), 1), (q * L) / E), { force: pull.held, expected: q * area, stretch: pull.u(id(0, n), 1) });
  const total = await solve("total", "lineLoad", "Top", { modulus: 5e6, direction: [0, 1, 0], loadMode: "total" });
  add("a total force is the force on the whole circumference", near(total.held, 5e6), { force: total.held, expected: 5e6 });
  const p = 1e6, lame = ((p * a) / E) * ((a * a + b * b) / (b * b - a * a) + nu), burst = await solve("pressure", "lineLoad", "Inner", { modulus: p, direction: [1, 0, 0] });
  add("inner pressure widens the bore as Lamé's solution says", near(burst.u(id(0, n), 0), lame, 0.01), { widening: burst.u(id(0, n), 0), expected: lame });
  const ring = await solve("ring", "pointLoad", "Edge", { modulus: 1000, direction: [0, 1, 0] });
  add("a point load is a ring load per metre of circumference", near(ring.held, 1000 * 2 * Math.PI * b), { force: ring.held, expected: 1000 * 2 * Math.PI * b });
  return checks;
}

async function verifyShells(run) {
  const { checks, add } = passChecks();
  const { structural } = out("problemtype/builtins/structural.js");
  const L = 1, b = 0.1, h = 0.02, E = 2.1e11, F = 20, n = 10;
  const nodes = Array.from({ length: n + 1 }, (_, i) => [[2 * i + 1, 0, 0, i / n], [2 * i + 2, b, 0, i / n]]).flat();
  const quads = Array.from({ length: n }, (_, i) => [2 * i + 1, 2 * i + 2, 2 * i + 4, 2 * i + 3]);
  const groups = { Fixed: (x) => x[3] === 0, Tip: (x) => x[3] === 1 };
  const meshes = { "3D3N": blockMesh(nodes, quads.flatMap(([p, q, r, s]) => [[p, q, r], [p, r, s]]), "Element3D3N", groups), "3D4N": blockMesh(nodes, quads, "Element3D4N", groups) };
  const formulations = structural.decl.sections.flatMap((x) => x.fields).find((f) => f.id === "elementBase").options.map((o) => o.value).filter((f) => /Shell/.test(f) && !f.startsWith("SolidShell"));
  const laws = structural.decl.materialLaws.filter((l) => l.id !== "laminate" && l.group !== "Thermal");
  for (const elementBase of formulations) {
    for (const [shape, mesh] of Object.entries(meshes)) {
      const ratios = {}, refused = [], wrong = [];
      for (const law of laws.filter((l) => l.when.oneOf.includes(elementBase))) {
        const s = baseStructuralState();
        Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase });
        s.assignments = [["parts", "Parts", {}], ["displacement", "Fixed", { value: CLAMP, constrained: true }], ["rotation", "Fixed", { value: CLAMP, constrained: true }], ["pointLoad", "Tip", { modulus: F / 2, direction: [0, 1, 0] }]].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
        s.materials = [{ smpPath: "Parts", lawId: law.id, values: { ...STEEL, THICKNESS: h, YIELD_STRESS: 2.5e8, FRACTURE_ENERGY: 1e8 } }];
        s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
        try {
          const { model } = await lastVtkModel((await run(`shells-${elementBase}-${shape}-${law.id}`, mesh, s)).dir);
          ratios[law.id] = nodalValue(model, "DISPLACEMENT", 2 * n + 1, 1) / ((4 * F * L ** 3) / (E * b * h ** 3));
          if (!(Math.abs(ratios[law.id] - 1) < 0.02)) wrong.push(law.id);
        } catch (e) {
          if (/has no ".*" variant/.test(e.message)) continue;
          if (/need a (shell|plane stress) law/.test(e.message)) refused.push(law.id);
          else wrong.push(`${law.id}: ${e.message.slice(0, 160)}`);
        }
      }
      if (Object.keys(ratios).length + wrong.length + refused.length > 0) add(`${elementBase} ${shape}: every law it takes bends a strip by FL³/3EI`, wrong.length === 0 && Object.keys(ratios).length > 0, { ratios, refused, wrong });
    }
  }
  return checks;
}

/** In a linear analysis a pressure does not turn with its face: pressing on the end of a bar leaves its bending as it was. */
async function verifyPressure(run) {
  const { checks, add } = passChecks();
  const n = 20, h = 0.05, p = 5e7;
  const quads = Array.from({ length: n }, (_, i) => [2 * i + 1, 2 * i + 3, 2 * i + 4, 2 * i + 2]);
  const flat = Array.from({ length: n + 1 }, (_, i) => [[2 * i + 1, i / n, 0, 0], [2 * i + 2, i / n, h, 0]]).flat();
  const up = 2 * n + 2, groups = { Fixed: (x) => x[1] === 0, Side: (x) => x[1] === 1 };
  const end = (face, name) => `Begin Conditions ${name}\n1 0 ${face.join(" ")}\nEnd Conditions\nBegin SubModelPart End\nBegin SubModelPartNodes\n${face.join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n1\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  const [a, b] = [2 * n + 1, 2 * n + 2];
  const cases = {
    "plane bar": { law: "linear_elastic_plane_stress", nodes: [a, b], mesh: blockMesh(flat, quads, "Element2D4N", groups) + end([a, b], "LineCondition2D2N") },
    "plane bar, edge the other way round": { law: "linear_elastic_plane_stress", nodes: [a, b], mesh: blockMesh(flat, quads, "Element2D4N", groups) + end([b, a], "LineCondition2D2N") },
    "solid bar": {
      law: "linear_elastic_3d", nodes: [a, b, a + up, b + up],
      mesh: blockMesh([...flat, ...flat.map(([id, x, y]) => [id + up, x, y, h])], quads.map((q) => [...q, ...q.map((id) => id + up)]), "Element3D8N", groups) + end([a, b, b + up, a + up], "SurfaceCondition3D4N"),
    },
  };
  const shortening = {};
  for (const [label, c] of Object.entries(cases)) {
    const bend = {}, along = {};
    for (const pressure of [0, p, -p]) {
      const s = baseStructuralState();
      Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement" });
      s.assignments = [["parts", "Parts", {}], ["displacement", "Fixed", { value: CLAMP, constrained: true }], ["pointLoad", "Side", { modulus: 1000, direction: [0, 1, 0] }], ...(pressure ? [["surfacePressure", "End", { value: pressure }]] : [])].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
      s.materials = [{ smpPath: "Parts", lawId: c.law, values: { ...STEEL, THICKNESS: h } }];
      s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT"] };
      const { model } = await lastVtkModel((await run(`pressure-${label.replace(/\W+/g, "-")}-${pressure}`, c.mesh, s)).dir);
      const mean = (axis) => c.nodes.reduce((sum, id) => sum + nodalValue(model, "DISPLACEMENT", id, axis), 0) / c.nodes.length;
      bend[pressure] = mean(1);
      along[pressure] = mean(0);
    }
    add(`${label}: a pressure on its end leaves its sideways bending as it was`, bend[0] > 0 && [p, -p].every((q) => Math.abs(bend[q] / bend[0] - 1) < 1e-5), bend);
    shortening[label] = along[0] - along[p];
  }
  // The bars are 1 m long and 0.05 m thick, so a 2D pressure that leaves the thickness out is 20 times too large.
  const expected = p / STEEL.YOUNG_MODULUS;
  add("a positive pressure shortens every bar by pL/E, whatever its thickness and the order of the edge's nodes", Object.values(shortening).every((d) => Math.abs(d / expected - 1) < 0.01), { expected, ...shortening });
  return checks;
}

/** Several loads on one part: the reactions must carry all of them. */
async function verifySums(run) {
  const { checks, add } = passChecks();
  // A cube of 1 m: the top face is a part, half of it another part, and the corner nodes carry point loads.
  const at = (i, j, k) => 1 + i + 3 * j + 9 * k, grid = [0, 1, 2];
  const nodes = grid.flatMap((k) => grid.flatMap((j) => grid.map((i) => [at(i, j, k), i / 2, j / 2, k / 2])));
  const cells = [0, 1].flatMap((k) => [0, 1].flatMap((j) => [0, 1].map((i) => [at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k), at(i, j, k + 1), at(i + 1, j, k + 1), at(i + 1, j + 1, k + 1), at(i, j + 1, k + 1)])));
  const faces = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) => [at(i, j, 2), at(i + 1, j, 2), at(i + 1, j + 1, 2), at(i, j + 1, 2)]);
  const part = (name, ids) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${[...new Set(ids.flatMap((i) => faces[i - 1]))].join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${ids.join("\n")}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  const mesh = blockMesh(nodes, cells, "Element3D8N", { Base: (n) => n[3] === 0, Corner: (n) => n[0] === at(2, 2, 2) }) +
    `Begin Conditions SurfaceCondition3D4N\n${faces.map((f, i) => `${i + 1} 0 ${f.join(" ")}`).join("\n")}\nEnd Conditions\n` + part("Top", [1, 2, 3, 4]) + part("Half", [1, 2]);
  const solve = async (name, loads, steps = 1) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement", timeStep: 1, endTime: steps });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Base", { value: CLAMP, constrained: true }], ...loads].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { ...STEEL } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["DISPLACEMENT", "REACTION"] };
    const { dir } = await run(`sums-${name}`, mesh, s), { model } = await lastVtkModel(dir);
    const base = nodes.filter((n) => n[3] === 0).map((n) => n[0]);
    return [0, 1, 2].map((k) => -base.reduce((sum, id) => sum + nodalValue(model, "REACTION", id, k), 0));
  };
  const same = (got, want) => got.every((v, k) => Math.abs(v - want[k]) < 1e-4 * Math.hypot(...want));
  const check = async (name, label, want, loads, steps) => { const got = await solve(name, loads, steps); add(label, same(got, want), { got, want }); };
  const W = 9.81 * STEEL.DENSITY;
  await check("point", "two point loads on one node: both act", [300, 0, -1000], [["pointLoad", "Corner", { modulus: 300, direction: [1, 0, 0] }], ["pointLoad", "Corner", { modulus: 1000, direction: [0, 0, -1] }]]);
  await check("pressure", "a pressure on the top and a second one on half of it", [0, 0, -2e5], [["surfacePressure", "Top", { value: 1e5 }], ["surfacePressure", "Half", { value: 2e5 }]]);
  await check("surface", "a surface load with a formula on top of a constant one", [500, 0, -1000], [["surfaceLoad", "Top", { modulus: 1000, direction: [0, 0, -1] }], ["surfaceLoad", "Top", { modulus: "1000*x", direction: [1, 0, 0] }]]);
  await check("remote", "a remote force on a face that carries a surface load too", [0, 700, -1000], [["surfaceLoad", "Top", { modulus: 1000, direction: [0, 0, -1] }], ["remoteLoad", "Top", { point: [0.5, 0.5, 2], force: [0, 700, 0], moment: [0, 0, 0] }]]);
  await check("weight", "gravity and a second acceleration on one body", [W, 0, -W], [["selfWeight", "Parts", { modulus: 9.81, direction: [0, 0, -1] }], ["selfWeight", "Parts", { modulus: 9.81, direction: [1, 0, 0] }]]);
  await check("rising", "a load that rises with time on top of a constant one", [300, 0, -100], [["pointLoad", "Corner", { modulus: 100, direction: [0, 0, -1] }], ["pointLoad", "Corner", { modulus: "100*t", direction: [1, 0, 0] }]], 3);
  return checks;
}

/**
 * Hexahedra and quadrilaterals refined in one place, with the hanging nodes tied
 * (parser/refineTied.ts). Each analysis the case offers for them is compared with
 * a whole mesh, or with the exact answer.
 */
async function verifyHanging(run) {
  const { checks, add } = passChecks();
  const { refineModel } = out("parser/refineMesh.js");
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { writeMdpa } = out("parser/writers/mdpaWriter.js");
  const near = (value, expected, tolerance = 1e-3) => Math.abs(value / expected - 1) < tolerance;
  const block = (n, size) => {
    const flat = n.length === 2, [nx, ny, nz] = [...n, 0], at = (i, j, k) => 1 + i + (nx + 1) * (j + (ny + 1) * k), nodes = [], cells = [];
    for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push([at(i, j, k), (size[0] * i) / nx, (size[1] * j) / ny, flat ? 0 : (size[2] * k) / nz]);
    for (let k = 0; k < Math.max(1, nz); k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const low = [at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k)];
      cells.push(flat ? low : [...low, ...low.map((id) => id + (nx + 1) * (ny + 1))]);
    }
    const planes = Object.fromEntries(["X", "Y", "Z"].slice(0, n.length).flatMap((a, k) => [[`${a}0`, (x) => x[k + 1] === 0], [`${a}1`, (x) => x[k + 1] === size[k]]]));
    return parseMdpa(blockMesh(nodes, cells, flat ? "Element2D4N" : "Element3D8N", planes));
  };
  /** Splits the cells in each box in turn; `border` says whether that must leave hanging nodes. */
  const refine = async (model, boxes, border = boxes.length > 0) => {
    let hanging = 0;
    for (const [lo, hi] of boxes) {
      const at = new Map(Array.from(model.nodeIds, (id, i) => [id, 3 * i])), cells = model.blocks.find((b) => b.kind === "Elements"), ids = [];
      for (let c = 0; c < cells.count; c++) {
        const corners = Array.from(cells.connectivity.subarray(c * cells.stride, (c + 1) * cells.stride), (id) => at.get(id));
        if (corners.every((o) => [0, 1, 2].every((k) => model.coords[o + k] > lo[k] - 1e-9 && model.coords[o + k] < hi[k] + 1e-9))) ids.push(cells.entityIds[c]);
      }
      ({ model, hangingNodes: hanging = 0 } = await refineModel(model, { select: { by: "ids", kind: "Elements", ids } }));
    }
    if (hanging > 0 !== border) throw new Error(`the mesh has ${hanging} hanging nodes`);
    return { mesh: writeMdpa(model), hanging, cells: model.blocks.find((b) => b.kind === "Elements").count };
  };
  const hold = (part, constrained, value = [0, 0, 0]) => ({ conditionId: "displacement", smpPath: part, values: { value, constrained } });
  const X = [true, false, false], Y = [false, true, false], Z = [false, false, true];
  const solve = async (name, { mesh }, lawId, problem, assignments, material = {}) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement", timeStep: 1, endTime: 1, ...problem });
    s.assignments = [{ conditionId: "parts", smpPath: "Parts", values: {} }, ...assignments];
    s.materials = [{ smpPath: "Parts", lawId, values: { YOUNG_MODULUS: 2e9, POISSON_RATIO: 0.3, DENSITY: 7850, ...material } }];
    return run(`hanging-${name}`, mesh, s);
  };
  const rows = async (r, variable = "DISPLACEMENT") => {
    const { model } = await lastVtkModel(r.dir), field = nodalField(model, variable), at = new Map(Array.from(field.ids, (id, i) => [id, i]));
    return Array.from(model.nodeIds, (id, i) => ({ x: Array.from(model.coords.slice(3 * i, 3 * i + 3)), v: Array.from(field.values.slice(3 * at.get(id), 3 * at.get(id) + 3)) }));
  };
  const far = (list) => list.reduce((a, b) => (b.x[0] + b.x[1] + b.x[2] > a.x[0] + a.x[1] + a.x[2] ? b : a), list[0]).v;
  /** Largest distance from the linear field through the far corner, per unit of pull. */
  const bent = (list, pull) => { const u = far(list); return Math.max(...list.flatMap(({ x, v }) => v.map((w, k) => Math.abs(w - (u[k] * x[k]) / 4)))) / pull; };
  const meshes = {};
  for (const [dim, one] of [[3, [[[0, 0, 0], [1, 1, 1]], [[1, 1, 1], [3, 2, 2]], [[1, 1, 1], [2, 2, 2]]]], [2, [[[0, 0, 0], [1, 1, 0]], [[1, 1, 0], [3, 2, 0]], [[1, 1, 0], [2, 2, 0]]]]]) {
    meshes[dim] = { whole: await refine(block(Array(dim).fill(4), Array(dim).fill(4)), []), part: await refine(block(Array(dim).fill(4), Array(dim).fill(4)), one) };
  }
  const solids = [
    ...["SmallDisplacementElement", "SmallDisplacementBbarElement", "SmallDisplacementMixedVolumetricStrainElement", "SmallDisplacementMixedStrainElement", "TotalLagrangianElement"].map((e) => [e, 3, "linear_elastic_3d"]),
    ...["linear_elastic_plane_strain", "linear_elastic_plane_stress"].map((law) => ["SmallDisplacementElement", 2, law]),
    ["TotalLagrangianElement", 2, "linear_elastic_plane_strain"], ["AxisymSmallDisplacementElement", 2, "linear_elastic_axisym"],
  ];
  for (const [elementBase, dim, law] of solids) {
    const large = /Lagr/.test(elementBase), pull = large ? 0.4 : 0.004, got = {};
    // The line on the axis of an axisymmetric body cannot be held by Y0 alone, so pull along the axis for it.
    for (const kind of ["whole", "part"]) {
      const r = await solve(`${elementBase}-${law}-${kind}`, meshes[dim][kind], law, { elementBase, analysisType: large ? "non_linear" : "linear", maxIteration: 30 }, [hold("X0", X), hold("Y0", Y), ...(dim === 3 ? [hold("Z0", Z)] : []), ...(/Axisym/.test(elementBase) ? [hold("Y1", Y, [0, pull, 0])] : [hold("X1", X, [pull, 0, 0])])]);
      const list = await rows(r);
      got[kind] = { far: far(list), bent: bent(list, pull) };
    }
    const apart = Math.max(...got.part.far.map((v, k) => Math.abs(v - got.whole.far[k]))) / pull;
    add(`${elementBase}, ${law}: a linear displacement is exact with ${meshes[dim].part.hanging} hanging nodes`, got.part.bent < Math.max(1e-6, 1.01 * got.whole.bent) && apart < 2e-6, { ...got, apart });
  }

  // A free block falls g t² / 2, whatever its mesh.
  const t = 0.1, fall = async (kind, more = {}) => far(await rows(await solve(`fall-${kind}`, meshes[3][kind], "linear_elastic_3d", { solverType: "dynamic", timeStep: 0.01, endTime: t, ...more }, [{ conditionId: "selfWeight", smpPath: "Parts", values: {} }])));
  const [whole, part] = [await fall("whole"), await fall("part")];
  add("a free block falls the same way in implicit time integration", Math.max(...part.map((v, k) => Math.abs(v - whole[k]))) < 1e-5 * Math.hypot(...whole) && true, { whole, part, closedForm: (9.81 * t * t) / 2 });

  const length = 10, clamp = [true, true, true], bar = () => block([20, 2, 2], [length, 1, 1]), upTo = (x) => [[0, 0, 0], [x, 1, 1]];
  const bars = { coarse: await refine(bar(), []), third: await refine(bar(), [upTo(3)]), most: await refine(bar(), [upTo(7)]), fine: await refine(bar(), [upTo(length)], false), corner: await refine(bar(), [[[0, 0, 0], [1, 0.5, 0.5]]]) };
  const modes = {};
  for (const name of ["coarse", "third", "fine"]) modes[name] = await modeFrequencies(await solve(`modes-${name}`, bars[name], "linear_elastic_3d", { solverType: "eigen_value", eigenCount: 4 }, [hold("X0", clamp)]));
  add("a cantilever refined at its clamp vibrates between the coarse and the fine mesh", modes.third.length === 4 && modes.third.every((f, i) => f < modes.coarse[i] * (1 + 1e-9) && f > modes.fine[i] * (1 - 1e-9)), modes);
  const shifted = await modeFrequencies(await solve("modes-shift", bars.third, "linear_elastic_3d", { solverType: "eigen_value", eigenCount: 4, eigenSolver: "spectra_sym_g_eigs_shift", eigenShift: 1 }, [hold("X0", clamp)]));
  add("the shifted eigenvalue solver finds the same frequencies", modes.third.every((f, i) => near(shifted[i], f, 1e-5)), { got: shifted, want: modes.third });

  // Bending of a cantilever under its weight: refined where it matters, as good as refined everywhere.
  const bend = {}, g = 9.81, weight = 7850 * g * length, at = (list, x) => list.find((q) => q.x.every((v, k) => Math.abs(v - x[k]) < 1e-9)).v;
  for (const name of ["coarse", "third", "most", "fine", "corner"]) {
    const r = await solve(`bend-${name}`, bars[name], "linear_elastic_3d", {}, [hold("X0", clamp), { conditionId: "selfWeight", smpPath: "Parts", values: { modulus: g, direction: [0, 0, -1] } }]);
    const { model } = await lastVtkModel(r.dir), stress = nodalField(model, "RECOVERED_STRESS"), node = Array.from(model.nodeIds).find((_, i) => Math.hypot(model.coords[3 * i] - 1, model.coords[3 * i + 1] - 0.5, model.coords[3 * i + 2] - 1) < 1e-9);
    const row = Array.from(stress.ids).indexOf(node), reactions = (await rows(r, "REACTION")).filter((q) => Math.abs(q.x[0]) < 1e-9);
    bend[name] = { cells: bars[name].cells, tip: -at(await rows(r), [length, 0.5, 0.5])[2], stress: stress.values[row * stress.components], support: reactions.reduce((sum, q) => sum + q.v[2], 0) };
  }
  const bernoulli = { tip: (7850 * g * length ** 4) / (8 * 2e9 / 12), stress: (((7850 * g * 9 ** 2) / 2) * 0.5) / (1 / 12) };
  const left = (name) => bend.fine.tip - bend[name].tip, whole3 = bend.fine.tip - bend.coarse.tip;
  add("refining 7 of 10 m gives the deflection of the fine mesh with fewer cells", left("most") < 0.02 * whole3 && bend.most.cells < 0.8 * bend.fine.cells, { bend, bernoulli, left: left("most") / whole3 });
  add("refining 3 of 10 m gives the stress near the clamp of the fine mesh with half the cells", near(bend.third.stress, bend.fine.stress, 5e-3) && bend.third.cells < 0.5 * bend.fine.cells, { third: bend.third, fine: bend.fine, coarse: bend.coarse, closedForm: bernoulli.stress });
  add("the supports carry the weight, also with hanging nodes among them", ["third", "corner"].every((name) => near(bend[name].support, weight, 1e-6)), { third: bend.third.support, corner: bend.corner.support, weight });

  // Left out on purpose: these give wrong results or were never compared.
  for (const [what, problem, want] of [["explicit", { solverType: "dynamic", timeIntegration: "explicit" }, /explicit run/], ["buckling", { solverType: "buckling" }, /hanging node/], ["shells", { elementBase: "ShellThinElementCorotational" }, /hanging node/], ["updated Lagrangian", { elementBase: "UpdatedLagrangianElement" }, /hanging node/]]) {
    let message = "";
    try { await solve(`refused-${what}`, meshes[3].part, "linear_elastic_3d", problem, [hold("X0", clamp)]); } catch (e) { message = e.message; }
    add(`${what} is refused with hanging nodes`, want.test(message) && /no case files were written/.test(message), { message: message.slice(0, 300) });
  }
  return checks;
}

/** Every eigenvalue solver on offer finds the frequencies of the same cantilever; the retired ones are refused. */
async function verifyEigen(run) {
  const { checks, add } = passChecks();
  const near = (value, expected, tolerance) => Math.abs(value / expected - 1) < tolerance;
  const [length, width, height] = [10, 1, 0.8], [nx, ny, nz] = [20, 2, 2], E = 2e11, rho = 7850;
  const at = (i, j, k) => 1 + i + (nx + 1) * (j + (ny + 1) * k), nodes = [], cells = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) nodes.push([at(i, j, k), (length * i) / nx, (width * j) / ny, (height * k) / nz]);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const low = [at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k)];
    cells.push([...low, ...low.map((id) => id + (nx + 1) * (ny + 1))]);
  }
  const mesh = blockMesh(nodes, cells, "Element3D8N", { Fixed: (x) => x[1] === 0 });
  const solve = (name, problem, held = true) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "eigen_value", elementBase: "SmallDisplacementBbarElement", eigenCount: 4, eigenNormalizeEigenvectors: true, timeStep: 1, endTime: 1, ...problem });
    s.assignments = [{ conditionId: "parts", smpPath: "Parts", values: {} }, ...(held ? [{ conditionId: "displacement", smpPath: "Fixed", values: { value: [0, 0, 0], constrained: true } }] : [])];
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: E, POISSON_RATIO: 0.3, DENSITY: rho } }];
    return run(`eigen-${name}`, mesh, s);
  };
  /** Frequency and share of the mass of each mode. */
  const modes = async ({ dir }) => {
    const folder = path.join(dir, "EigenResults"), file = fs.readdirSync(folder).filter((f) => f.endsWith(".post.bin")).sort()[0];
    const model = await out("parser/meshFileParser.js").parseMeshFile(path.join(folder, file));
    const table = out("parser/modalMass.js").modalMassTable(model, model.fields.map((f, i) => ({ label: f.variable, frameIndex: i, field: f })), { density: rho });
    return table.rows.filter((r) => Number.isFinite(r.frequencyHz)).map((r) => ({ hz: r.frequencyHz, share: r.fraction }));
  };
  const want = await modes(await solve("eigensystem", {}));
  const beam = (1.875104 ** 2 / (2 * Math.PI * length ** 2)) * Math.sqrt((E * height ** 2) / (12 * rho));
  add("the first frequency is that of a slender cantilever", want.length === 4 && near(want[0].hz, beam, 0.05), { want, closedForm: beam });
  const same = (got, expected) => got.length === expected.length && got.every((m, i) => near(m.hz, expected[i].hz, 1e-4) && m.share.every((v, k) => Math.abs(v - expected[i].share[k]) < 1e-3));
  const shifted = await modes(await solve("shift", { eigenSolver: "spectra_sym_g_eigs_shift" }));
  add("the shifted solver finds the same modes with its default shift", same(shifted, want), { shifted, want });
  const between = (2 * Math.PI * ((want[0].hz + want[1].hz) / 2)) ** 2;
  const above = await solve("shift-above", { eigenSolver: "spectra_sym_g_eigs_shift", eigenShift: between, eigenCount: 3 });
  add("a shift above the first frequency leaves that one out", same(await modes(above), want.slice(1)), { shiftHz: Math.sqrt(between) / (2 * Math.PI) });
  const free = await modes(await solve("free", { eigenSolver: "spectra_sym_g_eigs_shift", eigenCount: 3 }, false)), freeBeam = (beam * 4.730041 ** 2) / 1.875104 ** 2;
  add("without supports it finds the modes of the free bar and no rigid movement", free.length === 3 && near(free[0].hz, freeBeam, 0.05), { free: free.map((m) => m.hz), closedForm: freeBeam });
  for (const [what, problem, reason] of [
    ["Dense", { eigenSolver: "dense_eigensolver" }, /"Dense" cannot run/],
    ["Power iteration", { eigenSolver: "power_iteration_eigenvalue_solver" }, /wrong mode shape/],
    ["Power iteration (highest)", { eigenSolver: "power_iteration_highest_eigenvalue_solver" }, /far above the highest frequency/],
  ]) {
    let message = "";
    try { await solve("refused", problem); } catch (e) { message = e.message; }
    add(`${what} is refused`, reason.test(message) && /no case files were written/.test(message), { message: message.slice(0, 300) });
  }
  return checks;
}

/** A closer look at the edge of a hole: the region is cut out of the solved plate, refined and driven by its displacements. */
async function verifyZoom(run) {
  const { checks, add } = passChecks();
  const { applyOp } = out("parser/operations.js");
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { writeMdpa } = out("parser/writers/mdpaWriter.js");
  const { hotSpots } = out("parser/hotspots.js");
  const { meshZoomCheck } = out("mcp/tools.js");
  const steel = { ...STEEL, POISSON_RATIO: 0.3, THICKNESS: 1 };
  const change = (model, ...ops) => ops.reduce((m, op) => { const r = applyOp(m, op); if (r.noop) throw new Error(`${op.op}: ${r.message}`); console.log(`  ${op.op}: ${r.message}`); return r.model; }, model);
  /** A quarter of a square plate of half width 5 with a hole of radius 1, pulled along x. */
  const plate = (across, outwards, layers) => {
    const nodes = [], cells = [], faces = [], flat = layers === 0, rings = (across + 1) * (outwards + 1);
    const at = (i, j, l) => 1 + i + (across + 1) * j + rings * l;
    for (let l = 0; l <= layers; l++) for (let j = 0; j <= outwards; j++) for (let i = 0; i <= across; i++) {
      const a = (Math.PI / 2) * (i / across), edge = 5 / Math.max(Math.cos(a), Math.sin(a)), r = 1 + (edge - 1) * (j / outwards) ** 1.5;
      nodes.push([at(i, j, l), i === across ? 0 : r * Math.cos(a), i === 0 ? 0 : r * Math.sin(a), flat ? 0 : l / layers]);
    }
    for (let l = 0; l < Math.max(1, layers); l++) for (let j = 0; j < outwards; j++) for (let i = 0; i < across; i++) {
      const low = [at(i, j, l), at(i, j + 1, l), at(i + 1, j + 1, l), at(i + 1, j, l)];
      cells.push(flat ? low : [...low, ...low.map((n) => n + rings)]);
      if (j === outwards - 1 && i < across / 2) faces.push(flat ? [low[1], low[2]] : [low[1], low[2], low[2] + rings, low[1] + rings]);
    }
    const on = (name) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${[...new Set(faces.flat())].join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${faces.map((_, i) => i + 1).join("\n")}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
    return parseMdpa(blockMesh(nodes, cells, flat ? "Element2D4N" : "Element3D8N", { OnX: (x) => x[2] === 0, OnY: (x) => x[1] === 0, ...(flat ? {} : { Bottom: (x) => x[3] === 0 }) }) +
      `Begin Conditions ${flat ? "LineCondition2D2N" : "SurfaceCondition3D4N"}\n${faces.map((f, i) => `${i + 1} 0 ${f.join(" ")}`).join("\n")}\nEnd Conditions\n` + on("Pulled"));
  };
  const supports = [["displacement", "OnX", { value: [0, 0, 0], constrained: [false, true, false] }], ["displacement", "OnY", { value: [0, 0, 0], constrained: [true, false, false] }], ["displacement", "Bottom", { value: [0, 0, 0], constrained: [false, false, true] }], ["surfacePressure", "Pulled", { value: -10e6 }]];
  const solve = async (name, model, more = []) => {
    const s = baseStructuralState(), has = (part) => model.subModelParts.some((p) => p.name === part && p.nodeIds.length > 0);
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement", timeStep: 1, endTime: 1, linearSolver: "amgcl" });
    s.assignments = [["parts", "Parts", {}], ...supports, ...more].filter(([, part]) => has(part)).map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Parts", lawId: model.is3D ? "linear_elastic_3d" : "linear_elastic_plane_stress", values: steel }];
    const { dir } = await run(`zoom-${name}`, writeMdpa(model), s);
    return { ...await lastVtkModel(dir), dir };
  };
  const peak = (r) => hotSpots(r.model, { variable: "RECOVERED_STRESS", limit: 1 }).hotSpots[0];
  const finer = [{ op: "refine", levels: 2, round: true }, { op: "linearToQuadratic", round: true }];
  const starts = { "flat quadrilaterals": plate(8, 8, 0), hexahedra: plate(8, 8, 1), tetrahedra: change(plate(8, 8, 1), { op: "simplexify" }) };
  for (const [name, mesh] of Object.entries(starts)) {
    const reference = peak(await solve(`${name}-fine`, change(mesh, ...finer))).value;
    for (const [order, boxes] of [["linear", [1.5]], ["quadratic", [1.5, 1]]]) {
      const first = await solve(`${name}-${order}`, order === "linear" ? mesh : change(mesh, { op: "linearToQuadratic", round: true }));
      const coarse = peak(first).value;
      for (const half of boxes) {
        const cut = change(mesh, { op: "cutOut", kind: "bbox", lo: [-1, 1 - half, -1], hi: [half, 1 + half, 2] }, ...finer);
        const zoom = await solve(`${name}-${order}-zoom-${half}`, cut, [["displacement", "Cut", { value: { fieldSource: { file: first.file, field: "DISPLACEMENT", match: "spatial" } }, constrained: true }]]);
        const found = peak(zoom).value, off = found / reference - 1;
        const check = await meshZoomCheck({ path: zoom.file, meshPath: path.join(zoom.dir, "case_case.mdpa"), wholePath: first.file });
        // A zoom keeps the deflection of its first run, so linear elements there leave part of their error.
        add(`${name}, ${order} first run, box ${half}`, order === "linear" ? Math.abs(off) < 0.6 * Math.abs(coarse / reference - 1) : Math.abs(off) < 0.01 && !check.tooSmall,
          { coarseMPa: coarse / 1e6, foundMPa: found / 1e6, referenceMPa: reference / 1e6, off, check: check.message });
      }
    }
  }
  return checks;
}

/**
 * An iterative linear solver solves the equations or the run stops: a bar of
 * quadratic tetrahedra, bent, and then moved as a whole, which leaves no reactions
 * to compare the rest with.
 */
async function verifySolver(run) {
  const { checks, add } = passChecks();
  const { applyOp } = out("parser/operations.js");
  const { parseMdpa } = out("parser/mdpaParser.js");
  const { writeMdpa } = out("parser/writers/mdpaWriter.js");
  const boxes = { Held: (n) => n[1] === 0, Tip: (n) => n[1] === 10 };
  const nodes = [], cells = [], n = [20, 4, 4], at = (i, j, k) => 1 + i + (n[0] + 1) * (j + (n[1] + 1) * k);
  for (let k = 0; k <= n[2]; k++) for (let j = 0; j <= n[1]; j++) for (let i = 0; i <= n[0]; i++) nodes.push([at(i, j, k), i / 2, j / 4, k / 4]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) cells.push([at(i, j, k), at(i + 1, j, k), at(i + 1, j + 1, k), at(i, j + 1, k), at(i, j, k + 1), at(i + 1, j, k + 1), at(i + 1, j + 1, k + 1), at(i, j + 1, k + 1)]);
  const mesh = writeMdpa([{ op: "simplexify" }, { op: "linearToQuadratic" }].reduce((m, op) => applyOp(m, op).model, parseMdpa(blockMesh(nodes, cells, "Element3D8N", boxes))));
  const solve = async (name, problem, tip, held = [0, 0, 0]) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement", timeStep: 1, endTime: 1, ...problem });
    s.assignments = [["parts", "Parts", {}], ["displacement", "Held", { value: held, constrained: true }], ["displacement", "Tip", { value: tip, constrained: true }]]
      .map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = [{ smpPath: "Parts", lawId: "linear_elastic_3d", values: STEEL }];
    return (await lastVtkModel((await run(`solver-${name}`, mesh, s)).dir)).model;
  };
  const stress = (model) => { const f = model.fields.find((x) => x.variable === "RECOVERED_STRESS"); return f.values; };
  const bend = [0, 0, -0.01];
  const direct = stress(await solve("direct", { linearSolver: "LinearSolversApplication.sparse_lu" }, bend)), top = Math.max(...direct.map(Math.abs));
  const multigrid = stress(await solve("multigrid", { linearSolver: "amgcl" }, bend));
  const apart = Math.max(...direct.map((v, i) => Math.abs(v - multigrid[i]))) / top;
  add("multigrid gives the stresses of the direct solver", apart < 1e-4, { apart });
  let message = "";
  try { await solve("short", { linearSolver: "cg", linearMaxIteration: 20 }, bend); } catch (e) { message = e.message; }
  add("conjugate gradients that run out of iterations stop the run", /linear solver did not solve/.test(message), { message: message.slice(-400) });
  const moved = Math.max(...stress(await solve("moved", { linearSolver: "amgcl" }, bend, bend)).map(Math.abs));
  add("a part moved as a whole is not stopped over rounding", moved < 1e-4 * top, { stress: moved, bent: top });
  return checks;
}

/**
 * The stress extended to the nodes: exact where the elements can hold the exact
 * displacement, one-sided where materials meet, and close to LE1's published value.
 */
async function verifySurface(run) {
  const { checks, add } = passChecks();
  const steel = { ...STEEL, POISSON_RATIO: 0.3, THICKNESS: 1 }, E = steel.YOUNG_MODULUS, k = 1e-3;
  const solve = async (name, mesh, { lawId, parts, materials }) => {
    const s = baseStructuralState();
    Object.assign(s.values.problem, { solverType: "static", analysisType: "linear", elementBase: "SmallDisplacementElement", timeStep: 1, endTime: 1 });
    s.assignments = [["parts", "Parts", {}], ...parts].map(([conditionId, smpPath, values]) => ({ conditionId, smpPath, values }));
    s.materials = materials ?? [{ smpPath: "Parts", lawId, values: steel }];
    return (await lastVtkModel((await run(`surface-${name}`, mesh, s)).dir)).model;
  };
  const stress = (model, id) => {
    const field = model.fields.find((f) => f.kind === "Nodal" && f.variable === "RECOVERED_STRESS"), at = id - 1;
    return Array.from(field.values.subarray(at * field.components, (at + 1) * field.components));
  };
  /** Quadratic cells on an nx by ny (by nz) grid of a box: corners first, then the middles of the edges. */
  const grid = (size, count, point = (x) => x) => {
    const dim = size.length, ids = new Map(), nodes = [], cells = [];
    const at = (...i) => {
      const key = i.join();
      if (!ids.has(key)) {
        ids.set(key, nodes.length + 1);
        const x = point(i.map((v, a) => (size[a] * v) / (2 * count[a])));
        nodes.push([nodes.length + 1, x[0], x[1], x[2] ?? 0]);
      }
      return ids.get(key);
    };
    const square = [[0, 0], [2, 0], [2, 2], [0, 2], [1, 0], [2, 1], [1, 2], [0, 1]];
    const [low, mid] = [square.slice(0, 4), square.slice(4)];
    const local = dim === 2 ? square : [...low.map((c) => [...c, 0]), ...low.map((c) => [...c, 2]), ...mid.map((c) => [...c, 0]), ...low.map((c) => [...c, 1]), ...mid.map((c) => [...c, 2])];
    for (let i = 0; i < count[0]; i++) for (let j = 0; j < count[1]; j++) for (let l = 0; l < (count[2] ?? 1); l++) cells.push(local.map((c) => at(...c.map((v, a) => 2 * [i, j, l][a] + v))));
    return { nodes, cells, at };
  };
  const bent = {
    "plane stress": { lawId: "linear_elastic_plane_stress", size: [1, 0.2], count: [5, 2], element: "Element2D8N", modulus: E, across: 0 },
    "plane strain": { lawId: "linear_elastic_plane_strain", size: [1, 0.2], count: [5, 2], element: "Element2D8N", modulus: E / (1 - steel.POISSON_RATIO ** 2), across: steel.POISSON_RATIO },
    solid: { lawId: "linear_elastic_3d", size: [1, 0.2, 0.1], count: [5, 2, 1], element: "Element3D20N", modulus: E, across: 0 },
  };
  for (const [name, c] of Object.entries(bent)) {
    const plane = c.size.length === 2, nu = name === "plane strain" ? steel.POISSON_RATIO / (1 - steel.POISSON_RATIO) : steel.POISSON_RATIO;
    const { nodes, cells } = grid(c.size, c.count);
    const mesh = blockMesh(nodes, cells, c.element, { Ends: (x) => x[1] === 0 || x[1] === 1 });
    // Pure bending: the exact shape of the two ends bends the strip to sigma = -E k y.
    const y = "(y-0.1)", square = plane ? `${nu}*${y}*${y}` : `${nu}*(${y}*${y}-z*z)`;
    const value = [`-${k}*x*${y}`, `${k}*(x*x+${square})/2`, plane ? 0 : `${nu * k}*${y}*z`];
    const model = await solve(`bent-${name.replace(" ", "-")}`, mesh, { lawId: c.lawId, parts: [["displacement", "Ends", { value, constrained: true }]] });
    const peak = c.modulus * k * 0.1;
    const errors = nodes.map((x) => {
      const s = stress(model, x[0]), exact = -c.modulus * k * (x[2] - 0.1);
      return Math.max(Math.abs(s[0] - exact), ...s.slice(1).map((v, i) => Math.abs(v - (i === 1 && s.length === 6 ? c.across * exact : 0)))) / peak;
    });
    const top = nodes.find((x) => x[1] === 0.5 && x[2] === 0)[0];
    add(`bent strip, ${name}: the stress is exact at every node`, Math.max(...errors) < 2e-4, { worst: Math.max(...errors), top: stress(model, top), exact: peak, kratosVonMises: nodalValue(model, "VON_MISES_STRESS", top) });
  }

  // Two strips side by side, one ten times softer, pulled by the same strain.
  const { nodes, cells } = grid([1, 0.2], [4, 2]);
  const half = (name, pick) => `Begin SubModelPart ${name}\nBegin SubModelPartNodes\n${[...new Set(cells.filter((c) => pick(c)).flat())].join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartElements\n${cells.map((c, i) => [c, i + 1]).filter(([c]) => pick(c)).map(([, i]) => i).join("\n")}\nEnd SubModelPartElements\nEnd SubModelPart\n`;
  const low = (c) => nodes[c[0] - 1][2] < 0.05;
  const mesh = blockMesh(nodes, cells, "Element2D8N", { Ends: (x) => x[1] === 0 || x[1] === 1 }) + half("Stiff", low) + half("Soft", (c) => !low(c));
  const material = (smpPath, YOUNG_MODULUS) => ({ smpPath, lawId: "linear_elastic_plane_stress", values: { ...steel, YOUNG_MODULUS, POISSON_RATIO: 0 } });
  const two = await solve("two-materials", mesh, { parts: [["displacement", "Ends", { value: [`${k}*x`, 0, 0], constrained: true }]], materials: [material("Stiff", E), material("Soft", E / 10)] });
  const shared = nodes.find((x) => x[1] === 0.5 && Math.abs(x[2] - 0.1) < 1e-12)[0], soft = nodes.find((x) => x[1] === 0.5 && Math.abs(x[2] - 0.2) < 1e-12)[0];
  add("where two materials meet, the stress is the stiffer one's and not an average", Math.abs(stress(two, shared)[0] / (E * k) - 1) < 1e-4 && Math.abs(stress(two, soft)[0] / (E * k / 10) - 1) < 1e-4, { shared: stress(two, shared), soft: stress(two, soft), kratosVonMises: nodalValue(two, "VON_MISES_STRESS", shared) });

  // NAFEMS LE1: an elliptic membrane under 10 MPa outwards, 92.7 MPa at D (2, 0).
  const ellipse = ([a, s]) => [(2 + 1.25 * s) * Math.cos(a), (1 + 1.75 * s) * Math.sin(a)];
  const le1 = grid([Math.PI / 2, 1], [12, 8], ellipse);
  const turned = le1.cells.map(([a, b, c, d, e, f, g, h]) => [a, d, c, b, h, g, f, e]);
  const edges = Array.from({ length: 12 }, (_, i) => [le1.at(2 * i, 16), le1.at(2 * i + 2, 16), le1.at(2 * i + 1, 16)]);
  const outer = `Begin Conditions LineCondition2D3N\n${edges.map((e, i) => `${i + 1} 0 ${e.join(" ")}`).join("\n")}\nEnd Conditions\nBegin SubModelPart Outer\nBegin SubModelPartNodes\n${[...new Set(edges.flat())].join("\n")}\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n${edges.map((_, i) => i + 1).join("\n")}\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
  const model = await solve("le1", blockMesh(le1.nodes, turned, "Element2D8N", { OnX: (x) => Math.abs(x[2]) < 1e-9, OnY: (x) => Math.abs(x[1]) < 1e-9 }) + outer, {
    lawId: "linear_elastic_plane_stress",
    parts: [["displacement", "OnX", { value: [0, 0, 0], constrained: [false, true, true] }], ["displacement", "OnY", { value: [0, 0, 0], constrained: [true, false, true] }], ["surfacePressure", "Outer", { value: -10e6 }]],
  });
  const d = le1.at(0, 0), found = stress(model, d)[1] / 1e6;
  add("NAFEMS LE1 with 96 elements: 92.7 MPa at D within 1 %", Math.abs(found / 92.7 - 1) < 0.01, { found, published: 92.7, kratosVonMises: nodalValue(model, "VON_MISES_STRESS", d) / 1e6 });
  return checks;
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
  const root = opts.outDir ? path.resolve(opts.outDir) : fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "verify-structural-"));
  fs.mkdirSync(root, { recursive: true });
  const python = opts.python || "python3";
  const { probeKratosApplications } = out("problemtype/kratosAppProbe.js");
  const { computeKratosEnv } = out("problemtype/kratosEnv.js");
  const envDelta = computeKratosEnv({ platform: process.platform, installPath: opts.install ?? "", extraEnv: {}, base: {} });
  let probe = { missing: [], unavailable: undefined };
  const requiredApps = ["StructuralMechanicsApplication", "LinearSolversApplication", "FluidDynamicsApplication"];
  try {
    probe = await probeKratosApplications({ python, envDelta, applications: requiredApps, cwd: root, timeoutMs: 60000 });
  } catch (e) {
    probe = { missing: [], unavailable: String(e.message ?? e) };
  }
  if (probe.missing.includes("KratosMultiphysics") || probe.unavailable || requiredApps.some((app) => probe.missing.includes(app))) {
    console.log(JSON.stringify({ status: "environment-error", python, probe }, null, 2));
    console.error(
      probe.unavailable
        ? `cannot probe Kratos (${probe.unavailable}); pass --python/--install for a Python with KratosMultiphysics, StructuralMechanicsApplication, LinearSolversApplication and FluidDynamicsApplication.`
        : `Kratos installation lacks ${probe.missing.join(", ")}; pass --python/--install with those applications.`
    );
    process.exitCode = 2;
    return;
  }
  const runners = { "56": verify56, "89": verify89, "92": verify92, "95": verify95, "96": verify96, "98": verify98, "99": verify99, "103": verify103, "107": verify107, "110": verify110, "120": verify120, "131": verify131, steel: verifySteel, quake: verifyQuake, "154": verify154, "155": verify155, "158": verify158, "159": verify159, axisymmetric: verifyAxisymmetric, pressure: verifyPressure, sums: verifySums, surface: verifySurface, hanging: verifyHanging, eigen: verifyEigen, zoom: verifyZoom, solver: verifySolver, shells: verifyShells, laws: verifyLaws };
  const run = makeRunner({ ...opts, python }, root);
  const ctx = {
    root,
    python,
    opts,
    makeRun: (problemtype) => makeRunner({ ...opts, python, problemtype }, root),
  };
  const results = [];
  for (const id of wanted) {
    try {
      const checks = await runners[id](run, ctx);
      const passed = checks.every((c) => c.pass);
      results.push({ item: id, status: passed ? "pass" : "fail", checks });
      console.log(`${id}: ${passed ? "PASS" : "FAIL"} (${checks.filter((c) => c.pass).length}/${checks.length} checks)`);
    } catch (e) {
      results.push({ item: id, status: "fail", error: e instanceof Error ? e.message : String(e), checks: [] });
      console.log(`${id}: FAIL — ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  writeFile(path.join(root, "verify-structural.json"), JSON.stringify({ python, install: opts.install, probe, results }, null, 2) + "\n");
  console.log(`report: ${path.join(root, "verify-structural.json")}`);
  process.exitCode = results.some((r) => r.status === "fail") ? 1 : 0;
}

await main();
