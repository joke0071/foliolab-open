// Run against the local app on port 4173 with Playwright.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {twoFixture} from './flatex-two-fill-fixture.mjs';

const browser=await chromium.launch();
const isin='IE00SYNTH001',start='1999-01-01',end='1999-01-03';
const config={method:'securities',start,end,opening:{[isin]:'1'},closing:{[isin]:{quantity:'3',price:'12'}},
 prices:{[isin]:[[start,10],['1999-01-02',11]]}};
const buy={5:'1',7:'Ausführung ORDER Kauf '+isin+' 123',8:'A',9:'10'};
const other={...buy,7:'Ausführung ORDER Kauf '+isin+' 124',8:'B'};
const csv=(name,rows)=>({name,mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('depot',rows))});
const a=csv('a.csv',Array(500).fill(buy)),b=csv('b.csv',[buy,other]);
try{
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const storage=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return [await readPortfolioRecord(db),{...localStorage}];}finally{db.close();}
  });
  const open=async()=>{
   await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
   await page.locator('#openDepotPreview').click();
  };
  const run=async(files,options=config)=>{
   await page.setInputFiles('#depotConfig',{name:'config.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(options))});
   await page.setInputFiles('#depotFiles',files);
   assert.equal(await page.locator('#depotResult .chart-plot').count(),0);
   await page.click('#depotCheck');
   await page.locator('#depotStatus').filter({hasText:/gestoppt|Kalendertage/}).waitFor();
   return page.innerText('#depotStatus');
  };
  await page.goto('http://127.0.0.1:4173/');
  await ready();
  await page.evaluate(async model=>{
   await navigator.serviceWorker.ready;
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const s=new PortfolioStorage();await s.initialize();await s.save(model);s.close();
  },twoFixture().model);
  await page.reload();await ready();await open();
  const before=await storage();
  assert.ok(before[0]);
  const requests=[];
  const track=r=>requests.push(r.method());
  page.on('request',track);
  assert.match(await run([a]),/500 Zeilen.*gestoppt.*Bestandsabweichung/);
  for(const files of [[a,b],[b,a],[a,b,b]]){
   assert.match(await run(files),/3 Kalendertage/);
   assert.match(await page.innerText('#depotResult'),/36,00/);
   const plot=page.locator('#depotResult .chart-plot');
   await plot.press('ArrowLeft');
   assert.ok(await plot.locator('.chart-tooltip').isVisible());
   assert.ok(await page.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  assert.match(await run([b,csv('c.csv',[{...buy,9:'9'}])]),/TA-Nr/);
  assert.match(await run([b],{...config,prices:{}}),/Kurs fehlt/);
  assert.equal(await page.locator('#depotResult .chart-plot').count(),0);
  await page.click('#cancelDialog');
  await page.waitForSelector('#depotPreview',{state:'detached'});
  page.off('request',track);
  assert.deepEqual(requests,[]);
  assert.deepEqual(await storage(),before);
  await page.click('#openDepotPreview');await run([a,b]);
  await page.reload();await ready();
  assert.deepEqual(await storage(),before);
  await page.close();
 }
}finally{await browser.close();}
