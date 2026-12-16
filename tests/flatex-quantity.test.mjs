import assert from 'node:assert/strict';
import test from 'node:test';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {sourceUnmodified} from '../src/import-identity.js';
import {loadCSVValuations} from '../src/csv-valuation.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {classicOrderFiles} from './flatex-quantity-fixture.mjs';

const plan=(m,files)=>planBookingFileSelection(m,rd6Documents(files),{});
const restore=m=>safeImport(JSON.parse(backup(m)));
const interest={0:'08.05.2003',1:'08.05.2003',4:'Zinsgutschrift',5:'BANK-OLD',6:'1'};
const cashOnly=classicOrderFiles({otherCash:[interest]}).slice(1);
test('Classic executed units survive unresolved cash, fresh and after a cash-only import',async()=>{
 for(const reverse of [false,true]){
  const files=classicOrderFiles({reverse,otherCash:[interest]});
  const old=restore(plan(blankModel(),cashOnly).draft);
  assert.deepEqual(old.bookings.map(b=>b.type),['interest']);
  for(const m of [blankModel(),old]){
   const before=backup(m),result=plan(m,reverse?files.toReversed():files);
   assert.equal(backup(m),before);
   assert.equal(result.count,2-m.bookings.length);
   const saved=restore(result.draft);
   assert.deepEqual(saved.bookings.map(b=>b.type).sort(),['buy','interest']);
   const position=saved.positions.find(p=>p.isin),wallet=saved.positions.find(p=>p.kind==='cash');
   assert.equal(position.quantityExact,'2.375');
   assert.equal(wallet.quantityExact,'1');
   assert.ok(wallet.cashOpenFrom);
   assert.deepEqual(portfolioExternalFlows(saved),[]);
   assert.equal(position.costBasisExact,null);
   const replay=replayJournalQuantities(saved,{includeCosts:true});
   assert.equal(replay.ok,true);
   assert.ok(saved.bookings.every(b=>sourceUnmodified(saved,b)));
   const priced=await loadCSVValuations(saved,{enabled:false,directories:[]});
   assert.equal(priced.view.positions.find(p=>p.id===position.id).kind,'etf');
   assert.equal(priced.current,0);
   const bytes=backup(saved);
   for(const input of [files,files.toReversed(),[files[0]],[files[1]],files.concat(files)]){
    const repeat=plan(saved,input);
    assert.equal(repeat.count,0);
    assert.equal(repeat.draft,saved);
    assert.equal(backup(saved),bytes);
   }
  }
 }
});

import {assertCSVPlan} from '../src/csv-plan-audit.js';
import {distributionFiles} from './flatex-quantity-fixture.mjs';
import {six} from './p0-multi-csv-fixture.mjs';

test('source groups reconcile with all five planners, joined entries and transfer links before saving',()=>{
 const m=blankModel(),files=[...distributionFiles().files,...six.slice(2)];
 const result=plan(m,files);
 const coverage=result.reports.flatMap(r=>r.audit?.totals??[]);
 assert.deepEqual(coverage.map(r=>r.provider).sort(),['Bitpanda','Bittr','Flatex AT','Kraken','Ledger Live']);
 assert.deepEqual(coverage.find(r=>r.provider==='Flatex AT').orders,{ready:2,existing:0,open:0});
 assert.equal(coverage.find(r=>r.provider==='Bittr').ready,2);
 assert.equal(coverage.find(r=>r.provider==='Kraken').ready,3);
 assert.equal(result.count,23);
 assert.equal(result.linkedTransfers,2);
 assertCSVPlan(m,result);
 for(const source of new Set(result.draft.bookings.map(b=>b.importSource.sourceId))){
  const missing=structuredClone(result);
  const i=missing.draft.bookings.findIndex(b=>b.importSource.sourceId===source);
  const [b]=missing.draft.bookings.splice(i,1);
  missing.draft.journalEntries=missing.draft.journalEntries.filter(j=>j.id!==b.journalEntryId);
  missing.count--;
  assert.throws(()=>assertCSVPlan(m,missing),/CSV-Abgleich/);
 }
 const repeated=plan(result.draft,files.toReversed());
 assert.equal(repeated.count,0);
 assert.deepEqual(repeated.reports.find(r=>r.provider==='Flatex AT').audit.totals[0].orders,{ready:0,existing:2,open:0});
});

