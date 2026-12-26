import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,persist,load,STORE_KEY,totalExactEUR} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {observedHoldings,retainsObservations} from '../src/holding-observations.js';
import {positionResults} from '../src/position-detail-ui.js';
import {replayJournalQuantities,executeTransaction} from '../src/transactions.js';
import {historicalQuantityRows} from '../src/historical-position-value.js';
import {createCompleteBackup,unpackCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup} from '../src/backup-vault.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {readBookingCSV,writeBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {recordImportBatch,previewImportBatchUndo} from '../src/import-batch-undo.js';
import {journal,proposal,date,amount,csv,isin} from './w07-fixture.mjs';

const read=data=>safeImport(data,{migrate:true});
const compare=(model,changes,day)=>{const {view,bindings}=proposal(model,changes,day);return compareHoldingUpdates(model,view,bindings);};
const apply=(m,c=compare(m))=>prepareHoldingUpdates(m,c).draft;
const qty=m=>observedHoldings(m).positions.map(p=>p.quantityExact);
const evidence=m=>[m.bookings,m.journalEntries,m.externalCashFlows,m.openingPositions,m.snapshots,
 m.positions.map(p=>[p.quantityExact,p.priceExact,p.costBasisExact,p.realizedPnLExact]),
 replayJournalQuantities(m,{includeCosts:true}),historicalQuantityRows(m,m.positions[0].id,['2025-01-03',date])];

test('10 from actual journal, 12 confirmed, unchanged FIFO, sales, taxes, history and flows across portable readers',async t=>{
 const original=globalThis.indexedDB;
 t.after(()=>{globalThis.indexedDB=original;});globalThis.indexedDB=dbMock().indexedDB;
 const key='synthetic-w07-backup';
 await configureBackupPassword(key,key);
 const m=read(JSON.parse(backup(journal()))),before=JSON.stringify(m);
 const result=apply(m);
 assert.equal(JSON.stringify(m),before);
 assert.equal(result.positions[0].quantityExact,'10');
 assert.equal(totalExactEUR(observedHoldings(result)),'600');
 assert.throws(()=>backup(observedHoldings(result)),/Bestandsnachweis/);
 const plain=JSON.parse(backup(result,{includeHistory:true,omitRetiredTotals:true}));
 assert.equal(plain.version,8);assert.equal(plain.observationBaseVersion,3);
 const envelope=JSON.parse(await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(plain))));
 const complete=unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(envelope,key)));
 const local=new Map(),storage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)};
 persist(result,storage);
 const raw=local.get(STORE_KEY);
 const exchange=inspectCSVBytes(Buffer.from(writeBookingCSV(result)),{name:'synthetic.csv'});
 const base=positionResults(m.positions[0],m);
 assert.ok(base.realized&&base.unitCost);
 for(const restored of [result,load(storage),read(plain),read(read(complete.data)),readBookingCSV(exchange.document)]){
  assert.deepEqual(qty(restored),['12']);
  assert.deepEqual(evidence(restored),evidence(m));
  const [p]=observedHoldings(restored).positions;
  assert.equal(p.costBasisExact,null);
  assert.deepEqual(positionResults(p,restored),{realized:base.realized,unitCost:null,bookGain:null});
  assert.deepEqual(restored.holdingObservations,result.holdingObservations);
 }
 assert.equal(local.get(STORE_KEY),raw);
});

test('three dates, quote only and unchanged quantity require choice, same or older day cannot replace a confirmation',()=>{
 const first=apply(journal());
 const next=compare(first,[{quantity:'12'}],'2025-04-30');
 assert.equal(next.rows[0].status,'price');assert.equal(next.rows[0].before,'12');
 assert.throws(()=>apply(first,next),/auswählen/);
 next.rows[0].selected=true;
 const second=apply(first,next);
 assert.deepEqual(second.positions,first.positions);
 const equal=compare(second,[{quantity:'12',fields:{price:amount('50')}}],'2025-05-31');
 assert.equal(equal.rows[0].status,'same');assert.equal(equal.rows[0].selected,false);
 const third=apply(second,compare(second,[{quantity:'13'}],'2025-05-31'));
 assert.deepEqual(third.holdingObservations.map(r=>r.quantityExact),['12','12','13']);
 for(const [quantity,day,reason] of [['14',date,/Älter/],['13','2025-05-31',/Bereits/],['14','2025-05-31',/Widerspruch/]]){
  const c=compare(third,[{quantity}],day);
  assert.match(c.rows[0].reason,reason);assert.throws(()=>apply(third,c),/auswählen/);
 }
 assert.deepEqual(qty(third),['13']);
});

