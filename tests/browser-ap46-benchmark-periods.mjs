import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {benchmarkStartGapFixture,benchmarkPeriodCsv,benchmarkPortfolio} from './ap46-benchmark-fixture.mjs';
import {localBenchmarkId,parseLocalBenchmarkCSV} from '../src/historical-csv.js';
import {backup} from '../src/model.js';

const base=process.env.ETF_SOURCE_BASE||'http://127.0.0.1:4173/';
const price='PriceReturn', adjusted='AdjustedTotalReturn';
const series=(name,type)=>parseLocalBenchmarkCSV(benchmarkPeriodCsv(name,type));

for(const engine of (process.env.ETF_SOURCE_ENGINES||'chromium').split(',')){
 const executablePath=engine==='chromium'?process.env.ETF_SOURCE_CHROMIUM:undefined;
 const browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true,executablePath});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.goto(base);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const portfolio=benchmarkPortfolio();
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(model);}finally{store.close();}
  },portfolio);
  await page.reload();

  const navigation=(name)=>page.locator('#mobileNav [data-page="'+name+'"]');
  const section=(name)=>page.locator('#sectionNav [data-section="'+name+'"]');
  async function openBenchmark(){
   await navigation('history').click();
   await section('localBenchmark').click();
  }
  const result=page.locator('#localBenchmarkResult');
  const chart=page.locator('#localBenchmarkChart');
  const identity=page.locator('#localBenchmarkIdentity');
  const selection=page.locator('#localBenchmarkSelect');
  const period=page.locator('#benchmarkPeriodLabel');
  const startRule='Start mit dem ersten gemeinsam belegten Schlusskurs';
  const scope=page.locator('#localBenchmark').getByText('Gesamtportfolio · Berichtswährung EUR',{exact:true});
  const show=message=>result.filter({hasText:message}).waitFor();
  async function upload(name,type){
   const csv=benchmarkPeriodCsv(name,type);
   await page.locator('#localBenchmarkFile').setInputFiles({name:'synthetic-vwce.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
   await page.getByRole('button',{name:'Referenz importieren'}).click();
   await page.locator('#localBenchmarkImportStatus').filter({hasText:'Referenz lokal gespeichert.'}).waitFor();
  }
  async function assertNoSpread(){
   assert.equal(await scope.isVisible(),true);
   assert.equal((await period.innerText()).includes(startRule),false);
   assert.equal(await chart.isVisible(),false);
   assert.equal(await chart.locator('.chart-plot').count(),0);
   assert.doesNotMatch(await result.innerText(),/Prozentpunkte|EUR-Index/);
  }
  async function assertIndex(end,spread,values){
   await show(end);
   await show(spread);
   assert.equal(await scope.isVisible(),true);
   assert.ok((await period.innerText()).includes(startRule));
   const points=JSON.parse(await chart.locator('.chart-plot').getAttribute('data-chart-points'));
   assert.deepEqual(points.map(point=>[point.value,point.compareValue]),values);
  }

  await openBenchmark();
  await upload('offset',price);
  await show('Gemeinsam belegt vom 30.11.2026 bis 01.12.2026.');
  assert.match(await identity.innerText(),/IE00BK5BQT80.*XETR.*Handelswährung EUR.*Price Return.*Dateizeitraum 30\.11\.2026 bis 02\.12\.2026/);
  await assertNoSpread();

  for(const [name,reason] of [
   ['disjoint','keine gemeinsamen Kurstage'],
   ['single','zweiter gemeinsamer Bewertungstag'],
   ['gap','2026-11-30: Schlusswert der Referenz fehlt.']
  ]){
   await upload(name,price);
   await show(reason);
   assert.doesNotMatch(await result.innerText(),/Gemeinsam belegter Zeitraum/);
   await assertNoSpread();
  }

  await upload('disjoint',adjusted);
  await show('keine gemeinsamen Kurstage');
  await assertNoSpread();

  await upload('offset',adjusted);
  await assertIndex(/30\.11\.2026.*01\.12\.2026.*Portfolio 110 · Referenz 115/,/−5 Prozentpunkte|-5 Prozentpunkte/,
   [['100','Period bounds: 100'],['110','Period bounds: 115']]);

  const restored={...portfolio,localBenchmarks:[series('restored',price),series('restored',adjusted)]};
  const priceId=localBenchmarkId(series('offset',price));
  await selection.selectOption(priceId);
  await show('Gemeinsam belegt vom 30.11.2026 bis 01.12.2026.');
  await navigation('more').click();
  await section('moreData').click();
  const dialog=page.waitForEvent('dialog');
  const chooser=page.waitForEvent('filechooser');
  await page.locator('#importBackup').click();
  await (await chooser).setFiles({name:'synthetic-shorter-reference.json',mimeType:'application/json',buffer:Buffer.from(backup(restored))});
  const confirm=await dialog;
  assert.match(confirm.message(),/Backup.*wiederherstellen/);
  await confirm.accept();
  await page.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();

  await openBenchmark();
  assert.equal(await selection.inputValue(),priceId);
  await show('Gemeinsam belegt vom 27.11.2026 bis 30.11.2026.');
  assert.match(await identity.innerText(),/Dateizeitraum 27\.11\.2026 bis 30\.11\.2026/);
  await assertNoSpread();
  await selection.selectOption(localBenchmarkId(series('restored',adjusted)));
  await assertIndex(/27\.11\.2026.*30\.11\.2026.*Portfolio 110 · Referenz 104/, 'Portfolio minus Referenz +6 Prozentpunkte.',
   [['100','Period bounds: 100'],['110','Period bounds: 104']]);
  const gapFixture=benchmarkStartGapFixture();
  gapFixture.model.localBenchmarks=[parseLocalBenchmarkCSV(gapFixture.csv)];
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(model);}finally{store.close();}
  },gapFixture.model);
  await page.reload();
  await openBenchmark();
  const assertDecemberIndex=()=>assertIndex('EUR-Index ab 01.12.2026 (Basis 100) bis 02.12.2026 · Portfolio 110 · Referenz 120.',/−10 Prozentpunkte|-10 Prozentpunkte/,
   [['100','Synthetic start gap: 100'],['110','Synthetic start gap: 120']]);
  await assertDecemberIndex();
  await show('Die lokale Referenzreihe beginnt am 2026-11-30.');
  assert.match(await result.innerText(),/2026-11-30:.*Historischer Schlusskurs fehlt/);
  await page.context().setOffline(true);
  await page.locator('#benchmarkCalendar').click();
  await page.locator('[data-calendar-day="2026-12-01"]').click();
  await page.locator('[data-calendar-day="2026-12-02"]').click();
  for(const width of [360,1280]){
   await page.setViewportSize({width,height:850});
   assert.match(await period.innerText(),/Gewählt: 01\.12\.2026 – 02\.12\.2026/);
   await assertDecemberIndex();
   assert.doesNotMatch(await result.innerText(),/2026-11-30/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.locator('#benchmarkPeriods [data-benchmark-range="all"]').click();
  const coverage=page.getByRole('link',{name:'Datenabdeckung im Tagesverlauf prüfen →'});
  assert.equal(await coverage.isVisible(),true);
  await coverage.click();
  await page.locator('#historyCoverage').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
  console.log('AP46_VWCE_PERIODS_PASS '+engine+' · common endpoints · zero or one shared day · missing observation · shorter restore');
 }finally{await browser.close();}
}
