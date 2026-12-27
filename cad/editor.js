import {
  initProblemtype, currentCaseState, currentProblemtypeDecl, resetProblemtypeCase,
  setCaseStateListener, setConditionPreviewHandler, setMaterialPresets,
  setProblemtypeCase, setProblemtypeCatalog, setProblemtypeModel,
} from '../webview/problemtype';
import { BUILTIN_PRESETS } from '../src/problemtype/materialCatalog';
import declarations from '../declarations.json';
import { bindCase } from './bindings.mjs';

// One instance per CAD webview. The host owns the path and the on-disk revision.
export function simulationEditor(post, highlight, ensureIds) {
  const save = document.getElementById('sim-save');
  const fields = document.getElementById('sim-fields');
  const status = document.getElementById('sim-status');
  let parts = [], bindings = [], source, revision, pending;
  let dirty = false;
  function refresh(message) {
    const state = currentCaseState();
    save.disabled = !!pending || !revision || !state;
    status.textContent = message || (dirty ? 'Unsaved simulation' :
      state ? 'Export an MDPA with elements to create the Mesh case.' :
      'Use named Parts for materials, loads and constraints.');
  }
  function request(msg) {
    pending = crypto.randomUUID();
    fields.disabled = true;
    refresh(msg.type === 'simulationSave' ? 'Saving…' : 'Loading…');
    post({...msg, source, requestId: pending});
  }
  function resolve() {
    const state = currentCaseState();
    if (!state) return;
    const {draft, errors} = bindCase(state, parts, bindings, currentProblemtypeDecl());
    if (!errors.length) {
      bindings = draft.bindings;
      setProblemtypeCase(draft.state);
    }
    refresh(errors.join(' '));
    return errors.length ? undefined : draft;
  }
  initProblemtype(msg => { if (msg.type === 'ptStatus') refresh(msg.message); });
  setProblemtypeCatalog(declarations.map(decl => ({decl, source:'builtin'})));
  setMaterialPresets({presets: BUILTIN_PRESETS});
  setCaseStateListener(() => {
    dirty = true;
    // Remember IDs before a potential rename, even for an unsaved assignment.
    const state = currentCaseState();
    if (state) {
      const result = bindCase(state, parts, bindings, currentProblemtypeDecl());
      if (!result.errors.length) bindings = result.draft.bindings;
    }
    refresh();
  });
  setConditionPreviewHandler(a => {
    const index = parts.findIndex(p => p.name === a.smpPath);
    highlight(index < 0 ? null : index);
  });
  fields.addEventListener('mouseleave', () => highlight(null));
  save.addEventListener('click', () => {
    ensureIds();
    const draft = resolve();
    if (draft) request({type:'simulationSave', draft, revision});
  });
  refresh();
  return {
    open(path) {
      if (source === path) return;
      source = path;
      revision = undefined;
      bindings = [];
      dirty = false;
      resetProblemtypeCase();
      request({type:'simulationLoad'});
    },
    parts(next) {
      parts = next;
      setProblemtypeModel(parts.map(p => ({path:p.name, children:[]})));
      if (!pending) resolve();
    },
    receive(msg) {
      if (!pending || msg.requestId !== pending) return;
      pending = undefined;
      fields.disabled = !msg.revision && !revision;
      if (msg.error) return refresh(msg.error);
      revision = msg.revision;
      dirty = false;
      if (msg.draft) {
        bindings = msg.draft.bindings;
        setProblemtypeCase(msg.draft.state);
        if (!resolve()) return;
      }
      refresh(msg.saved ? 'Saved. Export MDPA (elements) to create a case.' : undefined);
    },
  };
}
