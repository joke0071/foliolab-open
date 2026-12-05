import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotEditChanges,editSnapshot,deleteSnapshot,deletePosition,previewLinkedPortfolioRemoval} from '../src/portfolio-edit-actions.js';
import {linkedRemovalFixture} from './linked-removal-fixture.mjs';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {recordImportBatch,previewImportBatchUndo} from '../src/import-batch-undo.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {cashA,cashB} from './import-batch-undo-fixture.mjs';

const date='2026-10-21';
const shot=(overrides={})=>({id:'s1',date,total:123.45,totalEURExact:'123.45',note:'Alt',
 recordedAt:'2026-10-21T10:00:00Z',source:'current',valuationStatus:'observed',
 byAccount:{account:123.45},byPosition:{p:'123.45'},
 quoteTimes:[{positionId:'p',quoteSource:'test'}],revisions:[],...overrides});
const fixture=(opts={})=>({snapshots:[shot(),...opts.extra||[]],performanceFlowTrackingSince:opts.tracking||null,
 accounts:[],positions:[{id:'p',name:'ETF'},{id:'q',name:'Child',representedByPositionId:null}],bookings:[],
 journalEntries:[],openingPositions:[{positionId:'p'}],priceHistories:{p:{fake:true}},
 externalCashFlows:[]});

test('Editing just the note preserves observed valuation, exact amount and per-position history',()=>{
 const m=fixture();
 const old=m.snapshots[0].byPosition;
 const changed=editSnapshot(m,'s1',{date,totalEUR:'123,45',note:'Berichtigt'});
 assert.equal(changed.correction,false);
 assert.equal(m.snapshots[0].source,'current');
 assert.equal(m.snapshots[0].valuationStatus,'observed');
 assert.equal(m.snapshots[0].totalEURExact,'123.45');
 assert.deepEqual(m.snapshots[0].byPosition,old);
 assert.equal(m.snapshots[0].note,'Berichtigt');
 assert.equal(m.snapshots[0].revisions.length,1);
});

test('Value correction requires consent, preserves id, records old revision and clears stale attribution',()=>{
 const m=fixture();
 assert.throws(()=>editSnapshot(m,'s1',{date,totalEUR:'200,2500',note:'Korrektur'}),/Bestätigung/);
 assert.equal(m.snapshots[0].total,123.45);
 const out=editSnapshot(m,'s1',{date,totalEUR:'200,2500',note:'Korrektur'},{confirmCorrection:true});
 assert.equal(out.correction,true);
 assert.equal(m.snapshots[0].id,'s1');
 assert.equal(m.snapshots[0].total,200.25);
 assert.equal(m.snapshots[0].totalEURExact,'200.25');
 assert.equal(m.snapshots[0].source,'manual');
 assert.equal(m.snapshots[0].valuationStatus,'manual');
 assert.equal(m.snapshots[0].byPosition,null);
 assert.equal(m.snapshots[0].byAccount,null);
 assert.deepEqual(m.snapshots[0].quoteTimes,[]);
 assert.equal(m.snapshots[0].revisions[0].totalEURExact,'123.45');
});

test('Date changes validate duplicate dates, future dates and calendar validity before mutating',()=>{
 const m=fixture({extra:[shot({id:'s2',date:'2026-10-22'})]});
 assert.throws(()=>snapshotEditChanges(m,'s1',{date:'2026-10-22'}),/bereits/);
 assert.throws(()=>snapshotEditChanges(m,'s1',{date:'2026-02-30'}),/gültigen/);
 assert.throws(()=>snapshotEditChanges(m,'s1',{date:'2999-01-01'}),/gültigen/);
 assert.equal(m.snapshots[0].date,date);
 editSnapshot(m,'s1',{date:'2026-10-20',totalEUR:'123.45'},{confirmCorrection:true});
 assert.equal(m.snapshots[0].date,'2026-10-20');
 assert.equal(m.snapshots[0].source,'manual');
});

test('Performance start can change note but not date or valuation',()=>{
 const m=fixture({tracking:date});
 assert.throws(()=>snapshotEditChanges(m,'s1',{date,totalEUR:'500',note:'Edit'}),/Startdatum/);
 editSnapshot(m,'s1',{date,totalEUR:'123.45',note:'Start'}); 
 assert.equal(m.snapshots[0].note,'Start');
 deleteSnapshot(m,'s1');
 assert.equal(m.performanceFlowTrackingSince,null);
 assert.equal(m.snapshots.length,0);
});

