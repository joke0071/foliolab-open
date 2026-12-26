import test from 'node:test';
import assert from 'node:assert/strict';
import {backup,safeImport} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {csvUndoReceipt,undoCSV} from '../src/csv-batch.js';
import {confirmKrakenImport} from '../src/kraken-import.js';
import {draftSharedImportIdentity,planBookingFileSelection,readSharedImportFiles,sharedImportSources,sharedSourceKey,previewSharedImport,confirmSharedImport} from '../src/shared-import.js';
import {krakenBuyFixture,buyFile,buyRows} from './kraken-shared-buy-fixture.mjs';

const restore=d=>safeImport(JSON.parse(backup(d,{includeHistory:true})));
const consent={confirmed:true,backupConfirmed:true};
const documents=rows=>readSharedImportFiles([buyFile(rows)]).documents;
const sources=rows=>sharedImportSources(documents(rows));
const choices=assignments=>({kraken:{assignments,confirmed:true,openingConfirmed:true}});
const buy=d=>d.bookings.find(b=>b.type==='buy');
const entry=d=>d.journalEntries.find(j=>j.type==='buy');
const eth=d=>d.positions.find(p=>p.symbol==='ETH');

test('Shared confirms the exact reviewed Kraken EUR journal, including both receipts, CSV link and FIFO lot',()=>{
 const {m,assignments}=krakenBuyFixture(),before=JSON.stringify(m),c=choices(assignments);
 const docs=documents(buyRows),s=sharedImportSources(docs),journal=planBookingFileSelection(m,docs,{});
 assert.equal(journal.count,1);
 const plan=previewSharedImport(m,s,c);
 assert.equal(plan.changed,true);
 assert.deepEqual(plan.impacts.map(p=>[p.before,p.after,p.delta]),[['100','40','-60'],['0','3','3']]);
 const saved=confirmSharedImport(m,s,c,plan,consent);
 assert.notEqual(saved,plan.simulated);
 assert.deepEqual(saved,plan.simulated); // includes random posting IDs, recording time and ownership snapshot
 assert.equal(JSON.stringify(m),before);
 assert.deepEqual(saved.csvSourceState,journal.draft.csvSourceState);
 assert.deepEqual(saved.csvSourceState.links.slice(0,-1),m.csvSourceState.links);
 assert.equal(saved.csvSourceState.links.at(-1).bookingId,buy(saved).id);
 assert.equal(saved.csvSourceState.links.at(-1).key,'3f3339b2d0648509ea8d885ff9fa005b44e6c2e7b3a84cd9a3093f651a59059d');
 for(const d of [journal.draft,saved,restore(saved)]){
  assert.deepEqual(d.bookings.map(b=>b.type),['buy','deposit']);
  assert.deepEqual(d.positions.map(p=>p.quantityExact),['40','3']);
  assert.deepEqual(d.externalCashFlows,m.externalCashFlows);
  const b=buy(d),j=entry(d);
  assert.equal(b.id,buy(journal.draft).id);
  assert.equal(b.importSource.sourcePayload,buy(journal.draft).importSource.sourcePayload);
  assert.deepEqual([b.quantityExact,b.unitPrice,b.amountExactEUR,b.feeEUR,b.taxEUR],['3',20,'60',0,0]);
  assert.notEqual(b.costsVerified,false);
  assert.deepEqual(j.postings.map(p=>[p.role,p.quantityDeltaExact,p.amountBookEURExact]),[['asset','3','60'],['cash','-60','-60']]);
  assert.deepEqual(j.evidenceIds,['1374b84e1df6f29b975148007902030b3e2d2056d527e7060188c52bb86f134a',
   '55da882452efe5e7f7bb023aeb291edb1b2a83cbe2eaac07b2970a273341ee8a']);
  assert.deepEqual(d.csvSourceState.links,saved.csvSourceState.links);
  assert.equal(eth(d).costBasisExact,'60');
  const fifo=replayJournalQuantities(d,{includeCosts:true});
  assert.ok(fifo.ok);
  assert.deepEqual(fifo.costs.get(b.positionId).lots.map(l=>[l.quantityExact,l.costBasisExact]),[['3','60']]);
  const repeat=previewSharedImport(d,sources([...buyRows].reverse()),c);
  assert.equal(repeat.changed,false);
  assert.equal(JSON.stringify(repeat.simulated),JSON.stringify(d));
  assert.equal(planBookingFileSelection(d,docs,{}).draft,d);
  assert.throws(()=>confirmSharedImport(d,s,c,plan,consent));
  assert.throws(()=>confirmSharedImport(d,s,c,repeat,consent));
  // Adjust both balances to be plausible for a second buy. Either reused ID alone must still block it.
  for(const leg of [0,1]){
   const conflict=buyRows.map((r,i)=>({...r,refid:'OTHER',txid:i===leg?r.txid:'OTHER-'+i,
    amount:i?'2':'-30',balance:i?'5':'10',time:'1999-01-03 12:00:00'}));
   assert.throws(()=>previewSharedImport(d,sources(conflict),c),/Ledger-ID/);
   assert.equal(planBookingFileSelection(d,documents(conflict),{}).draft,d);
  }
 }
 undoCSV(saved,csvUndoReceipt(before,saved));
 assert.equal(JSON.stringify(saved),before);
});

