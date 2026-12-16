import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';

const base=process.env.AP48_BASE||'http://127.0.0.1:4173/';
const artifacts='artifacts/gates/ap48-onboarding';
mkdirSync(artifacts,{recursive:true});
async function mockCryptoLeaders(context,onRequest=()=>{}){
 await context.exposeBinding('recordAp48CatalogRequest',({frame})=>onRequest(frame.url()));
 // Playwright routing disables the HTTP cache. Keep it enabled for the offline reload below.
 await context.addInitScript(()=>{
  const fetchFromNetwork=window.fetch.bind(window);
  window.fetch=async (input,init)=>{
   const url=new URL(input instanceof Request?input.url:input,location.href);
   if(url.origin!=='https://api.coingecko.com'||url.pathname!=='/api/v3/coins/markets')return fetchFromNetwork(input,init);
   await window.recordAp48CatalogRequest();
   return new Response(JSON.stringify([{id:'synthetic-ap48',symbol:'ap48',name:'Synthetic AP48 Coin',market_cap_rank:1}]),{
    headers:{'content-type':'application/json'}
   });
  };
 });
}
for(const engine of (process.env.AP48_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
 const context=await browser.newContext({viewport:{width:320,height:820},acceptDownloads:true});
 const catalogPages=[];
 await mockCryptoLeaders(context,url=>catalogPages.push(new URL(url).searchParams.get('page')));
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.stack||error.message));
 const ui=id=>page.locator('#'+id);
 const ready=p=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const nav=tab=>page.locator((page.viewportSize().width<720?'#mobileNav':'#sidebarNav')+' [data-page="'+tab+'"]').click();
 const read=p=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const review=async(id,label)=>{
  const panel=ui(id);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),label+' dialog must fit');
  if(id.endsWith('Dialog')){
   const footer=panel.locator('.dialog-footer');
   assert.ok(await footer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),label+' footer actions must fit');
  }
  await page.screenshot({path:artifacts+'/'+engine+'-'+label+'.png'});
 };
 const fillBuy=async()=>{
  await ui('wizardBookingType').selectOption('buy');
  await ui('wizardManual').click();
  await ui('wizardName').fill('SYNTHETIC AP48 equity');
  await ui('wizardSymbol').fill('AP48');
  await ui('wizardQuantity').fill('2');
 };
 try{
  await page.addInitScript({content:readFileSync('node_modules/axe-core/axe.min.js','utf8')});
  await page.goto(base);await ready(page);
  const initial=await read(page);
  await nav('more');
  assert.equal(await ui('addProvider').isVisible(),false);
  assert.equal(await ui('addAccount').textContent(),'+ Konto oder Depot einrichten');
  await ui('addAccount').click();
  await ui('providerName').fill('SYNTHETIC AP48 Bank');
  page.once('dialog',dialog=>dialog.accept());
  await page.keyboard.press('Escape');
  await ui('editDialog').waitFor({state:'hidden'});
  assert.deepEqual(await read(page),initial);
  await page.waitForFunction(()=>document.activeElement?.id==='addAccount');

  await nav('history');
  assert.equal(await ui('historyChart').getByRole('button',{name:'CSV importieren'}).count(),0);
  await nav('bookings');
  assert.match(await ui('openCSVImport').getAttribute('class'),/\bprimary\b/);
  await ui('addBooking').click();
  assert.equal(await ui('wizardTitle').textContent(),'Position für Buchung hinzufügen');
  assert.equal(await ui('wizardBookingType').inputValue(),'');
  assert.equal(await ui('wizardNext').textContent(),'Position & Buchung speichern');
  await fillBuy();
  await ui('wizardProviderName').fill('SYNTHETIC AP48 Broker');
  await ui('wizardNext').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'wizardUnitPrice');
  assert.deepEqual(await read(page),initial);
  await ui('wizardUnitPrice').fill('100');
  await ui('wizardFee').fill('5');
  await review('wizardDialog','booking-320');
  const axe=await page.evaluate(()=>window.axe.run('#wizardDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}));
  assert.deepEqual(axe.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),[]);

  const other=await context.newPage();
  await other.goto(base+'?page=bookings');await ready(other);
  await other.locator('#addBooking').click();
  await other.locator('#wizardCategory').selectOption('cash');
  await other.locator('#wizardBookingType').selectOption('deposit');
  await other.locator('#wizardProviderName').fill('SYNTHETIC losing candidate');
  await other.locator('#wizardQuantity').fill('25');
  const failNextSave=()=>page.evaluate(()=>{
   window.restorePut=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(){throw new DOMException('Synthetic quota failure','QuotaExceededError');};
  });
  const enableSave=()=>page.evaluate(()=>{IDBObjectStore.prototype.put=window.restorePut;delete window.restorePut;});
  await failNextSave();
  await ui('wizardNext').click();
  await ui('wizardError').getByText(/Browserspeicher voll/).waitFor();
  assert.deepEqual(await read(page),initial,'Form quota error leaves both metadata and ledger untouched');
  assert.equal(await ui('wizardProviderName').inputValue(),'SYNTHETIC AP48 Broker');
  await enableSave();
  await ui('wizardNext').evaluate(button=>{button.click();button.click();});
  await ui('wizardPortfolio').waitFor();
  const committed=await read(page),saved=JSON.parse(committed.raw);
  assert.equal(initial,null);assert.equal(committed.revision,1);
  assert.deepEqual([saved.providers.length,saved.accounts.length,saved.positions.length,saved.bookings.length,saved.journalEntries.length],[1,1,1,1,1]);
  assert.equal(saved.bookings[0].type,'buy');
  assert.ok(!saved.journalEntries[0].opening);
  assert.equal(saved.positions[0].costBasisExact,'205');
  await other.locator('#wizardNext').click();
  await other.locator('#wizardError').getByText(/anderen Tab/).waitFor();
  assert.deepEqual(await read(other),committed,'Stale form cannot append a provider, position or booking');
  await other.close();
  await ui('wizardPortfolio').click();

  await page.setViewportSize({width:1440,height:940});
  await nav('positions');await ui('addWizard').click();
  await ui('wizardManual').click();await ui('wizardName').fill('SYNTHETIC retained');
  await ui('wizardCategory').selectOption('cash');
  assert.match(await ui('wizardFields').textContent(),/SYNTHETIC AP48 Broker · Wertpapierdepot · EUR/);
  assert.equal(await ui('wizardQuery').count(),0);
  await ui('wizardCategory').selectOption('crypto');
  assert.equal(await ui('wizardScanWallet').isVisible(),true);
  assert.equal(await ui('wizardIsin').count(),0);
  await ui('wizardCategory').selectOption('securities');
  assert.equal(await ui('wizardName').inputValue(),'SYNTHETIC retained');
  await ui('wizardStorageEdit').click();
  assert.equal(await ui('wizardAccount').inputValue(),saved.accounts[0].id);
  await page.evaluate(()=>{document.documentElement.style.zoom='2';});
  assert.ok(await ui('wizardDialog').evaluate(el=>{
   const dialog=el.getBoundingClientRect(),footer=el.querySelector('.dialog-footer').getBoundingClientRect();
   return dialog.top>=-1&&dialog.bottom<=innerHeight+1&&footer.bottom<=innerHeight+1;
  }),'Dialog heading and footer stay in the viewport at 200 percent');
  await review('wizardDialog','position-200-percent');
  await page.evaluate(()=>{document.documentElement.style.zoom='';});
  page.once('dialog',dialog=>dialog.dismiss());
  await ui('wizardCatalogManage').click();
  assert.equal(await ui('wizardName').inputValue(),'SYNTHETIC retained');
  page.once('dialog',dialog=>dialog.accept());
  await ui('wizardCatalogManage').click();
  await ui('securityCatalogHeading').waitFor();
  await ui('wizardDirectoryFile').setInputFiles({name:'nasdaqlisted.txt',mimeType:'text/plain',buffer:Buffer.from(
   'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares\nAPC|Synthetic AP48 Catalog|Q|N|N|100|N|N\n')});
  await ui('wizardDirectoryStatus').getByText(/1 Wertpapiernotierungen/).waitFor();
  assert.deepEqual(await read(page),committed);
  await review('securityCatalog','sources-desktop');
  await page.reload();await ready(page);
  await nav('positions');await ui('addWizard').click();
  await ui('wizardQuery').fill('APC');
  await ui('wizardMatches').getByRole('button',{name:/Synthetic AP48 Catalog/}).click();
  assert.equal(await ui('wizardCurrency').isVisible(),true);
  assert.equal(await ui('wizardCurrency').inputValue(),'');
  assert.equal(await ui('wizardKind').inputValue(),'');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'wizardManual');
  page.once('dialog',dialog=>dialog.accept());await page.keyboard.press('Escape');
  await ui('wizardDialog').waitFor({state:'hidden'});

  await ui('addWizard').click();
  await ui('wizardManual').click();
  await ui('wizardName').fill('SYNTHETIC AP48 unknown basis');
  await ui('wizardSymbol').fill('APO');
  await ui('wizardQuantity').fill('1.234567890123456789');
  await ui('wizardNext').click();
  await ui('wizardPortfolio').click();
  const recoveryRecord=await read(page),recoveryModel=JSON.parse(recoveryRecord.raw);
  const unknown=recoveryModel.positions.find(p=>p.symbol==='APO');
  assert.equal(unknown.quantityExact,'1.234567890123456789');
  assert.equal(unknown.costBasisExact,null);

  await waitForAppServiceWorker(page);
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await context.setOffline(true);
  await page.reload();await ready(page);
  await nav('positions');
  assert.match(await ui('positionList').textContent(),/SYNTHETIC AP48 equity/);
  assert.deepEqual(await read(page),recoveryRecord);
  await ui('addWizard').click();
  await ui('wizardQuery').fill('APC');
  await ui('wizardMatches').getByRole('button',{name:/Synthetic AP48 Catalog/}).waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await ui('wizardDialog').waitFor({state:'hidden'});
  await context.setOffline(false);
  await nav('more');await page.locator('[data-section="moreData"]').click();
  const download=page.waitForEvent('download');await ui('exportBackup').click();
  const backup=readFileSync(await (await download).path());
  const restored=await browser.newContext();
  try{
   await mockCryptoLeaders(restored);
   const restoredPage=await restored.newPage();
   await restoredPage.goto(base);await ready(restoredPage);
   restoredPage.on('dialog',dialog=>dialog.accept());
   await restoredPage.locator('#backupFile').setInputFiles({name:'ap48-backup.json',mimeType:'application/json',buffer:backup});
   await restoredPage.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('wiederhergestellt'));
   const record=JSON.parse((await read(restoredPage)).raw);
   for(const key of ['providers','accounts','positions','bookings','journalEntries'])assert.deepEqual(record[key],recoveryModel[key],key+' restored');
  }finally{await restored.close();}

  await nav('positions');
  const secondAccount=async()=>{
   await ui('addWizard').click();
   await ui('wizardCategory').selectOption('cash');
   await ui('wizardStorageEdit').click();
   assert.match(await ui('wizardNewAccount').textContent(),/SYNTHETIC AP48 Broker/);
   await ui('wizardNewAccount').click();
   await ui('wizardAccountName').fill('SYNTHETIC AP48 Festgeld');
  };
  await secondAccount();
  page.once('dialog',dialog=>dialog.accept());
  await page.keyboard.press('Escape');
  await ui('wizardDialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.id==='addWizard');
  assert.deepEqual(await read(page),recoveryRecord,'Discarding the inline second account writes nothing');
  await secondAccount();
  await ui('wizardFixedTerm').focus();await page.keyboard.press('Space');
  assert.equal(await ui('wizardMaturityDate').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'wizardFixedTerm');
  await ui('wizardQuantity').fill('0');
  await failNextSave();
  await ui('wizardNext').click();
  await ui('wizardError').getByText(/Browserspeicher voll/).waitFor();
  assert.deepEqual(await read(page),recoveryRecord,'Failed second account writes neither account nor provider');
  await enableSave();
  await ui('wizardNext').click();await ui('wizardPortfolio').waitFor();
  const withDeposit=JSON.parse((await read(page)).raw);
  assert.equal(withDeposit.providers.length,1);
  assert.equal(withDeposit.accounts[1].providerId,saved.providers[0].id);
  assert.equal(withDeposit.accounts[1].cashTerms.fixedTerm,true);
  assert.equal(withDeposit.accounts[1].cashTerms.maturityDate,null);
  assert.deepEqual(withDeposit.bookings,recoveryModel.bookings);
  assert.deepEqual(withDeposit.journalEntries,recoveryModel.journalEntries);
  await ui('wizardPortfolio').click();
  // Linked wallets can be scanned and valued, and are excluded from manual booking targets.
  await page.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const model=blankModel(),provider=createProvider({id:'layer',name:'SYNTHETIC AP48 Wallet',type:'wallet'});
   model.settings.autoRefresh=false;
   model.providers.push(provider);
   const wallet=createAccount({id:'wallet',providerId:provider.id,name:'Wallet',type:'wallet'},model);
   const bank=createAccount({id:'reserve',providerId:provider.id,name:'Reserve',type:'checking'},model);
   model.accounts.push(wallet,bank);
   model.settings.lastAccountId=wallet.id;
   model.positions.push(createPosition({id:'watched',kind:'crypto',name:'Watched ETH',symbol:'ETH',coinId:'ethereum',
    providerId:provider.id,accountId:wallet.id,quantity:'1',currency:'EUR',
    wallet:{enabled:true,chain:'evm',chainId:1,address:'0x1111111111111111111111111111111111111111'}},model));
   const storage=new PortfolioStorage();
   try{await storage.initialize();await storage.save(model);}finally{storage.close();}
  });
  await page.reload();await ready(page);await nav('bookings');
  const walletBaseline=JSON.parse((await read(page)).raw);
  await ui('addBooking').click();
  assert.equal(await ui('wizardTitle').textContent(),'Position für Buchung hinzufügen');
  assert.equal(await ui('wizardAccount').inputValue(),'','Last wallet is unsuitable for a security');
  await ui('wizardCategory').selectOption('crypto');
  await ui('wizardAccount').selectOption('wallet');
  await ui('wizardCategory').selectOption('cash');
  assert.match(await ui('wizardFields').textContent(),/Verwahrort ist ungeklärt/);
  assert.equal(await ui('wizardAccount').inputValue(),'wallet','Conflict never selects a suggested account');
  await ui('wizardAccount').selectOption('reserve');
  await ui('wizardBookingType').selectOption('deposit');
  await ui('wizardQuantity').fill('25');
  await ui('wizardNext').click();await ui('wizardPortfolio').waitFor();
  const walletAfter=JSON.parse((await read(page)).raw);
  assert.deepEqual(walletAfter.providers,walletBaseline.providers);
  assert.deepEqual(walletAfter.accounts,walletBaseline.accounts);
  assert.deepEqual(walletAfter.positions.find(p=>p.id==='watched'),walletBaseline.positions[0]);
  assert.equal(walletAfter.bookings.length,1);
  assert.equal(walletAfter.bookings[0].type,'deposit');
  assert.ok(!walletAfter.journalEntries[0].opening);
  await ui('wizardPortfolio').click();
  await ui('addBooking').click();
  assert.equal(await ui('saveDialog').textContent(),'Buchung speichern');
  assert.equal(await ui('bookingPosition').locator('option[value="watched"]').count(),0);
  await page.keyboard.press('Escape');
  assert.deepEqual(catalogPages,['positions','bookings'],'Each document opening the crypto category uses the synthetic catalog');
  assert.deepEqual(errors,[]);
  console.log(engine+': AP48 fresh IndexedDB, quota/retry, duplicate activation, stale tab, catalog, category, wallet-only entry, axe, backup and offline PASS');
 }finally{await browser.close();}
}
