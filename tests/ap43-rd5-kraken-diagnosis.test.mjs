import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {krakenAutoallocationPairs,prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {krakenBalanceTrail,previewKrakenImport} from '../src/kraken-import.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {units} from '../src/decimal.js';
import {allocationFixture,allocationOracle} from './kraken-allocation-fixture.mjs';
import {allocationRows,krakenDiagnosisFile,rewards} from './ap43-rd5-kraken-diagnosis-fixture.mjs';

const inspect=file=>inspectCSVBytes(file.buffer,{name:file.name});
const take=(model,file)=>planBookingFileSelection(model,[inspect(file)],{accounts:{},transfers:{}});
const holdings=model=>Object.fromEntries(model.positions.map(p=>[
 model.accounts.find(a=>a.id===p.accountId).name+'/'+p.symbol,p.quantityExact,
]));
const noInventedOpening=model=>{
 assert.ok(model.openingPositions.every(p=>p.quantityExact==='0'));
 assert.ok(model.positions.every(p=>p.costBasisExact===null));
 assert.deepEqual(model.externalCashFlows,[]);
};
const expectedPicker={'Spot/BTC':'0.5','Earn/BTC':'0.02','Spot/ETH':'3','Earn/ETH':'0.25','Spot/SOL':'0.495'};

test('the picker keeps a proved four-leg allocation documentary and holds its exact Earn successors',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 for(const reverse of [false,true]){
  const file=krakenDiagnosisFile({reverse}),input=inspect(file).document;
  const explicit=prepareKrakenSourcePlan([input]);
  const native=prepareKrakenSourcePlan([input],{nativeAccounting:true});
  const principal=explicit.groups.find(g=>g.kind==='internal-transfer-batch');
  assert.deepEqual(principal.issues,[]);
  const evidence=native.sourceGroups.find(g=>g.id===principal.id);
  assert.equal(evidence.status,'documentary');
  const legs=evidence.members.filter(row=>row.exclusion==='autoallocation');
  const credits=evidence.members.filter(row=>row.exclusion==='fee-credit');
  assert.ok(evidence.members.every(row=>!row.issues.length));
  assert.deepEqual(credits.map(r=>[r.values.asset,r.deltaExact,r.feeExact,r.balanceExact]),[['FEE','0.75','0','0.75']]);
  assert.equal(native.groups.some(g=>g.id===principal.id),false);
  const pairs=krakenAutoallocationPairs(legs);
  assert.deepEqual(pairs.map(p=>p.asset),['BTC','ETH']);
  assert.equal(new Set(legs.map(row=>row.streamId)).size,4);

  // The existing independent oracle supplies the starts for each balance path.
  for(const expected of allocationOracle.expected){
   const row=legs.find(r=>r.values.asset===expected.asset&&r.values.wallet===expected.wallet);
   const following=expected.asset==='ETH'&&expected.wallet==='earn / liquid';
   const stream=[row,...explicit.observations.filter(r=>following&&r.streamId===row.streamId&&r.values.subtype==='reward')];
   assert.deepEqual(krakenBalanceTrail(stream,units(expected.before)).map(r=>[r.deltaExact,r.feeExact,r.balanceExact]),
    [[expected.delta,'0',expected.after],...(following?[['0.12','0.005','2.87'],['0.03','0.01','2.9']]:[])]);
  }

  const result=take(model,file),allocation=result.bookingGroups.find(g=>g.id===principal.id);
  assert.equal(allocation.status,'documented');
  assert.equal(allocation.members.length,5);
  assert.equal(allocation.coverage.quantity,'source-observations');
  assert.deepEqual(allocation.anchors,[]);
  const successors=result.bookingGroups.filter(g=>g.kind==='reward');
  assert.equal(successors.length,2);
  for(const successor of successors){
   assert.equal(successor.status,'blocked');
   assert.deepEqual(successor.dependentOn,[principal.id]);
   assert.deepEqual(successor.balanceFailures.map(f=>[f.availableExact,f.code]),[['0.25','balance-gap']]);
   assert.equal(successor.anchors[0].coverage,'source-quantity-only');
   for(const field of ['lotOrigin','costBasis','valuation'])
    assert.equal(successor.coverage[field],'unproven-by-source-balance');
  }
  assert.deepEqual(successors.map(g=>g.anchors[0].balanceExact),['2.87','2.9']);
  assert.deepEqual(holdings(result.draft),expectedPicker);
  assert.ok(result.draft.bookings.every(b=>['deliver_in','fee'].includes(b.type)));
  assert.deepEqual(result.draft.bookings.filter(b=>b.type==='fee').map(b=>[b.quantityExact,b.amountExactEUR]),[['0.005',null]]);
  noInventedOpening(result.draft);
 }
 const withoutCredit=take(model,krakenDiagnosisFile({includeCredit:false}));
 assert.deepEqual(holdings(withoutCredit.draft),expectedPicker);
 assert.deepEqual(withoutCredit.bookingGroups.filter(g=>g.kind==='reward').map(g=>g.status),['blocked','blocked']);
 assert.equal(JSON.stringify(model),before);
});

