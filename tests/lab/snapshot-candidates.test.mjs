// #160 / #632. Explicit Node fixture only. No exports, provider or local store.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKUP_V2,isPasswordBackup} from '../../src/backup-vault.js';

// Fixed V2-shaped stand-ins for previously checked vault output. No real keys,
// encryption or proof of authenticity. No arbitrary input can become a candidate.
const filler=n=>btoa('x'.repeat(n));
const fixture=mark=>JSON.stringify({format:BACKUP_V2,keyId:filler(16),
 wrap:{salt:filler(16),iv:filler(12),data:filler(48)},iv:filler(12),
 data:btoa(mark.repeat(32)),createdAt:'2026-01-01T00:00:00.000Z'});
const parent=fixture('p'),left=fixture('a'),right=fixture('b');

// One anchored fork. IDs, ancestry and review evidence are test inputs only.
// The list is never readback. Missing evidence always closes the gate.
function inspect(view,id,text,seen){
 const {preview}=view;
 const listed=Array.isArray(view.listed)?view.listed:[];
 const reads=view.reads instanceof Map?view.reads:new Map();
 for(const name of [...listed,...reads.keys()])seen.add(name);
 const {take,upload}=preview?.conflicts??{};
 if(take||upload||[...seen].some(name=>name!=='P'&&name!==id))return 'conflict';
 if(reads.has('P')&&reads.get('P')!==parent)return 'conflict';
 if(id&&reads.has(id)&&reads.get(id)!==text)return 'conflict';
 if(new Set(listed).size!==listed.length||take!==null||upload!==null||view.visibilityChecked!==true||
    view.scopeAndLineageVerified!==true||view.replayExcluded!==true||
    !listed.includes('P')||reads.get('P')!==parent)return 'outcomeUnknown';
 if(id&&(!listed.includes(id)||reads.get(id)!==text||view.readVerified!==true))
  return 'outcomeUnknown';
 return id?'verifiedCandidate':null;
}

// Only an explicit, fresh, separate creation can be described. The frozen
// description is inert. Subsequent observations cannot emit another creation.
function trial({operation,id,text,before,freshId,...extra}={}){
 if(operation!=='createCandidate'||Object.keys(extra).length||typeof id!=='string'||!id.trim()||
    ![left,right].includes(text)||!isPasswordBackup(JSON.parse(text)))
  return {status:'unsupported'};
 const seen=new Set();
 const result=status=>Object.freeze({status,observed:Object.freeze([...seen])});
 const blocked=inspect(before??{},null,null,seen);
 const ackId=before?.ackId;
 if(typeof ackId==='string'&&ackId.trim()){
  seen.add(ackId);
  return result('conflict');
 }
 if(seen.has(id)||id==='P')return result('conflict');
 if(blocked||freshId!==true||'ackId' in Object(before))return result(blocked??'outcomeUnknown');
 let conflict=false;
 return Object.freeze({
  create:Object.freeze({id,text}),
  observe(view={}){
   // Neither an acknowledgement nor an ambiguous response proves anything.
   const status=inspect(view,id,text,seen);
   if(view.ackId!==undefined)seen.add(view.ackId);
   if(status==='conflict'||(view.ackId!==undefined&&view.ackId!==id))conflict=true;
   return result(conflict?'conflict':status);
  }
 });
}

const clear=Object.freeze({conflicts:Object.freeze({take:null,upload:null}),
 decide(){assert.fail('no decision in this lab');}});
const before={listed:['P'],reads:new Map([['P',parent]]),preview:clear,
 visibilityChecked:true,scopeAndLineageVerified:true,replayExcluded:true};
const ready={operation:'createCandidate',id:'A',text:left,before,freshId:true};
const after={...before,listed:['P','A'],reads:new Map([['P',parent],['A',left]]),readVerified:true};

test('default, CAS claims and all other mutations are unsupported',()=>{
 assert.deepEqual(trial(),{status:'unsupported'});
 for(const operation of [undefined,'cas','update','delete','overwrite','take','replace'])
  assert.deepEqual(trial({...ready,operation}),{status:'unsupported'});
 for(const claim of [{version:'9'},{headRevisionId:'r'},{ifMatch:'e'}])
  assert.deepEqual(trial({...ready,...claim}),{status:'unsupported'});
});

