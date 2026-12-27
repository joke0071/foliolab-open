import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fixture,plan,password} from './w05-backup-fixture.mjs';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
import {backup} from '../src/model.js';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
 args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const origin='http://127.0.0.1:4173',requests=[];
async function tab(){
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>W05</title>'});
   if(/^\/src\/[a-zA-Z0-9_/-]+\.js$/.test(url.pathname))
    return route.fulfill({contentType:'text/javascript',path:resolve(url.pathname.slice(1))});
  }
  requests.push(url.href);
  return route.abort();
 });
 const page=await context.newPage();
 page.on('download',()=>requests.push('download'));
 await page.goto(origin);
 await page.evaluate(async()=>{
  window.a=await import('/src/atomic-storage.js');
  window.m=await import('/src/model.js');
  window.v=await import('/src/backup-vault.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  window.store=new PortfolioStorage();
  await store.initialize();
  window.db=store.db;
  window.same=(left,right)=>{
   const stringify=value=>JSON.stringify(value,(_,v)=>v instanceof Map?[...v]:v);
   if(stringify(left)!==stringify(right))throw Error('Different values');
  };
  window.records=()=>new Promise((resolve,reject)=>{
   const req=db.transaction('records').objectStore('records').getAll();
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
  });
  window.put=(key,value)=>new Promise((resolve,reject)=>{
   const tx=db.transaction('records','readwrite');
   tx.objectStore('records').put(value,key);
   tx.oncomplete=resolve;
   tx.onabort=()=>reject(tx.error);
  });
  window.refuse=async (fn,pattern)=>{
   const original=await records(),revision=store.revision;
   let failure,output;
   try{output=await fn();}catch(e){failure=e;}
   if(!failure||pattern&&!pattern.test(failure.message))throw Error('Expected refusal, got '+failure);
   same(output,undefined);
   same(await records(),original);
   same(store.revision,revision);
  };
 });
 return page;
}

async function historicalKeys({base,before,walletLinks}){
 const page=await tab();
 await page.evaluate(async ({base,before,links,receipt,session})=>{
  const {walletHoldingKey}=await import('/src/wallet-identity.js');
  const {acceptHistory}=await import('/src/wallet-history-state.js');
  const {confirmPurchaseEvidence,previewPurchaseEvidence}=await import('/src/purchase-evidence.js');
  const {validateLinkedPortfolio}=await import('/src/complete-backup.js');
  await store.save(m.safeImport(base));
  for(const link of links)await store.saveWalletLink(link,{confirmed:true,expectedRevision:store.revision});
  const stringify=JSON.stringify;
  let manifests=0;
  JSON.stringify=function(value,...args){
   if(Array.isArray(value)&&value[0]==='foliolab-bookings')manifests++;
   return stringify(value,...args);
  };
  for(const [chain,address] of [['btc','bc1'+'q'.repeat(38)],['evm','0x'+'cd'.repeat(20)],['btc-hd','xpub'+'B'.repeat(100)]]){
   const walletKey=walletHoldingKey(m.validateWallet({enabled:true,chain,address}));
   const history=acceptHistory(m.safeImport(base),{...session,walletKey});
   const saved=history.walletHistory.sessions[0],accountId=saved.events[0].accountId;
   const [match]=previewPurchaseEvidence(history,[receipt],saved,accountId);
   same(match.status,'exact');
   const prior=confirmPurchaseEvidence(history,{session:saved,accountId,receipts:match.receipts,
    receiptIds:[match.receipts[0].id],eventIds:[match.events[0].id],confirmed:true});
   same(prior.purchaseEvidence.decisions[0].walletKey,walletKey);
   // The ordinary serializer retains the purchase even without history.
   const purchase=m.safeImport(JSON.parse(m.backup(prior)));
   same(purchase.walletHistory,undefined);
   for(const scope of ['both','purchase-only','undo-only']){
    await store.save(scope==='both'?prior:scope==='purchase-only'?m.safeImport(base):purchase);
    const next=m.safeImport(before);
    if(scope!=='undo-only')next.purchaseEvidence=prior.purchaseEvidence;
    if(scope==='both')next.walletHistory=prior.walletHistory;
    await store.save(next,{bookingOperation:{kind:'import',id:'w07',count:0}});
    const [undo,current]=await records(),portfolio=JSON.parse(current.raw);
    same(undo.raw.includes(address),scope!=='purchase-only');
    same(current.raw.includes(address),scope!=='undo-only');
    if(links.length)validateLinkedPortfolio(portfolio,links,{version:1,before:JSON.parse(undo.raw),
     operation:current.bookingUndo.entries[0],proof:undo.proof});
    for(const format of ['json','migration','booking-csv'])await refuse(()=>store.readPlainExport(format),/Klartext-Export/);
    same(manifests,0);
    await store.undoBooking('w07');
    same((await a.readPortfolioRecord(db)).raw,undo.raw);
   }
  }
  JSON.stringify=stringify;
 },{base:JSON.parse(backup(base)),before:JSON.parse(backup(before)),links:walletLinks,
  receipt:{provider:'bittr',currency:'EUR',timestamp:NOW,txid:'a'.repeat(64),fiatEUR:'50',serviceFeeEUR:'1',
   grossBTC:'0.001',miningFeeBTC:'0',netBTC:'0.001'},
  session:{id:'synthetic',chain:'btc',acceptedAt:NOW,events:[event({...bitcoin,txid:'a'.repeat(64),
   locator:{kind:'vout',index:'0',subindex:'0'},quantityBaseUnits:'100000',finality:'confirmed'})],streams:[stream(bitcoin)]}});
 await page.context().close();
}
const bitcoin={network:'bitcoin',chainId:'mainnet',assetId:'bitcoin',contract:null,decimals:8};

