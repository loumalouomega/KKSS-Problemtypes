/** The case, run, problemtype and material tools, called directly. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  meshInfo,
  meshFieldIntegrate,
  meshSize,
  meshTransform,
  meshConvert,
  meshExtractSubModelPart,
  meshExportTable,
  meshFieldSeries,
  meshPackSeries,
  meshFindEntity,
  meshSelect,
  plotRunBind,
  meshCurvature,
  meshCompare,
  meshProbe,
  plotDataset,
  plotPreset,
  problemPack,
  problemUnpack,
} from "../mcp/tools";
import {
  problemtypeList,
  problemtypeDescribe,
  caseValidate,
  caseEstimateTimestep,
  caseWriteState,
  caseMaterialAssign,
  caseGenerate,
  caseRun,
  caseStatus,
  caseCompare,
  caseConvergence,
  caseMonitors,
  caseStop,
  materialPresetList,
  materialPresetImport,
} from "../mcp/caseTools";
import { parseMdpa } from "../parser/mdpaParser";
import { serializeOps } from "../parser/operations";
import * as runProcess from "../problemtype/runProcess";
import { isPidAlive, stopPid } from "../problemtype/runProcess";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { fluid } from "../problemtype/builtins/fluid";
import { CaseState } from "../problemtype/types";
import { MDPA_3D, tmpDir, writeFixture } from "./mcpFixtures";

function structuralState(): CaseState {
  const state = defaultCaseState(structural.decl);
  state.assignments = [
    { conditionId: "parts", smpPath: "Parts/Solid", values: {} },
    { conditionId: "displacement", smpPath: "Support", values: { value: [0, 0, 0], constrained: true } },
  ];
  state.materials = [
    { smpPath: "Parts/Solid", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 2.0e11 } },
  ];
  return state;
}

test("the remaining mesh and case tools honour an already-cancelled request", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const series = path.resolve(__dirname, "../../example/VTK/Main_0_2.vtk");
  const out = path.join(dir, "never.out");
  const pre = new AbortController();
  pre.abort();
  const exec = { signal: pre.signal };
  const calls: Array<[string, () => Promise<unknown>]> = [
    ["meshFieldIntegrate", () => meshFieldIntegrate({ path: src }, exec)],
    ["meshSize", () => meshSize({ path: src }, exec)],
    ["meshCurvature", () => meshCurvature({ path: src }, exec)],
    ["meshCompare", () => meshCompare({ pathA: src, pathB: src }, exec)],
    ["meshExtractSubModelPart", () => meshExtractSubModelPart({ path: src, submodelpart: "x", outputPath: out }, exec)],
    ["meshFindEntity", () => meshFindEntity({ path: src, entityType: "Node", entityId: 1 }, exec)],
    ["meshSelect", () => meshSelect({ path: src, seed: { by: "explicit", nodes: [1] } }, exec)],
    ["meshExportTable", () => meshExportTable({ path: src, kind: "Nodes" }, exec)],
    ["meshProbe", () => meshProbe({ path: src, points: [[0, 0, 0], [1, 0, 0]], variable: "TEMP" }, exec)],
    ["meshFieldSeries", () => meshFieldSeries({ path: series, entityType: "Node", entityId: 4, variable: "PRESSURE" }, exec)],
    ["meshPackSeries", () => meshPackSeries({ path: series, outputPath: path.join(dir, "p.xdmf") }, exec)],
    ["caseValidate", () => caseValidate({ meshPath: src }, exec)],
    ["caseGenerate", () => caseGenerate({ meshPath: src }, exec)],
    ["caseEstimateTimestep", () => caseEstimateTimestep({ meshPath: src, refVelocity: 1 }, exec)],
  ];
  for (const [name, call] of calls) {
    await assert.rejects(call(), /cancelled/, name);
  }
  assert.equal(fs.existsSync(out), false);
  assert.equal(fs.existsSync(path.join(dir, "p.xdmf")), false);
});

// --- case_run / case_stop -------------------------------------------------
//
// End-to-end with NO python and NO Kratos: argv is [python, scriptName], so
// pointing `python` at process.execPath and writing JavaScript into the script
// runs a real detached child, a real log file and a real signal ladder.

/** Writes a runnable "solver" and the mesh beside it. Returns the mesh path. */
function runFixture(body: string, script = "solver.js"): { dir: string; mesh: string } {
  const dir = tmpDir();
  const mesh = path.join(dir, "beam.mdpa");
  fs.writeFileSync(mesh, MDPA_3D);
  fs.writeFileSync(path.join(dir, script), body);
  return { dir, mesh };
}

const runArgs = (mesh: string, over: Record<string, unknown> = {}) => ({
  meshPath: mesh,
  python: process.execPath,
  scriptName: "solver.js",
  generate: false,
  ...over,
});

test("case_run runs a solver to completion and reports its exit code", async () => {
  const { dir, mesh } = runFixture("process.stdout.write('solving'); process.exit(0);");
  const res = (await caseRun(runArgs(mesh))) as {
    status: string;
    exitCode: number | null;
    pid?: number;
    logFile: string;
  };
  assert.equal(res.status, "finished");
  assert.equal(res.exitCode, 0);
  assert.ok(res.pid && res.pid > 0);
  // The output goes to the log file, never through MCP — stdout is the transport.
  assert.match(fs.readFileSync(res.logFile, "utf8"), /solving/);
  // And the sidecar case_status reads is written by the same path.
  const status = (await caseStatus({ meshPath: mesh })) as { status: string; launchedBy: string };
  assert.equal(status.status, "finished");
  assert.equal(status.launchedBy, "mcp");
  assert.ok(fs.existsSync(path.join(dir, "beam.kratosrun.json")));
});

test("queue-managed case_run snapshots into a fresh workspace and retries by request identity", async () => {
  const { dir, mesh } = runFixture("process.exit(0);");
  const runDirectory = path.join(dir, "study-runs", "run-a");
  const args = runArgs(mesh, { requestId: "request-a", ownerId: "study-a", runDirectory });
  const first = (await caseRun(args)) as {
    status: string;
    runId: string;
    executionReceipt: { requestId: string; ownerId: string; jobId: string; state: string; artifacts: { role: string; revision?: string }[] };
  };
  assert.equal(first.status, "finished");
  assert.equal(first.executionReceipt.requestId, "request-a");
  assert.equal(first.executionReceipt.ownerId, "study-a");
  assert.equal(first.executionReceipt.jobId, first.runId);
  assert.equal(first.executionReceipt.state, "succeeded");
  assert.ok(first.executionReceipt.artifacts.some((artifact) => artifact.role === "mesh" && artifact.revision?.startsWith("sha256:")));
  assert.equal(fs.readFileSync(path.join(runDirectory, "beam.mdpa"), "utf8"), fs.readFileSync(mesh, "utf8"));
  assert.ok(fs.existsSync(path.join(runDirectory, "beam.kratosrun.json")));
  assert.equal(fs.existsSync(path.join(dir, "beam.kratosrun.json")), false, "source case remains untouched");

  fs.appendFileSync(mesh, "\n// changed after snapshot\n");
  const retry = (await caseRun(args)) as { runId: string; executionReceipt: { jobId: string; state: string } };
  assert.equal(retry.runId, first.runId, "a duplicate dispatch request is answered by lookup, not another launch");
  assert.equal(retry.executionReceipt.jobId, first.runId);
  assert.equal(retry.executionReceipt.state, "succeeded");
  assert.equal(fs.readFileSync(path.join(runDirectory, "beam.mdpa"), "utf8"), MDPA_3D);
  const status = (await caseStatus({ requestId: "request-a", ownerId: "study-a", runDirectory })) as {
    status: string; executionReceipt: { state: string; jobId: string };
  };
  assert.equal(status.status, "finished");
  assert.equal(status.executionReceipt.jobId, first.runId);
});

test("an isolated case_run records its run and study in the manifest and a clone leaves the earlier run untouched", async () => {
  const { dir, mesh } = runFixture("process.exit(0);");
  const first = path.join(dir, "study-runs", "run-1"), second = path.join(dir, "study-runs", "run-2");
  // generate:true writes the manifest; the Node "solver" cannot execute the generated Python, which is irrelevant here.
  const gen = { generate: true, problemtype: "structural", scriptName: undefined, waitSeconds: 0 };
  await caseRun(runArgs(mesh, { ...gen, requestId: "run-1", ownerId: "study-x", runDirectory: first, studyId: "study-1" }));
  const manifest = (d: string) => JSON.parse(fs.readFileSync(path.join(d, "kkss-preparation-v1.json"), "utf8"));
  assert.deepEqual(manifest(first).run, { runId: "run-1", studyId: "study-1" });
  const snapshot = (d: string) => Object.fromEntries(fs.readdirSync(d).filter((n) => /\.(json|py|mdpa)$/.test(n) && !n.endsWith(".kratosrun.json") && !n.startsWith(".")).map((n) => [n, fs.readFileSync(path.join(d, n), "utf8")]));
  const before = snapshot(first);
  await caseRun(runArgs(mesh, { ...gen, requestId: "run-2", ownerId: "study-x", runDirectory: second, studyId: "study-1", clonedFrom: "run-1" }));
  assert.deepEqual(manifest(second).run, { runId: "run-2", studyId: "study-1", clonedFrom: "run-1" });
  assert.deepEqual(snapshot(first), before, "the earlier run's inputs are byte-identical");
  assert.notEqual(path.resolve(first), path.resolve(second));
  // Run labels describe an isolated run only, and must be plain identifiers.
  await assert.rejects(caseRun(runArgs(mesh, { studyId: "study-1" })), /require requestId/);
  await assert.rejects(
    caseRun(runArgs(mesh, { requestId: "run-3", ownerId: "study-x", runDirectory: path.join(dir, "study-runs", "run-3"), studyId: "../x" })),
    /studyId must be/
  );
});

