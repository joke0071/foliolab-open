import assert from 'node:assert/strict';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {rewards} from './ap43-rd5-kraken-diagnosis-fixture.mjs';
import {six,bittr,csvFile} from './p0-multi-csv-fixture.mjs';
import {cashA,cashB} from './import-batch-undo-fixture.mjs';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';

const disk=page=>page.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{
  const store=db.transaction('records').objectStore('records');
  const get=request=>new Promise((resolve,reject)=>{
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  const [keys,values]=await Promise.all([get(store.getAllKeys()),get(store.getAll())]);
  return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
 }finally{db.close();}
});
const ready=page=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const closed=page=>page.locator('#editDialog').waitFor({state:'hidden'});
async function pick(page,files=six,trigger='#setupDialog [data-setup=csv]'){
 if(trigger==='#setupDialog [data-setup=csv]')await page.locator('#dashboardAddAsset').click();
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator(trigger).click()]);
 await chooser.setFiles(files);
}
async function preview(page){
 await pick(page);
 await page.locator('[data-csv-summary]').filter({hasText:'17 Buchungen neu'}).waitFor();
 await page.locator('[data-import-details]>summary').click();
}
async function layout(page,error){
 const checks=await page.evaluate(async error=>{
  const el=s=>document.querySelector('#editDialog '+s),body=el('#dialogFields');
  const rect=s=>el(s).getBoundingClientRect();
  const header=rect('.dialog-head'),footer=rect('.dialog-footer');
  body.scrollTop=body.scrollHeight;
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const bounds=rect('#dialogFields'),last=rect(error?'#dialogError':'[data-import-details] > details:last-child');
  const exposed=s=>{
   const r=rect(s);
   return el(s).contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  };
  return {
   contained:bounds.top>=header.bottom-1&&bounds.bottom<=footer.top+1&&header.top>=0&&footer.bottom<=innerHeight+1,
   stable:header.top===rect('.dialog-head').top&&footer.bottom===rect('.dialog-footer').bottom,
   controls:['#closeDialog','#cancelDialog','#saveDialog'].every(exposed),
   scroll:body.scrollTop>0&&last.bottom<=bounds.bottom+1&&last.top>=bounds.top-1,
   width:body.scrollWidth<=body.clientWidth+1,feedback:!error||exposed('#dialogError')&&rect('[data-import-details]').bottom<=last.top+1,
  };
 },error);
 assert.deepEqual(checks,{contained:true,stable:true,controls:true,scroll:true,width:true,feedback:true});
}

export async function settlements(p,show){
 const nav=tab=>p.locator('#mobileNav [data-page='+tab+']:visible,#sidebarNav [data-page='+tab+']:visible').click();
 const previous=await p.locator('#mobileNav [aria-current=page]').getAttribute('data-page');
 await nav('more');
 await p.locator('#sectionNav [data-section=moreAccounts]').click();
 await p.locator('#accountSettlements').setChecked(show);
 await nav(previous);
}

