import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {scanPageAccessibility} from './browser-page-accessibility.mjs';
import {blankModel,backup,safeImport} from '../src/model.js';
import {buildAssetWizardDraft} from '../src/asset-wizard-core.js';
import {executeTransaction} from '../src/transactions.js';

const {draft,positionId}=buildAssetWizardDraft(blankModel(),{kind:'cash',name:'Beispielkonto',currency:'EUR',
 quantity:'100',date:'2026-03-01',providerId:'__new__',providerName:'Beispielbank',
 accountId:'__new__',accountName:'Tagesgeld',accountType:'savings'});
draft.settings.autoRefresh=false;
executeTransaction(draft,{type:'fee',date:'2026-03-02',positionId,quantity:25});
executeTransaction(draft,{type:'dividend',date:'2026-03-03',positionId,quantity:25});
const model=safeImport(JSON.parse(backup(draft)));
model.settings.autoRefresh=false;
const origin='http://127.0.0.1:4173';
const browser=await chromium.launch();
try{
 // Fresh profile, no SW. The local fixture proves the reader, not production headers.
 const proofContext=await browser.newContext(),proof=await proofContext.newPage();
 await proof.goto(origin+'/_site/x10.html');
 await proof.locator('#copy').waitFor();
 const receipt=JSON.parse(await proof.locator('#receipt').innerText());
 for(const [i,file] of ['index.html','sw.js'].entries()){
  const expected=createHash('sha256').update(await readFile(new URL('../'+file,import.meta.url))).digest('hex');
  assert.equal(receipt.responses[i].sha256,expected);assert.equal(receipt.responses[i].status,200);
 }
 assert.equal(receipt.origin,origin);assert.match(receipt.responses[1].cache,/^foliolab-open-v[0-9]+$/);
 await proofContext.close();
 const context=await browser.newContext(),page=await context.newPage();
 await context.addInitScript({path:createRequire(import.meta.url).resolve('axe-core/axe.min.js')});
 await page.goto(origin+'/tests/storage-origin.html');
 await page.evaluate(async data=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const storage=new PortfolioStorage();await storage.initialize();await storage.save(data);storage.close();
 },model);
 for(const [width,zoom,offline] of [[320,1,false],[1440,1,false],[800,2,true]]){
  await page.setViewportSize({width,height:900});
  await context.setOffline(offline);
  async function visit(path){
   await page.goto(origin+path);
   await page.locator('#mobileNav [data-page="positions"]').waitFor({state:'attached'});
   await page.evaluate(scale=>{document.documentElement.style.zoom=String(scale);},zoom);
  }
  async function fits(scope){
   const violations=await page.evaluate(scanPageAccessibility,scope);
   assert.deepEqual(violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),[]);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width '+width+', zoom '+zoom);
  }
  await visit('/?page=positions');
  const allocation=page.locator('#instrumentAllocation');
  await allocation.locator(':scope > summary').press('Enter');
  const holding=allocation.locator('.analysis-instrument>summary').first();
  await holding.waitFor();assert.match(await holding.innerText(),/100\s*%/);
  assert.equal(await holding.locator('.instrument-summary').evaluate(el=>getComputedStyle(el).display),'grid');
  await holding.press('Enter');await allocation.getByText(/Beispielbank · Tagesgeld/).waitFor();
  await fits('#instrumentAllocation');
  await visit('/?page=history#performanceDetails');
  assert.match(await page.locator('#performanceBridge').innerText(),/Anfangsvermögen.+Netto-Außenflüsse.+Ergebnis.+Endvermögen/);
  await page.locator('#riskDisclosure>summary').press('Enter');
  const plot=page.locator('#riskAnalysis .chart-plot');await plot.waitFor();await plot.press('ArrowLeft');
  assert.ok(await plot.evaluate(el=>{
   const area=el.getBoundingClientRect(),svg=el.querySelector('svg').getBoundingClientRect();
   return Math.abs(area.height-svg.height)<=1&&Math.abs(area.width-svg.width)<=1;
  }),'Diagrammkurve und Tastaturmarker verwenden dieselbe Zeichenfläche');
  assert.match(await page.locator('#riskAnalysis').innerText(),/−?[-]?25\s*%/);
  assert.match(await page.locator('#riskAnalysis').innerText(),/2 Tage seit dem Hoch/);
  await fits('#performanceDetails');
  await visit('/?page=bookings#bookingIncomeDetails');
  await page.locator('#incomeYear').selectOption('2026');
  await page.getByText('Erträge nach Monat',{exact:true}).press('Enter');
  assert.match(await page.locator('.income-periods').innerText(),/März 2026[\s\S]*25,00/);
  await fits('#bookingIncome');
  if(!offline){await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>navigator.serviceWorker.controller);}
 }
 console.log('Portfolioanalyse: Restore, 320/1440 px, 200 % CSS-Zoom, Tastatur und Offline-Neustart bestanden.');
}finally{await browser.close();}
