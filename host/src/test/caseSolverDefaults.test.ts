import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { caseValidate } from "../mcp/tools";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { checkSolverDefaults, type DefaultsReport } from "../problemtype/solverDefaults";

const python = ["python3", "python"].find(cmd => spawnSync(cmd, ["--version"]).status === 0);

test("unavailable Python never implies that settings were checked", async () => {
  const result = await checkSolverDefaults(join(tmpdir(), "absent-kkss-python"), {}, "{}");
  assert.deepEqual(result.unchecked, ["ProjectParameters.json"]);
  assert.deepEqual(result.warnings, []);
});

test("case_validate checks the final patched document only on request", { skip: !python }, async t => {
  const root = mkdtempSync(join(tmpdir(), "kkss-defaults-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const km = join(root, "KratosMultiphysics");
  const app = join(km, "StructuralMechanicsApplication");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(km, "__init__.py"), `
import json
class Kernel:
    @staticmethod
    def Version(): return "fixture"
class VtkOutput:
    @staticmethod
    def GetDefaultParameters(): return VtkOutput()
    def WriteJsonString(self): return json.dumps({"file_format":"ascii"})
`);
  writeFileSync(join(app, "__init__.py"), "");
  writeFileSync(join(app, "structural_mechanics_static_solver.py"), `
import json
class StaticMechanicalSolver:
    @classmethod
    def GetDefaultParameters(cls): return cls()
    def WriteJsonString(self):
        return json.dumps({"solver_type":"Static", "echo_level":0, "max_iteration":10})
`);
  const meshPath = join(root, "test.mdpa");
  writeFileSync(meshPath, `Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin Elements Element3D4N
1 0 1 2 3 4
End Elements
`);
  const state = defaultCaseState(structural.decl);
  state.additionalSettings = {
    "ProjectParameters.json": JSON.stringify({ solver_settings: { echo_level: "high", max_iteraton: 15 } }),
  };
  const args = { meshPath, state, python: python!, quality: false, extraEnv: { PYTHONPATH: root } };
  const plain = await caseValidate(args);
  assert.ok(!("install" in plain));
  const result = await caseValidate({ ...args, checkInstall: true }) as {
    install: { defaults: DefaultsReport };
    findings: { code: string; severity: string; message: string }[];
    counts: { warning: number };
  };
  const defaults = result.install.defaults;
  assert.equal(defaults.version, "fixture");
  assert.ok(defaults.checked.includes("solver_settings"));
  const messages = result.findings.filter(f => f.code === "solver-default").map(f => f.message);
  assert.ok(messages.includes("ProjectParameters.json.solver_settings.echo_level expects number, got string."));
  assert.ok(messages.some(m => m.includes("solver_settings.max_iteraton") && m.includes("max_iteration?")));
  assert.equal(result.counts.warning, result.findings.filter(f => f.severity === "warning").length);

  const doc = {
    analysis_stage: "KratosMultiphysics.StructuralMechanicsApplication.structural_mechanics_analysis",
    solver_settings: { solver_type: "Static", max_iteration: 20, line_search: true },
    output_processes: { vtk: [
      { kratos_module: "KratosMultiphysics", python_module: "vtk_output_process", Parameters: { file_format: false } },
      { kratos_module: "third_party", python_module: "vtk_output_process", Parameters: {} },
    ] },
  };
  const inspect = (extra: object) => checkSolverDefaults(python!, args.extraEnv, JSON.stringify({
    ...doc, solver_settings: { ...doc.solver_settings, ...extra },
  }));
  const report = await inspect({});
  assert.deepEqual(report.warnings, ["ProjectParameters.json.output_processes.vtk[0].Parameters.file_format expects string, got boolean."]);
  assert.deepEqual(report.unchecked, ["output_processes.vtk[1].Parameters"]);
  const companion = await checkSolverDefaults(python!, args.extraEnv, [
    { name: "ProjectParametersCSM.json", content: JSON.stringify(doc) },
  ]);
  assert.deepEqual(companion.warnings, [
    "ProjectParametersCSM.json.output_processes.vtk[0].Parameters.file_format expects string, got boolean.",
  ]);
  assert.ok(report.different.includes("ProjectParameters.json.solver_settings.max_iteration"));
  assert.ok((await inspect({ contact_settings: {} })).unchecked.includes("solver_settings"));
});

test("companion documents retain distinct paths and isolate unsupported settings", { skip: !python }, async t => {
  const root = mkdtempSync(join(tmpdir(), "kkss-coupled-defaults-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const km = join(root, "KratosMultiphysics");
  const app = join(km, "FluidDynamicsApplication");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(km, "__init__.py"), "class Kernel:\n    @staticmethod\n    def Version(): return 'test'\n");
  writeFileSync(join(app, "__init__.py"), "");
  writeFileSync(join(app, "navier_stokes_monolithic_solver.py"), `
class NavierStokesMonolithicSolver:
    @classmethod
    def GetDefaultParameters(cls): return cls()
    def WriteJsonString(self): return '{"solver_type":"Monolithic","echo_level":0}'
`);
  const fluid = {
    analysis_stage: "KratosMultiphysics.FluidDynamicsApplication.fluid_dynamics_analysis",
    solver_settings: { solver_type: "ale_fluid", fluid_solver_settings: { solver_type: "Monolithic", echo_levl: 1 } },
  };
  const report = await checkSolverDefaults(python!, { PYTHONPATH: root }, [
    { name: "ProjectParametersCoSim.json", content: "{}" },
    { name: "ProjectParametersCSM.json", content: "invalid" },
    { name: "ProjectParametersCFD.json", content: JSON.stringify(fluid) },
  ]);
  assert.deepEqual(report.unchecked, [
    "ProjectParametersCoSim.json.solver_settings", "ProjectParametersCSM.json", "ProjectParametersCFD.json.solver_settings",
  ]);
  assert.deepEqual(report.checked, ["ProjectParametersCFD.json.solver_settings.fluid_solver_settings"]);
  assert.deepEqual(report.warnings, [
    "ProjectParametersCFD.json.solver_settings.fluid_solver_settings.echo_levl is absent from the installed defaults. Did you mean echo_level?",
  ]);
});
