import assert from 'node:assert/strict';
import test from 'node:test';
import {hasUnidentifiedImports,previewImportBatchUndo,recordImportBatch} from '../src/import-batch-undo.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {preparePortfolioRemoval} from '../src/portfolio-removal.js';
import {readBookingCSV,writeBookingCSV} from '../src/booking-csv.js';
import {alteredCash,cashA,cashB,depotBuy,oldCash,usesCash} from './import-batch-undo-fixture.mjs';

const now=Date.parse('2026-12-04T00:00:00Z');
const normalized=model=>safeImport(JSON.parse(backup(model,{includeHistory:true})));
const plan=(model,file)=>planBookingFileSelection(model,[inspectCSVBytes(file.buffer,{name:file.name})],{accounts:{},transfers:{}});
function apply(model,file,id){
 const next=plan(model,file);
 assert.equal(next.findings.length,0,JSON.stringify(next.findings));
 assert.notEqual(next.draft,model);
 return normalized(recordImportBatch(model,normalized(next.draft),{id,createdAt:now}));
}
const amount=model=>model.positions.find(position=>position.kind==='cash').quantityExact;
const identity=(model,externalId)=>{
 const booking=model.bookings.find(b=>b.importSource?.externalId===externalId);
 return [booking,model.journalEntries.find(entry=>entry.id===booking.journalEntryId),model.externalCashFlows.find(flow=>flow.id===booking.id)];
};

test('A +100/-20 and B +7 on the same account reverse to 7 and reimport to 87 with exact B records',()=>{
 const model=apply(apply(blankModel(),cashA,'batch-a'),cashB,'batch-b');
 const saved=JSON.stringify(model),independent=identity(model,'B-IN');
 assert.equal(amount(model),'87');
 const {draft,balances}=previewImportBatchUndo(model,'batch-a');
 assert.equal(JSON.stringify(model),saved);
 assert.deepEqual(balances,[{name:'EUR',account:'Fiatkonto EUR',unit:'EUR',before:'87',after:'7'}]);
 assert.equal(amount(draft),'7');
 assert.deepEqual(identity(draft,'B-IN'),independent);
 assert.deepEqual(draft.csvSourceState.bindings,model.csvSourceState.bindings);
 assert.equal(draft.csvSourceState.batches.length,1);
 assert.match(previewImportBatchUndo(draft,'batch-a').reason,/Stapel-ID/);
 assert.match(plan(draft,alteredCash).findings[0].reason,/widerspricht/);
 assert.match(plan(draft,oldCash).findings[0].reason,/Rückdatierte/);
 const restored=apply(normalized(draft),cashA,'batch-a-reimport');
 assert.equal(amount(restored),'87');
 assert.deepEqual(identity(restored,'B-IN'),independent);
 assert.equal(restored.csvSourceState.cashReimports,undefined);
 const removed=normalized(preparePortfolioRemoval(restored,{kind:'booking',ids:[identity(restored,'A-OUT')[0].id]}));
 assert.match(previewImportBatchUndo(removed,'batch-a-reimport').reason,/geändert oder fehlen/);
 assert.match(plan(removed,cashA).findings[0].reason,/gelöscht/);
 assert.equal(plan(removed,cashA).draft,removed);
});

test('dependent cash, changed account, competing source and missing receipt block without mutation',()=>{
 const model=apply(apply(blankModel(),cashA,'batch-a'),cashB,'batch-b');
 const original=JSON.stringify(model);
 function blocked(candidate,reason){
  const bytes=JSON.stringify(candidate);
  const preview=previewImportBatchUndo(candidate,'batch-a');
  assert.equal(preview.draft,undefined);
  assert.match(preview.reason,reason);
  assert.equal(JSON.stringify(candidate),bytes);
 }
 blocked(apply(model,usesCash,'cash-use'),/spätere Buchung/);
 const wrongAccount=structuredClone(model);wrongAccount.accounts[0].type='savings';
 blocked(wrongAccount,/Konten oder Quellzuordnungen/);
 const alteredSource=structuredClone(model);
 alteredSource.bookings.find(b=>b.importSource.externalId==='A-IN').importSource.externalId='REPLACED';
 blocked(alteredSource,/Konten oder Quellzuordnungen/);
 const shared=structuredClone(model);
 shared.journalEntries.at(-1).evidenceIds.push(shared.journalEntries[0].evidenceIds[0]);
 blocked(shared,/gemeinsam genutzt/);
 const legacy=structuredClone(model);delete legacy.csvSourceState.batches;
 blocked(normalized(legacy),/Stapel-ID/);
 for(const booking of legacy.bookings)delete booking.importSource;
 assert.equal(hasUnidentifiedImports(legacy),true);
 assert.equal(JSON.stringify(model),original);
});

test('a sale blocks when its FIFO origin would change even with enough equally priced alternate lots',()=>{
 const a=apply(blankModel(),depotBuy('01.01.2025','A-BUY','2'),'batch-a');
 const b=structuredClone(a),positionId=b.bookings[0].positionId;
 const later=executeTransaction(b,{id:'other-buy',type:'buy',date:'2025-01-02',positionId,quantity:'3',unitPrice:'2.5'});
 later.costsVerified=false;
 executeTransaction(b,{id:'later-sell',type:'sell',date:'2025-01-10',positionId,quantity:'1',unitPrice:'5'});
 const opened=normalized(b);
 const lots=replayJournalQuantities(opened,{includeCosts:true}).costs.get(positionId).lots;
 assert.deepEqual(lots.map(lot=>[lot.origin,lot.quantityExact]),[[a.bookings[0].id,'1'],[later.id,'3']]);
 assert.match(previewImportBatchUndo(opened,'batch-a').reason,/FIFO-Lots/);
 assert.equal(opened.bookings.find(b=>b.id==='later-sell').quantityExact,'1');
});

test('portable booking CSV preserves batch membership and rejects ambiguous or invalid metadata',()=>{
 const model=apply(apply(blankModel(),cashA,'batch-a'),cashB,'batch-b');
 const exchange=readBookingCSV(inspectCSVBytes(Buffer.from(writeBookingCSV(model))).document);
 assert.deepEqual(exchange.csvSourceState,model.csvSourceState);
 assert.equal(amount(previewImportBatchUndo(exchange,'batch-a').draft),'7');
 const tampered=structuredClone(model);
 tampered.csvSourceState.batches.push({...tampered.csvSourceState.batches[0],id:'conflict-id'});
 assert.throws(()=>normalized(tampered),/Importstapel/);
 const noId=structuredClone(model);delete noId.csvSourceState.batches[0].id;
 assert.throws(()=>normalized(noId),/Importstapel/);
});
