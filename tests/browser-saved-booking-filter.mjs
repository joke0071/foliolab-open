import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';

const base=process.env.SAVED_FILTER_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
const password='Synthetic booking filter 2026!';
const expected=['dividend-a-march','dividend-a-january'];
const unfiltered=['dividend-b','dividend-a-march','interest-a','dividend-a-january'];
const allRows=['dividend-b','dividend-a-march','archived-a','interest-a','dividend-a-january'];

for(const engine of (process.env.SAVED_FILTER_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch();
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const page=await context.newPage();
 const errors=[],dialogMessages=[];
 let acceptSettings=true;
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',async dialog=>{
  dialogMessages.push(dialog.message());
  if(!acceptSettings&&dialog.message().includes('Sollen diese Einstellungen'))await dialog.dismiss();
  else await dialog.accept(dialog.type()==='prompt'?password:undefined);
 });
 const routeNetwork=()=>context.route('**/*',route=>route.request().url().startsWith(base)||route.request().url().startsWith('blob:')
  ?route.continue():route.abort());
 await routeNetwork();
 const find=selector=>page.locator(selector);
 const ready=()=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const openBookings=()=>find('#mobileNav [data-page="bookings"]').click();
 const openData=async()=>{
  await find('#mobileNav [data-page="more"]').click();
  await find('[data-section="moreData"]').click();
 };
 const disclosure=()=>find('#savedBookingFilter>summary');
 const expand=async()=>{
  if(await find('#savedBookingFilter').getAttribute('open')===null){
   await disclosure().focus();
   await page.keyboard.press('Enter');
  }
 };
 const rows=()=>find('#bookingList [data-booking-id]').evaluateAll(elements=>elements.map(el=>el.dataset.bookingId));
 const expectSelection=async()=>{
  assert.deepEqual(await rows(),expected);
  assert.equal(await find('.booking-scope').innerText(),'2 Buchungen · Alle');
  assert.match(await find('[data-booking-net=income]').innerText(),/25,00/);
 };
 const record=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const keyboard=async selector=>{
  await find(selector).focus();
  await page.keyboard.press('Enter');
 };
 const download=async selector=>{
  const pending=page.waitForEvent('download');
  await find(selector).click();
  return readFile(await (await pending).path(),'utf8');
 };
 const restore=async text=>{
  await openData();
  const before=(await record()).revision;
  await find('#backupFile').setInputFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await page.waitForFunction(()=>document.activeElement?.id==='importBackup');
  assert.equal((await record()).revision,before+1);
  await openBookings();
  await expand();
 };
 const backupVariant=(raw,variant)=>page.evaluate(async({raw,variant,expected})=>{
  const {decryptPasswordBackup,encryptWithBackupPassword}=await import('/src/backup-vault.js');
  const {backup,safeImport}=await import('/src/model.js');
  const payload=JSON.parse(await decryptPasswordBackup(JSON.parse(raw),expected));
  if(variant==='missing-account'){
   const model=safeImport(payload.data,{migrate:true});
   const {preparePortfolioRemoval}=await import('/src/portfolio-removal.js');
   payload.data=JSON.parse(backup(preparePortfolioRemoval(model,{kind:'account',ids:['account-a']})));
  }
  if(variant==='missing-type')delete payload.configuration.savedBookingFilter.type;
  if(variant==='old-configuration')delete payload.configuration.savedBookingFilter;
  return encryptWithBackupPassword(JSON.stringify(payload));
 },{raw,variant,expected:password});

 try{
  await page.goto(base);
  await ready();
  await waitForAppServiceWorker(page);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await openBookings();
  assert.equal(await find('#savedBookingFilter').isVisible(),false,'empty ledger leaves the start card as the entry point');
  await page.evaluate(async()=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const {setArchivePresentation}=await import('/src/booking-history.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel();
   m.settings.autoRefresh='off';
   m.providers.push(createProvider({id:'bank',name:'Testbank',type:'bank'}));
   for(const [id,name] of [['account-a','Konto '+('A'.repeat(90))],['account-b','Konto B']]){
    m.accounts.push(createAccount({id,name,providerId:'bank',type:'checking'},m));
    m.positions.push(createPosition({id:'cash-'+id,providerId:'bank',accountId:id,name,kind:'cash',quantity:0,price:1},m));
   }
   for(const [id,account,type,date,quantity] of [
    ['dividend-a-january','a','dividend','2025-01-06',12],
    ['interest-a','a','interest','2025-02-06',8],
    ['archived-a','a','dividend','2025-03-04',50],
    ['dividend-a-march','a','dividend','2025-03-06',13],
    ['dividend-b','b','dividend','2025-04-06',99]
   ]){
    const booking=executeTransaction(m,{type,date,quantity,positionId:'cash-account-'+account,id});
    if(booking.id!==id)throw Error('Unexpected synthetic fixture identity: '+booking.id);
   }
   setArchivePresentation(m,{bookingIds:['archived-a']});
   const store=new PortfolioStorage();
   await store.initialize();
   await store.save(m);
   store.close();
  });
  await page.reload();
  await openBookings();
  const before=await record();
  assert.deepEqual(await rows(),unfiltered);
  await expand();
  assert.ok(await find('#saveBookingFilter').isDisabled(),'both criteria required');
  await find('#bookingFilterAccount').selectOption('account-a');
  await find('#bookingFilterType').selectOption('dividend');
  await expectSelection();
  await disclosure().focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'saveBookingFilter');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'applySavedBookingFilter');
  for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   const targets=await find('#savedBookingFilter .btn:visible').evaluateAll(buttons=>buttons.map(button=>{
    const box=button.getBoundingClientRect();
    return box.height>=44&&box.left>=0&&box.right<=innerWidth+1;
   }));
   assert.ok(targets.length&&targets.every(Boolean),'44px controls fit at '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.setViewportSize({width:390,height:844});
  await find('#bookingSearch').fill('kein Treffer');
  assert.deepEqual(await rows(),[]);
  assert.equal(await find('.booking-filter-empty p').innerText(),'Keine Buchungen für diese Auswahl');
  await find('#bookingArchiveFilter').selectOption('all');
  await find('#summaryMonth').selectOption('2025-03');
  await keyboard('#applySavedBookingFilter');
  await expectSelection();
  await keyboard('#clearBookingFilter');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'bookingFilterAccount');
  assert.deepEqual(await rows(),unfiltered);
  await find('#bookingArchiveFilter').selectOption('all');
  assert.deepEqual(await rows(),allRows);
  assert.deepEqual(await record(),before,'save, apply and reset leave the complete IDB record unchanged');

  await keyboard('#applySavedBookingFilter');
  await find('#bookingArchiveFilter').selectOption('all');
  assert.deepEqual(await rows(),['dividend-a-march','archived-a','dividend-a-january']);
  await page.reload();
  await openBookings();
  assert.deepEqual(await rows(),unfiltered,'reload must not auto-apply');
  assert.equal(await find('#bookingFilterAccount').inputValue(),'');
  assert.equal(await find('#bookingFilterType').inputValue(),'');
  assert.equal(await find('#bookingArchiveFilter').inputValue(),'active');
  await expand();
  await keyboard('#applySavedBookingFilter');
  await expectSelection();
  await context.unrouteAll({behavior:'wait'});
  await context.setOffline(true);
  await page.reload();
  await ready();
  await openBookings();
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.state),'activated');
  assert.deepEqual(await rows(),unfiltered);
  await expand();
  await keyboard('#applySavedBookingFilter');
  await expectSelection();
  assert.deepEqual(await record(),before,'reload and new offline page keep the same record');
  await context.setOffline(false);
  await routeNetwork();

  await openData();
  const plain=await download('#exportBackup');
  await find('#backupPasswordSetup>summary').click();
  await find('#backupPassword').fill(password);
  await find('#backupPasswordConfirm').fill(password);
  await find('#saveBackupPassword').click();
  await find('#backupPasswordStatus').getByText('Backup-Passwort eingerichtet',{exact:true}).waitFor();
  const withoutSettings=await download('#exportEncryptedBackup');
  await find('#fullBackupIncludeSettings').check();
  const full=await download('#exportEncryptedBackup');
  const packageOf=raw=>page.evaluate(async({raw,password})=>{
   const {decryptPasswordBackup}=await import('/src/backup-vault.js');
   return JSON.parse(await decryptPasswordBackup(JSON.parse(raw),password));
  },{raw,password});
  assert.equal((await packageOf(withoutSettings)).configuration,undefined);
  assert.equal(JSON.parse(plain).settings.savedBookingFilter,undefined);
  assert.deepEqual((await packageOf(full)).configuration.savedBookingFilter,{accountId:'account-a',type:'dividend'});

  await openBookings();
  await expand();
  await keyboard('#removeSavedBookingFilter');
  assert.equal(await find('#applySavedBookingFilter').isVisible(),false);
  acceptSettings=false;
  await restore(full);
  assert.equal(await find('#applySavedBookingFilter').isVisible(),false);
  acceptSettings=true;
  await restore(full);
  await keyboard('#applySavedBookingFilter');
  await expectSelection();
  const restored=await record();
  for(const key of ['bookings','journalEntries','bookingPresentation'])
   assert.deepEqual(JSON.parse(restored.raw)[key],JSON.parse(before.raw)[key],key);
  assert.deepEqual(await record(),restored);
  await restore(plain);
  await keyboard('#applySavedBookingFilter');
  assert.deepEqual(await rows(),expected,'a legacy data-only backup retains the local setting');

  await restore(await backupVariant(full,'missing-account'));
  assert.ok(await find('#applySavedBookingFilter').isDisabled());
  assert.match(await find('#savedBookingFilterSummary').innerText(),/Gespeichertes Konto fehlt/);
  assert.deepEqual(await rows(),[],'removed active criterion never broadens to another account');
  await keyboard('#clearBookingFilter');
  assert.deepEqual(await rows(),['dividend-b']);
  await restore(await backupVariant(full,'missing-type'));
  assert.match(await find('#savedBookingFilterSummary').innerText(),/Gespeicherter Vorgang fehlt/);
  assert.ok(await find('#applySavedBookingFilter').isDisabled());
  assert.deepEqual(await rows(),unfiltered,'a broken preset is not applied');
  await restore(await backupVariant(full,'old-configuration'));
  assert.equal(await find('#applySavedBookingFilter').isVisible(),false);
  assert.match(await find('#savedBookingFilterSummary').innerText(),/Wähle ein Konto und einen Vorgang/);
  assert.ok(dialogMessages.some(message=>message.includes('Sollen diese Einstellungen')));
  assert.deepEqual(errors,[]);
  console.log(engine+' '+browser.version()+': saved booking filter · 2 exact rows / 25 EUR · reload / offline reopening / opt-in restore · missing account / type · archive / IDB / keyboard / mobile PASS');
 }finally{await browser.close();}
}