test('Shared approval cannot move a verified buy to a different source or an ordinary preview',()=>{
 const {m,assignments}=krakenBuyFixture(),before=JSON.stringify(m),c=choices(assignments);
 const good=sources(buyRows),bad=sources([buyRows[0],{...buyRows[1],feeusd:'0.5'}]);
 const other=sources([{...buyRows[0],txid:'SYN-OTHER'},buyRows[1]]);
 const plan=previewSharedImport(m,good,c),ordinary=previewSharedImport(m,bad,c);
 const unchanged=confirmSharedImport(m,bad,c,ordinary,consent);
 assert.equal(eth(unchanged).costBasisExact,null);
 assert.equal(entry(unchanged).evidenceIds,undefined);
 assert.deepEqual(unchanged.csvSourceState,m.csvSourceState);
 const writes=[];
 const reject=(input,p,model=m,selection=c)=>{
  assert.throws(()=>writes.push(confirmSharedImport(model,input,selection,p,consent)));
 };
 // The fee change used to turn off the origin check for an unregistered copy.
 for(const input of [bad,other]){
  const sourceKey=sharedSourceKey(input);
  reject(input,{...plan,sourceKey});
  reject(input,{...structuredClone(plan),sourceKey});
  reject(input,Object.assign(previewSharedImport(m,good,c),{sourceKey}));
  const target=previewSharedImport(m,input,c);
  reject(input,Object.assign(target,{simulated:plan.simulated,draftKey:plan.draftKey}));
 }
 reject(bad,{...ordinary});
 reject(good,{...plan});
 const alternate=previewSharedImport(m,other,c),edited=previewSharedImport(m,good,c);
 edited.events[0].evidence=alternate.events[0].evidence;
 reject(good,edited);
 const rekeyed=previewSharedImport(m,good,c);
 entry(rekeyed.simulated).evidenceIds=entry(alternate.simulated).evidenceIds;
 rekeyed.draftKey=sharedSourceKey(rekeyed.simulated);
 reject(good,rekeyed);
 const replaced=previewSharedImport(m,good,c);
 replaced.simulated=structuredClone(replaced.simulated);
 reject(good,replaced);
 const newer=structuredClone(m);newer.settings.showSmall=!newer.settings.showSmall;
 reject(good,Object.assign(previewSharedImport(m,good,c),{baseline:JSON.stringify(newer)}),newer);
 const changed=choices({});
 reject(good,Object.assign(previewSharedImport(m,good,c),{choiceKey:sharedSourceKey(changed)}),m,changed);
 assert.deepEqual(writes,[]);
 assert.equal(JSON.stringify(m),before);
 const saved=confirmSharedImport(m,good,c,plan,consent);
 assert.deepEqual(saved,plan.simulated);
 assert.equal(eth(saved).costBasisExact,'60');
 assert.equal(entry(saved).evidenceIds.length,2);
 assert.equal(saved.csvSourceState.links.length,m.csvSourceState.links.length+1);
});

