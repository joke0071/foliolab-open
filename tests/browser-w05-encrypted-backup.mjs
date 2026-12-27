import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {backup} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {prepareBookingChange} from '../src/booking-management.js';
import {fixture,plan,password,sharedFixture} from './w05-backup-fixture.mjs';

const origin='http://127.0.0.1:4173';
const old={positive:'0c34d704e38a7d328999c62f29dbe77bac25d2fc',sw664:'9fcd74691f635ac48e7e9b9590f0a08b395be5df',kernel:'442ecec890db40caaeff093f164dd915621cc32d'};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
 args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const requests=[];
async function tab(fresh=false){
 const context=await browser.newContext({serviceWorkers:'block'});
 let offline=false;
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  const module=/^\/(sw664|kernel|positive|next)\/(src\/[a-zA-Z0-9_/-]+\.js)$/.exec(url.pathname);
  if(offline||url.origin!==origin||(!module&&url.pathname!=='/')){
   requests.push(url.href);
   return route.abort();
  }
  if(!module)return route.fulfill({contentType:'text/html',body:'<!doctype html><title>W05</title>'});
  const source=module[1]==='next'?{path:resolve(module[2])}:
   {body:execFileSync('git',['show',old[module[1]]+':'+module[2]],{env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''}})};
  return route.fulfill({contentType:'text/javascript',...source});
 });
 async function otherPage(){
  const page=await context.newPage();
  await page.goto(origin);
  await page.evaluate(async ({password,fresh})=>{
   window.password=password;
   window.a=await import('/next/src/atomic-storage.js');
   window.v=await import('/next/src/backup-vault.js');
   window.m=await import('/next/src/model.js');
   window.c=await import('/next/src/complete-backup.js');
   window.b=await import('/next/src/import-batch-undo.js');
   if(fresh){
    window.s=await import('/next/src/browser-portfolio-storage.js');
    if(localStorage.length||(await indexedDB.databases()).length)throw Error('Expected a fresh origin');
   }else window.db=await a.openPortfolioDB();
   window.same=(actual,expected)=>{
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Different values');
   };
  },{password,fresh});
  return page;
 }
 return {page:await otherPage(),otherPage,disconnect:()=>{offline=true;}};
}

async function pristineTests({text,inner,withOptions}){
 const first=await tab(true);
 const peer=await first.otherPage();
 first.disconnect();
 for(const page of [first.page,peer]){
  await page.evaluate(async text=>{
   window.store=new s.PortfolioStorage();
   const empty=await store.initialize({deferNew:true});
   same([empty.positions.length,empty.bookings.length,empty.assets.length,store.pristine,store.revision,localStorage.length],
    [0,0,0,true,null,0]);
   window.restoreFirst=(patch={})=>a.restoreLinkedPortfolioBackup(store.db,
    {text,password,expectedRevision:null,confirmedRestore:true,...patch});
   window.state=async()=>new Promise(resolve=>{
    const records=store.db.transaction('records').objectStore('records'),keys=records.getAllKeys(),rows=records.getAll();
    rows.onsuccess=()=>resolve(JSON.stringify([keys.result,rows.result,{...localStorage}],(_,v)=>v instanceof Map?[...v]:v));
   });
   same(await state(),'[[],[],{}]');
  },text);
 }
 await first.page.evaluate(async ()=>{
  const denied=async (patch,pattern)=>{
   const previous=await state();
   let error;
   try{await restoreFirst(patch);}catch(e){error=e;}
   if(!pattern.test(error?.message))throw Error('Expected refusal, got '+error);
   same(await state(),previous);
   same([store.pristine,store.revision],[true,null]);
  };
  await denied({confirmedRestore:false},/bestätigen/);
  await denied({expectedRevision:0},/bestätigen/);
  await denied({password:password+'x'},/Passwort/);
  for(const key of [s.MODE_KEY,s.REVERT_INTENT_KEY,m.STORE_KEY,m.STORE_KEY+'-pre-journal-history',
    m.STORE_KEY+'-premigration-v1',m.STORE_KEY+'-premigration-v2']){
   localStorage.setItem(key,key===s.MODE_KEY?s.MODE_VALUE:'damaged');
   await denied({},/anderen Tab|Zielspeicher/);
   localStorage.removeItem(key);
  }
  const seed=(key,value)=>new Promise((resolve,reject)=>{
   const tx=store.db.transaction('records','readwrite'),records=tx.objectStore('records');
   if(value===undefined)records.delete(key);else records.put(value,key);
   tx.oncomplete=resolve;tx.onabort=reject;
  });
  for(const [key,value] of [['portfolio',null],['portfolio',{raw:'{damaged'}],
    ['journal-history-original',{raw:'preserve'}],['booking-undo/stale',{id:'stale'}],
    ['ethereum-scanner-checkpoint','preserve']]){
   await seed(key,value);
   await denied({},/anderen Tab|Speicherrevision|beschädigt/);
   await seed(key);
  }
  await seed('portfolio',{schemaVersion:1,revision:1,raw:m.backup(m.blankModel()),deleted:false,settings:m.defaultSettings()});
  await denied({},/anderen Tab/);
  await seed('portfolio');
  // A marker arriving after the first check must still prevent the write.
  const get=IDBObjectStore.prototype.get;
  try{
   IDBObjectStore.prototype.get=function(key){
    const req=get.call(this,key);
    if(key==='portfolio'&&this.transaction.mode==='readwrite')localStorage.setItem(s.MODE_KEY,s.MODE_VALUE);
    return req;
   };
   let error;
   try{await restoreFirst();}catch(e){error=e;}
   if(!/anderen Tab/.test(error?.message)||localStorage.getItem(s.MODE_KEY)!==s.MODE_VALUE)throw Error('Late marker missed');
  }finally{IDBObjectStore.prototype.get=get;localStorage.removeItem(s.MODE_KEY);}
  same(await state(),'[[],[],{}]');
  for(const quota of [false,true]){
   const put=IDBObjectStore.prototype.put;
   const writes=[];
   try{
    IDBObjectStore.prototype.put=function(value,key){
     writes.push(key);
     if(quota&&key==='portfolio')throw new DOMException('synthetic quota','QuotaExceededError');
     const request=put.call(this,value,key);
     if(key==='portfolio')this.transaction.abort();
     return request;
    };
    await denied({},quota?/synthetic quota/:/abgebrochen/);
    same(writes,['booking-undo/batch','portfolio']);
   }finally{IDBObjectStore.prototype.put=put;}
  }
  same(await state(),'[[],[],{}]');
 });
 console.log('PASS deferred startup null: cancellation, IDB abort and injected quota preserve empty profile; marked, damaged, recovery and late-marker targets refused');
 // Two real tabs share the origin, start pristine and race distinct settings.
 const results=await Promise.all([first.page,peer].map((page,index)=>page.evaluate(async options=>{
  const transaction=IDBDatabase.prototype.transaction,set=Storage.prototype.setItem;
  const events=[];
  try{
   IDBDatabase.prototype.transaction=function(...args){
    const tx=transaction.apply(this,args);
    if(tx.mode==='readwrite')tx.addEventListener('complete',()=>events.push('complete'));
    return tx;
   };
   Storage.prototype.setItem=function(key,value){
    if(key===s.MODE_KEY)events.push('marker');
    return set.call(this,key,value);
   };
   const record=await restoreFirst(options);
   return {events,revision:record.revision,controller:store.revision,pristine:store.pristine};
  }catch(e){return {events,error:e.message};}
  finally{IDBDatabase.prototype.transaction=transaction;Storage.prototype.setItem=set;}
 },index?{text:withOptions,restoreSettings:true}:{})));
 const winner=results.findIndex(result=>result.revision===1);
 assert.ok(winner>=0,JSON.stringify(results));
 assert.deepEqual(results[winner],{events:['complete','marker'],revision:1,controller:1,pristine:false});
 assert.match(results[1-winner].error,/anderen Tab/);
 assert.deepEqual(results[1-winner].events,[]);
 await first.page.evaluate(async ({inner,winner})=>{
  same(localStorage.getItem(s.MODE_KEY),s.MODE_VALUE);
  const previous=await state();
  store.close();
  window.store=new s.PortfolioStorage();
  await store.initialize({deferNew:true});
  same(store.revision,1);
  const record=await a.readPortfolioRecord(store.db);
  same([record.schemaVersion,record.confirmedActive,record.etfProtected],[3,true,true]);
  same(record.walletLinks,inner.walletLinks);
  same(record.settings.alphaVantageKey,winner?'synthetic-source-option':'');
  same(JSON.parse(record.raw),inner.portfolio);
  same(JSON.parse((await a.readPortfolioBackupRecord(store.db)).importUndo.raw),inner.importUndo.before);
  let error;
  try{await restoreFirst();}catch(e){error=e;}
  if(!error)throw Error('Marked target accepted null');
  same(await state(),previous);
  const selective=b.previewImportBatchUndo(m.safeImport(JSON.parse(record.raw)),'batch').draft;
  const economics=data=>[data.bookings.length,data.positions[0].quantityExact,data.positions[0].costBasisExact];
  same(economics(selective),[2,'10','302.727272727272727273']);
  const undone=await a.undoPortfolioBooking(store.db,{operationId:'batch',expectedRevision:1});
  same(undone.revision,2);
  same(economics(JSON.parse(undone.raw)),economics(selective));
  same(JSON.parse(undone.raw),inner.importUndo.before);
  same(undone.walletLinks,inner.walletLinks);
 },{inner,winner});
 console.log('PASS two pristine tabs: exactly one rev1 commit then marker; reload v10/W07/CSV/Undo + links, stale null refused');
 const interrupted=await tab(true);
 interrupted.disconnect();
 await interrupted.page.evaluate(async ({text,inner})=>{
  const target=new s.PortfolioStorage();
  await target.initialize({deferNew:true});
  const set=Storage.prototype.setItem;
  let attempts=0;
  try{
   Storage.prototype.setItem=function(key,value){
    if(key===s.MODE_KEY){attempts++;throw new DOMException('synthetic marker quota','QuotaExceededError');}
    return set.call(this,key,value);
   };
   await a.restoreLinkedPortfolioBackup(target.db,{text,password,expectedRevision:null,confirmedRestore:true});
  }finally{Storage.prototype.setItem=set;}
  same([attempts,target.revision,localStorage.length],[1,1,0]);
  const first=await a.readUnverifiedRecord(target.db);
  same([...first.walletLinks.values()],inner.walletLinks);
  target.close();
  const recovered=new s.PortfolioStorage();
  await recovered.initialize({deferNew:true});
  same([recovered.revision,localStorage.getItem(s.MODE_KEY)],[1,s.MODE_VALUE]);
  same((await a.readPortfolioRecord(recovered.db)).raw,first.raw);
 },{text,inner});
 console.log('PASS post-commit marker quota: confirmedActive rev1 retained, marker recovered on reopen without a second write to the portfolio');
}

