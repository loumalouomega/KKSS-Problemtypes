/** Problemtype, case, run and solver-result MCP tools. `register.ts` exposes them. */
import { preparedRestart, preparedValues } from "../problemtype/preparation";
import { loadShareReached } from "../problemtype/loadSteps";
import { readAnalysisResults } from "../problemtype/analysisResults";
import { checkRestart, resolveStateRestart, restartIdentity } from "../problemtype/restartFile";
import { discoverOutputs } from '../problemtype/outputDiscovery';
import { exportCaseResults, normalizeExportFormats } from "../problemtype/resultExport";
import { boundSteps, convergenceToCsv, summarizeConvergence, type ConvergenceStep } from '../problemtype/convergence';
import { convergenceSupportForCase, readConvergence } from '../problemtype/convergenceFile';
import { optimizationFormulation, optimizationSummaryToCsv, summarizeOptimization } from "../problemtype/optimization/summaryLog";
import { readOptimization } from "../problemtype/optimization/summaryLogFile";
import { compareThresholds } from "../problemtype/optimization/thresholdCompare";
import { buildOptimizedCad } from "../problemtype/optimization/cadExport";
import { romStatus } from "../problemtype/rom/romResults";
import { isRomCase, readRomResults } from "../problemtype/rom/romResultsFile";
import { runQuantity, runQuantityToCsv } from '../problemtype/runQuantity';
import { MonitorDefinition, monitorsToCsv, upsertMonitor, validateMonitor } from '../problemtype/monitors';
import { evaluateMonitors, readLiveMonitors, readMonitors, writeMonitors } from '../problemtype/monitorsFile';
import type { PlotExecution, PlotTable, PlotRunBinding } from "../parser/plot/types";
import { solverArgv } from '../problemtype/threadControl';
import { estimateTimeStep } from "../problemtype/timeStepEstimate";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { MdpaModel } from "../parser/types";
import {
  meshExtname,
  meshStem,
  SUPPORTED_MESH_EXTENSIONS,
} from "../parser/meshFormats";
import { CaseState, FieldSpec, JsonValue, MaterialAssignment, ProblemtypeRuntime, ProblemtypeSource } from "../problemtype/types";
import { CONTACT_FORMULATIONS, supportsContact } from "../problemtype/contact";
import { stageChoices, supportsStages } from "../problemtype/multistage";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { generateCase } from "../problemtype/generate";
import { solverDocumentNames } from "../problemtype/documentNames";
import { preflightCase } from "../problemtype/preflight";
import { publishRecommendedSize, readHandoff } from "../problemtype/handoffFile";
import { handoffIdentity } from "../problemtype/handoff";
import { materializeExtraFileRefs, preparedNames, preparedApplications, preparedPythonModules, writePreparedCase, isRunIdentity, type PreparationRun } from "../problemtype/preparation";
import { planRunWorkspace, snapshotRunInputs } from "../problemtype/runWorkspace";
import { compareRuns } from "../problemtype/runCompare";
import { probeKratosApplications } from "../problemtype/kratosAppProbe";
import { describeMissingApplications } from "../problemtype/applications";
import { defaultCaseState, flattenValues } from "../problemtype/api";
import { adviseLinearSolver } from "../problemtype/solverAdvice";
import { adviseElementSize, adviseWavelengthSize } from "../problemtype/sizeAdvice";
import { unitOfField } from "../problemtype/materialCatalog";
import { runQuantityPlotRecipe } from "../problemtype/runQuantityPlot";
import { planCaseMesh } from "../problemtype/caseMesh";
import { resolveFieldSources } from "../problemtype/fieldSourceResolve";
import {
  BUILTIN_PRESETS,
  MaterialPreset,
  MaterialPresetSnapshot,
  findPreset,
  presetsForLaw,
  resolvePresetValues,
  serializePresetFile,
  snapshotOf,
  validateMaterialAssignment,
  materialContents,
} from "../problemtype/materialCatalog";
import {
  DEFAULT_MATERIAL_LIBRARY_PATHS,
  MaterialLibrary,
  discoverMaterialLibrary,
  importPresetFile,
} from "../problemtype/materialLibrary";
import { writeMdpa } from "../parser/writers/mdpaWriter";
import {
  caseFilePath,
  runFilePath,
  runLogPath,
  parseCaseJson,
  serializeCase,
} from "../problemtype/caseFile";
import { RunRecord, caseKeyFor, latestResultFile, stopMessage } from "../problemtype/runCore";
import { parseRunJson, reconcileStatus, serializeRun, sidecarFromRecord } from "../problemtype/runFile";
import {
  GUARD_TICK_MS,
  GuardId,
  evaluateGuards,
  guardStopSentence,
  plateauSeriesFromMonitorResults,
  readResidualSeries,
  validateGuardInput,
} from "../problemtype/runGuards";
import { EXECUTION_FILE, executionFilePath, type ExecutionReceipt } from "kkss-common/runReceipt";
import {
  collectExecutionArtifacts,
  executionReceiptForRun,
  readExecution,
  updateExecution,
  writeExecution,
  type OwnedRun,
} from "../problemtype/runReceiptWriter";
import { isPidAlive, processStartTicks, spawnRun, stopPid, stopRungFromOutcome } from "../problemtype/runProcess";
import { prepareStopSentinel, removeStopFile, writeStopFile } from "../problemtype/stopSentinel";
import { computeKratosEnv, defaultPythonPath, resolveKratosInstall } from "../problemtype/kratosEnv";
import { planWindTunnel, summarizePlan, unitScale } from "../problemtype/windTunnel/plan";
import { planTunnelBodies } from "../problemtype/windTunnel/bodies";
import type { WindTunnelParams, WindTunnelPlan } from "../problemtype/windTunnel/plan";
import { runWindTunnel } from "../problemtype/windTunnel/run";
import { windTunnelCase } from "../problemtype/windTunnel/caseState";
import { evaluatedRules, invalidateCache, loadMesh, meshConvert, meshPackSeries, throwIfCancelled, type StepFitOptions } from "./tools";
import { readState } from "./caseState";

// --- problemtype catalog ------------------------------------------------------

export interface CatalogEntry {
  runtime?: ProblemtypeRuntime;
  source: ProblemtypeSource;
  error?: string;
  fileName?: string;
}

/**
 * Built-ins plus workspace-authored problemtypes. For each dir the scan mirrors
 * the extension's convention: `<dir>/.kratos/problemtypes/*.{js,py}` when that
 * folder exists, else `<dir>/*.{js,py}` (so a problemtypes folder can be passed
 * directly). Load failures become entries carrying `error`.
 */
export async function loadProblemtypeCatalog(workspaceDirs?: string[]): Promise<CatalogEntry[]> {
  const entries: CatalogEntry[] = BUILTIN_PROBLEMTYPES.map((runtime) => ({
    runtime,
    source: runtime.source,
  }));
  for (const dir of workspaceDirs ?? []) {
    const conventional = path.join(dir, ".kratos", "problemtypes");
    const scanDir = fs.existsSync(conventional) ? conventional : dir;
    let names: string[];
    try {
      names = fs.readdirSync(scanDir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".js") && !name.endsWith(".py")) continue;
      const file = path.join(scanDir, name);
      const source: ProblemtypeSource = name.endsWith(".py") ? "py" : "js";
      try {
        const code = fs.readFileSync(file, "utf8");
        let runtimes: ProblemtypeRuntime[];
        if (source === "js") {
          const { loadJsProblemtypes } = await import("../problemtype/jsLoader");
          runtimes = loadJsProblemtypes(code, name);
        } else {
          const { loadPyProblemtypes } = await import("../problemtype/pyRuntime");
          runtimes = await loadPyProblemtypes(code, name);
        }
        entries.push(...runtimes.map((runtime) => ({ runtime, source, fileName: name })));
      } catch (err) {
        entries.push({
          source,
          error: err instanceof Error ? err.message : String(err),
          fileName: name,
        });
      }
    }
  }
  return entries;
}

/**
 * The driver the case was last generated with, from its preparation record. A
 * record from before a problemtype could name its own, or no record at all, means
 * the single-physics default.
 */
function generatedDriverScript(caseDir: string): string {
  return preparedNames(caseDir).driverScript;
}

async function resolveRuntime(
  id: string,
  workspaceDirs?: string[]
): Promise<ProblemtypeRuntime> {
  const catalog = await loadProblemtypeCatalog(workspaceDirs);
  const entry = catalog.find((e) => e.runtime?.decl.id === id);
  if (!entry?.runtime) {
    const known = catalog.filter((e) => e.runtime).map((e) => e.runtime!.decl.id);
    throw new Error(`Unknown problemtype "${id}". Available: ${known.join(", ")}`);
  }
  return entry.runtime;
}

export async function problemtypeList(args: {
  workspaceDirs?: string[];
}): Promise<object> {
  const catalog = await loadProblemtypeCatalog(args.workspaceDirs);
  return {
    problemtypes: catalog.map((e) => ({
      id: e.runtime?.decl.id,
      name: e.runtime?.decl.name,
      description: e.runtime?.decl.description,
      family: e.runtime?.decl.family,
      domains: e.runtime?.decl.domains?.map((d) => ({ id: d.id, label: d.label, mdpaSuffix: d.mdpaSuffix, materialsFileName: d.materialsFileName })),
      source: e.source,
      fileName: e.fileName,
      error: e.error,
    })),
  };
}

export async function problemtypeDescribe(args: {
  problemtype: string;
  workspaceDirs?: string[];
}): Promise<object> {
  const runtime = await resolveRuntime(args.problemtype, args.workspaceDirs);
  // The declaration is JSON-able by design; the default CaseState is the
  // skeleton a client edits and feeds to case_write_state / case_generate.
  // The unit each numeric field really takes (a declared `unit`, a bracket in the label or a known Kratos
  // variable), so a client can write `10[mm]` or a parameter expression knowing what it will be converted to.
  const unitsOf = (fields: readonly FieldSpec[] | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const f of fields ?? []) {
      if (f.type !== "number" && f.type !== "int" && f.type !== "vector3") continue;
      const u = unitOfField(f);
      if (u) out[f.id] = u;
    }
    return out;
  };
  const d = runtime.decl;
  const fieldUnits = {
    sections: Object.fromEntries(d.sections.map((x) => [x.id, unitsOf(x.fields)])),
    conditions: Object.fromEntries(d.conditions.map((c) => [c.id, unitsOf(c.fields)])),
    materialLaws: Object.fromEntries(d.materialLaws.map((l) => [l.id, unitsOf(l.variables)])),
  };
  // Roadmap item 56: which assignment fields take a Kratos function of x/y/z/t
  // and which take a time table, so a client authors values the solver parses.
  const temporalFields = Object.fromEntries(
    d.conditions
      .map((c) => {
        const functions = (c.fields ?? []).filter((f) => f.temporal && (f.type === "number" || f.type === "int" || f.type === "vector3")).map((f) => f.id);
        const tables = (c.fields ?? []).filter((f) => f.table && (f.type === "number" || f.type === "int" || f.type === "vector3")).map((f) => f.id);
        return functions.length > 0 || tables.length > 0 ? [c.id, { functions, tables }] : undefined;
      })
      .filter((x) => x !== undefined)
  );
  // Roadmap item 58: initial conditions also take a field source,
  // `{"fieldSource": {"file", "field", "match": "same"|"spatial", ...}}`, written as NodalData in the case mesh.
  const initialFromField = d.conditions
    .filter((c) => c.category === "initial")
    .map((c) => c.id);
  return {
    declaration: runtime.decl,
    defaultState: defaultCaseState(runtime.decl),
    solverDocuments: solverDocumentNames(runtime.decl),
    fieldUnits,
    ...(Object.keys(temporalFields).length > 0 ? { temporalFields } : {}),
    ...(initialFromField.length > 0 ? { initialFromField } : {}),
    ...(supportsContact(d.id)
      ? {
          contactFormulations: [...CONTACT_FORMULATIONS],
          contact: "CaseState.contact.pairs author structural contact (roadmap item 55): each pair {slave, master, formulation: tie|frictionless|frictional|penalty, frictionCoefficient?, tieVariable?, staticCondensation?, searchFactor?}. Generate writes solver_settings.contact_settings (mortar_type) and processes.contact_process_list; eigenvalue, harmonic and MPI-parallel cases are refused.",
        }
      : {}),
    ...(supportsStages(d.id)
      ? {
          stages: {
            note: "CaseState.stages (at least two) run in order on one shared model (roadmap item 57): each {label?, solverType?, analysisType?, startTime?, endTime?, activeConditions?: conditionId[], output?: {controlType, interval}}; an absent key inherits the case's. Each stage writes vtk_output_<label>/. CaseState.stageCheckpoints saves between stages. Restart, contact, MPI, eigenvalue and harmonic cases are refused.",
            choices: Object.fromEntries(stageChoices(d.id).map((c) => [c.key, { field: c.field, values: [...c.options] }])),
          },
        }
      : {}),
    expressions: "Numeric and vector3 fields accept a number, a unit-suffixed value (10[mm], 20[degC]) or an expression over the case's `parameters` table ({name, expr} entries in the case state); they are resolved to numbers in the field's unit at generation.",
  };
}