export async function firstCSV(browser,base){
 for(const [width,height,colorScheme] of [[360,800,'light'],[412,915,'dark']]){
  const context=await browser.newContext({viewport:{width,height},colorScheme,hasTouch:true});
  // Observe only. No controller initialization, fixture portfolio or backup probe.
  await context.addInitScript(()=>{
   const put=IDBObjectStore.prototype.put,transactions=new Set();
   window.csvTrace={keys:[],transactions:0,workers:0,terminated:0};
   IDBObjectStore.prototype.put=function(value,key){
    if(this.name==='records'){
     transactions.add(this.transaction);csvTrace.keys.push(key);csvTrace.transactions=transactions.size;
     const request=put.apply(this,arguments);
     if(window.abortCSV&&key==='portfolio')this.transaction.abort();
     return request;
    }
    return put.apply(this,arguments);
   };
   const BrowserWorker=Worker;
   window.Worker=class extends BrowserWorker{
    constructor(...args){super(...args);if(String(args[0]).includes('csv-intake-worker.js')){this.csv=true;csvTrace.workers++;
      this.addEventListener('message',event=>{if(window.holdCSV)event.stopImmediatePropagation();});}}
    terminate(){if(this.csv)csvTrace.terminated++;return super.terminate();}
   };
  });
  try{
   const p=await context.newPage();
   p.setDefaultTimeout(15000);
   await p.goto(base);await ready(p);await waitForAppServiceWorker(p);
   assert.equal(await p.locator('html').getAttribute('data-theme'),colorScheme);
   assert.deepEqual(await disk(p),{});
   assert.deepEqual(await p.evaluate(()=>csvTrace.keys),[]);
   assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-storage-mode')),null);
   for(const action of ['#cancelDialog','#closeDialog','Escape']){
    // Keep the real worker's results pending until the user closes the sheet.
    const prior=await p.evaluate(()=>{window.holdCSV=true;return csvTrace.workers;});
    await pick(p);
    await p.locator('#csvAnalysisStatus').filter({hasText:'lokal geprüft'}).waitFor();
    assert.deepEqual(await p.locator('#editDialog button:visible:not(#closeDialog)').allTextContents(),['Abbrechen']);
    if(action==='Escape')await p.keyboard.press('Escape');
    else await p.locator(action).click();
    await closed(p);
    await p.waitForFunction(expected=>csvTrace.terminated===expected,prior+1);
    await p.evaluate(()=>{window.holdCSV=false;});
    assert.equal(await p.locator('#csvReviewHeading').count(),0);
    assert.deepEqual(await disk(p),{});
   }
   const chain=Array.from({length:48},(_,i)=>({...rewards[0],txid:'SYN-'+i,refid:'SYN-'+i,
    time:'1999-02-03 11:12:'+String(i).padStart(2,'0'),amount:'1',fee:'0',balance:String(i+11)}));
   await pick(p,[bittr,csvFile('K.csv',krakenCSV(chain))]);
   await p.locator('[data-csv-summary]').filter({hasText:'1 offene Prüfgruppe · 48 offene Einzelbefunde'}).waitFor();
   await p.locator('[data-import-details]>summary').click();
   const issues=p.locator('[data-review-provider="Kraken"]');
   assert.equal(await issues.getAttribute('data-followups'),'47');
   await issues.locator('summary').click();
   await p.locator('[data-import-case]>summary').filter({hasText:'47 × Kraken'}).click();
   assert.equal(await p.locator('[data-import-case][open] li').count(),47);
   await layout(p,false);
   await p.locator('#cancelDialog').click();await closed(p);
   assert.deepEqual(await disk(p),{});
   await preview(p);await layout(p,false);
   assert.deepEqual(await disk(p),{});
   await p.evaluate(()=>{window.abortCSV=true;});
   await p.locator('#saveDialog').click();
   await p.locator('#dialogError').filter({hasText:'nicht gespeichert'}).waitFor();
   await layout(p,true);assert.deepEqual(await disk(p),{});
   assert.deepEqual(await p.evaluate(()=>csvTrace.keys.map(key=>key.split('/')[0])),['booking-undo','portfolio']);
   assert.equal(await p.evaluate(()=>csvTrace.transactions),1);
   await p.evaluate(()=>{window.abortCSV=false;});
   await p.locator('#saveDialog').click();await closed(p);
   const first=await disk(p),record=first.portfolio,model=JSON.parse(record.raw);
   assert.equal(record.revision,1);assert.equal(record.bookingUndo.revision,1);
   assert.equal(model.bookings.length,17);assert.equal(model.accounts.length,7);
   assert.deepEqual(model.providers.map(p=>p.name).sort(),['Bitpanda','Bittr','Flatex AT','Kraken','Ledger Live']);
   const snapshot=first['booking-undo/'+record.bookingUndo.entries[0].id];
   for(const field of ['accounts','providers','bookings','positions','journalEntries'])assert.deepEqual(JSON.parse(snapshot.raw)[field],[]);
   assert.equal(await p.evaluate(()=>csvTrace.transactions),2);
   await p.goto(new URL('?page=bookings',base).href);await ready(p);
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#openCSVImport').click()]);
   await chooser.setFiles([...six].reverse());
   await p.waitForFunction(()=>document.querySelector('#bookingImportResult').textContent.includes('0 Änderungen')||
    document.querySelector('[data-csv-summary]')?.textContent.includes('0 Buchungen neu'));
   if(await p.locator('#editDialog').isVisible()){
    assert.ok(await p.locator('#saveDialog').isHidden());await p.keyboard.press('Escape');await closed(p);
   }
   assert.deepEqual(await disk(p),first);assert.deepEqual(await p.evaluate(()=>csvTrace.keys),[]);
   await p.reload();await ready(p);await p.locator('#undoBookingAction').click();
   await p.locator('#undoBookingAction').waitFor({state:'hidden'});
   const undone=await disk(p);
   assert.deepEqual(Object.keys(undone),['portfolio']);assert.equal(undone.portfolio.revision,2);
   assert.deepEqual(JSON.parse(undone.portfolio.raw),JSON.parse(snapshot.raw));
   await p.goto(new URL('?page=more#moreData',base).href);await ready(p);
   p.once('dialog',d=>d.accept());await p.locator('#deleteAll').click();
   await p.locator('#toast').filter({hasText:'gelöscht'}).waitFor();
   await p.goto(base);await ready(p);const deleted=await disk(p);
   assert.equal(deleted.portfolio.revision,3);assert.equal(deleted.portfolio.raw,null);
   const stale=await context.newPage();
   await stale.goto(base);await ready(stale);await preview(stale);
   await preview(p);assert.deepEqual(await disk(p),deleted);
   await p.locator('#saveDialog').click();await closed(p);
   const saved=await disk(p);
   await stale.locator('#saveDialog').click();
   await stale.waitForFunction(()=>!document.querySelector('#editDialog').open||document.querySelector('#csvAnalysisStatus').textContent.includes('anderen Tab'));
   assert.deepEqual(await disk(stale),saved);
   assert.equal(saved.portfolio.revision,4);assert.equal(JSON.parse(saved.portfolio.raw).bookings.length,17);
   assert.deepEqual(JSON.parse(saved['booking-undo/'+saved.portfolio.bookingUndo.entries[0].id].raw).bookings,[]);
  }finally{await context.close();}
 }

 const context=await browser.newContext();
 try{
  const p=await context.newPage();await p.goto(base);await ready(p);
  const outcome=await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {createProvider}=await import('/src/model.js');
   const stores=[new PortfolioStorage(),new PortfolioStorage()];
   const drafts=await Promise.all(stores.map(s=>s.initialize({deferNew:true})));
   const results=await Promise.allSettled(stores.map((s,i)=>{
    drafts[i].providers.push(createProvider({name:'Synthetic '+i}));
    return s.save(drafts[i],{bookingOperation:{id:'race-'+i,kind:'import'},csvImport:null,trackImportBatch:true});
   }));
   const winner=results.findIndex(r=>r.status==='fulfilled');
   const later=new PortfolioStorage(),model=await later.initialize({deferNew:true});
   model.providers.push(createProvider({name:'Later write'}));
   await later.save(model);
   const [undo]=await Promise.allSettled([stores[winner].undoBooking('race-'+winner)]);
   for(const s of [...stores,later])s.close();
   return {results:results.map(r=>r.status).sort(),winner,undo:undo.reason?.message};
  });
  assert.deepEqual(outcome.results,['fulfilled','rejected']);assert.match(outcome.undo,/anderen Tab/);
  const state=await disk(p);
  assert.deepEqual(Object.keys(state),['portfolio']);assert.equal(state.portfolio.revision,2);
  assert.deepEqual(JSON.parse(state.portfolio.raw).providers.map(provider=>provider.name),['Synthetic '+outcome.winner,'Later write']);
  if(browser.browserType().name()==='webkit')await webkitSelectCSP(browser,p);
 }finally{await context.close();}
 await concurrentCSVUndo(browser,base);
 await undoLabelEvidence(browser,base);
}

