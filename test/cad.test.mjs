import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { bindCase, checkMesh } from '../cad/bindings.mjs';
import { simulationRequest, exportSimulation } from '../cad/storage.js';
import catalog from '../declarations.json' with {type:'json'};

const part = {id:'p1', name:'Body', volumes:['solid-0']};
const next = {...part, name:'Solid'};
const state = {
  version:1, problemtypeId:'structural', values:{}, materials:[],
  assignments:[{conditionId:'parts', smpPath:'Body', values:{}}],
  output:{format:'ascii', controlType:'step', interval:1, nodalVariables:[]}
};
const {draft} = bindCase(state,[part]);
const mdpa = 'Begin SubModelPart Solid\n Begin SubModelPartNodes\n 1\n End SubModelPartNodes\nEnd SubModelPart\n';
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'simulation-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const source = join(dir,'model.step');
  const request = (msg = {}) => simulationRequest(source, {
    type:'simulationSave',source,requestId:'test',revision:'absent',draft,...msg,
  },[part]);
  return {source,request,mesh:join(dir,'case.mdpa')};
}

test('each built-in declaration can round-trip independently of Mesh', t => {
  const {request} = fixture(t);
  let revision = 'absent';
  for (const {id} of catalog) {
    const reply = request({revision,draft:{version:1,bindings:[],state:{...state,problemtypeId:id,assignments:[]}}});
    assert.equal(reply.saved,true,reply.error);
    assert.equal(reply.draft.state.problemtypeId,id);
    revision = reply.revision;
  }
});

test('rename by identity across typed references, without replacing arbitrary text', () => {
  const input = {...state,
    values:{solver:{target:'Body', list:['Body'], label:'Body'}},
    materials:[{smpPath:'Body', lawId:'steel',values:{}}],
    collections:{groups:[{parts:['Body'],type:'x',values:{}}]},
    contact:{pairs:[{master:'Body',slave:'Wall'}]},
  };
  const decl = {sections:[{id:'solver',fields:[{id:'target',type:'smp'},{id:'list',type:'smpList'}]}],
    conditions:[{id:'parts'}],materialLaws:[{id:'steel'}]};
  const result = bindCase(input,[next,{...part,id:'wall',name:'Wall'}],draft.bindings,decl);
  assert.deepEqual(result.errors,[]);
  const c = result.draft.state;
  assert.deepEqual(c.values.solver,{target:'Solid',list:['Solid'],label:'Body'});
  assert.equal(c.assignments[0].smpPath,'Solid');
  assert.equal(c.materials[0].smpPath,'Solid');
  assert.deepEqual(c.collections.groups[0].parts,['Solid']);
  assert.equal(c.contact.pairs[0].master,'Solid');
  assert.equal(input.assignments[0].smpPath,'Body');
});

test('deleted, reused, ambiguous and empty Parts never silently bind', () => {
  const reused = {...part,id:'replacement'};
  for (const parts of [[],[reused],[part,reused],[part,next],[{...part,volumes:[]}],[{...part,id:undefined}]]) {
    assert.ok(bindCase(state,parts,draft.bindings).errors.length);
  }
  assert.ok(checkMesh(draft,mdpa).length);
  assert.ok(checkMesh(draft,mdpa.replace('Solid','Body').replace(' 1','')).length);
});

test('guard the document, revision, condition IDs and malformed drafts', t => {
  const {request,source} = fixture(t);
  assert.ok(request({source:'different.step'}).error);
  assert.ok(request({draft:{...draft,state:{...state,problemtypeId:'unknown'}}}).error);
  assert.ok(request({draft:{...draft,state:{...state,assignments:[{conditionId:'unknown',smpPath:'Body'}]}}}).error);
  assert.ok(request({draft:{...draft,bindings:[]}}).error);
  const saved = request();
  assert.ok(saved.saved,saved.error);
  assert.deepEqual(request({type:'simulationLoad'}).draft,saved.draft);
  assert.match(request().error,/changed/);
  assert.ok(request({revision:saved.revision}).saved);
  writeFileSync(source+'.simulation.json','corrupted');
  assert.ok(request({revision:saved.revision}).error);
  assert.equal(readFileSync(source+'.simulation.json','utf8'),'corrupted');
});

test('handoff requires a populated matching region and preserves Mesh edits', t => {
  const {source,mesh,request} = fixture(t);
  assert.equal(exportSimulation(source,mesh,[]),undefined);
  request();
  writeFileSync(mesh,'');
  assert.throws(()=>exportSimulation(source,mesh,[next]),/No mesh entities/);
  assert.equal(existsSync(mesh.replace('.mdpa','.kratoscase.json')),false);
  writeFileSync(mesh,mdpa);
  const file = exportSimulation(source,mesh,[next]);
  const result = JSON.parse(readFileSync(file,'utf8'));
  assert.equal(result.assignments[0].smpPath,'Solid');
  assert.equal(result.bindings,undefined);
  writeFileSync(file,'edited');
  assert.throws(()=>exportSimulation(source,mesh,[next]),/Existing case kept/);
  assert.equal(readFileSync(file,'utf8'),'edited');
});

// CAD bundles these files beside its own sources, where Mesh's parser does not exist.
test('the CAD adapters reach no file of Mesh', () => {
  const root = join(import.meta.dirname,'..'), seen = new Set(), outside = [];
  const visit = file => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [,names,from] of readFileSync(file,'utf8').matchAll(/^(?:import|export)\s+(?!type\b)([^;'"]*?\bfrom\s+)?["'](\.[^"']+)["']/gm)) {
      // `import { type A, type B }` leaves nothing in the bundle.
      if (/^\{(\s*type\s+[^,}]+,?)+\s*\}/.test(names ?? '')) continue;
      const target = [from,`${from}.ts`,`${from}.js`,`${from}/index.ts`].map(f => resolve(dirname(file),f)).find(f => existsSync(f) && /\.\w+$/.test(f));
      if (target) visit(target); else outside.push(`${file.slice(root.length + 1)}: ${from}`);
    }
  };
  visit(join(root,'cad/editor.js'));
  visit(join(root,'cad/storage.js'));
  assert.deepEqual(outside,[]);
  assert.ok(seen.size > 30, `only ${seen.size} files were followed`);
});
