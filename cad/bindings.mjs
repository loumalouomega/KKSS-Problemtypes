// The case stays in the public v1 format. Only its CAD envelope remembers IDs.
// Traverse typed region references, never labels, expressions or arbitrary strings.
export function bindCase(state, parts, previous = [], declaration) {
  const copy = structuredClone(state);
  const errors = new Set();
  const bindings = new Map();
  const visit = name => {
    if (!name) { errors.add("Choose a Part for each assignment."); return name; }
    const before = previous.filter(b => b.name === name);
    // With no geometry (decoding a saved draft), require complete identity coverage.
    if (!parts) {
      if (before.length !== 1) errors.add('Missing or ambiguous Part binding for “' + name + '”.');
      return name;
    }
    const matches = parts.filter(p => before.length ? p.id === before[0].id : p.name === name);
    const part = matches[0];
    if (before.length > 1 || matches.length !== 1 || !part.id ||
        parts.filter(p => p.name === part.name || p.id === part.id).length !== 1) {
      errors.add('Missing or ambiguous CAD Part “' + name + '”. Reassign it to a unique Part with an ID.');
      if (before.length) bindings.set(name, before[0].id);
      return name;
    }
    if (!['volumes', 'surfaces', 'lines', 'points'].some(k => part[k]?.length))
      errors.add('Part “' + part.name + '” has no geometry.');
    if (/[\s/]/.test(part.name)) errors.add('Use a Part name without whitespace or slashes for “' + part.name + '”.');
    bindings.set(part.name, part.id);
    return part.name;
  };
  function fields(values, specs) {
    for (const f of specs ?? []) {
      const v = values?.[f.id];
      if (f.type === 'smp' && v) values[f.id] = visit(v);
      if (f.type === 'smpList' && Array.isArray(v)) values[f.id] = v.map(visit);
    }
  }
  for (const spec of declaration?.sections ?? []) fields(copy.values[spec.id], spec.fields);
  for (const a of copy.assignments) {
    a.smpPath = visit(a.smpPath);
    const spec = declaration?.conditions.find(c => c.id === a.conditionId);
    if (declaration && !spec) errors.add('Unknown condition ' + a.conditionId);
    fields(a.values, spec?.fields);
  }
  for (const m of copy.materials) {
    m.smpPath = visit(m.smpPath);
    const law = declaration?.materialLaws.find(l => l.id === m.lawId);
    if (declaration && !law) errors.add('Unknown material law ' + m.lawId);
    fields(m.values, law?.variables);
  }
  for (const [id, entries] of Object.entries(copy.collections ?? {})) {
    const spec = declaration?.collections?.find(c => c.id === id);
    for (const entry of entries) {
      entry.parts = entry.parts.map(visit);
      fields(entry.values, spec?.entryTypes.find(t => t.id === entry.type)?.fields);
    }
  }
  for (const pair of copy.contact?.pairs ?? []) {
    pair.master = visit(pair.master);
    pair.slave = visit(pair.slave);
    if (pair.master === pair.slave) errors.add('Choose two different Parts for contact.');
  }
  return { draft: { version: 1, state: copy, bindings: Array.from(bindings, ([name,id]) => ({ name,id })) }, errors: [...errors] };
}

export function checkMesh(draft, text) {
  const names = new Set();
  let active, content = false;
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*Begin\s+SubModelPart\s+(\S+)/.exec(line);
    if (match) { active = match[1]; content = false; }
    else if (/^\s*Begin\s+SubModelPart(Nodes|Elements|Conditions)\b/.test(line)) content = true;
    else if (/^\s*End\s+SubModelPart/.test(line)) content = false;
    else if (active && content && /^\s*\d/.test(line)) names.add(active);
  }
  return draft.bindings.filter(b => !names.has(b.name)).map(b => 'No mesh entities for “' + b.name + '”.');
}