// Keep the intentional violation out of every app context.
async function webkitSelectCSP(browser,app){
 const meta=await app.locator('meta[http-equiv="Content-Security-Policy"]').evaluate(el=>el.outerHTML);
 const page=await browser.newPage({serviceWorkers:'block'});
 try{
  await page.addInitScript(()=>{
   window.selectCSP=[];
   document.addEventListener('securitypolicyviolation',e=>{
    window.selectCSP.push([e.target.nodeName,e.effectiveDirective,e.disposition,e.isTrusted]);
   });
  });
  const body='<!doctype html>'+meta+'<select><option>One</option></select><div>Control</div>';
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body}));
  await page.goto(app.url());
  await page.locator('select').waitFor({state:'visible'});
  assert.deepEqual(await page.evaluate(()=>window.selectCSP),[]);
  await page.locator('div').evaluate(el=>el.setAttribute('style','display:none'));
  await page.waitForFunction(()=>window.selectCSP.length>0,null,{timeout:5000});
  assert.deepEqual(await page.evaluate(()=>window.selectCSP),[['DIV','style-src-attr','enforce',true]]);
  assert.ok(await page.locator('div').isVisible());
 }finally{await page.close();}
}

export async function undoLabelEvidence(browser,base){
 const context=await browser.newContext({viewport:{width:360,height:844},serviceWorkers:'block'});
 try{
  const p=await context.newPage();
  const open=async query=>{await p.goto(new URL(query,base).href);await ready(p);};
  const labels=[];
  const check=async before=>{
   const saved=await disk(p);
   await open('?page=bookings');
   await p.locator('#undoBookingAction').waitFor();
   await p.locator('#appStartup').waitFor({state:'hidden'});
   labels.push(await p.locator('#bookingUndoLabel').innerText());
   assert.deepEqual(await disk(p),saved);
   await p.locator('#undoBookingAction').click();
   await p.locator('#bookingUndo').waitFor({state:'hidden'});
   const after=await disk(p);
   assert.deepEqual(Object.keys(after),['portfolio']);
   assert.equal(after.portfolio.revision,saved.portfolio.revision+1);
   assert.equal(after.portfolio.raw,before);
  };
  await open('?page=bookings');
  await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {createProvider,createPosition}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const store=new PortfolioStorage(),m=await store.initialize();
   for(const id of ['A','B']){
    m.providers.push(createProvider({id,name:'Bank '+id,type:'bank'}));
    m.positions.push(createPosition({id,providerId:id,name:'EUR '+id,kind:'cash',quantity:0,price:1,currency:'EUR'},m));
   }
   executeTransaction(m,{id:'move',positionId:'A',type:'deposit',quantity:100,date:'2025-01-01'});
   await store.save(m);store.close();
  });
  const original=(await disk(p)).portfolio.raw;
  await open('?page=bookings');
  await p.locator('[data-booking-row-action=edit-direct][data-id=move]').click();
  await p.locator('#editDialog [name=positionId]').selectOption('B');
  await p.locator('#saveDialog').click();await closed(p);
  const balances=raw=>JSON.parse(raw).positions.map(x=>x.quantityExact);
  assert.deepEqual(balances(original),['100','0']);
  assert.deepEqual(balances((await disk(p)).portfolio.raw),['0','100']);
  await check(original);

  await pick(p,cashB,'#openCSVImport');
  await p.getByRole('button',{name:'Importieren',exact:true}).click();await closed(p);
  await open('?page=more#moreData');
  const {readFile}=await import('node:fs/promises');
  const [file]=await Promise.all([p.waitForEvent('download'),p.locator('#exportBackup').click()]);
  const backup=JSON.parse(await readFile(await file.path()));
  assert.equal(backup.csvSourceState.batches[0].count,1);
  for(const count of [7,1]){
   const data=structuredClone(backup);
   data.importUndo.operation.count=count;
   if(count===1){
    const cash=data.positions.find(x=>x.id!=='A'&&x.id!=='B');
    cash.providerId=data.accounts.find(a=>a.id===cash.accountId).providerId='B';
   }
   p.once('dialog',d=>d.accept());
   await p.locator('#backupFile').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
   await p.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
   await p.locator('#restoreProgress').waitFor({state:'hidden'});
   const saved=await disk(p),entry=saved.portfolio.bookingUndo.entries[0];
   assert.equal(entry.count,count);
   const restored=JSON.parse(saved.portfolio.raw);
   assert.equal(restored.bookings.length,2);
   if(count===1)assert.equal(restored.positions.find(x=>x.id!=='A'&&x.id!=='B').providerId,'B');
   await check(saved['booking-undo/'+entry.id].raw);
   assert.equal(JSON.parse((await disk(p)).portfolio.raw).bookings.length,1);
   await open('?page=more#moreData');
  }
  assert.deepEqual(labels.map(label=>label.split('\n').at(-1)),[
   'Buchung geändert','Import übernommen · Umfang nicht belegt','Import übernommen · 1 Buchung'
  ]);
 }finally{await context.close();}
}

