import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,migratePortfolio,safeImport} from '../src/model.js';
import {buildAssetWizardDraft} from '../src/asset-wizard-core.js';
import {bookingEditRequest,previewAuditedBookingChange as previewBookingChange,prepareBookingChange,prepareBookingUndo} from '../src/booking-management.js';
import {executeTransaction,ledgerQuantityAudit,openingOverlap} from '../src/transactions.js';
import {portfolioTwr,portfolioXirr,portfolioExternalFlows} from '../src/performance.js';
import {projectHistoricalPortfolio,historicalWealthView} from '../src/historical-portfolio-value.js';
import {capitalReferenceSeries} from '../src/capital-flows.js';
import {inferMapping,parseCSV,previewCSV} from '../src/csv-import.js';
import {readBookingCSV,writeBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';

const start='2026-01-05',next='2026-01-06';
function opening(model=blankModel(),input={}){
 return buildAssetWizardDraft(model,{kind:'etf',name:'Synthetic ETF',symbol:'SYN',isin:'IE0000000001',currency:'EUR',
  quantity:'10',date:start,openingMarketValueEUR:'120',costBasisEUR:'100',
  providerId:'__new__',providerName:'Synthetic provider',accountId:'__new__',accountName:'Synthetic custody',...input});
}
function cash(model,providerId,input={}){
 return opening(model,{kind:'cash',name:'Synthetic cash',symbol:'EUR',isin:'',providerId,accountName:'Synthetic cash',
  accountType:'savings',quantity:'0',...input});
}
function change(model,request){
 return prepareBookingChange(model,request,{confirmed:true,expectedModel:JSON.stringify(model)});
}

test('Journal opening separates FIFO, market value and cash through edit, undo and sale',()=>{
 const first=opening(),{draft,positionId}=first;
 const booking=draft.bookings[0],openingJournal=draft.journalEntries[0];
 assert.equal(booking.type,'deliver_in');
 assert.equal(booking.cashPositionId,null);
 assert.equal(booking.targetPositionId,null);
 assert.equal(openingJournal.postings.length,1);
 assert.equal(draft.positions[0].costBasisExact,'100');
 assert.equal(draft.openingPositions[0].quantityExact,'0');
 assert.deepEqual(portfolioExternalFlows(draft),[{id:booking.id,date:start,amountExactEUR:'120'}]);
 const before=JSON.stringify(draft);
 const {candidate,receipt}=change(draft,bookingEditRequest(booking,{costBasisEUR:'90',reason:'Synthetic lot correction'}));
 assert.equal(candidate.positions[0].costBasisExact,'90');
 assert.equal(candidate.externalCashFlows[0].amountExactEUR,'120');
 assert.equal(JSON.stringify(prepareBookingUndo(candidate,receipt)),before);
 const removed=change(draft,{action:'remove',ids:[booking.id],reason:'Synthetic opening removed'}).candidate;
 assert.equal(removed.positions[0].quantityExact,'0');
 assert.equal(removed.externalCashFlows.length,0);
 const settlement=cash(draft,first.providerId);
 const portfolio=settlement.draft;
 executeTransaction(portfolio,{type:'sell',date:next,positionId,cashPositionId:settlement.positionId,quantity:'4',unitPrice:'15'});
 assert.deepEqual(portfolio.positions.map(p=>[p.quantityExact,p.costBasisExact,p.realizedPnLExact]),[['6','60','20'],['60',null,null]]);
 const sold=JSON.stringify(portfolio);
 const blocked=previewBookingChange(portfolio,{ids:[booking.id],action:'remove',reason:'Synthetic removal'});
 assert.equal(blocked.ready,false);
 assert.equal(JSON.stringify(portfolio),sold);
});

test('Two dated values at 120 EUR and a separate FIFO basis of 100 yield exactly zero returns',()=>{
 const {draft,positionId}=opening();
 draft.priceHistories[positionId]={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:start,total:12},{date:next,total:12}]};
 const {days}=projectHistoricalPortfolio(draft);
 assert.deepEqual(days.map(d=>d.totalEURExact),['120','120']);
 assert.equal(portfolioXirr(draft,start,next),0);
 assert.equal(portfolioTwr(draft,start,next),0);
 assert.deepEqual(capitalReferenceSeries(draft,days).map(d=>d.total),[120,120]);
 draft.priceHistories[positionId].points=[{date:start,total:12},{date:'2026-01-07',total:12}];
 assert.equal(historicalWealthView(draft).samples.at(-1).breakBefore,true);
 assert.equal(portfolioTwr(draft,start,'2026-01-07'),0,'No flow boundary needs an intervening quote');
 assert.equal(portfolioXirr(draft,start,'2026-01-07'),0);
});

test('Cash-only journal carries idle days and counts interest separately from transfers',()=>{
 const first=opening(blankModel(),{kind:'cash',symbol:'EUR',isin:'',quantity:'1000',accountName:'Synthetic savings',accountType:'savings'});
 const {draft,positionId}=cash(first.draft,first.providerId,{accountName:'Synthetic term'});
 const dates=['2026-01-05','2026-01-06','2026-01-07','2026-01-08','2026-01-09','2026-01-10'];
 executeTransaction(draft,{type:'transfer',date:dates[1],positionId:first.positionId,targetPositionId:positionId,quantity:'600'});
 executeTransaction(draft,{type:'interest',date:dates[3],positionId:first.positionId,quantity:'5'});
 executeTransaction(draft,{type:'interest',date:dates[5],positionId,quantity:'18'});
 executeTransaction(draft,{type:'transfer',date:dates[5],positionId,targetPositionId:first.positionId,quantity:'618'});
 assert.deepEqual(projectHistoricalPortfolio(draft).days.map(day=>day.totalEURExact),['1000','1000','1000','1005','1005','1023']);
 assert.deepEqual(portfolioExternalFlows(draft).map(flow=>flow.amountExactEUR),['1000']);
 assert.ok(Math.abs(portfolioTwr(draft,dates[0],dates[5])-.023)<1e-14);
});

