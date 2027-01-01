import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { caseValidate } from "../mcp/caseTools";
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

test("processes and couplings are checked against defaults read from their source", { skip: !python }, async t => {
  const root = mkdtempSync(join(tmpdir(), "kkss-source-defaults-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const km = join(root, "KratosMultiphysics");
  const cosim = join(km, "CoSimulationApplication");
  mkdirSync(join(cosim, "coupled_solvers"), { recursive: true });
  mkdirSync(join(cosim, "base_classes"), { recursive: true });
  // None of these modules may be run: each stops the check when it is.
  const never = "raise SystemExit('a process was imported')\n";
  writeFileSync(join(km, "__init__.py"), `
class Kernel:
    @staticmethod
    def Version(): return "fixture"
class Parameters:
    def __init__(self, text): self.text = text
    def WriteJsonString(self): return self.text
`);
  writeFileSync(join(km, "assign_process.py"), `${never}
import KratosMultiphysics as KM
def Factory(settings, model): return AssignProcess(model, settings["Parameters"])
class AssignProcess(KM.Process):
    def __init__(self, model, settings):
        default_settings = KM.Parameters("""{"model_part_name": "", "value": 0.0}""")
        if settings.Has("old_name"): settings.RemoveValue("old_name")
        settings.ValidateAndAssignDefaults(default_settings)
`);
  writeFileSync(join(km, "loose_process.py"), `${never}
import KratosMultiphysics as KM
def Factory(settings, model): return LooseProcess(settings["Parameters"])
class LooseProcess(KM.Process):
    def __init__(self, settings):
        settings.AddMissingParameters(KM.Parameters("""{"value": 0.0}"""))
`);
  writeFileSync(join(km, "computed_process.py"), `${never}
import KratosMultiphysics as KM
def Factory(settings, model): return ComputedProcess(settings["Parameters"])
class ComputedProcess(KM.Process):
    def __init__(self, settings):
        settings.ValidateAndAssignDefaults(KM.CompiledProcess.GetDefaultParameters())
`);
  writeFileSync(join(cosim, "base_classes", "base_solver.py"), `${never}
import KratosMultiphysics as KM
class BaseSolver:
    def __init__(self, settings):
        self.settings = settings
        self.settings.ValidateAndAssignDefaults(self._GetDefaultParameters())
    @classmethod
    def _GetDefaultParameters(cls): return KM.Parameters("""{"type": "", "echo_level": 0}""")
`);
  writeFileSync(join(cosim, "coupled_solvers", "strong.py"), `${never}
import KratosMultiphysics as KM
from KratosMultiphysics.CoSimulationApplication.base_classes.base_solver import BaseSolver
def Create(settings, models, name): return StrongSolver(settings, models, name)
class StrongSolver(BaseSolver):
    @classmethod
    def _GetDefaultParameters(cls):
        this_defaults = KM.Parameters("""{"num_coupling_iterations": 10, "solvers": {}}""")
        this_defaults.AddMissingParameters(super()._GetDefaultParameters())
        return this_defaults
`);
  const process = (python_module: string, Parameters: object) => ({ kratos_module: "KratosMultiphysics", python_module, Parameters });
  const report = await checkSolverDefaults(python!, { PYTHONPATH: root }, JSON.stringify({
    solver_settings: { type: "coupled_solvers.strong", num_coupling_iteration: 5, echo_level: 1, solvers: { fluid: { type: "absent" } } },
    processes: { list: [
      process("assign_process", { model_part_name: "Main", vlaue: 1, old_name: 2 }),
      process("loose_process", { anything: 1 }),
      process("computed_process", { anything: 1 }),
      process("../outside", { anything: 1 }),
    ] },
  }));
  assert.equal(report.version, "fixture");
  assert.deepEqual(report.checked, ["solver_settings", "processes.list[0].Parameters"]);
  assert.deepEqual(report.unchecked, ["solver_settings.solvers.fluid", ...[1, 2, 3].map((i) => `processes.list[${i}].Parameters`)]);
  assert.deepEqual(report.warnings, [
    "ProjectParameters.json.solver_settings.num_coupling_iteration is not a setting of the installed strong. Did you mean num_coupling_iterations?",
    "ProjectParameters.json.processes.list[0].Parameters.vlaue is not a setting of the installed assign_process. Did you mean value?",
  ]);
  assert.deepEqual(report.different, ["ProjectParameters.json.processes.list[0].Parameters.model_part_name"]);
});
