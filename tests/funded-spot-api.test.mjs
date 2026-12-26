import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {blankModel} from '../src/model.js';
import {sharedImportSources,readSharedImportFiles,reviewFundedSpot,previewSharedImport,confirmSharedImport,
 previewInitialDeposits,approveInitialDeposits,sharedSourceKey} from '../src/shared-import.js';
import {asset,buy,bpDeposit,proof,oldShared,oldJournal,portfolio,rows,credit,filesFor,documentsFor,docs,
 restore,boundChoices,consent,choices} from './funded-spot-fixture.mjs';

const input=(files=filesFor())=>readSharedImportFiles(files.map(({name,buffer})=>({name,bytes:buffer})));
const reverse=()=>input(filesFor([...rows].reverse()).reverse());
const origins=m=>m.bookings.map(b=>[b.id,b.importSource.sourcePayload]);
const confirm=(model,sources,approval,plan)=>confirmSharedImport(model,sources,approval,plan,consent);

test('both shared source constructors bind the same native journal as the dialog, in either order',()=>{
 const model=portfolio('prepared'),before=JSON.stringify(model);
 const byKey=records=>[...records].sort((a,b)=>a.key.localeCompare(b.key));
 const native=reviewFundedSpot(model,docs).simulate(model,choices).journal.draft;
 for(const sources of [sharedImportSources(docs),input(),reverse()]){
  const approval=boundChoices(model,sources);
  const plan=previewSharedImport(model,sources,approval);
  assert.equal(plan.changed,true);
  assert.deepEqual(plan.reports.map(r=>[r.provider,r.ready,r.duplicates]),[['Kraken',2,0],['Bitpanda',1,0]]);
  assert.deepEqual(plan.events.map(e=>[e.kind,e.terms.flow,e.evidence.length]),[
   ['CashTransfer','external',1],['Trade','internal',2],['CashTransfer','external',1]]);
  assert.deepEqual(plan.impacts.map(p=>[p.before,p.after]),[['0','50'],['0','40'],['0','3']]);
  const saved=confirm(model,sources,approval,plan);
  assert.deepEqual(saved,plan.simulated);assert.notEqual(saved,plan.simulated);
  assert.deepEqual(origins(saved),origins(native));
  for(const kind of ['links','bindings'])assert.deepEqual(byKey(saved.csvSourceState[kind]),byKey(native.csvSourceState[kind]));
  assert.equal(asset(saved).costBasisExact,'60');assert.equal(saved.csvSourceState.links.length,2);
  assert.deepEqual(saved.journalEntries.map(e=>e.evidenceIds.length).sort(),[1,1,2]);
  assert.equal(JSON.stringify(model),before);
 }
});

test('direct preview requires each confirmed reference, prepared target, opening, independent end and complete groups',()=>{
 const model=portfolio('prepared'),s=sharedImportSources(docs),before=JSON.stringify(model);
 for(const change of [
  c=>c.kraken.confirmed=false,c=>c.bitpanda.openingConfirmed=false,c=>c.kraken.openingConfirmed=false,
  c=>c.bitpanda.netConfirmed=false,c=>delete c.bitpanda.externalReferences,c=>c.kraken.externalReferences=[],
  c=>c.kraken.externalReferences.push(c.kraken.externalReferences[0]),c=>c.bitpanda.externalReferences=c.kraken.externalReferences,
  c=>c.kraken.selectedGroups=c.kraken.externalReferences,c=>c.bitpanda.selectedGroups=[],
  c=>c.kraken.baseline='stale',c=>c.bitpanda.operation='withdraw',c=>c.kraken.nativeAccounting=true,
  c=>c.bitpanda.feeModes={other:'additional'},c=>c.bitpanda.expectedClosing={'synthetic-cash':'49'},
  c=>c.bitpanda.expectedClosing={'position-EUR':'50'},
  c=>c.kraken.assignments[Object.keys(c.kraken.assignments)[0]]='synthetic-cash',
  c=>c.bitpanda.assignments[Object.keys(c.bitpanda.assignments)[0]]='position-EUR'
 ]){
  const c=boundChoices(model,s);change(c);
  assert.throws(()=>previewSharedImport(model,s,c));
 }
 for(const m of [blankModel(),portfolio('partial')])assert.throws(()=>previewSharedImport(m,s,boundChoices(model,s)));
 assert.equal(JSON.stringify(model),before);
});

