import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmSharedImport,initialDepositReview,mixedReviewTargets,reviewFundedSpot,sharedImportSources} from '../src/shared-import.js';
import {sourceDigest,sourceUnmodified,importSourceKey} from '../src/import-identity.js';
import {assertCSVPlan} from '../src/csv-plan-audit.js';
import {blankModel} from '../src/model.js';
import {bitpandaCreditFile,bitpandaCreditRow} from './p0-multi-csv-fixture.mjs';
import {conflictingLinks,portfolio,filesFor,documentsFor,oldShared,oldJournal,docs,restore,rows,credit,choices,consent,buy,asset,bpDeposit,proof} from './funded-spot-fixture.mjs';

const sources=sharedImportSources(docs);
const run=(m,files=docs)=>reviewFundedSpot(m,files).simulate(m,choices);
const confirm=(m,plan)=>confirmSharedImport(m,sources,choices,plan,consent);
const origins=m=>m.bookings.map(b=>b.importSource.sourcePayload).sort();
const reversed=documentsFor(filesFor([...rows].reverse()).reverse().map((f,i)=>({...f,name:'renamed-'+i+'.csv'})));

test('one native journal keeps explicit funding, account assignments, both buy legs and basis',()=>{
 for(const profile of ['empty','partial','prepared']){
  const m=portfolio(profile),before=JSON.stringify(m);
  assert.equal(initialDepositReview(m,docs),undefined);
  assert.equal(mixedReviewTargets(m,docs),true);
  const {journal,plan}=run(m);
  assertCSVPlan(m,journal);
  assert.equal(plan.simulated,journal.draft);
  assert.deepEqual([journal.count,journal.findings,journal.decisions,journal.transferProposals],[3,[],[],[]]);
  const saved=confirm(m,plan);
  assert.deepEqual(saved,journal.draft);assert.equal(JSON.stringify(m),before);
  assert.deepEqual(origins(saved),origins(run(m,reversed).journal.draft));
  assert.deepEqual(saved.externalCashFlows.map(f=>f.amountExactEUR).sort(),['100','50']);
  const bp=bpDeposit(saved),k=saved.bookings.find(b=>b.type==='deposit'&&b!==bp),b=buy(saved);
  assert.equal(k.positionId,b.cashPositionId);
  assert.deepEqual([k,b,bp].map(x=>saved.positions.find(p=>p.id===x.positionId).quantityExact),['40','3','50']);
  assert.deepEqual([asset(saved).costBasisExact,b.amountExactEUR,b.feeEUR,b.taxEUR],['60','60',0,0]);
  assert.deepEqual([k,b,bp].map(x=>saved.journalEntries.find(j=>j.id===x.journalEntryId).evidenceIds.length),[1,2,1]);
  assert.deepEqual(saved.csvSourceState.links.map(l=>l.bookingId).sort(),[k.id,b.id].sort());
  assert.ok(saved.bookings.every(b=>sourceUnmodified(saved,b)));
  assert.equal(new Set(saved.bookings.map(b=>importSourceKey(b.importSource))).size,3);
  assert.deepEqual([proof(bp).external,proof(bp).netConfirmed,proof(bp).feeMode],[true,true,null]);
  if(profile==='prepared')assert.deepEqual(origins(saved),origins(oldShared()));
  if(profile==='empty')assert.equal(b.importSource.sourcePayload,buy(oldJournal).importSource.sourcePayload);
  for(const p of m.positions)assert.ok(saved.positions.some(q=>p.id===q.id&&p.accountId===q.accountId));
 }
});

test('simulation and shared confirmation stay bound to checks, targets, documents and exact draft',()=>{
 const m=portfolio('prepared'),review=reviewFundedSpot(m,docs);
 for(const key of Object.keys(choices))assert.throws(()=>review.simulate(m,{...choices,[key]:key==='pandaEnd'?'50.01':false}));
 const {plan}=run(m);
 for(const changed of [{confirmed:false},{backupConfirmed:false}])
  assert.throws(()=>confirmSharedImport(m,sources,choices,plan,{...consent,...changed}));
 for(const key of Object.keys(choices))assert.throws(()=>confirmSharedImport(m,sources,{...choices,[key]:false},plan,consent));
 assert.throws(()=>confirmSharedImport(m,sharedImportSources(reversed),choices,plan,consent));
 assert.throws(()=>confirm(m,{...plan}));
 for(const change of [d=>asset(d).costBasisExact=null,d=>buy(d).importSource.sourcePayload='{}',d=>d.csvSourceState.links.pop()]){
  const {plan}=run(m);change(plan.simulated);assert.throws(()=>confirm(m,plan));
 }
 const copy=structuredClone(docs),mutable=reviewFundedSpot(m,copy);
 copy[0].document.rows[0].values.refid='other';assert.throws(()=>mutable.simulate(m,choices));
 m.accounts[0].name+=' other';
 assert.throws(()=>review.simulate(m,choices));assert.throws(()=>confirm(m,plan));assert.equal(m.bookings.length,0);
});