// --- case tools ---------------------------------------------------------------

export async function caseValidate(args: {
  meshPath: string;
  problemtype?: string;
  state?: unknown;
  casePath?: string;
  workspaceDirs?: string[];
  /** Run the mesh-quality checks (default true). */
  quality?: boolean;
  /** Skip the quality checks above this many cells (default 200 000). */
  qualityMaxElements?: number;
  /** Also ask the configured Python which required Kratos applications it cannot import. */
  checkInstall?: boolean;
  python?: string;
  installPath?: string;
  extraEnv?: Record<string, string>;
  /** Wave resolution rule inputs (never inferred from the case): a wavelength, or a frequency with a wave speed. */
  wavelength?: number;
  frequency?: number;
  waveSpeed?: number;
  /** Points per wavelength for the rule h <= lambda / n (default 5). */
  pointsPerWavelength?: number;
}, execution: PlotExecution = {}): Promise<object> {
  const { model } = await loadMesh(args.meshPath, undefined, undefined, undefined, undefined, undefined, execution.signal);
  const { state, warnings, from } = readState(args);
  if (!state) {
    throw new Error(
      `No usable case state (${from}). ${warnings.join(" ")} ` +
        `Pass \`state\` inline or write one with case_write_state.`
    );
  }
  const ptId = args.problemtype ?? state.problemtypeId;
  const runtime = await resolveRuntime(ptId, args.workspaceDirs);
  // One rulebook with the sidebar's Preflight card: a dry run of the generator
  // plus the structural, entity, Properties and mesh-quality checks.
  const restartCheck = checkRestart(path.dirname(path.resolve(args.meshPath)), meshStem(args.meshPath), path.resolve(args.meshPath), state);
  // Rule-defined SubModelParts (roadmap item 66): the sidecar rules evaluated
  // against this model. An empty rule is an error finding (the case refuses
  // to generate); a missing one only warns.
  const ruleEval = evaluatedRules(model, args.meshPath);
  warnings.push(...ruleEval.warnings);
  let generatedParameters: { name: string; content: string }[] | undefined;
  const report = await preflightCase(runtime, model, restartCheck.state, meshStem(args.meshPath), {
    onParameters: documents => { generatedParameters = documents; },
    restartProblems: restartCheck.problems,
    isMdpaSource: meshExtname(args.meshPath) === ".mdpa",
    quality: args.quality,
    qualityMaxElements: args.qualityMaxElements,
    // The handoff receipt beside an exported CAD mesh: Part/group coverage,
    // staleness after a remesh, and the export's units.
    handoff: readHandoff(args.meshPath),
    ruleParts: [
      ...ruleEval.empty.map((e) => ({ path: e.path, status: "empty" as const, reason: e.reason })),
      ...ruleEval.missing.map((m) => ({ path: m.path, status: "missing" as const })),
    ],
  });
  let install: object | undefined;
  if (args.checkInstall && report.applications) {
    let installPath = args.installPath ?? "";
    if (installPath) installPath = resolveKratosInstall(installPath, fs.existsSync, process.platform).root ?? installPath;
    const envDelta = computeKratosEnv({
      platform: process.platform,
      installPath,
      extraEnv: args.extraEnv ?? {},
      base: process.env as Record<string, string>,
    });
    const probe = await probeKratosApplications({
      python: args.python || defaultPythonPath(process.platform),
      envDelta,
      applications: report.applications,
      modules: report.pythonModules ?? [],
    });
    const { checkSolverDefaults } = await import("../problemtype/solverDefaults");
    const defaults = await checkSolverDefaults(probe.unavailable || probe.missing.includes("KratosMultiphysics")
      ? "" : args.python || defaultPythonPath(process.platform), envDelta, generatedParameters);
    for (const message of defaults.warnings) {
      report.findings.splice(report.counts.error + report.counts.warning, 0, { severity: "warning", code: "solver-default", message });
      report.counts.warning++;
    }
    install = {
      defaults,
      checked: probe.unavailable === undefined,
      missingApplications: probe.missing,
      ...(probe.unavailable ? { unavailable: probe.unavailable } : {}),
      ...(probe.missing.length > 0 ? { message: describeMissingApplications(probe.missing) } : {}),
    };
  }
  const solverInfo = adviseLinearSolver(runtime.decl.id, flattenValues(runtime.decl, state), model.nodeIds.length, model.is3D);
  // Initial conditions sampled from a field (roadmap item 58): mapping
  // statistics without writing anything, so a missing file, an unknown field
  // or an uncovered part is an `issue` here, not a surprise at Generate.
  let fieldSources: import("../problemtype/fieldSourceResolve").FieldSourceStat[] | undefined;
  let fieldSourceIssues: string[] = [];
  try {
    const { dryRunFieldSources } = await import("../problemtype/fieldSourceResolve");
    fieldSources = await dryRunFieldSources(path.dirname(path.resolve(args.meshPath)), model, state, runtime.decl);
  } catch (err) {
    fieldSourceIssues = [err instanceof Error ? err.message : String(err)];
  }
  const issues = [...report.findings.filter((f) => f.severity === "error").map((f) => f.message), ...fieldSourceIssues];
  const handoffRead = readHandoff(args.meshPath);
  const { suggestHandoffAssignments } = await import("../problemtype/handoffSuggestions");
  const handoffSuggestions = suggestHandoffAssignments(
    handoffRead.manifest,
    runtime.decl,
    model,
    restartCheck.state,
    loadMaterialLibrary(args.workspaceDirs).presets
  );
  return {
    ok: report.ok && fieldSourceIssues.length === 0,
    problemtype: ptId,
    source: from,
    warnings,
    ...(solverInfo
      ? { solver: { resolved: solverInfo.kind === "automatic" ? "automatic" : solverInfo.name, dofs: solverInfo.dofs ?? null, why: solverInfo.why } }
      : {}),
    ...(report.applications ? { applications: report.applications } : {}),
    ...(install ? { install } : {}),
    // Errors only: a case with none generates. Warnings and info are advisories.
    issues,
    advisories: report.findings.filter((f) => f.severity !== "error").map((f) => f.message),
    counts: { ...report.counts, error: report.counts.error + fieldSourceIssues.length },
    findings: [
      ...report.findings,
      ...fieldSourceIssues.map((message) => ({ severity: "error" as const, code: "field-source", message })),
    ],
    // Paths the additional settings override (roadmap item 80); empty when none.
    overrides: report.overrides ?? [],
    ...(handoffSuggestions.suggestions.length > 0 || handoffSuggestions.unusedRoles.length > 0
      ? { handoffSuggestions }
      : {}),
    // Recommended element size and the inputs it came from; absent when the problemtype has no defensible rule.
    ...(() => {
      const a = adviseElementSize(runtime.decl.id, flattenValues(runtime.decl, state), state.materials, model.bounds.min, model.bounds.max);
      return a ? { sizeAdvice: a } : {};
    })(),
    // Wave resolution rule, only when the caller supplied its inputs.
    ...(() => {
      const w = adviseWavelengthSize(
        { wavelength: args.wavelength, frequency: args.frequency, waveSpeed: args.waveSpeed },
        args.pointsPerWavelength
      );
      return w ? { wavelengthAdvice: w } : {};
    })(),
    // Per assignment: every property of its law, marked provided / preset /
    // defaulted / missing, from the same rulebook generation uses.
    materialContents: state.materials.flatMap((m) => {
      const law = runtime.decl.materialLaws.find((l) => l.id === m.lawId);
      return law ? [{ smpPath: m.smpPath, lawId: m.lawId, law: law.name || law.id, rows: materialContents(law, m.values, m.preset) }] : [];
    }),
    ...(fieldSources && fieldSources.length > 0 ? { fieldSources } : {}),
    state,
  };
}

export async function caseWriteState(args: {
  meshPath: string;
  state: unknown;
}): Promise<object> {
  // Round-trip through the tolerant parser so malformed pieces degrade to
  // defaults with warnings instead of writing garbage the sidebar chokes on.
  const parsed = parseCaseJson(JSON.stringify(args.state));
  if (!parsed.state) {
    throw new Error(`Invalid case state: ${parsed.warnings.join(" ") || "unrecognized shape."}`);
  }
  const casePath = caseFilePath(args.meshPath);
  fs.writeFileSync(casePath, serializeCase(parsed.state));
  return { casePath, warnings: parsed.warnings };
}

/** The inputs of a virtual wind tunnel, as the MCP tools and the wizard pass them. */
export interface WindTunnelRequest extends WindTunnelParams {
  /** The body surface file (STL, OBJ, PLY, or any mesh with a surface). Not used with `bodies`. */
  bodyPath?: string;
}

async function planFromRequest(args: WindTunnelRequest, signal?: AbortSignal): Promise<WindTunnelPlan> {
  if (!args || !args.flow || !(Number(args.flow.speed) > 0)) throw new Error("flow.speed (m/s) is required and must be above zero.");
  if (args.bodies !== undefined) {
    if (!Array.isArray(args.bodies) || args.bodies.length === 0) throw new Error("bodies needs at least one entry with a path.");
    const models: MdpaModel[] = [];
    for (const b of args.bodies) {
      if (!b || typeof b.path !== "string" || !b.path) throw new Error("Every body needs a path.");
      // eslint-disable-next-line no-await-in-loop
      const src = await loadMesh(b.path, undefined, undefined, undefined, undefined, undefined, signal);
      models.push(src.model);
    }
    return planTunnelBodies({ ...args, flow: args.flow }, models, (spec) => unitScale(spec.unit));
  }
  if (typeof args.bodyPath !== "string" || !args.bodyPath) throw new Error("bodyPath is required.");
  const src = await loadMesh(args.bodyPath, undefined, undefined, undefined, undefined, undefined, signal);
  return planWindTunnel({ ...args, flow: args.flow }, src.model);
}

/**
 * What a virtual wind tunnel would be and cost, without meshing anything:
 * the body as measured, the tunnel, the boundary layer, the sizes, the
 * expected tetrahedra and the steps. Read-only.
 */
export async function windTunnelPlanTool(args: WindTunnelRequest, execution: PlotExecution = {}): Promise<object> {
  const plan = await planFromRequest(args, execution.signal);
  return { ...summarizePlan(plan), case: windTunnelCase(plan).notes };
}

/**
 * Builds the tunnel: mesh, prepared case state and report, written to
 * `outputFolder`. Refuses to overwrite existing files unless `overwrite`.
 * With `generateCase` it also writes the solver files (ProjectParameters.json,
 * materials, MainKratos.py) through the same path `case_generate` uses.
 */
export async function windTunnelGenerate(
  args: WindTunnelRequest & { outputFolder: string; stem?: string; overwrite?: boolean; generateCase?: boolean },
  execution: PlotExecution = {}
): Promise<object> {
  const plan = await planFromRequest(args, execution.signal);
  if (plan.errors.length > 0) throw new Error(`The tunnel cannot be built:\n- ${plan.errors.join("\n- ")}`);
  if (!args.outputFolder) throw new Error("outputFolder is required.");
  const stem = (args.stem ?? "tunnel").replace(/[^A-Za-z0-9_.-]/g, "_");
  const folder = path.resolve(args.outputFolder);
  const clash = [`${stem}.mdpa`, `${stem}_body.stl`, `${stem}.kratosvwt.json`, `${stem}.kratoscase.json`].filter((f) => fs.existsSync(path.join(folder, f)));
  if (clash.length > 0 && !args.overwrite) {
    throw new Error(`${clash.join(", ")} already exist in ${folder}. Pass overwrite: true to replace them, or choose another folder or stem.`);
  }
  const done = (stepIndex: number, steps: number, label: string): void => execution.progress?.(stepIndex, steps, label);
  const result = await runWindTunnel(plan, {
    folder,
    stem,
    signal: execution.signal,
    onProgress: (p) => done(p.stepIndex, p.steps, p.message ? `${p.label}: ${p.message}` : p.label),
  });
  const out: Record<string, unknown> = {
    files: result.files,
    report: { ...result.report, log: result.report.log.slice(-12) },
    problemtype: result.case.problemtypeId,
    caseNotes: result.case.notes,
  };
  if (args.generateCase) {
    out.generated = await caseGenerate({ meshPath: result.files.mesh, problemtype: result.case.problemtypeId }, execution);
  }
  return out;
}

