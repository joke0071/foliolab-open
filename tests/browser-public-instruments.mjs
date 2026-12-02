import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,persist}=await import('/src/model.js');
  const m=blankModel();m.settings.publicInstrumentEndpoint='https://synthetic-worker.workers.dev';persist(m);
 });
 let releaseLate;
 const late=new Promise(resolve=>{releaseLate=resolve;});
 await page.route('https://synthetic-worker.workers.dev/api/instruments/search**',async route=>{
  const query=new URL(route.request().url()).searchParams.get('q');
  if(query==='Rate limited')return route.fulfill({status:429,body:'limited'});
  if(query==='Late response')await late;
  const listing={
   figi:'BBG000SYNTH',name:'Synthetic Small Cap ETF',ticker:'SYNT',
   isin:'IE0000000001',exchangeCode:'GR',mic:'XETR',securityType:'ETF',currency:'EUR'
  };
  const result=query==='Supported listing'?listing:query==='Unsupported listing'?
   {...listing,name:'Synthetic Hong Kong ETF',exchangeCode:'HK',mic:'XHKG',currency:'HKD'}:
   {...listing,isin:null,securityType:null,currency:null};
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
   schemaVersion:1,status:'ok',source:'openfigi',
   results:[result]
  })});
 });
 await page.reload();
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 await page.locator('#wizardQuery').fill('Late response');
 const pending=page.waitForRequest(request=>new URL(request.url()).searchParams.get('q')==='Late response');
 await page.locator('#wizardExternalSearch').click();await pending;
 await page.locator('#wizardCategory').selectOption('cash');
 const delivered=page.waitForResponse(response=>new URL(response.url()).searchParams.get('q')==='Late response');
 releaseLate();await delivered;
 await page.locator('#wizardCategory').selectOption('securities');
 assert.equal(await page.locator('#wizardMatches [data-wizard-pick]').count(),0);
 await page.locator('#wizardQuery').fill('Rate limited');
 await page.locator('#wizardExternalSearch').click();
 await page.locator('#wizardMatches').getByText(/ausgelastet/).waitFor();
 assert.equal(await page.locator('#wizardManual').isVisible(),true);
 await page.locator('#wizardQuery').fill('Synthetic Small');
 await page.locator('#wizardExternalSearch').click();
 const match=page.locator('#wizardMatches [data-wizard-pick]').first();
 await match.waitFor();
 assert.match(await match.innerText(),/Synthetic Small Cap ETF/);
 await match.click();
 assert.equal(await page.locator('#wizardName').inputValue(),'Synthetic Small Cap ETF');
 assert.equal(await page.locator('#wizardCurrency').inputValue(),'','Unconfirmed currency must never become EUR by guess');
 await page.locator('#wizardNext').click();
 assert.match(await page.locator('#wizardError').innerText(),/Anlageklasse/);
 await page.locator('#wizardKind').selectOption('etf');
 await page.locator('#wizardNext').click();
 assert.match(await page.locator('#wizardError').innerText(),/Währung/);
 await page.locator('#wizardCurrency').selectOption('EUR');
 assert.equal(await page.locator('#wizardProvider').count(),1,'Account selection is available in the same dialog');
 await page.locator('#wizardNext').click();
 assert.match(await page.locator('#wizardError').innerText(),/Anbieter/);
 page.once('dialog',d=>d.accept()); // Discard incomplete position draft.
 await page.locator('#wizardClose').click();
 await page.locator('#addWizard').click();
 const search=async term=>{
  await page.locator('#wizardQuery').fill(term);
  await page.locator('#wizardExternalSearch').click();
  return page.locator('#wizardMatches [data-wizard-pick]').first();
 };
 await (await search('Supported listing')).click();
 assert.match(await page.locator('.wizard-picked-instrument').textContent(),/IE0000000001 · EUR/);
 assert.equal(await page.locator('#wizardKind').count(),0);
 await page.locator('#wizardManual').click();
 assert.equal(await page.locator('#wizardKind').inputValue(),'etf');
 await page.locator('#wizardCurrency').selectOption('USD');
 const unsupported=await search('Unsupported listing');
 page.once('dialog',d=>d.dismiss());
 await unsupported.click();
 assert.equal(await page.locator('#wizardCurrency').inputValue(),'USD');
 assert.equal(await page.locator('#wizardName').inputValue(),'Synthetic Small Cap ETF');
 page.once('dialog',d=>d.accept());
 await unsupported.click();
 assert.equal(await page.locator('#wizardCurrency').isVisible(),true,'Unsupported currency needs explicit confirmation before saving');
 assert.equal(await page.locator('#wizardCurrency').inputValue(),'');
 const wizard=page.locator('#wizardDialog');
 const warning=wizard.getByText(/Kurswährung HKD wird nicht unterstützt/);
 await warning.waitFor();
 assert.equal(await page.locator('#wizardMic').inputValue(),'','Rejected listing must not remain tied to the position');
 const screenshots='artifacts/gates/ap48-onboarding';
 mkdirSync(screenshots,{recursive:true});
 for(const [width,zoom] of [[320,1],[1440,1],[1440,2]]){
  await page.setViewportSize({width,height:900});
  await page.evaluate(scale=>{document.documentElement.style.zoom=String(scale);},zoom);
  await warning.scrollIntoViewIfNeeded();
  assert.ok(await wizard.evaluate(dialog=>{
   const box=dialog.getBoundingClientRect();
   return box.left>=-1&&box.right<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1;
  }));
  await wizard.screenshot({path:screenshots+'/unsupported-currency-'+width+'-'+zoom+'x.png'});
 }
 await page.locator('#wizardNext').click();
 assert.equal(await page.evaluate(()=>document.activeElement.id),'wizardCurrency');
 page.once('dialog',d=>d.accept());
 await page.locator('#wizardClose').click();
 const m=await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')));
 assert.equal(m.positions.length,0);
 console.log('PUBLIC WORKER: versioned metadata response, no inferred currency and cancel without writes PASS');
}finally{await browser.close();}