export async function concurrentCSVUndo(browser,base){
 const context=await browser.newContext();
 const errors=[];
 const bookings=new URL('?page=bookings',base).href;
 context.on('weberror',error=>errors.push(error.error().message));
 const viewportReports=[];
 context.on('console',message=>{
  if(message.type()!=='error')return;
  // WebKit reports an unsupported viewport key as a rendering error without JS arguments.
  if(browser.browserType().name()==='webkit'&&message.page()&&!message.worker()&&!message.args().length&&
     message.text()==='Viewport argument key "interactive-widget" not recognized and ignored.'){
   viewportReports.push(message.page());
  }else errors.push(message.text());
 });
 await context.addInitScript(()=>document.addEventListener('securitypolicyviolation',event=>{
  console.error('CSV undo CSP: '+event.effectiveDirective);
 }));
 // Retain the first eight distinct native events across both tabs and reloads.
 const violations=new Map();
 await context.exposeBinding('__csvUndoViolation',(_,sample)=>{
  if(violations.size<8)violations.set(JSON.stringify(sample),sample);
 });
 await context.addInitScript(()=>{
  const safeURI=value=>{
   if(!value||/^(inline|eval|wasm-eval|data|blob)$/.test(value))return value||null;
   if(!value.startsWith(location.origin+'/'))return '[redacted]';
   const path=value.slice(location.origin.length).split(/[?#]/,1)[0];
   return /^\/(?:index\.html|sw\.js|src\/[\w/-]+\.js)?$/.test(path)?path:'[redacted]';
  };
  const seen=new Set();
  document.addEventListener('securitypolicyviolation',event=>{
   if(!event.isTrusted||seen.size>=8)return;
   const {sourceFile,lineNumber,columnNumber,target,effectiveDirective,disposition,blockedURI}=event;
   const sample={sourceFile:safeURI(sourceFile),lineNumber,columnNumber,targetTag:target.nodeName,
    targetId:/^[a-zA-Z][\w-]{0,47}$/.test(target.id||'')?target.id:null,
    effectiveDirective,disposition,blockedURI:safeURI(blockedURI)};
   const key=JSON.stringify(sample);
   if(seen.has(key))return;
   seen.add(key);
   window.__csvUndoViolation(sample).catch(()=>console.warn('CSV undo CSP sample unavailable'));
  });
 });
 const importFile=async(page,file)=>{
  await page.goto(bookings);await ready(page);
  await pick(page,file,'#openCSVImport');
  await page.getByRole('button',{name:'Importieren',exact:true}).click();await closed(page);
  await page.locator('#undoBookingAction').waitFor();
 };
 const checkUndo=async(page,operation,count)=>{
  const label=await page.locator('#bookingUndoLabel').innerText();
  const time=await page.evaluate(at=>new Date(at).toLocaleString('de-AT',{dateStyle:'short',timeStyle:'medium'}),operation.createdAt);
  assert.match(label,/Letzte Änderung/);
  assert.ok(label.includes(time));
  assert.ok(label.includes(count));
  assert.deepEqual(JSON.parse((await disk(page)).portfolio.raw).providers.map(p=>p.name),['Flatex AT']);
  assert.equal(await page.locator('#bookingUndoDetails').innerText(),count);
  assert.doesNotMatch(label,/Flatex AT/);
  assert.match(await page.locator('#bookingUndoHint').innerText(),/Backup.*gesamte Portfolio/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 };
 const undo=async page=>{
  await page.locator('#undoBookingAction').click();
  await page.locator('#toast:not(.toast-error)').filter({hasText:/^Buchungsänderung rückgängig gemacht\.$/}).waitFor();
 };
 try{
  const first=await context.newPage();
  await first.setViewportSize({width:390,height:844});
  await importFile(first,cashA);
  const {portfolio:before,...receipts}=await disk(first);
  await checkUndo(first,before.bookingUndo.entries[0],'2 Buchungen');
  assert.equal(before.revision,1);
  assert.deepEqual(JSON.parse(before.raw).bookings.map(b=>b.importSource.externalId).sort(),['A-IN','A-OUT']);
  assert.deepEqual(Object.keys(receipts),['booking-undo/'+before.bookingUndo.entries[0].id]);
  assert.equal(JSON.parse(before.raw).positions.find(p=>p.kind==='cash').quantityExact,'80');
  const second=await context.newPage();
  await importFile(second,cashB);
  const winner=await disk(second),model=JSON.parse(winner.portfolio.raw);
  assert.equal(winner.portfolio.revision,before.revision+1);
  const entries=winner.portfolio.bookingUndo.entries;
  await checkUndo(second,entries.at(-1),'1 Buchung');
  assert.equal(entries.length,2);
  assert.deepEqual(Object.keys(winner).sort(),['portfolio',...entries.map(e=>'booking-undo/'+e.id)].sort());
  for(const [key,value] of Object.entries(receipts))assert.deepEqual(winner[key],value);
  assert.deepEqual(model.bookings.map(b=>b.importSource.externalId).sort(),['A-IN','A-OUT','B-IN']);
  assert.equal(model.positions.find(p=>p.kind==='cash').quantityExact,'87');

  // The old A action must neither undo B nor consume either receipt.
  await first.locator('#undoBookingAction').click();
  await first.locator('#toast.toast-error').filter({hasText:/anderen Tab/}).waitFor();
  assert.match(await first.locator('#toast').innerText(),/Rücknahme gesperrt/);
  assert.deepEqual(await disk(first),winner);
  await first.reload();await ready(first);
  await first.locator('#undoBookingAction').waitFor();
  assert.deepEqual(await disk(first),winner);

  // Both tabs now offer B. Replaying its undo must leave A intact.
  await undo(second);
  const restored=await disk(second),{portfolio,...remaining}=restored;
  assert.equal(portfolio.revision,winner.portfolio.revision+1);
  assert.equal(portfolio.raw,before.raw);
  assert.deepEqual(portfolio.settings,before.settings);
  assert.deepEqual(portfolio.bookingUndo,{revision:portfolio.revision,entries:before.bookingUndo.entries});
  assert.deepEqual(remaining,receipts);
  await undo(first);
  assert.deepEqual(await disk(first),restored);
  await first.reload();await ready(first);
  await first.locator('#undoBookingAction').waitFor();
  await checkUndo(first,before.bookingUndo.entries[0],'2 Buchungen');
  assert.deepEqual(await disk(first),restored);
  if(viewportReports.length){
   console.warn('CSV undo WebKit unsupported interactive-widget: '+viewportReports.length);
   assert.deepEqual(viewportReports.map(p=>p===first?'A':p===second?'B':'?'),['A','B','A','A']);
  }
 }finally{await context.close();}
 if(errors.length||violations.size){
  const interactiveWidgetErrors=viewportReports.length;
  // Wrapping DOM methods would move the reported callsite into the test.
  for(const sample of violations.values()){
   if(!/^\/src\/[\w/-]+\.js$/.test(sample.sourceFile)||!sample.lineNumber)continue;
   try{
    const {readFile}=await import('node:fs/promises');
    const source=await readFile(new URL('..'+sample.sourceFile,import.meta.url),'utf8');
    const line=source.split('\n')[sample.lineNumber-1];
    sample.operationOnLine=line?.match(/\b(?:setAttribute|style\.\w+)\b/)?.[0]??null;
   }catch{/* Keep the native location even without local source. */}
  }
  console.error('CSV undo diagnostics '+JSON.stringify({interactiveWidgetErrors,violations:[...violations.values()]}));
 }
 assert.deepEqual(errors,[]);
 assert.equal(violations.size,0);
}

import {bitpandaCreditFile,bitpandaCreditRow,bitpandaDependentPurchase,independentWalletFile} from './p0-multi-csv-fixture.mjs';
export async function csvCashCoverage(browser,base){
 const ctx=await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});
 try{
  const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  await p.goto(base);await ready(p);
  const deposit={...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'};
  const files=[bitpandaCreditFile([deposit,{...bitpandaDependentPurchase,'Tax Fiat':'2'}]),bittr,independentWalletFile()];
  await pick(p,files);await p.locator('[data-cash-review]').waitFor();
  assert.deepEqual(await disk(p),{});
  await p.locator('#saveDialog').click();await closed(p);
  const first=await disk(p),saved=JSON.parse(first.portfolio.raw);
  assert.equal(first.portfolio.revision,1);
  assert.equal(saved.bookings.length,8);
  assert.equal(saved.positions.find(p=>p.cashOpenFrom).quantityExact,'200');
  const leak=/Kontostand offen|Kontoauszug prüfen|Verfügbarkeit nicht hinterlegt/;
  assert.doesNotMatch(await p.locator('body').innerText(),leak);
  assert.equal(await p.locator('#accountSettlements').isChecked(),false);
  await settlements(p,true);
  assert.match(await p.locator('#totalHint').textContent(),/Kontostand offen/);
  assert.doesNotMatch(await p.locator('#totalValue').textContent(),/200/);
  await p.goto(new URL('?page=positions',base).href);await ready(p);
  await p.locator('.position-entry').first().waitFor();
  assert.ok(await p.locator('#accountSettlements').isChecked());
  assert.equal(await p.locator('.position-entry').count(),2);
  await settlements(p,false);
  assert.equal(await p.locator('.position-entry').count(),1);
  assert.doesNotMatch(await p.locator('body').innerText(),leak);
  await p.reload();await ready(p);
  assert.equal(await p.locator('#accountSettlements').isChecked(),false);
  await settlements(p,true);
  await p.locator('#positionFilterPanel>summary').click();
  await p.selectOption('#positionArchiveFilter','all');
  assert.equal(await p.locator('.position-entry').count(),4);
  assert.equal(await p.locator('.position-entry .tag').filter({hasText:'Geschlossen'}).count(),2);
  await p.goto(new URL('?page=bookings',base).href);await ready(p);
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#openCSVImport').click()]);
  await chooser.setFiles(files.toReversed());
  await p.locator('[data-csv-summary]').filter({hasText:'0 Buchungen neu'}).waitFor();
  assert.ok(await p.locator('#saveDialog').isHidden());
  await p.locator('#cancelDialog').click();await closed(p);
  assert.deepEqual(await disk(p),first);
  await p.reload();await ready(p);await p.locator('#undoBookingAction').click();
  await p.locator('#undoBookingAction').waitFor({state:'hidden'});
  assert.equal(JSON.parse((await disk(p)).portfolio.raw).positions.length,0);
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
}

export async function mixedSettlementView(browser,base){
 const ctx=await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});
 try{
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  await p.goto(new URL('?page=positions',base).href);await ready(p);
  await p.locator('#addWizard').click();
  await p.locator('#wizardCategory').selectOption('cash');
  await p.locator('#wizardProviderName').fill('Synthetic Bank');
  await p.locator('#wizardAccountName').fill('Synthetic Reserve');
  await p.locator('#wizardQuantity').fill('43');
  await p.locator('#wizardNext').click();
  await p.locator('.wizard-success').waitFor();
  await p.locator('#wizardPortfolio').click();
  await p.goto(base);await ready(p);
  const initial=await disk(p);
  const deposit={...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'};
  const {depot,flatexCash}=await import('./p0-multi-csv-fixture.mjs');
  assert.ok(await p.locator('#onboarding').isHidden());
  await p.locator('#mobileNav [data-page=bookings]').click();
  await pick(p,[depot,flatexCash,bitpandaCreditFile([deposit,{...bitpandaDependentPurchase,'Tax Fiat':'2'}])],'#openCSVImport');

  await p.locator('[data-cash-review]').waitFor();
  await p.locator('#saveDialog').click();await closed(p);
  const saved=await disk(p);
  assert.equal(saved.portfolio.revision,initial.portfolio.revision+1);
  const before=JSON.parse(initial.portfolio.raw).positions[0];
  const m=JSON.parse(saved.portfolio.raw);
  assert.equal(m.positions.find(x=>x.id===before.id).quantityExact,'43');
  const hidden=m.positions.filter(x=>x.id!==before.id&&x.kind==='cash');
  assert.equal(hidden.length,2);
  await p.locator('#mobileNav [data-page=dashboard]').click();
  const visible=async(show)=>{
   await p.reload();await ready(p);
   assert.equal(await p.locator('#accountSettlements').isChecked(),show);
   assert.match(await p.locator('#totalValue').innerText(),show?/121,25/:/43,00/);
   assert.match(await p.locator('#totalHint').innerText(),/ohne Kurs/);
   assert.equal((await p.locator('#totalHint').innerText()).includes('Kontostand offen'),show);
   assert.match(await p.locator('#providerOverview').textContent(),/Synthetic Reserve/);
   for(const x of hidden)assert.equal(await p.locator('#providerOverview [data-position-id="'+x.id+'"]').count(),show?1:0);
   await p.locator('#mobileNav [data-page=positions]').click();
   assert.equal(await p.locator('#accountSettlements').isChecked(),show);
   assert.equal(await p.locator('.position-entry').count(),show?4:2);
   assert.equal(await p.locator('.position-entry[data-position-id="'+before.id+'"]').count(),1);
   await settlements(p,!show);
   await p.locator('#mobileNav [data-page=dashboard]').click();
   assert.deepEqual(await disk(p),saved);
  };
  await visible(false);await visible(true);
  assert.match(await p.locator('#totalValue').innerText(),/43,00/);
 }finally{await ctx.close();}
}
