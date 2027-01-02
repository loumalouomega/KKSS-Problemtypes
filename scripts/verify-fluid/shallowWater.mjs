// The shallow water solvers against closed forms, on a basin of quadrilaterals
// 10 m long and 1 m deep, along the x axis and turned by 30 degrees:
//   a small standing wave has changed ends after L / sqrt(g h);
//   a wall that lets a small velocity u in raises the water behind the front by u sqrt(h / g);
//   water over a sloping bed stays at rest beside an open boundary at its own level.
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn } from "node:child_process";

/** The step number at the end of the name of a result file, or -1. */
export const stepOf = (file) => Number(/_(\d+)\.vtk$/.exec(file)?.[1] ?? -1);

const LENGTH = 10, WIDTH = 0.5, GRAVITY = 9.81, WAVE = 0.01;
const HALF = LENGTH / Math.sqrt(GRAVITY);

/** Counter-clockwise quadrilaterals, turned by `turn` radians, with the parts Domain, Sides, Left and Right. */
function basinText(turn) {
  const [nx, ny] = [40, 2];
  const id = (i, j) => 1 + i + (nx + 1) * j;
  const nodes = [], cells = [], faces = { Sides: [], Left: [], Right: [] };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const [x, y] = [(i * LENGTH) / nx, (j * WIDTH) / ny];
    nodes.push(`${x * Math.cos(turn) - y * Math.sin(turn)} ${x * Math.sin(turn) + y * Math.cos(turn)} 0`);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) cells.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  for (let i = 0; i < nx; i++) faces.Sides.push([id(i, 0), id(i + 1, 0)], [id(i + 1, ny), id(i, ny)]);
  for (let j = 0; j < ny; j++) {
    faces.Right.push([id(nx, j), id(nx, j + 1)]);
    faces.Left.push([id(0, j + 1), id(0, j)]);
  }
  const block = (name, rows) => `Begin ${name}\n${rows.join("\n")}\nEnd ${name.split(" ")[0]}\n`;
  const all = Object.values(faces).flat();
  const sides = Object.entries(faces).map(([name, own]) => block(`SubModelPart ${name}`, [
    block("SubModelPartNodes", [...new Set(own.flat())].sort((a, b) => a - b)) + block("SubModelPartConditions", own.map((f) => all.indexOf(f) + 1)),
  ]));
  return block("Properties 0", []) + block("Nodes", nodes.map((xyz, i) => `${i + 1} ${xyz}`))
    + block("Elements Element2D4N", cells.map((c, i) => `${i + 1} 0 ${c.join(" ")}`))
    + block("Conditions LineCondition2D2N", all.map((f, i) => `${i + 1} 0 ${f.join(" ")}`))
    + block("SubModelPart Domain", [block("SubModelPartNodes", nodes.map((_, i) => i + 1)) + block("SubModelPartElements", cells.map((_, i) => i + 1))])
    + sides.join("");
}

const on = (conditionId, smpPath, values = {}) => ({ conditionId, smpPath, values });

/** One case of each kind: what it assigns, when it ends, and how far it is from the closed form. */
const KINDS = {
  wave: {
    end: HALF,
    assignments: (along) => [on("topography", "Domain", { value: "-1.0" }), on("initialWaterLevel", "Domain", { variable: "FREE_SURFACE_ELEVATION", value: `${WAVE}*cos(pi*(${along})/${LENGTH})` }), ...["Sides", "Left", "Right"].map((p) => on("slip", p))],
    // The first two steps only fill the history, so the wave starts at the end of the second.
    measure: ({ level, x }) => {
      const shape = x.map((s) => Math.cos((Math.PI * s) / LENGTH));
      const size = shape.reduce((sum, c, i) => sum + c * level[i], 0) / shape.reduce((sum, c) => sum + c * c, 0);
      return ["changed ends", -size / WAVE, 1, 0.03];
    },
  },
  maker: {
    end: 0.8 * HALF,
    assignments: (along, turn, solver) => {
      const u = [WAVE * Math.cos(turn), WAVE * Math.sin(turn), 0];
      return [on("topography", "Domain", { value: "-1.0" }), on("initialWaterLevel", "Domain", { variable: "FREE_SURFACE_ELEVATION", value: "0.0" }), ...["Sides", "Right"].map((p) => on("slip", p)), on(solver.startsWith("stabilized") ? "imposedFlowRate" : "imposedVelocity", "Left", { value: u })];
    },
    measure: ({ level, x }) => {
      const behind = level.filter((_, i) => x[i] < 0.5 * LENGTH);
      return ["raised", (behind.reduce((a, b) => a + b, 0) / behind.length / WAVE) * Math.sqrt(GRAVITY), 1, 0.03];
    },
  },
  lake: {
    end: HALF,
    assignments: () => [on("topography", "Domain", { value: `0.05*x` }), on("initialWaterLevel", "Domain", { variable: "FREE_SURFACE_ELEVATION", value: "1.0" }), ...["Sides", "Left"].map((p) => on("slip", p)), on("imposedFreeSurface", "Right", { value: 1 })],
    measure: ({ level }) => ["rests within", Math.max(...level.map((z) => Math.abs(z - 1))), 0, 1e-6],
  },
};

