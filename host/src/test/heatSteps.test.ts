import test from "node:test";
import assert from "node:assert/strict";
import { parseMdpa } from "../parser/mdpaParser";
import { defaultCaseState } from "../problemtype/api";
import { convectionDiffusion } from "../problemtype/builtins/convectionDiffusion";
import { jouleHeating } from "../problemtype/builtins/jouleHeating";
import { thermoMechanical } from "../problemtype/builtins/thermoMechanical";
import { generateCase } from "../problemtype/generate";
import { fastestDecay, heatStepNotes } from "../problemtype/heatSteps";
import type { JsonValue } from "../problemtype/types";

/** One cell with the given corners, in the part "Body"; two of its nodes are parts of their own. */
function cell(name: string, points: number[][], ids = points.length === 8 ? [1, 2, 4, 3, 5, 6, 8, 7] : points.map((_, i) => i + 1)): string {
  return [
    "Begin Properties 0", "End Properties", "Begin Nodes", ...points.map((p, i) => `${ids[i]} ${p.join(" ")}`), "End Nodes",
    `Begin Elements ${name}`, `1 0 ${ids.join(" ")}`, "End Elements",
    "Begin SubModelPart Body", "Begin SubModelPartNodes", ...ids, "End SubModelPartNodes", "Begin SubModelPartElements", "1", "End SubModelPartElements", "End SubModelPart",
    ...["First", "Last"].flatMap((name, k) => [`Begin SubModelPart ${name}`, "Begin SubModelPartNodes", k * (ids.length - 1) + 1, "End SubModelPartNodes", "End SubModelPart"]), "",
  ].join("\n");
}
const box = (a: number, b: number, c: number): number[][] => [0, c].flatMap((z) => [[0, 0, z], [a, 0, z], [a, b, z], [0, b, z]]);
const body = (values: Record<string, JsonValue> = {}) => [{ smpPath: "Body", lawId: "thermal", values: { CONDUCTIVITY: 1, DENSITY: 1, SPECIFIC_HEAT: 1, ...values } }];
const rate = (name: string, points: number[][], values = {}) => fastestDecay(parseMdpa(cell(name, points)), body(values));
const near = (value: number, expected: number) => assert.ok(Math.abs(value / expected - 1) < 1e-9, `${value} is not ${expected}`);

test("hexahedra and quadrilaterals count as the pieces that the case solves on", () => {
  // Largest eigenvalue of conductivity against capacity on the pieces: 68.28. Another numbering cuts a flatter piece, with 127.45.
  near(rate("Element3D8N", box(1, 1, 1)), 80);
  const flatter = fastestDecay(parseMdpa(cell("Element3D8N", box(1, 1, 1), [1, 2, 3, 4, 5, 6, 7, 8])), body());
  assert.ok(flatter > 127.45 && flatter < 1.02 * 127.45, String(flatter));
  near(rate("Element3D8N", box(0.25, 0.25, 0.25)), 80 * 16);
  near(rate("Element3D8N", box(1, 1, 1), { CONDUCTIVITY: 50, DENSITY: 1000, SPECIFIC_HEAT: 500 }), 80 * 1e-4);
  near(rate("Element2D4N", box(1, 1, 0).slice(0, 4)), rate("Element2D3N", [[0, 0, 0], [1, 0, 0], [0, 1, 0]]));
});