test('a separately documented deposit can cover only the original debit, never the purchase credit',()=>{
 const first=restore(plan(blankModel(),classicOrderFiles()).draft);
 const fund={0:'02.03.2003',1:'02.03.2003',4:'Einzahlung Test',5:'BANK-NEW',6:'19'};
 const files=classicOrderFiles({otherCash:[fund]});
 const confirmed=plan(first,files);
 assert.equal(confirmed.count,2);
 const saved=restore(confirmed.draft);
 assert.equal(saved.bookings.filter(b=>b.type==='buy').length,1);
 assert.equal(saved.bookings.find(b=>b.type==='buy').reconciliationStatus,'recorded');
 assert.equal(saved.positions.find(p=>p.kind==='cash').quantityExact,'0');
 assert.equal(portfolioExternalFlows(saved).length,1);
 assert.equal(plan(saved,files).count,0);
 const other=plan(first,classicOrderFiles({otherCash:[fund],debit:{5:'BANK-OTHER'}}));
 assert.deepEqual(other.draft.bookings.map(b=>b.type).sort(),['buy','deposit']);
 assert.equal(other.draft.bookings.find(b=>b.type==='buy').reconciliationStatus,'unresolved-clearing');
});

test('no false ETF, unmatched or conflicting collection, oversale or deposit from the execution alone',()=>{
 for(const security of ['ZZ00SYNTH001','IE00BK5BQT80']){
  const result=plan(blankModel(),classicOrderFiles({security}));
  assert.equal(result.draft.positions[0].kind,security.startsWith('ZZ')?'stock':'etf');
  assert.equal(result.draft.bookings[0].reconciliationStatus,'unresolved-clearing');
  assert.equal(result.draft.externalCashFlows.length,0);
 }
 for(const credit of [{6:'18'},{9:'SECOND'},{4:'Kauf ZZ00SYNTH001 701234567'},{0:'20.03.2003'}])
  assert.equal(plan(blankModel(),classicOrderFiles({credit})).count,0);
 const sale='ORDER Verkauf IE00BK5BQT80 701234569 Ausführung';
 const bad=plan(blankModel(),classicOrderFiles({
  otherDepot:[{1:'13.03.2003',2:'14.03.2003',3:'IE00BK5BQT80',5:'-3',7:sale,8:'DEP-3',9:'10'}],
  otherCash:[{0:'13.03.2003',1:'14.03.2003',4:sale,5:'BANK-4',6:'30'}],
 }));
 assert.deepEqual(bad.draft.bookings.map(b=>b.type),['buy']);
 assert.deepEqual(bad.reports[0].audit.totals[0].orders,{ready:1,existing:0,open:1});
});

import {earlySale} from './flatex-quantity-fixture.mjs';
import {projectHistoricalPosition} from '../src/historical-position-value.js';
import {valueEUR} from '../src/model.js';

const withStatement=(model,files,date,rows,overrides={})=>{
 const first=plan(model,files);
 const {scope}=first.reports.find(r=>r.statementOffer).statementOffer;
 return planBookingFileSelection(model,rd6Documents(files),{flatexStatement:{scope,date,confirmed:true,rows,...overrides}});
};
const mark='IE00BK5BQT80;5;11,25';

