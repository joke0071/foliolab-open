import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';

const engines={chromium,firefox,webkit};
const base='http://127.0.0.1:4173/';
const providerOrigin='https://private-provider-sentinel.workers.dev';
const providerToken='PRIVATE_TOKEN_SENTINEL_123456789';
const worker=await readFile(new URL('../sw.js',import.meta.url),'utf8');
const version='SW'+worker.match(/^const CACHE='foliolab-open-v(\d+)';/)[1];

for(const engine of (process.env.MARKET_REPORT_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch();
 const context=await browser.newContext({viewport:{width:320,height:600},acceptDownloads:true});
 const page=await context.newPage();
 const find=selector=>page.locator(selector);
 const preview=find('#marketDiagnosticPreview');
 const opener=find('#previewMarketDiagnostic');
 const dialog=find('#marketDiagnosticDialog');
 const cancel=dialog.getByRole('button',{name:'Abbrechen'});
 const downloadButton=find('#downloadMarketDiagnostic');
 const requests=[],downloads=[];
 context.on('request',request=>{
  if(/^https?:/.test(request.url()))requests.push(request.url());
 });
 page.on('download',download=>downloads.push(download));
 await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
 await context.addInitScript(({providerOrigin,providerToken})=>{
  const fetch=window.fetch.bind(window);
  window.syntheticMarketProviderCalls=0;
  window.fetch=(url,options)=>{
   if(url!==providerOrigin+'/api/market/eodhd')return fetch(url,options);
   window.syntheticMarketProviderCalls++;
   return Promise.resolve(new Response(JSON.stringify({
    status:'error',code:500,message:'PRIVATE_RAW_ERROR https://secret.example/?token='+providerToken
   }),{headers:{'content-type':'application/json'}}));
  };
 },{providerOrigin,providerToken});
 const providerCalls=()=>page.evaluate(()=>window.syntheticMarketProviderCalls);
 const ready=()=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const openSources=async()=>{
  await find('#mobileNav [data-page="more"]').click();
  await find('[data-section="moreSources"]').click();
  await find('#marketSettings > summary').click();
 };
 const snapshot=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const storage=store=>Object.entries(store).sort(([a],[b])=>a.localeCompare(b));
   return {portfolio:await readPortfolioRecord(db),local:storage(localStorage),session:storage(sessionStorage)};
  }finally{db.close();}
 });
 const expectPreview=async (browserConnection,lastQuoteCheck,failureClasses)=>{
  assert.ok(await preview.isVisible());
  const raw=await preview.textContent();
  assert.deepEqual(JSON.parse(raw),{appVersion:version,browserConnection,lastQuoteCheck,failureClasses});
  assert.doesNotMatch(raw,/PRIVATE|workers\.dev|secret\.example|73199|83243|ZZPRIVATE/);
  return raw;
 };
 const download=async expected=>{
  await downloadButton.focus();
  const pending=page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const event=await pending;
  assert.equal(event.suggestedFilename(),'foliolab-kursdiagnose.json');
  assert.equal(await readFile(await event.path(),'utf8'),expected);
  await dialog.waitFor({state:'hidden'});
  assert.ok(await opener.evaluate(el=>document.activeElement===el));
 };

 try{
  await page.goto(base);
  await ready();
  await waitForAppServiceWorker(page);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await page.evaluate(async({providerOrigin,providerToken})=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel(),provider=createProvider({id:'private-provider',name:'PRIVATE_PROVIDER_NAME'});
   m.settings.autoRefresh='off';
   m.settings.eodhdWorkerEndpoint=providerOrigin;
   m.settings.eodhdWorkerAccessToken=providerToken;
   m.providers.push(provider);
   const account=createAccount({id:'private-account',name:'PRIVATE_ACCOUNT_NAME',providerId:provider.id},m);
   m.accounts.push(account);
   const position=createPosition({id:'private-position',accountId:account.id,providerId:provider.id,
    kind:'etf',name:'PRIVATE_POSITION_NAME',symbol:'ZZPRIVATE',eodhdSymbol:'ZZPRIVATE.XETRA',
    mic:'XETR',exchange:'Xetra',currency:'EUR',price:83243},m);
   m.positions.push(position);
   executeTransaction(m,{type:'buy',date:'2025-01-06',quantity:73199,price:83243,positionId:position.id,note:'PRIVATE_FREE_TEXT'});
   const store=new PortfolioStorage();
   await store.initialize();
   await store.save(m);
   store.close();
  },{providerOrigin,providerToken});
  await page.reload();
  await ready();
  await openSources();
  const before=await snapshot();
  assert.match(JSON.stringify(before.portfolio),/PRIVATE_ACCOUNT_NAME/);
  assert.match(JSON.stringify(before.portfolio),/73199/);

  await find('#checkMarketSources').click();
  await page.waitForFunction(()=>document.querySelector('#marketDiagnosticStatus').textContent.includes('Diagnose beendet'));
  assert.match(await find('#marketDiagnosticStatus').innerText(),/Kursquelle meldet einen Fehler/);
  assert.equal(await providerCalls(),1,'the explicitly started check reads one provider response');
  const afterCheck=requests.length;

  await opener.focus();
  await page.keyboard.press('Enter');
  await expectPreview('online','failed',['provider']);
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'marketDiagnosticTitle');
  assert.equal(downloads.length,0,'preview alone does not download');
  for(const width of [320,390,430]){
   await page.setViewportSize({width,height:600});
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   for(const button of [cancel,downloadButton])assert.ok((await button.boundingBox()).height>=44);
  }
  await page.keyboard.press('Tab');
  assert.ok(await cancel.evaluate(el=>document.activeElement===el));
  await page.keyboard.press('Enter');
  await dialog.waitFor({state:'hidden'});
  assert.ok(await opener.evaluate(el=>document.activeElement===el));
  assert.equal(downloads.length,0,'cancel does not download');
  await opener.click();
  await page.keyboard.press('Escape');
  assert.ok(await opener.evaluate(el=>document.activeElement===el));
  assert.equal(downloads.length,0,'Escape does not download');
  await opener.click();
  await download(await expectPreview('online','failed',['provider']));
  assert.equal(downloads.length,1);
  assert.equal(requests.length,afterCheck,'online export generates zero HTTP requests');
  assert.equal(await providerCalls(),1,'online export does not call the provider');
  assert.deepEqual(await snapshot(),before,'portfolio, journal and browser storage are unchanged');

  await context.unrouteAll({behavior:'wait'});
  await context.setOffline(true);
  await page.waitForFunction(()=>navigator.onLine===false);
  await page.reload();
  await ready();
  await openSources();
  const afterOfflineReload=requests.length;
  await opener.click();
  await download(await expectPreview('offline','not-run',[]));
  assert.equal(downloads.length,2);
  assert.equal(requests.length,afterOfflineReload,'offline export generates zero HTTP requests');
  assert.equal(await providerCalls(),0,'offline export does not call the provider');
  assert.deepEqual(await snapshot(),before);
  console.log('MARKET DIAGNOSTIC EXPORT',engine,'PASS (provider error, exact local preview, cancel, offline download, zero requests, unchanged storage)');
 }finally{await browser.close();}
}