async function sourcePage(id){
 const source=await tab();
 if(id==='setup'||id==='note-edit')await source.page.evaluate(async()=>{
  await import('/next/src/plain-backup.js');
  window.oldReader=await import('/sw664/src/atomic-storage.js');
  window.oldBackup=await import('/sw664/src/complete-backup.js');
 });
 source.disconnect();
 await source.page.evaluate(async id=>{
  await v.configureBackupPassword(password,password);
  const key='booking-undo/'+id;
  const read=()=>new Promise(resolve=>{
   const store=db.transaction('records').objectStore('records'),keys=store.getAllKeys(),rows=store.getAll();
   rows.onsuccess=()=>resolve(JSON.stringify([keys.result,rows.result],(_,v)=>v instanceof Map?[...v]:v));
  });
  window.readUndo=async()=>{
   const [keys,rows]=JSON.parse(await read());
   return rows[keys.indexOf(key)];
  };
  window.inject=(value,key='portfolio')=>new Promise((resolve,reject)=>{
   const tx=db.transaction('records','readwrite');
   tx.objectStore('records').put(value,key);
   tx.oncomplete=resolve;tx.onabort=reject;
  });
  window.refuse=async (action,pattern=/mehrdeutig|Konsistenznachweis/)=>{
   const previous=await read();
   let failure;
   try{await action();}catch(e){failure=e;}
   if(!pattern.test(failure?.message))throw Error(id+' expected refusal, got '+failure);
   same(await read(),previous);
  };
  // Damage the local source, then seal the same discrepancy separately.
  // Each failed operation must leave every IDB key, byte and revision intact.
  window.checkDamage=async (inner,changes,expectedRevision)=>{
   const original=await a.readUnverifiedRecord(db),saved=await read(),receipt=await readUndo();
   for(const change of changes){
    const bad=structuredClone(inner);
    change(bad);
    const changed=structuredClone(receipt);
    if(bad.importUndo.proof)changed.proof=bad.importUndo.proof;
    else delete changed.proof;
    if(JSON.stringify(bad.importUndo.before)!==JSON.stringify(inner.importUndo.before))
     changed.raw=JSON.stringify(bad.importUndo.before,null,2);
    if(JSON.stringify(changed)!==JSON.stringify(receipt))await inject(changed,key);
    else{
     const record=structuredClone(original);
     record.bookingUndo.entries[0]=bad.importUndo.operation;
     if(JSON.stringify(bad.portfolio)!==JSON.stringify(inner.portfolio))record.raw=JSON.stringify(bad.portfolio,null,2);
     await inject(record,'portfolio');
    }
    await refuse(()=>a.encryptLinkedPortfolioBackup(db,{expectedRevision}));
    await inject(receipt,key);await inject(original,'portfolio');
    same(await read(),saved);
    const text=await v.encryptWithBackupPassword(JSON.stringify(bad));
    await refuse(()=>a.openLinkedPortfolioBackup(text,password));
    await refuse(()=>a.restoreLinkedPortfolioBackup(db,{text,password,expectedRevision,confirmedRestore:true}));
   }
  };
 },id);
 return source.page;
}