const CASES = [
  ["shallow water flow", "wave", 30, {}],
  ["gradient jump", "wave", 0, { shockCapturing: "gradient_jump" }],
  ["flux correction", "wave", 30, { shockCapturing: "flux_correction" }],
  ["linear waves", "wave", 30, { solver: "wave_solver" }],
  ["linear waves with Crank-Nicolson", "wave", 30, { solver: "wave_solver", scheme: "cn" }],
  ["dispersive waves", "wave", 0, { solver: "boussinesq_solver", scheme: "Adams-Moulton", timeIntegrationOrder: 4 }],
  ["dispersive waves with BDF", "wave", 0, { solver: "boussinesq_solver" }],
  ["shallow water flow through a side", "maker", 30, {}],
  ["linear waves through a side", "maker", 30, { solver: "wave_solver" }],
  ["shallow water flow at rest", "lake", 0, {}],
  ["linear waves at rest", "lake", 0, { solver: "wave_solver" }],
];

const run = (python, dir) => new Promise((resolve) => {
  const child = spawn(python, ["MainKratos.py"], { cwd: dir, env: { ...process.env, OMP_NUM_THREADS: "1" } });
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => { said += text; });
  child.on("close", (status) => resolve({ status, said }));
});

export async function checkShallowWater({ python, root, out, nodalField, valuesById }) {
  const { caseGenerate } = out("mcp/caseTools.js");
  const { shallowWater } = out("problemtype/builtins/shallowWater.js");
  const { defaultCaseState } = out("problemtype/api.js");
  const { serializeCase } = out("problemtype/caseFile.js");
  const { parseMeshFile } = out("parser/meshFileParser.js");
  const one = async ([name, kind, degrees, problem]) => {
    const turn = (degrees * Math.PI) / 180, { end, assignments, measure } = KINDS[kind];
    const dir = path.join(root, name.replace(/\W+/g, "-")), meshPath = path.join(dir, "case.mdpa");
    fs.mkdirSync(dir);
    fs.writeFileSync(meshPath, basinText(turn));
    const s = defaultCaseState(shallowWater.decl);
    Object.assign(s.values.problem, { timeStep: HALF / 64, endTime: end, ...problem });
    s.assignments = [on("parts", "Domain"), ...assignments(`x*${Math.cos(turn)}+y*${Math.sin(turn)}`, turn, s.values.problem.solver)];
    s.materials = [{ smpPath: "Domain", lawId: "manning", values: { MANNING: 0 } }];
    s.output = { ...s.output, controlType: "step", interval: 1, nodalVariables: ["HEIGHT", "FREE_SURFACE_ELEVATION", "VELOCITY"] };
    fs.writeFileSync(path.join(dir, "case.kratoscase.json"), serializeCase(s));
    await caseGenerate({ meshPath, problemtype: "shallowWater" });
    const { status, said } = await run(python, dir);
    if (status !== 0) return [name, `stopped: ${said.trim().split("\n").slice(-3).join(" ").slice(-300)}`];
    const last = fs.readdirSync(path.join(dir, "vtk_output")).reduce((a, b) => (stepOf(b) > stepOf(a) ? b : a), "");
    const model = await parseMeshFile(path.join(dir, "vtk_output", last));
    const levels = valuesById(nodalField(model, "FREE_SURFACE_ELEVATION"));
    const ids = Array.from(model.nodeIds);
    const x = ids.map((_, i) => model.coords[3 * i] * Math.cos(turn) + model.coords[3 * i + 1] * Math.sin(turn));
    const [what, value, exact, tolerance] = measure({ level: ids.map((n) => levels.get(n)[0]), x });
    const text = `${what} ${exact ? `${value.toFixed(3)} of ${exact}` : `${value.toExponential(1)} m`}`;
    return Math.abs(value - exact) <= tolerance ? [name, undefined, text] : [name, text];
  };
  const results = [], queue = [...CASES];
  await Promise.all([0, 1].map(async () => {
    while (queue.length > 0) results.push(await one(queue.shift()));
  }));
  const wrong = results.filter((r) => r[1]);
  if (wrong.length > 0) throw new Error(wrong.map(([name, why]) => `${name} ${why}`).join("; "));
  return results.map(([name, , text]) => `${name} ${text}`).join(", ");
}
