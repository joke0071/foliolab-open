import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {firstCSV,secondCSV,changedCSV,wrongCSV,expected} from './csv-template-fixture.mjs';

const base=process.env.CSV_TEMPLATE_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
for(const engine of (process.env.CSV_TEMPLATE_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 await context.route('**/*',route=>route.request().url().startsWith(base)||route.request().url().startsWith('blob:')?route.continue():route.abort());
 await context.addInitScript(()=>{
  window.card11Writes=0;
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){
   if(this.name==='records'&&args[0]==='portfolio')window.card11Writes++;
   return put.call(this,value,...args);
  };
 });
 const control=key=>page.locator('[data-template="'+key+'"]');
 const file=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
 const choose=(name,text)=>page.locator('#csvFile').setInputFiles(file(name,text));
 const review=page.locator('#csvReview');
 const save=page.locator('#saveDialog');
 const closed=()=>page.locator('#editDialog').waitFor({state:'hidden'});
 const close=async()=>{await page.locator('#cancelDialog').click();await closed();};
 const open=async()=>{
  await page.locator('#mobileNav [data-page="bookings"]').click();
  await openCSVFromBookings(page);
  await selectCSVFormat(page,'template');
 };
 const storage=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const record=await readPortfolioRecord(db);
   return {model:JSON.parse(record.raw),revision:record.revision,writes:window.card11Writes};
  }finally{db.close();}
 });
 const quantity=(snapshot,id)=>snapshot.model.positions.find(p=>p.id===id).quantityExact;
 try{
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.evaluate(async opening=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const model=blankModel(),providerId='card11-bank';
   model.providers.push(createProvider({id:providerId,name:'Synthetische Bank',type:'bank'}));
   for(const [id,name] of [['card11-a','Konto vorher'],['card11-b','Fremdes Konto']]){
    model.accounts.push(createAccount({id,name,providerId,type:'checking'},model));
    model.positions.push(createPosition({id:'pos-'+id,providerId,accountId:id,name:'Testguthaben',symbol:'CASH',kind:'cash',quantity:0,price:1},model));
   }
   executeTransaction(model,{type:'deposit',date:'2025-01-01',positionId:'pos-card11-a',quantity:opening,opening:{boundary:'start'}});
   const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  },expected.opening);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const initial=await storage();
  assert.equal(quantity(initial,'pos-card11-a'),expected.opening);

  await open();
  await choose('Karte11-1.csv',firstCSV);
  await control('account').selectOption('card11-a');
  await control('name').fill('Kartentest');
  await control('source').selectOption('Kontoreferenz');
  await control('numbers').selectOption('comma');
  await review.getByText('Testguthaben: 100 → 115.25 EUR').waitFor();
  assert.deepEqual(await storage(),initial,'unconfirmed preview writes neither portfolio nor journal');
  assert.ok(await save.isDisabled());
  await control('confirm').click();
  await control('status').getByText('Vorlage lokal gespeichert.').waitFor();
  const confirmed=await storage();
  assert.equal(confirmed.model.csvTemplates[0].version,1);
  assert.deepEqual(confirmed.model.journalEntries,initial.model.journalEntries);
  assert.deepEqual(confirmed.model.bookings,initial.model.bookings);

  const download=page.waitForEvent('download');
  await control('export').click();
  const templateJSON=await readFile(await (await download).path(),'utf8');
  assert.deepEqual(JSON.parse(templateJSON),confirmed.model.csvTemplates[0]);
  assert.ok(!templateJSON.includes('DEMO-4711'));

  await control('approve').check();
  await save.click();await closed();
  const afterFirst=await storage();
  assert.equal(quantity(afterFirst,'pos-card11-a'),expected.afterFirst);
  assert.equal(afterFirst.model.journalEntries.length-initial.model.journalEntries.length,2);

  await page.goto(base+'?page=more#moreAccounts');
  await page.locator('[data-provider-settings="card11-bank"] > summary').click();
  await page.locator('[data-account-evidence="card11-a"] > summary').click();
  await page.locator('[data-account-evidence="card11-a"] [data-action="edit-account"]').click();
  await page.locator('#accountName').fill('Konto nach Umbenennung');
  await save.click();await closed();

  // Restore through the regular backup control after renaming.
  const backup=await storage();
  const backupFile=raw=>({name:'Karte11-Backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  const badRestore={...backup.model,csvTemplates:[{...backup.model.csvTemplates[0],accountId:'not-present'}]};
  await page.locator('#backupFile').setInputFiles(backupFile(badRestore));
  await page.locator('#toast').getByText(/Kontobindung der CSV-Vorlage fehlt/).waitFor();
  assert.deepEqual(await storage(),backup);
  await page.locator('#backupFile').setInputFiles(backupFile(backup.model));
  await page.locator('#toast').getByText(/Backup wiederhergestellt/).waitFor();
  assert.equal((await storage()).model.csvTemplates[0].accountId,'card11-a');

  await open();
  await control('saved').selectOption('Kartentest');
  await choose('Karte11-falsch.csv',wrongCSV);
  await review.getByText(/Kontoreferenz in der Datei weicht/).waitFor();
  const wrongBaseline=await storage();
  await page.locator('#editorForm').evaluate(form=>form.requestSubmit());
  assert.deepEqual(await storage(),wrongBaseline,'wrong source cannot write');

  await choose('Karte11-2.csv',secondCSV);
  await review.getByText(/Konto nach Umbenennung.*Kontoreferenz stimmt überein/).waitFor();
  await control('account').selectOption('card11-b');
  await review.getByText(/gewählte Konto weicht/).waitFor();
  assert.ok(await save.isDisabled());
  await page.locator('#editorForm').evaluate(form=>form.requestSubmit());
  assert.deepEqual(await storage(),wrongBaseline,'wrong local account writes zero bookings, zero journal entries and zero IDB commits');

  await choose('Karte11-2.csv',changedCSV);
  await control('comparison').getByText(/Format geändert.*Netto/).waitFor();
  assert.ok(await save.isDisabled());
  await control('manual').click();
  await control('quantity').selectOption('Netto');
  await control('source').selectOption('Referenz des Kontos');
  await review.getByText('Testguthaben: 115.25 → 120 EUR').waitFor();
  await control('confirm').click();
  await control('status').getByText('Vorlage lokal gespeichert.').waitFor();
  await control('approve').check();
  await save.click();await closed();
  const final=await storage();
  assert.equal(quantity(final,'pos-card11-a'),expected.closing);
  assert.equal(quantity(final,'pos-card11-b'),'0');
  assert.equal(final.model.bookings.length-initial.model.bookings.length,4);
  assert.equal(final.model.journalEntries.length-initial.model.journalEntries.length,4);
  assert.equal(final.revision,wrongBaseline.revision+2);

  await open();
  await control('saved').selectOption('Kartentest');
  await choose('Karte11-2.csv',changedCSV);
  await review.getByText('0 bereit · 2 bereits vorhanden · 0 zu prüfen.').waitFor();
  assert.ok(await save.isDisabled());
  assert.deepEqual(await storage(),final,'reimport is a no-op');
  await control('discard').click();
  await control('status').getByText('Vorlage verworfen.').waitFor();
  assert.equal((await storage()).model.csvTemplates,undefined);
  await control('load').setInputFiles({name:'Vorlage.json',mimeType:'application/json',buffer:Buffer.from(templateJSON)});
  await control('status').getByText(/JSON-Vorlage geladen/).waitFor();
  await choose('Karte11-1.csv',firstCSV);
  await review.getByText('0 bereit · 2 bereits vorhanden · 0 zu prüfen.').waitFor();
  await control('confirm').click();
  await control('status').getByText('Vorlage lokal gespeichert.').waitFor();
  assert.ok(await save.isDisabled());
  await close();
  const reloaded=await storage();
  assert.deepEqual(reloaded.model.csvTemplates,[JSON.parse(templateJSON)]);
  assert.deepEqual(reloaded.model.journalEntries,final.model.journalEntries);
  assert.deepEqual(reloaded.model.bookings,final.model.bookings);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,product:process.env.RELEASE_SHA||null,opening:expected.opening,afterFirst:expected.afterFirst,
   closing:expected.closing,importBookings:4,importJournalEntries:4,wrongBindingBookings:0,wrongBindingJournalWrites:0,wrongBindingIDBCommits:0,reimportWrites:0}));
 }finally{await context.close();await browser.close();}
}