export async function caseGenerate(args: {
  meshPath: string;
  problemtype?: string;
  state?: unknown;
  casePath?: string;
  workspaceDirs?: string[];
  /** Apply suggested condition and material assignments from `<mesh>.handoff.json` (roadmap item 72). */
  applyHandoffSuggestions?: boolean;
  /** Which analysis of the CAD source file to use, when it holds several. */
  handoffAnalysis?: string;
  /** Recorded in kkss-preparation-v1.json when the case is prepared inside an isolated run. */
  run?: PreparationRun;
}, execution: PlotExecution = {}): Promise<object> {
  const ext = meshExtname(args.meshPath);
  // .mdpa is the native format and lives outside SUPPORTED_MESH_EXTENSIONS
  // (the meshio++-plus-native-preview list), so it is accepted explicitly.
  if (ext !== ".mdpa" && !SUPPORTED_MESH_EXTENSIONS.includes(ext)) {
    throw new Error(
      `Unsupported mesh format "${ext}". Supported: .mdpa, ${SUPPORTED_MESH_EXTENSIONS.join(", ")}`
    );
  }
  const src = await loadMesh(args.meshPath, undefined, undefined, undefined, undefined, undefined, execution.signal);
  const read = readState(args);
  const warnings = [...read.warnings];
  // Rule-defined SubModelParts (roadmap item 66): an empty rule keeps its old
  // ids and refuses generation, the same verdict `case_validate` reports.
  const ruleEval = evaluatedRules(src.model, args.meshPath);
  warnings.push(...ruleEval.warnings);
  for (const m of ruleEval.missing) {
    warnings.push(`Rule "${m.path}" names a SubModelPart that is not in the mesh — the rule was kept.`);
  }
  if (ruleEval.empty.length > 0) {
    const lines = ruleEval.empty.map((e) => `- Rule-defined SubModelPart "${e.path}" matched nothing (${e.reason}) — its previous ids were kept.`);
    throw new Error(`Case generation refused:\n${lines.join("\n")}`);
  }
  let state = read.state;
  let runtime: ProblemtypeRuntime;
  if (state) {
    runtime = await resolveRuntime(args.problemtype ?? state.problemtypeId, args.workspaceDirs);
  } else if (args.problemtype) {
    runtime = await resolveRuntime(args.problemtype, args.workspaceDirs);
    state = defaultCaseState(runtime.decl);
    warnings.push(`No case state (${read.from}); generated with "${runtime.decl.id}" defaults.`);
  } else {
    throw new Error(
      `No case state (${read.from}) and no \`problemtype\` given — pass one or the other.`
    );
  }
  let appliedHandoff:
    | { applied: unknown[]; skipped: string[]; unusedRoles: unknown[] }
    | undefined;
  if (args.applyHandoffSuggestions) {
    const handoffRead = readHandoff(args.meshPath);
    const {
      suggestHandoffAssignments,
      applyHandoffSuggestions: applySuggestions,
      suggestionsOf,
    } = await import("../problemtype/handoffSuggestions");
    let report = suggestHandoffAssignments(
      handoffRead.manifest,
      runtime.decl,
      src.model,
      state,
      loadMaterialLibrary(args.workspaceDirs).presets
    );
    if (report.analyses) {
      if (!args.handoffAnalysis || !report.analyses.includes(args.handoffAnalysis)) {
        throw new Error(`The CAD source file holds several analyses: ${report.analyses.map((a) => `"${a}"`).join(", ")}. Ask the user which one to use and pass it as handoffAnalysis.`);
      }
      report = suggestionsOf(report, args.handoffAnalysis);
    }
    const res = applySuggestions(state, runtime.decl, report);
    state = res.state;
    appliedHandoff = {
      applied: res.applied,
      skipped: res.skipped,
      unusedRoles: report.unusedRoles,
    };
  }
  const caseDir = path.dirname(path.resolve(args.meshPath));
  // meshStem, not basename+extname: the latter yields `case.post` for a
  // `case.post.msh` source and the next join would double the suffix.
  const stem = meshStem(args.meshPath);
  // Shared with PtController.generate: an .mdpa source is referenced directly
  // unless the mesh-name adaptation renames a block, while any other source
  // is always converted to a `<stem>_case.mdpa` case mesh.
  const plan = planCaseMesh(runtime, src.model, state, stem, ext === ".mdpa");
  // Initial conditions sampled from a field live in the case mesh's NodalData
  // (roadmap item 58): resolve them before the mesh is written, so the written
  // `<stem>_case.mdpa` carries the sampled values and the source is never read
  // again at run time. The Assign processes for those assignments are omitted
  // by generateCase itself.
  const fieldResolved = await resolveFieldSources(caseDir, plan.caseModel, state, runtime.decl);
  const caseModel = fieldResolved.model;
  const caseStem = plan.caseStem;
  const written: string[] = [];
  if (plan.shouldWriteMesh) {
    const adaptedPath = path.join(caseDir, `${caseStem}.mdpa`);
    fs.writeFileSync(
      adaptedPath,
      writeMdpa(caseModel, { sourceText: ext === ".mdpa" ? src.sourceText : undefined })
    );
    invalidateCache(adaptedPath);
    written.push(adaptedPath);
  }
  // A coupled problemtype writes one sliced mesh per physics domain instead.
  const domainPaths: string[] = [];
  for (const dm of plan.domainMeshes) {
    const domainPath = path.join(caseDir, `${dm.stem}.mdpa`);
    fs.writeFileSync(domainPath, writeMdpa(dm.model));
    invalidateCache(domainPath);
    written.push(domainPath);
    domainPaths.push(domainPath);
  }
  // A problemtype whose solver reads several named mesh files (DEM,
  // roadmap item 69) writes its split slices the same way.
  for (const dm of plan.splitMeshes) {
    const splitPath = path.join(caseDir, `${dm.stem}.mdpa`);
    fs.writeFileSync(splitPath, writeMdpa(dm.model));
    invalidateCache(splitPath);
    written.push(splitPath);
    domainPaths.push(splitPath);
  }
  // Checked against the mesh this case will read, before the solver files are written.
  state = resolveStateRestart(caseDir, state, domainPaths[0] ?? path.join(caseDir, `${caseStem}.mdpa`));
  const monitors = readMonitors(args.meshPath).parsed.monitors;
  const out = await generateCase(runtime, caseModel, state, caseStem, { monitors });
  // Referenced files (custom .clu, item 69 tails) join the extra files
  // before the preparation record hashes them.
  materializeExtraFileRefs(out, caseDir);
  const handoff = readHandoff(args.meshPath);
  // The CAD export this mesh came from, when it left a handoff beside it:
  // identity only, so the chain stays checkable without a path in the record.
  // A manifest that records no source revision is not turned into a claim.
  const identity = handoff.manifest ? handoffIdentity(handoff.manifest) : undefined;
  const prepared = writePreparedCase({ directory: caseDir, sourcePath: args.meshPath, restart: restartIdentity(caseDir, state),
    solverMeshPath: domainPaths[0] ?? path.join(caseDir, `${caseStem}.mdpa`), runtime, state, generated: out,
    warnings: [...warnings, ...plan.warnings, ...fieldResolved.warnings], extraMeshPaths: domainPaths.slice(1), ...(args.run ? { run: args.run } : {}),
    ...(identity ? { handoff: identity } : {}),
    ...(fieldResolved.stats.length > 0 ? { fieldSources: fieldResolved.stats.map((s) => ({ file: s.file.split(/[\\/]/).pop() ?? s.file, revision: s.revision, field: s.sourceField, match: s.match, covered: s.covered, total: s.total })) } : {}) });
  written.push(...prepared.written);
  // Publish the physics-based size advice into the CAD handoff beside the
  // mesh (roadmap item 33 remainder); merged, never fabricated.
  const handoffRecommendedSize = out.recommendedSize
    ? {
        value: out.recommendedSize.firstCellHeight,
        rule: out.recommendedSize.rule,
        ...publishRecommendedSize(args.meshPath, { value: out.recommendedSize.firstCellHeight, rule: out.recommendedSize.rule }),
      }
    : undefined;
  if (handoffRecommendedSize?.published) written.push(args.meshPath + ".handoff.json");
  warnings.push(...plan.warnings, ...fieldResolved.warnings, ...out.warnings);
  return {
    written,
    problemtype: runtime.decl.id,
    primaryDocument: out.primaryDocumentName,
    driverScript: out.driverScriptName,
    domainSize: plan.domainSize,
    renames: plan.renames,
    ...(plan.splitMeshes.length > 0 ? { splitMeshes: plan.splitMeshes.map((m) => m.stem) } : {}),
    warnings,
    preparation: prepared.preparation,
    ...(fieldResolved.stats.length > 0 ? { fieldSources: fieldResolved.stats } : {}),
    ...(out.additionalSettings ? { additionalSettings: out.additionalSettings } : {}),
    ...(appliedHandoff ? { appliedHandoffSuggestions: appliedHandoff } : {}),
    ...(handoffRecommendedSize ? { handoffRecommendedSize } : {}),
  };
}

// --- material presets ---------------------------------------------------------

/**
 * The catalog: the shipped rows plus every workspace library file. Built-ins
 * first, so a user row that reuses a built-in id is the one the list reports
 * twice rather than silently shadowing it — `origin` and `file` say which is
 * which, and a case that copied a built-in keeps working either way.
 */
function loadMaterialLibrary(workspaceDirs?: string[]): MaterialLibrary {
  const user = discoverMaterialLibrary(workspaceDirs ?? [], DEFAULT_MATERIAL_LIBRARY_PATHS);
  return { presets: [...BUILTIN_PRESETS, ...user.presets], problems: user.problems };
}

const presetView = (p: MaterialPreset): Record<string, unknown> => ({
  id: p.id,
  name: p.name,
  origin: p.origin,
  laws: p.laws,
  values: p.values,
  ...(p.units ? { units: p.units } : {}),
  ...(p.reference ? { reference: p.reference } : {}),
  ...(p.version ? { version: p.version } : {}),
  source: p.source,
  ...(p.file ? { file: p.file } : {}),
});

export async function materialPresetList(args: {
  preset?: string;
  law?: string;
  workspaceDirs?: string[];
  outputPath?: string;
}): Promise<object> {
  const library = loadMaterialLibrary(args.workspaceDirs);
  const wanted = args.law === undefined
    ? library.presets
    : presetsForLaw(library.presets, args.law);
  const presets = args.preset === undefined
    ? wanted
    : wanted.filter((p) => p.id === args.preset || p.name === args.preset);
  if (args.preset !== undefined && presets.length === 0) {
    throw new Error(
      `No material preset "${args.preset}" in the library. ` +
        (args.law ? `None of them declares compatibility with law "${args.law}". ` : "") +
        `Call material_preset_list without arguments to see what there is.`
    );
  }
  if (args.outputPath !== undefined) {
    fs.writeFileSync(args.outputPath, serializePresetFile(presets));
  }
  return {
    count: presets.length,
    presets: presets.map(presetView),
    // A workspace file reusing a shipped id shows up twice here; applying it
    // takes the workspace file (see findPreset), and the two differ in `file`.
    ...(presets.length > 1
      ? { note: "More than one entry answers this id; a workspace file overrides the shipped row when applied." }
      : {}),
    problems: library.problems,
    ...(args.outputPath !== undefined ? { written: args.outputPath } : {}),
  };
}

export async function materialPresetImport(args: {
  path: string;
  workspaceDirs?: string[];
  /** Where the values come from, for a FreeCAD card that names none. */
  source?: string;
}): Promise<object> {
  const dirs = args.workspaceDirs ?? [];
  if (dirs.length === 0) {
    throw new Error(
      "`workspaceDirs` is required to import: presets are copied into the first listed folder's " +
        `${DEFAULT_MATERIAL_LIBRARY_PATHS[0]}/ so the sidebar picks them up. Read a file without ` +
        `installing it with material_preset_list(outputPath).`
    );
  }
  const imported = importPresetFile(args.path, dirs, DEFAULT_MATERIAL_LIBRARY_PATHS, args.source);
  const library = loadMaterialLibrary(dirs);
  return {
    written: imported.written,
    imported: imported.presets.map(presetView),
    warnings: imported.warnings,
    count: library.presets.length,
  };
}

/**
 * Fills one SubModelPart's material from a catalog row, or from explicit
 * values, and writes the case file. A preset is applied as a SNAPSHOT: the
 * resolved numbers and the row's provenance are copied into the case, so the
 * library can change afterwards without touching this case.
 */
