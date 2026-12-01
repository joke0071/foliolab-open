import {openPositionFilters} from './browser-disclosures.mjs';
import {manageList} from './browser-management-mode.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
mkdirSync('artifacts/gates',{recursive:true});
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.FLH03_08_BASE||'http://127.0.0.1:4173/';
const live=base.startsWith('https:'),useProxy=live&&Boolean(process.env.HTTPS_PROXY);
for(const engine of (process.env.FLH03_08_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(useProxy?['--ignore-certificate-errors']:[])]:[],...(useProxy?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}}:{})});
 const context=await browser.newContext({acceptDownloads:true,ignoreHTTPSErrors:live}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const record=()=>page.evaluate(async()=>{const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}});
 const button=action=>page.locator('[data-action="'+action+'"]');
 const cycle=()=>page.locator('#positionSelectFiltered').click();
 const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const axe=async()=>{await page.evaluate(async()=>{for(let i=0;i<3;i++){const animations=document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)&&a.playState==='running');if(!animations.length)break;await Promise.all(animations.map(a=>a.finished.catch(()=>{})));}await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js','utf8')); const r=await page.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}));if(r.violations.length)console.error(engine+': contrast CSS '+JSON.stringify(await page.evaluate(()=>['saveDialog','addWizard'].map(id=>{const e=document.getElementById(id),s=getComputedStyle(e);return {id,disabled:e.disabled,colour:s.color,bg:s.backgroundColor,opacity:s.opacity,dialog:document.getElementById('editDialog').open};}))));assert.deepEqual(r.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary,html:n.html,checks:n.any}))})),[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));};
 try{
  await page.goto(base);await ready();
  // Establish the app-created worker/controller on the untouched blank record,
  // before the large fixture can overlap registration, activation or reload.
  // An activated registration alone does not prove a controlled document.
  const swState=()=>page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return {controller:Boolean(navigator.serviceWorker.controller),script:navigator.serviceWorker.controller?.scriptURL??null,active:r?.active?.state??null,installing:r?.installing?.state??null,waiting:r?.waiting?.state??null};});
  const blankRecord=await record(),baseline={initial:await swState()};
  try{
   await page.evaluate(()=>{window.__positionWorkerActivated=false;void navigator.serviceWorker.ready.then(r=>{const check=()=>{window.__positionWorkerActivated=r.active?.state==='activated';};check();r.active?.addEventListener('statechange',check);});});
   await page.waitForFunction(()=>window.__positionWorkerActivated===true);
   baseline.activated=await swState();await page.reload();await ready();baseline.controlled=await swState();
   assert.equal(baseline.controlled.controller,true,'actual application controller before fixture seeding');
   assert.equal(baseline.controlled.script,new URL('sw.js',base).href);
   assert.deepEqual(await record(),blankRecord,'worker/controller acquisition preserves exact original blank record');
   baseline.result='PASS';
  }finally{baseline.final=await swState().catch(e=>({error:String(e)}));writeFileSync('artifacts/gates/'+engine+'-position-removal-sw-baseline.json',JSON.stringify(baseline,null,2));}
  await page.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'broker',name:'Synthetic broker'}));
   for(const id of ['a','b'])m.accounts.push(createAccount({id,providerId:'broker',name:'Depot '+id,type:'securities'},m));
   for(let i=0;i<401;i++)m.positions.push(createPosition({id:'p-'+i,providerId:'broker',accountId:i%2?'b':'a',name:(i%2?'Other ':'Wanted ')+i,isin:'IE00B4L5Y983',symbol:'SAME',kind:'etf',quantity:i===0?0:1,price:10},m));
   executeTransaction(m,{id:'retained-opening',type:'deliver_in',positionId:'p-0',date:'2023-01-01',quantity:'1',unitPrice:10});
   const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
  });
  await page.reload();await ready();
  // Establish the actual offline prerequisite BEFORE deliberate storage fault injections.
  // Readiness alone does not prove that this document has an active controller.
  await page.waitForFunction(async()=>{const registration=await navigator.serviceWorker.getRegistration();return registration?.active?.state==='activated';});
  await page.reload();await ready();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  console.log(engine+': UI fixture active worker/controller before quota/abort '+JSON.stringify(await page.evaluate(async()=>({controller:navigator.serviceWorker.controller?.scriptURL,active:(await navigator.serviceWorker.getRegistration())?.active?.state,caches:await caches.keys()}))));
  await page.locator('#sidebarNav [data-page=positions]').click();
  const before=await record();assert.equal(await page.locator('[data-position-select]').count(),0);
  for(const width of [320,360,390,412,430,768,1440]){
   await page.setViewportSize({width,height:900});
   const trigger=page.locator('#positionListHead [data-action="select-positions"]');
   await trigger.scrollIntoViewIfNeeded();assert.equal(await trigger.innerText(),'Verwalten');
   assert.equal(await page.locator('#positionSelectionTools button,#positionSelectionTools input').count(),0);
   assert.equal(await page.locator('[data-position-select]').count(),0);
   assert.ok(await trigger.evaluate(b=>{const r=b.getBoundingClientRect(),h=b.parentElement.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=h.left&&r.right<=h.right+1;}));
   assert.equal(await page.locator('.position-entry .detail-edit').count(),0,'normal mode hides editing');await trigger.focus();await page.keyboard.press('Enter');const card=page.locator('.position-entry').first(),edit=card.locator('.detail-edit');assert.equal(await edit.innerText(),'Bearbeiten');assert.ok(await card.locator('[data-position-select]').isVisible(),'checkbox and edit coexist');
   const bounds=await card.evaluate(e=>{const s=e.querySelector('.holding-expand summary').getBoundingClientRect(),b=e.querySelector('.detail-edit').getBoundingClientRect();return {separate:s.right<=b.left,sameRow:Math.abs(s.top-b.top)<=2,summaryHeight:s.height,buttonHeight:b.height,buttonWidth:b.width};});assert.ok(bounds.separate&&bounds.sameRow&&bounds.summaryHeight>=44&&bounds.buttonHeight>=44&&bounds.buttonWidth>=44,'independent details/edit targets: '+JSON.stringify(bounds));
   assert.equal(await card.locator('.holding-expand').evaluate(e=>e.open),false);await edit.click();assert.equal(await card.locator('.holding-expand').evaluate(e=>e.open),false,'editing does not expand details');assert.equal(await page.locator('#deletePosition').innerText(),'Position löschen');await page.keyboard.press('Escape');await page.locator('#editDialog').waitFor({state:'hidden'});assert.ok(await edit.evaluate(e=>e===document.activeElement));assert.deepEqual(await record(),before,'open/cancel editor is read-only');
   await axe();mkdirSync('artifacts/gates/selection-head',{recursive:true});await page.screenshot({path:'artifacts/gates/selection-head/positions-'+engine+'-'+width+'.png'});
   assert.equal(await page.locator('#positionListHead button').innerText(),'Fertig');assert.equal(await page.locator('#positionListHead button').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.position-row-actions button').count(),0);assert.ok(await page.locator('#positionSelectFiltered').isVisible());
   if(width<=700)assert.equal(await page.locator('#positionSelectionTools').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);
   await button('cancel-selection').click();assert.ok(await trigger.evaluate(b=>b===document.activeElement));
  }
  await manageList(page,'positions');const singleEdit=page.locator('.position-entry').first().locator('.detail-edit');await singleEdit.click();await page.locator('[name=name]').fill('SYNTHETIC unsaved position');page.once('dialog',d=>d.dismiss());await page.locator('#deletePosition').click();assert.equal(await page.locator('[name=name]').inputValue(),'SYNTHETIC unsaved position');page.once('dialog',d=>d.accept());await page.locator('#deletePosition').click();assert.equal(await page.locator('#positionRemovalItems').count(),1);assert.deepEqual(await record(),before,'single-position delete preview preserves canonical record');await page.keyboard.press('Escape');await page.locator('#editDialog').waitFor({state:'hidden'});assert.ok(await singleEdit.evaluate(e=>e===document.activeElement));
  assert.deepEqual(await record(),before,'header/keyboard selection cycles are transient');await page.setViewportSize({width:1440,height:850});
  await manageList(page,'positions');await openPositionFilters(page);await page.locator('#positionSearch').fill('Wanted');
  assert.equal(await page.locator('[data-position-select]').count(),100);
  await cycle();assert.match(await page.locator('#positionSelectionStatus').innerText(),/100 ausgewählt/);
  await page.locator('[data-position-select="p-0"]').uncheck();assert.equal(await page.locator('#positionSelectFiltered').evaluate(e=>e.indeterminate),true);
  await cycle();assert.match(await page.locator('#positionSelectionStatus').innerText(),/100 ausgewählt/);
  await cycle();assert.match(await page.locator('#positionSelectionStatus').innerText(),/201 ausgewählt/);
  await cycle();assert.match(await page.locator('#positionSelectionStatus').innerText(),/0 ausgewählt/);
  await cycle();await cycle();
  assert.match(await page.locator('#positionSelectionStatus').innerText(),/201 ausgewählt, davon 201/);
  await page.locator('#positionSearch').fill('Other');assert.match(await page.locator('#positionSelectionStatus').innerText(),/201 ausgewählt, davon 0.*201 ausgeblendet/);
  await button('preview-removal').click();assert.equal(await page.locator('#positionRemovalItems').evaluate(e=>e.open),false,'mass impact details start closed');assert.equal(await page.locator('#cancelDialog').evaluate(e=>e===document.activeElement),true);await page.locator('#positionRemovalItems>summary').click();assert.equal(await page.locator('#dialogFields li').count(),201);assert.match(await page.locator('#dialogFields').innerText(),/Wanted 400/);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#editDialog').evaluate(e=>e.open),false);
  assert.equal(await button('preview-removal').evaluate(e=>e===document.activeElement),true);
  assert.deepEqual(await record(),before,'selection and preview write nothing');
  await page.locator('#positionSearch').fill('no-match');assert.equal(await page.locator('#positionSelectFiltered').isDisabled(),true);
  await page.locator('#positionSearch').fill('');await cycle();await cycle();assert.match(await page.locator('#positionSelectionStatus').innerText(),/401 ausgewählt/);
  await cycle();assert.equal(await button('preview-removal').isDisabled(),true);
  await button('cancel-selection').click();assert.equal(await page.locator('[data-position-select]').count(),0);await button('select-positions').click();
  // Same security in two accounts remains independently selectable by position ID.
  await page.locator('#positionSearch').fill('Wanted 0');await page.locator('[data-position-select="p-0"]').check();
  await page.locator('#positionSearch').fill('Other 1');await page.locator('[data-position-select="p-1"]').check();await page.locator('#positionSearch').fill('');
  for(const width of [320,390,430,768,1024,1440]){
   console.log(engine+': selection/preview width '+width);await page.setViewportSize({width,height:560});await axe();assert.equal(await page.locator('#positionSelectionTools details').count(),0);if(engine==='chromium')await page.screenshot({path:'artifacts/gates/c6-selection-'+width+'.png'});assert.ok(await page.locator('.selection-master').evaluate(e=>e.getBoundingClientRect().width>=44));
   const card=await page.locator('.position-entry').first().evaluate(e=>{const body=e.querySelector('.holding-row').getBoundingClientRect(),symbol=e.querySelector('.holding-l>.selection-mark'),check=symbol.getBoundingClientRect(),name=e.querySelector('.holding-info').getBoundingClientRect();return {inside:check.left>=body.left-1&&check.right<=body.right+1&&check.top>=body.top-1&&check.bottom<=body.bottom+1,leftOfName:check.right<=name.left+1,width:check.width,height:check.height,checkboxes:e.querySelectorAll('[data-position-select]').length,symbolCheckbox:symbol.contains(e.querySelector('[data-position-select]')),rowIconButtons:e.querySelectorAll('.position-row-actions button').length};});assert.equal(card.inside,true,'selection target is inside the holding row');assert.equal(card.leftOfName,true,'the left symbol is the selection target');assert.ok(card.width>=44&&card.height>=44,'symbol checkbox retains44px target');assert.equal(card.checkboxes,1,'one checkbox per position');assert.equal(card.symbolCheckbox,true,'checkbox uses the existing left symbol');assert.equal(card.rowIconButtons,0,'no duplicate row-icon toolbar');const central=await page.locator('#positionListHead button,#positionSelectionTools button,#positionSelectionTools .selection-master').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));assert.ok(central.length>=4);assert.ok(central.every(r=>r.width>=44&&r.height>=44&&r.left>=0&&r.right<=width+1),'central management controls retain44px targets within viewport');assert.ok(central.every((r,i)=>central.slice(i+1).every(o=>r.right<=o.left||o.right<=r.left||r.bottom<=o.top||o.bottom<=r.top)),'central targets never overlap');
   await button('preview-removal').click();await axe();
   assert.match(await page.locator('#dialogFields').innerText(),/1 unverbundene Positionen löschbar, 1 gesperrt/);
   assert.equal(await page.locator('#saveDialog').evaluate(e=>e.classList.contains('primary')),false,'Destructive consent must never retain primary green styling');
   assert.equal(await page.locator('#saveDialog').evaluate(e=>getComputedStyle(e).transitionDuration),'0s','Destructive styling must be immediate, without a low-contrast color crossfade');
   const geometry=await page.locator('#editDialog').evaluate(d=>{const r=d.getBoundingClientRect();return [...d.querySelectorAll('.dialog-footer button')].map(b=>{const q=b.getBoundingClientRect();return {id:b.id,inside:q.left>=r.left&&q.right<=r.right&&q.top>=r.top&&q.bottom<=r.bottom};});});assert.ok(geometry.every(b=>b.inside),'Every cancel/confirm target must fit the actual dialog at '+width+': '+JSON.stringify(geometry));
   assert.equal(await page.locator('#positionPreviewBlocked>details').evaluate(e=>e.open),false);await page.locator('#positionPreviewBlocked>details>summary').click();assert.match(await page.locator('#dialogFields').innerText(),/Journalbuchungen/);await page.locator('#cancelDialog').click();
  }
  await button('preview-removal').click();
  const downloadPromise=page.waitForEvent('download');await page.locator('#removalBackup').click();const dl=await downloadPromise;
  const backup=JSON.parse(readFileSync(await dl.path(),'utf8'));assert.equal(backup.positions.length,401);assert.equal(backup.settings.alphaVantageKey,'');
  // Exercise the real readwrite transaction: quota before put AND abort after put.
  await page.evaluate(()=>{window.originalRemovalPut=IDBObjectStore.prototype.put;});
  await page.locator('[name=confirmRemoval]').check();
  for(const mode of ['quota','abort']){
   await page.evaluate(mode=>{IDBObjectStore.prototype.put=function(...args){
    if(mode==='quota')throw new DOMException('synthetic quota','QuotaExceededError');
    const request=window.originalRemovalPut.apply(this,args);this.transaction.abort();return request;
   };},mode);
   await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();
   assert.deepEqual(await record(),before,mode+' transaction failure retains exact committed data');
   await page.evaluate(()=>{IDBObjectStore.prototype.put=window.originalRemovalPut;});
  }
  page.once('dialog',d=>d.accept());await page.locator('#cancelDialog').click();
  await button('preview-removal').click();await page.locator('[name=confirmRemoval]').check();
  console.log(engine+': UI before-offline controller '+JSON.stringify(await page.evaluate(async()=>({controller:navigator.serviceWorker.controller?.scriptURL,active:(await navigator.serviceWorker.getRegistration())?.active?.state,caches:await caches.keys()}))));
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await context.setOffline(true);
  await page.evaluate(()=>{const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){document.getElementById('refreshAll').click();return original.apply(this,args);};window.finalRemovalPut=original;});
  await page.locator('#saveDialog').click();await page.waitForFunction(()=>!document.getElementById('editDialog').open);
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.finalRemovalPut;});assert.equal(await page.locator('#priceInfo').evaluate(e=>e.classList.contains('hidden')),true,'Refresh cannot start inside destructive commit');
  const after=await record(),m=JSON.parse(after.raw);assert.equal(after.revision,before.revision+1);
  assert.equal(m.positions.length,400);assert.ok(m.positions.some(p=>p.id==='p-0'));assert.ok(!m.positions.some(p=>p.id==='p-1'));
  assert.deepEqual(m.journalEntries,JSON.parse(before.raw).journalEntries);assert.deepEqual(m.bookings,JSON.parse(before.raw).bookings);assert.deepEqual(m.accounts,JSON.parse(before.raw).accounts);
  assert.equal(await page.locator('[data-position-select]').count(),0);assert.equal(await button('select-positions').evaluate(e=>e===document.activeElement),true);
  await page.reload();await ready();assert.deepEqual(await record(),after,'Confirmed delete survives reload');
  await page.locator('#sidebarNav [data-page=dashboard]').click();assert.match(await page.locator('#totalValue').innerText(),/4.000/);await context.setOffline(false);
  // Exact preimage + CAS refuse a preview after a genuine competing writer.
  await page.locator('#sidebarNav [data-page=positions]').click();await button('select-positions').click();
  await openPositionFilters(page);await page.locator('#positionSearch').fill('Other 3');await page.locator('[data-position-select="p-3"]').check();
  await button('preview-removal').click();await page.locator('[name=confirmRemoval]').check();
  const second=await context.newPage();await second.goto(base);await second.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await second.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();const m=await s.initialize();m.positions.find(p=>p.id==='p-4').notes='competing tab';await s.save(m);s.close();});
  const winner=await record();await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();
  assert.deepEqual(await record(),winner,'Stale destructive preview never overwrites competing writer');await second.close();
  page.once('dialog',d=>d.accept());await page.locator('#cancelDialog').click();
  // Real file input restores both the offered pre-delete backup and encrypted post-delete data.
  const password='synthetic-only-password';
  const encrypted=await page.evaluate(async raw=>{const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');const {createCompleteBackup}=await import('/src/complete-backup.js');await configureBackupPassword('synthetic-only-password','synthetic-only-password');return encryptWithBackupPassword(JSON.stringify(createCompleteBackup(JSON.parse(raw))));},after.raw);
  for(const [bytes,count,deleted] of [[JSON.stringify(backup),401,false],[encrypted,400,true]]){
   const rc=await browser.newContext({ignoreHTTPSErrors:live}),rp=await rc.newPage();
   try{await rp.goto(base);await rp.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
    rp.on('dialog',d=>d.accept(d.type()==='prompt'?password:undefined));
    await rp.locator('#backupFile').setInputFiles({name:'synthetic-removal.json',mimeType:'application/json',buffer:Buffer.from(bytes)});
    try{await rp.waitForFunction(()=>document.getElementById('toast').textContent.includes('Backup wiederhergestellt'));}catch(error){console.error(engine+': restore '+(deleted?'encrypted-post':'plain-pre')+' '+await rp.locator('#toast').innerText());throw error;}
    await rp.reload();await rp.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
    const restored=await rp.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();try{return await s.initialize();}finally{s.close();}});
    assert.equal(restored.positions.length,count);assert.equal(restored.positions.some(p=>p.id==='p-1'),!deleted);assert.deepEqual(restored.journalEntries,m.journalEntries);assert.deepEqual(restored.bookings,m.bookings);
   }finally{await rc.close();}
  }
  assert.deepEqual(errors,[]);console.log(engine+': FLH03-08 UI 201/401 full-filter/hidden/all/cancel/focus, 12 full axe scans at six widths/small heights, quota/actual transaction abort rollback, competing-tab CAS, plain pre-delete/encrypted post-delete UI restore and one revision OFFLINE delete/reload PASS');
 }finally{await context.close();await browser.close();}
}
