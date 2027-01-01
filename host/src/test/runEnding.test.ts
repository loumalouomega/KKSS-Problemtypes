/**
 * Queue-owned runs polled while they end. A process that exited but whose exit
 * this server has not handled yet looks dead with a record still "running".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { caseRun, caseStatus } from "../mcp/caseTools";
import { isPidAlive } from "../problemtype/runProcess";

for (const [script, status, state] of [["", "finished", "succeeded"], ["process.exit(3)", "failed", "failed"]] as const) {
  test(`a poll that lands between the exit and its record waits for the record (${status})`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "run-ending-"));
    // The child holds no event loop open; a real server's stdin does.
    const server = setInterval(() => undefined, 1000);
    t.after(() => {
      clearInterval(server);
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const meshPath = path.join(dir, "bar.mdpa");
    fs.writeFileSync(meshPath, "Begin Nodes\n1 0 0 0\nEnd Nodes\n");
    fs.writeFileSync(path.join(dir, "solver.js"), script);
    const owned = { requestId: "run-1", ownerId: "study-1", runDirectory: path.join(dir, "runs", "run-1") };
    const started = (await caseRun({ meshPath, python: process.execPath, scriptName: "solver.js", generate: false, waitSeconds: 0, ...owned })) as { pid: number };
    // Hold the event loop, so that the exit cannot be handled before the poll reads the process table.
    const deadline = Date.now() + 10_000;
    while (isPidAlive(started.pid) && Date.now() < deadline);
    assert.equal(isPidAlive(started.pid), false);
    const polled = (await caseStatus(owned)) as { status: string; executionReceipt: { state: string } };
    assert.equal(polled.status, status);
    assert.equal(polled.executionReceipt.state, state);
  });
}