export async function caseMaterialAssign(args: {
  meshPath: string;
  lawId: string;
  smpPath: string;
  preset?: string;
  values?: Record<string, number>;
  state?: unknown;
  casePath?: string;
  problemtype?: string;
  workspaceDirs?: string[];
}): Promise<object> {
  const read = readState(args);
  const problemtypeId = args.problemtype ?? read.state?.problemtypeId;
  if (!problemtypeId) {
    throw new Error(
      `No case state (${read.from}) and no \`problemtype\` given — a material needs the law it belongs to.`
    );
  }
  const runtime = await resolveRuntime(problemtypeId, args.workspaceDirs);
  const law = runtime.decl.materialLaws.find((l) => l.id === args.lawId);
  if (!law) {
    throw new Error(
      `Problemtype "${problemtypeId}" declares no material law "${args.lawId}". ` +
        `It has: ${runtime.decl.materialLaws.map((l) => l.id).join(", ") || "none"}.`
    );
  }
  const working: CaseState = read.state ?? defaultCaseState(runtime.decl);

  let values: Record<string, JsonValue> | undefined;
  let snapshot: MaterialPresetSnapshot | undefined;
  const conversions: { variable: string; from: string; to: string; factor: number }[] = [];
  const derived: { variable: string; formula: string; inputs: { id: string; value: number }[] }[] = [];
  let problems: string[] = [];

  if (args.preset !== undefined) {
    const library = loadMaterialLibrary(args.workspaceDirs);
    const preset = findPreset(library.presets, args.preset);
    if (!preset) {
      throw new Error(
        `No material preset "${args.preset}". Call material_preset_list to see the catalog.`
      );
    }
    // Applied on top of whatever the row already holds, so a kinematic-only
    // preset can use this material's density — and the row's own numbers are
    // preserved for every variable the preset says nothing about.
    const existing = working.materials.find((m) => m.smpPath === args.smpPath);
    const resolved = resolvePresetValues(law, preset, existing?.values ?? {});
    values = resolved.values;
    problems = resolved.problems;
    conversions.push(...resolved.conversions);
    derived.push(...resolved.derived);
    snapshot = snapshotOf(preset, resolved.values);
  } else if (args.values !== undefined) {
    values = { ...args.values };
  } else {
    throw new Error("Pass either `preset` (a catalog id) or `values` (explicit numbers).");
  }

  if (problems.length > 0) {
    throw new Error(`The preset does not fit this material:\n- ${problems.join("\n- ")}`);
  }
  const issues = validateMaterialAssignment(law, values ?? {}, snapshot);
  const fatal = issues.find((i) => i.severity === "error");
  if (fatal) throw new Error(`The material is not usable: ${fatal.message}.`);

  // One material per SubModelPart: Kratos assigns a property per part, so an
  // existing row for this part is replaced rather than duplicated.
  const material: MaterialAssignment = {
    smpPath: args.smpPath,
    lawId: law.id,
    values: values!,
    ...(snapshot ? { preset: snapshot } : {}),
  };
  const index = working.materials.findIndex((m) => m.smpPath === args.smpPath);
  if (index >= 0) working.materials.splice(index, 1, material);
  else working.materials.push(material);

  const casePath = caseFilePath(args.meshPath);
  fs.writeFileSync(casePath, serializeCase(working));
  return {
    casePath,
    source: read.from,
    law: { id: law.id, name: law.name },
    smpPath: args.smpPath,
    values: material.values,
    ...(snapshot ? { preset: snapshot } : {}),
    ...(conversions.length > 0 ? { conversions } : {}),
    ...(derived.length > 0 ? { derived } : {}),
    warnings: [...read.warnings, ...issues.map((i) => i.message)],
    state: working,
  };
}

// --- problem archives ---------------------------------------------------------

/** The default wait budget, in seconds — see caseRun. */
const RUN_WAIT_DEFAULT_S = 10;
const RUN_WAIT_MAX_S = 600;

