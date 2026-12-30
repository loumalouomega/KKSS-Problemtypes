// Run in a KKSS-Examples checkout with the target Python environment activated.
import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { checkSolverDefaults } from "../src/problemtype/solverDefaults.ts";

if (process.argv.length !== 2) throw Error("Run without arguments from the KKSS-Examples root.");
const roots = new Set(["benchmarks", "examples", "experimental", "native"]);
const names = new Set(["ProjectParameters.json", "ProjectParametersCFD.json", "ProjectParametersCSM.json", "ProjectParametersCoSim.json"]);
const entries = await readdir(".", { withFileTypes: true });
if (!entries.some(e => e.isFile() && e.name === "tutorials-v1.json")) throw Error("Expected a KKSS-Examples checkout.");

// Walk only real directories. Neither a link to a tree nor a linked parameter
// file is part of the audit. Never use paths supplied in a case or manifest.
async function collect(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(file));
    else if (entry.isFile() && names.has(entry.name)) files.push(file);
  }
  return files;
}

const files = [];
for (const entry of entries) {
  if (entry.isDirectory() && roots.has(entry.name)) files.push(...await collect(entry.name));
}
if (!files.length) throw Error("No solver documents found");

const counts = { files: files.length, solvers: 0, processes: 0, unchecked: 0, warnings: 0 };
for (const file of files.sort((a, b) => a.localeCompare(b, "en"))) {
  const report = await checkSolverDefaults(process.platform === "win32" ? "python" : "python3", {},
    [{ name: basename(file), content: await readFile(file, "utf8") }]);
  for (const path of report.checked) {
    if (path.endsWith("solver_settings")) counts.solvers++;
    else counts.processes++;
  }
  counts.unchecked += report.unchecked.length;
  counts.warnings += report.warnings.length;
  console.log(JSON.stringify({ file, ...report }));
}
console.error(JSON.stringify(counts));
if (!counts.solvers || counts.warnings) process.exitCode = 1;
