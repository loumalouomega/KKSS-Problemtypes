import { readFileSync, writeFileSync, openSync, closeSync, linkSync, renameSync, unlinkSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { parseCaseJson, serializeCase } from '../src/problemtype/caseCodec.ts';
import declarations from '../declarations.json' with {type:'json'};
import { bindCase, checkMesh } from './bindings.mjs';

function parse(raw) {
  if (raw?.version !== 1 || raw.state?.version !== 1 || !Array.isArray(raw.bindings) ||
      !Array.isArray(raw.state.assignments) || !Array.isArray(raw.state.materials) ||
      !raw.state.values || !raw.state.output ||
      raw.bindings.some(b => typeof b?.id !== 'string' || !b.id || typeof b.name !== 'string' || !b.name)) throw Error('Invalid simulation draft.');
  const {state, warnings} = parseCaseJson(JSON.stringify(raw.state));
  const decl = declarations.find(d => d.id === state?.problemtypeId);
  if (!decl || warnings.length) throw Error(warnings.join(' ') || 'Unsupported simulation type.');
  // A missing binding must never fall back to a newly-created Part of the same name.
  const checked = bindCase(state, undefined, raw.bindings, decl);
  if (checked.errors.length) throw Error(checked.errors.join(' '));
  return {state, decl, bindings: raw.bindings};
}

export function readSimulation(source) {
  let text;
  try { text = readFileSync(source + '.simulation.json', 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return {revision: 'absent'}; throw e; }
  const {state, bindings} = parse(JSON.parse(text));
  return { revision: createHash('sha256').update(text).digest('hex'), draft: {version: 1, state, bindings} };
}

function publish(file, text, replace) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  const fd = openSync(tmp, 'wx');
  try {
    try { writeFileSync(fd, text); } finally { closeSync(fd); }
    if (replace?.()) renameSync(tmp, file);
    else linkSync(tmp, file); // never replace a mesh case, even after a concurrent save
  } finally { try { unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}

export function simulationRequest(source, msg, parts) {
  const result = {type:'simulationLoaded', requestId:msg.requestId};
  try {
    if (!source || msg.source !== source) throw Error('Open the current local CAD document first.');
    if (msg.type === 'simulationSave') {
      const {state, bindings, decl} = parse(msg.draft);
      const {draft, errors} = bindCase(state, parts, bindings, decl);
      if (errors.length) throw Error(errors.join(' '));
      publish(source + '.simulation.json', JSON.stringify(draft, null, 2) + '\n', () => {
        if (readSimulation(source).revision !== msg.revision) throw Error('Simulation changed on disk. Reload before saving.');
        return msg.revision !== 'absent';
      });
    }
    return {...result, ...readSimulation(source), saved: msg.type === 'simulationSave'};
  } catch (e) { return {...result, error: e.message}; }
}

export function exportSimulation(source, mesh, parts) {
  if (!/\.mdpa$/i.test(mesh)) return;
  const raw = readSimulation(source).draft;
  if (!raw) return;
  const {state, bindings, decl} = parse(raw);
  const {draft, errors} = bindCase(state, parts, bindings, decl);
  errors.push(...checkMesh(draft, readFileSync(mesh, 'utf8')));
  if (errors.length) throw Error(errors.join(' '));
  const file = mesh.replace(/\.mdpa$/i, '.kratoscase.json');
  try { publish(file, serializeCase(draft.state)); }
  catch (e) {
    if (e.code === 'EEXIST') throw Error('Existing case kept. Review it in Mesh or export under another name.');
    throw e;
  }
  return file;
}