const isSafeIdentity = (value: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

/**
 * The run identity a tool addresses, before the directory is decided: an
 * explicit runDirectory, or just the identity from which `isolate:true`
 * plans one.
 */
function resolveOwnedIdentity(args: { requestId?: string; ownerId?: string; runDirectory?: string }): { requestId: string; ownerId: string; runDirectory?: string } | undefined {
  if (args.requestId === undefined && args.ownerId === undefined && args.runDirectory === undefined) return undefined;
  if (typeof args.requestId !== "string" || !isSafeIdentity(args.requestId) ||
      typeof args.ownerId !== "string" || !isSafeIdentity(args.ownerId)) {
    throw new Error("Queue-managed execution requires safe requestId and ownerId values.");
  }
  if (args.runDirectory === undefined) return { requestId: args.requestId, ownerId: args.ownerId };
  if (!args.runDirectory.trim()) throw new Error("runDirectory must be a non-empty path.");
  return { requestId: args.requestId, ownerId: args.ownerId, runDirectory: path.resolve(args.runDirectory) };
}

function validateOwnedArgs(args: { requestId?: string; ownerId?: string; runDirectory?: string }, plannedRunDirectory?: string): OwnedRun | undefined {
  const resolved = resolveOwnedIdentity(args);
  if (!resolved) return undefined;
  const runDirectory = resolved.runDirectory ?? plannedRunDirectory;
  if (!runDirectory) throw new Error("Queue-managed execution requires a runDirectory (or isolate:true to plan one).");
  return { requestId: resolved.requestId, ownerId: resolved.ownerId, runDirectory };
}

/**
 * Runs this server started whose end is not on disk yet, by run id. Their
 * process can be gone a moment before its exit is handled, and until then the
 * record still says "running": that is not an orphaned run.
 */
const endingRuns = new Map<string, Promise<unknown>>();

/** Waits for the record of a run whose process has just ended. */
async function awaitRunRecord(sidecarPath: string): Promise<void> {
  let text: string;
  try {
    text = fs.readFileSync(sidecarPath, "utf8");
  } catch {
    return;
  }
  const { sidecar } = parseRunJson(text);
  if (!sidecar || sidecar.endedAt !== undefined || sidecar.pid === undefined || isPidAlive(sidecar.pid)) return;
  await endingRuns.get(sidecar.runId);
}

/** Reads the sidecar and reconciles it, the same way case_status does. */
function readRun(meshPath: string): {
  path: string;
  sidecar?: ReturnType<typeof parseRunJson>["sidecar"];
  status?: string;
  alive?: boolean;
} {
  const p = runFilePath(meshPath);
  let text: string;
  try {
    text = fs.readFileSync(p, "utf8");
  } catch {
    return { path: p };
  }
  const { sidecar } = parseRunJson(text);
  if (!sidecar) return { path: p };
  const alive = sidecar.pid !== undefined ? isPidAlive(sidecar.pid) : undefined;
  const startTicks = alive && sidecar.pid !== undefined ? processStartTicks(sidecar.pid) : undefined;
  return { path: p, sidecar, status: reconcileStatus(sidecar, alive, startTicks).status, ...(alive !== undefined ? { alive } : {}) };
}

function writeRun(meshPath: string, record: RunRecord, logFile?: string): void {
  try {
    fs.writeFileSync(runFilePath(meshPath), serializeRun(sidecarFromRecord(record, "mcp", logFile)));
  } catch {
    // A read-only folder must not break a run that already started.
  }
}

/**
 * One guard evaluation over the evidence on disk (roadmap item 104): the
 * convergence tail plus, when the plateau guard is armed, the saved monitors'
 * latest values. Best-effort per tick — missing evidence vetoes its own guard
 * (a monitor that cannot be read is never read as settled) but never the
 * others, and never throws.
 */
async function checkRunGuards(
  abs: string,
  caseDir: string,
  record: RunRecord
): Promise<{ fired: GuardId; message: string } | undefined> {
  if (!record.guards) return undefined;
  let monitorSeries: (number | null)[][] = [];
  const plateau = record.guards.plateau;
  if (plateau) {
    try {
      const defs = readMonitors(abs).parsed.monitors;
      if (defs.length > 0) {
        const evaluation = await evaluateMonitors(abs, defs);
        if (evaluation.available) {
          monitorSeries = plateauSeriesFromMonitorResults(evaluation.results, plateau.windowFrames);
        }
      }
    } catch {
      // No monitor evidence this tick; the plateau guard stays quiet.
    }
  }
  const { fired, message } = evaluateGuards(record.guards, {
    nowMs: Date.now(),
    startedAtMs: record.startedAt,
    residuals: readResidualSeries(caseDir),
    monitorSeries,
  });
  return fired && message ? { fired, message } : undefined;
}

/**
 * Start a Kratos solve for a mesh.
 *
 * **The server never OWNS the run.** Its stdout is the JSON-RPC transport and
 * it exits with its stdio client, so the child is always spawned detached, with
 * both streams appended to `<stem>.kratosrun.log` and unref'd — it survives the
 * server by construction, and its output is never lost. Only the WAITING
 * varies, via `waitSeconds`.
 *
 * `waitSeconds` is one knob rather than a `wait` flag plus a timeout, because
 * two knobs for one dimension interact undefinably (what would
 * `wait:false, timeout:60` mean?). `0` returns immediately.
 *
 * The budget is small (10 s) on purpose. There is no server-side timeout
 * anywhere, so the only limit is the CLIENT's request timeout — a number this
 * process does not control and cannot observe. A budget tuned to the typical
 * 60 s default would still blow a client configured at 30 s, and would do it
 * while believing itself safe. Ten seconds separates "trivial case, already
 * finished" from "this is a real solve" and costs nothing, because expiry is
 * not a failure: it returns an ordinary `running` blob naming the pid and the
 * log, and the run continues. An agent that wants to block longer says so
 * explicitly and thereby owns its own client's timeout.
 */
export async function caseRun(args: {
  threads?: number;
  meshPath: string;
  python?: string;
  installPath?: string;
  extraEnv?: Record<string, string>;
  scriptName?: string;
  waitSeconds?: number;
  generate?: boolean;
  force?: boolean;
  problemtype?: string;
  casePath?: string;
  workspaceDirs?: string[];
  /** Stable identity for resumable queue dispatch. Requires ownerId + runDirectory. */
  requestId?: string;
  /** Caller identity required to inspect or cancel this queue-owned request. */
  ownerId?: string;
  /** Fresh per-run output directory; source mesh and case state are snapshotted into it. */
  runDirectory?: string;
  /** Optional study label recorded in the preparation manifest (isolated runs only). */
  studyId?: string;
  /** Request ID of an earlier run these settings were cloned from; a label, recorded in the manifest. */
  clonedFrom?: string;
  /**
   * Plan a FRESH run workspace from this request's identity instead of naming
   * one: `<case folder>/runs/<stem>-<requestId>`. Requires requestId + ownerId;
   * pass it when the caller wants per-run directories without choosing paths.
   */
  isolate?: boolean;
  /** Optional automatic stops (roadmap item 104); persisted so any adopting window enforces them. */
  guards?: unknown;
}): Promise<object> {
  solverArgv(args.python ?? "python", args.scriptName ?? "MainKratos.py", args.threads);
  if (args.isolate === true) {
    if (args.runDirectory !== undefined) {
      throw new Error("Pass either runDirectory or isolate:true, not both: isolate plans the directory from the request identity.");
    }
    if (typeof args.requestId !== "string" || !isSafeIdentity(args.requestId)) {
      throw new Error("isolate:true names the workspace from requestId; pass a safe requestId (letters, digits, . _ -, at most 128, usable as a folder name).");
    }
  }
  const sourceAbs = path.resolve(args.meshPath);
  const owned = validateOwnedArgs(
    args,
    args.isolate === true
      ? path.resolve(planRunWorkspace({ caseDir: path.dirname(sourceAbs), stem: meshStem(sourceAbs), runId: args.requestId as string }))
      : undefined
  );
  if ((args.studyId !== undefined || args.clonedFrom !== undefined) && !owned) {
    throw new Error("studyId and clonedFrom describe an isolated run; they require requestId, ownerId and runDirectory (or isolate:true).");
  }
  for (const [name, value] of [["studyId", args.studyId], ["clonedFrom", args.clonedFrom]] as const) {
    if (value !== undefined && !isRunIdentity(value)) throw new Error(`${name} must be a short identifier (letters, digits, . _ : -).`);
  }
  let abs = sourceAbs;
  let casePath = args.casePath;
  const runExt = meshExtname(abs);
  if (runExt !== ".mdpa" && !SUPPORTED_MESH_EXTENSIONS.includes(runExt)) {
    throw new Error(
      `Unsupported mesh format "${runExt}". Supported: .mdpa, ${SUPPORTED_MESH_EXTENSIONS.join(", ")}`
    );
  }
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const warnings: string[] = [];

  if (owned) {
    const existingRequest = readExecution(owned.runDirectory);
    if (existingRequest) {
      if (existingRequest.requestId !== owned.requestId || existingRequest.ownerId !== owned.ownerId) {
        throw new Error("This run directory already belongs to a different request or owner.");
      }
      // Stable request IDs are idempotency keys. A retry observes the recorded
      // request and never launches a second solver, even after a lost reply.
      return caseStatus({ requestId: owned.requestId, ownerId: owned.ownerId, runDirectory: owned.runDirectory });
    }
    if (fs.existsSync(executionFilePath(owned.runDirectory))) {
      throw new Error("The existing execution receipt is unreadable; refusing to risk a duplicate solver launch.");
    }
    if (fs.existsSync(owned.runDirectory) && fs.readdirSync(owned.runDirectory).length > 0) {
      throw new Error("Queue-managed runDirectory must be fresh and empty.");
    }
    fs.mkdirSync(owned.runDirectory, { recursive: true });
    const snapshottedMesh = path.join(owned.runDirectory, path.basename(sourceAbs));
    const initial: ExecutionReceipt = {
      version: 1, requestId: owned.requestId, ownerId: owned.ownerId, state: "dispatching",
      runDirectory: owned.runDirectory, meshPath: snapshottedMesh,
      createdAt: Date.now(), updatedAt: Date.now(), artifacts: [],
      ...(args.threads !== undefined ? { resources: { requestedThreads: args.threads } } : {}),
    };
    // This atomic record is the dispatch intent. If the process dies after
    // this point, lookup reports uncertainty and callers must not resubmit.
    writeExecution(initial);
    try {
      const sourceCase = args.casePath ? path.resolve(args.casePath) : caseFilePath(sourceAbs);
      // The one shared snapshot: the extension's isolated Run copies the same
      // way, so both producers agree on what a run workspace contains.
      const snapshot = snapshotRunInputs({
        sourceMesh: sourceAbs,
        runDirectory: owned.runDirectory,
        casePath: sourceCase,
        ...(args.generate === false ? { scriptName: args.scriptName ?? generatedDriverScript(path.dirname(sourceAbs)) } : {}),
      });
      abs = snapshot.meshPath;
      casePath = snapshot.casePath;
      updateExecution(owned, { meshPath: abs, artifacts: await collectExecutionArtifacts(initial) });
    } catch (error) {
      updateExecution(owned, { state: "failed", message: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  // BEFORE generating, not after: generating rewrites ProjectParameters.json
  // underneath whatever is already reading it.
  const existing = readRun(abs);
  if (existing.sidecar && existing.status === "detached") {
    const pid = existing.sidecar.pid;
    if (!args.force) {
      throw new Error(
        `A run for this mesh may still be active (pid ${pid ?? "?"}, started by ` +
          `${existing.sidecar.launchedBy}). Stop it with case_stop, or pass force:true to ` +
          `start another anyway — which replaces its status record.`
      );
    }
    warnings.push(
      `Started while a previous run (pid ${pid ?? "?"}, ${existing.sidecar.launchedBy}) may still ` +
        `be active; its status record has been replaced.`
    );
  }

  const caseDir = path.dirname(abs);
  const stem = meshStem(abs);

  // A DIFFERENT case in the same folder shares ProjectParameters.json and
  // vtk_output/ (output_path is hardcoded by design). A warning, not a refusal
  // — the same severity the extension chose for this case.
  try {
    for (const name of fs.readdirSync(caseDir)) {
      if (!name.endsWith(".kratosrun.json") || name === path.basename(runFilePath(abs))) continue;
      const { sidecar } = parseRunJson(fs.readFileSync(path.join(caseDir, name), "utf8"));
      if (!sidecar?.pid || !isPidAlive(sidecar.pid)) continue;
      warnings.push(
        `"${sidecar.stem}" may also be running in this folder (pid ${sidecar.pid}); both cases ` +
          `share ProjectParameters.json, MainKratos.py and vtk_output/.`
      );
    }
  } catch {
    /* unreadable dir — the spawn will report it */
  }

  // Generate first by default, exactly as the sidebar's Run does. Skipping it
  // is the more surprising default: a stale ProjectParameters.json solves the
  // WRONG problem silently, where a missing MainKratos.py at least fails loudly.
  let generated: object | undefined;
  if (args.generate !== false) {
    generated = await caseGenerate({
      meshPath: abs,
      ...(args.problemtype !== undefined ? { problemtype: args.problemtype } : {}),
      ...(casePath !== undefined ? { casePath } : {}),
      ...(args.workspaceDirs !== undefined ? { workspaceDirs: args.workspaceDirs } : {}),
      ...(owned ? { run: { runId: owned.requestId, ...(args.studyId ? { studyId: args.studyId } : {}), ...(args.clonedFrom ? { clonedFrom: args.clonedFrom } : {}) } } : {}),
    });
  }

  const outputs = discoverOutputs(caseDir);
  if (owned && outputs.unsafe.length) {
    updateExecution(owned, { state: "failed", message: outputs.findings.join(" ") });
    throw new Error('Output paths must stay inside the isolated run workspace.');
  }
  const script = args.scriptName ?? generatedDriverScript(caseDir);
  if (!fs.existsSync(path.join(caseDir, script))) {
    throw new Error(
      `${script} is not in ${caseDir}. Run case_generate first, or pass generate:true (the default).`
    );
  }

  const python = args.python || defaultPythonPath(process.platform);
  let installPath = args.installPath ?? "";
  if (installPath) {
    const resolution = resolveKratosInstall(installPath, fs.existsSync, process.platform);
    if (resolution.root) installPath = resolution.root;
    else if (resolution.problem) warnings.push(resolution.problem);
  }
  const envDelta = computeKratosEnv({
    platform: process.platform,
    installPath,
    extraEnv: args.extraEnv ?? {},
    base: process.env as Record<string, string>,
  });

  // The Kratos applications the case needs, recorded at generation. A probe
  // that cannot answer lets the launch proceed to the driver's own check.
  const applications = preparedApplications(caseDir);
  const pythonModules = preparedPythonModules(caseDir);
  if (applications || pythonModules) {
    const probe = await probeKratosApplications({ python, envDelta, applications: applications ?? [], modules: pythonModules ?? [], cwd: caseDir });
    if (probe.missing.length > 0) {
      const message = describeMissingApplications(probe.missing);
      if (owned) updateExecution(owned, { state: "failed", message });
      throw new Error(message);
    }
    if (probe.unavailable) warnings.push(`The Kratos application check could not run (${probe.unavailable}); the driver checks them itself.`);
  }

  const logFile = runLogPath(abs);
  const argv = solverArgv(python, script, args.threads);
  const record: RunRecord = {
    id: `mcp-${randomUUID()}`,
    caseKey: caseKeyFor(owned ? sourceAbs : abs, process.platform),
    meshFsPath: abs,
    // The source case's identity survives the snapshot: readers after a reload
    // resolve the run through these, never by matching file names. The owning
    // request/owner ride along so the receipt can be verified and settled.
    ...(owned
      ? {
          runDirectory: owned.runDirectory,
          sourceMeshFsPath: sourceAbs,
          requestId: owned.requestId,
          ownerId: owned.ownerId,
        }
      : {}),
    caseDir,
    stem,
    argv,
    launchMode: "output",
    startedAt: Date.now(),
    status: "starting",
  };

  // Guards are refused by name when malformed, never silently armed.
  if (args.guards !== undefined) {
    const parsed = validateGuardInput(args.guards);
    if (parsed) record.guards = parsed;
  }

  // The cooperative stop: wired only when the generated script honours it, and
  // recorded in the sidecar so a later `case_stop` — possibly from another
  // server process — knows the first rung can work.
  const prepared = prepareStopSentinel({ meshFsPath: abs, caseDir, scriptName: script, runId: record.id });
  if (prepared) record.stopSentinel = prepared.file;

  // Persist the run identity before creating the child. A crash before spawn
  // acknowledgement is therefore observable as an unresolved request.
  writeRun(abs, record, logFile);
  const handle = spawnRun({
    argv,
    cwd: caseDir,
    envDelta: { ...envDelta, ...(prepared?.env ?? {}) },
    detached: true,
    unref: true,
    logFile,
  });
  record.pid = handle.pid;
  record.status = "running";
  writeRun(abs, record, logFile);
  if (owned) {
    const current = readExecution(owned.runDirectory);
    if (current) executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(current, generated));
  }

  // Kept alive on EVERY path, including waitSeconds:0. While this server lives
  // it is the only thing that can record how the run ended; once it exits,
  // nothing can, and case_status correctly reports `orphaned` instead of
  // inventing an exit code.
  const settled = handle.exited.then(async (exit) => {
    record.endedAt = Date.now();
    record.exitCode = exit.exitCode;
    record.signal = exit.signal;
    if (exit.reason === "spawn-error") {
      record.status = "failed";
      record.message = `Could not start ${argv[0]}: ${exit.message ?? "unknown error"}`;
    } else if (record.stopRequested || readRun(abs).sidecar?.stopRequested === true) {
      record.status = "cancelled";
      // `case_stop` may have recorded its rung before the exit; if it has not
      // yet, it patches the record afterwards (see caseStop). The guard may
      // likewise have been latched by another process (the extension window),
      // so both are read off disk, not just memory.
      const latched = readRun(abs).sidecar;
      record.stopRung = latched?.stopRung;
      record.stopGuard = record.stopGuard ?? latched?.stopGuard;
      record.message = record.stopGuard
        ? `${stopMessage(record.stopRung)} ${guardStopSentence(record.stopGuard)}`
        : stopMessage(record.stopRung);
    } else if (exit.exitCode === 0) {
      record.status = "finished";
    } else {
      record.status = "failed";
      record.message = exit.signal
        ? `Ended on signal ${exit.signal}.`
        : `Exited with code ${exit.exitCode}.`;
    }
    prepared?.remove();
    writeRun(abs, record, logFile);
    if (owned) {
      const receipt = readExecution(owned.runDirectory);
      if (receipt) executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(receipt, generated));
    }
    return exit;
  });
  // A failure to record the end leaves the run orphaned, which is then the truth.
  const recorded = settled.catch(() => undefined).finally(() => endingRuns.delete(record.id));
  endingRuns.set(record.id, recorded);

  let budget = args.waitSeconds ?? RUN_WAIT_DEFAULT_S;
  if (!Number.isFinite(budget) || budget < 0) budget = RUN_WAIT_DEFAULT_S;
  if (budget > RUN_WAIT_MAX_S) {
    warnings.push(`waitSeconds clamped from ${args.waitSeconds} to ${RUN_WAIT_MAX_S}.`);
    budget = RUN_WAIT_MAX_S;
  }

  if (budget > 0) {
    const deadline = Date.now() + budget * 1000;
    for (;;) {
      const remainMs = deadline - Date.now();
      if (remainMs <= 0) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const expired = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), Math.min(GUARD_TICK_MS, remainMs));
      });
      const outcome = await Promise.race([settled, expired]);
      // Both branches must clear it, or the timer holds the loop open.
      if (timer) clearTimeout(timer);
      if (outcome !== "timeout") {
        return {
          ...runReply(abs, record, logFile, warnings, generated),
          exitCode: record.exitCode ?? null,
          ...(owned && readExecution(owned.runDirectory) ? { executionReceipt: executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(readExecution(owned.runDirectory)!, generated)) } : {}),
        };
      }
      // While this server lives it is the only thing that can record how the
      // run ended, so an armed guard is enforced here too (roadmap item 104).
      // After this process exits the persisted guards fall to any adopting
      // extension window.
      if (record.guards && record.status === "running" && !record.stopRequested) {
        const guardStop = await checkRunGuards(abs, caseDir, record);
        // The run may have ended while the evidence was gathered: re-verify
        // before touching a pid that is no longer verifiably ours.
        const cur = readRun(abs);
        if (
          guardStop &&
          record.status === "running" &&
          cur.sidecar?.runId === record.id &&
          cur.sidecar?.endedAt === undefined
        ) {
          // Latch on disk BEFORE signalling, so the exit handler classifies
          // the deliberate stop as cancelled rather than failed.
          record.stopRequested = true;
          record.stopGuard = guardStop.fired;
          record.message = guardStop.message;
          writeRun(abs, record, logFile);
          const stopFile = record.stopSentinel;
          if (stopFile) {
            try {
              writeStopFile(stopFile, record.id);
            } catch {
              warnings.push("The stop file could not be written; falling through to the signal ladder.");
            }
          }
          const rung = stopRungFromOutcome(
            await stopPid(record.pid!, {
              ...(stopFile ? { sentinel: { write: () => writeStopFile(stopFile, record.id) } } : {}),
            })
          );
          if (stopFile) removeStopFile(stopFile);
          record.status = "cancelled";
          record.stopRung = rung;
          record.endedAt = Date.now();
          record.message = `${stopMessage(rung)} ${guardStopSentence(guardStop.fired)}`;
          writeRun(abs, record, logFile);
          if (owned) {
            const receipt = readExecution(owned.runDirectory);
            if (receipt) executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(receipt, generated));
          }
          return {
            ...runReply(abs, record, logFile, warnings, generated),
            stopped: true,
            outcome: rung,
            status: "cancelled",
            ...(owned && readExecution(owned.runDirectory) ? { executionReceipt: executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(readExecution(owned.runDirectory)!, generated)) } : {}),
          };
        }
      }
    }
    warnings.push(
      `Still running after ${budget}s — this is not a failure. Poll case_status, or read ${logFile}.`
    );
  }

  // No exitCode on this path, deliberately: its ABSENCE is what tells an agent
  // the run has not ended.
  return {
    ...runReply(abs, record, logFile, warnings, generated),
    ...(owned && readExecution(owned.runDirectory) ? { executionReceipt: executionReceiptForRun(owned, abs, record.status, record.id, await collectExecutionArtifacts(readExecution(owned.runDirectory)!, generated)) } : {}),
  };
}

