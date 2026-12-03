import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {benchmarkCsv,benchmarkPortfolio,benchmarkOracle} from './ap46-benchmark-fixture.mjs';

const base=process.env.ETF_SOURCE_BASE||'http://127.0.0.1:4173/';
for(const engine of (process.env.ETF_SOURCE_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:850}});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return JSON.parse((await readPortfolioRecord(db)).raw);}finally{db.close();}
 });
 const open=async()=>{
  await page.locator('#historyChart').waitFor();
  await page.locator('#localBenchmark > summary').press('Enter');
  await page.locator('#localBenchmarkSelect').waitFor();
 };
 const upload=async csv=>{
  await page.locator('#localBenchmarkFile').setInputFiles({name:'benchmark.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await page.getByRole('button',{name:'Referenz importieren'}).press('Enter');
  await page.locator('#localBenchmarkImportStatus').filter({hasText:'Referenz lokal gespeichert.'}).waitFor();
 };
 const result=page.locator('#localBenchmarkResult');
 const plot=page.locator('#localBenchmarkChart .chart-plot');
 const indexPoints=async()=>JSON.parse(await plot.getAttribute('data-chart-points'));
 const seeded=benchmarkPortfolio();
 try{
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.goto(base);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  },seeded);
  await page.goto(new URL('?page=history',base).href);
  await open();
  await page.locator('#localBenchmark .analysis-disclosure > summary').press('Enter');
  await upload(benchmarkCsv());
  await result.filter({hasText:'Portfolio '+Math.round(benchmarkOracle.portfolio)+' · Referenz '+benchmarkOracle.reference}).waitFor();
  assert.match(await result.innerText(),/Portfolio minus Referenz 0 Prozentpunkte/);
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/VWCE.*IE00BK5BQT80.*XETR.*EUR.*Total Return/);
  assert.deepEqual((await indexPoints()).map(point=>point.value),['100','110','121']);
  assert.deepEqual((await read()).priceHistories,seeded.priceHistories);

  await upload(benchmarkCsv({end:120,name:'Alternative',symbol:'ALT',isin:'IE0000000001'}));
  await result.filter({hasText:'Portfolio minus Referenz +'+benchmarkOracle.spread+' Prozentpunkte'}).waitFor();
  const tooltip=plot.locator('.chart-tooltip');
  const compareValue=tooltip.locator('[data-chart-comparison-value]');
  await plot.focus();
  await page.keyboard.press('Home');
  await compareValue.filter({hasText:'Alternative: 100'}).waitFor();
  assert.equal(await tooltip.locator('strong').innerText(),'100');
  await page.keyboard.press('End');
  await compareValue.filter({hasText:'Alternative: 120'}).waitFor();
  assert.equal(await tooltip.locator('strong').innerText(),'121');
  await page.locator('#chartPeriods button[data-range="week"]').press('Enter');
  const rebased=await indexPoints();
  assert.deepEqual(rebased.map(point=>point.value),['100','110']);
  assert.match(rebased.at(-1).compareValue,/109,09/);
  await page.locator('#chartPeriods button[data-range="all"]').press('Enter');
  const select=page.locator('#localBenchmarkSelect');
  await select.selectOption({label:(await select.locator('option').allTextContents())[1]});
  await result.filter({hasText:'Portfolio minus Referenz 0 Prozentpunkte'}).waitFor();
  await upload(benchmarkCsv({gap:true,name:'Mit Lücke',symbol:'GAP',isin:'IE0000000002'}));
  await result.filter({hasText:/2026-11-30.*Schlusswert der Referenz fehlt/}).waitFor();
  assert.doesNotMatch(await result.innerText(),/Prozentpunkte/);
  assert.equal(await plot.count(),0);
  assert.deepEqual((await read()).priceHistories,seeded.priceHistories);

  await context.setOffline(true);
  await page.reload();
  await open();
  await result.filter({hasText:'Portfolio minus Referenz 0 Prozentpunkte'}).waitFor();
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/VWCE/);
  assert.deepEqual((await indexPoints()).map(point=>point.value),['100','110','121']);
  assert.deepEqual((await read()).priceHistories,seeded.priceHistories);
  assert.deepEqual(errors,[]);
  console.log('AP46_LOCAL_BENCHMARK_PASS '+engine+' · indices 100/110/121 · spreads 0/+1 pp · dated gap · keyboard · offline');
 }finally{
  await browser.close();
 }
}
