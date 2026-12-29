// Run from the standalone Problemtypes checkout with Node 22.18+.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { checkSolverDefaults } from "../src/problemtype/solverDefaults.ts";

const [, , python, directory] = process.argv;
if (!python || !directory) throw Error("Usage: node scripts/verify-settings.mjs <python> <examples-directory>");
const files = (await readdir(directory, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name === "ProjectParameters.json")
  .map(entry => join(entry.parentPath, entry.name)).sort();
if (!files.length) throw Error("No ProjectParameters.json files found");

const counts = { files: files.length, solvers: 0, processes: 0, unchecked: 0, warnings: 0 };
for (const file of files) {
  const report = await checkSolverDefaults(python, {}, await readFile(file, "utf8"));
  for (const path of report.checked) {
    if (path === "solver_settings") counts.solvers++;
    else counts.processes++;
  }
  counts.unchecked += report.unchecked.length;
  counts.warnings += report.warnings.length;
  console.log(JSON.stringify({ file, ...report }));
}
console.error(JSON.stringify(counts));
if (!counts.solvers || counts.warnings) process.exitCode = 1;
