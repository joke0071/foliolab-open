import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {ledgerCSV,ledgerModel,ledgerEvidence,txid} from './ledger-live-fixture.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';
import {createPosition} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {validateHistorySession} from '../src/wallet-history-state.js';
const base=process.env.UH02_BASE||process.env.BASE_URL||'http://127.0.0.1:4173/';
const csv='Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp,IBAN\nEUR,500,9,0.025,0.0002,0.0248,'+txid+',2025-01-01 12:00:00Z,PRIVATE-IBAN';
const csvFile=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
const files=[csvFile('bittr.csv',csv),csvFile('ledger.csv',ledgerCSV())];
const nextTxid='c'.repeat(64),nextDate='2025-01-02T12:00:00.000Z';
const nextFiles=[csvFile('bittr-next.csv',csv.replace(txid,nextTxid).replace('2025-01-01 12:00:00Z',nextDate)),
 csvFile('ledger-next.csv',ledgerCSV([{'Operation Hash':nextTxid,'Operation Date':nextDate}]))];
function portfolioFixture(){
 const model=ledgerEvidence(ledgerModel()),session=model.walletHistory.sessions[0];
 const second={...session.events[0],id:undefined,txid:nextTxid,timestamp:nextDate,observedAt:nextDate};
 model.walletHistory.sessions[0]=validateHistorySession({...session,acceptedAt:nextDate,events:[...session.events,second]});
 Object.assign(model.positions[0],{quantity:0.0496,quantityExact:'0.0496'});
 model.positions.push(createPosition({id:'existing-lot',providerId:'p',accountId:'own',name:'Synthetic existing lot',kind:'etf',quantity:'2',price:'70',costBasisExact:'120'},model));
 model.openingPositions.push({positionId:'existing-lot',quantityExact:'2',costBasisExact:'120',realizedPnLExact:null,source:'observed-opening',asOf:null});
 model.settings.autoRefresh=false;
 delete model.purchaseEvidence;
 return model;
}
async function delayBittrRead(input,{fail=false}={}){
 // Gate only the native read of the synthetic Bittr file and wait for the real change handler to finish.
 await input.evaluate((input,fail)=>{
  const read=File.prototype.text,change=input.onchange;
  const {promise:gate,resolve:release}=Promise.withResolvers();
  let finished;
  File.prototype.text=function(){
   if(this.name!=='bittr.csv')return read.call(this);
   File.prototype.text=read;
   return read.call(this).then(async text=>{
    await gate;
    if(fail)throw new DOMException('synthetic read failure','NotReadableError');
    return text;
   });
  };
  input.onchange=function(event){
   input.onchange=change;
   finished=change.call(this,event);
  };
  window.finishBittrRead=async()=>{release();await finished;delete window.finishBittrRead;};
 },fail);
}
for(const name of (process.env.HISTORY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[name]).launch({headless:true,timeout:20000});
 try{
  const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(20000);
  await context.route(url=>url.origin!==new URL(base).origin,route=>route.abort());
  await context.route('**/__uh02-fixture.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="de"><title>Synthetic UH02 fixture</title><body></body></html>'}));
  await context.route('**/__uh02-axe.js',async route=>route.fulfill({contentType:'text/javascript',body:await fs.readFile('node_modules/axe-core/axe.min.js','utf8')}));
  await context.route('**/tests/ledger-live-fixture.mjs',async route=>route.fulfill({contentType:'text/javascript',body:await fs.readFile(new URL('./ledger-live-fixture.mjs',import.meta.url),'utf8')}));
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'__uh02-fixture.html');
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);},portfolioFixture());
  const read=()=>page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{readPortfolioRecord}=await import('/src/atomic-storage.js');const s=new PortfolioStorage(),m=await s.initialize();return {model:m,revision:(await readPortfolioRecord(s.db)).revision};});
  const original=await read();
  await page.goto(base+'?page=bookings');await page.locator('#addBooking').waitFor();
  await openCSVFromBookings(page);
  await selectCSVFormat(page,'preview');await page.locator('#csvFile').setInputFiles(files);
  const d=page.locator('#walletHistoryDialog');await d.waitFor({state:'visible'});await d.locator('[data-unified="status"]').filter({hasText:'lokal geprüft'}).waitFor();
  const input=d.locator('[data-unified="files"]:enabled'),status=d.locator('[data-unified="status"]'),preview=d.locator('[data-unified="preview"]');
  const discard=d.locator('[data-unified="discard"]'),checked=status.filter({hasText:'lokal geprüft'});
  assert.deepEqual(await read(),original,'preview must not write even a revision');
  assert.ok(!(await d.innerText()).includes('PRIVATE-IBAN'));
  const accept=d.locator('[data-unified="accept"]');assert.equal(await accept.isDisabled(),true);
  await input.setInputFiles([csvFile('partial.csv',csv.replace('0.025,0.0002,0.0248','0.0125,0.0001,0.0124'))]);
  await preview.getByText(/Nettomenge aller Bittr-Belege/).waitFor();
  await d.locator('[data-unified="funding"]').check();
  assert.ok(await accept.isDisabled());
  assert.deepEqual(await read(),original);
  await input.setInputFiles(files);
  await preview.getByText(/Neuer Kauf/).waitFor();
  await d.locator('[data-unified="funding"]').check();await accept.click();
  await d.locator('[data-unified="status"]').filter({hasText:'atomar gespeichert'}).waitFor();
  const saved=await read();assert.equal(saved.revision,original.revision+1);assert.equal(saved.model.bookings.length,1);assert.equal(saved.model.bookings[0].feeEUR,9);assert.equal(saved.model.bookings[0].amountExactEUR,'491');assert.equal(saved.model.externalCashFlows[0].amountExactEUR,'500');assert.deepEqual(saved.model.positions,original.model.positions);
  for(const width of [320,360,390,412,430,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await d.evaluate(e=>e.scrollWidth>e.clientWidth+1),false,'overflow '+width);}
  await page.addScriptTag({url:base+'__uh02-axe.js'});assert.deepEqual(await page.evaluate(async()=> (await axe.run(document.querySelector('#walletHistoryDialog'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>v.id)),[]);
  await page.setViewportSize({width:390,height:900});await fs.mkdir('artifacts/gates/unified-bitcoin',{recursive:true});await d.screenshot({path:'artifacts/gates/unified-bitcoin/'+name+'-390.png'});
  await d.locator('[data-history="close"]').click();await page.goto(base+'?page=bookings');await openCSVFromBookings(page);await selectCSVFormat(page,'preview');await page.locator('#csvFile').setInputFiles(files);await d.locator('[data-unified="status"]').filter({hasText:'lokal geprüft'}).waitFor();
  await discard.click();await input.setInputFiles(files);await checked.waitFor();
  await d.locator('[data-unified="funding"]').check();await accept.click();await status.filter({hasText:'atomar gespeichert'}).waitFor();
  assert.equal((await read()).model.bookings.length,1);assert.equal((await read()).model.externalCashFlows.length,1);
  const restored=await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{backup,safeImport}=await import('/src/model.js'),{createCompleteBackup,unpackCompleteBackup}=await import('/src/complete-backup.js'),{encryptBackup,decryptBackup}=await import('/src/crypto-backup.js');const s=new PortfolioStorage(),m=await s.initialize(),full=createCompleteBackup(JSON.parse(backup(m)),null,m.walletHistory),r=safeImport(unpackCompleteBackup(JSON.parse(await decryptBackup(JSON.parse(await encryptBackup(JSON.stringify(full),'synthetic-passphrase')),'synthetic-passphrase'))).data);await s.save(r);return r;});assert.equal(restored.bookings.length,1);
  await d.locator('[data-history="close"]').click();await page.goto(base+'?page=bookings');await openCSVFromBookings(page);await selectCSVFormat(page,'preview');await page.locator('#csvFile').setInputFiles(files);await d.locator('[data-unified="status"]').filter({hasText:'lokal geprüft'}).waitFor();
  const beforeUndo=await read();
  assert.deepEqual(beforeUndo.model.journalEntries.at(-1).postings.map(p=>[p.role,p.amountBookEURExact,p.quantityDeltaExact]),[['asset','491',null],['fee','9',null],['external-clearing','-500',null]]);
  const source=JSON.parse(beforeUndo.model.bookings[0].importSource.sourcePayload);
  assert.deepEqual(source.facts.receipts,beforeUndo.model.purchaseEvidence.receipts.map(r=>r.id));
  assert.deepEqual(source.ledgerRefs,beforeUndo.model.purchaseEvidence.bitcoinLedger.map(r=>r.id));
  assert.deepEqual(source.facts.events,beforeUndo.model.purchaseEvidence.bitcoinLedger[0].events);
  // Persisted modules work offline; stale/Quota failures below use a fresh isolated IDB store.
  await discard.click();
  await context.setOffline(true);await input.setInputFiles(files);await checked.waitFor();await context.setOffline(false);
  await preview.locator('details summary').first().click();
  await delayBittrRead(input);
  await input.setInputFiles(files);
  await status.filter({hasText:'Importdateien werden lokal geprüft'}).waitFor();
  await d.locator('[data-unified-undo]').click();
  await status.filter({hasText:'Kaufbuchung zurückgenommen'}).waitFor();
  const undone=await read();
  const tombstone=undone.model.journalEntries.at(-1);
  assert.equal(undone.model.bookings.length,0);assert.equal(undone.model.externalCashFlows.length,0);assert.equal(tombstone.type,'uh02-undo');
  assert.equal(tombstone.id,beforeUndo.model.bookings[0].id);
  assert.deepEqual(tombstone.postings.map(p=>[p.role,p.amountBookEURExact,p.quantityDeltaExact]),[['documentation','0',null]]);
  assert.equal(undone.revision,beforeUndo.revision+1);
  assert.deepEqual(undone.model,{
   ...original.model,version:beforeUndo.model.version,purchaseEvidence:beforeUndo.model.purchaseEvidence,
   settings:beforeUndo.model.settings, // The earlier backup restore resets preferences to their defaults.
   journalEntries:[...original.model.journalEntries,tombstone],
  });
  const fifoBefore=replayJournalQuantities(original.model,{includeCosts:true});
  assert.deepEqual(fifoBefore.costs.get('existing-lot').lots.map(lot=>[lot.quantityExact,lot.costBasisExact]),[['2','120']]);
  assert.deepEqual(replayJournalQuantities(undone.model,{includeCosts:true}),fifoBefore);
  const undoPreview=await preview.innerHTML();
  await page.evaluate(()=>window.finishBittrRead());
  assert.match(await status.innerText(),/Kaufbuchung zurückgenommen/,'late CSV replaced the undo confirmation');
  assert.equal(await preview.innerHTML(),undoPreview,'late CSV restored a discarded preview');
  assert.equal(await accept.isDisabled(),true);
  assert.deepEqual(await read(),undone,'late CSV must not change the model or revision');
  await input.setInputFiles(files);await checked.waitFor();assert.ok((await preview.innerText()).includes('Wiederimport gesperrt'));
  await d.locator('[data-unified="funding"]').check();await accept.click();await status.filter({hasText:'atomar gespeichert'}).waitFor();
  assert.deepEqual(await read(),undone,'reimport of the removed purchase must not book or write again');

  await delayBittrRead(input,{fail:true});
  await input.setInputFiles(files);await status.filter({hasText:'Importdateien werden lokal geprüft'}).waitFor();
  await discard.click();await status.filter({hasText:'Vorschau verworfen'}).waitFor();
  assert.equal(await status.evaluate(el=>el.classList.contains('lab-loading')),false);
  assert.deepEqual(await read(),undone,'discard must not write');
  await input.setInputFiles(nextFiles);await checked.waitFor();
  await preview.locator('summary').filter({hasText:'Neuer Kauf'}).waitFor();
  const nextPreview=await preview.innerHTML();
  await page.evaluate(()=>window.finishBittrRead());
  assert.match(await status.innerText(),/lokal geprüft/,'late read failure replaced the new status');
  assert.equal(await preview.innerHTML(),nextPreview,'late read failure cleared the new preview');
  assert.deepEqual(await read(),undone,'the new preview is read-only');
  await d.locator('[data-unified="funding"]').check();await accept.click();await status.filter({hasText:'atomar gespeichert'}).waitFor();
  const next=await read();
  assert.equal(next.revision,undone.revision+1);
  assert.equal(next.model.bookings.length,1);assert.notEqual(next.model.bookings[0].id,tombstone.id);
  assert.equal(next.model.bookings[0].feeEUR,9);assert.equal(next.model.bookings[0].amountExactEUR,'491');
  assert.deepEqual(next.model.externalCashFlows.map(flow=>flow.amountExactEUR),['500']);
  assert.deepEqual(next.model.journalEntries.slice(0,-1),undone.model.journalEntries);
  assert.deepEqual(next.model.positions,original.model.positions);
  const failures=await page.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{ledgerModel,ledgerEvidence}=await import('/tests/ledger-live-fixture.mjs'),{previewUnifiedBitcoin,confirmUnifiedBitcoin}=await import('/src/unified-bitcoin.js');
   const a=new PortfolioStorage(),b=new PortfolioStorage();await a.initialize();const m=ledgerEvidence(ledgerModel());await a.save(m);await b.initialize();const beforeQuota=JSON.stringify(await a.reload());const i={receipts:m.purchaseEvidence.receipts,operations:[]},p=previewUnifiedBitcoin(m,i,'wallet'),draft=confirmUnifiedBitcoin(m,i,'wallet',{baseline:p.baseline,confirmed:true,externalFunding:true});
   const put=IDBObjectStore.prototype.put;let quota=false;IDBObjectStore.prototype.put=function(){throw new DOMException('synthetic quota','QuotaExceededError');};try{await a.save(draft);}catch(e){quota=e.name==='QuotaExceededError';}finally{IDBObjectStore.prototype.put=put;}const unchanged=JSON.stringify(await a.reload())===beforeQuota;
   await a.save(draft);let stale=false;try{await b.save(draft);}catch(e){stale=/anderen Tab/.test(e.message);}return {quota,unchanged,stale,count:(await a.reload()).bookings.length};
  });assert.deepEqual(failures,{quota:true,unchanged:true,stale:true,count:1});assert.deepEqual(errors,[]);
  await context.close();
  const offlineContext=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'allow'}),offlinePage=await offlineContext.newPage();offlinePage.setDefaultTimeout(20000);
  await offlinePage.goto(base+'?page=bookings');await offlinePage.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await offlinePage.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await offlinePage.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const store=new PortfolioStorage();await store.initialize();await store.save(m);},saved.model);
  await offlinePage.reload();await offlinePage.locator('#bookingList').filter({hasText:'Bittr'}).waitFor();await offlineContext.setOffline(true);await offlinePage.reload();
  await offlinePage.locator('#bookingList').filter({hasText:'Bittr'}).waitFor();
  const offlineState=await offlinePage.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const m=await new PortfolioStorage().initialize();return {version:m.version,bookings:m.bookings.length,flows:m.externalCashFlows.length,scope:m.walletHistory.sessions[0].walletScopeDigest,ledger:m.purchaseEvidence.bitcoinLedger.length};});
  assert.deepEqual(offlineState,{version:5,bookings:1,flows:1,scope:saved.model.walletHistory.sessions[0].walletScopeDigest,ledger:1});await offlineContext.close();
  console.log('UH02 '+name+': actual shared CSV entry, single CAS commit, no quantity double effect, reload/reimport, source proof, seven widths/axe, offline, encrypted restore, undo/tombstone with late CSV and complete financial state, discard, new purchase, quota rollback, stale CAS and actual offline PWA reload of protected v5 data PASS');
 }finally{await browser.close();}
}