test("isolate:true plans the workspace from the request identity and writes nothing into the source folder", async () => {
  const { dir, mesh } = runFixture('const fs=require("node:fs");fs.mkdirSync("vtk_output");fs.writeFileSync("vtk_output/result.vtk","isolated result bytes");');
  const args = runArgs(mesh, { isolate: true, requestId: "request-iso", ownerId: "study-iso" });
  const started = (await caseRun(args)) as {
    status: string;
    runId: string;
    executionReceipt: { runDirectory: string; meshPath: string; jobId: string; state: string; artifacts: { role: string; path: string }[] };
  };
  const runDirectory = path.join(dir, "runs", "beam-request-iso");
  assert.equal(started.status, "finished");
  assert.equal(started.executionReceipt.runDirectory, runDirectory);
  assert.equal(started.executionReceipt.meshPath, path.join(runDirectory, "beam.mdpa"));
  assert.equal(started.executionReceipt.jobId, started.runId);
  assert.equal(started.executionReceipt.state, "succeeded");
  assert.equal(fs.readFileSync(path.join(runDirectory, "beam.mdpa"), "utf8"), MDPA_3D);
  // The sidecar a plotting reader verifies echoes what the receipt claims.
  const sidecar = JSON.parse(fs.readFileSync(path.join(runDirectory, "beam.kratosrun.json"), "utf8"));
  assert.equal(sidecar.runId, started.runId);
  assert.equal(sidecar.requestId, "request-iso");
  assert.equal(sidecar.ownerId, "study-iso");
  assert.equal(sidecar.runDirectory, runDirectory);
  assert.equal(sidecar.sourceMesh, mesh);
  // The receipt passes the ownership contract and its result is bindable.
  const binding = await plotRunBind({
    recordPath: path.join(runDirectory, ".kkss-execution.json"),
    path: path.join(runDirectory, "vtk_output", "result.vtk"),
  });
  assert.ok(binding.sourceRevision.startsWith("sha256:"));
  // Nothing landed in the case folder: no sidecar, no output, no case file.
  assert.equal(fs.existsSync(path.join(dir, "beam.kratosrun.json")), false);
  assert.equal(fs.existsSync(path.join(dir, "vtk_output")), false);
  // A retry with the same identity resolves that run; a solver never starts twice.
  const retry = (await caseRun(args)) as { runId: string; executionReceipt: { jobId: string } };
  assert.equal(retry.runId, started.runId);
  assert.equal(retry.executionReceipt.jobId, started.runId);
  // Isolation plans its own directory, so naming one as well is contradictory.
  await assert.rejects(
    caseRun(runArgs(mesh, { isolate: true, requestId: "r", ownerId: "o", runDirectory: path.join(dir, "elsewhere") })),
    /either runDirectory or isolate/
  );
  await assert.rejects(caseRun(runArgs(mesh, { isolate: true, ownerId: "o" })), /safe requestId/);
  // The identity becomes a folder name, so a colon (legal in a manifest id) is
  // refused before anything is created.
  await assert.rejects(
    caseRun(runArgs(mesh, { isolate: true, requestId: "bad:id", ownerId: "o" })),
    /not a usable run id/
  );
});

test("case_compare pairs two isolated runs by evidence, not by file name", async () => {
  const { dir, mesh } = runFixture('const fs=require("node:fs");fs.mkdirSync("vtk_output");fs.writeFileSync("vtk_output/result.vtk", process.env.RESULT ?? "result bytes");');
  // Two cases in ONE source folder, so a filename match could confuse them.
  const other = path.join(dir, "other.mdpa");
  fs.copyFileSync(mesh, other);
  const left = path.join(dir, "runs", "left");
  const right = path.join(dir, "runs", "right");
  process.env.RESULT = "left bytes";
  await caseRun(runArgs(mesh, { requestId: "left", ownerId: "study", runDirectory: left }));
  process.env.RESULT = "right bytes";
  await caseRun(runArgs(other, { requestId: "right", ownerId: "study", runDirectory: right }));
  delete process.env.RESULT;

  const comparison = (await caseCompare({ left, right })) as {
    comparable: boolean;
    problems: string[];
    left: { requestId: string; ownerId: string; runDirectory: string };
    right: { requestId: string };
    onlyLeft: string[];
    onlyRight: string[];
    changed: { path: string }[];
  };
  assert.equal(comparison.comparable, true);
  assert.deepEqual(comparison.problems, []);
  assert.equal(comparison.left.requestId, "left");
  assert.equal(comparison.right.requestId, "right");
  // The two cases have different source meshes, so their mesh/log artifacts are
  // named apart rather than paired by a shared filename; the result file shares
  // its relative name but its frozen bytes differ.
  assert.deepEqual(comparison.onlyLeft, [`mesh:beam.mdpa`, `log:beam.kratosrun.log`]);
  assert.deepEqual(comparison.onlyRight, [`mesh:other.mdpa`, `log:other.kratosrun.log`]);
  assert.deepEqual(comparison.changed.map((c) => c.path), ["vtk_output/result.vtk"]);

  // A receipt path works as well as the directory.
  const byReceipt = (await caseCompare({
    left: path.join(left, ".kkss-execution.json"),
    right: path.join(right, ".kkss-execution.json"),
  })) as { comparable: boolean };
  assert.equal(byReceipt.comparable, true);

  // Two runs of the SAME case with the same result are identical, not changed.
  const third = path.join(dir, "runs", "third");
  process.env.RESULT = "left bytes";
  await caseRun(runArgs(mesh, { requestId: "third", ownerId: "study", runDirectory: third }));
  delete process.env.RESULT;
  const same = (await caseCompare({ left, right: third })) as { changed: { role: string }[]; comparable: boolean };
  assert.equal(same.comparable, true);
  assert.deepEqual(same.changed.filter((c) => c.role === "result"), [], "same result bytes are not a change");

  // A missing or non-isolated side is a stated problem, never an inferred match.
  await assert.rejects(caseCompare({ left, right: path.join(dir, "nowhere") }), /does not exist/);
  const nonIsolated = (await caseCompare({ left, right: dir })) as { comparable: boolean; problems: string[] };
  assert.equal(nonIsolated.comparable, false);
  assert.match(nonIsolated.problems.join(" "), /No execution receipt/);
  const self = (await caseCompare({ left, right: left })) as { comparable: boolean; problems: string[] };
  assert.equal(self.comparable, false);
  assert.match(self.problems.join(" "), /same run directory/);
});

test("queue-owned receipt paths are rebased after the containing project moves", async () => {
  const { dir, mesh } = runFixture("process.exit(0);");
  const runDirectory = path.join(dir, "study-runs", "run-move");
  await caseRun(runArgs(mesh, { requestId: "request-move", ownerId: "study-move", runDirectory }));
  const moved = `${dir}-moved`;
  fs.renameSync(dir, moved);
  const movedRunDirectory = path.join(moved, "study-runs", "run-move");
  const status = (await caseStatus({ requestId: "request-move", ownerId: "study-move", runDirectory: movedRunDirectory })) as {
    executionReceipt: { runDirectory: string; meshPath: string; state: string; artifacts: { path: string }[] };
  };
  assert.equal(status.executionReceipt.state, "succeeded");
  assert.equal(status.executionReceipt.runDirectory, movedRunDirectory);
  assert.equal(status.executionReceipt.meshPath, path.join(movedRunDirectory, "beam.mdpa"));
  assert.ok(status.executionReceipt.artifacts.every(artifact => artifact.path.startsWith(movedRunDirectory)));
});

test("terminal run receipts do not adopt rewritten outputs during status polling", async () => {
  const {dir,mesh}=runFixture('const fs=require("node:fs");fs.mkdirSync("vtk_output");fs.writeFileSync("vtk_output/result.vtk","captured result bytes");');
  const runDirectory=path.join(dir,"frozen-run"),args={requestId:"frozen-request",ownerId:"frozen-study",runDirectory};
  const started=await caseRun(runArgs(mesh,args)) as {executionReceipt:{artifacts:{role:string;path:string;revision?:string}[]}};
  const file=path.join(runDirectory,"vtk_output","result.vtk"),recordPath=path.join(runDirectory,".kkss-execution.json");
  const binding=await plotRunBind({recordPath,path:file});assert.ok(binding.sourceRevision.startsWith("sha256:"));
  const captured=started.executionReceipt.artifacts.find(a=>a.role==="result"&&a.path===file)?.revision;assert.ok(captured);
  fs.writeFileSync(file,"replacement result bytes");
  const status=await caseStatus(args) as typeof started;
  assert.equal(status.executionReceipt.artifacts.find(a=>a.role==="result"&&a.path===file)?.revision,captured);
  await assert.rejects(()=>plotRunBind({recordPath,path:file}),/revision missing or changed/);
});