try{
 console.log('Chromium',browser.version());
 const {base,before,draft,walletLinks}=fixture();
 for(const links of [[],walletLinks])await historicalKeys({base,before,walletLinks:links});
 console.log('PASS historical BTC, EVM and xpub in accepted purchases and isolated Undo, 0/2 links, no manifest or mutation');
 const source=await tab();
 const file=await source.evaluate(async ({before,draft,walletLinks,plan,password})=>{
  const model=m.safeImport(before);
  model.settings.alphaVantageKey='synthetic-option';
  await store.save(model);
  same((await store.readPlainExport()).positions,before.positions);
  const old=store.revision;
  for(const link of walletLinks)await store.saveWalletLink(link,{confirmed:true,expectedRevision:store.revision});
  await refuse(()=>a.readPlainPortfolioExport(db,{expectedRevision:old}),/geändert/);
  const linked=await store.saveETFPlan(plan,{confirmed:true,expectedRevision:store.revision});
  const after=m.safeImport(draft);
  after.etfPlans=linked.etfPlans;
  after.settings=linked.settings;
  await store.save(after,{trackImportBatch:true,bookingOperation:{kind:'import',id:'batch',count:1}});
  const original=await records(),revision=store.revision;
  const [undo,current]=original;
  same([current.schemaVersion,current.walletLinks.size,undo.id,undo.proof.tracked],[3,2,'batch',true]);
  const reads=[],get=IDBObjectStore.prototype.get;
  let data;
  try{
   IDBObjectStore.prototype.get=function(key){
    reads.push({key,tx:this.transaction});
    return get.call(this,key);
   };
   data=await store.readPlainExport();
  }finally{IDBObjectStore.prototype.get=get;}
  same(reads.map(r=>r.key),['portfolio','booking-undo/batch']);
  same(reads[0].tx===reads[1].tx&&reads[0].tx.mode==='readonly',true);
  const csv=await store.readPlainExport('booking-csv');
  if(!csv.includes('"manifest"'))throw Error('Missing CSV manifest');
  const json=JSON.stringify(data);
  for(const text of [json,csv])for(const value of [...walletLinks.map(link=>link.address),
   'walletLinks','etfProtected','beforeDigest','afterDigest','synthetic-option']){
   if(text.includes(value))throw Error('Private metadata escaped');
  }
  same(store.revision,revision);
  same(await records(),original);
  same(data.importUndo.operation,current.bookingUndo.entries[0]);
  same(data.etfPlan,plan);
  same(data.positions[0].quantityExact,'12');
  same(data.importUndo.before.positions[0].quantityExact,'10');
  const {snapshots,...stored}=JSON.parse(current.raw),{snapshots:oldSnapshots,...prior}=JSON.parse(undo.raw);
  same(data,{...stored,importUndo:{version:1,operation:current.bookingUndo.entries[0],before:prior}});
  await refuse(()=>store.save(m.safeImport(data),{plainRestore:true,confirmedRestore:true,csvImport:null,
   importUndo:data.importUndo}),/Wallet-Verbindungen/);
  const evm=walletLinks[0].address,hd=walletLinks[1].address;
  const mutate=(r,change)=>{
   const d=JSON.parse(r.raw);
   change(d);
   r.raw=JSON.stringify(d);
  };
  // Count actual manifest digest inputs, including any result thrown away.
  let manifests=0;
  const stringify=JSON.stringify;
  JSON.stringify=function(value,...args){
   if(Array.isArray(value)&&value[0]==='foliolab-bookings')manifests++;
   return stringify(value,...args);
  };
  await store.readPlainExport('booking-csv');
  same(manifests,1);
  for(const change of [
   (r,u)=>delete u.proof,(r,u)=>u.proof.afterDigest=u.proof.beforeDigest,(r,u)=>u.raw=r.raw,
   r=>r.bookingUndo.entries[0].kind='edit',r=>r.bookingUndo.revision++,
   r=>r.bookingUndo.entries[0].bookingId=evm,r=>r.settings.lastAccountId=hd,
   r=>mutate(r,d=>d.accounts[0].name=evm.toUpperCase()),
   (r,u)=>mutate(u,d=>d.positions[0].notes=hd),
   (r,u)=>mutate(u,d=>d.positions[0].notes='unrelated change'),
   r=>mutate(r,d=>d.walletHistory={schema:1,sessions:[],pending:[{id:'p',chain:'eth',walletKey:evm,
    provider:'test',filter:'test',updatedAt:'2026-01-01T00:00:00.000Z'}]}),
   (r,u)=>u.raw=u.raw.replace('{','{"version":3,'),
   r=>r.walletLinks.clear()
  ]){
   const [u,r]=structuredClone(original);
   change(r,u);
   await put('portfolio',r);
   await put('booking-undo/batch',u);
   for(const format of ['json','booking-csv'])await refuse(()=>store.readPlainExport(format));
  }
  JSON.stringify=stringify;
  same(manifests,1);
  await put('portfolio',current);
  await put('booking-undo/batch',undo);
  await v.configureBackupPassword(password,password);
  const sealed=await a.encryptLinkedPortfolioBackup(db,{expectedRevision:revision});
  const opened=await a.openLinkedPortfolioBackup(sealed,password);
  same(opened.walletLinks,walletLinks);
  same(opened.portfolio,JSON.parse(current.raw));
  same(opened.importUndo.proof,undo.proof);
  same(opened.importUndo.before,JSON.parse(undo.raw));
  same(await records(),original);
  const restored=await store.undoBooking('batch');
  same(restored.positions[0].quantityExact,'10');
  same((await a.readPortfolioRecord(db)).walletLinks,walletLinks);
  return data;
 },{before:JSON.parse(backup(before)),draft:JSON.parse(backup(draft)),walletLinks,plan,password});
 console.log('PASS one readonly IDB snapshot, revision, full linked proof and CSV, corruptions refused, restore guard, encrypted v2 open, original Undo');
 const target=await tab();
 const result=await target.evaluate(async data=>{
  await store.save(m.safeImport(data,{migrate:true}),{confirmedRestore:true,plainRestore:true,csvImport:null,importUndo:data.importUndo});
  const record=await a.readPortfolioRecord(db);
  same(record.schemaVersion,2);
  same(record.walletLinks,undefined);
  const exported=await store.readPlainExport();
  const undone=await store.undoBooking('batch');
  return {exported,before:JSON.parse(m.backup(undone,{omitRetiredTotals:true}))};
 },file);
 assert.deepEqual(result.exported,file);
 assert.deepEqual(result.before,file.importUndo.before);
 assert.deepEqual(requests,[]);
 console.log('PASS fresh unlinked v10 restore, re-export, exact Undo with W07 and journal, no downloads or external requests');
}finally{await browser.close();}
