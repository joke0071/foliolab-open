import {openCSVFromBookings,undoFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {reconciliationFixture} from './flatex-net-reconciliation-fixture.mjs';
import {waitForAppServiceWorker,browserGateDeadline} from './browser-gate-deadline.mjs';
import {migratePortfolio} from '../src/model.js';
const finish=browserGateDeadline('flatex-reconciliation'),base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',dir='artifacts/gates/flatex-reconciliation';mkdirSync(dir,{recursive:true});const report={base,engines:[]};
const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,...(engine==='chromium'?{args:['--no-sandbox'],...(process.env.SHARED_CHROMIUM_EXECUTABLE?{executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE}:{})}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:900}}),page=await ctx.newPage(),errors=[],external=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept(d.type()==='prompt'?'Synthetic reconciliation 2026!':undefined));await ctx.addInitScript({content:readFileSync('node_modules/axe-core/axe.min.js','utf8')});
 const ready=p=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const seed=async m=>{await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},m);await page.reload();await ready(page);};
 const simulate=async()=>{await page.locator('[data-shared=simulate]').click();await page.locator('[data-shared=status]').filter({hasText:/Gesamter Import geprüft|Alle gewählten Quellen bereits/}).waitFor().catch(async e=>{throw Error(e.message+' '+await page.locator('[data-shared=status]').innerText());});};
 const open=async f=>{
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await openCSVFromBookings(page);await selectCSVFormat(page,'shared');
  await page.locator('[data-shared=files]').setInputFiles(f.documents.map((d,i)=>({name:'synthetic-'+d.type+'-'+i+'.csv',mimeType:'text/csv',buffer:Buffer.from([d.columns.map(c=>quote(c.header)).join(';'),...d.rows.map(r=>r.fields.map(quote).join(';'))].join('\n'))})));
  await page.locator('[data-shared=files-status]').filter({hasText:'Dateien erkannt'}).waitFor();
  for(const e of await page.locator('[data-flatex-scope]').all()){const i=Number(await e.getAttribute('data-flatex-scope'));await page.locator('#flatexScope-'+i).fill(f.documents[i].sourceContext.scope);await page.locator('#flatexScopeConfirm-'+i).check();await e.click();}
  for(const c of await page.locator('[data-flatex-binding-account]').evaluateAll(es=>es.map(e=>({index:e.dataset.flatexBindingAccount,type:e.closest('fieldset').querySelector('legend').textContent})))){await page.locator('#flatexBindingAccount-'+c.index).selectOption(c.type.startsWith('Depot')?'d':'c');await page.locator('#flatexBindingConfirm-'+c.index).check();}
  await page.locator('[data-shared-flatex=mode]').selectOption('net-reconcile');await page.locator('[data-shared-flatex=all]').click();
  await page.locator('[data-reconcile-date=opening]').fill('1999-01-01');await page.locator('[data-reconcile-date=opening]').dispatchEvent('change');await page.locator('[data-reconcile-date=closing]').fill(f.options.observations.find(o=>o.role==='closing').date);await page.locator('[data-reconcile-date=closing]').dispatchEvent('change');
  for(const [i,o]of f.options.observations.entries())for(const field of ['quantityExact','priceExact','valueEURExact','sourceReference']){const e=page.locator('[data-reconcile-row="'+i+'"][data-reconcile-field="'+field+'"]');if(!await e.getAttribute('readonly').then(v=>v!==null))await e.fill(o[field]);}
  await page.locator('[data-reconcile-confirm]').check();await simulate();
 };
 const approve=async()=>{const download=page.waitForEvent('download');await page.locator('[data-shared=backup]').click();await download;await page.locator('[data-shared=approve]').check();};
 const commit=async()=>{await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});};
 try{
  await page.goto(base);await ready(page);await waitForAppServiceWorker(page);ctx.on('request',r=>{if(!r.url().startsWith('blob:')&&new URL(r.url()).origin!==new URL(base).origin)external.push(r.url());});
  for(const context of [false,true]){
   const f=reconciliationFixture({context,earlier:context});
   // Before booking, this old portfolio total is unbound. The dated opening
   // and closing observations remain the independent evidence for a new import.
   assert.equal(f.model.snapshots.length,1);
   f.model=migratePortfolio(f.model).model;
   f.options.observations=f.options.observations.filter(o=>o.role!=='reference');
   assert.deepEqual(f.model.snapshots,[]);
   await seed(f.model);const before=await read();await open(f);assert.deepEqual(await read(),before);
   await approve();const source=page.locator('[data-reconcile-row="0"][data-reconcile-field=sourceReference]');await source.fill('Changed synthetic source');assert.ok(await page.locator('#saveDialog').isDisabled());assert.ok(await page.locator('[data-reconcile-confirm]').isChecked()===false);await source.fill(f.options.observations[0].sourceReference);await page.locator('[data-reconcile-confirm]').check();await simulate();
   for(const width of [320,360,390,412,430]){await page.setViewportSize({width,height:900});assert.ok(await page.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));assert.deepEqual(await page.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>v.id)),[]);}await page.setViewportSize({width:390,height:900});await page.locator('[data-shared=status]').scrollIntoViewIfNeeded();await page.screenshot({path:dir+'/'+engine+'-'+(context?'13':'12')+'-390.png'});
   for(const mode of ['quota','post-put']){await approve();await page.evaluate(mode=>{window.reconcilePut??=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='records'&&args[1]==='portfolio'){if(mode==='quota')throw new DOMException('Synthetic quota','QuotaExceededError');const r=window.reconcilePut.apply(this,args);r.addEventListener('success',()=>this.transaction.abort(),{once:true});return r;}return window.reconcilePut.apply(this,args);};},mode);await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),before);await page.evaluate(()=>IDBObjectStore.prototype.put=window.reconcilePut);await simulate();}
   await approve();await commit();const stable=await read(),m=JSON.parse(stable.raw);assert.equal(stable.revision,before.revision+1);for(const b of f.model.bookings)assert.deepEqual(m.bookings.find(n=>n.id===b.id),b);for(const j of f.model.journalEntries)assert.deepEqual(m.journalEntries.find(n=>n.id===j.id),j);assert.deepEqual(m.snapshots,f.model.snapshots);for(const [id,[quantity]]of Object.entries(f.expected))assert.equal(m.positions.find(p=>p.id===id).quantityExact,quantity);assert.ok(m.bookings.some(b=>b.netReconciliation));
   await undoFromBookings(page);await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();assert.equal((await read()).raw,before.raw);await open(f);await approve();await commit();
   await ctx.setOffline(true);await page.reload();await ready(page);const offline=await read();await open(f);assert.match(await page.locator('[data-shared=status]').innerText(),/bereits vorhanden/);assert.ok(await page.locator('#saveDialog').isDisabled());assert.deepEqual(await read(),offline);await page.locator('#cancelDialog').click();await ctx.setOffline(false);
   const envelope=await page.evaluate(async raw=>{const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');await configureBackupPassword('Synthetic reconciliation 2026!','Synthetic reconciliation 2026!','Synthetic reconciliation 2026!');return encryptWithBackupPassword(raw);},offline.raw);
   const rc=await browser.newContext(),rp=await rc.newPage();try{rp.on('dialog',d=>d.accept(d.type()==='prompt'?'Synthetic reconciliation 2026!':undefined));await rp.goto(base);await ready(rp);await rp.locator('#backupFile').setInputFiles({name:'synthetic-reconciliation.json',mimeType:'application/json',buffer:Buffer.from(envelope)});await rp.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();const restored=await rp.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();s.close();return m;});assert.deepEqual(restored.bookings,JSON.parse(offline.raw).bookings);assert.deepEqual(restored.snapshots,f.model.snapshots);}finally{await rc.close();}
   // Pause at the actual existing CAS boundary and let a real peer tab win.
   await seed(f.model);await open(f);await approve();await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),save=PortfolioStorage.prototype.save;PortfolioStorage.prototype.save=function(m){return new Promise((resolve,reject)=>window.releaseReconcile=()=>save.call(this,m).then(resolve,reject));};});await page.locator('#saveDialog').click();await page.waitForFunction(()=>Boolean(window.releaseReconcile));const peer=await ctx.newPage();await peer.goto(base);await ready(peer);await peer.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();});await peer.close();const concurrent=await read();await page.evaluate(()=>window.releaseReconcile());await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),concurrent);await page.reload();await ready(page);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);report.engines.push({engine,version:browser.version(),result:'PASS',checks:['both dialects, later and earlier dated reconciliation','unchanged old bookings/journals/openings/references; independent integer balances','consent reset, one CAS, quota/post-put, actual peer tab','exact full Undo, offline repeat, encrypted fresh-profile restore','five mobile widths/Axe, no financial-provider requests']});
  writeFileSync(dir+'/report-'+engine+'.json',JSON.stringify(report.engines.at(-1),null,2));
  console.log(engine+': dated reconciliation full UI PASS');
 }finally{await ctx.close();await browser.close();}
}
report.result='PASS';writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));finish();