test('prior disposal leaves later independent units visible but unvalued until a confirmed custody statement',()=>{
 const m=blankModel(),files=earlySale();
 const incomplete=restore(plan(m,files).draft);
 const [fund]=incomplete.positions;
 assert.equal(fund.quantityExact,'2.375');
 assert.equal(fund.inventoryOpen,true);
 assert.equal(valueEUR({...fund,price:100,priceExact:'100'}),null);
 assert.equal(projectHistoricalPosition(incomplete,fund.id,{dates:['2003-03-10']}).rows[0].quantityExact,null);
 assert.equal(plan(incomplete,files).count,0);
 for(const bad of [{scope:'changed'},{confirmed:false},{date:'invalid'},{rows:mark+'\n'+mark},{rows:'ZZ00NOTKNOWN;14;2'}])
  assert.throws(()=>withStatement(m,files,'2003-03-03',mark,bad),/Depotauszug/);
 const result=withStatement(m,files,'2003-03-03',mark);
 const saved=restore(result.draft);
 const p=saved.positions.find(p=>p.isin);
 assert.equal(p.quantityExact,'4.375');
 assert.equal(p.costBasisExact,null);
 assert.equal(saved.bookings.filter(b=>b.type==='sell').length,1);
 assert.deepEqual(portfolioExternalFlows(saved),[]);
 const hist=projectHistoricalPosition(saved,p.id,{dates:['2003-03-02','2003-03-03','2003-03-04']}).rows;
 assert.deepEqual(hist.map(d=>[d.quantityExact,d.valueEURExact]),[[null,null],['5','56.25'],['2',null]]);
 assert.equal(hist[1].priceType,'statement');
 assert.equal(plan(saved,earlySale(true).toReversed()).count,0);
 const tampered=structuredClone(saved);
 tampered.positions.find(p=>p.isin).depotStatement.quantity='10';
 assert.throws(()=>restore(tampered),/Depotauszug/);
});

test('a covered execution does not cover a later cash settlement or another provider',()=>{
 const files=classicOrderFiles({execution:{1:'31.12.2002',2:'01.01.2003'},debit:{0:'01.01.2003',1:'01.01.2003'},credit:null,
  otherCash:[interest]});
 const input=[...files,...six.slice(2)];
 const first=withStatement(blankModel(),input,'2002-12-31',mark);
 const report=first.reports.find(r=>r.provider==='Flatex AT');
 assert.deepEqual(report.audit.totals[0].orders,{ready:0,existing:0,open:0,covered:1});
 assert.ok(first.findings.some(f=>f.reason.includes('Verrechnungskonto separat')));
 const saved=restore(first.draft);
 const p=saved.positions.find(p=>p.isin);
 assert.equal(p.quantityExact,'5');
 assert.equal(saved.positions.find(x=>x.providerId===p.providerId&&x.kind==='cash').quantityExact,'1');
 assert.equal(saved.bookings.filter(b=>b.positionId===p.id).length,0);
 assert.equal(first.count,15);
 assert.equal(plan(saved,input.toReversed()).count,0);
});

import {closingFiles} from './flatex-quantity-fixture.mjs';
test('one attested technical rebooking requires the exact depot, event, opening and final sale',()=>{
 const m=blankModel(),date='2003-03-03',files=closingFiles();
 const run=(files,keys=[],rows=mark)=>withStatement(m,files,date,rows,{rebookings:keys});
 const first=run(files);
 assert.equal(first.draft.bookings.filter(b=>b.type==='sell').length,0);
 const [review]=first.reports[0].statementOffer.rebookings;
 assert.equal(review.missing,'4');
 assert.equal(review.saleQuantity,'7.375');
 const keys=[review.id];
 for(const changed of [{nominal:'2'},{reference:'OTHER'},{sale:'7'},{scope:'OTHER'}])
  assert.throws(()=>run(closingFiles(changed),keys),/Depotauszug|Wiedereinbuchung/);
 assert.throws(()=>run(files,keys,mark.replace(';5;',';6;')),/Wiedereinbuchung/);
 const selected=run(closingFiles({reverse:true}).toReversed(),keys);
 const state=restore(selected.draft),p=state.positions.find(p=>p.isin);
 assert.equal(p.quantityExact,'0');
 assert.ok(!p.inventoryOpen);
 assert.equal(state.bookings.filter(b=>b.type==='sell').length,1);
 assert.equal(p.realizedPnLExact,null);
 assert.deepEqual(portfolioExternalFlows(state),[]);
 assert.deepEqual(selected.reports[0].audit.totals[0].orders,{ready:2,existing:0,open:0});
 for(const repeated of [files,[...files,...files]]){
  const again=plan(state,repeated);
  assert.equal(again.count,0);
  assert.equal(again.evidenceUpdates,0);
  assert.ok(!again.findings.some(f=>!f.ignored&&/mengenneutral/.test(f.reason)));
  assert.ok(again.findings.some(f=>f.ignored&&/Wiedereinbuchung/.test(f.reason)));
 }
 assert.ok(plan(state,closingFiles({nominal:'2'})).findings.some(f=>!f.ignored&&/mengenneutral/.test(f.reason)));
});

