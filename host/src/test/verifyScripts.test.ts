import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

// The verify-* scripts solve cases with Kratos, so CI does not run them. They
// take their functions from the compiled host by name.
test("every function a verification script takes from the host exists", () => {
  const root = path.join(__dirname, "..", "..");
  const missing: string[] = [];
  let checked = 0;
  for (const dir of fs.readdirSync(path.join(root, "scripts")).filter((d) => d.startsWith("verify-"))) {
    const file = path.join(root, "scripts", dir, "run.mjs");
    if (!fs.existsSync(file)) continue;
    for (const [, names, module] of fs.readFileSync(file, "utf8").matchAll(/const \{([^}]+)\} = out\("([^"]+)"\)/g)) {
      const have = require(path.join(root, "out", module)) as Record<string, unknown>;
      for (const name of names.split(",").map((n) => n.split(":")[0].trim()).filter(Boolean)) {
        checked++;
        if (have[name] === undefined) missing.push(`${dir}: ${name} from ${module}`);
      }
    }
  }
  assert.ok(checked > 50, `only ${checked} names were found`);
  assert.deepEqual(missing, []);
});