test("queue-managed cancellation is scoped to the recorded owner", async () => {
  const { dir, mesh } = runFixture("setInterval(function () {}, 1000);");
  const runDirectory = path.join(dir, "isolated-run");
  const started = (await caseRun(runArgs(mesh, {
    requestId: "request-cancel", ownerId: "study-owner", runDirectory, waitSeconds: 0,
  }))) as { pid: number };
  await assert.rejects(
    () => caseStop({ requestId: "request-cancel", ownerId: "somebody-else", runDirectory }),
    /ownership mismatch/
  );
  const stopped = (await caseStop({ requestId: "request-cancel", ownerId: "study-owner", runDirectory })) as {
    stopped: boolean; executionReceipt: { state: string; requestId: string; ownerId: string };
  };
  assert.equal(stopped.stopped, true);
  assert.equal(isPidAlive(started.pid), false);
  assert.equal(stopped.executionReceipt.state, "cancelled");
  assert.equal(stopped.executionReceipt.requestId, "request-cancel");
  assert.equal(stopped.executionReceipt.ownerId, "study-owner");
});

test("a stop records cancelled even when the process reads as gone before its owner has recorded the exit", async () => {
  // Windows can report a terminated process as gone while the process that owns
  // its handle has not yet been told the exit, so the stop reads a sidecar that
  // still says `running`. Force that ordering here so every platform exercises
  // it, rather than only the runners where the timing happens to land.
  const { dir, mesh } = runFixture("setInterval(function () {}, 1000);");
  const identity = {
    requestId: "request-lagging-exit",
    ownerId: "study-lagging-exit",
    runDirectory: path.join(dir, "lagging-run"),
  };
  await caseRun(runArgs(mesh, { ...identity, waitSeconds: 0 }));
  const killed = new Set<number>();
  const real = { stopPid: runProcess.stopPid, isPidAlive: runProcess.isPidAlive };
  Object.assign(runProcess, {
    isPidAlive: (pid: number) => !killed.has(pid),
    stopPid: async (pid: number) => {
      killed.add(pid);
      process.kill(pid, "SIGKILL");
      return "sigkill";
    },
  });
  try {
    const stopped = (await caseStop(identity)) as {
      stopped: boolean; executionReceipt: { state: string };
    };
    assert.equal(stopped.stopped, true);
    assert.equal(stopped.executionReceipt.state, "cancelled");
  } finally {
    Object.assign(runProcess, real);
  }
});

test("a non-zero exit is failed, and a missing interpreter carries the OS message", async () => {
  const bad = runFixture("process.exit(7);");
  const res = (await caseRun(runArgs(bad.mesh))) as { status: string; exitCode: number | null };
  assert.equal(res.status, "failed");
  assert.equal(res.exitCode, 7);

  const missing = runFixture("process.exit(0);");
  const res2 = (await caseRun(
    runArgs(missing.mesh, { python: path.join(missing.dir, "no-such-python") })
  )) as { status: string; message?: string };
  assert.equal(res2.status, "failed");
  assert.match(res2.message ?? "", /Could not start/);
});

test("case_run hands off rather than failing when the budget expires", async () => {
  // The whole point of the design: expiry is a documented handoff, not an
  // error, and it must NOT kill the run.
  const { mesh } = runFixture("setInterval(function () {}, 1000);");
  const res = (await caseRun(runArgs(mesh, { waitSeconds: 1 }))) as {
    status: string;
    pid: number;
    exitCode?: number;
    warnings: string[];
  };
  assert.equal(res.status, "running");
  // Its ABSENCE is what tells an agent the run has not ended.
  assert.equal(res.exitCode, undefined);
  assert.ok(res.warnings.some((w) => /Still running/.test(w)));
  assert.equal(isPidAlive(res.pid), true, "expiry must not kill the run");
  await caseStop({ meshPath: mesh });
});

test("waitSeconds:0 returns immediately with a live run", async () => {
  const { mesh } = runFixture("setInterval(function () {}, 1000);");
  const res = (await caseRun(runArgs(mesh, { waitSeconds: 0 }))) as { status: string; pid: number };
  assert.equal(res.status, "running");
  assert.equal(isPidAlive(res.pid), true);
  const status = (await caseStatus({ meshPath: mesh })) as { status: string };
  // case_status only has a pid, so it hedges to `detached` where case_run —
  // which holds the handle — can honestly say `running`.
  assert.equal(status.status, "detached");
  await caseStop({ meshPath: mesh });
});

test("case_run refuses to start over a live run unless forced", async () => {
  const { mesh } = runFixture("setInterval(function () {}, 1000);");
  const first = (await caseRun(runArgs(mesh, { waitSeconds: 0 }))) as { pid: number };
  await assert.rejects(() => caseRun(runArgs(mesh, { waitSeconds: 0 })), /may still be active/);
  const forced = (await caseRun(runArgs(mesh, { waitSeconds: 0, force: true }))) as {
    pid: number;
    warnings: string[];
  };
  assert.ok(forced.warnings.some((w) => /status record has been replaced/.test(w)));
  await stopPid(first.pid);
  await caseStop({ meshPath: mesh });
});

test("case_run refuses an unsupported mesh and a missing script", async () => {
  const dir = tmpDir();
  const txt = path.join(dir, "m.txt");
  fs.writeFileSync(txt, "");
  await assert.rejects(() => caseRun({ meshPath: txt }), /Unsupported mesh format/);

  const mesh = path.join(dir, "beam.mdpa");
  fs.writeFileSync(mesh, MDPA_3D);
  await assert.rejects(
    () => caseRun(runArgs(mesh, { scriptName: "nope.js" })),
    /is not in|case_generate/
  );
});

test("case_stop ladders a live run down to cancelled", async () => {
  const { mesh } = runFixture("setInterval(function () {}, 1000);");
  const started = (await caseRun(runArgs(mesh, { waitSeconds: 0 }))) as { pid: number };
  const res = (await caseStop({ meshPath: mesh })) as {
    stopped: boolean;
    outcome: string;
    status: string;
  };
  assert.equal(res.stopped, true);
  assert.notEqual(res.outcome, "alive");
  assert.equal(res.status, "cancelled");
  assert.equal(isPidAlive(started.pid), false);
  // A stop must never wear a failure badge.
  const status = (await caseStatus({ meshPath: mesh })) as { status: string };
  assert.equal(status.status, "cancelled");
});

/** A "solver" that honours the cooperative stop file exactly as the generated MainKratos.py does. */
const COOPERATIVE_SOLVER = [
  "// KRATOS_PREVIEW_STOP_FILE: the marker case_run looks for before wiring the cooperative stop.",
  "const fs = require('fs');",
  "setInterval(function () {",
  "  try {",
  "    if (fs.readFileSync(process.env.KRATOS_PREVIEW_STOP_FILE, 'utf8').trim() === process.env.KRATOS_PREVIEW_RUN_ID) {",
  "      console.log('finalizing');",
  "      process.exit(0);",
  "    }",
  "  } catch (e) {}",
  "}, 25);",
].join("\n");

