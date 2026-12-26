import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
for(const name of (process.env.ATOMIC_STORAGE_ENGINES||'firefox,webkit').split(',')){
 const engine={chromium,firefox,webkit}[name];
 const browser=await engine.launch({headless:true,executablePath:name==='chromium'?process.env.SHARED_CHROMIUM_EXECUTABLE:undefined});
 const context=await browser.newContext();
 const a=await context.newPage(),b=await context.newPage();
 const run=async(page,fn,args={})=>page.evaluate(fn,args);
 try{
  await Promise.all([a.goto('http://127.0.0.1:4173/tests/storage-origin.html'),b.goto('http://127.0.0.1:4173/tests/storage-origin.html')]);
  const initial=await run(a,async()=>{
   const {openPortfolioDB,commitPortfolioRecord}=await import('/src/atomic-storage.js');
   const {blankModel,backup}=await import('/src/model.js');
   const db=await openPortfolioDB();
   try{return await commitPortfolioRecord(db,{expectedRevision:null,raw:backup(blankModel())});}
   finally{db.close();}
  });
  assert.equal(initial.revision,1);
  const contender=async page=>run(page,async()=>{
   const {openPortfolioDB,commitPortfolioRecord}=await import('/src/atomic-storage.js');
   const {blankModel,backup,createProvider}=await import('/src/model.js');
   const db=await openPortfolioDB(),m=blankModel();
   m.providers.push(createProvider({name:'Concurrent provider'}));
   try{return await commitPortfolioRecord(db,{expectedRevision:1,raw:backup(m)});}
   finally{db.close();}
  });
  const contenders=await Promise.allSettled([contender(a),contender(b)]);
  assert.equal(contenders.filter(x=>x.status==='fulfilled').length,1,name+' must serialize concurrent transactions');
  assert.equal(contenders.filter(x=>x.status==='rejected').length,1);
  await a.close();await b.close();
  const third=await context.newPage();await third.goto('http://127.0.0.1:4173/tests/storage-origin.html');
  let record=await run(third,async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  assert.equal(record.revision,2,name+' last-tab-close data loss');
  assert.equal(JSON.parse(record.raw).providers[0].name,'Concurrent provider');
  const undo = await run(third, async () => {
   const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord,undoPortfolioBooking,retirePortfolioCredentials,
    activeBookingUndo}=await import('/src/atomic-storage.js');
   const {safeImport,backup}=await import('/src/model.js');
   const db=await openPortfolioDB();
   const keys=()=>new Promise((resolve,reject)=>{
    const request=db.transaction('records').objectStore('records').getAllKeys();
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
   });
   const records=()=>new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readonly'),store=tx.objectStore('records');
    const ids=store.getAllKeys(),values=store.getAll();
    tx.oncomplete=()=>resolve(Object.fromEntries(ids.result.map((id,i)=>[id,values.result[i]])));
    tx.onabort=()=>reject(tx.error||Error('Failed to read stored Undo state'));
   });
   async function expectPutFailure(fault,write){
    const originalPut=IDBObjectStore.prototype.put;
    let injected=false,rejected=false;
    IDBObjectStore.prototype.put=function(value,key){
     if(this.name!=='records'||key!=='portfolio')return originalPut.call(this,value,key);
     if(fault==='quota'){
      injected=true;
      throw new DOMException('Synthetic quota','QuotaExceededError');
     }
     const request=originalPut.call(this,value,key);
     request.addEventListener('success',()=>{this.transaction.abort();injected=true;},{once:true});
     return request;
    };
    try{await write();}
    catch(error){
     if(!injected||fault==='quota'&&error.name!=='QuotaExceededError')throw error;
     rejected=true;
    }finally{IDBObjectStore.prototype.put=originalPut;}
    if(!rejected)throw Error('Expected rejection after '+fault+' on portfolio put');
   }
   function change(record,id,label){
    const next=safeImport(JSON.parse(record.raw));
    next.providers[0].name=label;
    return {expectedRevision:record.revision,raw:backup(next),bookingOperation:{id,kind:'edit'}};
   }
   try{
    const before=await readPortfolioRecord(db);
    const action=change(before,'booking-first','First edit');
    const first=await commitPortfolioRecord(db,action);
    const retry=await commitPortfolioRecord(db,action);
    const beforeErrors=await keys();
    const failures=[];
    for(const fault of ['quota','abort']){
     await expectPutFailure(fault,()=>commitPortfolioRecord(db,change(first,'booking-fault','Uncommitted edit')));
     failures.push(fault);
    }
    const afterErrors=await readPortfolioRecord(db),afterErrorKeys=await keys();
    const second=await commitPortfolioRecord(db,change(first,'booking-second','Second edit'));
    const undoSecond={expectedRevision:second.revision,operationId:'booking-second'};
    const firstAgain=await undoPortfolioBooking(db,undoSecond);
    const repeatedUndo=await undoPortfolioBooking(db,undoSecond);
    const beforeAgain=await undoPortfolioBooking(db,{expectedRevision:firstAgain.revision,operationId:'booking-first'});
    const later=await commitPortfolioRecord(db,change(beforeAgain,'booking-new','New edit'));
    const independent=await commitPortfolioRecord(db,{expectedRevision:later.revision,raw:later.raw});
    let staleRejected=false;
    try{await undoPortfolioBooking(db,{expectedRevision:later.revision,operationId:'booking-new'});}
    catch(error){staleRejected=/anderen Tab/.test(error.message);}
    const afterIndependent=await keys();
    let limited=independent;
    const saved=[];
    for(let n=1;n<=4;n++){
     limited=await commitPortfolioRecord(db,change(limited,'booking-retained-'+n,'Retained '+n));
     saved.push(limited);
    }
    const retainedKeys=await keys();
    // Undo queues receipt deletion before the portfolio put. Both must roll back together.
    const undoLatest={expectedRevision:limited.revision,operationId:'booking-retained-4'};
    const beforeUndo=await records();
    for(const fault of ['quota','abort']){
     await expectPutFailure(fault,()=>undoPortfolioBooking(db,undoLatest));
     if(JSON.stringify(await records())!==JSON.stringify(beforeUndo))
      throw Error('Undo '+fault+' changed the stored portfolio or its receipts');
    }
    // Retry the exact same operation once. Only its own receipt may disappear.
    const retried=await undoPortfolioBooking(db,undoLatest);
    const expected={...beforeUndo,portfolio:retried};
    delete expected['booking-undo/'+undoLatest.operationId];
    if(retried.revision!==limited.revision+1||retried.raw!==saved[2].raw||
       activeBookingUndo(retried)?.id!=='booking-retained-3'||JSON.stringify(await records())!==JSON.stringify(expected))
     throw Error('Undo retry did not consume exactly one operation');
    limited=retried;
    let threeUndos=true;
    for(let n=3;n>=2;n--){
     const restored=await undoPortfolioBooking(db,{expectedRevision:limited.revision,operationId:'booking-retained-'+n});
     threeUndos&&=restored.revision===limited.revision+1&&restored.raw===saved[n-2].raw;
     limited=restored;
    }
    threeUndos&&=activeBookingUndo(limited)===null;
    limited=await commitPortfolioRecord(db,change(limited,'booking-expires','Expires'));
    const originalNow=Date.now;
    let expired,expiryRejected=false;
    try{
     const boundary=limited.bookingUndo.entries[0].createdAt+24*60*60*1000;
     if(activeBookingUndo(limited,boundary-1)?.id!=='booking-expires')throw Error('Valid undo expired early');
     Date.now=()=>boundary;
     try{await undoPortfolioBooking(db,{expectedRevision:limited.revision,operationId:'booking-expires'});}
     catch(error){expiryRejected=/nicht mehr rückgängig/.test(error.message);}
     expired=await retirePortfolioCredentials(db,limited.revision);
    }finally{Date.now=originalNow;}
    return {
     failAtomic:JSON.stringify(beforeErrors)===JSON.stringify(afterErrorKeys)&&JSON.stringify(first)===JSON.stringify(afterErrors),
     failures, retrySame:retry.revision===first.revision,
     secondRestoresFirst:firstAgain.revision===second.revision+1&&firstAgain.raw===first.raw&&activeBookingUndo(firstAgain)?.id==='booking-first',
     repeatedUndoSame:repeatedUndo.revision===firstAgain.revision,
     firstRestoresBefore:beforeAgain.raw===before.raw&&beforeAgain.revision===firstAgain.revision+1,
     staleRejected,cleared:activeBookingUndo(independent)===null,keys:afterIndependent,
     retainedKeys,threeUndos,expiryRejected,expired:activeBookingUndo(expired)===null&&expired.raw===limited.raw&&expired.revision===limited.revision,
     expiredKeys:await keys(),
    };
   }finally{db.close();}
  });
  assert.deepEqual(undo,{
   failAtomic:true,failures:['quota','abort'],retrySame:true,secondRestoresFirst:true,repeatedUndoSame:true,
   firstRestoresBefore:true,staleRejected:true,cleared:true,keys:['portfolio'],
   retainedKeys:['booking-undo/booking-retained-2','booking-undo/booking-retained-3','booking-undo/booking-retained-4','portfolio'],
   threeUndos:true,expiryRejected:true,expired:true,expiredKeys:['portfolio'],
  });
  // Direct corruption is treated as corrupt source, never a blank portfolio.
  const altered=await run(third,async()=>{
   const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord}=await import('/src/atomic-storage.js');
   const {blankModel,backup}=await import('/src/model.js');
   const db=await openPortfolioDB();
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readwrite');
    tx.objectStore('records').put({schemaVersion:1,revision:2,raw:'{not valid',deleted:false,updatedAt:'2026-10-23'},'portfolio');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   });
   let readFailed=false,writeFailed=false;
   try{await readPortfolioRecord(db);}catch{readFailed=true;}
   try{await commitPortfolioRecord(db,{expectedRevision:2,raw:backup(blankModel())});}catch{writeFailed=true;}
   db.close();
   return {readFailed,writeFailed};
  });
  assert.deepEqual(altered,{readFailed:true,writeFailed:true});
  await third.close();
  console.log('ATOMIC STORAGE '+name+': concurrent CAS, commit and Undo quota/post-put rollback, single Undo retry, corruption guards PASS');
 }finally{await context.close();await browser.close();}
}