test('replay uses the stored funding convention and never upgrades historical Shared costs or evidence',()=>{
 for(const prior of [oldJournal,oldShared(),run(blankModel()).journal.draft]){
  const legacy=!prior.csvSourceState;
  for(const m of [prior,restore(prior)]){
   const before=JSON.stringify(m);
   for(const selection of [docs,reversed]){
    const review=reviewFundedSpot(m,selection);
    assert.equal(review.repeat,true);assert.equal(review.simulate,undefined);
    assert.equal(review.journal.count,0);assert.deepEqual(review.journal.findings,[]);
    assert.deepEqual(review.journal.reports.map(r=>r.duplicates),[1,2]);
    assert.equal(review.journal.draft,m);assert.equal(JSON.stringify(m),before);
    assert.equal(asset(m).costBasisExact,legacy?null:'60');
   }
  }
 }
});

test('changed source, ledger, raw amounts, balance, fees and incomplete legs never fall back to a weaker review',()=>{
 const altered=(i,change)=>rows.map((r,n)=>n===i?{...r,...change}:r);
 const changed=(ledger,bp)=>documentsFor(filesFor(ledger,{...credit,...bp}));
 for(const selection of [
  changed(rows.slice(0,2)),changed([rows[0],rows[2]]),changed(altered(2,{txid:'-'})),
  changed(altered(2,{txid:rows[0].txid})),changed(altered(1,{refid:'unmatched'})),
  changed(altered(0,{balance:'101'})),changed(altered(1,{balance:'41'})),changed(altered(2,{balance:'2'})),
  changed(altered(2,{feeusd:'-'})),changed(altered(2,{feeusd:'0.5'})),changed(altered(2,{feecurrency:'EUR'})),
  changed(altered(0,{fee:'0.01'})),changed(altered(0,{wallet:'earn / liquid'})),changed(altered(1,{time:'1999-01-01 01:00:00'})),
  ...[{'Transaction ID':'-'},{Fee:'0.25'},{'Fee percent':'-'},{'Amount Fiat':'51'},{Spread:'1'},{'Tax Fiat':'-'},{'Fee asset':'ETH'}].map(bp=>changed(rows,bp))
 ]){
  assert.equal(mixedReviewTargets(blankModel(),selection),true);
  assert.throws(()=>reviewFundedSpot(blankModel(),selection));
 }
 for(const selection of [
  changed(altered(0,{refid:'other'})),changed(altered(1,{txid:'other'})),changed(altered(2,{amountusd:'501'})),
  changed(altered(2,{amount:'4',balance:'4'})),changed(altered(0,{balanceusd:'505'})),
  changed(rows,{'Transaction ID':'Other'}),changed(rows,{'Amount Fiat':'51','Amount Asset':'51'}),changed(rows,{Timestamp:'2025-01-01T02:01:00.000Z'})
 ])for(const m of [restore(oldShared()),restore(oldJournal)])assert.throws(()=>reviewFundedSpot(m,selection));
 const copy=structuredClone(docs);
 copy[0].document.rows[2].numbers.amount='99';assert.throws(()=>reviewFundedSpot(blankModel(),copy));
});

test('ambiguous, incompatible, duplicate, partial or edited holdings and receipts stay open',()=>{
 for(const change of [
  m=>m.providers.push({...m.providers[0],id:'other'}),m=>m.accounts[0].type='savings',
  m=>m.positions.push({...asset(m),id:'other'}),m=>asset(m).coinId='bitcoin',
  m=>asset(m).costBasisExact='10',m=>asset(m).quantityExact='1',m=>asset(m).representedByPositionId=m.positions[0].id
 ]){
  const m=portfolio('prepared');change(m);assert.throws(()=>reviewFundedSpot(m,docs));
 }
 for(const change of [
  m=>m.csvSourceState.links.pop(),m=>m.csvSourceState.bindings.pop(),m=>m.csvSourceState.links[0].bookingId=bpDeposit(m).id,
  m=>buy(m).importSource.occurrence=2
 ]){
  const m=restore(oldJournal);change(m);assert.throws(()=>reviewFundedSpot(m,docs));
 }
 for(const change of [
  m=>m.bookings.pop(),m=>m.bookings.push(structuredClone(buy(m))),m=>buy(m).notes+=' changed',
  m=>bpDeposit(m).notes+=' changed',m=>buy(m).importSource.accountId=bpDeposit(m).accountId,
  m=>buy(m).importSource.externalId='other',m=>bpDeposit(m).external=false,
  ...[{feeMode:'included'},{external:false},{netConfirmed:false},{source:'bad'}].map(update=>m=>{
   const b=bpDeposit(m);b.importSource.sourcePayload=JSON.stringify({...proof(b),...update});
  })
 ]){
  const m=restore(oldShared());change(m);const before=JSON.stringify(m);
  assert.throws(()=>reviewFundedSpot(m,docs));assert.equal(JSON.stringify(m),before);
 }
});