async function proofRoundTrip({before,draft,walletLinks,price,quantity},id,count,tracked){
 const source=await sourcePage(id);
 const files=await source.evaluate(async ({before,draft,walletLinks,price,quantity,id,count,tracked,plan})=>{
  let r=await a.commitPortfolioRecord(db,{expectedRevision:null,raw:JSON.stringify(before),settings:m.defaultSettings()});
  const connect=async()=>{
   for(const link of walletLinks)r=await a.commitWalletLink(db,{expectedRevision:r.revision,link,confirmed:true});
  };
  if(id!=='legacy')await connect();
  if(id==='empty'){
   const seal=()=>a.encryptLinkedPortfolioBackup(db,{expectedRevision:r.revision});
   r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:null,settings:null});
   await refuse(seal,/vollständiger/);
   r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:JSON.stringify(before),settings:m.defaultSettings()});
   const current=await a.readUnverifiedRecord(db);
   same([current.walletLinks.size,current.revision.linkCount],[0,0]);
   await refuse(()=>a.encryptLinkedPortfolioBackup(db,{expectedRevision:r.revision-1}),/Datenstand/);
   for(const change of [{walletLinks:undefined},{walletLinks:[]},{walletLinks:new Map([['bad',walletLinks[0]]])},
    {revision:{sequence:r.revision,linkCount:1}},{revision:{sequence:r.revision,linkCount:'0'}}]){
    await inject({...current,...change});
    await refuse(seal,/Speicherrevision/);
   }
   await inject(current);
  }
  r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:JSON.stringify(draft),confirmedActive:true,
   trackImportBatch:tracked,settings:r.settings,csvImport:null,bookingOperation:{kind:'import',id,count}});
  const receipt=await readUndo(),seal=()=>a.encryptLinkedPortfolioBackup(db,{expectedRevision:r.revision});
  if(id==='legacy'){
   same(receipt.proof,undefined);
   await connect();
   same(await readUndo(),receipt);
  }else{
   const proof=receipt.proof;
   same([proof.version,proof.kind,proof.id,proof.count,proof.tracked],[1,'import',id,count,tracked]);
   if(proof.beforeDigest===proof.afterDigest)throw Error('Missing independent states');
   const plain=await a.readPortfolioBackupRecord(db);
   if(JSON.stringify(plain).includes('beforeDigest')||JSON.stringify(plain).includes('afterDigest'))throw Error('Proof leaked');
   const inner=await a.openLinkedPortfolioBackup(await seal(),password);
   same(inner.importUndo.proof,proof);
   if(id==='empty')same([inner.walletLinks,inner.linkCount,inner.walletLinksEmpty],[[],0,true]);
   same(inner.importUndo.before,JSON.parse(receipt.raw));
   if(id==='shared'){
    const [batch]=inner.portfolio.csvSourceState.batches;
    same([batch.id,batch.count,batch.blocked],[id,6,'shared']);
    const economy=p=>[p.positions[0].quantityExact,p.positions[0].costBasisExact];
    same(economy(inner.importUndo.before),['10','302.727272727272727273']);
    same(economy(price),['10','402.727272727272727273']);
    same(economy(quantity),['9','272.7']);
   }else{
    same(inner.portfolio.csvSourceState?.batches,undefined);
    same(inner.portfolio.holdingObservations.length,2);
   }
   const changes=[p=>p.importUndo.operation.count=888,p=>delete p.importUndo.proof,
    p=>p.importUndo.proof.beforeDigest=p.importUndo.proof.afterDigest];
   if(id==='shared')changes.unshift(p=>p.importUndo.operation.kind='edit',
    p=>p.importUndo.before=price,p=>p.importUndo.before=quantity,
    p=>p.portfolio.csvSourceState.batches.pop(),
    p=>{p.portfolio.csvSourceState.batches.pop();p.importUndo.operation.count=888;});
   await checkDamage(inner,changes,r.revision);
   if(id==='shared'){
    const now=Date.now,expiry=inner.importUndo.operation.createdAt+24*60*60*1000;
    try{
     Date.now=()=>expiry-1;
     same((await a.openLinkedPortfolioBackup(await seal(),password)).importUndo.proof,proof);
     Date.now=()=>expiry;
     same((await a.openLinkedPortfolioBackup(await seal(),password)).importUndo,undefined);
    }finally{Date.now=now;}
    same(await readUndo(),receipt);
    same(localStorage.length,0);
   }
  }
  plan.accountId=before.positions[0].accountId;
  r=await a.commitETFPlan(db,{expectedRevision:r.revision,plan,confirmed:true});
  const rebased=await readUndo();
  same(rebased.proof,receipt.proof);
  same(JSON.parse(rebased.raw).etfPlan,plan);
  if(id==='legacy'){
   await refuse(seal,/Konsistenznachweis/);
   same(await readUndo(),rebased);
   r=await a.undoPortfolioBooking(db,{expectedRevision:r.revision,operationId:id});
   same(r.raw,rebased.raw);
   same((await a.openLinkedPortfolioBackup(await seal(),password)).importUndo,undefined);
   return null;
  }
  const text=await seal(),inner=await a.openLinkedPortfolioBackup(text,password);
  same(inner.portfolio.etfPlan,plan);
  same(inner.importUndo.proof,receipt.proof);
  return {text,inner};
 },{before,draft,walletLinks,price,quantity,id,count,tracked,plan});
 if(!files)return;
 const target=await tab(true);
 target.disconnect();
 const reopened=await target.page.evaluate(async ({text,inner})=>{
  let store=new s.PortfolioStorage();
  await store.initialize({deferNew:true});
  same(store.revision,null);
  await a.restoreLinkedPortfolioBackup(store.db,{text,password,confirmedRestore:true,expectedRevision:null});
  store.close();
  store=new s.PortfolioStorage();
  await store.initialize({deferNew:true});
  same(store.revision,1);
  await v.configureBackupPassword(password,password);
  const again=await a.encryptLinkedPortfolioBackup(store.db,{expectedRevision:1});
  const result=await a.openLinkedPortfolioBackup(again,password);
  const undone=await a.undoPortfolioBooking(store.db,{expectedRevision:1,operationId:inner.importUndo.operation.id});
  same(undone.revision,2);
  same(undone.walletLinks,inner.walletLinks);
  return {result,before:JSON.parse(undone.raw)};
 },files);
 assert.deepEqual(reopened.result.importUndo,files.inner.importUndo);
 assert.deepEqual(reopened.result.portfolio,files.inner.portfolio);
 assert.deepEqual(reopened.before,files.inner.importUndo.before);
 assert.deepEqual(reopened.result.walletLinks,files.inner.walletLinks);
 assert.equal(reopened.result.walletLinksEmpty,files.inner.walletLinksEmpty);
 return files;
}