test('partial wallet, two equal contracts, new ETF, overlapping and excluded rows across mixed images',()=>{
 const fixed={type:'fixed',quantity:'100',account:'Vertrag A'};
 const token={type:'crypto',quantity:'1',account:'Wallet',symbol:'ABC',name:'Test',network:'Ethereum',currency:'EUR'};
 const fund={type:'etf',quantity:'10',name:'Testfonds',account:'Depot A',currency:'EUR',price:'50',isin};
 const {draft:m}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[
  fund,fixed,{...fixed,account:'Vertrag B'},token,{...token,symbol:'XYZ'}
 ]});
 const {view,bindings}=proposal(m,[{}, {index:1,quantity:'101'}, {image:2,index:2,quantity:'102'},
  {index:3,quantity:'1.2',image:2,coverage:'partial'},{status:'duplicate',image:2},
  {image:3,quantity:'4',status:'new',fields:{isin:'XX0000000028',name:'Neu'}}]);
 Object.assign(bindings['3-5'],{positionId:null,isin:'XX0000000028'});
 const c=compareHoldingUpdates(m,view,bindings);
 assert.equal(c.rows[3].partial,true);assert.match(c.rows[4].reason,/einmal/);
 assert.equal(c.missing,1);c.rows[1].selected=false;
 const draft=apply(m,c);
 assert.deepEqual(qty(read(JSON.parse(backup(draft)))),['12','100','102','1.2','1','4']);
 assert.equal(draft.positions.at(-1).quantityExact,'0');
 assert.deepEqual(draft.holdingObservations.map(o=>o.accountId),[0,2,3,0].map(i=>m.positions[i].accountId));
 assert.deepEqual(draft.bookings,[]);assert.deepEqual(draft.journalEntries,[]);
 assert.deepEqual(draft.externalCashFlows,[]);assert.deepEqual(draft.accounts,m.accounts);
 assert.throws(()=>apply(m,compare(m,[{index:3,fields:{network:'Solana'}}])),/auswählen/);
 assert.throws(()=>apply(m,compare(m,[{}, {quantity:'13',image:2}])),/auswählen/);
});

test('a later partial update sets a date floor for this account without closing missing rows',()=>{
 const token={type:'crypto',quantity:'1',account:'Wallet',symbol:'ABC',name:'Test',network:'Ethereum',currency:'EUR'};
 const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[token,{...token,symbol:'XYZ'}]});
 const a=apply(draft,compare(draft,[{quantity:'3',coverage:'partial'}]));
 const b=compare(a,[{index:1,quantity:'4'}],'2025-02-01');
 assert.match(b.rows[0].reason,/Älter/);
 assert.throws(()=>apply(a,b),/auswählen/);
 assert.deepEqual(qty(a),['3','1']);
 const sameDay=apply(a,compare(a,[{index:1,quantity:'4'}],date));
 assert.deepEqual(qty(read(JSON.parse(backup(sameDay)))),['3','4']);
 const corrupt=JSON.parse(backup(sameDay));
 corrupt.holdingObservations[1].asOf='2025-02-01';
 assert.throws(()=>read(corrupt),/Bestandsnachweis/);
});

test('wrong provider, empty namesake depot, source, ambiguity, invalid total or stale binding cannot authorize the row',()=>{
 const m=journal(),{view,bindings}=proposal(m),id=view.items[0].id;
 m.accounts.push({...m.accounts[0],id:'twin'});
 for(const bad of [{providerId:'other'},{accountId:'twin'},{positionId:null},{isin:'XX0000000028'}]){
  const c=compareHoldingUpdates(m,view,{[id]:{...bindings[id],...bad}});
  assert.throws(()=>apply(m,c),/auswählen/);
 }
 assert.throws(()=>apply(m,compareHoldingUpdates(m,view,bindings,'twin')),/auswählen/);
 for(const fields of [{uncertain:['quantity']},{quantity:{...amount('12'),state:'rounded'}},{currency:'USD'},{date:'2025-02-01'}])
  assert.throws(()=>apply(m,compare(m,[{fields}])),/auswählen/);
 view.totals=[{status:'review',row:view.items[0].row}];
 assert.throws(()=>apply(m,compareHoldingUpdates(m,view,bindings)),/auswählen/);
});