test("case_stop uses the cooperative stop file first, and the run reads cancelled via the sentinel rung", async () => {
  const { dir, mesh } = runFixture(COOPERATIVE_SOLVER);
  const started = (await caseRun(runArgs(mesh, { waitSeconds: 0 }))) as { pid: number; runId: string; logFile: string };
  const sidecarFile = path.join(dir, "beam.kratosrun.json");
  const recorded = JSON.parse(fs.readFileSync(sidecarFile, "utf8"));
  assert.equal(recorded.stopSentinel, path.join(dir, "beam.kratosstop"), "the sidecar says the cooperative rung exists");

  const res = (await caseStop({ meshPath: mesh })) as {
    stopped: boolean;
    outcome: string;
    stopRung?: string;
    status: string;
    warnings: string[];
  };
  assert.equal(res.stopped, true);
  assert.equal(res.outcome, "sentinel");
  assert.equal(res.stopRung, "sentinel");
  assert.equal(res.status, "cancelled");
  // Poll rather than sample once: the OS may keep reporting a pid briefly after its exit.
  const deadline = Date.now() + 5000;
  while (isPidAlive(started.pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
  assert.equal(isPidAlive(started.pid), false);
  // No signal was involved: the child said it was finalizing and exited 0.
  assert.match(fs.readFileSync(started.logFile, "utf8"), /finalizing/);
  // The owner's terminal record and the rung agree whichever wrote last.
  const after = JSON.parse(fs.readFileSync(sidecarFile, "utf8"));
  assert.equal(after.status, "cancelled");
  assert.equal(after.stopRung, "sentinel");
  assert.match(after.message, /clean finalize/);
  assert.equal(fs.existsSync(path.join(dir, "beam.kratosstop")), false, "the stop file is cleaned up");
});

test("case_run wires no sentinel for a script that does not honour it, and case_stop escalates as before", async () => {
  const { dir, mesh } = runFixture("setInterval(function () {}, 1000);");
  await caseRun(runArgs(mesh, { waitSeconds: 0 }));
  const recorded = JSON.parse(fs.readFileSync(path.join(dir, "beam.kratosrun.json"), "utf8"));
  assert.equal("stopSentinel" in recorded, false);
  const res = (await caseStop({ meshPath: mesh })) as { outcome: string; stopRung?: string };
  assert.notEqual(res.outcome, "sentinel");
  assert.ok(res.stopRung === undefined || res.stopRung !== "sentinel");
});

// --- run guards (roadmap item 104) -------------------------------------------
//
// A stub "solver" writes convergence records itself, then sleeps: the guard
// tick reads the file the same way case_status does, so no Kratos is needed.

/** Twelve steps doubling from 8, then sleep: trips a factor-2 watchdog. */
const DIVERGING_SOLVER = [
  "const fs = require('fs');",
  "let residual = 8;",
  "for (let i = 1; i <= 12; i++) {",
  "  fs.appendFileSync('kkss-convergence-v2.jsonl', JSON.stringify({ version: 2, adapter: 'kkss.structural-convergence', event: 'step', iteration: i, time: i, residual: residual }) + '\\n');",
  "  residual *= 2;",
  "}",
  "setTimeout(function () {}, 60000);",
].join("\n");

test("case_run refuses malformed guards by name", async () => {
  const { mesh } = runFixture("process.exit(0);");
  await assert.rejects(caseRun(runArgs(mesh, { guards: { divergenceFactor: 1 } })), /guards.*divergenceFactor/);
  await assert.rejects(caseRun(runArgs(mesh, { guards: "lots" })), /guards/);
  await assert.rejects(
    caseRun(runArgs(mesh, { guards: { plateau: { windowFrames: 1, tolerance: 0 } } })),
    /guards.*windowFrames/
  );
});

test("case_run persists guards and case_status echoes them", async () => {
  const { dir, mesh } = runFixture("process.exit(0);");
  const guards = { wallClockLimitSeconds: 3600, divergenceFactor: 4, plateau: { windowFrames: 5, tolerance: 0.01 } };
  const res = (await caseRun(runArgs(mesh, { guards }))) as { status: string };
  assert.equal(res.status, "finished");
  const recorded = JSON.parse(fs.readFileSync(path.join(dir, "beam.kratosrun.json"), "utf8"));
  assert.deepEqual(recorded.guards, guards);
  assert.equal("stopGuard" in recorded, false);
  const status = (await caseStatus({ meshPath: mesh })) as { status: string; guards: unknown; stopGuard?: string };
  assert.equal(status.status, "finished");
  assert.deepEqual(status.guards, guards);
  assert.equal(status.stopGuard, undefined);
  // A run with no guards behaves exactly as before.
  const { dir: dir2, mesh: mesh2 } = runFixture("process.exit(0);");
  await caseRun(runArgs(mesh2));
  assert.equal("guards" in JSON.parse(fs.readFileSync(path.join(dir2, "beam.kratosrun.json"), "utf8")), false);
});

test("case_run stops a diverging run through the watchdog, never as converged", async () => {
  const { dir, mesh } = runFixture(DIVERGING_SOLVER);
  const res = (await caseRun(runArgs(mesh, { guards: { divergenceFactor: 2 }, waitSeconds: 10 }))) as {
    status: string;
    stopped: boolean;
    stopGuard?: string;
    message?: string;
    pid: number;
  };
  assert.equal(res.status, "cancelled");
  assert.equal(res.stopped, true);
  assert.equal(res.stopGuard, "divergence");
  assert.match(res.message ?? "", /divergence watchdog fired/i);
  assert.equal(isPidAlive(res.pid), false);
  // The terminal record and the status agree on which guard fired.
  const recorded = JSON.parse(fs.readFileSync(path.join(dir, "beam.kratosrun.json"), "utf8"));
  assert.equal(recorded.status, "cancelled");
  assert.equal(recorded.stopGuard, "divergence");
  assert.match(recorded.message, /divergence watchdog fired/);
  const status = (await caseStatus({ meshPath: mesh })) as { status: string; stopGuard?: string };
  assert.equal(status.status, "cancelled");
  assert.equal(status.stopGuard, "divergence");
});

test("case_run stops a hanging run at the wall-clock limit", async () => {
  const { mesh } = runFixture("setTimeout(function () {}, 60000);");
  const res = (await caseRun(runArgs(mesh, { guards: { wallClockLimitSeconds: 1 }, waitSeconds: 8 }))) as {
    status: string;
    stopped: boolean;
    stopGuard?: string;
    message?: string;
    pid: number;
  };
  assert.equal(res.status, "cancelled");
  assert.equal(res.stopGuard, "wallClock");
  assert.match(res.message ?? "", /wall-clock guard fired/i);
  assert.equal(isPidAlive(res.pid), false);
});

test("case_stop says so rather than pretending when there is nothing to stop", async () => {
  const dir = tmpDir();
  const mesh = path.join(dir, "beam.mdpa");
  fs.writeFileSync(mesh, MDPA_3D);
  const none = (await caseStop({ meshPath: mesh })) as { stopped: boolean; status: string };
  assert.equal(none.stopped, false);
  assert.equal(none.status, "none");

  const { mesh: done } = runFixture("process.exit(0);");
  await caseRun(runArgs(done));
  const ended = (await caseStop({ meshPath: done })) as { stopped: boolean; message?: string };
  assert.equal(ended.stopped, false);
  assert.match(ended.message ?? "", /already ended/);
});

test("case_run's reply survives the JSON round trip register.ts performs", async () => {
  // The first handler to hold a live object (a RunHandle, an fd) — this is what
  // catches one leaking into the blob.
  const { mesh } = runFixture("process.exit(0);");
  const res = await caseRun(runArgs(mesh));
  assert.deepEqual(JSON.parse(JSON.stringify(res)), res);
});

test("case_status reports no run before one has ever happened", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const res = (await caseStatus({ meshPath: src })) as {
    status: string;
    output: { fileCount: number };
  };
  assert.equal(res.status, "none");
  assert.equal(res.output.fileCount, 0);
});

test("case_status reconciles a stale 'running' record against the OS", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const sidecar = path.join(dir, "beam.kratosrun.json");

  // A record left behind by a window that went away, naming a pid that is gone.
  fs.writeFileSync(
    sidecar,
    JSON.stringify({
      version: 1,
      runId: "r1",
      stem: "beam",
      meshFile: src,
      status: "running",
      launchMode: "output",
      argv: ["python3", "MainKratos.py"],
      startedAt: 1,
      pid: 0x7ffffff0,
      launchedBy: "extension",
    })
  );
  const gone = (await caseStatus({ meshPath: src })) as {
    status: string;
    message: string;
  };
  // Never echoed back as "running": that would claim a liveness nothing checked.
  assert.equal(gone.status, "orphaned");
  assert.match(gone.message, /no exit code/);

  // A live pid is a maybe, not a yes — pids are reused.
  fs.writeFileSync(
    sidecar,
    JSON.stringify({
      version: 1,
      runId: "r2",
      stem: "beam",
      meshFile: src,
      status: "running",
      launchMode: "output",
      argv: ["python3", "MainKratos.py"],
      startedAt: 1,
      pid: process.pid,
      launchedBy: "extension",
    })
  );
  const live = (await caseStatus({ meshPath: src })) as {
    status: string;
    message: string;
  };
  assert.equal(live.status, "detached");
  assert.match(live.message, /may still be running/);
});

// --- case_convergence --------------------------------------------------------

const CONVERGENCE_FIXTURES = path.resolve(__dirname, "../../src/test/fixtures/convergence");

function convergenceCase(fixture: string, sidecarStatus?: string): { dir: string; src: string } {
  const dir = tmpDir();
  const src = writeFixture(dir);
  fs.copyFileSync(path.join(CONVERGENCE_FIXTURES, fixture), path.join(dir, "kkss-convergence-v2.jsonl"));
  if (sidecarStatus) {
    fs.writeFileSync(
      path.join(dir, "beam.kratosrun.json"),
      JSON.stringify({
        version: 1, runId: "r1", stem: "beam", meshFile: src, status: sidecarStatus, launchMode: "output",
        argv: ["python3", "MainKratos.py"], startedAt: 1, endedAt: 2, exitCode: 0, launchedBy: "extension",
      })
    );
  }
  return { dir, src };
}

test("case_convergence reads a completed run's history and CSV", async () => {
  const { dir, src } = convergenceCase("converged.jsonl", "finished");
  const csv = path.join(dir, "conv.csv");
  const res = (await caseConvergence({ meshPath: src, outputPath: csv })) as {
    available: boolean;
    summary: { verdict: string; steps: number; completed: boolean };
    rows: { step: number; residual: number | null }[];
    decimated: boolean;
    csv: string;
  };
  assert.equal(res.available, true);
  assert.equal(res.summary.verdict, "converged");
  assert.equal(res.summary.steps, 3);
  assert.equal(res.rows.length, 3);
  assert.equal(res.decimated, false);
  assert.equal(res.csv, csv);
  assert.equal(fs.readFileSync(csv, "utf8").trim().split("\n").length, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(res)), res);
});

