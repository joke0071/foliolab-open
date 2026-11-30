import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport} from '../src/model.js';
import {executeTransaction,ledgerQuantityAudit} from '../src/transactions.js';
import {readSharedImportFiles,draftSharedImportIdentity} from '../src/shared-import.js';

function fixture(){
 const m=blankModel(),provider=createProvider({name:'Audit Broker',type:'broker'});
 m.providers.push(provider);
 const depot=createAccount({providerId:provider.id,name:'Depot',type:'securities'},m);
 const cashAccount=createAccount({providerId:provider.id,name:'Verrechnungskonto',type:'checking'},m);
 m.accounts.push(depot,cashAccount);
 const security=createPosition({providerId:provider.id,accountId:depot.id,name:'World ETF',
  kind:'etf',symbol:'WLD',quantity:0,price:100,currency:'EUR'},m);
 const cash=createPosition({providerId:provider.id,accountId:cashAccount.id,name:'Cash',
  kind:'cash',quantity:2000,price:1,currency:'EUR'},m);
 m.positions.push(security,cash);
 executeTransaction(m,{type:'buy',date:'2026-10-21',positionId:security.id,
  cashPositionId:cash.id,quantity:'2.125',unitPrice:'100',feeEUR:'1.25'});
 return {m,security,cash};
}
const restored=m=>safeImport(JSON.parse(backup(m)));
const corrupt=(m,mutate)=>{
 const raw=JSON.parse(backup(m));
 mutate(raw);
 return raw;
};

test('AP03 portable bindings retain legacy IDs, archived positions and explicit reimport blocks',()=>{
 const {m,security}=fixture(),bookingId=m.bookings[0].id;
 security.isin='IE00SYNTH001';security.archived=true;
 const source=readSharedImportFiles([{name:'synthetic.csv',text:'Date,Type,ISIN,Quantity,Price,ID,Currency\n2026-10-21,buy,IE00SYNTH001,2.125,100,synthetic-1,EUR'}]).documents;
 const draft=draftSharedImportIdentity(m,source);
 assert.equal(draft.proposed.positions.length,0);
 assert.equal(draft.sourceState.links.length,1);
 m.version=6;m.csvSourceState=draft.sourceState;
 Object.assign(m.csvSourceState.links[0],{bookingId,manual:true});
 const copy=restored(m);
 assert.equal(copy.bookings[0].id,bookingId);assert.equal(copy.positions.find(p=>p.id===security.id).archived,true);
 assert.deepEqual(copy.csvSourceState,m.csvSourceState);
 assert.equal(draftSharedImportIdentity(copy,source).rows[0].status,'manual');
 Object.assign(m.csvSourceState.links[0],{manual:false,removed:true});
 assert.equal(draftSharedImportIdentity(restored(m),source).rows[0].status,'removed');
 for(const mutate of [x=>{x.version=3;},x=>{x.csvSourceState.links[0].bindingId='unknown';},
  x=>{x.csvSourceState.links[0].payload+=' ';},x=>{x.csvSourceState.bindings[0].accountId='unknown';}])
  assert.throws(()=>safeImport(corrupt(m,mutate)),/CSV-Quellenbindungen/);
});

test('AP04 booking CSV preserves a local override, declared reimport block and multiline notes',async()=>{
 const {writeBookingCSV,readBookingCSV}=await import('../src/booking-csv.js');
 const {inspectCSVBytes}=await import('../src/csv-intake.js');
 const {m,security}=fixture(),bookingId=m.bookings[0].id;
 security.isin='IE00SYNTH001';security.archived=true;
 m.bookings[0].notes='=Lokale Notiz\nZweite "Zeile"';
 const sources=readSharedImportFiles([{name:'synthetic.csv',
  text:'Date,Type,ISIN,Quantity,Price,ID,Currency\n2026-10-21,buy,IE00SYNTH001,2.125,100,synthetic-1,EUR'}]).documents;
 m.csvSourceState=draftSharedImportIdentity(m,sources).sourceState;
 m.version=6;
 const link=m.csvSourceState.links[0];
 const read=text=>readBookingCSV(inspectCSVBytes(new TextEncoder().encode(text)).document);
 for(const [manual,removed,status] of [[true,false,'manual'],[false,true,'removed']]){
  Object.assign(link,{bookingId,manual,removed});
  const text=writeBookingCSV(m),copy=read(text);
  assert.equal(copy.bookings[0].notes,m.bookings[0].notes);
  assert.equal(copy.positions.find(position=>position.id===security.id).archived,true);
  assert.equal(draftSharedImportIdentity(copy,sources).rows[0].status,status);
  assert.deepEqual(copy.csvSourceState,m.csvSourceState);
  assert.equal(writeBookingCSV(copy),text);
 }
});

test('Audited backup with real purchase, cash movement and fees round-trips intact',()=>{
 const {m,security,cash}=fixture(),reloaded=restored(m);
 assert.equal(ledgerQuantityAudit(reloaded).ok,true);
 assert.equal(reloaded.positions.find(p=>p.id===security.id).quantityExact,'2.125');
 assert.equal(reloaded.positions.find(p=>p.id===cash.id).quantityExact,'1786.25');
 assert.equal(reloaded.bookings[0].journalEntryId,reloaded.journalEntries[0].id);
 assert.equal(reloaded.journalEntries[0].postings.reduce((sum,p)=>sum+Number(p.amountBookEURExact),0),0);
});

