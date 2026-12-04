import assert from 'node:assert/strict';
import test from 'node:test';
import {backup,safeImport} from '../src/model.js';
import {ledgerQuantityAudit,replayJournalQuantities,UNPRICED_KRAKEN_BUY} from '../src/transactions.js';
import {confirmSharedImport,previewSharedImport,readSharedImportFiles} from '../src/shared-import.js';
import {krakenOrderFixture,orderBalances} from './kraken-order-fixture.mjs';
const choices=f=>({kraken:{confirmed:true,assignments:f.assignments,openingConfirmed:true}});
const approve={confirmed:true,backupConfirmed:true};
const balances=m=>m.positions.map(p=>p.quantityExact);
for(const fx of [true,false])test('Kraken two equal fills and separate EUR fees, FX '+(fx?'documented':'unknown'),()=>{
 const f=krakenOrderFixture({fx});
 for(const files of [f.files,[...f.files].reverse()]){
  const source=readSharedImportFiles(files),p=previewSharedImport(f.m,source,choices(f));
  assert.equal(p.reports[0].ready,2);
  const out=confirmSharedImport(f.m,source,choices(f),p,approve);
  assert.deepEqual(balances(out),orderBalances);
  assert.equal(out.journalEntries.length,4);
  assert.equal(out.externalCashFlows.length,0);
  const buys=out.bookings.filter(b=>b.type==='buy'),fees=out.bookings.filter(b=>b.type==='fee');
  assert.deepEqual(buys.map(b=>JSON.parse(b.importSource.sourcePayload).fill.id).sort(),['INVENTED-FILL-1','INVENTED-FILL-2']);
  for(const b of buys){
   const evidence=JSON.parse(b.importSource.sourcePayload);
   assert.equal(evidence.fill.order,'INVENTED-ORDER');
   assert.equal(evidence.fill.ledgers.length,3);
   assert.equal(b.quantityExact,'0.25');
   assert.equal(b.fxRate,fx?0.8:null);
   assert.equal(b.amountExactEUR,fx?'400':null);
   const j=out.journalEntries.find(j=>j.id===b.journalEntryId);
   assert.deepEqual(j.postings.map(p=>p.quantityDeltaExact),['0.25','-500']);
   if(!fx){assert.equal(j.status,UNPRICED_KRAKEN_BUY);assert.deepEqual(j.postings.map(p=>p.amountBookEURExact),['UNKNOWN','UNKNOWN']);}
  }
  assert.deepEqual(fees.map(b=>[b.positionId,b.amountExactEUR]),[['eur','0.5'],['eur','0.5']]);
  assert.ok(ledgerQuantityAudit(out).ok);
  assert.ok(replayJournalQuantities(out,{includeCosts:true}).ok);
  const restored=safeImport(JSON.parse(backup(out)));
  assert.deepEqual(balances(restored),orderBalances);
  assert.deepEqual(restored.journalEntries,out.journalEntries);
  assert.ok(replayJournalQuantities(restored,{includeCosts:true}).ok);
  const repeat=previewSharedImport(restored,source,choices(f));
  assert.equal(repeat.changed,false);
  assert.equal(repeat.reports[0].duplicates,2);
  assert.throws(()=>confirmSharedImport(restored,source,choices(f),repeat,approve),/keine neuen Wirkungen/);
 }
});
test('Kraken incomplete and contradictory source pairs cannot book',()=>{
 for(const conflict of ['reference','fee']){
  const f=krakenOrderFixture({conflict}),before=JSON.stringify(f.m);
  assert.throws(()=>previewSharedImport(f.m,readSharedImportFiles(f.files),choices(f)),/Referenz|Gebührenwährung/);
  assert.equal(JSON.stringify(f.m),before);
 }
 const f=krakenOrderFixture();
 for(const file of f.files)assert.throws(()=>previewSharedImport(f.m,readSharedImportFiles([file]),choices(f)),/ergänzen/);
});
