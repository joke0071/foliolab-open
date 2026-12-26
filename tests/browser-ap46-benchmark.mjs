import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {benchmarkCsv,benchmarkPortfolio,benchmarkOracle,historicalBenchmark,historicalBenchmarkFixture} from './ap46-benchmark-fixture.mjs';

const base=process.env.ETF_SOURCE_BASE||'http://127.0.0.1:4173/';
for(const engine of (process.env.ETF_SOURCE_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:850}});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const record=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const read=async()=>JSON.parse((await record()).raw);
 const seed=model=>page.evaluate(async snapshot=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage();await store.initialize();await store.save(snapshot);store.close();
 },model);
 const history=new URL('?page=history#localBenchmark',base).href;
 const assertFocus=id=>page.waitForFunction(value=>document.activeElement?.id===value,id,{timeout:6000});
 const activeSection=id=>page.waitForFunction(value=>{
  const active=document.querySelector('#sectionNav [aria-current="page"]');
  return active?.dataset.section===value&&active===document.activeElement;
 },id,{timeout:6000});
 const assertFits=()=>page.evaluate(()=>{
  if(document.documentElement.scrollWidth>innerWidth)throw Error('Horizontal page overflow');
 });
 const open=async()=>{
  await page.locator('#localBenchmark').waitFor();
  await page.locator('#localBenchmarkSelect').waitFor();
 };
 const upload=async (csv,feedback='Referenz lokal gespeichert.')=>{
  await page.locator('#localBenchmarkFile').setInputFiles({name:'benchmark.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await page.getByRole('button',{name:'Referenz importieren'}).press('Enter');
  await page.locator('#localBenchmarkImportStatus').filter({hasText:feedback}).waitFor();
 };
 const result=page.locator('#localBenchmarkResult');
 const plot=page.locator('#localBenchmarkChart .chart-plot');
 const indexPoints=async()=>JSON.parse(await plot.getAttribute('data-chart-points'));
 const seeded=benchmarkPortfolio();
 try{
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.goto(base);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.goto(history);
  await page.locator('#historyStartTitle').waitFor();
  await assertFocus('historyStartTitle');
  assert.deepEqual(await page.locator('#historyChart li strong').allTextContents(),['Tagesverlauf','Rendite','Simulation','Benchmark']);
  for(const id of ['localBenchmark','historyDiagram','sectionNav']){
   assert.equal(await page.locator('#'+id).evaluate(el=>el.offsetHeight),0,id);
  }
  await assertFits();
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await seed(seeded);
  await page.reload();
  await open();
  const portfolioOnly=({localBenchmarks,...portfolio})=>portfolio;
  const baseline=portfolioOnly(await read());
  await result.filter({hasText:'Importiere eine lokale Referenz-CSV.'}).waitFor();
  assert.equal(await page.locator('#localBenchmarkChart').evaluate(el=>el.offsetHeight),0);
  await upload(benchmarkCsv());
  await result.filter({hasText:'Portfolio '+Math.round(benchmarkOracle.portfolio)+' · Referenz '+benchmarkOracle.reference}).waitFor();
  assert.match(await result.innerText(),/Portfolio minus Referenz 0 Prozentpunkte/);
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/VWCE.*IE00BK5BQT80.*XETR.*Handelswährung EUR.*Fondsbasiswährung USD.*Total Return \(reinvestierte Erträge\) laut CSV/);
  assert.match(await page.locator('#localBenchmarkSelect option:checked').innerText(),/Total Return \(reinvestierte Erträge\) laut CSV/);
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/Dateizeitraum 27\.11\.2026 bis 01\.12\.2026/);
  assert.match(await result.innerText(),/27\.11\.2026.*01\.12\.2026/);
  assert.deepEqual((await indexPoints()).map(point=>point.value),['100','110','121']);
  assert.deepEqual((await read()).priceHistories,seeded.priceHistories);

  await upload(benchmarkCsv({end:120,name:'Alternative',symbol:'ALT',isin:'IE0000000001'}));
  await result.filter({hasText:'Portfolio minus Referenz +'+benchmarkOracle.spread+' Prozentpunkte'}).waitFor();
  const tooltip=plot.locator('.chart-tooltip');
  const compareValue=tooltip.locator('[data-chart-comparison-value]');
  await plot.focus();
  await page.keyboard.press('Home');
  await compareValue.filter({hasText:'Alternative: 100'}).waitFor();
  await tooltip.locator('strong').waitFor();
  assert.equal(await tooltip.locator('strong').textContent(),'100');
  await page.keyboard.press('End');
  await compareValue.filter({hasText:'Alternative: 120'}).waitFor();
  await tooltip.locator('strong').waitFor();
  assert.equal(await tooltip.locator('strong').textContent(),'121');
  await page.locator('#benchmarkPeriods button[data-benchmark-range="week"]').press('Enter');
  const rebased=await indexPoints();
  assert.deepEqual(rebased.map(point=>point.value),['100','110']);
  assert.match(rebased.at(-1).compareValue,/109,09/);
  for(const width of [320,390]){
   await page.setViewportSize({width,height:850});
   await assertFits();
   assert.ok(await plot.evaluate(el=>el.getBoundingClientRect().width>100),'Readable plot at '+width+'px');
   assert.equal(await page.locator('#historyOverview').evaluate(el=>el.offsetHeight),0);
   assert.equal(await page.locator('#historyValueAmount').isVisible(),false);
  }
  const calendar=page.locator('#benchmarkCalendar');
  await calendar.press('Enter');
  await page.locator('#historyCalendarPanel').waitFor();
  await page.keyboard.press('Escape');
  await assertFocus('benchmarkCalendar');
  await calendar.press('Enter');
  if(!await page.locator('[data-calendar-day="2026-11-30"]').count())await page.locator('#historyCalendarPrev').click();
  await page.locator('[data-calendar-day="2026-11-30"]').click();
  await page.locator('#historyCalendarNext').click();
  await page.locator('[data-calendar-day="2026-12-01"]').click();
  await assertFocus('benchmarkCalendar');
  assert.match(await page.locator('#benchmarkPeriodLabel').innerText(),/30\.11\.2026.*01\.12\.2026/);
  const tab=id=>page.locator('#sectionNav [data-section="'+id+'"]');
  await tab('localBenchmark').press('Home');
  await tab('historyDiagram').press('Enter');
  await activeSection('historyDiagram');
  await tab('historyDiagram').press('ArrowRight');
  await tab('performanceDetails').press('Enter');
  await activeSection('performanceDetails');
  assert.match(await page.locator('#performancePeriod').innerText(),/30\.11\.2026/);
  await tab('portfolioProjection').click();
  await activeSection('portfolioProjection');
  await page.goBack();
  await activeSection('performanceDetails');
  await page.goForward();
  await activeSection('portfolioProjection');
  await tab('localBenchmark').click();
  await activeSection('localBenchmark');
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/Alternative/);
  assert.match(await result.innerText(),/109,09/);
  await page.locator('#benchmarkPeriods button[data-benchmark-range="all"]').press('Enter');
  const select=page.locator('#localBenchmarkSelect');
  await select.selectOption({label:(await select.locator('option').allTextContents())[1]});
  await result.filter({hasText:'Portfolio minus Referenz 0 Prozentpunkte'}).waitFor();
  await upload(benchmarkCsv({gap:true,name:'Mit Lücke',symbol:'GAP',isin:'IE0000000002'}));
  await result.filter({hasText:/2026-11-30.*Schlusswert der Referenz fehlt/}).waitFor();
  assert.doesNotMatch(await result.innerText(),/Prozentpunkte/);
  assert.equal(await plot.count(),0);
  assert.deepEqual((await read()).priceHistories,seeded.priceHistories);

  await upload(benchmarkCsv({type:'PriceReturn',name:'Kursreihe',symbol:'PRC',isin:'IE0000000003'}));
  await result.filter({hasText:'Price-Return-Reihe'}).waitFor();
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/Price Return \(ohne reinvestierte Erträge\) laut CSV/);
  assert.equal(await plot.count(),0);
  await page.locator('#localBenchmarkRemove').press('Enter');
  await page.locator('#localBenchmarkImportStatus').filter({hasText:'Referenz entfernt.'}).waitFor();
  await assertFocus('localBenchmarkSelect');

  // Reload the app shell at its regular history entry, then select Benchmark offline.
  await page.goto(new URL('?page=history',base).href);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator('#sectionNav [data-section="localBenchmark"]').click();
  await open();
  await result.filter({hasText:'Portfolio minus Referenz 0 Prozentpunkte'}).waitFor();
  assert.match(await page.locator('#localBenchmarkIdentity').innerText(),/VWCE/);
  assert.deepEqual((await indexPoints()).map(point=>point.value),['100','110','121']);
  const referenceCount=(await read()).localBenchmarks.length;
  await upload(benchmarkCsv().replace('TotalReturn','NAV'),'Ein Fonds-NAV ist kein Börsenkurs.');
  await upload(benchmarkCsv().replace(';110;',';$110;'),/Currency enthält die Handelswährung/);
  await upload(benchmarkCsv({currency:'USD'}),/IE00BK5BQT80.*Handelswährung EUR/);
  assert.equal((await read()).localBenchmarks.length,referenceCount);
  assert.deepEqual((await indexPoints()).map(point=>point.value),['100','110','121']);
  assert.deepEqual(portfolioOnly(await read()),baseline);
  await context.setOffline(false);
  const withPortfolioGap=await read();
  const prices=withPortfolioGap.priceHistories.existing;
  prices.points=prices.points.filter(point=>point.date!=='2026-11-30');
  await seed(withPortfolioGap);
  await page.reload();
  await open();
  await result.filter({hasText:/2026-11-30.*Geldflussgrenze.*Historischer Schlusskurs fehlt/}).waitFor();
  assert.doesNotMatch(await result.innerText(),/Prozentpunkte/);
  assert.equal(await page.locator('#localBenchmarkChart').evaluate(el=>el.offsetHeight),0);
  await page.getByRole('link',{name:'Datenabdeckung im Tagesverlauf prüfen →'}).click();
  await page.locator('#historyCoverage[open]').waitFor();

  const historical=historicalBenchmarkFixture(),{full,partial}=historicalBenchmark;
  await seed(historical.model);
  await page.goto(history);
  await page.reload();
  await open();
  const historicalBaseline=portfolioOnly(await read());
  const assertHistoricalComparison=async (dates,oracle)=>{
   await result.filter({hasText:dates}).waitFor();
   assert.match(await result.innerText(),new RegExp(`Portfolio ${oracle.portfolio} · Referenz ${oracle.reference}`));
   assert.ok((await result.innerText()).includes(`Portfolio minus Referenz +${oracle.spread} Prozentpunkte`));
   const points=await indexPoints();
   assert.equal(points[0].value,'100');
   assert.equal(points.at(-1).value,String(oracle.portfolio));
   assert.equal(points.at(-1).compareValue,'Synthetic historical VWCE: '+oracle.reference);
  };
  await upload(historical.csvWithGap);
  await assertHistoricalComparison(/26\.07\.2019.*29\.05\.2020/,partial);
  assert.match(await result.innerText(),/2020-06-02: Schlusswert der Referenz fehlt/);
  await page.locator('#localBenchmarkRemove').press('Enter');
  await page.locator('#localBenchmarkImportStatus').filter({hasText:'Referenz entfernt.'}).waitFor();
  await upload(historical.csv.replace(historicalBenchmark.first,'2019-07-23'),/25\.07\.2019 bis 31\.12\.2028/);
  assert.deepEqual((await read()).localBenchmarks,[]);
  const check=page.locator('#localBenchmarkControl');
  const control=async csv=>check.setInputFiles({name:'control.csv',mimeType:'text/csv',
   buffer:Buffer.from(csv.replaceAll('Synthetic historical VWCE','Synthetic control'))});
  const untouched=await record();
  await context.setOffline(true);
  await control(historical.csvWithGap);
  await upload(historical.csv,/2020-06-02.*Prüfdatei/);
  assert.deepEqual(await record(),untouched);
  await control(historical.csv.replace(';80;',';80.01;'));
  await upload(historical.csv,/2019-07-25.*weichen ab/);
  assert.deepEqual(await record(),untouched);
  await control(historical.csv);
  await upload(historical.csv,/Referenz lokal gespeichert.*1533 übereinstimmende.*2019-07-25.*2025-08-01/);
  const paired=await record();
  assert.equal(paired.revision,untouched.revision+1);
  assert.doesNotMatch(paired.raw,/Synthetic control/);
  assert.equal(await check.evaluate(e=>e.files.length),0);
  await control(historical.csv);
  await upload(historical.csv,/Referenz bereits vorhanden.*1533 übereinstimmende/);
  assert.deepEqual(await record(),paired);
  await assertFits();
  await context.setOffline(false);
  await assertHistoricalComparison(/26\.07\.2019.*31\.07\.2025/,full);
  const identity=page.locator('#localBenchmarkIdentity');
  assert.match(await identity.innerText(),/Adjustierter Schlusskurs \(reinvestierte Erträge\) laut CSV.*Dateizeitraum 25\.07\.2019 bis 01\.08\.2025/);
  assert.deepEqual(portfolioOnly(await read()),historicalBaseline);

  await page.goto(new URL('?page=history',base).href);
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator('#sectionNav [data-section="localBenchmark"]').click();
  await open();
  await assertHistoricalComparison(/26\.07\.2019.*31\.07\.2025/,full);
  assert.deepEqual((await read()).localBenchmarks[0].points.map(point=>point.date),historical.dates);
  assert.deepEqual(portfolioOnly(await read()),historicalBaseline);
  assert.deepEqual(errors,[]);
  console.log('AP46_LOCAL_BENCHMARK_PASS '+engine+' · dated coverage and gap · listing/NAV · indices 100/110/121 · spreads 0/+1 pp · keyboard · offline · portfolio unchanged');
  console.log('AP46_HISTORICAL_VWCE_PASS '+engine+' · six-year CSV · 2019–2025 overlap · 2020-06-02 gap · indices 130/128 · +2 pp · offline · portfolio unchanged');
 }finally{
  await browser.close();
 }
}