/** The shape both waiting paths return, overlapping case_status's key names. */
function runReply(
  meshPath: string,
  record: RunRecord,
  logFile: string,
  warnings: string[],
  generated?: object
): Record<string, unknown> {
  return {
    meshPath,
    status: record.status,
    ...(record.message ? { message: record.message } : {}),
    runId: record.id,
    launchedBy: "mcp",
    command: record.argv,
    startedAt: record.startedAt,
    ...(record.endedAt !== undefined ? { endedAt: record.endedAt } : {}),
    ...(record.pid !== undefined ? { pid: record.pid } : {}),
    ...(record.guards ? { guards: record.guards } : {}),
    ...(record.stopGuard ? { stopGuard: record.stopGuard } : {}),
    logFile,
    sidecar: runFilePath(meshPath),
    ...(generated ? { generated } : {}),
    warnings,
  };
}

/**
 * Stop the latest run for a mesh.
 *
 * Signals a pid read off a FILE, which is the one thing in this server that can
 * affect a process it did not create. `isPidAlive` is a maybe, not a yes — pids
 * are reused — so the guards matter: a run with an `endedAt` is never signalled,
 * and the sidecar must still name the same `runId` it named a moment ago.
 *
 * The latch is written BEFORE the signal, and to disk, because the process that
 * owns the handle is the one that writes the terminal record and it is usually
 * not this one.
 */
export async function caseStop(args: { meshPath?: string; requestId?: string; ownerId?: string; runDirectory?: string }): Promise<object> {
  const owned = validateOwnedArgs(args);
  let request: ExecutionReceipt | undefined;
  let abs: string;
  if (owned) {
    request = readExecution(owned.runDirectory);
    if (!request) throw new Error("No durable request receipt exists for that requestId and ownerId.");
    if (request.requestId !== owned.requestId || request.ownerId !== owned.ownerId) throw new Error("Request ownership mismatch; cancellation was refused.");
    abs = request.meshPath;
    if (args.meshPath && path.resolve(args.meshPath) !== abs) throw new Error("meshPath does not belong to this request.");
  } else {
    if (!args.meshPath) throw new Error("meshPath or a complete requestId/ownerId/runDirectory identity is required.");
    abs = path.resolve(args.meshPath);
  }
  await awaitRunRecord(runFilePath(abs));
  if (!fs.existsSync(abs)) {
    if (owned && request) return { stopped: false, status: request.state, message: "The request has no attached run process to cancel.", executionReceipt: request };
    throw new Error(`File not found: ${abs}`);
  }
  const warnings: string[] = [];
  const current = readRun(abs);
  if (!current.sidecar) {
    return { meshPath: abs, stopped: false, status: request?.state ?? "none", message: "No run process has been recorded for this request.", sidecar: current.path, ...(request ? { executionReceipt: request } : {}) };
  }
  const sidecar = current.sidecar;
  if (owned && (sidecar.requestId !== owned.requestId || sidecar.ownerId !== owned.ownerId)) {
    throw new Error("The recorded process does not belong to this request owner; cancellation was refused.");
  }
  if (sidecar.endedAt !== undefined || current.status !== "detached") {
    const receipt = owned ? executionReceiptForRun(owned, abs, current.status ?? sidecar.status, sidecar.runId, await collectExecutionArtifacts(request!, undefined, request!.artifacts)) : undefined;
    return {
      meshPath: abs,
      stopped: false,
      status: current.status,
      message: "That run has already ended; nothing was signalled.",
      runId: sidecar.runId,
      sidecar: current.path,
      ...(receipt ? { executionReceipt: receipt } : {}),
    };
  }
  if (sidecar.pid === undefined) {
    return { meshPath: abs, stopped: false, status: current.status, message: "No pid was recorded, so there is nothing to signal.", runId: sidecar.runId, sidecar: current.path };
  }
  if (sidecar.launchedBy === "extension") {
    warnings.push(
      "This run was started in the editor, which owns its process handle and writes the final " +
        "status. Stopping from here may still be recorded as failed — use the Stop button in the " +
        "Kratos Runs view for the correct label."
    );
  }
  const stopFile = sidecar.stopSentinel;
  if (sidecar.selfReported === true) {
    // A driver-maintained terminal run: this host owns no handle and must not
    // signal a pid it did not start, so only the cooperative rung is offered.
    try {
      fs.writeFileSync(current.path, serializeRun({ ...sidecar, stopRequested: true }));
    } catch {
      warnings.push("Could not record the stop request; the run may be reported as failed rather than cancelled.");
    }
    if (!stopFile) {
      return {
        meshPath: abs,
        stopped: false,
        status: current.status,
        message: "This terminal run's script does not honour the cooperative stop file, so it cannot be stopped from here. Stop it in its own terminal.",
        runId: sidecar.runId,
        sidecar: current.path,
        warnings,
        ...(request ? { executionReceipt: request } : {}),
      };
    }
    try {
      writeStopFile(stopFile, sidecar.runId);
      return {
        meshPath: abs,
        stopped: true,
        outcome: "sentinel",
        status: "cancelled",
        runId: sidecar.runId,
        sidecar: current.path,
        warnings,
        ...(request ? { executionReceipt: request } : {}),
      };
    } catch {
      return {
        meshPath: abs,
        stopped: false,
        status: current.status,
        message: "The stop file could not be written, so nothing was asked to stop.",
        runId: sidecar.runId,
        sidecar: current.path,
        warnings,
        ...(request ? { executionReceipt: request } : {}),
      };
    }
  }
  if (process.platform === "win32" && !stopFile) {
    warnings.push(
      "On Windows signals are not real and this run's script does not honour the cooperative stop file " +
        "(it was generated before that existed — regenerate the case), so this terminates immediately."
    );
  }

  // Latch first, on disk, so whoever writes the terminal record can tell a
  // deliberate stop from a crash.
  try {
    fs.writeFileSync(current.path, serializeRun({ ...sidecar, stopRequested: true }));
  } catch {
    warnings.push("Could not record the stop request; the run may be reported as failed rather than cancelled.");
  }

  const outcome = await stopPid(sidecar.pid, {
    ...(stopFile ? { sentinel: { write: () => writeStopFile(stopFile, sidecar.runId) } } : {}),
  });
  const rung = stopRungFromOutcome(outcome);
  // The ladder is over, so the request has served its purpose. Removing it here,
  // rather than only in the run's exit handler, makes the cleanup deterministic.
  if (stopFile) removeStopFile(stopFile);

  // Re-read: the run may have ended on its own while the ladder ran, in which
  // case the owner has already written a terminal record and a blind write here
  // would resurrect a stale `running`.
  const after = readRun(abs);
  const stillOurs = after.sidecar?.runId === sidecar.runId;
  let finalized = false;
  if (stillOurs && after.sidecar?.endedAt === undefined) {
    try {
      fs.writeFileSync(
        current.path,
        serializeRun({
          ...after.sidecar!,
          status: "cancelled",
          endedAt: Date.now(),
          ...(rung ? { stopRung: rung } : {}),
          message: stopMessage(rung),
        })
      );
      finalized = true;
    } catch {
      warnings.push("Could not update the status record.");
    }
  } else if (stillOurs && rung && after.sidecar?.status === "cancelled" && !after.sidecar.stopRung) {
    // The owner wrote the terminal record the moment the process exited, before
    // this ladder returned, so it could not know which rung did it.
    try {
      fs.writeFileSync(
        current.path,
        serializeRun({ ...after.sidecar, stopRung: rung, message: stopMessage(rung) })
      );
    } catch {
      warnings.push("Could not record which rung stopped the run.");
    }
  }

  // `after` predates the write above, so it still shows the run as running. On
  // Windows a terminated process can read as gone before its owner has recorded
  // the exit, which turns that stale record into `orphaned`, then `uncertain`.
  // When this call wrote the terminal record, the receipt reports what it wrote.
  const endedByThisStop = finalized && outcome !== "alive";
  const receipt = owned ? executionReceiptForRun(owned, abs, endedByThisStop ? "cancelled" : (after.status ?? (outcome === "alive" ? "detached" : "cancelled")), sidecar.runId, await collectExecutionArtifacts(request!, undefined, request!.artifacts)) : undefined;

  return {
    meshPath: abs,
    stopped: outcome !== "alive",
    outcome,
    ...(rung ? { stopRung: rung } : {}),
    status: outcome === "alive" ? after.status : "cancelled",
    runId: sidecar.runId,
    pid: sidecar.pid,
    sidecar: current.path,
    warnings,
    ...(receipt ? { executionReceipt: receipt } : {}),
  };
}

/**
 * The status of the latest Kratos run for a mesh.
 *
 * The MCP server cannot own a run — its stdout IS the JSON-RPC transport and it
 * dies with its stdio client — so the extension and this tool agree through the
 * `<stem>.kratosrun.json` sidecar instead, exactly as they already agree about
 * a case through `<stem>.kratoscase.json`.
 *
 * It reconciles rather than repeats: a record still marked running whose pid is
 * gone reports `orphaned`, and one whose pid is alive reports `detached`, never
 * `running` — pids are reused, so liveness is a maybe. Progress comes from
 * `vtk_output/` through the same `latestResultFile` the extension uses, so both
 * sides answer "how far along is it" identically.
 */
export async function caseStatus(args: { meshPath?: string; requestId?: string; ownerId?: string; runDirectory?: string }): Promise<object> {
  const owned = validateOwnedArgs(args);
  let request: ExecutionReceipt | undefined;
  let abs: string;
  if (owned) {
    request = readExecution(owned.runDirectory);
    if (!request) throw new Error("No durable request receipt exists for that requestId and ownerId.");
    if (request.requestId !== owned.requestId || request.ownerId !== owned.ownerId) throw new Error("Request ownership mismatch.");
    abs = request.meshPath;
    if (args.meshPath && path.resolve(args.meshPath) !== abs) throw new Error("meshPath does not belong to this request.");
  } else {
    if (!args.meshPath) throw new Error("meshPath or a complete requestId/ownerId/runDirectory identity is required.");
    abs = path.resolve(args.meshPath);
  }
  if (!fs.existsSync(abs)) {
    if (owned && request) return { status: request.state, requestId: owned.requestId, ownerId: owned.ownerId, executionReceipt: request };
    throw new Error(`File not found: ${abs}`);
  }
  const sidecarPath = runFilePath(abs);
  await awaitRunRecord(sidecarPath);

  const discovered = discoverOutputs(path.dirname(abs));
  const latestFile = discovered.results[0];
  const latest = latestResultFile(discovered.results.map(file => path.basename(file)));
  const output = { directory: latestFile ? path.dirname(latestFile) : path.dirname(abs), fileCount: discovered.results.length,
    latestFile: latestFile ? path.basename(latestFile) : undefined, latestStep: latest?.step,
    steps: latest?.group.steps.length ?? discovered.results.length, ...discovered };

  let text: string;
  try {
    text = fs.readFileSync(sidecarPath, "utf8");
  } catch {
    const receipt = owned && request ? updateExecution(owned, { state: request.state === "dispatching" ? "uncertain" : request.state }) : undefined;
    return {
      meshPath: abs,
      status: "none",
      message: "No run has been recorded for this mesh.",
      sidecar: sidecarPath,
      output,
      ...(() => {
        const optimization = briefOptimization(path.dirname(abs));
        const rom = briefRom(path.dirname(abs));
        return { ...(optimization ? { optimization } : {}), ...(rom ? { rom } : {}) };
      })(),
      ...(receipt ? { executionReceipt: receipt } : request ? { executionReceipt: request } : {}),
    };
  }
  const { sidecar, warnings } = parseRunJson(text);
  if (!sidecar) {
    const receipt = owned && request ? updateExecution(owned, { state: "uncertain", message: warnings.join(" ") }) : undefined;
    return { meshPath: abs, status: "unknown", warnings, sidecar: sidecarPath, output, ...(receipt ? { executionReceipt: receipt } : request ? { executionReceipt: request } : {}) };
  }
  if (owned && (sidecar.requestId !== owned.requestId || sidecar.ownerId !== owned.ownerId)) {
    throw new Error("The run sidecar does not match the requested owner identity.");
  }
  const alive = sidecar.pid !== undefined ? isPidAlive(sidecar.pid) : undefined;
  const startTicks = alive && sidecar.pid !== undefined ? processStartTicks(sidecar.pid) : undefined;
  const { status, message } = reconcileStatus(sidecar, alive, startTicks);
  const receipt = owned ? executionReceiptForRun(owned, abs, status, sidecar.runId, await collectExecutionArtifacts(request!, undefined, request!.artifacts)) : undefined;
  const convergenceRead = readConvergence(path.dirname(abs));
  const convergence = convergenceRead.parsed ? briefConvergence(convergenceRead.parsed, status) : undefined;
  const optimization = briefOptimization(path.dirname(abs), status);
  const rom = briefRom(path.dirname(abs));
  const restartedFrom = preparedRestart(path.dirname(abs));
  const values = preparedValues(path.dirname(abs));
  const stability = readAnalysisResults(path.dirname(abs));
  const loadShare = values && convergenceRead.parsed ? loadShareReached(values, convergenceRead.parsed.steps) : undefined;
  return {
    meshPath: abs,
    status,
    ...(restartedFrom ? { restartedFrom } : {}),
    ...(convergence ? { convergence } : {}),
    ...(loadShare !== undefined ? { loadShare } : {}),
    ...(stability ?? {}),
    ...(optimization ? { optimization } : {}),
    ...(rom ? { rom } : {}),
    ...(sidecar.resultExport ? { resultExport: sidecar.resultExport } : {}),
    ...(sidecar.guards ? { guards: sidecar.guards } : {}),
    ...(sidecar.stopGuard ? { stopGuard: sidecar.stopGuard } : {}),
    ...(message ? { message } : {}),
    runId: sidecar.runId,
    launchMode: sidecar.launchMode,
    launchedBy: sidecar.launchedBy,
    command: sidecar.argv,
    startedAt: sidecar.startedAt,
    ...(sidecar.endedAt !== undefined ? { endedAt: sidecar.endedAt } : {}),
    ...(sidecar.pid !== undefined ? { pid: sidecar.pid } : {}),
    ...(sidecar.exitCode !== undefined ? { exitCode: sidecar.exitCode } : {}),
    sidecar: sidecarPath,
    output,
    warnings,
    ...(receipt ? { executionReceipt: receipt } : {}),
  };
}