test('removing a counterpart defeats source proof, and a later balance cannot supply the missing start',()=>{
 const model=blankModel(),withoutCredit=allocationRows.slice(0,-1);
 const {groups}=prepareKrakenSourcePlan([inspect(krakenDiagnosisFile({legs:withoutCredit,following:[]})).document]);
 const incomplete=groups.find(g=>g.rows.some(row=>row.values.subtype==='autoallocation'));
 assert.equal(incomplete.kind,'unresolved');
 assert.equal(krakenAutoallocationPairs(incomplete.rows),null);
 const missing=take(model,krakenDiagnosisFile({legs:withoutCredit}));
 assert.deepEqual(holdings(missing.draft),expectedPicker);
 const first=missing.bookingGroups.find(g=>g.kind==='reward');
 assert.equal(first.primary.code,'balance-gap');
 assert.deepEqual(first.dependentOn,[]);

 const later=take(model,krakenDiagnosisFile({legs:[],following:[rewards[1]],includeFunding:false,includeIsolated:false}));
 assert.equal(later.draft,model);
 assert.equal(later.count,0);
 const [group]=later.bookingGroups;
 assert.equal(group.members[0].beforeExact,'2.87');
 assert.equal(group.members[0].balanceExact,'2.9');
 assert.deepEqual(group.anchors,[]);
 assert.equal(group.primary.code,'balance-gap');
 assert.deepEqual(later.draft.openingPositions,[]);
 assert.deepEqual(later.draft.positions,[]);
 assert.deepEqual(later.draft.journalEntries,[]);
 assert.equal(replayJournalQuantities(later.draft,{includeCosts:true}).costs.size,0);
 noInventedOpening(later.draft);
});

test('the bounded explicit preview accepts the existing oracle with confirmed starts',()=>{
 const {m,assignments,text,group}=allocationFixture();
 const baseline=JSON.stringify(m);
 assert.deepEqual(m.positions.map(p=>p.quantityExact),allocationOracle.expected.map(r=>r.before));
 const options={openingConfirmed:true,sourceReview:true};
 const preview=previewKrakenImport(m,[text],assignments,options);
 assert.deepEqual(preview.issues,[]);
 assert.deepEqual(preview.groups.map(g=>[g.id,g.status]),[[group,'ready']]);
 assert.deepEqual(preview.simulated.positions.map(p=>p.quantityExact),allocationOracle.expected.map(r=>r.after));
 assert.deepEqual(preview.simulated.bookings.map(b=>[b.type,b.feeEUR]),[['transfer',0],['transfer',0]]);
 assert.deepEqual(preview.simulated.openingPositions,m.openingPositions);
 assert.deepEqual(preview.simulated.externalCashFlows,[]);
 const native=previewKrakenImport(m,[text],assignments,{...options,nativeAccounting:true});
 assert.deepEqual(native.groups,[]);
 assert.equal(native.source.sourceGroups[0].status,'documentary');
 assert.deepEqual(native.simulated.positions,m.positions);
 assert.deepEqual(native.simulated.bookings,[]);
 assert.equal(JSON.stringify(m),baseline);
});
