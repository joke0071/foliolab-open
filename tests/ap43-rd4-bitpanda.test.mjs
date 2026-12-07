import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {prepareBitpandaSourcePlan} from '../src/bitpanda-import.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {assertClosing,completeRows,corroboratedFunding,credit,csv,independentReward,missingFee,partialRows,purchase,stake,swapIn,swapOut} from './ap43-rd4-fixture.mjs';

const document=(rows,name='Q2 Labor.csv')=>inspectCSVBytes(new TextEncoder().encode(csv(rows)),{name});
const review={accounts:{},transfers:{}};
const plan=(model,rows)=>planBookingFileSelection(model,[document(rows)],review);

test('Bitpanda plans the exact regular review and retains source identities through restore and reselection',()=>{
 const funded=corroboratedFunding(),before=JSON.stringify(funded);
 assert.deepEqual(document(completeRows).findings.filter(f=>f.code).map(f=>[f.line,f.code]),[
  [4,'optional-reference-currency-missing'],
 ]);
 for(const rows of [completeRows,[...completeRows].reverse()]){
  const result=plan(funded,rows);
  assert.equal(result.count,11);
  assert.deepEqual(result.findings,[]);
  assert.equal(JSON.stringify(funded),before);
  assertClosing(result.draft);
  const restored=safeImport(JSON.parse(backup(result.draft,{includeHistory:true})));
  assertClosing(restored);
  const repeat=plan(restored,completeRows);
  assert.equal(repeat.count,0);
  assert.equal(repeat.reports[0].duplicates,9);
  assert.deepEqual(repeat.findings,[]);
  assert.equal(repeat.draft,restored);
  const changedLeg=plan(restored,[swapOut,{...swapIn,'Amount Asset':'0.03126'}]);
  assert.equal(changedLeg.count,0);
  assert.match(changedLeg.findings[0].reason,/Vorhandener Bitpanda-Vorgang.*geändert/);
  assert.equal(changedLeg.draft,restored);
 }
});

test('Bitpanda keeps an unqualified fee, its downstream movement and unrelated swap references open',()=>{
 const funded=corroboratedFunding(),result=plan(funded,partialRows);
 assert.equal(result.count,12);
 assert.equal(result.findings.length,4);
 assert.match(result.findings.find(f=>f.line===14).reason,/Fee asset/);
 assert.equal(result.findings.filter(f=>/verbundenen Quellbereich/.test(f.reason)).length,1);
 assert.equal(result.findings.filter(f=>/gemeinsamer Transaktions-ID/.test(f.reason)).length,2);
 assertClosing(result.draft,{partial:true});
 assert.equal(funded.bookings.length,1);
 const repeat=plan(result.draft,partialRows);
 assert.deepEqual(repeat.findings,result.findings);
 assert.equal(repeat.count,0);
 assert.equal(repeat.reports[0].duplicates,10);
 assert.equal(repeat.draft,result.draft);
 const atomic=planBookingFileSelection(funded,[document(partialRows)]);
 assert.equal(atomic.count,0);
 assert.equal(atomic.draft,funded);
});

test('Bitpanda holds both linked legs when one fails and preserves complete groups in independent streams',()=>{
 const row={...swapIn,Fee:'0.001','Fee asset':''};
 const inputs=[document([row,independentReward],'B.csv'),document([credit,purchase,swapOut],'A.csv')];
 const source=prepareBitpandaSourcePlan(inputs.map(file=>file.document));
 assert.equal(source.groups.filter(g=>g.swapPartner).length,2);
 const result=planBookingFileSelection(corroboratedFunding(),inputs,review);
 assert.equal(result.count,2);
 assert.equal(result.findings.length,1);
 assert.match(result.findings[0].reason,/Fee asset/);
 assert.deepEqual([result.findings[0].files,result.findings[0].line],[['B.csv'],3]);
 assert.deepEqual(result.draft.positions.map(p=>[p.symbol,p.quantityExact]).sort(),[
  ['DOT','0.187500000000000001'],['ETH','4'],['EUR','150'],
 ]);
});

test('Bitpanda isolates missing principal, unresolved tax and cross-asset fee without deriving amounts',()=>{
 const wrongTax={...purchase,'Tax Fiat':'3.25'};
 for(const [row,reason] of [
  [{...purchase,Fiat:''},/Fiat: Währung\/Asset/],
  [{...purchase,'Amount Asset':'','Asset market price':'3.1'},/Positive exakte Assetmenge/],
  [wrongTax,/Steuer benötigt einen gesonderten/],
  [{...purchase,'Fee asset':'BTC'},/gesonderten Mehrbeinabgleich/],
  [{...stake,'Amount Asset':'-','Asset market price':'5'},/Positive exakte Assetmenge/],
  [missingFee,/Fee asset/],
 ]){
  const result=plan(corroboratedFunding(),[credit,row,independentReward]);
  assert.equal(result.count,1);
  assert.equal(result.findings.length,1);
  assert.match(result.findings[0].reason,reason);
  assert.deepEqual(result.draft.positions.map(p=>p.symbol).sort(),['DOT','EUR']);
 }
});

test('Bitpanda does not append an earlier same-day trade behind booked source history',()=>{
 const initial=plan(corroboratedFunding(),[credit,purchase]);
 const earlier={...purchase,'Transaction ID':'RD4-LAB-EARLIER',Timestamp:'2017-02-03T07:12:03Z'};
 const result=plan(initial.draft,[earlier,independentReward]);
 assert.equal(result.count,1);
 assert.equal(result.findings.length,1);
 assert.match(result.findings[0].reason,/Chronologie zuerst abgleichen/);
 assert.deepEqual(result.draft.positions.map(p=>[p.symbol,p.quantityExact]).sort(),[
  ['DOT','0.187500000000000001'],['ETH','4'],['EUR','150'],
 ]);
});

test('Bitpanda requires unchanged paired swap evidence before excluding deliveries from external flows',()=>{
 const {draft}=plan(corroboratedFunding(),[credit,purchase,swapOut,swapIn]);
 const outgoing=draft.bookings.find(b=>b.type==='deliver_out');
 const incoming=draft.bookings.find(b=>b.type==='deliver_in');
 assert.deepEqual(portfolioExternalFlows(draft).map(f=>f.amountExactEUR),['250.625']);
 const incomplete={...draft,bookings:draft.bookings.filter(b=>b.id!==incoming.id)};
 assert.ok(portfolioExternalFlows(incomplete).some(f=>f.id===outgoing.id&&f.amountExactEUR===null));
 const amended={...draft,bookings:draft.bookings.map(b=>b.id===incoming.id?{...b,quantityExact:'0.0625'}:b)};
 assert.ok(portfolioExternalFlows(amended).some(f=>f.id===outgoing.id&&f.amountExactEUR===null));
 const receipt=plan(blankModel(),[{...swapIn,'Transaction Type':'deposit'}]);
 assert.equal(receipt.findings[0].code,'deposit-destination-open');
 assert.deepEqual(portfolioExternalFlows(receipt.draft),[]);
});
