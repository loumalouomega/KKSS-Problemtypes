// The Mesh compiler, VSIX, tests and solver examples use relative paths.
// Stage only the declared sources into the host. Never copy a .git tree.
import { readFileSync, cpSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const host = resolve(process.argv[2] ?? process.cwd());
if (!existsSync(join(host, 'src/ptController.ts'))) throw Error('Expected the Mesh extension directory');
const ignored = new Set(readFileSync(join(host, '.gitignore'), 'utf8').split(/\r?\n/));
for (const rel of JSON.parse(readFileSync(join(here, 'mesh-files.json'), 'utf8'))) {
  if (!/^(src|webview|scripts|assets|doc|example|flowgraph-bridge)\/[\w./-]+$/.test(rel) || rel.includes('..')) throw Error('Invalid source path ' + rel);
  if (!ignored.has('/' + rel) && !process.argv.includes('--fixture')) {
    throw Error('Refusing to overwrite an unmanaged Mesh path: ' + rel);
  }
  cpSync(join(here, rel), join(host, rel), { recursive: true, filter: (src, dest) => {
    if (/(^|[\\/])(__pycache__|\.git)([\\/]|$)|\.pyc$/.test(src)) return false;
    if (statSync(src).isDirectory() || !existsSync(dest)) return true;
    return !readFileSync(src).equals(readFileSync(dest));
  }});
}