test("triangles and tetrahedra get an upper bound that stays close", () => {
  // Largest eigenvalues of conductivity against capacity on these two cells: 36 and 80.
  const triangle = rate("Element2D3N", [[0, 0, 0], [1, 0, 0], [0, 1, 0]]), tetrahedron = rate("Element3D4N", [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.ok(triangle >= 36 && triangle < 1.1 * 36, String(triangle));
  assert.ok(tetrahedron >= 80 && tetrahedron < 1.1 * 80, String(tetrahedron));
  near(rate("Element3D4N", [[0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1]]), tetrahedron);
});

test("materials and cells that cannot be read give no number", () => {
  assert.equal(rate("Element3D8N", box(1, 1, 1), { CONDUCTIVITY: { table: "300,1" } }), 0);
  assert.equal(rate("Element3D8N", box(1, 1, 1), { DENSITY: 0 }), 0);
  assert.equal(rate("Element3D8N", box(1, 1, 0)), 0);
  assert.equal(fastestDecay(parseMdpa(cell("Element3D8N", box(1, 1, 1))), [{ smpPath: "Elsewhere", values: body()[0].values }]), 0);
});

test("long steps are named with two ways out, and only where swings can last", () => {
  const model = parseMdpa(cell("Element3D8N", box(0.25, 0.25, 0.25)));
  const notes = (values: Record<string, JsonValue>) => heatStepNotes(model, { solverType: "transient", timeScheme: "crank_nicolson", timeStep: 1, startTime: 0, endTime: 100, ...values }, body());
  const [note, ...more] = notes({});
  assert.deepEqual(more, []);
  assert.match(note, /^Steps of 1 s are long for the smallest cells\..*Set Time scheme to "Backward Euler \(θ = 1\)".*use steps of at most 0\.37 s\.$/);
  assert.deepEqual(notes({ timeStep: 0.37 }), []);
  assert.deepEqual(notes({ endTime: 1000 }), []);
  assert.deepEqual(notes({ timeScheme: "backward_euler" }), []);
  assert.deepEqual(notes({ solverType: "stationary" }), []);
  assert.deepEqual(heatStepNotes(model, { solverType: "transient", timeStep: 1, endTime: 100 }, body()), [], "flow cases have no such setting");
});

test("the time scheme reaches Kratos in thermal, resistive and thermo-mechanical cases", async () => {
  const mesh = parseMdpa(cell("Element3D8N", box(0.01, 0.01, 0.01)));
  const theta = { dynamic_tau: 1, theta: 1, cross_wind_stabilization_factor: 0 };
  for (const [runtime, prefix] of [[convectionDiffusion, ""], [jouleHeating, ""], [thermoMechanical, "t_"]] as const) {
    const written = async (values: Record<string, JsonValue>) => {
      const state = defaultCaseState(runtime.decl);
      Object.assign(state.values.problem, { timeStep: 10, endTime: 20 });
      Object.assign(state.values[prefix ? "thermal" : "problem"], values);
      state.assignments = [{ conditionId: `${prefix}parts`, smpPath: "Body", values: {} }];
      state.materials = [{ ...body({ CONDUCTIVITY: 50, DENSITY: 7850, SPECIFIC_HEAT: 500, ELECTRICAL_CONDUCTIVITY: 1e6 })[0], lawId: `${prefix}thermal` }];
      if (prefix) {
        state.assignments.push({ conditionId: "s_parts", smpPath: "Body", values: {} });
        state.materials.push({ smpPath: "Body", lawId: "s_thermal_elastic_3d", values: {} });
      }
      if (runtime === jouleHeating) {
        state.assignments.push({ conditionId: "initialTemperature", smpPath: "Body", values: { value: 300 } });
        ["First", "Last"].forEach((smpPath, voltage) => state.assignments.push({ conditionId: "terminal", smpPath, values: { voltage } }));
      }
      const out = await generateCase(runtime, mesh, state, "m");
      const solver = JSON.parse(out.projectParameters).solver_settings;
      return { settings: (prefix ? solver.thermal_solver_settings : solver).transient_parameters, warned: out.warnings.some((w) => /Set Time scheme/.test(w)) };
    };
    assert.deepEqual(await written({ [`${prefix}solverType`]: "transient" }), { settings: undefined, warned: true }, runtime.decl.id);
    assert.deepEqual(await written({ [`${prefix}solverType`]: "transient", [`${prefix}timeScheme`]: "backward_euler" }), { settings: theta, warned: false }, runtime.decl.id);
    assert.deepEqual(await written({ [`${prefix}solverType`]: "stationary", [`${prefix}timeScheme`]: "backward_euler" }), { settings: undefined, warned: false }, runtime.decl.id);
  }
});