test("case_convergence never upgrades a cancelled or orphaned run to converged", async () => {
  const cancelled = convergenceCase("killed.jsonl", "cancelled");
  const res = (await caseConvergence({ meshPath: cancelled.src })) as { summary: { verdict: string }; warnings: string[] };
  assert.equal(res.summary.verdict, "incomplete");
  assert.ok(res.warnings.some((w) => /incomplete/.test(w)));
  const errored = convergenceCase("solver_error.jsonl", "failed");
  const err = (await caseConvergence({ meshPath: errored.src })) as { summary: { verdict: string; last: { residual: number | null; error: string } } };
  assert.equal(err.summary.verdict, "solver-error");
  assert.equal(err.summary.last.residual, null);
});

test("case_convergence limits rows and says it decimated", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const lines: string[] = [];
  for (let i = 1; i <= 100; i++) {
    lines.push(JSON.stringify({ adapter: "kkss.structural-convergence", version: 2, event: "step", iteration: i, time: i / 10, converged: true, residual: 1 / i }));
  }
  fs.writeFileSync(path.join(dir, "kkss-convergence-v2.jsonl"), lines.join("\n") + "\n");
  const res = (await caseConvergence({ meshPath: src, limit: 10 })) as { rows: unknown[]; rowsTotal: number; decimated: boolean };
  assert.equal(res.rows.length, 10);
  assert.equal(res.rowsTotal, 100);
  assert.equal(res.decimated, true);
});

test("case_convergence reports a case with no monitor file, and rejects a non-csv output", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const none = (await caseConvergence({ meshPath: src })) as { available: boolean; reason: string };
  assert.equal(none.available, false);
  assert.match(none.reason, /No convergence file/);
  // A file that cannot be read is not the same as one that is missing.
  fs.mkdirSync(path.join(path.dirname(src), "kkss-convergence-v2.jsonl"));
  const unreadable = (await caseConvergence({ meshPath: src })) as { available: boolean; reason: string };
  assert.equal(unreadable.available, false);
  assert.match(unreadable.reason, /could not be read/);
  const { src: other } = convergenceCase("converged.jsonl");
  await assert.rejects(caseConvergence({ meshPath: other, outputPath: path.join(dir, "x.txt") }), /\.csv/);
});

test("case_status carries a compact convergence summary when the monitor file exists", async () => {
  const { src } = convergenceCase("not_converged.jsonl", "finished");
  const res = (await caseStatus({ meshPath: src })) as { convergence?: { verdict: string; lastStep: number; lastResidual: number } };
  assert.equal(res.convergence?.verdict, "not-converged");
  assert.equal(res.convergence?.lastStep, 3);
  assert.equal(res.convergence?.lastResidual, 5);
});

// --- case_monitors -----------------------------------------------------------

test("case_monitors saves, lists, evaluates, exports and removes a point monitor", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  fs.mkdirSync(path.join(dir, "vtk_output"));
  for (const f of ["Main_0_2.vtk", "Main_0_4.vtk", "Main_0_6.vtk"]) {
    fs.copyFileSync(path.resolve(__dirname, "../../example/VTK", f), path.join(dir, "vtk_output", f));
  }
  const monitor = { id: "p4", name: "Pressure n4", source: { type: "history", kind: "Nodal", entityId: 4, variable: "PRESSURE" } };
  assert.equal(((await caseMonitors({ meshPath: src })) as { exists: boolean }).exists, false);
  const set = (await caseMonitors({ meshPath: src, action: "set", monitor })) as { saved: string; replaced: boolean; monitors: number };
  assert.deepEqual([set.saved, set.replaced, set.monitors], ["p4", false, 1]);
  assert.equal(((await caseMonitors({ meshPath: src, action: "set", monitor: { ...monitor, name: "again" } })) as { replaced: boolean }).replaced, true);
  const listed = (await caseMonitors({ meshPath: src, action: "list" })) as { monitors: { name: string }[] };
  assert.equal(listed.monitors[0].name, "again");

  const csv = path.join(dir, "m.csv");
  const sidecar = fs.readFileSync(path.join(dir, "beam.kratosmonitors.json"), "utf8");
  const ev = (await caseMonitors({ meshPath: src, action: "evaluate", outputPath: csv })) as {
    available: boolean; savedFrames: number; partial: boolean; csv: string;
    monitors: { rows: { frame: number; values: (number | null)[] }[]; decimated: boolean; last: { values: number[] } }[];
  };
  assert.equal(ev.available, true);
  assert.equal(ev.savedFrames, 3);
  assert.deepEqual(ev.monitors[0].rows.map((r) => Number((r.values[0] as number).toFixed(3))), [0.716, 3.032, 6.948]);
  assert.equal(fs.readFileSync(csv, "utf8").trimEnd().split("\n").length, 4);
  assert.equal(fs.readFileSync(path.join(dir, "beam.kratosmonitors.json"), "utf8"), sidecar, "evaluate is read-only");

  const thin = (await caseMonitors({ meshPath: src, action: "evaluate", limit: 2 })) as { monitors: { rows: unknown[]; rowsTotal: number; decimated: boolean }[] };
  assert.deepEqual([thin.monitors[0].rows.length, thin.monitors[0].rowsTotal, thin.monitors[0].decimated], [2, 3, true]);

  assert.equal(((await caseMonitors({ meshPath: src, action: "remove", id: "p4" })) as { monitors: number }).monitors, 0);
  await assert.rejects(caseMonitors({ meshPath: src, action: "remove", id: "p4" }), /No monitor/);
});

test("case_monitors refuses an invalid definition, a non-csv path and a missing mesh", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  await assert.rejects(caseMonitors({ meshPath: src, action: "set", monitor: { id: "x", source: { type: "region", kind: "Nodal", variable: "V", operation: "median" } } }), /operation/);
  assert.equal(fs.existsSync(path.join(dir, "beam.kratosmonitors.json")), false, "a refused set writes nothing");
  await assert.rejects(caseMonitors({ meshPath: src, action: "evaluate", outputPath: path.join(dir, "x.txt") }), /\.csv/);
  await assert.rejects(caseMonitors({ meshPath: path.join(dir, "ghost.mdpa") }), /not found/);
  const none = (await caseMonitors({ meshPath: src, action: "evaluate" })) as { available: boolean; reason: string };
  assert.equal(none.available, false);
  assert.match(none.reason, /No monitors/);
});

test("case_status summarises vtk_output with the same numeric step ordering", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  fs.mkdirSync(path.join(dir, "vtk_output"));
  for (const n of ["2", "4", "10"]) {
    fs.writeFileSync(path.join(dir, "vtk_output", `beam_0_${n}.vtu`), "");
  }
  fs.writeFileSync(
    path.join(dir, "beam.kratosrun.json"),
    JSON.stringify({
      version: 1,
      runId: "r3",
      stem: "beam",
      meshFile: src,
      status: "finished",
      launchMode: "output",
      argv: ["python3", "MainKratos.py"],
      startedAt: 1,
      endedAt: 2,
      exitCode: 0,
      launchedBy: "extension",
    })
  );
  const res = (await caseStatus({ meshPath: src })) as {
    status: string;
    exitCode: number;
    output: { fileCount: number; latestStep: string; steps: number };
  };
  assert.equal(res.status, "finished");
  assert.equal(res.exitCode, 0);
  assert.equal(res.output.fileCount, 3);
  // 10, not 4 — the same numeric ordering the viewer uses.
  assert.equal(res.output.latestStep, "10");
  assert.equal(res.output.steps, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(res)), res);
});

test("problemtype_list returns built-ins and surfaces workspace load failures", async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, "broken.js"), "this is not a problemtype");
  const result = (await problemtypeList({ workspaceDirs: [dir] })) as {
    problemtypes: { id?: string; source: string; error?: string }[];
  };
  const ids = result.problemtypes.map((p) => p.id);
  assert.ok(ids.includes("structural"));
  assert.ok(ids.includes("fluid"));
  const broken = result.problemtypes.find((p) => p.error);
  assert.ok(broken, "broken.js should surface as an error entry");
  assert.equal(broken.source, "js");
});

test("problemtype_list reports family and domains for the GiD-aligned and coupled built-ins", async () => {
  const result = (await problemtypeList({})) as {
    problemtypes: { id?: string; family?: string; domains?: { id: string; mdpaSuffix: string }[] }[];
  };
  const byId = new Map(result.problemtypes.map((p) => [p.id, p]));
  for (const id of ["compressibleFluid", "embeddedFluid", "freeSurface", "buoyancy", "conjugateHeatTransfer", "thermoMechanical", "fsi"]) {
    assert.ok(byId.has(id), `${id} is listed`);
  }
  assert.equal(byId.get("structural")?.family, "solid");
  assert.equal(byId.get("fsi")?.family, "coupled");
  assert.equal(byId.get("thermoMechanical")?.family, "coupled");
  assert.deepEqual(byId.get("fsi")?.domains?.map((d) => d.mdpaSuffix), ["Fluid", "Structural"]);
  assert.deepEqual(byId.get("conjugateHeatTransfer")?.domains?.map((d) => d.mdpaSuffix), ["Fluid", "Solid"]);
  assert.deepEqual(byId.get("thermoMechanical")?.domains?.map((d) => d.mdpaSuffix), ["Structural", "Thermal"]);
  const described = (await problemtypeDescribe({ problemtype: "fsi" })) as {
    declaration: { domains: { id: string }[]; conditions: { id: string }[] };
  };
  assert.ok(described.declaration.domains.length === 2);
  assert.ok(described.declaration.conditions.some((c) => c.id === "fluidInterface"));
});

