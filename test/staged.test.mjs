import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// A file that is not listed never reaches the assembled host, so its tests never run.
test('every source file and test under src is staged into the host', () => {
  const listed = JSON.parse(readFileSync(join(root, 'mesh-files.json'), 'utf8'));
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter(f => !listed.some(p => f === p || f.startsWith(`${p}/`))), []);
});