test('isolated buys, later multi-group histories and independent Bitpanda credit controls remain separate',()=>{
 const one=filesFor();
 for(const files of [[one[0]],[one[1]],filesFor(rows.slice(1)),[one[0],bitpandaCreditFile()],
  [one[0],bitpandaCreditFile([bitpandaCreditRow])],
  filesFor([rows[0],{...rows[1],amount:'60',balance:'160'},{...rows[2],amount:'-3',balance:'0'}]),
   filesFor([...rows,{...rows[0],txid:'additional',refid:'later',time:'1999-01-04 12:00:00',amount:'10',balance:'50'}])]){
  assert.equal(reviewFundedSpot(blankModel(),documentsFor(files)),undefined);
 }
});

test('a matching journal cannot stand in for either native Kraken link after restore',()=>{
 const original=run(blankModel()).journal.draft;
 for(const saved of [original,oldJournal]){
  const cases=conflictingLinks(saved);
  for(const [label,m] of cases){
   for(const current of [m,restore(m)])for(const selection of [docs,reversed]){
    const before=JSON.stringify(current);
    assert.equal(mixedReviewTargets(current,selection),true);
    assert.throws(()=>reviewFundedSpot(current,selection),/offen/,label);
    assert.equal(JSON.stringify(current),before);
   }
  }
  const valid=restore(saved);
  valid.csvSourceState.links.reverse();valid.csvSourceState.bindings.reverse();
  for(const files of [docs,reversed])assert.equal(reviewFundedSpot(valid,files).repeat,true);
 }
});

test('check both source keys, original fields and transaction assignments even with valid link counts',()=>{
 const original=run(blankModel()).journal.draft;
 const [[,other],[,foreign]]=conflictingLinks(original);
 const links=original.csvSourceState.links;
 const altered=other.csvSourceState.links.find(l=>l.bookingId!==buy(other).id);
 const foreignETH=foreign.csvSourceState.links.find(l=>l.bookingId===buy(foreign).id);
 const changes=[
  // Keep key, view, and booking intact while changing one normalized
  // reference, amount, fee or balance with a valid portable payload digest.
  ...[0,7,8,9].map(index=>state=>{
   const link=state.links.find(l=>l.bookingId!==buy(original).id);
   const payload=JSON.parse(link.payload);payload[3][index]=index===0?'SYN-OTHER':'1';
   link.payload=JSON.stringify(payload);link.payloadDigest=sourceDigest(link.payload);
  }),
  state=>state.links.find(l=>l.bookingId===buy(original).id).key=foreignETH.key,
  state=>state.links.find(l=>l.bookingId!==buy(original).id).view=altered.view,
  state=>state.links[0].scope=altered.view,
  state=>state.links[0].day='1999-01-07',
  state=>state.links[0].bookingId=links[1].bookingId,
  state=>Object.assign(state.links[0],{accountId:links[1].accountId,positionId:links[1].positionId}),
  state=>state.bindings.find(a=>a.positionId).key=foreignETH.key,
  state=>state.links.push(foreignETH),
  state=>state.links.pop(),state=>state.links=[]
 ];
 for(const change of changes){
  const m=structuredClone(original);change(m.csvSourceState);
  for(const variant of [m,restore(m)])assert.throws(()=>reviewFundedSpot(variant,docs));
 }
 const duplicate=structuredClone(original);
 duplicate.csvSourceState.links[1]=duplicate.csvSourceState.links[0];
 assert.throws(()=>reviewFundedSpot(duplicate,docs));assert.throws(()=>restore(duplicate));
 const wrongBooking=structuredClone(original);
 const b=buy(wrongBooking),link=wrongBooking.csvSourceState.links.find(l=>l.bookingId===b.id);
 b.id=link.bookingId='unrelated';
 assert.throws(()=>reviewFundedSpot(wrongBooking,docs));
 const legacy=restore(oldShared());
 legacy.csvSourceState={version:1,bindings:[],links:[links[0]]};
 assert.throws(()=>reviewFundedSpot(legacy,docs));
});
