import assert from 'node:assert/strict';
import test from 'node:test';
import {blankModel,createPosition,backup,safeImport,totalEUR} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {depot,flatexCash,bitpandaCreditFile,bitpandaCreditRow,bittr,csvFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {portfolioExternalFlows} from '../src/performance.js';
import {settlementView} from '../src/csv-holdings.js';
const fixture=()=>{
 const cash=csvFile('market.csv',krakenCSV([{type:'deposit',subtype:'',asset:'EUR',subclass:'fiat',amount:'60',balance:'60',fee:'0',feecurrency:'EUR'}]));
 const deposit=bitpandaCreditFile([{...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'}]);
 return safeImport(JSON.parse(backup(planBookingFileSelection(blankModel(),rd6Documents([depot,flatexCash,deposit,bittr,cash]),{}).draft)));
};
test('a CSV settlement view only scopes current values and keeps manual cash in the very same account',()=>{
 const model=fixture(),cash=model.positions.filter(p=>p.kind==='cash');
 assert.equal(cash.length,4);
 const [auto]=cash;
 const manual=createPosition({name:auto.name,kind:'cash',quantity:43,currency:'EUR',price:1,providerId:auto.providerId,accountId:auto.accountId},model);
 model.positions.push(manual);
 const before=backup(model),flows=portfolioExternalFlows(model);
 const visible=settlementView(model);
 assert.deepEqual(visible.positions.filter(p=>p.kind==='cash'),[manual]);
 assert.equal(totalEUR(visible),43);
 assert.equal(visible.bookings,model.bookings);
 assert.equal(visible.journalEntries,model.journalEntries);
 assert.ok(visible.accounts.some(a=>a.id===manual.accountId));
 assert.equal(settlementView(model,true),model);
 assert.equal(backup(model),before);
 assert.deepEqual(portfolioExternalFlows(model),flows);
});
test('a manual movement, dated opening, explicit cash terms or unproven origin protects the actual balance',()=>{
 for(const guard of ['movement','opening','terms','unknown']){
  const m=fixture(),cash=m.positions.find(p=>p.kind==='cash'&&p.quantityExact==='200');
  if(guard==='movement')m.bookings.push({type:'deposit',positionId:cash.id,quantityExact:'1'});
  if(guard==='opening')m.openingPositions.find(o=>o.positionId===cash.id).asOf='2001-01-01';
  if(guard==='terms')m.accounts.find(a=>a.id===cash.accountId).cashTerms={};
  if(guard==='unknown')m.bookings.find(b=>b.positionId===cash.id).importSource.sourceId='other';
  assert.ok(settlementView(m).positions.includes(cash));
 }
});