import {splitTranches} from './flatex-quantity-fixture.mjs';
test('multiple split tranches require one exact ratio, all units and no cash signal before a closing sale',()=>{
 const start=blankModel();
 for(const reverse of [true,false]){
  const first=withStatement(start,splitTranches({reverse}),'2003-03-03',mark);
  const saved=restore(first.draft);
  assert.deepEqual(saved.bookings.toSorted((a,b)=>a.date.localeCompare(b.date)).map(b=>b.type),['split','sell']);
  assert.equal(saved.positions[0].quantityExact,'0');
  assert.equal(saved.positions[0].realizedPnLExact,null);
  assert.equal(saved.journalEntries.find(j=>j.type==='split').evidenceIds.length,4);
  assert.deepEqual(portfolioExternalFlows(saved),[]);
  assert.equal(plan(saved,splitTranches({reverse:!reverse})).count,0);
 }
 for(const invalid of [{amount:'5'},{details:'Split 1:2'},{details:'Split 1:3 mit Barausgleich'}]){
  const held=withStatement(start,splitTranches(invalid),'2003-03-03',mark);
  assert.equal(held.draft.bookings.length,0);
  assert.equal(held.draft.positions[0].inventoryOpen,true);
 }
});

import {mergerCorrections} from './flatex-quantity-fixture.mjs';
test('a complete technical reversal and reissue on the same value date consumes each source exactly once',()=>{
 const initial=blankModel(),day='2003-03-03',rows=mark.replace(';5;',';3;');
 for(const reverse of [false,true]){
  const first=withStatement(initial,mergerCorrections({reverse}),day,rows);
  const saved=restore(first.draft);
  assert.equal(saved.positions.find(p=>p.isin==='IE00BK5BQT80').quantityExact,'0');
  assert.equal(saved.positions.find(p=>p.isin==='IE00SYNTH002').quantityExact,'3');
  assert.ok(saved.positions.every(p=>!p.inventoryOpen&&p.costBasisExact==null));
  assert.deepEqual(portfolioExternalFlows(saved),[]);
  assert.ok(saved.bookings.every(b=>b.type==='merger'));
  assert.equal(new Set(saved.journalEntries.flatMap(e=>e.evidenceIds)).size,12);
  const again=plan(saved,mergerCorrections({reverse:!reverse}));
  assert.equal(again.count,0);
  assert.equal(again.reports[0].duplicates,12);
  assert.equal(first.reports[0].audit.totals[0].ready,2);
  assert.equal(again.reports[0].audit.totals[0].existing,2);
 }
 for(const bad of [{partial:true},{change:' mit Barausgleich'},{extra:[{1:'08.03.2003',2:'08.03.2003',3:'IE00BK5BQT80',5:'-1',7:'Storno Fusion',8:'EXTRA'}]}]){
  const partial=withStatement(initial,mergerCorrections(bad),day,rows);
  assert.equal(partial.draft.bookings.length,0);
  assert.equal(partial.draft.positions[0].quantityExact,'3');
  assert.equal(partial.draft.positions[0].inventoryOpen,true);
 }
});