test('Opening cutoff covers the full CSV purchase, including cash and fees',()=>{
 for(const boundary of ['start','end','unknown']){
  const first=opening(blankModel(),{openingBoundary:boundary,quantity:boundary==='end'?'12':'10'});
  const {draft,positionId}=cash(first.draft,first.providerId,{openingBoundary:boundary,quantity:'100'});
  const csv=parseCSV('Datum;Typ;Symbol;Menge;Preis;Gebühr;Steuer;ID\n'+start+';Kauf;SYN;2;12;1;0;synthetic-ap07');
  const preview=previewCSV(draft,csv,inferMapping(csv.headers),{cashPositionId:positionId});
  assert.equal(preview.rows[0].status,{start:'ready',end:'opening-included',unknown:'overlap-open'}[boundary],JSON.stringify(preview.issues));
  assert.deepEqual(preview.simulated.positions.map(row=>row.quantityExact),boundary==='start'?['12','75']:[boundary==='end'?'12':'10','100']);
  if(boundary==='start')assert.equal(previewCSV(preview.simulated,csv,inferMapping(csv.headers),{cashPositionId:positionId}).duplicates,1);
  if(boundary==='end')assert.equal(openingOverlap(draft,start,[first.positionId,'unproven-cash']),'overlap-open');
 }
});

test('A dated intraday opening admits only sources with a comparable timestamp',()=>{
 const first=opening(blankModel(),{openingBoundary:'instant',openingTime:'2026-01-05T13:00+01:00'});
 const {draft,positionId}=cash(first.draft,first.providerId,{openingBoundary:'instant',openingTime:'2026-01-05T12:00Z',quantity:'100'});
 const positions=[first.positionId,positionId];
 assert.equal(openingOverlap(draft,start,positions,{time:'2026-01-05T12:01Z'}),'new');
 assert.equal(openingOverlap(draft,start,positions,{time:'2026-01-05T11:59Z'}),'opening-included');
 assert.equal(openingOverlap(draft,start,positions,{time:'2026-01-05T12:00Z'}),'overlap-open');
 assert.equal(openingOverlap(draft,start,positions,{time:'2026-01-05T12:01'}),'overlap-open');
});

test('A verified closing opening adds capital to a running portfolio with unchanged return',()=>{
 const first=cash(blankModel(),'__new__',{quantity:'80'});
 const {draft,positionId}=opening(first.draft,{providerId:first.providerId,quantity:'0'});
 executeTransaction(draft,{type:'deliver_in',positionId,date:next,quantity:'10',
  opening:{boundary:'end',marketValueEUR:'120',costBasisEUR:'100'}});
 draft.priceHistories[positionId]={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:start,total:12},{date:next,total:12}]};
 const {days}=projectHistoricalPortfolio(draft);
 assert.deepEqual(days.map(day=>day.totalEURExact),['80','200']);
 assert.deepEqual(capitalReferenceSeries(draft,days).map(day=>day.total),[80,200]);
 assert.equal(portfolioXirr(draft,start,next),0);
 assert.equal(portfolioTwr(draft,start,next),0);
});

test('Altportfolio and native CSV migrate deterministically, retaining an undated opening and rejecting corrupt postings',()=>{
 const {draft,positionId}=opening();
 const raw=JSON.parse(backup(draft));
 delete raw.journalHistoryVersion;
 raw.bookings=[];raw.journalEntries=[];raw.externalCashFlows=[];raw.openingPositions=[];
 raw.checkpoints=[{id:'one',date:start,total:99},{id:'two',date:next,total:80}];
 raw.stichtage=structuredClone(raw.checkpoints);
 raw.snapshots=[{id:'three',date:'2026-01-07',total:110}];
 const first=migratePortfolio(raw),second=migratePortfolio(raw);
 assert.equal(first.message,'Import abgeschlossen. 3 frühere Gesamtwerte wurden übersprungen. Deinen Verlauf berechnet FolioLab aus Anlagen und Buchungen.');
 assert.deepEqual(first,second);
 assert.deepEqual(first.model.snapshots,[]);
 const journal=first.model.journalEntries[0];
 assert.equal(journal.type,'legacy-opening');
 assert.equal(journal.date,null);
 assert.equal(ledgerQuantityAudit(first.model).ok,true);
 assert.equal(first.model.positions.find(p=>p.id===positionId).quantityExact,'10');
 assert.equal(projectHistoricalPortfolio(first.model,{dates:[start]}).days[0].totalEURExact,null);
 assert.equal(openingOverlap(first.model,next,[positionId]),'overlap-open');
 const csv=inspectCSVBytes(new TextEncoder().encode(writeBookingCSV(first.model)),{name:'synthetic.csv'});
 assert.equal(csv.kind,'foliolab');
 const restored=readBookingCSV(csv.document);
 assert.deepEqual(restored.journalEntries,first.model.journalEntries);
 assert.equal(restored.positions[0].costBasisExact,'100');
 const invalid=structuredClone(first.model);
 invalid.journalEntries[0].postings[0].amountBookEURExact='5';
 assert.throws(()=>migratePortfolio(invalid),/ausgeglichen|widersprüchlich/);
 assert.equal(safeImport(JSON.parse(backup(first.model))).journalEntries[0].id,journal.id);
});
