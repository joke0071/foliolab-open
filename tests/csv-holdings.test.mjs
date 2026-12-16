import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,valueEUR,totalEUR} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {projectHistoricalPosition} from '../src/historical-position-value.js';
import {aggregateValuePresentation} from '../src/quote-quality.js';
import {accountCashNominal} from '../src/cash-terms.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {bitpandaCreditFile,bitpandaCreditRow,bitpandaDependentPurchase,kraken} from './p0-multi-csv-fixture.mjs';

const plan=(files,m=blankModel())=>planBookingFileSelection(m,rd6Documents(files),{accounts:{},transfers:{}});
const deposit={...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'};
const buy=bitpandaDependentPurchase;
const sell={...buy,'Transaction ID':'SALE',Timestamp:'2025-01-02T04:00:00Z','Transaction Type':'sell','In/Out':'incoming','Amount Asset':'0.2','Amount Fiat':'40',Fee:'1'};
const cash=m=>m.positions.find(p=>p.kind==='cash'&&p.symbol==='EUR');

test('Bitpanda net EUR legs and included fees are already journaled exactly once',()=>{
 for(const rows of [[deposit,buy,sell],[sell,buy,deposit]]){
  const files=[bitpandaCreditFile(rows)],{draft:m,count}=plan(files);
  assert.equal(count,3);
  assert.equal(cash(m).quantityExact,'140');
  assert.equal(valueEUR(cash(m)),140);
  assert.equal(m.positions.find(p=>p.symbol==='ETH').quantityExact,'0.3');
  assert.equal(m.bookings.filter(b=>b.cashPositionId===cash(m).id).length,2);
  assert.equal(m.bookings.find(b=>b.type==='sell').feeEUR,1);
  assert.equal(m.externalCashFlows.length,1);
  assert.equal(plan(files,safeImport(JSON.parse(backup(m)))).count,0);
 }
});

test('Blocked EUR trade retains recorded journal balance but cannot claim available cash or complete history',()=>{
 const files=[bitpandaCreditFile([deposit,{...buy,'Tax Fiat':'2'}]),kraken()];
 const r=plan(files),m=safeImport(JSON.parse(backup(r.draft)));
 const p=cash(m);
 assert.equal(p.quantityExact,'200');
 assert.equal(valueEUR(p),null);
 assert.equal(accountCashNominal(m,m.accounts.find(a=>a.id===p.accountId)),null);
 assert.equal(totalEUR(m),null);
 assert.equal(aggregateValuePresentation(m.positions,null,String).value,'40');
 assert.match(aggregateValuePresentation(m.positions,null,String).note,/Kontostand offen/);
 assert.equal(projectHistoricalPosition(m,p.id,{dates:['2025-01-01']}).rows[0].valueEURExact,null);
 assert.equal(plan(files.toReversed(),m).count,0);
 assert.equal(m.bookings.filter(b=>b.positionId===p.id).length,1);
});

import {closedCSVPositions} from '../src/csv-holdings.js';
import {bittr,independentWalletFile} from './p0-multi-csv-fixture.mjs';

test('only journal-proven zero holdings are closed, all history is retained',()=>{
 const m=plan([bittr,independentWalletFile()]).draft;
 const out=m.positions.find(p=>p.symbol==='BTC'&&p.quantityExact==='0');
 assert.ok(closedCSVPositions(m).has(out.id));
 assert.equal(closedCSVPositions(m).size,2);
 for(const quantityExact of [null,'-1','0.000000000000000001']){
  const changed=structuredClone(m);changed.positions.find(p=>p.id===out.id).quantityExact=quantityExact;
  assert.equal(closedCSVPositions(changed).has(out.id),false);
 }
 assert.equal(closedCSVPositions({...m,journalEntries:[]}).size,0);
 assert.equal(m.bookings.length,7);
});

test('existing excluded EUR evidence migrates idempotently without rewriting orders, lots or unrelated manual funds',()=>{
 const files=[bitpandaCreditFile([deposit,{...buy,'Amount Fiat':'0.05'}])];
 const prior=JSON.parse(backup(plan(files).draft));
 delete cash(prior).cashOpenFrom;
 const migrated=safeImport(prior);
 assert.equal(cash(migrated).cashOpenFrom,'2025-01-01');
 assert.deepEqual(migrated.bookings,prior.bookings);
 assert.deepEqual(migrated.journalEntries,prior.journalEntries);
 assert.equal(cash(prior).cashOpenFrom,undefined);
 assert.equal(backup(safeImport(JSON.parse(backup(migrated)))),backup(migrated));
 const repeat=plan(files,migrated);
 assert.equal(repeat.count,0);
 assert.equal(repeat.draft,migrated);
});

import {createAccount,createPosition,createProvider} from '../src/model.js';
test('a separate manual deposit is neither closed nor set to unknown by a foreign cash gap',()=>{
 const m=blankModel();
 m.providers.push(createProvider({id:'manual',name:'Independent'}));
 m.accounts.push(createAccount({id:'savings',providerId:'manual',type:'savings',name:'Savings',currency:'EUR'},m));
 const p=createPosition({id:'manual-funds',providerId:'manual',accountId:'savings',kind:'cash',name:'Balance',currency:'EUR',quantity:'80.01',price:1},m);
 m.positions.push(p);
 const files=[bitpandaCreditFile([deposit,{...buy,'Tax Fiat':'2'}]),bittr,independentWalletFile()];
 const draft=plan(files,m).draft;
 assert.equal(valueEUR(draft.positions.find(x=>x.id===p.id)),80.01);
 assert.deepEqual(draft.positions.find(x=>x.id===p.id),p);
 assert.equal(plan(files.toReversed(),draft).count,0);
});
