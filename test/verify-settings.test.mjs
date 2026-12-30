import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/verify-settings.mjs", import.meta.url));

test("the settings audit stays in real example directories and rejects CLI paths", t => {
  const cwd = mkdtempSync(join(tmpdir(), "settings-audit-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], {
    cwd, encoding: "utf8", env: { ...process.env, PATH: "" },
  });
  assert.match(run("python", "..").stderr, /without arguments/);
  assert.match(run().stderr, /Expected a KKSS-Examples checkout/);
  writeFileSync(join(cwd, "tutorials-v1.json"), "{}");
  const real = join(cwd, "examples", "coupled", "case");
  const outside = join(cwd, "unrelated");
  for (const dir of [real, outside]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(outside, "ProjectParameters.json"), "{}");
  writeFileSync(join(real, "ProjectParametersCSM.json"), "{}");
  writeFileSync(join(real, "StructuralMaterials.json"), "{}");
  if (process.platform !== "win32") {
    symlinkSync(outside, join(cwd, "native"));
    symlinkSync(outside, join(real, "nested"));
    symlinkSync(join(outside, "ProjectParameters.json"), join(real, "ProjectParameters.json"));
  }
  const result = run();
  assert.equal(result.status, 1, "no Python means no solver was checked");
  assert.ok(result.stdout, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.file, join("examples", "coupled", "case", "ProjectParametersCSM.json"));
  assert.deepEqual(report.unchecked, ["ProjectParametersCSM.json"]);
});
