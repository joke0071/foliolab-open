import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {previewImportBatchUndo,recordImportBatch} from '../src/import-batch-undo.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {preparePortfolioRemoval} from '../src/portfolio-removal.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {executeTransaction,ledgerQuantityAudit} from '../src/transactions.js';
import {fxFile,fxFunding,fxConversion,fxNext,fxReuseFee} from './kraken-fiat-exchange-fixture.mjs';

const inspect=({name,buffer})=>inspectCSVBytes(buffer,{name});
const plan=(model,...files)=>planBookingFileSelection(model,files.map(inspect),{accounts:{},transfers:{}});
const balances=model=>Object.fromEntries(model.positions.map(p=>[p.currency,p.quantityExact]));
const funding=()=>plan(blankModel(),fxFile(fxFunding)).draft;

test('the default Kraken planner posts exact native amounts once, with a single internal journal and no flow',()=>{
 const model=funding(),baseline=JSON.stringify(model);
 const first=plan(model,fxFile());
 assert.deepEqual(first.findings,[]);
 assert.equal(first.count,1);
 assert.equal(JSON.stringify(model),baseline);
 assert.deepEqual(balances(first.draft),{EUR:'104.65',USD:'81.2'});
 assert.deepEqual(portfolioExternalFlows(first.draft),portfolioExternalFlows(model));
 const b=first.draft.bookings.find(b=>b.type==='transfer'),j=first.draft.journalEntries.find(j=>j.id===b.journalEntryId);
 assert.deepEqual(j.postings.map(p=>[p.role,p.quantityDeltaExact,p.amountBookEURExact]),[
  ['transfer-out','-75.35','-75.35'],['transfer-in','81.2','75.35'],
 ]);
 assert.equal(b.amountExactEUR,'75.35');
 assert.equal(b.fxRate,null);
 assert.equal(j.krakenFiatExchange.fee,'0.025');
 assert.equal(j.evidenceIds.length,3);
 assert.equal(first.draft.csvSourceState.links.filter(link=>link.bookingId===b.id).length,2);
 assert.equal(ledgerQuantityAudit(first.draft).ok,true);
 assert.throws(()=>executeTransaction(first.draft,{type:'transfer',date:b.date,positionId:b.positionId,
  targetPositionId:b.targetPositionId,quantity:'5',targetQuantity:'5.4'}),/dasselbe Asset und dieselbe Währung/);

 const restored=safeImport(JSON.parse(backup(first.draft)));
 const duplicate=plan(restored,fxFile([...fxConversion].reverse(),'Renamed-Synthetic-FX.csv'),fxFile());
 assert.equal(duplicate.draft,restored);
 assert.equal(duplicate.reports[0].duplicates,1);
 assert.deepEqual(duplicate.findings,[]);
 const reused=plan(restored,fxFile(fxReuseFee));
 assert.equal(reused.draft,restored);
 assert.match(reused.findings[0].reason,/FEE-Ledger-ID.*bereits/);
 const next=plan(restored,fxFile(fxNext));
 assert.deepEqual(next.findings,[]);
 assert.deepEqual(balances(next.draft),{EUR:'129.65',USD:'52.8'});
 assert.deepEqual(portfolioExternalFlows(next.draft),portfolioExternalFlows(model));
 assert.deepEqual(balances(safeImport(JSON.parse(backup(next.draft)))),balances(next.draft));
});

test('missing, conflicting, repeated-across-references and mismatched fee or balance evidence stays open',()=>{
 const model=funding(),[eur,usd,fee]=fxConversion;
 for(const rows of [[eur,usd],[eur,usd,{...fee,time:'2025-06-12 09:01:00'}],
  [eur,usd,{...fee,amount:'-0.026'}],[eur,{...usd,balance:'81.21'},fee],
  [eur,usd,{...fee,balance:'-1'}],[eur,usd,fee,{...fee,txid:'SYN-COMPETING-FEE'}],
  [eur,usd,fee,...fxReuseFee],[eur,usd,{...fee,wallet:'spot'}]]){
  const result=plan(model,fxFile(rows));
  assert.equal(result.draft,model);
  assert.ok(result.findings.length);
 }
 const saved=plan(model,fxFile()).draft;
 const wrongBalance=fxNext.map(row=>row.asset==='FEE'?{...row,balance:'1.95'}:row);
 const result=plan(saved,fxFile(wrongBalance));
 assert.equal(result.draft,saved);
 assert.match(result.findings[0].reason,/FEE-Folgesaldo/);
 const wrongReference=fxConversion.map(row=>({...row,refid:'SYN-FX-DIFFERENT-REF'}));
 assert.equal(plan(saved,fxFile(wrongReference)).draft,saved);
 const malformed=JSON.parse(backup(saved));
 malformed.journalEntries.find(entry=>entry.krakenFiatExchange).krakenFiatExchange.feeBalance='0';
 assert.throws(()=>safeImport(malformed),/Kraken-EUR\/USD-Umtausch/);
});

test('undo releases the latest complete claim and preserves the FEE predecessor of a retained exchange',()=>{
 const model=funding();
 const first=recordImportBatch(model,plan(model,fxFile()).draft,{id:'synthetic-fx-first',createdAt:Date.parse('2025-06-13T01:00:00.000Z')});
 const second=recordImportBatch(first,plan(first,fxFile(fxNext)).draft,{id:'synthetic-fx-second',createdAt:Date.parse('2025-06-13T02:00:00.000Z')});
 const restored=safeImport(JSON.parse(backup(second)));
 assert.match(previewImportBatchUndo(restored,'synthetic-fx-first').reason,/Quellbelege/);
 assert.throws(()=>preparePortfolioRemoval(restored,{kind:'booking',ids:[restored.bookings.find(b=>b.type==='transfer').id]}),/Rücknahme des CSV-Imports/);
 const {draft:undoSecond}=previewImportBatchUndo(restored,'synthetic-fx-second');
 assert.deepEqual(balances(undoSecond),balances(first));
 assert.equal(plan(undoSecond,fxFile(fxNext)).count,1);
 const {draft:undoFirst}=previewImportBatchUndo(undoSecond,'synthetic-fx-first');
 assert.deepEqual(portfolioExternalFlows(undoFirst),portfolioExternalFlows(model));
 assert.equal(undoFirst.journalEntries.some(entry=>entry.krakenFiatExchange),false);
 assert.equal(plan(undoFirst,fxFile()).count,1);
});