test('conflicting fee, incomplete leg or mismatched raw source never enters generic accounting',()=>{
 const m=portfolio('prepared'),before=JSON.stringify(m),c=boundChoices(m,sharedImportSources(docs));
 for(const edit of [{feeusd:'0.5'},{feeusd:''},{fee:'-'},{fee:'0.01'},{feecurrency:'EUR'},
  {txid:''},{txid:'-'},{refid:'other'},{balance:'4'}]){
  const s=input(filesFor([rows[0],rows[1],{...rows[2],...edit}]));
  assert.throws(()=>previewSharedImport(m,s,c),/Kraken/);
 }
 for(const edit of [{Fee:'-'},{'Fee percent':''},{Spread:'-'},{'Tax Fiat':'-'},{'Transaction ID':'other'}]){
  assert.throws(()=>previewSharedImport(m,input(filesFor(rows,{...credit,...edit})),c));
 }
 assert.throws(()=>previewSharedImport(m,input(filesFor(rows.slice(0,2))),c));
 const forged=structuredClone(docs);forged[0].document.rows[2].values.feeusd='0.5';
 assert.throws(()=>previewSharedImport(m,sharedImportSources(forged),c));
 assert.equal(JSON.stringify(m),before);
});

test('manifest, typed sources, review, permissions, receipt and revision are bound through confirmation',()=>{
 const model=portfolio('prepared'),s=input(),c=boundChoices(model,s),plan=previewSharedImport(model,s,c);
 for(const flags of [{},{confirmed:true},{backupConfirmed:true}])assert.throws(()=>confirmSharedImport(model,s,c,plan,flags));
 for(const copy of [{...plan},structuredClone(plan)])assert.throws(()=>confirm(model,s,c,copy));
 assert.throws(()=>confirm(model,reverse(),c,plan));
 assert.throws(()=>confirm(model,s,{...c,kraken:{...c.kraken,externalReferences:[]}},plan));
 for(const change of [
  p=>p.events[0].terms.flow='unknown',p=>p.reports[0].ready=0,
  p=>asset(p.simulated).costBasisExact=null,p=>p.simulated.csvSourceState.links.pop()
 ]){
  const altered=previewSharedImport(model,s,c);change(altered);assert.throws(()=>confirm(model,s,c,altered));
 }
 for(const change of [
  x=>x.files[0].kind='ledger',x=>x.files.pop(),x=>x.files.reverse(),x=>x.files[0].rows=4,
  x=>x.kraken[0].rows[2].values.feeusd='0.5',x=>x.bitpanda[0].rows[0].numbers.Fee='1',
  x=>x.kraken[0].rows.pop()
 ]){
  const source=sharedImportSources(structuredClone(docs)),approved=previewSharedImport(model,source,c);
  change(source);
  assert.throws(()=>previewSharedImport(model,source,c));
  assert.throws(()=>confirm(model,source,c,approved));
 }
 const clone=structuredClone(s);clone.files[0].kind='kraken-trades';
 assert.throws(()=>previewSharedImport(model,clone,c));
 clone.bitcoin.operations.push({});
 assert.throws(()=>previewSharedImport(model,clone,c));
 model.settings.showSmall=!model.settings.showSmall;assert.throws(()=>confirm(model,s,c,plan));
 assert.equal(model.bookings.length,0);
});

test('confirmation rejects a deposit-only grant rebound to the mixed originals',()=>{
 const model=blankModel(),sources=sharedImportSources(docs);
 const review=previewInitialDeposits(model,documentsFor(filesFor([rows[0]])));
 review.sourceKey=sharedSourceKey(sources);
 const c={opening:true,external:true,closing:'50'};
 const plan=approveInitialDeposits(model,sources,review,c);
 assert.throws(()=>confirm(model,sources,c,plan),/Journalprüfung/);
 assert.equal(model.bookings.length,0);
});

test('original Shared, former journal and new receipts repeat read-only, without a retrospective cost claim',()=>{
 const m=portfolio('prepared'),s=input(),c=boundChoices(m,s),legacy=oldShared();
 assert.equal(createHash('sha256').update(JSON.stringify(origins(legacy))).digest('hex'),
  'ce9bb12291ba7fdc037da3b0858fad893fb0f43cb88b9d811882eb181f3a0a74');
 const approved=confirm(m,s,c,previewSharedImport(m,s,c));
 for(const original of [legacy,oldJournal,approved])for(const model of [original,restore(original)]){
  const before=JSON.stringify(model),bp=bpDeposit(model),approval=boundChoices(model,s);
  approval.kraken.assignments=Object.fromEntries(proof(buy(model)).bindings);
  approval.bitpanda.assignments=Object.fromEntries(proof(bp).bindings);
  approval.bitpanda.expectedClosing={[bp.positionId]:'50'};
  for(const source of [s,reverse()]){
   const plan=previewSharedImport(model,source,approval);
   assert.equal(plan.changed,false);assert.deepEqual(plan.reports.map(r=>r.duplicates),[2,1]);
   assert.deepEqual(plan.simulated,structuredClone(model));assert.equal(asset(plan.simulated).costBasisExact,original===legacy?null:'60');
   assert.throws(()=>confirm(model,source,approval,plan));
   assert.equal(JSON.stringify(model),before);
  }
 }
});
