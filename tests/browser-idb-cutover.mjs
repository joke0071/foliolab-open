import {legacyContext} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await legacyContext(browser,{viewport:{width:390,height:850},acceptDownloads:true});
const page=await context.newPage();
try{
 await page.goto('http://127.0.0.1:4173/');
 // Existing legacy data plus locally configured credentials.
 await page.evaluate(async()=>{
  const {blankModel,createProvider,persist}=await import('/src/model.js');
  const model=blankModel();model.providers.push(createProvider({name:'Legacy Bank',type:'bank'}));
  model.settings.alphaVantageKey='SYNTHETIC_LOCAL_SECRET_FOR_TEST';
  model.settings.autoRefresh=false;
  persist(model);
 });
 await page.reload();
 const oldRaw=await page.evaluate(()=>localStorage.getItem('foliolab-open-v1'));
 await page.locator('#mobileNav [data-page="more"]').click();
 await page.locator('#storageMigrationSetup').evaluate(el=>el.open=true);
 assert.match(await page.locator('#portfolioStorageState').innerText(),/Bisheriger/);
 const dialogLabels=[];
 page.on('dialog',async dialog=>{dialogLabels.push(dialog.message());await dialog.accept();});
 await Promise.all([
  page.waitForEvent('download'),
  page.waitForNavigation({waitUntil:'load'}),
  page.locator('#migrateToIDB').click()
 ]);
 await page.waitForFunction(()=>localStorage.getItem('foliolab-open-storage-mode')==='idb-v1');
 await page.reload();
 await page.locator('#mobileNav [data-page="more"]').click();
 await page.locator('#storageMigrationSetup').evaluate(el=>el.open=true);
 assert.match(await page.locator('#portfolioStorageState').textContent(),/IndexedDB aktiv/);
 assert.equal(await page.locator('#storageMigrationSetup').isVisible(),false);
 assert.equal(await page.locator('#revertFromIDB').count(),0);
 assert.equal(await page.evaluate(()=>localStorage.getItem('foliolab-open-v1')),oldRaw,'legacy bytes must be preserved');
 const first=await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 assert.equal(first.revision,1);
 assert.equal(first.settings.alphaVantageKey,'SYNTHETIC_LOCAL_SECRET_FOR_TEST');
 assert.ok(!first.raw.includes('SYNTHETIC_LOCAL_SECRET_FOR_TEST'),'No credentials inside exportable portfolio snapshot');
 await page.locator('#addProvider').click();
 await page.locator('#providerName').fill('IndexedDB Bank');
 await page.locator('#editorForm button[type="submit"]').click();
 await page.locator('#editDialog').waitFor({state:'hidden'});
 const saved=await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 assert.equal(saved.revision,2);
 assert.ok(JSON.parse(saved.raw).providers.some(p=>p.name==='IndexedDB Bank'));
 assert.equal(await page.evaluate(()=>localStorage.getItem('foliolab-open-v1')),oldRaw,'IDB writes may not mirror into legacy');
 const other=await context.newPage();
 await other.goto('http://127.0.0.1:4173/');
 // Both tabs have revision 2. The first one may commit, the second must fail.
 await page.locator('#addProvider').click();
 await page.locator('#providerName').fill('Tab A');
 await page.locator('#editorForm button[type="submit"]').click();
 await page.locator('#editDialog').waitFor({state:'hidden'});
 await other.locator('#mobileNav [data-page="more"]').click();
 await other.locator('#addProvider').click();
 await other.locator('#providerName').fill('Stale Tab B');
 await other.locator('#editorForm button[type="submit"]').click();
 await other.waitForTimeout(600);
 const state=await other.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{
   const record=await readPortfolioRecord(db);
   return {revision:record.revision,providers:JSON.parse(record.raw).providers.map(x=>x.name),
     toast:document.querySelector('#toast')?.textContent,
     dialogOpen:document.querySelector('#editDialog')?.open,
     notice:document.querySelector('#notice')?.textContent,
     mode:localStorage.getItem('foliolab-open-storage-mode')};
  }finally{db.close();}
 });
 assert.match(state.toast||'',/nicht gespeichert/,'Stale IDB form must reject: '+JSON.stringify(state));
 const afterConflict=await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 assert.equal(afterConflict.revision,3);
 assert.equal(JSON.parse(afterConflict.raw).providers.some(p=>p.name==='Stale Tab B'),false);
 await other.close();
 // The old regular UI is gone. Exercise the deliberately retained technical
 // compatibility path directly; keep every data/revision/tombstone assertion.
 assert.equal(await page.locator('#revertFromIDB').count(),0);
 await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const store=new PortfolioStorage();const m=await store.initialize();await store.revert(m);store.close();});
 await page.waitForFunction(()=>localStorage.getItem('foliolab-open-storage-mode')===null);
 await page.reload();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')).providers.some(p=>p.name==='Tab A')),true);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')).settings.alphaVantageKey),'SYNTHETIC_LOCAL_SECRET_FOR_TEST');
 // A deliberate rollback leaves a tombstone. A new consented migration must
 // be able to supersede the exact tombstone revision without stale resurrection.
 await page.locator('#mobileNav [data-page="more"]').click();
 await page.locator('#storageMigrationSetup').evaluate(el=>el.open=true);
 await Promise.all([page.waitForEvent('download'),page.locator('#migrateToIDB').click()]);
 await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent?.includes('IndexedDB aktiv'),null,{timeout:15000});
 // Clear all app data in IDB mode; this writes a durable tombstone first.
 await page.locator('#mobileNav [data-page="more"]').click();
 await page.locator('[data-section="moreData"]').click();
 await page.locator('#deleteAll').click();
 await page.waitForTimeout(700);
 const resetState=await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();let record=null;
  try{record=await readPortfolioRecord(db);}finally{db.close();}
  return {legacy:localStorage.getItem('foliolab-open-v1'),
   mode:localStorage.getItem('foliolab-open-storage-mode'),
   intent:localStorage.getItem('foliolab-open-idb-revert-intent'),
   record:{revision:record?.revision,deleted:record?.deleted,raw:record?.raw?.slice(0,100)},
   toast:document.querySelector('#toast')?.textContent};
 });
 assert.equal(resetState.legacy,null,'Legacy data must be removed: '+JSON.stringify(resetState).slice(0,500));
 assert.equal(resetState.mode,'idb-v1','IDB must remain canonical: '+JSON.stringify(resetState).slice(0,500));
 const deleted=await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 assert.equal(deleted.raw,null);
 assert.equal(deleted.settings,null);
 await page.reload();
 await page.locator('#mobileNav [data-page="dashboard"]').click();
 await page.locator('#dashboardEntry h2').waitFor();
 assert.equal(await page.locator('#totalValue').isVisible(),false);
 assert.equal(await page.locator('#dashboardPage .portfolio-start-card li > svg').count(),6);
 assert.equal(dialogLabels.length,5);
 console.log('IDB-CUTOVER: opt-in, predownload, IDB-only writes, stale CAS rejection, rollback, re-migration, durable delete PASS');
}finally{await context.close();await browser.close();}
