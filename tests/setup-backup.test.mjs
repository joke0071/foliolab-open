import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,load,persist,STORE_KEY} from '../src/model.js';
import {createCompleteBackup,unpackCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup} from '../src/backup-vault.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {prepareHoldings} from '../src/setup-holdings.js';
import {executeTransaction} from '../src/transactions.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {readBookingCSV,writeBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';

const date='2025-04-10';
const sample=()=>prepareHoldings(blankModel(),{date,rows:[
 {type:'fixed',account:'Festgeld 1',quantity:'100'},
 {type:'fixed',account:'Festgeld 2',quantity:'100'}
]}).draft;
function protectedAfterRestore(model){
 const positionId=model.positions[0].id;
 const before=JSON.stringify(model);
 assert.throws(()=>executeTransaction(model,{type:'deposit',positionId,date,quantity:'7'}),/Bestandsnachweis/);
 assert.equal(JSON.stringify(model),before);
}
const read=data=>safeImport(data,{migrate:true});

test('only setup observations opt into a downgrade barrier, including local storage and booking CSV',()=>{
 const source=sample();
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 persist(source,storage);
 const raw=JSON.parse(map.get(STORE_KEY));
 assert.equal(raw.version,7);
 assert.equal(raw.setupBaseVersion,3);
 assert.equal(source.version,3);
 protectedAfterRestore(load(storage));
 const csv=inspectCSVBytes(new TextEncoder().encode(writeBookingCSV(source)),{name:'synthetic.csv'});
 protectedAfterRestore(readBookingCSV(csv.document));
 for(const row of source.openingPositions)delete row.setupObservation;
 for(const data of [JSON.parse(backup(source)),createCompleteBackup(source).data]){
  assert.equal(data.version,3);
  assert.equal(Object.hasOwn(data,'setupBaseVersion'),false);
 }
 persist(source,storage);
 assert.equal(JSON.parse(map.get(STORE_KEY)).version,3);
});

test('local JSON and encrypted local/Drive payload preserve the same boundary and archive contract',async t=>{
 const original=globalThis.indexedDB;
 t.after(()=>{globalThis.indexedDB=original;});
 globalThis.indexedDB=dbMock().indexedDB;
 const password='synthetic-backup-test';
 await configureBackupPassword(password,password);
 const model=sample();
 const booking=executeTransaction(model,{type:'deposit',positionId:model.positions[0].id,date:'2025-04-11',quantity:'5'});
 setArchivePresentation(model,{bookingIds:[booking.id]});
 const data=JSON.parse(backup(model,{includeHistory:true,omitRetiredTotals:true}));
 assert.equal(data.version,7);
 assert.equal(data.setupBaseVersion,4);
 protectedAfterRestore(read(data));
 const payload=createCompleteBackup(data);
 const envelope=JSON.parse(await encryptWithBackupPassword(JSON.stringify(payload)));
 const opened=unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(envelope,password)));
 assert.equal(opened.data.version,7);
 // Drive validates before confirmation and validates the returned model again on restore.
 const restored=read(read(opened.data));
 assert.equal(restored.version,4);
 assert.deepEqual(restored.bookingPresentation,model.bookingPresentation);
 assert.deepEqual(restored.openingPositions,model.openingPositions);
 assert.deepEqual(restored.journalEntries,model.journalEntries);
 protectedAfterRestore(restored);
});

test('inconsistent setup evidence is rejected without requiring a journal',()=>{
 const source=JSON.parse(backup(sample()));
 assert.deepEqual(source.journalEntries,[]);
 for(const corrupt of [
  data=>{data.openingPositions[0].quantityExact='100.000000000000000001';},
  data=>{data.positions[0].quantity=99;},
  data=>{data.openingPositions[0].asOf='2025-04-09';},
  data=>{data.openingPositions[0].source='other';},
  data=>{data.openingPositions[0].costBasisExact='1';},
  data=>{data.openingPositions=[];},
  data=>{delete data.setupBaseVersion;},
  data=>{data.version=3;},
  data=>{delete data.journalHistoryVersion;}
 ]){
  const data=structuredClone(source);
  corrupt(data);
  assert.throws(()=>read(data),/Bestandsnachweis/);
 }
});
