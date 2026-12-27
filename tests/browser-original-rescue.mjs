import {launchWalletBrowser} from './w05-browser.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOriginalRescue,readOriginalRescue} from '../src/original-rescue.js';

// One intercepted document provides Web Crypto and IndexedDB with no HTTP server.
// Embed the real modules as data URLs. Only their local import paths change.
const file=name=>new URL('../src/'+name,import.meta.url);
function moduleURL(name){
 const source=readFileSync(file(name),'utf8').replace(/from '\.\/([\w-]+\.js)'/g,
  (_,dependency)=>"from '"+moduleURL(dependency)+"'");
 return 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
}

const browser=await launchWalletBrowser();
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 const origin='http://127.0.0.1:4173/';
 const requests=[],logs=[];
 context.on('request',req=>requests.push(req.resourceType()));
 await context.route('**/*',route=>{
  if(route.request().url()===origin&&route.request().isNavigationRequest())
   return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic rescue</title>'});
  return route.abort();
 });
 const page=await context.newPage();
 page.on('console',message=>logs.push(message.type()));
 page.on('pageerror',()=>logs.push('error'));
 page.on('download',()=>logs.push('download'));
 // Firefox rejects even an intercepted initial navigation when already offline.
 await page.goto(origin);
 await context.setOffline(true);
 assert.equal(await page.evaluate(()=>navigator.onLine),false,'Rescue must start offline');
 const password='synthetic-rescue-only';
 const raw='\ufeff{"broken":"e\u0301|é\r\n\ud801|😀|\udfff\u0000SYNTHETIC-LOCAL-ACCESS';
 const input=await (await createOriginalRescue({source:'history',original:raw,password,confirmation:password})).text();
 const result=await page.evaluate(async({url,password,input,raw})=>{
  const {createOriginalRescue:create,readOriginalRescue:read,ORIGINAL_RESCUE_FORMAT:format}=await import(url);
  const marker='SYNTHETIC-LOCAL-ACCESS',address='SYNTHETIC-CONNECTION';
  const check=(ok,name)=>{if(!ok)throw Error(name)};
  const refused=async promise=>{
   try{await promise}
   catch(error){
    check(![password,marker,address].some(s=>error.message.includes(s)),'error disclosure');
    return;
   }
   throw Error('expected refusal');
  };
  check(isSecureContext&&!localStorage.length&&!(await indexedDB.databases()).length,'fresh context');
  check((await read(input,password)).original===raw,'Node to browser');
  const options={source:'history',original:raw,password,confirmation:password};
  const save=patch=>create({...options,...patch});
  const text=await (await save({})).text();
  check((await read(text,password)).original===raw,'opaque history');
  const local=await (await save({source:'damaged-local'})).text();
  const recovered=await read(local,password);
  check(recovered.source==='damaged-local'&&recovered.original===raw,'opaque damaged local');
  for(const confirmation of [password+'x',undefined,null,''])await refused(save({confirmation}));
  await refused(save({password:null,confirmation:null}));
  await refused(save({password:'short',confirmation:'short'}));
  const controller=new AbortController(),pending=save({signal:controller.signal});
  controller.abort();
  await refused(pending);
  await refused(read(text,password+'x'));
  await refused(read(text.replace(format,'foliolab-open-encrypted-v2'),password));
  const corrupt=JSON.parse(text);
  corrupt.sealed.data=(corrupt.sealed.data[0]==='A'?'B':'A')+corrupt.sealed.data.slice(1);
  await refused(read(JSON.stringify(corrupt),password));
  check(!(await indexedDB.databases()).length,'unexpected vault');

  // A separate synthetic sentinel also guards the pre-existing-vault case.
  const vaultName='foliolab-open-backup-password-v1';
  const vault=await new Promise((resolve,reject)=>{
   const open=indexedDB.open(vaultName,1);
   open.onupgradeneeded=()=>open.result.createObjectStore('vault');
   open.onsuccess=()=>resolve(open.result);
   open.onerror=()=>reject(open.error);
  });
  const sentinel=write=>new Promise((resolve,reject)=>{
   const tx=vault.transaction('vault',write?'readwrite':'readonly'),store=tx.objectStore('vault');
   const request=write?store.put('SYNTHETIC-UNCHANGED','active'):store.getAll();
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error);
  });
  await sentinel(true);
  const db=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('synthetic-rescue',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('records');
   open.onsuccess=()=>resolve(open.result);
   open.onerror=()=>reject(open.error);
  });
  const access=value=>new Promise((resolve,reject)=>{
   const tx=db.transaction('records',value?'readwrite':'readonly'),store=tx.objectStore('records');
   const request=value?store.put(value,'portfolio'):store.get('portfolio');
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=()=>reject(tx.error);
  });
  const link={positionId:'z',address},record={
   schemaVersion:3,revision:{sequence:42,linkCount:2},raw,settings:{apiKey:marker},
   walletLinks:new Map([['z',link],['a',{positionId:'a',address:marker}]]),
   more:new Set([link,12n,undefined]),date:new Date(42),data:new Uint8Array([0,127,255]).buffer,
   special:[,undefined,NaN,-0,Infinity],['__proto__']:{raw}
  };
  record.self=record;
  await access(record);
  const original=await access();
  function verify(value){
   check(value.schemaVersion===3&&value.revision.sequence===42&&value.revision.linkCount===2,'schema');
   check(value.raw===raw&&value.settings.apiKey===marker,'local credentials');
   check(value.walletLinks instanceof Map&&[...value.walletLinks.keys()].join()==='z,a','map');
   check(value.walletLinks.get('z').address===address&&value.walletLinks.get('a').address===marker,'links');
   check(value.more.has(value.walletLinks.get('z'))&&value.more.has(12n)&&value.more.has(undefined),'set');
   check(value.date.getTime()===42&&new Uint8Array(value.data).join()==='0,127,255','other IDB types');
   check(!(0 in value.special)&&1 in value.special&&Number.isNaN(value.special[2])&&
    Object.is(value.special[3],-0)&&value.special[4]===Infinity,'scalars');
   check(value.self===value&&Object.hasOwn(value,'__proto__')&&value.__proto__.raw===raw,'graph');
  }
  verify(original);
  const encrypted=await (await save({source:'damaged-idb',original})).text();
  for(const archive of [text,local,encrypted]){
   check(JSON.parse(archive).format===format,'identity');
   check(![marker,address,password,'walletLinks','apiKey'].some(item=>archive.includes(item)),'plaintext');
  }
  const out=await read(encrypted,password);
  check(out.source==='damaged-idb','source');
  verify(out.original);
  verify(original);
  await refused(save({source:'damaged-idb',original:{record,unsupported:new Blob([raw])}}));
  verify(await access());
  db.close();

  const overhead=new TextEncoder().encode(format+'\n'+JSON.stringify(['history',''])).length;
  const boundary='x'.repeat(4500000-16-overhead);
  const full=await (await save({original:boundary})).text();
  check(JSON.parse(full).sealed.data.length===6000000,'exact v1 boundary');
  await refused(save({original:boundary+'x'}));
  const names=(await indexedDB.databases()).map(row=>row.name);
  check(!localStorage.length&&names.length===2&&names.includes('synthetic-rescue')&&names.includes(vaultName),'unexpected storage');
  check(JSON.stringify(await sentinel(false))==='["SYNTHETIC-UNCHANGED"]','vault modified');
  vault.close();
  return encrypted;
 },{url:moduleURL('original-rescue.js'),password,input,raw});
 const {source,original}=await readOriginalRescue(result,password);
 assert.equal(source,'damaged-idb');
 assert.equal(original.raw,raw);
 assert.strictEqual(original.self,original);
 assert.ok(original.more.has(original.walletLinks.get('z')));
 assert.deepEqual(requests,['document']);
 assert.deepEqual(logs,[]);
 console.log('PASS',browser.browserType().name(),browser.version(),'offline, IDB, vault sentinel, UTF-16, two-way Node interop, v1 boundary, refusals, 1 mocked document, 0 network requests, 0 logs/downloads');
}finally{await browser.close()}