/**
 * Compares two saved runs by the portable evidence each one owns — its
 * execution receipt and the preparation manifest beside its inputs — so two
 * cases that share a source folder cannot be confused by matching file names.
 *
 * Refuses, rather than guessing, when either side is not a terminal isolated
 * run: a live run's outputs are still changing, and a legacy in-folder sidecar
 * never recorded which bytes belonged to it.
 */
export async function caseCompare(args: {
  /** Run directory (or its `.kkss-execution.json`) of the first run. */
  left: string;
  /** Run directory (or its `.kkss-execution.json`) of the second run. */
  right: string;
  /** Optional saved-monitor definition evaluated once per side (the case_run_quantity rule), reported beside the comparison. */
  quantity?: unknown;
}, execution: PlotExecution = {}): Promise<object> {
  const directory = (value: string): string => {
    const abs = path.resolve(value);
    return path.basename(abs) === EXECUTION_FILE ? path.dirname(abs) : abs;
  };
  const left = directory(args.left), right = directory(args.right);
  for (const [label, dir] of [["left", left], ["right", right]] as const) {
    if (!fs.existsSync(dir)) throw new Error(`The ${label} run directory does not exist: ${dir}`);
  }
  const comparison = compareRuns(left, right);
  let quantity: object | undefined;
  if (args.quantity !== undefined) {
    const { monitor, problem } = validateMonitor(args.quantity);
    if (!monitor) throw new Error(`quantity: ${problem}`);
    quantity = await runQuantity([left, right], monitor, { signal: execution.signal });
    throwIfCancelled(execution.signal);
  }
  return {
    ...comparison,
    ...(quantity ? { quantity } : {}),
    // The receipts' own schema version, stated once, so an agent does not infer
    // comparability from a successful call.
    contract: { receipt: 1, preparation: 1 },
    note: comparison.comparable
      ? "Artifacts compare by run-relative name and frozen revision; settings by the recorded case state."
      : "Not comparable until both sides are terminal isolated runs with readable receipts.",
  };
}

/**
 * case_run_quantity (roadmap item 25): one monitor evaluated once per isolated
 * run, one row per run with the case parameters that differ between the runs as
 * columns. The value is the monitor's last evaluated frame.
 */
export async function caseRunQuantity(args: {
  runs: string[];
  monitor: unknown;
  outputPath?: string;
  /** Dotted case-parameter path (or "auto" for the first numeric one): also return a plot recipe of the value against it. */
  plotParameter?: string;
}, execution: PlotExecution = {}): Promise<object> {
  if (!Array.isArray(args.runs) || args.runs.length === 0) throw new Error("Give at least one run directory.");
  if (args.outputPath && path.extname(args.outputPath).toLowerCase() !== ".csv") throw new Error("outputPath must end in .csv.");
  const { monitor, problem } = validateMonitor(args.monitor);
  if (!monitor) throw new Error(problem);
  const dirs = args.runs.map((r) => {
    const abs = path.resolve(r);
    return path.basename(abs) === EXECUTION_FILE ? path.dirname(abs) : abs;
  });
  const q = await runQuantity(dirs, monitor, { signal: execution.signal });
  throwIfCancelled(execution.signal);
  let written: string | undefined;
  if (args.outputPath) {
    written = path.resolve(args.outputPath);
    fs.writeFileSync(written, runQuantityToCsv(q), "utf8");
  }
  const plot = args.plotParameter
    ? runQuantityPlotRecipe(q, args.plotParameter === "auto" ? undefined : args.plotParameter, `${q.monitor} against ${args.plotParameter === "auto" ? "the first numeric parameter" : args.plotParameter}`)
    : undefined;
  return { ...q, ...(written ? { csv: written } : {}), ...(plot ? { plot } : {}), note: "Each value is the monitor's last evaluated frame of a terminal run; a run still going, or without a receipt, has a row with a reason and no value." };
}

function briefConvergence(parsed: Parameters<typeof summarizeConvergence>[0], status?: string): object {
  const s = summarizeConvergence(parsed, status);
  return {
    verdict: s.verdict, reason: s.reason, steps: s.steps, lastStep: s.lastStep ?? null, lastTime: s.lastTime ?? null,
    completed: s.completed, restarts: s.restarts, ...(s.stage ? { stage: s.stage } : {}),
    lastResidual: s.last?.residual ?? null, lastConvergenceRatio: s.last?.convergenceRatio ?? null,
    note: "Details and the full history: case_convergence.",
  };
}

/** case_status's compact optimization field: only for a folder holding an optimization case with a summary. */
function briefOptimization(caseDir: string, status?: string): object | undefined {
  const read = readOptimization(caseDir);
  if (!read.parsed || !read.info) return undefined;
  const s = summarizeOptimization(read.parsed, read.info, status);
  return {
    verdict: s.verdict,
    iterations: s.iterations,
    maxIter: s.maxIter ?? null,
    objective: s.objective ? { response: s.objective.response, current: s.objective.current ?? null, changePercent: s.objective.changePercent ?? null } : null,
    constraintsSatisfied: s.constraints.length === 0 ? null : s.constraints.every((c) => c.satisfied === true),
    note: "Details and the full history: case_optimization.",
  };
}

/** case_status's compact ROM field: only for a folder holding a generated ROM case. */
function briefRom(caseDir: string): object | undefined {
  if (!isRomCase(caseDir)) return undefined;
  const s = romStatus(readRomResults(caseDir));
  return {
    modes: s.modes ?? null,
    hromElements: s.hromElements ?? null,
    hromConditions: s.hromConditions ?? null,
    runsFinished: s.runsFinished,
    current: s.current ?? null,
    stopped: s.stopped,
    done: s.done,
    note: "Details: case_rom.",
  };
}

const convergenceRow = (s: ConvergenceStep) => ({
  segment: s.segment, step: s.step, time: s.time, converged: s.converged, solverStepResult: s.solverStepResult,
  residual: s.residual ?? null, convergenceRatio: s.convergenceRatio ?? null, nonlinearIteration: s.nonlinearIteration ?? null,
  criterion: s.criterion ?? null, analysisType: s.analysisType ?? null,
  ...(s.error !== undefined ? { error: s.error } : {}),
  ...(s.residualUnavailableReason !== undefined ? { residualUnavailableReason: s.residualUnavailableReason } : {}),
});

/**
 * Converts a case's solver output (`vtk_output/`) to other meshio++ formats.
 *
 * `formats` defaults to the case's saved `output.exportFormats`. A series goes
 * into one file for `.xdmf`/`.pvd` and one file per step for every other format;
 * the same `exportCaseResults` runs automatically when a run finishes in the
 * extension.
 */
export async function caseExportResults(
  args: { meshPath: string; formats?: string[]; folder?: string },
  execution: PlotExecution = {}
): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  let formats = normalizeExportFormats(args.formats);
  let folder = args.folder;
  if (formats.length === 0 || !folder) {
    try {
      const saved = parseCaseJson(fs.readFileSync(caseFilePath(abs), "utf8")).state?.output;
      if (formats.length === 0) formats = normalizeExportFormats(saved?.exportFormats);
      folder = folder ?? saved?.exportFolder;
    } catch {
      /* no saved case: the caller must name the formats */
    }
  }
  if (formats.length === 0) throw new Error("Pass `formats` (e.g. [\".xdmf\", \".exo\"]) or save exportFormats in the case's output settings.");
  throwIfCancelled(execution.signal);
  const outcome = await exportCaseResults(abs, { formats, folder }, {
    convert: (a) => meshConvert(a, execution) as Promise<{ warnings?: string[] }>,
    pack: (a) => meshPackSeries(a, execution) as Promise<{ files?: string[]; companions?: string[]; steps?: number; warnings?: string[] }>,
  });
  recordResultExport(abs, outcome);
  return outcome;
}

/**
 * Notes the conversion in the run sidecar, but only once the run has ended: a
 * live run's sidecar belongs to the process that owns it.
 */
function recordResultExport(meshPath: string, outcome: Awaited<ReturnType<typeof exportCaseResults>>): void {
  try {
    const file = runFilePath(meshPath);
    const { sidecar } = parseRunJson(fs.readFileSync(file, "utf8"));
    if (!sidecar || sidecar.endedAt === undefined) return;
    const { version: _v, ...rest } = sidecar;
    fs.writeFileSync(
      file,
      serializeRun({
        ...rest,
        resultExport: {
          at: Date.now(),
          folder: outcome.folder,
          frames: outcome.frames,
          written: outcome.written.map((w) => ({ format: w.format, files: w.files.length, packed: w.packed })),
          skipped: outcome.skipped,
        },
      })
    );
  } catch {
    /* no sidecar, or unreadable: the conversion itself already succeeded */
  }
}

/**
 * The solver convergence history of a case, read from the
 * `kkss-convergence-v2.jsonl` the generated MainKratos.py writes beside the
 * mesh. Progress, completion, per-step convergence and the verdict are
 * reported apart; an exception is an unknown outcome, never "diverged"; a run
 * without an end record is never "converged"; a residual the solver did not
 * publish is `null`, never 0 (see problemtype/convergence.ts).
 */
export async function caseConvergence(args: { meshPath: string; limit?: number; outputPath?: string }): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const caseDir = path.dirname(abs);
  const { status } = readRun(abs);
  const read = readConvergence(caseDir);
  if (!read.parsed) {
    const support = convergenceSupportForCase(caseDir);
    return {
      meshPath: abs,
      status: status ?? "none",
      available: false,
      file: read.file,
      supported: support.supported,
      ...(support.adapter ? { adapter: support.adapter } : {}),
      // A file that is there but cannot be read has a reason of its own.
      reason: read.reason === undefined || read.reason.startsWith("No convergence file") ? support.reason : read.reason,
    };
  }
  const summary = summarizeConvergence(read.parsed, status);
  const limit = Math.min(10000, Math.max(2, Math.floor(args.limit ?? 200)));
  const bounded = boundSteps(read.parsed.steps, limit);
  let written: string | undefined;
  if (args.outputPath) {
    const out = path.resolve(args.outputPath);
    if (!out.toLowerCase().endsWith(".csv")) throw new Error("outputPath must end in .csv.");
    fs.writeFileSync(out, convergenceToCsv(read.parsed.steps));
    written = out;
  }
  const { last, ...rest } = summary;
  return {
    meshPath: abs,
    status: status ?? "none",
    available: true,
    file: read.file,
    summary: { ...rest, last: last ? convergenceRow(last) : null },
    ...(read.parsed.residualDefinition ? { residualDefinition: read.parsed.residualDefinition } : {}),
    ...(read.parsed.kratosVersion ? { kratosVersion: read.parsed.kratosVersion } : {}),
    rows: bounded.rows.map(convergenceRow),
    rowsTotal: bounded.total,
    decimated: bounded.decimated,
    ...(read.tailOnly ? { tailOnly: true } : {}),
    warnings: read.parsed.warnings,
    ...(written ? { csv: written } : {}),
  };
}