test('Damaged booking referencing a nonexistent holding is never restored',()=>{
 const {m}=fixture();
 assert.throws(()=>safeImport(corrupt(m,x=>{x.bookings[0].positionId='deleted-security';})),/Buchung|Position|Referenz/);
});

test('Damaged booking referencing a nonexistent settlement account is never restored',()=>{
 const {m}=fixture();
 assert.throws(()=>safeImport(corrupt(m,x=>{x.bookings[0].cashPositionId='deleted-cash';})),/Buchung|Verrechnung|Position|Referenz/);
});

test('Tampered booking journal ID cannot be silently disconnected from balanced journal',()=>{
 const {m}=fixture();
 assert.throws(()=>safeImport(corrupt(m,x=>{x.bookings[0].journalEntryId='missing-journal';})),/Buchung|Journal|Referenz/);
});

test('Balanced but orphaned non-quantity posting cannot refer to a nonexistent holding',()=>{
 const {m}=fixture();
 const raw=corrupt(m,x=>{
  // A fee posting balances without contributing a quantity delta; the historical
  // quantity audit alone cannot discover this broken relationship.
  const fee=x.journalEntries[0].postings.find(p=>p.role==='fee');
  fee.positionId='missing-holding';
 });
 assert.throws(()=>safeImport(raw),/Journal|Position|Referenz/);
});

test('A missing journal link is still allowed for legacy V2 bookings',()=>{
 const {m}=fixture();
 const legacy=JSON.parse(backup(m));legacy.version=2;
 delete legacy.journalEntries;delete legacy.openingPositions;
 delete legacy.bookings[0].journalEntryId;
 const reloaded=safeImport(legacy);
 assert.equal(reloaded.bookings.length,1);
 assert.equal(reloaded.positions.length,2);
});

test('A booking cannot be silently linked to an unrelated but valid journal entry',()=>{
 const {m,security,cash}=fixture();
 executeTransaction(m,{type:'deposit',date:'2026-10-22',positionId:cash.id,quantity:50,unitPrice:1});
 const tampered=corrupt(m,x=>{
  x.bookings.find(b=>b.positionId===security.id).journalEntryId=
   x.journalEntries.find(j=>j.type==='deposit').id;
 });
 assert.throws(()=>safeImport(tampered),/Buchung|Journal|Referenz|Position/);
});

test('Independent cash and security reference amounts remain consistent across repeated trades',()=>{
 const {m,security,cash}=fixture();
 let expectedSecurity=2.125,expectedCash=1786.25;
 for(let i=0;i<8;i++){
  executeTransaction(m,{type:'buy',date:'2026-10-22',positionId:security.id,
   cashPositionId:cash.id,quantity:1,unitPrice:100,feeEUR:'0.5'});
  expectedSecurity+=1;expectedCash-=100.5;
  executeTransaction(m,{type:'sell',date:'2026-10-22',positionId:security.id,
   cashPositionId:cash.id,quantity:1,unitPrice:100,feeEUR:'0.5'});
  expectedSecurity-=1;expectedCash+=99.5;
 }
 const checked=restored(m);
 assert.equal(ledgerQuantityAudit(checked).ok,true);
 assert.equal(checked.positions.find(p=>p.id===security.id).quantityExact,String(expectedSecurity));
 assert.equal(checked.positions.find(p=>p.id===cash.id).quantityExact,String(expectedCash));
 assert.equal(checked.externalCashFlows.length,0,'Internal trading never invents external deposits');
 assert.equal(checked.journalEntries.length,17);
});

test('AP04 booking CSV preserves exact split and ISIN-change journal records',async()=>{
 const {writeBookingCSV,readBookingCSV}=await import('../src/booking-csv.js');
 const {inspectCSVBytes}=await import('../src/csv-intake.js');
 const {m,security}=fixture();
 const initial=m.positions.find(p=>p.id===security.id).costBasisExact;
 executeTransaction(m,{type:'split',date:'2026-10-22',positionId:security.id,
  quantity:'2',ratioNumerator:'2',ratioDenominator:'1',notes:'Synthetischer Split'});
 executeTransaction(m,{type:'isin_change',date:'2026-10-23',positionId:security.id,
  quantity:'0',newIsin:'IE00SYNTH002',notes:'Synthetischer ISIN-Wechsel'});
 const text=writeBookingCSV(m),copy=readBookingCSV(inspectCSVBytes(new TextEncoder().encode(text)).document);
 const position=copy.positions.find(p=>p.id===security.id);
 assert.equal(position.quantityExact,'4.25');
 assert.equal(position.costBasisExact,initial);
 assert.equal(position.isin,'IE00SYNTH002');
 assert.deepEqual(copy.journalEntries,m.journalEntries);
 assert.deepEqual(copy.bookings.map(b=>[b.id,b.type]),m.bookings.map(b=>[b.id,b.type]));
 assert.equal(writeBookingCSV(copy),text);
});
