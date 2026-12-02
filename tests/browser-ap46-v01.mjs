import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {manageList} from './browser-management-mode.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';

const browser=await chromium.launch({headless:true});
try{
 const page=await legacyPage(browser,{viewport:{width:390,height:850}});
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {v01Model}=await import('/tests/ap46-v01-fixture.mjs');
  const {persist,createPosition}=await import('/src/model.js');
  const {saveSecurityDirectory,SECURITY_CATALOG_FORMAT}=await import('/src/security-catalog.js');
  const model=v01Model(),[position]=model.positions;
  delete position.listingSource;
  model.settings.autoRefresh=false;
  model.positions.push(createPosition({...position,id:'missing',name:'Synthetic missing FX',
   symbol:'GAP',isin:'',fxRate:null,fxRateExact:'UNKNOWN',fxSource:null,fxRateDate:null},model));
  persist(model);
  const localHit={name:'Synthetic USD',kind:'stock',isin:'US0000000001',symbol:'SYN',currency:'USD',
   exchange:'New York',mic:'XNYS',source:'Lokaler Testkatalog'};
  await saveSecurityDirectory({format:SECURITY_CATALOG_FORMAT,source:'custom',datasetId:'v01',
   entries:[localHit,{...localHit,currency:'EUR',exchange:'Xetra',mic:'XETR'}]});
 });
 await page.reload();
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>undefined));
 await page.context().setOffline(true);
 await page.locator('#mobileNav [data-page="positions"]').click();
 const row=page.locator('.position-entry[data-position-id="usd"]');
 assert.match(await row.locator('.holding-money').innerText(),/18,00/);
 assert.equal(await page.locator('.position-entry[data-position-id="missing"] .holding-money').innerText(),'Nicht bewertet');
 await manageList(page,'positions');
 await row.locator('[data-action="edit-position"]').click();
 await page.locator('#securityGroup > summary').click();
 await page.locator('#securityQuery').fill('US0000000001');
 await page.locator('#securitySearch').click();
 await page.getByText('Mehrere Notierungen zur ISIN.',{exact:false}).waitFor();
 const results=page.locator('#securityResults [data-security]');
 assert.equal(await results.count(),2);
 assert.equal(await results.filter({hasText:'XETR'}).isDisabled(),true);
 page.once('dialog',dialog=>dialog.accept());
 await results.filter({hasText:'XNYS'}).click();
 await page.locator('#saveDialog').click();
 await page.locator('#editDialog').waitFor({state:'hidden'});
 if(!await row.locator('summary').isVisible())await manageList(page,'positions');
 await row.locator('summary').click();
 assert.match(await row.locator('.holding-facts').innerText(),/Lokaler Testkatalog/);
 assert.match(await row.locator('.holding-facts').innerText(),/Frankfurter · 2026-11-30/);
 await page.locator('[data-filter="__review"]').click();
 const review=page.locator('[data-review-position="missing"]');
 assert.match(await review.innerText(),/EUR-Wechselkurs fehlt/);
 console.log('AP46/V01: mobile offline listing, currency conflict, EUR 18, provenance and review PASS');
} finally { await browser.close(); }
