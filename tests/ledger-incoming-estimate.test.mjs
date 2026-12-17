import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {ledgerIncomingCandidate,ledgerIncomingDayQuote,portfolioExternalFlows} from '../src/performance.js';
import {periodGain} from '../src/tab-summaries.js';
import {bookingOwnership} from '../src/import-identity.js';
import {ledger,ethIn,bittr} from './p0-multi-csv-fixture.mjs';

const doc=f=>inspectCSVBytes(f.buffer,{name:f.name});
const source=doc(ledger('Ledger-Eingang.csv',[ethIn]));
const plan=(files=[source])=>planBookingFileSelection(blankModel(),files,{accounts:{},transfers:{}}).draft;
const active={incomingEstimates:true};
function confirmed(model=plan()){
 const [b]=model.bookings;
 b.incomingValuation={status:'estimated',basis:'daily',coinId:'ethereum',unitPriceEURExact:'50'};
 return model;
}
test('Only a confirmed Ledger contribution is valued; exact day only and no inferred asset ID',()=>{
 const model=plan(),[b]=model.bookings,[p]=model.positions,[j]=model.journalEntries;
 assert.ok(ledgerIncomingCandidate(model,b,j,p));
 assert.equal(portfolioExternalFlows(model,active)[0].amountExactEUR,null);
 model.csvSessionHistories={[p.id]:{source:'Testkurs',currency:'EUR',priceType:'crypto-daily',points:[{date:'2025-01-02',total:'51'}]}};
 assert.equal(ledgerIncomingDayQuote(model,p,b.date),null);
 model.csvSessionHistories[p.id].points.push({date:b.date,total:'50'});
 assert.deepEqual(ledgerIncomingDayQuote(model,p,b.date),{price:'50',source:'Testkurs'});
 assert.equal(ledgerIncomingDayQuote(model,{...p,coinId:''},b.date),null);
 assert.equal(ledgerIncomingDayQuote(model,{...p,symbol:'MATIC',coinId:'polygon-ecosystem-token'},b.date),null);
});
test('Estimate is a chart contribution, not appreciation, acquisition cost, source change or official return',()=>{
 const original=plan(),model=confirmed(structuredClone(original)),[b]=model.bookings,[p]=model.positions;
 assert.equal(bookingOwnership(model,b),bookingOwnership(original,original.bookings[0]));
 assert.deepEqual(model.journalEntries,original.journalEntries);
 assert.equal(p.costBasisExact,original.positions[0].costBasisExact);
 const restored=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(restored.bookings[0].incomingValuation,b.incomingValuation);
 assert.equal(portfolioExternalFlows(restored)[0].amountExactEUR,null);
 assert.deepEqual(portfolioExternalFlows(restored,active)[0],{id:b.id,date:b.date,amountExactEUR:'100',status:'estimated'});
 const samples=[{date:'2024-12-31',total:100,coverage:'reconstructed'},{date:b.date,total:200,coverage:'reconstructed'}];
 assert.equal(periodGain(restored,samples,'reconstructed').gain,null);
 const estimate=periodGain(restored,samples,'reconstructed',active);
 assert.equal(estimate.gain,0);
 assert.equal(estimate.rate,0);
 assert.equal(estimate.net,100);
 assert.equal(estimate.incomingEstimated,true);
 restored.bookings[0].incomingValuation={...b.incomingValuation,basis:'manual',unitPriceEURExact:'55'};
 assert.equal(portfolioExternalFlows(restored,active)[0].amountExactEUR,'110');
});
test('Transfer, swap and proven funding win over an estimate, including when linked later',()=>{
 const model=confirmed(),[b]=model.bookings,[j]=model.journalEntries,[p]=model.positions;
 for(const kind of ['swap','transfer']){
  assert.equal(ledgerIncomingCandidate(model,{...b,type:kind},j,p),false);
 }
 model.externalCashFlows=[{id:b.id,date:b.date,amountEUR:80}];
 assert.equal(portfolioExternalFlows(model,active)[0].amountExactEUR,80);
 model.externalCashFlows=[];
 b.transferGroupId='test';
 assert.deepEqual(portfolioExternalFlows(model,active),[]);
 delete b.transferGroupId;
 model.journalEntries.push({...j,id:'swap-debit',type:'deliver_out'});
 assert.equal(portfolioExternalFlows(model,active)[0].amountExactEUR,null);
 const linked=plan([doc(bittr),doc(ledger('Ledger-Bittr.csv',[{'Operation Amount':'0.0248'}]))]);
 const received=linked.bookings.find(x=>x.type==='deliver_in'&&x.importSource?.sourceId==='ledger-live-csv-v1');
 assert.ok(received?.transferGroupId,'synthetic Bittr receipt linked');
 const entry=linked.journalEntries.find(x=>x.id===received.journalEntryId);
 assert.equal(ledgerIncomingCandidate(linked,received,entry,linked.positions.find(x=>x.id===received.positionId)),false);
});