test('later native CSV explains the difference exactly once, repeat and selective undo protect observations',()=>{
 const m=apply(journal()),file=inspectCSVBytes(Buffer.from(csv()),{name:'synthetic.csv'});
 const plan=m=>planBookingFileSelection(m,[file],{accounts:{},transfers:{}});
 const next=plan(m);assert.deepEqual(next.findings,[]);assert.equal(next.count,1);
 const merged=recordImportBatch(read(JSON.parse(backup(m))),read(JSON.parse(backup(next.draft))),{id:'batch-w07',createdAt:Date.now()});
 const data=JSON.parse(backup(merged));
 assert.equal(data.version,8);assert.equal(data.observationBaseVersion,6);
 const restored=read(data);
 assert.equal(restored.positions[0].quantityExact,'12');
 assert.deepEqual(qty(restored),['12']);assert.equal(plan(restored).count,0);
 assert.equal(observedHoldings(restored).positions[0].journalQuantity,undefined);
 const undo=previewImportBatchUndo(restored,'batch-w07');
 assert.ok(undo.draft,undo.reason);
 assert.equal(undo.draft.positions[0].quantityExact,'10');
 assert.deepEqual(qty(undo.draft),['12']);
 assert.deepEqual(undo.draft.holdingObservations,m.holdingObservations);
 executeTransaction(restored,{type:'buy',date:'2025-04-01',positionId:m.positions[0].id,quantity:'3',unitPrice:'25'});
 assert.deepEqual(qty(restored),['15']);
 assert.deepEqual(qty(read(JSON.parse(backup(restored)))),['15']);
});

test('strict v8 envelope, monotone evidence, bound instrument and no migration of old backups',()=>{
 const m=journal(),older=backup(m),observed=apply(m);
 assert.equal(backup(read(JSON.parse(older))),older);
 assert.equal(retainsObservations(observed,m),false);
 assert.equal(retainsObservations(m,observed),true);
 for(const corrupt of [
  b=>delete b.observationBaseVersion,b=>delete b.holdingObservations,b=>b.holdingObservations=[],
  b=>b.version=3,b=>b.version=7,b=>b.observationBaseVersion=7,b=>delete b.journalHistoryVersion,
  (b,o)=>o.positionId='other',(b,o)=>o.accountId='other',(b,o)=>o.providerId='other',
  (b,o)=>o.instrument='other',(b,o)=>o.quantityExact='0',(b,o)=>o.quantityExact='12.0',
  (b,o)=>o.asOf='2030-02-29',(b,o)=>o.asOf='9999-12-31',(b,o)=>o.extra='unexpected',
  (b,o)=>b.holdingObservations.push({...o}),(b,o)=>b.holdingObservations.push({...o,asOf:'2025-02-28'})
 ]){
  const b=JSON.parse(backup(observed));corrupt(b,b.holdingObservations[0]);
  assert.throws(()=>read(b),/Bestandsnachweis/);
 }
});

test('CSV dates on or after the cutoff, and new dated evidence in a different account',()=>{
 const m=apply(journal());
 for(const [day,expected] of [['31.03.2025','12'],['01.04.2025','14']]){
  const f=inspectCSVBytes(Buffer.from(csv(day)),{name:'synthetic.csv'});
  const next=planBookingFileSelection(m,[f],{accounts:{},transfers:{}});
  assert.equal(next.count,1);assert.deepEqual(next.findings,[]);
  assert.deepEqual(qty(read(JSON.parse(backup(next.draft)))),[expected]);
 }
 const fixed={type:'fixed',quantity:'100',account:'Vertrag A'};
 const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[fixed,{...fixed,account:'Vertrag B'}]});
 const a=apply(draft,compare(draft,[{quantity:'110'}]));
 const b=apply(a,compare(a,[{index:1,quantity:'101'}],'2025-02-01'));
 assert.deepEqual(qty(read(JSON.parse(backup(b)))),['110','101']);
 assert.equal(retainsObservations(a,b),true);
});

test('archived bookings retain their version beneath the W07 envelope and an account cannot be silently rebound',async()=>{
 const {setArchivePresentation}=await import('../src/booking-history.js');
 const m=journal();setArchivePresentation(m,{bookingIds:[m.bookings[0].id]});
 const data=JSON.parse(backup(apply(m)));
 assert.equal(data.version,8);assert.equal(data.observationBaseVersion,4);
 const restored=read(data);
 assert.deepEqual(restored.bookingPresentation,m.bookingPresentation);
 assert.deepEqual(qty(restored),['12']);
 restored.positions[0].isin='XX0000000028';
 assert.throws(()=>backup(restored),/Bestandsnachweis/);
});