test("problemtype_describe returns the declaration plus a default state", async () => {
  const result = (await problemtypeDescribe({ problemtype: "structural" })) as {
    declaration: { id: string; conditions: { id: string }[] };
    defaultState: { problemtypeId: string; version: number };
    contactFormulations?: string[];
  };
  assert.equal(result.declaration.id, "structural");
  assert.ok(result.declaration.conditions.some((c) => c.id === "displacement"));
  assert.equal(result.defaultState.problemtypeId, "structural");
  // Roadmap item 55: the formulations the state's contact pairs may take, listed
  // for structural and absent for a problemtype without contact.
  assert.deepEqual(result.contactFormulations, ["tie", "frictionless", "frictional", "penalty"]);
  const fsi = (await problemtypeDescribe({ problemtype: "fsi" })) as { contactFormulations?: string[] };
  assert.equal(fsi.contactFormulations, undefined);
  await assert.rejects(problemtypeDescribe({ problemtype: "nope" }), /Unknown problemtype.*structural/s);
});

test("case_write_state + case_validate round-trip; bad paths become issues", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const write = (await caseWriteState({ meshPath: src, state: structuralState() })) as {
    casePath: string;
  };
  assert.equal(write.casePath, path.join(dir, "beam.kratoscase.json"));
  const ok = (await caseValidate({ meshPath: src })) as { ok: boolean; issues: string[] };
  assert.deepEqual(ok.issues, []);
  assert.equal(ok.ok, true);
  const contents = (ok as unknown as { materialContents: { smpPath: string; rows: { id: string; status: string }[] }[] }).materialContents;
  assert.ok(contents.length >= 1);
  assert.ok(contents[0].rows.some((r) => r.id === "YOUNG_MODULUS" && r.status === "provided"));
  const bad = structuralState();
  bad.assignments.push({ conditionId: "nope", smpPath: "Missing/Part", values: {} });
  const invalid = (await caseValidate({ meshPath: src, state: bad })) as {
    ok: boolean;
    issues: string[];
  };
  assert.equal(invalid.ok, false);
  assert.ok(invalid.issues.some((i) => i.includes('"nope"')));
  assert.ok(invalid.issues.some((i) => i.includes("Missing/Part")));
});

test("case_validate publishes the wavelength rule only from explicit inputs (roadmap item 33)", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const none = (await caseValidate({ meshPath: src, state: structuralState() })) as Record<string, unknown>;
  assert.equal("wavelengthAdvice" in none, false);
  const withF = (await caseValidate({ meshPath: src, state: structuralState(), frequency: 100, waveSpeed: 340 })) as {
    wavelengthAdvice: { maxElementSize: number; inputs: { wavelength: number; pointsPerWavelength: number } };
  };
  assert.ok(Math.abs(withF.wavelengthAdvice.maxElementSize - 0.68) < 1e-12);
  assert.equal(withF.wavelengthAdvice.inputs.wavelength, 3.4);
  const direct = (await caseValidate({ meshPath: src, state: structuralState(), wavelength: 2, pointsPerWavelength: 10 })) as {
    wavelengthAdvice: { maxElementSize: number };
  };
  assert.ok(Math.abs(direct.wavelengthAdvice.maxElementSize - 0.2) < 1e-12);
});

test("case_validate returns structured findings; ok means Generate would succeed", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const clean = (await caseValidate({ meshPath: src, state: structuralState() })) as {
    ok: boolean;
    counts: { error: number; warning: number; info: number };
    findings: { severity: string; code: string; target?: { smpPath?: string } }[];
    advisories: string[];
  };
  assert.equal(clean.ok, true);
  assert.equal(clean.counts.error, 0);
  assert.equal(clean.findings.filter((f) => f.severity !== "error").length, clean.advisories.length);

  const bad = structuralState();
  bad.assignments.push({ conditionId: "displacement", smpPath: "Missing/Part", values: {} });
  const r = (await caseValidate({ meshPath: src, state: bad })) as typeof clean;
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((f) => f.code === "smp-missing" && f.target?.smpPath === "Missing/Part"));
  // Mesh-quality checks can be switched off.
  const noQuality = (await caseValidate({ meshPath: src, state: structuralState(), quality: false })) as typeof clean;
  assert.equal(noQuality.findings.some((f) => f.code.startsWith("quality") || f.code === "isolated-nodes"), false);
});

test("case_validate reports bad fluid time-stepping values", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const state = defaultCaseState(fluid.decl);
  const bad = structuredClone(state) as CaseState;
  (bad.values.problem as Record<string, unknown>).timeStepMode = "adaptive";
  (bad.values.problem as Record<string, unknown>).minDeltaTime = 0.5;
  (bad.values.problem as Record<string, unknown>).maxDeltaTime = 1e-4;
  const r = (await caseValidate({ meshPath: src, state: bad })) as { ok: boolean; issues: string[] };
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => /exceeds Max/.test(i)));
});

test("material_preset_list reports the shipped catalog, filtered by law", async () => {
  const all = (await materialPresetList({})) as {
    count: number;
    presets: { id: string; laws: string[]; source: { name: string }; reference?: { temperature?: number; note?: string } }[];
  };
  assert.ok(all.count >= 50);
  for (const p of all.presets) {
    assert.ok(p.source.name.length > 0, `${p.id} has no source`);
    assert.ok(
      p.reference?.temperature !== undefined || p.reference?.note,
      `${p.id} has no reference conditions`
    );
  }
  const fluidOnly = (await materialPresetList({ law: "newtonian_3d" })) as { count: number };
  assert.ok(fluidOnly.count >= 2);
  const structuralOnly = (await materialPresetList({ law: "linear_elastic_3d" })) as {
    count: number;
    presets: { id: string }[];
  };
  assert.ok(structuralOnly.count >= 10, "the structural laws have shipped rows");
  assert.ok(
    !structuralOnly.presets.some((p) => p.id === "water-liquid-20c"),
    "a fluid row must not be offered to a structural law"
  );
  await assert.rejects(
    materialPresetList({ preset: "water-liquid-20c", law: "linear_elastic_3d" }),
    /None of them declares compatibility/
  );
  const one = (await materialPresetList({ preset: "water-liquid-20c" })) as {
    presets: { values: Record<string, number> }[];
  };
  assert.equal(one.presets.length, 1);
  assert.equal(one.presets[0].values.DENSITY, 998.2);
});