async function bookingNoteTests(){
 const {base,walletLinks:[link]}=fixture();
 const hidden=link.address.replace('0x','\\u0030x');
 for(const [notes,managed,blocked] of [
  ['[12.50, 14.00]',false,false],['{"Kurs":12.50,"Währung":"EUR"}',true,false],['[12.5, 14]',false,false],
  ['{"Kurs":12.50,"ref":"'+hidden+'"}',false,true],
  ['{"Kurs":12.50,"'+hidden+'":1}',true,true],
  ['{"Kurs":12.50,"\\u004burs":14.00}',false,true]
 ]){
  const original=structuredClone(base);
  executeTransaction(original,{positionId:original.positions[0].id,type:'buy',date:'2025-01-15',
   quantity:'1',unitPrice:'21',notes});
  const id=original.bookings.find(b=>b.notes===notes).id;
  // Isolate the note in the predecessor, then also exercise the real edit
  // path which retains the original in the current management audit.
  const next=managed?prepareBookingChange(original,{ids:[id],action:'notes',changes:{notes:'changed'},
   reason:'synthetic edit'},{expectedModel:JSON.stringify(original),confirmed:true}).candidate:structuredClone(original);
  if(!managed)next.bookings.find(b=>b.id===id).notes='changed';
  const page=await sourcePage('note-edit');
  await page.evaluate(async ({raw,changed,link,blocked,id,notes})=>{
   const prior=await a.commitPortfolioRecord(db,{expectedRevision:null,raw,settings:m.defaultSettings()});
   await a.commitWalletLink(db,{expectedRevision:1,link,confirmed:true});
   const current=await a.commitPortfolioRecord(db,{expectedRevision:2,raw:changed,
    bookingOperation:{id:'note-edit',kind:'edit',count:1}});
   const receipt=await readUndo();
   same(receipt.raw,prior.raw);
   const replacement={...link,address:'0x'+'cd'.repeat(20)};
   const change=(expectedRevision,expectedLink,link)=>a.commitWalletLink(db,{expectedRevision,expectedLink,
    link,action:link?'replace':'disconnect',confirmed:true});
   const undo=expectedRevision=>a.undoPortfolioBooking(db,{expectedRevision,operationId:'note-edit'});
   const plain=expectedRevision=>a.readPlainPortfolioExport(db,{expectedRevision,format:'json'});
   const check=async (record,links)=>{
    const text=await a.encryptLinkedPortfolioBackup(db,{expectedRevision:record.revision});
    const payload=await a.openLinkedPortfolioBackup(text,password);
    same([payload.portfolio,payload.walletLinks,payload.walletLinksEmpty,payload.importUndo],
     [JSON.parse(record.raw),links,links.length?undefined:true,undefined]);
    const data=await plain(record.revision);
    same(oldBackup.unpackCompleteBackup(c.createCompleteBackup(data)).data,data);
    for(const address of [link.address,replacement.address])
     if(JSON.stringify(data).includes(address)||text.includes(address))throw Error('Leaked link');
    await refuse(()=>oldReader.readPortfolioRecord(db),/Speicherrevision|Speicherstand|beschädigt/);
    return data;
   };
   if(blocked){
    await refuse(()=>change(3,link,replacement),/mehrdeutig/);
    await refuse(()=>change(3,link,null),/mehrdeutig/);
    const restored=await undo(3);
    same([restored.raw,restored.walletLinks],[prior.raw,[link]]);
    await refuse(()=>plain(4),/Klartext-Export/);
    return;
   }
   const replaced=await change(3,link,replacement);
   same(replaced.raw,current.raw);
   await check(replaced,[replacement]);
   const removed=await change(4,replacement,null);
   same([removed.raw,await readUndo()],[current.raw,receipt]);
   const restored=await undo(5);
   same([restored.raw,restored.walletLinks,restored.revision],[prior.raw,[],6]);
   const data=await check(restored,[]);
   same(data.bookings.find(b=>b.id===id).notes,notes);
  },{raw:backup(original),changed:backup(next),link,blocked,id,notes});
  await page.context().close();
 }
 console.log('PASS booking notes, isolated predecessor and managed edit, replacement, disconnect, exact Undo, plaintext/v1, encrypted v2, SW664, escaped address values/keys and duplicate names');
}

async function walletChangeTests(){
 const {before,draft,walletLinks}=fixture();
 const [eth,hd]=walletLinks,next={...eth,address:'0x'+'cd'.repeat(20)};
 const t=await tab(true),peer=await t.otherPage();
 await t.page.evaluate(async()=>{
  await import('/next/src/plain-backup.js');
  window.oldReader=await import('/sw664/src/atomic-storage.js');
 });
 t.disconnect();
 const rev=await t.page.evaluate(async ({before,draft,eth,hd,next,plan})=>{
  window.store=new s.PortfolioStorage();
  await store.initialize();
  window.db=store.db;
  await v.configureBackupPassword(password,password);
  await store.save(m.safeImport(before));
  const options=()=>({expectedRevision:store.revision,confirmed:true});
  await store.saveWalletLink(eth,options());
  // A valid but as yet unlinked destination cannot be substituted.
  window.snapshot=()=>new Promise(resolve=>{
   const records=db.transaction('records').objectStore('records'),keys=records.getAllKeys(),rows=records.getAll();
   rows.onsuccess=()=>resolve(JSON.stringify([keys.result,rows.result],(_,v)=>v instanceof Map?[...v]:v));
  });
  window.deny=async (fn,pattern)=>{
   const state=await snapshot(),rev=store.revision;
   let failure;
   try{await fn();}catch(error){failure=error;}
   if(!failure||!pattern.test(failure.message))throw Error('Unexpected result: '+failure);
   same([await snapshot(),store.revision],[state,rev]);
  };
  const replace=link=>store.saveWalletLink(link,{...options(),action:'replace',expectedLink:eth});
  await deny(()=>replace(hd),/Ziel/);
  await deny(()=>store.saveWalletLink(null,{...options(),action:'disconnect',expectedLink:hd}),/Bisherige/);
  await store.saveWalletLink(hd,options());
  const model=m.safeImport(draft);
  model.etfPlans=(await store.saveETFPlan(plan,options())).etfPlans;
  await store.save(model,{trackImportBatch:true,bookingOperation:{kind:'import',id:'batch',count:1}});
  const original=await a.readPortfolioRecord(db),plain=await store.readPlainExport();
  const receipt=JSON.parse(await snapshot())[1][0];
  same([receipt.id,receipt.proof.tracked,plain.version,plain.etfBaseVersion,plain.etfPlan],['batch',true,10,8,plan]);
  window.check=async (revision,links)=>{
   const r=await a.readUnverifiedRecord(db);
   same([...r.walletLinks.values()],links);
   same([r.schemaVersion,r.etfProtected,r.revision.sequence,r.revision.linkCount,store.revision,
    r.bookingUndo.revision,store.bookingUndoIndex.revision],[3,true,revision,links.length,revision,revision,revision]);
   same(r.bookingUndo.entries,original.bookingUndo.entries);
   same([r.raw,r.settings],[original.raw,original.settings]);
   same(JSON.parse(await snapshot())[1][0],receipt);
   same(await store.readPlainExport(),plain);
   const csv=await store.readPlainExport('booking-csv');
   for(const link of [eth,hd,next])for(const data of [csv,JSON.stringify(plain),JSON.stringify(r),JSON.stringify(receipt)])
    if(data.includes(link.address))throw Error('Private connection in public data');
   await deny(()=>oldReader.readPortfolioRecord(db),/Speicherrevision|Speicherstand|beschädigt/);
  };
  for(const bad of [next,{...eth,chainId:2},{...eth,extra:true},{positionId:eth.positionId},{}]){
   for(const [action,link] of [['replace',next],['disconnect',null]])
    await deny(()=>store.saveWalletLink(link,{...options(),action,expectedLink:bad}),/Bisherige/);
  }
  await deny(()=>replace(eth),/unverändert/);
  await deny(()=>replace({...eth,address:'0x'+'AB'.repeat(20)}),/unverändert/);
  await deny(()=>replace({...next,chain:'erc20'}),/eindeutig/);
  await deny(()=>replace({...next,address:''}),/Adresse/);
  await deny(()=>replace({...next,accountId:'other'}),/Ziel/);
  await deny(()=>store.saveWalletLink(next,{...options(),action:'replace',expectedLink:eth,confirmed:false}),/bestätigen/);
  await deny(()=>a.commitWalletLink(db,{...options(),action:'disconnect',expectedLink:eth,link:null,
   expectedRevision:store.revision-1}),/anderen Tab/);
  const put=IDBObjectStore.prototype.put;
  try{
   IDBObjectStore.prototype.put=function(value,key){
    const req=put.call(this,value,key);if(key==='portfolio')this.transaction.abort();return req;
   };
   await deny(()=>replace(next),/gespeichert|abort/i);
  }finally{IDBObjectStore.prototype.put=put;}
  await check(store.revision,[eth,hd]);
  return store.revision;
 },{before:JSON.parse(backup(before)),draft:JSON.parse(backup(draft)),eth,hd,next,plan});
 await peer.evaluate(async rev=>{
  window.store=new s.PortfolioStorage();await store.initialize();same(store.revision,rev);
 },rev);
 const winner=await t.page.evaluate(async ({eth,next,hd,rev})=>{
  const link={...next},expectedLink={...eth};
  const change=()=>store.saveWalletLink(link,{confirmed:true,expectedRevision:rev,action:'replace',expectedLink});
  const writes=[change(),change()];
  link.address='changed';expectedLink.accountId='changed';
  const results=await Promise.allSettled(writes);
  same(results.map(r=>r.status),['fulfilled','rejected']);
  if(!/anderen Tab/.test(results[1].reason.message)||results[0].value.walletLinks)throw Error('Bad double tap');
  await check(rev+1,[next,hd]);
  return snapshot();
 },{eth,next,hd,rev});
 await assert.rejects(peer.evaluate(({eth,rev})=>store.saveWalletLink(null,{action:'disconnect',expectedLink:eth,
  confirmed:true,expectedRevision:rev}),{eth,rev}),/anderen Tab/);
 const files=await t.page.evaluate(async ({eth,hd,next,rev,winner})=>{
  same(await snapshot(),winner);
  const detach=expectedLink=>store.saveWalletLink(null,{action:'disconnect',expectedLink,
   confirmed:true,expectedRevision:store.revision});
  await deny(()=>detach(eth),/Bisherige/);
  await detach(hd);
  await check(rev+2,[next]);
  const seal=async links=>{
   const text=await a.encryptLinkedPortfolioBackup(db,{expectedRevision:store.revision});
   const payload=await a.openLinkedPortfolioBackup(text,password);
   same([payload.walletLinks,payload.linkCount,payload.walletLinksEmpty],[links,links.length,links.length?undefined:true]);
   same(payload.importUndo.proof,JSON.parse(await snapshot())[1][0].proof);
   for(const link of [eth,hd,next])if(text.includes(link.address)||
    !links.includes(link)&&JSON.stringify(payload).includes(link.address))throw Error('Retired address in backup');
   return text;
  };
  const one=await seal([next]);
  await detach(next);
  await check(rev+3,[]);
  await deny(()=>detach(next),/Bisherige/);
  const empty=await seal([]);
  await store.undoBooking('batch');
  const r=await a.readPortfolioRecord(db);
  same([r.walletLinks,r.revision,JSON.parse(r.raw).positions[0].quantityExact],[[],rev+4,'10']);
  await store.removeAll();
  const deleted=await a.readUnverifiedRecord(db);
  same([deleted.raw,deleted.schemaVersion,deleted.etfProtected,deleted.walletLinks.size],[null,3,true,0]);
  await deny(()=>oldReader.readPortfolioRecord(db),/Speicherrevision|Speicherstand|beschädigt/);
  return [one,empty];
 },{eth,hd,next,rev,winner});
 await t.page.context().close();
 for(const [index,text] of files.entries()){
  const fresh=await tab(true);
  fresh.disconnect();
  await fresh.page.evaluate(async ({text,links})=>{
   let store=new s.PortfolioStorage();
   await store.initialize({deferNew:true});
   const payload=await a.openLinkedPortfolioBackup(text,password);
   await a.restoreLinkedPortfolioBackup(store.db,{text,password,confirmedRestore:true,expectedRevision:null});
   store.close();
   store=new s.PortfolioStorage();
   await store.initialize();
   const current=await a.readPortfolioRecord(store.db);
   same([current.walletLinks,store.revision,JSON.parse(current.raw)],[links,1,payload.portfolio]);
   await store.undoBooking('batch');
   const r=await a.readPortfolioRecord(store.db);
   same([r.walletLinks,r.schemaVersion,r.etfProtected,r.revision,JSON.parse(r.raw)],
    [links,3,true,2,payload.importUndo.before]);
  },{text,links:index?[]:[next]});
  await fresh.page.context().close();
 }
 console.log('PASS replacement and disconnect CAS, abort, double tap, stale peer, W07/v10 CSV and proof bytes, SW664, clear, v2 one/empty fresh restore, reopen and financial Undo');
}

