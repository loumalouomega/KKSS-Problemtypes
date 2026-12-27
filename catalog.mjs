// A declaration-only catalog lets CAD render the same forms without a solver,
// mesh kernel, user scripts or Pyodide in the webview.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { BUILTIN_PROBLEMTYPES } = require(resolve(process.argv[2], 'out/problemtype/builtins/index.js'));
const json = JSON.stringify(BUILTIN_PROBLEMTYPES.map(r => r.decl).filter(d => d.view !== 'flowgraph')) + '\n';
const file = new URL('./declarations.json', import.meta.url);
if (process.argv.includes('--write')) writeFileSync(file, json);
else if (readFileSync(file, 'utf8') !== json) throw Error('Refresh declarations.json from the compiled registry with catalog.mjs <mesh> --write');