test("material_preset_import installs a user row and it round-trips back through the list", async () => {
  const root = tmpDir();
  const source = path.join(root, "oil.json");
  fs.writeFileSync(
    source,
    JSON.stringify({
      version: 1,
      presets: [
        {
          id: "engine-oil-40c",
          name: "Engine oil (40 °C)",
          laws: ["newtonian_3d"],
          values: { DENSITY: 876, KINEMATIC_VISCOSITY: 1e-4 },
          units: { DENSITY: "kg/m³", KINEMATIC_VISCOSITY: "m²/s" },
          reference: { temperature: 40, temperatureUnit: "C" },
          source: { name: "ISO 3448 VG 100", version: "1992" },
        },
      ],
    })
  );
  const imported = (await materialPresetImport({ path: source, workspaceDirs: [root] })) as {
    written: string;
    imported: { id: string }[];
  };
  assert.equal(imported.imported[0].id, "engine-oil-40c");
  assert.equal(path.basename(imported.written), "engine-oil-40c.json");

  const listed = (await materialPresetList({ preset: "engine-oil-40c", workspaceDirs: [root] })) as {
    presets: { origin: string; file: string }[];
  };
  assert.equal(listed.presets[0].origin, "user");
  assert.equal(listed.presets[0].file, imported.written);

  // Re-importing the identical file is fine; a different file with the same id
  // is the collision that would lose a hand-written row.
  await assert.doesNotReject(materialPresetImport({ path: source, workspaceDirs: [root] }));
  const other = path.join(root, "other.json");
  fs.writeFileSync(other, JSON.stringify({ id: "engine-oil-40c", name: "different", values: { DENSITY: 1 }, source: { name: "s" } }));
  await assert.rejects(materialPresetImport({ path: other, workspaceDirs: [root] }), /already exists/);

  // A file with no usable row is refused outright — nothing lands in the library.
  const junk = path.join(root, "junk.json");
  fs.writeFileSync(junk, "{");
  await assert.rejects(materialPresetImport({ path: junk, workspaceDirs: [root] }), /No usable preset/);
  await assert.rejects(materialPresetImport({ path: source }), /workspaceDirs` is required/);
});

test("case_material_assign applies a preset as a snapshot the library cannot rewrite", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const library = path.join(dir, ".kratos", "materials");
  fs.mkdirSync(library, { recursive: true });
  const libraryFile = path.join(library, "water.json");
  fs.writeFileSync(
    libraryFile,
    JSON.stringify({
      version: 1,
      presets: [
        {
          id: "water-liquid-20c",
          name: "Water (liquid, 20 °C)",
          laws: ["newtonian_3d", "newtonian_2d"],
          values: { DENSITY: 998.2, KINEMATIC_VISCOSITY: 1.004e-6 },
          units: { DENSITY: "kg/m³", KINEMATIC_VISCOSITY: "m²/s" },
          source: { name: "IAPWS" },
        },
      ],
    })
  );
  const assigned = (await caseMaterialAssign({
    meshPath: src,
    lawId: "newtonian_3d",
    smpPath: "Parts/Solid",
    preset: "water-liquid-20c",
    problemtype: "fluid",
    workspaceDirs: [dir],
  })) as {
    casePath: string;
    values: Record<string, number>;
    derived?: { variable: string; formula: string }[];
    preset: { id: string; source: { name: string } };
  };
  assert.equal(assigned.values.DENSITY, 998.2);
  assert.equal(assigned.values.DYNAMIC_VISCOSITY, 998.2 * 1.004e-6);
  assert.equal(assigned.derived?.[0].variable, "DYNAMIC_VISCOSITY");
  assert.equal(assigned.preset.id, "water-liquid-20c");
  assert.equal(assigned.preset.source.name, "IAPWS", "the case records where the numbers came from");

  // Now the library moves on: a corrected density, a new version.
  fs.writeFileSync(
    libraryFile,
    JSON.stringify({
      version: 1,
      presets: [
        {
          id: "water-liquid-20c",
          name: "Water (liquid, 20 °C)",
          laws: ["newtonian_3d", "newtonian_2d"],
          values: { DENSITY: 998.21, KINEMATIC_VISCOSITY: 1.004e-6 },
          units: { DENSITY: "kg/m³", KINEMATIC_VISCOSITY: "m²/s" },
          version: "2",
          source: { name: "IAPWS" },
        },
      ],
    })
  );
  // The case is untouched and still valid; re-applying is an explicit act.
  const onDisk = JSON.parse(fs.readFileSync(assigned.casePath, "utf8"));
  assert.equal(onDisk.materials[0].values.DENSITY, 998.2);
  assert.equal(onDisk.materials[0].preset.values.DENSITY, 998.2);
  assert.deepEqual(((await caseValidate({ meshPath: src })) as { issues: string[] }).issues, []);

  const reapplied = (await caseMaterialAssign({
    meshPath: src,
    lawId: "newtonian_3d",
    smpPath: "Parts/Solid",
    preset: "water-liquid-20c",
    problemtype: "fluid",
    workspaceDirs: [dir],
  })) as { values: Record<string, number>; preset: { version?: string } };
  assert.equal(reapplied.values.DENSITY, 998.21);
  assert.equal(reapplied.preset.version, "2");
});

test("case_material_assign refuses what the generator would refuse, and replaces per part", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  await assert.rejects(
    caseMaterialAssign({ meshPath: src, lawId: "nope", smpPath: "Parts/Solid", values: { DENSITY: 1 }, problemtype: "fluid" }),
    /declares no material law "nope"/
  );
  await assert.rejects(
    caseMaterialAssign({ meshPath: src, lawId: "newtonian_3d", smpPath: "Parts/Solid", values: { DENSITY: -1 }, problemtype: "fluid" }),
    /must be greater than zero/
  );
  await assert.rejects(
    caseMaterialAssign({ meshPath: src, lawId: "newtonian_3d", smpPath: "Parts/Solid", preset: "water-liquid-20c", problemtype: "structural" }),
    /declares no material law "newtonian_3d"/
  );
  await assert.rejects(
    caseMaterialAssign({ meshPath: src, lawId: "newtonian_3d", smpPath: "Parts/Solid", problemtype: "fluid" }),
    /either `preset` .* or `values`/
  );

  // One material per SubModelPart: a second assignment replaces the first.
  await caseMaterialAssign({ meshPath: src, lawId: "newtonian_3d", smpPath: "Parts/Solid", values: { DENSITY: 1000, DYNAMIC_VISCOSITY: 1e-3 }, problemtype: "fluid" });
  const second = (await caseMaterialAssign({ meshPath: src, lawId: "newtonian_3d", smpPath: "Parts/Solid", preset: "water-liquid-20c", problemtype: "fluid" })) as {
    state: CaseState;
  };
  assert.equal(second.state.materials.length, 1);
  assert.equal(second.state.materials[0].preset?.id, "water-liquid-20c");
  // case_validate agrees with the assignment: the case is now clean.
  assert.deepEqual(((await caseValidate({ meshPath: src })) as { issues: string[] }).issues, []);
});

test("case_validate reports the material problems the generator refuses on", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const bad = structuralState();
  bad.materials[0].values.DENSITY = 0;
  const issues = ((await caseValidate({ meshPath: src, state: bad })) as { issues: string[] }).issues;
  assert.ok(issues.some((i: string) => i.includes("must be greater than zero")));

  const wrongLaw = structuralState();
  wrongLaw.materials[0].lawId = "newtonian_3d";
  const wrongIssues = ((await caseValidate({ meshPath: src, state: wrongLaw })) as { issues: string[] }).issues;
  assert.ok(wrongIssues.some((i: string) => i.includes('material law "newtonian_3d" is not declared')));

  // ...and generating it fails, rather than writing a case Kratos cannot run.
  await assert.rejects(
    caseGenerate({ meshPath: src, state: wrongLaw }),
    /material law "newtonian_3d" is not declared/
  );
});

test("case_generate writes the case files and the adapted _case.mdpa", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const result = (await caseGenerate({ meshPath: src, state: structuralState() })) as {
    written: string[];
    renames: { from: string; to: string }[];
    problemtype: string;
    preparation: { version: number; sourceMesh: { revision: string }; solverMesh: { revision: string }; inputs: { name: string; revision: string }[] };
  };
  assert.equal(result.problemtype, "structural");
  const names = result.written.map((p) => path.basename(p));
  assert.ok(names.includes("ProjectParameters.json"));
  assert.ok(names.includes("StructuralMaterials.json"));
  assert.ok(names.includes("MainKratos.py"));
  // Structural declares meshNaming, so Element3D4N is renamed and a copy written.
  assert.ok(result.renames.length > 0);
  assert.ok(names.includes("beam_case.mdpa"));
  assert.equal(result.preparation.version, 1);
  assert.ok(/^[a-f0-9]{64}$/.test(result.preparation.sourceMesh.revision));
  assert.ok(/^[a-f0-9]{64}$/.test(result.preparation.solverMesh.revision));
  assert.equal(result.preparation.inputs.some(input => input.name === "MainKratos.py"), true);
  const pp = JSON.parse(fs.readFileSync(path.join(dir, "ProjectParameters.json"), "utf8"));
  assert.equal(pp.solver_settings.model_import_settings.input_filename, "beam_case");
  assert.match(fs.readFileSync(path.join(dir, "beam_case.mdpa"), "utf8"), /Begin Properties 0/);
  // Original mesh untouched.
  assert.equal(fs.readFileSync(src, "utf8"), MDPA_3D);
});

test("case_generate converts a non-.mdpa mesh to a _case.mdpa", async () => {
  const dir = tmpDir();
  // The .vtu round trip turns every block into generic VtkCell element blocks,
  // so the conversion source carries no condition blocks: a triangle element
  // block is not something any solid formulation can name.
  const src = path.join(dir, "solid.mdpa");
  fs.writeFileSync(src, MDPA_3D.replace(/Begin Conditions SurfaceCondition3D3N[\s\S]*?End Conditions\n/, ""));
  const vtu = path.join(dir, "beam.vtu");
  await meshConvert({ path: src, outputPath: vtu });
  const result = (await caseGenerate({ meshPath: vtu, state: structuralState() })) as {
    written: string[];
    warnings: string[];
  };
  const names = result.written.map((p) => path.basename(p));
  // Always converted: the solver reads .mdpa, and there is no source .mdpa.
  assert.ok(names.includes("beam_case.mdpa"));
  const pp = JSON.parse(fs.readFileSync(path.join(dir, "ProjectParameters.json"), "utf8"));
  assert.equal(pp.solver_settings.model_import_settings.input_filename, "beam_case");
  // The .vtu round trip drops the SubModelParts, so Generate says the
  // assignments have nothing to attach to rather than failing silently.
  assert.ok(result.warnings.some((w) => w.includes("no SubModelParts")));
  // The source mesh is untouched.
  assert.ok(fs.existsSync(vtu));
});

test("case_generate without state falls back to problemtype defaults", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const result = (await caseGenerate({ meshPath: src, problemtype: "structural" })) as {
    warnings: string[];
  };
  assert.ok(result.warnings.some((w) => w.includes("defaults")));
  await assert.rejects(caseGenerate({ meshPath: writeFixture(dir, "other.mdpa") }), /problemtype/);
});

test("problem_pack bundles mesh, case, recipe and generated files; problem_unpack restores them", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  await caseWriteState({ meshPath: src, state: structuralState() });
  await caseGenerate({ meshPath: src, state: structuralState() });
  fs.writeFileSync(
    path.join(dir, "beam.ops.json"),
    serializeOps([{ op: "scale", sx: 2, sy: 2, sz: 2 }], "beam.mdpa")
  );

  const packed = (await problemPack({ meshPath: src })) as {
    archivePath: string;
    files: string[];
    manifest: { mesh: string; ops?: string; case?: string; generated: string[] };
  };
  assert.equal(packed.archivePath, path.join(dir, "beam.kratosproblem.zip"));
  assert.equal(packed.manifest.mesh, "beam.mdpa");
  assert.equal(packed.manifest.ops, "beam.ops.json");
  assert.equal(packed.manifest.case, "beam.kratoscase.json");
  // The materials file is discovered through ProjectParameters.json.
  assert.ok(packed.manifest.generated.includes("StructuralMaterials.json"));
  assert.ok(packed.manifest.generated.includes("beam_case.mdpa"));
  assert.ok(packed.files.includes("MainKratos.py"));

  const dest = path.join(tmpDir(), "restored");
  const unpacked = (await problemUnpack({ archivePath: packed.archivePath, destDir: dest })) as {
    meshPath?: string;
    opsRecipePath?: string;
    extracted: string[];
  };
  assert.equal(unpacked.meshPath, path.join(dest, "beam.mdpa"));
  assert.equal(unpacked.opsRecipePath, path.join(dest, "beam.ops.json"));
  assert.equal(fs.readFileSync(path.join(dest, "beam.mdpa"), "utf8"), MDPA_3D);
  assert.ok(fs.existsSync(path.join(dest, "ProjectParameters.json")));
  // The manifest stays archive metadata — not extracted.
  assert.ok(!unpacked.extracted.includes("kratosproblem.json"));

  // A second unpack into the same folder refuses without overwrite.
  await assert.rejects(
    problemUnpack({ archivePath: packed.archivePath, destDir: dest }),
    /overwrite/
  );
  await problemUnpack({ archivePath: packed.archivePath, destDir: dest, overwrite: true });

  // The bundled recipe replays through mesh_transform.
  const out = path.join(dest, "beam_scaled.mdpa");
  await meshTransform({ path: unpacked.meshPath!, recipePath: unpacked.opsRecipePath!, outputPath: out });
  const scaled = parseMdpa(fs.readFileSync(out, "utf8"));
  assert.equal(scaled.bounds.max[0], 2);
});

test("case_estimate_timestep: guidance from arguments, unavailable without velocity, writes nothing", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const before = fs.readdirSync(dir).sort();
  const r = (await caseEstimateTimestep({
    meshPath: src,
    refVelocity: 2,
    courant: 1,
    safety: 1,
    endTime: 1,
    outputInterval: 0.5,
  })) as { estimate: { available: boolean; dt?: number; frames?: number; steps?: number } };
  assert.equal(r.estimate.available, true);
  assert.ok((r.estimate.dt ?? 0) > 0);
  assert.equal(r.estimate.frames, 3);
  assert.equal(r.estimate.steps, Math.ceil(1 / (r.estimate.dt as number)));
  const none = (await caseEstimateTimestep({ meshPath: src })) as { estimate: { available: boolean } };
  assert.equal(none.estimate.available, false);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
});

test("plot_preset monitorPair pairs two monitors by step and runs through plot_dataset", async () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, "vtk_output"));
  for (const f of ["Main_0_2.vtk", "Main_0_4.vtk", "Main_0_6.vtk"]) {
    fs.copyFileSync(path.resolve(__dirname, "../../example/VTK", f), path.join(dir, "vtk_output", f));
  }
  const mesh = path.join(dir, "beam.mdpa");
  fs.writeFileSync(mesh, "Begin Nodes\nEnd Nodes\n");
  const monitorA = { id: "pa", name: "Pressure n4", source: { type: "history", kind: "Nodal", entityId: 4, variable: "PRESSURE" } };
  const monitorB = { id: "db", name: "Disp-x n2", source: { type: "history", kind: "Nodal", entityId: 2, variable: "DISPLACEMENT", component: 0 } };
  const plain = (await plotPreset({
    preset: "monitorPair",
    params: { path: mesh, monitorA, monitorB },
  })) as { recipe: { sources: { id: string }[]; series: { id: string; x: string; y: string }[] } };
  assert.deepEqual(plain.recipe.sources.map((s) => s.id), ["pair"]);
  assert.equal(plain.recipe.series[0].x, "x");
  assert.equal(plain.recipe.series[0].y, "y");
  // plot_dataset accepts the paired recipe (the item's MCP contract).
  const evaluated = (await plotPreset({
    preset: "monitorPair",
    params: { path: mesh, monitorA, monitorB },
    evaluate: true,
  })) as { series: { id: string; points: { x: number | null; y: number | null }[] }[] };
  const pts = evaluated.series[0].points;
  assert.ok(pts.length >= 3);
  assert.ok(pts.every((p) => p.x !== null && p.y !== null), "every shared step has both values");
  const viaDataset = (await plotDataset({ recipe: (plain as { recipe: unknown }).recipe })) as unknown as { series: { points: unknown[] }[] };
  assert.equal(viaDataset.series[0].points.length, pts.length);
  // A monitor with no rows is refused by name instead of an empty chart.
  await assert.rejects(
    plotPreset({ preset: "monitorPair", params: { path: mesh, monitorA, monitorB: { id: "ghost", name: "Ghost", source: { type: "history", kind: "Nodal", entityId: 999999, variable: "NOPE" } } } }),
    /Ghost|nothing|empty/i
  );
});

test("case_estimate_timestep suggests an end time and warns outside the band", async () => {
  const dir = tmpDir();
  const src = writeFixture(dir);
  const r = (await caseEstimateTimestep({
    meshPath: src,
    refVelocity: 2,
    courant: 1,
    safety: 1,
    endTime: 0.01,
    flowThroughs: 2,
  })) as {
    estimate: {
      available: boolean;
      flowThroughTime?: number;
      suggestion?: { endTime: number; flowThroughs: number; steps: number };
      endTimeWarning?: string;
    };
  };
  assert.equal(r.estimate.available, true);
  assert.equal(r.estimate.suggestion?.flowThroughs, 2);
  assert.ok(Math.abs((r.estimate.suggestion?.endTime ?? 0) - 2 * (r.estimate.flowThroughTime ?? 0)) < 1e-9);
  assert.match(r.estimate.endTimeWarning ?? "", /may not have crossed/);
});

test("integral tools default the revolve axis from the saved case formulation (roadmap item 44 tail)", async () => {
  const dir = tmpDir();
  const file = path.join(dir, "rect.mdpa");
  fs.writeFileSync(file, "Begin Nodes\n1 0 0 0\n2 2 0 0\n3 2 3 0\n4 0 3 0\nEnd Nodes\nBegin Elements Element2D3N\n1 1 1 2 3\n2 1 1 3 4\nEnd Elements\nBegin ElementalData P\n1 1\n2 1\nEnd ElementalData\n");
  const writeCase = (problemtypeId: string, values: object) =>
    fs.writeFileSync(path.join(dir, "rect.kratoscase.json"), JSON.stringify({ version: 1, problemtypeId, values, assignments: [], materials: [], output: {} }));

  // Fluid axisymmetric (radius = y in Kratos) -> revolve about x by default.
  writeCase("fluid", { problem: { strategy: "monolithic", elementType: "axisymmetric" } });
  const fluidInfo = (await meshInfo({ path: file })) as { measure: { kind: string; value: number; revolvedAbout?: string }; revolveAboutSource?: string };
  assert.equal(fluidInfo.measure.kind, "volume");
  assert.equal(fluidInfo.measure.revolvedAbout, "x");
  assert.equal(fluidInfo.revolveAboutSource, "case formulation");
  const fluidInt = (await meshFieldIntegrate({ path: file, variables: ["P"] })) as { frame: string; revolveAboutSource?: string };
  assert.match(fluidInt.frame, /revolved about x \(axis named by the case formulation\)/);
  assert.equal(fluidInt.revolveAboutSource, "case formulation");
  // An explicit argument still wins over the formulation.
  const explicit = (await meshFieldIntegrate({ path: file, variables: ["P"], revolveAbout: "y" })) as { frame: string; revolveAboutSource?: string };
  assert.match(explicit.frame, /revolved about y \(each cell/);
  assert.equal(explicit.revolveAboutSource, undefined);

  // Structural Axisym* (radius = x in Kratos) -> revolve about y by default.
  writeCase("structural", { problem: { elementBase: "AxisymSmallDisplacementElement" } });
  const structuralInfo = (await meshInfo({ path: file })) as { measure: { revolvedAbout?: string } };
  assert.equal(structuralInfo.measure.revolvedAbout, "y");

  // No axisymmetric formulation -> the plain reading, no source claim.
  writeCase("fluid", { problem: { strategy: "monolithic", elementType: "qsvms" } });
  const plain = (await meshInfo({ path: file })) as { measure: { kind: string; revolvedAbout?: string }; revolveAboutSource?: string };
  assert.equal(plain.measure.kind, "area");
  assert.equal(plain.revolveAboutSource, undefined);
});
