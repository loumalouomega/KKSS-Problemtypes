import assert from "node:assert/strict";
import test from "node:test";

import { parseMdpa } from "../parser/mdpaParser";
import { analysisResultRows } from "../problemtype/analysisResults";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { dynamicProblems, lumpRotationalMass } from "../problemtype/dynamicRotations";
import { energyDrift, energyPlot, parseEnergy } from "../problemtype/energyBalance";
import { generateCase } from "../problemtype/generate";
import { thickShellProblems } from "../problemtype/thickShells";
import type { CaseState } from "../problemtype/types";

const MESH = `Begin Properties 0
End Properties
Begin Nodes
1 0 0 0
2 0 0 1
3 0 1 1
4 0 1 0
End Nodes
Begin Elements Element3D2N
1 0 1 2
End Elements
Begin Elements Element3D4N
2 0 1 2 3 4
End Elements
Begin SubModelPart Beam
Begin SubModelPartNodes
1
2
End SubModelPartNodes
Begin SubModelPartElements
1
End SubModelPartElements
End SubModelPart
Begin SubModelPart Plate
Begin SubModelPartNodes
1
2
3
4
End SubModelPartNodes
Begin SubModelPartElements
2
End SubModelPartElements
End SubModelPart
`;
const model = parseMdpa(MESH);
const beamCase = (problem: Record<string, unknown>): CaseState => {
  const s = defaultCaseState(structural.decl);
  Object.assign(s.values.problem, { solverType: "dynamic", elementBase: "CrLinearBeamElement" }, problem);
  s.assignments = [{ conditionId: "parts", smpPath: "Beam", values: {} }];
  s.materials = [{ smpPath: "Beam", lawId: "beam_3d", values: { SECTION_TYPE: "direct", CROSS_AREA: 1, I22: 1, I33: 1, TORSIONAL_INERTIA: 1 } }];
  return s;
};
const file = (rows: number[][], missing = "") => `# missing: ${missing}\ntime,kinetic,internal,external,damping\n${rows.map((r) => r.join(",")).join("\n")}\n`;

test("beams in implicit dynamic runs get lumped mass; other runs do not", async () => {
  const names = async (problem: Record<string, unknown>) => (await generateCase(structural, model, beamCase(problem), "beam")).extraFiles.map((f) => f.name);
  assert.ok((await names({})).includes("kkss_lumped_mass.py"));
  assert.ok(!(await names({ solverType: "static" })).includes("kkss_lumped_mass.py"));
  assert.ok(!(await names({ timeIntegration: "explicit" })).includes("kkss_lumped_mass.py"));
  const nested = { solver_settings: { structure_solver_settings: { solver_type: "Dynamic", rotation_dofs: true, time_integration_method: "implicit", model_part_name: "Structure" } }, processes: { list: [] as { Parameters: unknown }[] } };
  assert.equal(lumpRotationalMass(nested), true);
  assert.deepEqual(nested.processes.list[0].Parameters, { model_part_name: "Structure" });
});

test("elements without mass and terms that implicit runs drop are refused", () => {
  assert.match(dynamicProblems({ elementBase: "LinearTimoshenkoBeamElement", solverType: "eigen_value" }, [])[0], /no mass/);
  assert.deepEqual(dynamicProblems({ elementBase: "LinearTimoshenkoBeamElement", solverType: "static" }, []), []);
  const mass = [{ conditionId: "s_pointMass", smpPath: "Tip", values: { mass: 1, inertia: 0.1 } }];
  assert.match(dynamicProblems({ s_elementBase: "CrBeamElement", s_solverType: "dynamic" }, mass)[0], /rotational inertia/);
  assert.deepEqual(dynamicProblems({ s_elementBase: "CrBeamElement", s_solverType: "dynamic", s_timeIntegration: "explicit" }, mass), []);
});

test("thick shells take the law that fits their shape", () => {
  const values = { elementBase: "ShellThickElementCorotational" };
  const law = (lawId: string) => [{ smpPath: "Plate", lawId, values: {} }];
  assert.match(thickShellProblems(model, values, law("linear_elastic_plane_stress"))[0], /need a shell law/);
  assert.deepEqual(thickShellProblems(model, values, law("shell")), []);
});

test("the run records energies only when asked", async () => {
  const on = await generateCase(structural, model, beamCase({ energyBalance: true }), "beam");
  assert.match(on.mainScript, /from kkss_energy import EnergyAnalysis as analysis_stage_class/);
  const off = await generateCase(structural, model, beamCase({}), "beam");
  assert.ok(!off.mainScript.includes("kkss_energy"));
});

test("the drift of the total is reported, and nothing is claimed when a part is missing", () => {
  const good = parseEnergy(file([[0, 0, 0, 0, 0], [1, 6, 3, 10, 1], [2, 4, 4, 10, 2.1]]))!;
  assert.ok(Math.abs(energyDrift(good)! - 0.01) < 1e-12);
  assert.deepEqual(analysisResultRows({ energy: good }), [{ label: "Total energy changes by up to 1%", ok: true }]);
  assert.equal(energyPlot(good, "E").recipe.series.length, 5);
  const bad = parseEnergy(file([[0, 1, 0, 0, 0], [1, 2, 0, 0, 0]]))!;
  assert.deepEqual(analysisResultRows({ energy: bad }), [{ label: "Total energy changes by up to 50%: try a smaller time step", ok: false }]);
  const partial = parseEnergy(file([[0, 1, 0, 0, 0], [1, 1, 0, 0, 0]], "damping of beams and shells proportional to stiffness"))!;
  assert.equal(energyDrift(partial), undefined);
  assert.deepEqual(energyPlot(partial, "E").recipe.series.map((s) => s.id), ["kinetic", "internal", "external"]);
  assert.match(analysisResultRows({ energy: partial })[0].label, /Not computed: damping/);
});

test("a file cut short while the run writes it keeps its whole rows", () => {
  assert.equal(parseEnergy(file([[0, 1, 0, 0, 0], [1, 1, 0, 0, 0]]) + "2,1,0")!.rows.length, 2);
  assert.equal(parseEnergy("time,kinetic"), undefined);
});
