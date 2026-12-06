import assert from 'node:assert/strict';
import {blankModel,safeImport} from '../src/model.js';
import {createCompleteBackup,unpackCompleteBackup} from '../src/complete-backup.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {fifo} from './ap43-rd10-replay-fixture.mjs';
import {previewWindow,portable,review} from './ap43-rd10-replay-lab.mjs';

// Called only on the local test origin, in a fresh isolated browser context.
// Node computes the rehearsal. The real IndexedDB writer sees portable bytes
// and the exact reviewed revision, never file inputs or an alternative importer.
export async function runReplayStorage(browser,base){
 const context=await browser.newContext();
 try{
  const page=await context.newPage();
  await page.goto(new URL('tests/storage-origin.html',base).href);
  await page.evaluate(async()=>{
   const api=await import('/src/atomic-storage.js'),db=await api.openPortfolioDB();
   window.lab={
    write:args=>api.commitPortfolioRecord(db,args),
    read:()=>api.readPortfolioBackupRecord(db),
    undo:args=>api.undoPortfolioBooking(db,args),
    keys:()=>new Promise(resolve=>{
     const r=db.transaction('records').objectStore('records').getAllKeys();
     r.onsuccess=()=>resolve(r.result);
    }),
   };
  });
  const write=args=>page.evaluate(args=>window.lab.write(args),args);
  const read=()=>page.evaluate(()=>window.lab.read());
  const seed=review(blankModel(),fifo.archived).draft;
  const first=await write({raw:portable(seed),expectedRevision:null});
  const state=await read();
  function proposal(record){
   const p=previewWindow(safeImport(JSON.parse(record.raw)),record.revision,fifo,fifo.statement);
   assert.equal(p.status,'ready',p.reason);
   return {raw:p.raw,expectedRevision:p.revision,bookingOperation:{kind:'import',id:'synthetic-replay',count:p.added}};
  }
  proposal(first); // User closes the first preview.
  assert.deepEqual(await read(),state);
  const stale=proposal(first),concurrent=safeImport(JSON.parse(first.raw));
  concurrent.providers[0].name='Umbenannter Anbieter';
  const second=await write({expectedRevision:first.revision,raw:portable(concurrent)});
  await assert.rejects(()=>write(stale),/anderen Tab/);
  const before=await read(),keys=await page.evaluate(()=>window.lab.keys());
  assert.deepEqual(before.record,second);
  const confirmed=proposal(second);
  for(const fault of ['quota','abort']){
   const failure=await page.evaluate(async({fault,confirmed})=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
     if(key==='portfolio'&&fault==='quota')throw new DOMException('Labor','QuotaExceededError');
     const request=put.call(this,value,key);
     if(key==='portfolio'&&fault==='abort')request.onsuccess=()=>this.transaction.abort();
     return request;
    };
    try{await window.lab.write(confirmed);return false;}
    catch{return true;}
    finally{IDBObjectStore.prototype.put=put;}
   },{fault,confirmed});
   assert.equal(failure,true);
   assert.deepEqual(await read(),before);
   assert.deepEqual(await page.evaluate(()=>window.lab.keys()),keys);
  }
  const saved=await write(confirmed);
  assert.equal(saved.revision,second.revision+1);
  assert.equal(saved.raw,confirmed.raw);
  assert.deepEqual(await write(confirmed),saved);
  const receipt=await read();
  assert.equal(receipt.importUndo.raw,second.raw);
  const data=JSON.parse(saved.raw);
  data.importUndo={version:1,operation:receipt.importUndo.operation,before:JSON.parse(receipt.importUndo.raw)};
  const password='synthetischer-Restore-Test';
  const encrypted=await encryptBackup(JSON.stringify(createCompleteBackup(data)),password);
  const unpacked=unpackCompleteBackup(JSON.parse(await decryptBackup(JSON.parse(encrypted),password))).data;
  const clean=await browser.newContext();
  try{
   const tab=await clean.newPage();
   await tab.goto(new URL('tests/storage-origin.html',base).href);
   const result=await tab.evaluate(async data=>{
    const {openPortfolioDB,commitPortfolioRecord,undoPortfolioBooking}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB(),{importUndo,...model}=data;
    try{
     const restored=await commitPortfolioRecord(db,{expectedRevision:null,raw:JSON.stringify(model),importUndo,csvImport:null});
     const before=await undoPortfolioBooking(db,{expectedRevision:restored.revision,operationId:importUndo.operation.id});
     return [restored.raw,before.raw];
    }finally{db.close();}
   },unpacked);
   assert.deepEqual(result,[saved.raw,second.raw]);
  }finally{await clean.close();}
  const repeat=previewWindow(safeImport(JSON.parse(saved.raw)),saved.revision,fifo,fifo.statement);
  assert.equal(repeat.status,'existing');
  assert.deepEqual(await read(),receipt);
  const undo=await page.evaluate(args=>window.lab.undo(args),{expectedRevision:saved.revision,operationId:'synthetic-replay'});
  assert.equal(undo.raw,second.raw);
  assert.equal(undo.revision,saved.revision+1);
  console.log('RD.10 synthetic replay · preview, collision, quota, abort, one CAS, reselect and durable Undo');
 }finally{await context.close();}
}