/**
 * The progress of an OptimizationApplication case: the summary file the
 * optimizer's ascii output process writes (its name read from the case's
 * optimization_parameters.json), parsed with the same reader the Kratos Runs
 * row and the Optimization progress panel use (problemtype/optimization/summaryLog.ts).
 * Columns are classified by the case's own response names; a constraint is met
 * when its standardized value is <= 0 and unknown when that column is absent;
 * no end-of-file marker means the run did not finalize.
 */
export async function caseOptimization(args: { meshPath: string; limit?: number; outputPath?: string }): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const caseDir = path.dirname(abs);
  const { status } = readRun(abs);
  const read = readOptimization(caseDir);
  if (!read.parsed || !read.info) {
    return { meshPath: abs, status: status ?? "none", available: false, reason: read.reason, ...(read.info ? { formulation: optimizationFormulation(read.info) } : {}) };
  }
  const summary = summarizeOptimization(read.parsed, read.info, status);
  const limit = Math.min(10000, Math.max(2, Math.floor(args.limit ?? 200)));
  const bounded = thinRows(read.parsed.rows, limit);
  let written: string | undefined;
  if (args.outputPath) {
    const out = path.resolve(args.outputPath);
    if (!out.toLowerCase().endsWith(".csv")) throw new Error("outputPath must end in .csv.");
    fs.writeFileSync(out, optimizationSummaryToCsv(read.parsed));
    written = out;
  }
  return {
    meshPath: abs,
    status: status ?? "none",
    available: true,
    summaryFile: read.summaryFile,
    formulation: optimizationFormulation(read.info),
    case: read.info,
    summary,
    ...(read.parsed.kratosVersion ? { kratosVersion: read.parsed.kratosVersion } : {}),
    initialValues: read.parsed.initialValues,
    columns: ["STEP", ...read.parsed.columns],
    rows: bounded.rows.map((r) => [r.step, ...r.cells]),
    rowsTotal: read.parsed.rows.length,
    decimated: bounded.decimated,
    warnings: read.parsed.warnings,
    ...(written ? { csv: written } : {}),
  };
}

/**
 * The optimized geometry of an OptimizationApplication case as CAD (STEP):
 * the latest finished design-field frame written through the `.step` pipeline
 * (`problemtype/optimization/cadExport.ts` — the same core the Runs command
 * and the Optimization progress panel share, so the same fit semantics, the
 * `.cad.json` companion and the same refusals).
 *
 * `shape` writes the frame mesh (vertex morphing moves the nodes, so the frame
 * IS the optimized geometry); `topology` contours `densityField` at
 * `threshold` first (an Elemental field is averaged to the nodes; the
 * threshold is always reported because it defines the solid).
 */
export async function caseOptimizationCad(args: {
  meshPath: string;
  mode?: "shape" | "topology";
  densityField?: string;
  threshold?: number;
  /** Compare these cuts (fractions of full material) instead of writing a solid. */
  thresholds?: number[];
  /** The `.step` fit controls (see StepFitOptions); `false` writes the faceted solid only. */
  fitCad?: StepFitOptions | false;
  outputPath?: string;
  excludeNewest?: boolean;
}): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const caseDir = path.dirname(abs);
  const { status } = readRun(abs);
  if (args.mode !== undefined && args.mode !== "shape" && args.mode !== "topology") {
    throw new Error(`mode must be "shape" or "topology" (got ${JSON.stringify(args.mode)}).`);
  }
  if (args.thresholds !== undefined) {
    if (!args.densityField) throw new Error("thresholds needs densityField, the topology run's density.");
    const comparison = await compareThresholds(caseDir, {
      densityField: args.densityField,
      thresholds: args.thresholds,
      meshPath: abs,
      excludeNewest: args.excludeNewest,
    });
    return { meshPath: abs, status: status ?? "none", written: false, ...comparison };
  }
  const out = await buildOptimizedCad(caseDir, {
    mode: args.mode,
    densityField: args.densityField,
    threshold: args.threshold,
    fitCad: args.fitCad,
    excludeNewest: args.excludeNewest,
  });
  const dest = args.outputPath ? path.resolve(args.outputPath) : path.join(caseDir, `${path.basename(caseDir)}_optimized.step`);
  if (!dest.toLowerCase().endsWith(".step")) throw new Error("outputPath must end in .step.");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out.data);
  const companions: string[] = [];
  for (const c of out.companions) {
    const companionPath = path.join(path.dirname(dest), c.name);
    fs.mkdirSync(path.dirname(companionPath), { recursive: true });
    fs.writeFileSync(companionPath, c.data);
    companions.push(companionPath);
  }
  return {
    meshPath: abs,
    status: status ?? "none",
    step: dest,
    companions,
    frame: out.frame.fileName,
    frameStep: out.frame.step,
    mode: out.mode,
    ...(out.densityField !== undefined ? { densityField: out.densityField } : {}),
    ...(out.threshold !== undefined ? { threshold: out.threshold } : {}),
    ...(out.averagedToNodal ? { averagedToNodal: true } : {}),
    notes: out.notes,
    warnings: out.diagnostics.map((d) => d.message),
  };
}

/**
 * The results of a ROM case: what RomApplication left in rom_data/ (the number
 * of modes from RomParameters.json, the singular values, the HROM element and
 * condition ids) and what the generated driver recorded (per-analysis progress,
 * the end summary, the sampled parameters). Read-only.
 */
export async function caseRom(args: { meshPath: string; limit?: number }): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const caseDir = path.dirname(abs);
  if (!isRomCase(caseDir)) {
    return { meshPath: abs, available: false, reason: "No RomSamples.json beside the mesh: generate a case with one of the ROM problemtypes first." };
  }
  const results = readRomResults(caseDir);
  const status = romStatus(results);
  const limit = Math.min(10000, Math.max(2, Math.floor(args.limit ?? 200)));
  const sv = results.singularValues;
  return {
    meshPath: abs,
    status: readRun(abs).status ?? "none",
    available: true,
    rom: status,
    projectionStrategy: results.projectionStrategy ?? null,
    samples: results.samples ?? null,
    singularValues: sv ? sv.slice(0, limit) : null,
    singularValuesTotal: sv?.length ?? 0,
    hromElementIds: results.hromElements ? results.hromElements.slice(0, limit) : null,
    hromElementWeights: results.hromElementWeights ? results.hromElementWeights.slice(0, limit) : null,
    hromConditionIds: results.hromConditions ? results.hromConditions.slice(0, limit) : null,
    hromConditionWeights: results.hromConditionWeights ? results.hromConditionWeights.slice(0, limit) : null,
    progress: results.progress.slice(-limit),
    malformedProgress: results.malformedProgress,
    summary: results.summary ?? null,
    warnings: results.warnings,
  };
}

/** At most `limit` evenly spaced rows, always keeping the first and last. */
function thinRows<T>(rows: readonly T[], limit: number): { rows: T[]; decimated: boolean } {
  if (rows.length <= limit) return { rows: [...rows], decimated: false };
  const keep = new Set<number>([0, rows.length - 1]);
  for (let i = 1; keep.size < limit && i < limit - 1; i++) keep.add(Math.round((i * (rows.length - 1)) / (limit - 1)));
  return { rows: [...keep].sort((a, b) => a - b).map((i) => rows[i]), decimated: true };
}

/**
 * Saved post-run monitors of a case (roadmap item 8): named point or regional
 * quantities stored in `<stem>.kratosmonitors.json` and evaluated over the
 * case's saved result frames with the same extraction the plotting library
 * uses (`history`/`region` sources). Evaluation reads CURRENT saved outputs, is
 * not a live solver monitor, makes no run-ownership claim, leaves a missing
 * field/entity/frame as a null gap (never 0), and never writes the sidecar.
 */
export async function caseMonitors(
  args: { meshPath: string; action?: "list" | "set" | "remove" | "evaluate"; monitor?: unknown; id?: string; ids?: string[]; limit?: number; outputPath?: string; run?: PlotRunBinding; resultPath?: string },
  execution: PlotExecution = {}
): Promise<object> {
  const abs = path.resolve(args.meshPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const action = args.action ?? "list";
  const read = readMonitors(abs);
  const current = read.parsed.monitors;

  if (action === "list") {
    return { meshPath: abs, file: read.file, exists: read.exists, monitors: current, warnings: read.parsed.warnings };
  }
  if (action === "set") {
    const { monitor, problem } = validateMonitor(args.monitor);
    if (!monitor) throw new Error(problem);
    const next = upsertMonitor(current, monitor);
    const file = writeMonitors(abs, next);
    return { meshPath: abs, file, saved: monitor.id, replaced: current.some((m) => m.id === monitor.id), monitors: next.length, warnings: read.parsed.warnings };
  }
  if (action === "remove") {
    if (!args.id) throw new Error("remove needs the monitor id.");
    if (!current.some((m) => m.id === args.id)) throw new Error(`No monitor "${args.id}" is saved for this case.`);
    const next = current.filter((m) => m.id !== args.id);
    const file = writeMonitors(abs, next);
    return { meshPath: abs, file, removed: args.id, monitors: next.length };
  }
  if (action !== "evaluate") throw new Error(`Unknown action "${action}".`);

  if (args.outputPath && !args.outputPath.toLowerCase().endsWith(".csv")) throw new Error("outputPath must end in .csv.");
  const ids = args.ids ?? (args.id ? [args.id] : undefined);
  if (args.run && !args.resultPath) throw new Error("A bound run needs resultPath, the bound result file (as returned with the binding by plot_run_bind).");
  if (args.resultPath && !args.run) throw new Error("resultPath is only used with a bound run; without one the case's current outputs are read.");
  const live = readLiveMonitors(abs, current);
  const evaluation = await evaluateMonitors(abs, current as MonitorDefinition[], { ids, ...execution, ...(args.run ? { run: args.run, resultFile: args.resultPath } : {}) });
  if (!evaluation.available) {
    return { meshPath: abs, available: false, reason: evaluation.reason, notes: evaluation.notes, warnings: read.parsed.warnings, live };
  }
  let written: string | undefined;
  if (args.outputPath) {
    written = path.resolve(args.outputPath);
    fs.writeFileSync(written, monitorsToCsv(evaluation.results));
  }
  const limit = Math.min(10000, Math.max(2, Math.floor(args.limit ?? 200)));
  const monitors = evaluation.results.map((r, i) => {
    const thin = thinRows(r.table.rows, limit);
    return {
      ...evaluation.summaries[i],
      stride: r.def.stride ?? 1,
      columns: evaluation.summaries[i].columns,
      rows: thin.rows.map((row) => ({ frame: row[1], time: row[0], values: valueRow(r.table, row) })),
      rowsTotal: r.table.rows.length,
      decimated: thin.decimated,
      live: live.monitors.find((m) => m.id === r.def.id),
    };
  });
  return {
    meshPath: abs,
    available: true,
    resultFile: evaluation.resultFile,
    ...(evaluation.runId ? { runId: evaluation.runId } : {}),
    ...(evaluation.verifiedRun ? { verifiedRun: evaluation.verifiedRun } : {}),
    ...(evaluation.runStatus ? { runStatus: evaluation.runStatus } : {}),
    partial: evaluation.partial,
    savedFrames: evaluation.savedFrames,
    monitors,
    live,
    notes: evaluation.notes,
    warnings: read.parsed.warnings,
    ...(written ? { csv: written } : {}),
  };
}

function valueRow(table: PlotTable, row: readonly unknown[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let c = 2; c < table.columns.length; c++) {
    if (table.columns[c].id === "covered" || table.columns[c].id === "measure") continue;
    out.push(typeof row[c] === "number" && Number.isFinite(row[c] as number) ? (row[c] as number) : null);
  }
  return out;
}

/**
 * Read-only convective time-step estimate and output budget for a mesh.
 * Guidance only: explicit arguments win, then the saved case's "problem"
 * section (refVelocity/courantTarget/endTime), and nothing is written — apply
 * a chosen step through case_write_state.
 */
export async function caseEstimateTimestep(args: {
  meshPath: string;
  refVelocity?: number;
  courant?: number;
  safety?: number;
  endTime?: number;
  outputInterval?: number;
  flowThroughs?: number;
}, execution: PlotExecution = {}): Promise<object> {  const { model } = await loadMesh(args.meshPath, undefined, undefined, undefined, undefined, undefined, execution.signal);
  let saved: Record<string, unknown> = {};
  try {
    const { state } = readState({ meshPath: args.meshPath });
    const problem = state?.values?.problem;
    if (problem && typeof problem === "object") saved = problem as Record<string, unknown>;
  } catch {
    /* no saved case: explicit arguments only */
  }
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const input = {
    refVelocity: args.refVelocity ?? num(saved.refVelocity) ?? 0,
    courant: args.courant ?? num(saved.courantTarget),
    safety: args.safety,
    endTime: args.endTime ?? num(saved.endTime),
    outputInterval: args.outputInterval,
    flowThroughs: args.flowThroughs,
  };
  return { input, estimate: estimateTimeStep(model, input) };
}