test('only a fresh ID and an unchanged fixture can describe one separate creation',()=>{
 for(const text of ['{}',parent,' '+left,JSON.stringify({format:BACKUP_V2})])
  assert.deepEqual(trial({...ready,text}),{status:'unsupported'});
 assert.deepEqual(trial({...ready,id:'P'}),{status:'conflict',observed:['P']});
 assert.deepEqual(trial({...ready,before:after}),{status:'conflict',observed:['P','A']});
 assert.deepEqual(trial({...ready,freshId:undefined}),{status:'outcomeUnknown',observed:['P']});
 const attempt=trial(ready);
 assert.deepEqual(attempt.create,{id:'A',text:left});
 assert.throws(()=>{attempt.create.text=right;},TypeError);
});

test('an acknowledgement before creation always blocks a new plan',()=>{
 const early=ackId=>trial({...ready,before:{...before,ackId}});
 for(const ackId of ['B','A'])
  assert.deepEqual(early(ackId),{status:'conflict',observed:['P',ackId]});
 for(const ackId of [undefined,null,'',' ',42])
  assert.deepEqual(early(ackId),{status:'outcomeUnknown',observed:['P']});
});

test('lost reply, 409 and acknowledgement permit only observation until exact verified readback',()=>{
 for(const reply of [{lost:true},{status:409},{status:200,ackId:'A'}]){
  const {observe}=trial(ready);
  assert.deepEqual(observe(reply),{status:'outcomeUnknown',observed:reply.ackId?['P','A']:['P']});
  assert.deepEqual(observe({...after,reads:before.reads}),{status:'outcomeUnknown',observed:['P','A']});
  assert.deepEqual(observe(after),{status:'verifiedCandidate',observed:['P','A']});
  assert.equal(observe(before).status,'outcomeUnknown');
 }
});

test('an ID collision, wrong acknowledgement or even one extra byte blocks verification',()=>{
 for(const text of [right,parent,'\uFEFF'+left,left+'\n']){
  const {observe}=trial(ready);
  assert.equal(observe({...after,reads:new Map([['P',parent],['A',text]])}).status,'conflict');
  assert.equal(observe(after).status,'conflict');
 }
 assert.equal(trial(ready).observe({...after,ackId:'B'}).status,'conflict');
});

test('missing anchor, incomplete visibility, unverified review or replay gives no clearance',()=>{
 for(const gap of [{listed:[]},{reads:null},{visibilityChecked:false},
   {scopeAndLineageVerified:undefined},{preview:null},{replayExcluded:false}]){
  const pre=trial({...ready,before:{...before,...gap}});
  assert.deepEqual(pre,{status:'outcomeUnknown',observed:['P']});
  assert.equal(trial(ready).observe({...after,...gap}).status,'outcomeUnknown');
 }
 for(const listed of ['PA',['A'],['P'],['P','A','A']])
  assert.equal(trial(ready).observe({...after,listed}).status,'outcomeUnknown');
 assert.equal(trial(ready).observe({...after,reads:new Map([['A',left]])}).status,'outcomeUnknown');
 assert.equal(trial(ready).observe({...after,readVerified:undefined}).status,'outcomeUnknown');
});

test('a rival already visible before creation blocks the plan, even with identical bytes',()=>{
 const rival={...before,listed:['P','B'],reads:new Map([['P',parent],['B',left]])};
 assert.deepEqual(trial({...ready,before:rival}),{status:'conflict',observed:['P','B']});
 const {observe}=trial(ready);
 assert.deepEqual(observe(rival),{status:'conflict',observed:['P','B']});
 assert.deepEqual(observe(after),{status:'conflict',observed:['P','B','A']});
});

test('both branches survive either discovery order and subsequent disappearance',()=>{
 for(const [id,text,other] of [['A',left,'B'],['B',right,'A']]){
  const {observe}=trial({...ready,id,text});
  const own={...after,listed:['P',id],reads:new Map([['P',parent],[id,text]])};
  assert.equal(observe(own).status,'verifiedCandidate');
  const both={...own,listed:[other,id,'P'],reads:new Map([['P',parent],['A',left],['B',right]])};
  const expected={status:'conflict',observed:['P',id,other]};
  assert.deepEqual(observe(both),expected);
  assert.deepEqual(observe(own),expected);
  assert.deepEqual([...both.reads],[['P',parent],['A',left],['B',right]]);
 }
});

test('either existing review veto blocks the trial and cannot be cleared by a later clean view',()=>{
 for(const side of ['take','upload']){
  const preview={...clear,conflicts:{...clear.conflicts,[side]:'blocked'}};
  assert.deepEqual(trial({...ready,before:{...before,preview}}),{status:'conflict',observed:['P']});
  const {observe}=trial(ready);
  assert.equal(observe({...after,preview}).status,'conflict');
  assert.equal(observe(after).status,'conflict');
 }
});