async function setupProofTests(){
 const {setup,walletLinks}=fixture();
 const page=await sourcePage('setup');
 await page.evaluate(async ({setup,walletLinks})=>{
  const key='booking-undo/setup',operation={kind:'import',count:0,id:'setup'};
  const commit=(expectedRevision,confirmedSetup)=>a.commitPortfolioRecord(db,{expectedRevision,confirmedSetup,
   confirmedActive:true,firstImport:true,csvImport:null,bookingOperation:operation,raw:setup,settings:m.defaultSettings()});
  const add=(expectedRevision,index=0)=>a.commitWalletLink(db,{expectedRevision,link:walletLinks[index],confirmed:true});
  const undo=(expectedRevision,confirmedLinkCount,operationId='setup')=>
   a.undoPortfolioBooking(db,{expectedRevision,operationId,confirmedLinkCount});
  const change=(expectedRevision,link,expectedLink=walletLinks[0])=>a.commitWalletLink(db,
   {expectedRevision,link,expectedLink,confirmed:true,action:link?'replace':'disconnect'});
  const replacement={...walletLinks[0],address:'0x'+'dc'.repeat(20)};
  const plain=expectedRevision=>a.readPlainPortfolioExport(db,{expectedRevision,format:'json'});
  const seal=expectedRevision=>a.encryptLinkedPortfolioBackup(db,{expectedRevision});
  const open=async revision=>a.openLinkedPortfolioBackup(await seal(revision),password);
  // A legacy setup remains locally reversible. No link or export may attest it.
  let r=await commit(null,false);
  same((await readUndo()).proof,undefined);
  await refuse(()=>add(1),/Wallet/);
  await plain(1);same((await readUndo()).proof,undefined);
  r=await undo(1);same(r.revision,2);
  r=await commit(2,true);
  const receipt=await readUndo();
  same([r.revision,receipt.proof.id,receipt.proof.count,receipt.proof.tracked],[3,'setup',0,false]);
  const projection=await plain(3);
  const legacy=await oldReader.readPortfolioBackupRecord(db);
  same(legacy.importUndo.raw,receipt.raw);same(legacy.importUndo.proof,undefined);
  const v1=c.createCompleteBackup(projection);
  same(oldBackup.unpackCompleteBackup(v1).data.importUndo,projection.importUndo);
  oldReader.validateBackupImportUndo(projection.importUndo);
  for(const damage of [u=>delete u.proof,u=>delete u.initialSetup,u=>u.proof.id='foreign',
    u=>u.proof.beforeDigest=u.proof.afterDigest,u=>u.raw=setup]){
   const bad=structuredClone(receipt);damage(bad);await inject(bad,key);
   for(const action of [()=>add(3),()=>plain(3),()=>a.readPortfolioBackupRecord(db),()=>undo(3)])
    await refuse(action);
   await inject(receipt,key);
  }
  r=await add(3);
  await refuse(()=>oldReader.readPortfolioBackupRecord(db),/Speicherrevision|Speicherstand|beschädigt/);
  same((await a.previewBookingUndo(db)).removedLinks,1);
  await refuse(()=>undo(4),/bestätigen/);
  r=await add(4,1);
  await refuse(()=>undo(4,1),/anderen Tab/);
  await refuse(()=>undo(5,1),/bestätigen/);
  same(await plain(5),projection);
  const inner=await open(5);
  same(inner.walletLinks,walletLinks);same(inner.importUndo.proof,receipt.proof);
  await checkDamage(inner,[p=>delete p.importUndo.proof,p=>p.importUndo.proof.id='other',
   p=>p.importUndo.before.providers=p.portfolio.providers,p=>p.importUndo.before.note=walletLinks[0].address],5);
  // Place another operation over the setup. Validate the older proof against
  // its own successor, even when it is not the portable top-level operation.
  const edited=JSON.parse(setup);edited.positions[0].name='Changed';
  r=await a.commitPortfolioRecord(db,{expectedRevision:5,raw:JSON.stringify(edited),settings:r.settings,
   bookingOperation:{kind:'edit',id:'later'}});
  const broken=structuredClone(receipt);broken.proof.afterDigest=broken.proof.beforeDigest;
  await inject(broken,key);
  for(const action of [()=>seal(6),()=>plain(6),()=>undo(6,0,'later'),()=>change(6,null),()=>change(6,replacement)])
   await refuse(action);
  await inject(receipt,key);
  r=await undo(6,0,'later');same(r.walletLinks,walletLinks);
  same((await open(7)).importUndo.proof,receipt.proof);
  const put=IDBObjectStore.prototype.put;
  try{
   IDBObjectStore.prototype.put=function(value,k){
    const req=put.call(this,value,k);if(k==='portfolio')this.transaction.abort();return req;
   };
   await refuse(()=>undo(7,2),/abgebrochen|abort/i);
  }finally{IDBObjectStore.prototype.put=put;}
  r=await undo(7,2);same([r.raw,r.walletLinks,r.schemaVersion,r.revision],[receipt.raw,[],3,8]);
  const empty=await open(8);
  same([empty.linkCount,empty.walletLinksEmpty,empty.importUndo],[0,true,undefined]);
  // Same economic transition in a protected empty store, different consent.
  // Restore must preserve both the ability and the inability to add a link.
  for(const confirmed of [false,true]){
   r=await commit(r.revision,confirmed);
   const original=await readUndo(),text=await seal(r.revision);
   const inner=await a.openLinkedPortfolioBackup(text,password);
   same([inner.walletLinksEmpty,inner.linkCount,inner.importUndo.proof],[true,0,original.proof]);
   const {proof,operation:op,before}=inner.importUndo;
   same(Object.hasOwn(proof,'initialSetup'),confirmed);
   same(proof.initialSetup,confirmed?true:undefined);
   same(proof.beforeDigest!==c.linkedFinancialDigest(before,op,false),confirmed);
   same(proof.afterDigest!==c.linkedFinancialDigest(inner.portfolio,op,false),confirmed);
   await checkDamage(inner,confirmed?[
    p=>delete p.importUndo.proof.initialSetup,
    p=>p.importUndo.proof.initialSetup=false,
    p=>p.importUndo.proof.beforeDigest=c.linkedFinancialDigest(before,op,false),
    p=>p.importUndo.proof.afterDigest=c.linkedFinancialDigest(inner.portfolio,op,false)
   ]:[p=>p.importUndo.proof.initialSetup=true],r.revision);
   const mismatch=structuredClone(original);
   if(confirmed)delete mismatch.initialSetup;
   else mismatch.initialSetup=true;
   await inject(mismatch,key);
   await refuse(()=>seal(r.revision));
   await inject(original,key);
   const attempt=async()=>{
    if(confirmed)r=await add(r.revision);
    else await refuse(()=>add(r.revision),/Wallet/);
   };
   await attempt();
   r=await a.restoreLinkedPortfolioBackup(db,{text,password,expectedRevision:r.revision,confirmedRestore:true});
   await attempt();
   const restored=await readUndo();
   same([restored.initialSetup,restored.proof,restored.raw],[original.initialSetup,proof,original.raw]);
   if(confirmed){
    const projected=await plain(r.revision);
    r=await add(r.revision,1);
    r=await change(r.revision,replacement);
    r=await change(r.revision,null,walletLinks[1]);
    same((await a.previewBookingUndo(db)).removedLinks,1);
    same(await readUndo(),restored);
    const file=await seal(r.revision);
    const current=await a.openLinkedPortfolioBackup(file,password);
    same([current.walletLinks,current.importUndo.proof],[[replacement],proof]);
    same(await plain(r.revision),projected);
    r=await a.restoreLinkedPortfolioBackup(db,{text:file,password,expectedRevision:r.revision,confirmedRestore:true});
    await refuse(()=>undo(r.revision,0),/bestätigen/);
   }
   r=await undo(r.revision,confirmed?1:0);
   same([r.raw,r.walletLinks],[receipt.raw,[]]);
  }
  // An ordinary edit can have a full predecessor without an import proof.
  // Do not make an address copy exportable by removing the link protecting it.
  const copy=JSON.parse(setup);
  copy.positions[0].name='id:'+JSON.stringify([walletLinks[0].address]).replace('ab','\\u0061b');
  r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:JSON.stringify(copy),settings:r.settings});
  r=await add(r.revision);
  await refuse(()=>change(r.revision,null),/mehrdeutig/);
  r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:setup,settings:r.settings,
   bookingOperation:{kind:'edit',id:'setup'}});
  const edit=await readUndo();
  await refuse(()=>change(r.revision,null),/mehrdeutig/);
  await refuse(()=>change(r.revision,replacement),/mehrdeutig/);
  await inject({...edit,raw:receipt.raw},key);
  await refuse(()=>change(r.revision,null),/Wallet/);
  await inject({...edit,raw:setup},key);
  r=await change(r.revision,null);
  same(r.walletLinks,[]);
  db.close();
 },{setup:backup(setup,{includeHistory:true}),walletLinks});
 await page.context().close();

 const t=await tab(),peer=await t.otherPage();
 const data=JSON.parse(backup(setup));
 const protectedData={...data,version:10,etfBaseVersion:7,etfPlan:null};
 const empty=await t.page.evaluate(async ({protectedData,walletLinks})=>{
  const model=m.blankModel();model.etfPlans=new Map();
  const raw=m.backup(model,{includeHistory:true});
  await a.commitPortfolioRecord(db,{expectedRevision:null,raw,settings:m.defaultSettings(),confirmedRestore:true,csvImport:null});
  await a.commitPortfolioRecord(db,{expectedRevision:1,confirmedActive:true,csvImport:null,confirmedSetup:true,
   raw:JSON.stringify(protectedData),settings:m.defaultSettings(),bookingOperation:{kind:'import',count:0,id:'v10'}});
  await a.commitWalletLink(db,{expectedRevision:2,link:walletLinks[0],confirmed:true});
  window.preview=await a.previewBookingUndo(db);
  same([preview.revision,preview.removedLinks],[3,1]);
  return raw;
 },{protectedData,walletLinks});
 const winner=await peer.evaluate(async link=>{
  await a.commitWalletLink(db,{expectedRevision:3,link,confirmed:true});
  window.snapshot=()=>new Promise(ok=>{
   const r=db.transaction('records').objectStore('records').getAll();
   r.onsuccess=()=>ok(JSON.stringify(r.result,(_,v)=>v instanceof Map?[...v]:v));
  });
  return snapshot();
 },walletLinks[1]);
 await assert.rejects(t.page.evaluate(()=>a.undoPortfolioBooking(db,{expectedRevision:preview.revision,
  operationId:preview.id,confirmedLinkCount:preview.removedLinks})),/anderen Tab/);
 assert.equal(await peer.evaluate(()=>snapshot()),winner);
 await peer.evaluate(async empty=>{
  const undone=await a.undoPortfolioBooking(db,{expectedRevision:4,operationId:'v10',confirmedLinkCount:2});
  same([undone.revision,undone.schemaVersion,undone.etfProtected,undone.raw,undone.walletLinks],[5,3,true,empty,[]]);
  await v.configureBackupPassword(password,password);
  const payload=await a.openLinkedPortfolioBackup(await a.encryptLinkedPortfolioBackup(db,{expectedRevision:5}),password);
  same([payload.portfolio.version,payload.portfolio.etfBaseVersion,payload.walletLinksEmpty],[10,3,true]);
 },empty);
 await t.page.context().close();
 console.log('PASS protected zero-link v2 before/after restore: ordinary Undo stays ordinary, confirmed setup stays confirmed, marker and both digest mismatches refused');
 console.log('PASS proven setup replace + disconnect, nested address copies and damaged predecessors refused, v2 restore + Undo, legacy refusal, abort, v10, stale tab, protected empty');
}