test('Delete position blocks a shared DeFi reference before disturbing bookings and history',()=>{
 const m=fixture();
 m.bookings=[{id:'old-booking',positionId:'p'}];
 m.positions[1].representedByPositionId='p';
 const before=structuredClone(m);
 const preview=previewLinkedPortfolioRemoval(m,{kind:'position',ids:['p']});
 assert.ok(preview.blocks.some(x=>x.kind==='position'&&x.id==='q'&&x.reason.includes('Child')));
 assert.throws(()=>deletePosition(m,'p'),/nicht eindeutig|wirtschaftliche/i);
 assert.deepEqual(m,before);
});

test('Linked empty and owned objects remove exact journal entries and preserve unrelated FIFO',()=>{
 const model=linkedRemovalFixture(),before=structuredClone(model);
 const empty=previewLinkedPortfolioRemoval(model,{kind:'account',ids:['empty-account']});
 assert.equal(empty.count,0);
 assert.equal(empty.draft.accounts.some(row=>row.id==='empty-account'),false);
 const removal=previewLinkedPortfolioRemoval(model,{kind:'position',ids:['asset']});
 assert.equal(removal.openingCount,1);
 assert.deepEqual(removal.balances,[{id:'cash',name:'EUR Guthaben',account:'Verrechnungskonto',before:'212',after:'196',amount:'-16'}]);
 assert.deepEqual(removal.draft.bookings,model.bookings.filter(b=>b.positionId!=='asset'));
 assert.deepEqual(removal.draft.journalEntries,model.journalEntries.filter(entry=>!entry.postings.some(p=>p.positionId==='asset')));
 assert.deepEqual(removal.draft.externalCashFlows,model.externalCashFlows.filter(flow=>flow.id!=='asset-opening'));
 const fifo=m=>replayJournalQuantities(m,{includeCosts:true}).costs.get('retained');
 assert.equal(fifo(model).realizedPnLExact,'12');
 assert.deepEqual(fifo(removal.draft),fifo(model));
 assert.deepEqual(model,before);
});

test('A settlement account and an unsupported cash balance stay protected with their exact conflict IDs',()=>{
 const model=linkedRemovalFixture();
 const account=previewLinkedPortfolioRemoval(model,{kind:'account',ids:['bank-account']});
 assert.equal(account.draft,undefined);
 assert.ok(account.blocks.some(b=>b.kind==='booking'&&b.id==='asset-buy'));
 executeTransaction(model,{id:'cash-withdrawal',positionId:'cash',type:'withdraw',date:'2025-01-09',quantity:'200'});
 const before=structuredClone(model),position=previewLinkedPortfolioRemoval(model,{kind:'position',ids:['asset']});
 assert.equal(position.draft,undefined);
 assert.ok(position.blocks.some(b=>b.kind==='position'&&b.id==='cash'));
 assert.deepEqual(model,before);
});

test('Owned import deletion retains tombstones and batch IDs through a legacy restore and reimport',()=>{
 const restore=m=>safeImport(JSON.parse(backup(m,{includeHistory:true})));
 const plan=(m,file)=>planBookingFileSelection(m,[inspectCSVBytes(file.buffer,{name:file.name})],{accounts:{},transfers:{}});
 const a=restore(recordImportBatch(blankModel(),restore(plan(blankModel(),cashA).draft),{id:'batch-a',createdAt:Date.now()}));
 const both=restore(recordImportBatch(a,restore(plan(a,cashB).draft),{id:'batch-b',createdAt:Date.now()}));
 const latestIds=both.bookings.map(b=>b.id);
 const removal=previewLinkedPortfolioRemoval(both,{kind:'account',ids:[both.accounts[0].id]});
 assert.equal(removal.count,3);
 const deleted=restore(removal.draft);
 assert.equal(deleted.csvSourceState.deleted.length,3);
 assert.deepEqual(deleted.csvSourceState.batches.map(b=>b.id),['batch-a','batch-b']);
 assert.ok(deleted.csvSourceState.batches.flatMap(b=>b.bookings).every(id=>latestIds.includes(id)));
 assert.match(previewImportBatchUndo(deleted,'batch-a').reason,/geändert oder fehlen/);
 assert.match(plan(deleted,cashA).findings[0].reason,/gelöscht/);
 const old=structuredClone(both);
 delete old.csvSourceState.batches;
 const legacy=restore(old);
 assert.deepEqual(legacy.bookings.map(b=>b.id),latestIds);
 const oldRemoval=previewLinkedPortfolioRemoval(legacy,{kind:'account',ids:[legacy.accounts[0].id]});
 assert.deepEqual(restore(oldRemoval.draft).csvSourceState.deleted,deleted.csvSourceState.deleted);
});
