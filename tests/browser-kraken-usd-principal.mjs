import {openCSVFromBookings,undoFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
/** Actual shared import, invented native USD reference and independent exact outcomes. */
import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {usdPrincipalFixture,usdReturnRows,usdAllocationRows} from './kraken-usd-principal-fixture.mjs';
import {waitForAppServiceWorker,browserGateDeadline} from './browser-gate-deadline.mjs';
const finish=browserGateDeadline('kraken-usd-principal'),base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',dir='artifacts/gates/kraken-usd-principal';mkdirSync(dir,{recursive:true});
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const executablePath=process.env[{chromium:'SHARED_CHROMIUM_EXECUTABLE',firefox:'SHARED_FIREFOX_EXECUTABLE',webkit:'SHARED_WEBKIT_EXECUTABLE'}[engine]];
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,...(executablePath?{executablePath}:{}),...(engine==='chromium'?{args:['--no-sandbox']}:{})}),context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage(),errors=[],f=usdPrincipalFixture();page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept(d.type()==='prompt'?'Synthetic USD principal 2026!':undefined));await context.addInitScript({content:readFileSync('node_modules/axe-core/axe.min.js','utf8')});
 const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const simulate=async()=>{await page.locator('[data-kraken=simulate]').click();await page.locator('[data-kraken=approve]').check();await page.locator('[data-shared=simulate]').click();await page.locator('[data-shared=status]').filter({hasText:/Gesamter Import geprüft|Alle gewählten Quellen bereits/}).waitFor();};
 const open=async()=>{
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await openCSVFromBookings(page);await selectCSVFormat(page,'shared');
  await page.locator('[data-shared=files]').setInputFiles([{name:'invented-kraken.csv',mimeType:'text/csv',buffer:Buffer.from(f.text)},{name:'invented-overlap.csv',mimeType:'text/csv',buffer:Buffer.from(f.text)}]);await page.locator('[data-shared=files-status]').filter({hasText:'Dateien erkannt'}).waitFor();
  await page.locator('[data-shared=kraken] details>summary').first().click();for(const [stream,id] of Object.entries(f.assignments))await page.locator('[data-kraken-binding="'+stream+'"]').selectOption(id);
  await page.locator('[data-kraken=opening]').check();await simulate();
 };
 const approve=async()=>{const download=page.waitForEvent('download');await page.locator('[data-shared=backup]').click();await download;await page.locator('[data-shared=approve]').check();assert.ok(await page.locator('#saveDialog').isEnabled());};
 const commit=async()=>{await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});};
 try{
  console.log('USD_STAGE',engine,'initial');await page.goto(base);await ready();await waitForAppServiceWorker(page);
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},f.m);await page.reload();await ready();const before=await read();
  // A manual FX text field cannot grant the source-qualified journal mode.
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await page.locator('#addBooking').click();
  await page.locator('#bookingPosition').selectOption('spot');await page.locator('#bookingType').selectOption('transfer');await page.locator('#bookingTarget').selectOption('earn');
  await page.locator('#editorForm [name=date]').fill('1999-02-03');await page.locator('#editorForm [name=quantity]').fill('1');await page.locator('#editorForm [name=fxRate]').fill('UNKNOWN');
  await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();assert.match(await page.locator('#dialogError').innerText(),/historischen Wechselkurs/);assert.deepEqual(await read(),before);await page.locator('#cancelDialog').click();
  await open();assert.deepEqual(await read(),before);await approve();await page.locator('[data-kraken=opening]').uncheck();assert.ok(await page.locator('#saveDialog').isDisabled());assert.ok(await page.locator('[data-shared=approve]').isDisabled());await page.locator('[data-kraken=opening]').check();await simulate();
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));assert.deepEqual(await page.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>v.id)),[]);}
  await page.setViewportSize({width:390,height:900});await page.locator('[data-shared=status]').scrollIntoViewIfNeeded();await page.locator('#editDialog').screenshot({path:dir+'/'+engine+'-shared-usd.png'});
  console.log('USD_STAGE',engine,'rollback');
  for(const failure of ['quota','post-put']){
   await approve();await page.evaluate(mode=>{window.usdOriginalPut??=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='records'&&args[1]==='portfolio'){if(mode==='quota')throw new DOMException('Synthetic quota','QuotaExceededError');const r=window.usdOriginalPut.apply(this,args);r.addEventListener('success',()=>this.transaction.abort(),{once:true});return r;}return window.usdOriginalPut.apply(this,args);};},failure);
   await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),before);await page.evaluate(()=>IDBObjectStore.prototype.put=window.usdOriginalPut);await simulate();
  }
  await approve();await commit();let saved=await read(),model=JSON.parse(saved.raw);assert.equal(saved.revision,before.revision+1);assert.deepEqual(model.positions.map(p=>p.quantityExact),['0','17.00000000000000001']);assert.equal(model.bookings.length,1);assert.equal(model.bookings[0].amountEUR,null);assert.equal(model.bookings[0].fxRate,null);assert.equal(model.externalCashFlows.length,0);assert.equal(model.snapshots.length,0);assert.deepEqual(model.journalEntries[0].postings.map(p=>p.amountBookEURExact),['UNKNOWN','UNKNOWN']);
  await undoFromBookings(page);await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();assert.equal((await read()).raw,before.raw);await open();await approve();await commit();saved=await read();model=JSON.parse(saved.raw);
  console.log('USD_STAGE',engine,'offline-replay');await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));await context.setOffline(true);await page.reload();await ready();const stable=await read();await open();assert.match(await page.locator('[data-shared=status]').innerText(),/bereits vorhanden/);assert.ok(await page.locator('#saveDialog').isDisabled());assert.deepEqual(await read(),stable);await page.locator('#cancelDialog').click();await context.setOffline(false);
  console.log('USD_STAGE',engine,'deallocation');
  const allocation=f.text;f.text=usdPrincipalFixture(usdReturnRows()).text;
  await open();await approve();await commit();await page.reload();await ready();
  const returned=await read(),after=JSON.parse(returned.raw);
  assert.deepEqual(after.positions.map(p=>p.quantityExact),['7.000000000000000005','10.000000000000000005']);
  assert.equal(after.bookings.length,2);assert.equal(after.externalCashFlows.length,0);
  assert.ok(after.bookings.every(b=>b.fxRate===null&&b.amountEUR===null));
  await open();assert.match(await page.locator('[data-shared=status]').innerText(),/bereits vorhanden/);
  assert.ok(await page.locator('#saveDialog').isDisabled());await page.locator('#cancelDialog').click();
  assert.deepEqual(await read(),returned);
  await undoFromBookings(page);await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  assert.equal((await read()).raw,stable.raw);f.text=allocation;
  console.log('USD_STAGE',engine,'encrypted-restore');const encrypted=await page.evaluate(async raw=>{const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');await configureBackupPassword('Synthetic USD principal 2026!','Synthetic USD principal 2026!');return encryptWithBackupPassword(raw);},stable.raw);
  const detached=JSON.parse(stable.raw);delete detached.bookings[0].importSource;
  const rejectedEncrypted=await page.evaluate(async raw=>{const {encryptWithBackupPassword}=await import('/src/backup-vault.js');return encryptWithBackupPassword(raw);},JSON.stringify(detached));
  const fresh=await browser.newContext(),rp=await fresh.newPage();try{
   rp.on('dialog',d=>d.accept(d.type()==='prompt'?'Synthetic USD principal 2026!':undefined));await rp.goto(base);await rp.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   const readFresh=()=>rp.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}}),freshBefore=await readFresh();
   await rp.locator('#backupFile').setInputFiles({name:'invented-detached-usd-v5.json',mimeType:'application/json',buffer:Buffer.from(rejectedEncrypted)});await rp.locator('#toast').filter({hasText:'USD-Hauptbetragsbuchung'}).waitFor();assert.deepEqual(await readFresh(),freshBefore);
   await rp.locator('#backupFile').setInputFiles({name:'invented-usd-v5.json',mimeType:'application/json',buffer:Buffer.from(encrypted)});await rp.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
   const restored=await rp.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();s.close();return m;});assert.equal(restored.version,5);assert.deepEqual(restored.journalEntries,model.journalEntries);assert.deepEqual(restored.bookings,model.bookings);assert.deepEqual(restored.positions.map(p=>p.quantityExact),model.positions.map(p=>p.quantityExact));assert.ok(restored.positions.every(p=>p.fxRateExact==='UNKNOWN'&&p.costBasisExact===null));
  }finally{await fresh.close();}
  console.log('USD_STAGE',engine,'explicit-allocation');
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},f.m);
  await page.reload();await ready();
  const clean=await read();
  f.text=usdPrincipalFixture(usdAllocationRows().reverse()).text;
  await open();assert.deepEqual(await read(),clean);await approve();await commit();
  await page.reload();await ready();
  const allocated=await read(),snapshot=JSON.parse(allocated.raw);
  assert.deepEqual(snapshot.positions.map(p=>p.quantityExact),['0','17.00000000000000001']);
  assert.equal(snapshot.bookings.length,1);assert.equal(snapshot.bookings[0].amountEUR,null);
  assert.equal(new Set(snapshot.journalEntries[0].evidenceIds).size,4);
  assert.equal(snapshot.externalCashFlows.length,0);
  await open();assert.match(await page.locator('[data-shared=status]').innerText(),/bereits vorhanden/);
  assert.ok(await page.locator('#saveDialog').isDisabled());await page.locator('#cancelDialog').click();
  assert.deepEqual(await read(),allocated);
  await undoFromBookings(page);await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  assert.equal((await read()).raw,clean.raw);f.text=allocation;
  console.log('USD_STAGE',engine,'real-second-tab-CAS');
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},f.m);await page.reload();await ready();await open();await approve();await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),save=PortfolioStorage.prototype.save;PortfolioStorage.prototype.save=function(m){return new Promise((resolve,reject)=>window.releaseUSD=()=>save.call(this,m).then(resolve,reject));};});await page.locator('#saveDialog').click();await page.waitForFunction(()=>Boolean(window.releaseUSD));
  const other=await context.newPage();try{await other.goto(base);await other.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));await other.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();});}finally{await other.close();}
  const concurrent=await read();await page.evaluate(()=>window.releaseUSD());await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),concurrent);await page.locator('#cancelDialog').click();await page.reload();await ready();
  console.log('USD_STAGE',engine,'documentary-withdrawal');
  const withdrawn=await page.evaluate(async ({text,assignments})=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{previewKrakenImport,confirmKrakenImport,previewKrakenWithdrawal,confirmKrakenWithdrawal}=await import('/src/kraken-import.js');const s=new PortfolioStorage(),m=await s.initialize(),options={openingConfirmed:true};const p=previewKrakenImport(m,[text],assignments,options),booked=confirmKrakenImport(m,[text],assignments,{...options,baseline:p.baseline,confirmed:true});const selected={...options,selectedGroups:[booked.bookings[0].importSource.fileId]},w=previewKrakenWithdrawal(booked,[text],assignments,selected),removed=confirmKrakenWithdrawal(booked,[text],assignments,{...selected,baseline:w.baseline,confirmed:true});await s.save(removed);s.close();return removed;},{text:f.text,assignments:f.assignments});assert.equal(withdrawn.bookings.length,0);assert.equal(withdrawn.journalEntries[0].type,'uh03-undo');assert.deepEqual(withdrawn.positions.map(p=>p.quantityExact),f.m.positions.map(p=>p.quantityExact));
  const liability=structuredClone(f.m);liability.positions[0].economicRole='borrowed';liability.positions[0].valuationMode='liability';
  const alias=structuredClone(f.m);alias.positions[0].valuationMode='excluded';alias.positions[0].representedByPositionId='earn';
  const contradiction=usdAllocationRows();contradiction[0].amountusd='500';
  for(const rejected of [{name:'allocation-conflict',model:f.m,text:usdPrincipalFixture(contradiction).text},
   {name:'incomplete',model:f.m,text:f.text.split('\n').slice(0,2).join('\n')},{name:'liability-role',model:liability,text:f.text},{name:'represented-role',model:alias,text:f.text}]){
   await page.reload();await ready();await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},rejected.model);await page.reload();await ready();const negativeBefore=await read();
   await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await openCSVFromBookings(page);await selectCSVFormat(page,'shared');await page.locator('[data-shared=files]').setInputFiles({name:rejected.name+'-invented-usd.csv',mimeType:'text/csv',buffer:Buffer.from(rejected.text)});await page.locator('[data-shared=files-status]').filter({hasText:'Dateien erkannt'}).waitFor();await page.locator('[data-shared=kraken] details>summary').first().click();for(const stream of await page.locator('[data-kraken-binding]').evaluateAll(es=>es.map(e=>e.dataset.krakenBinding)))await page.locator('[data-kraken-binding="'+stream+'"]').selectOption(f.assignments[stream]);await page.locator('[data-kraken=opening]').check();await page.locator('[data-kraken=simulate]').click();await page.locator('[data-kraken=status]').filter({hasText:'gesperrt'}).waitFor();assert.ok(await page.locator('[data-kraken=approve]').isDisabled());await page.locator('[data-shared=simulate]').click();await page.locator('[data-shared=status]').filter({hasText:'Keine Übernahme'}).waitFor();assert.ok(await page.locator('#saveDialog').isDisabled());await page.locator('#editorForm').dispatchEvent('submit');await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),negativeBefore);await page.locator('#cancelDialog').click();
  }
  assert.deepEqual(errors,[]);writeFileSync(dir+'/report-'+engine+'.json',JSON.stringify({engine,version:browser.version(),result:'PASS',base,checks:['explicit allocation, replay, Undo and contradictory USD rejection','manual UNKNOWN submission rejects with exact bytes/revision preserved','actual shared UI, exact complete USD reference and overlap','one CAS revision, exact Decimal100 native balances, UNKNOWN EUR journal and tax/basis','approval revocation and quota/post-put full rollback','actual Undo/recommit/offline/replay','encrypted v5 source-stripped restore rejects without canonical write; valid actual UI FreshRestore passes','real second-tab conflict at canonical save','documentary native rollback persisted','incomplete reference, liability and represented roles reject scripted submit with exact IDB bytes/revision','four widths/full Axe tags'],actualUserOpeningPermission:false},null,2));console.log('KRAKEN_USD_PRINCIPAL_PASS',engine);
 }finally{await context.close();await browser.close();}
}
finish();