try{
 console.log('Chromium',browser.version());
 await bookingNoteTests();
 await walletChangeTests();
 await setupProofTests();
 await proofRoundTrip(sharedFixture(),'shared',6,true);
 console.log('PASS shared import relabeled edit refused with identical IDB, proof active until 24h boundary, no marker');
 console.log('PASS six-file shared count 6: historical price/quantity, absent batch, count 888, missing/changed proof refused on export/open/restore with identical IDB; ETF rebase, fresh rev1, restart, re-export, Undo rev2');
 const {base,before,draft,walletLinks}=fixture();
 for(const [kind,action] of [['edit','notes'],['delete','remove']]){
  const request={ids:[base.bookings.find(b=>b.type==='sell').id],action,reason:'synthetic review',
   ...(kind==='edit'?{changes:{notes:'synthetic edit'}}:{})};
  const {candidate}=prepareBookingChange(base,request,{expectedModel:JSON.stringify(base),confirmed:true});
  const page=await sourcePage(kind);
  await page.evaluate(async ({kind,raw,changed,link})=>{
   const start=await a.commitPortfolioRecord(db,{expectedRevision:null,raw,settings:m.defaultSettings()});
   const prior=await a.commitWalletLink(db,{expectedRevision:start.revision,link,confirmed:true});
   const current=await a.commitPortfolioRecord(db,{expectedRevision:prior.revision,raw:changed,
    bookingOperation:{id:kind,kind,count:1}});
   same(a.activeBookingUndo(current).kind,kind);
   same((await readUndo()).proof,undefined);
   same((await a.readPortfolioBackupRecord(db)).importUndo,undefined);
   const text=await a.encryptLinkedPortfolioBackup(db,{expectedRevision:current.revision});
   const inner=await a.openLinkedPortfolioBackup(text,password);
   same(inner.importUndo,undefined);
   same(inner.portfolio,JSON.parse(current.raw));
   same((await a.undoPortfolioBooking(db,{expectedRevision:current.revision,operationId:kind})).raw,prior.raw);
  },{kind,raw:backup(base),changed:backup(candidate),link:walletLinks[0]});
 }
 console.log('PASS genuine edit/delete without proof: ordinary and encrypted backup omit importUndo, local Undo exact');
 const portable=model=>JSON.parse(backup(model));
 await proofRoundTrip({before:portable(base),draft:portable(before),walletLinks},'w07',0,false);
 console.log('PASS W07 count 0 without batch, unchanged proof across plan save, fresh rev1, restart, re-export and Undo rev2');
 const empty=await proofRoundTrip({before:portable(base),draft:portable(before),walletLinks},'empty',0,false);
 console.log('PASS protected empty W07, ETF rebase, proof, fresh restore/re-export and exact Undo; tombstone, damaged map and stale revision refused');
 await proofRoundTrip({before:portable(before),draft:portable(draft),walletLinks},'legacy',1,true);
 console.log('PASS legacy local import: link/ETF do not issue proof, export refused, local Undo exact, no-Undo export allowed');
 const source=await sourcePage('batch'),target=await tab();
 const files=await source.evaluate(async ({before,draft,walletLinks,plan})=>{
  let r=await a.commitPortfolioRecord(db,{expectedRevision:null,raw:before,settings:{
   ...m.defaultSettings(),showSmall:false,alphaVantageKey:'synthetic-source-option'}});
  for(const link of walletLinks)r=await a.commitWalletLink(db,{expectedRevision:r.revision,link,confirmed:true});
  r=await a.commitETFPlan(db,{expectedRevision:r.revision,plan,confirmed:true});
  const model=m.safeImport(JSON.parse(draft));
  model.etfPlans=m.safeImport(JSON.parse(r.raw)).etfPlans;
  await a.stageCSVImport(db,r.revision,{id:'batch'});
  r=await a.commitPortfolioRecord(db,{expectedRevision:r.revision,raw:m.backup(model),trackImportBatch:true,
   csvImport:{id:'batch',state:'committed'},bookingOperation:{kind:'import',id:'batch',count:1}});
  const snap=await a.readPortfolioBackupRecord(db);
  const seal=preferences=>a.encryptLinkedPortfolioBackup(db,{expectedRevision:r.revision,preferences});
  const text=await seal(),withOptions=await seal({drive:{mode:'off',access_token:'synthetic-omitted'}});
  const inner=await a.openLinkedPortfolioBackup(text,password);
  same(inner.walletLinks,walletLinks);
  same(inner.portfolio,JSON.parse(r.raw));
  same(inner.importUndo.before,JSON.parse(snap.importUndo.raw));
  same([inner.portfolio.version,inner.portfolio.etfBaseVersion,inner.portfolio.observationBaseVersion,
   inner.portfolio.csvSourceState.batches[0].id,inner.portfolio.positions[0].quantityExact],[10,8,6,'batch','12']);
  if(inner.configuration||JSON.stringify(inner).includes('synthetic-source-option'))throw Error('Unexpected preferences');
  for(const data of [text,withOptions,r.raw,snap.importUndo.raw,JSON.stringify(snap),
   JSON.stringify(c.createCompleteBackup(m.safeImport(inner.portfolio))),m.backup(m.safeImport(inner.portfolio))]){
   if(walletLinks.some(link=>data.includes(link.address))||data.includes('walletLinks'))throw Error('Exposed wallet link');
  }
  const corrupt=structuredClone(inner);
  corrupt.importUndo.operation.id='wrong-batch';
  const mismatch=await v.encryptWithBackupPassword(JSON.stringify(corrupt));
  const duplicate=await v.encryptWithBackupPassword(JSON.stringify(inner).replace('"address":','"address":"ignored","address":'));
  const original=await a.readUnverifiedRecord(db);
  same((await readUndo()).proof,inner.importUndo.proof);
  const lost=structuredClone(inner.importUndo.before);
  lost.bookings=[];lost.journalEntries=[];
  Object.assign(lost.positions[0],{quantity:0,quantityExact:'0',costBasisEUR:null,costBasisExact:null,
   realizedPnLEUR:null,realizedPnLExact:null});
  const price=structuredClone(inner.importUndo.before);
  Object.assign(price.bookings.find(row=>row.type==='buy'),{unitPrice:40,amountEUR:440,amountExactEUR:'440'});
  const buy=price.journalEntries.find(row=>row.type==='buy');
  buy.postings.find(p=>p.role==='asset').amountBookEURExact='440';
  buy.postings.find(p=>p.role==='clearing').amountBookEURExact='-443';
  const prior=JSON.parse(m.backup(m.safeImport(price)));
  same([prior.positions[0].quantityExact,prior.positions[0].costBasisExact],['10','402.727272727272727273']);
  const mutations={
   lost:p=>p.importUndo.before=lost,
   price:p=>p.importUndo.before=prior,
   missingCosts:p=>Object.assign(p.importUndo.before.positions[0],
    {costBasisEUR:null,costBasisExact:null,realizedPnLEUR:null,realizedPnLExact:null}),
   identical:p=>p.importUndo.before=p.portfolio,
   unknown:p=>p.portfolio.csvSourceState.batches[0].bookings[0]='unknown',
   count:p=>p.importUndo.operation.count=888,
   proof:p=>p.portfolio.csvSourceState.batches[0].proof='0'.repeat(64),
   bindings:p=>p.portfolio.csvSourceState.batches[0].bindings=[],
  };
  await checkDamage(inner,Object.values(mutations),r.revision);
  await inject({...original,raw:original.raw.replace('{','{"version":9,')});
  let error;
  try{await seal();}catch(e){error=e;}
  if(!/mehrdeutig/.test(error?.message))throw Error('Ambiguous database exported');
  await inject(original);
  return {text,withOptions,inner,mismatch,duplicate};
 },{before:backup(before),draft:backup(draft),walletLinks,plan});
 assert.equal(JSON.parse(files.text).format,'foliolab-open-encrypted-v2');
 console.log('PASS lost history, changed price, missing costs, identical states, unknown booking, count, proof and bindings refused on export/open/restore with exact IDB state');
 console.log('PASS schema 3, ETH + BTC HD, v10/8/6 CSV, Undo, no connection data in economic outputs');
 await target.page.evaluate(async ({positive,empty})=>{
  const previous=await import('/positive/src/atomic-storage.js');
  same((await previous.openLinkedPortfolioBackup(positive,password)).linkCount,2);
  let refused=false;
  try{await previous.openLinkedPortfolioBackup(empty,password);}catch(e){refused=/mehrdeutig/.test(e.message);}
  if(!refused)throw Error('Previous v2 reader must reject the empty format');
  for(const version of ['sw664','kernel']){
   const vault=await import('/'+version+'/src/backup-vault.js');
   const complete=await import('/'+version+'/src/complete-backup.js');
   const model=await import('/'+version+'/src/model.js');
   for(const text of [positive,empty]){
    const payload=JSON.parse(await vault.decryptPasswordBackup(JSON.parse(text),password));
    for(const read of [()=>complete.unpackCompleteBackup(payload),()=>model.safeImport(payload,{migrate:true})]){
     let error;
     try{read();}catch(e){error=e;}
     if(!error)throw Error('Old reader accepted new payload');
    }
   }
  }
 },{positive:files.text,empty:empty.text});
 console.log('PASS SW664 and 442ecec refuse both v2 payloads, 0c34d70 reads positive and rejects protected empty');
 target.disconnect();
 await target.page.evaluate(async ({text,withOptions,inner,mismatch,duplicate})=>{
  if(await v.hasBackupPassword())throw Error('Expected clean target');
  const current=await a.commitPortfolioRecord(db,{expectedRevision:null,raw:m.backup(m.blankModel()),
   settings:{...m.defaultSettings(),alphaVantageKey:'synthetic-local-option'}});
  const options={text,password,expectedRevision:current.revision,confirmedRestore:true};
  const restore=patch=>a.restoreLinkedPortfolioBackup(db,{...options,...patch});
  const snapshot=()=>new Promise(resolve=>{
   const request=db.transaction('records').objectStore('records').getAll();
   request.onsuccess=()=>resolve(JSON.stringify(request.result,(_,v)=>v instanceof Map?[...v]:v));
  });
  const denied=async (patch,pattern)=>{
   const previous=await snapshot();
   let error;
   try{await restore(patch);}catch(e){error=e;}
   if(!pattern.test(error?.message))throw Error('Missing refusal: '+error);
   same(await snapshot(),previous);
  };
  await denied({confirmedRestore:false},/bestätigen/);
  await denied({confirmedRestore:1},/bestätigen/);
  await denied({expectedRevision:2},/anderen Tab/);
  await denied({password:password+'x'},/Passwort/);
  await denied({text:JSON.stringify(inner)},/Backupformat/);
  await denied({text:mismatch},/mehrdeutig/);
  await denied({text:duplicate},/mehrdeutig/);
  await denied({restoreSettings:true},/Einstellungen/);
  const broken=JSON.parse(text);
  broken.data=(broken.data[0]==='a'?'b':'a')+broken.data.slice(1);
  await denied({text:JSON.stringify(broken)},/beschädigt/);
  // Abort after the new Undo and primary record have both been queued.
  const real=IDBObjectStore.prototype.put;
  let aborted=false;
  try{
   IDBObjectStore.prototype.put=function(value,key){
    const req=real.call(this,value,key);
    if(key==='portfolio'){aborted=true;this.transaction.abort();}
    return req;
   };
   await denied({},/abgebrochen/);
  }finally{IDBObjectStore.prototype.put=real;}
  if(!aborted)throw Error('Missed real IDB abort');
  const preview=await a.openLinkedPortfolioBackup(text,password);
  preview.walletLinks.length=0;
  const restored=await restore({});
  same(restored.revision,2);
  same(restored.settings.alphaVantageKey,'synthetic-local-option');
  db.close();
  window.db=await a.openPortfolioDB();
  const raw=await a.readUnverifiedRecord(db);
  same(raw.revision,{sequence:2,linkCount:2});
  same([...raw.walletLinks.values()],inner.walletLinks);
  same(JSON.parse(raw.raw),inner.portfolio);
  const selective=b.previewImportBatchUndo(m.safeImport(JSON.parse(raw.raw)),'batch');
  if(!selective.draft)throw Error(selective.reason);
  same(selective.draft.positions[0].quantityExact,'10');
  const snap=await a.readPortfolioBackupRecord(db);
  same(JSON.parse(snap.importUndo.raw),inner.importUndo.before);
  for(const link of inner.walletLinks)if(JSON.stringify(snap).includes(link.address))throw Error('Connection in plain backup');
  await denied({},/anderen Tab/);
  const undone=await a.undoPortfolioBooking(db,{expectedRevision:2,operationId:'batch'});
  same(JSON.parse(undone.raw),inner.importUndo.before);
  same(undone.walletLinks,inner.walletLinks);
  same(JSON.parse(undone.raw).positions[0].quantityExact,'10');
  const configured=await restore({expectedRevision:3,text:withOptions,restoreSettings:true});
  same(configured.settings.alphaVantageKey,'synthetic-source-option');
  same(configured.walletLinks,inner.walletLinks);
  if(await v.hasBackupPassword()||localStorage.length)throw Error('Unexpected adoption or preferences write');
 },files);
 await pristineTests(files);
 assert.deepEqual(requests,[]);
 console.log('PASS independent IDB, CAS, confirmation, authenticated malformed files, tamper, password, abort, reload, full and selective Undo, optional settings, zero requests during restore');
}finally{await browser.close();}