test('Shared rejects stale, changed, missing or ambiguous Kraken proof without changing the model',()=>{
 const {m,assignments}=krakenBuyFixture(),c=choices(assignments),s=sources(buyRows),before=JSON.stringify(m);
 const plan=previewSharedImport(m,s,c);
 for(const edit of [d=>entry(d).evidenceIds.pop(),d=>d.csvSourceState.links.pop(),d=>eth(d).costBasisExact='61']){
  const altered=previewSharedImport(m,s,c);edit(altered.simulated);
  assert.throws(()=>confirmSharedImport(m,s,c,altered,consent));
  altered.draftKey=sharedSourceKey(altered.simulated);
  assert.throws(()=>confirmSharedImport(m,s,c,altered,consent),/Kaufbeleg/);
  assert.throws(()=>confirmSharedImport(m,s,c,structuredClone(altered),consent),/Kaufbeleg/);
 }
 const different=sources(buyRows.map(r=>({...r,refid:'CHANGED'})));
 assert.throws(()=>confirmSharedImport(m,different,c,plan,consent));
 assert.throws(()=>confirmSharedImport(m,s,choices({}),plan,consent));
 assert.throws(()=>confirmSharedImport(m,s,c,{...plan,baseline:'stale'},consent));
 assert.throws(()=>previewSharedImport(m,s,{kraken:{...c.kraken,baseline:'stale'}}));
 assert.throws(()=>previewSharedImport(m,s,{kraken:{...c.kraken,nativeAccounting:true}}));
 for(const edit of [{fee:''},{txid:''},{txid:'-'},{txid:'?'},{txid:buyRows[0].txid},{refid:'-'},{balance:'4'}]){
  const rows=buyRows.map((r,i)=>i||edit.refid?{...r,...edit}:r);
  assert.throws(()=>previewSharedImport(m,sources(rows),c),JSON.stringify(edit));
  assert.equal(planBookingFileSelection(m,documents(rows),{}).draft,m);
 }
 assert.throws(()=>previewSharedImport(m,s,choices({})));
 for(const edit of [d=>d.csvSourceState.bindings.pop(),d=>Object.assign(eth(d),{costBasisExact:'50',costBasisEUR:50}),
  d=>Object.assign(eth(d),{realizedPnLExact:'0',realizedPnLEUR:0})]){
  const protectedModel=structuredClone(m);edit(protectedModel);
  const original=JSON.stringify(protectedModel);
  assert.throws(()=>previewSharedImport(protectedModel,s,c));
  assert.equal(planBookingFileSelection(protectedModel,documents(buyRows),{}).draft,protectedModel);
  assert.equal(JSON.stringify(protectedModel),original);
 }
 assert.equal(JSON.stringify(m),before);
});

test('No new cost claim for incomplete or contradictory fee evidence, no retroactive evidence for legacy buys',()=>{
 const {m,assignments}=krakenBuyFixture(),c=choices(assignments),s=sources(buyRows);
 for(const i of [0,1])for(const edit of [{feeusd:'0.5'},{feeusd:''},{feecurrency:''},{feecurrency:'USD'}]){
  const input=sources(buyRows.map((r,n)=>i===n?{...r,...edit}:r));
  const result=previewSharedImport(m,input,c).simulated;
  assert.equal(eth(result).costBasisExact,null);
  assert.equal(buy(result).costsVerified,false);
  assert.equal(entry(result).evidenceIds,undefined);
  assert.deepEqual(result.csvSourceState,m.csvSourceState);
 }
 const old=restore(confirmKrakenImport(m,s.kraken,assignments,{...c.kraken,baseline:JSON.stringify(m)}));
 const before=JSON.stringify(old);
 assert.equal(previewSharedImport(old,s,c).changed,false);
 assert.equal(planBookingFileSelection(old,documents(buyRows),{}).draft,old);
 assert.equal(eth(old).costBasisExact,null);
 assert.equal(JSON.stringify(old),before);
});

test('Identical exports buy once, a withdrawn source on either side cannot be reused',()=>{
 const {m,assignments,files}=krakenBuyFixture(),c=choices(assignments);
 const docs=readSharedImportFiles([...files,{...files[0],name:'overlap.csv'}]).documents;
 const s=sharedImportSources(docs),plan=previewSharedImport(m,s,c);
 const result=confirmSharedImport(m,s,c,plan,consent);
 assert.equal(result.bookings.length,m.bookings.length+1);
 assert.equal(result.csvSourceState.links.length,m.csvSourceState.links.length+1);
 assert.equal(eth(result).costBasisExact,'60');
 const links=draftSharedImportIdentity(m,docs).sourceState.links.slice(m.csvSourceState.links.length);
 assert.equal(links.length,2);
 for(const link of links){
  const prior=structuredClone(m);
  prior.csvSourceState.links.push({...link,removed:true});
  const before=JSON.stringify(prior);
  assert.throws(()=>previewSharedImport(prior,s,c),/Ledger-IDs/);
  assert.equal(planBookingFileSelection(prior,docs,{}).draft,prior);
  assert.equal(JSON.stringify(prior),before);
 }
});
