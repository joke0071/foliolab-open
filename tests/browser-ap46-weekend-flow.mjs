import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {weekendBenchmarkCsv,weekendPortfolio,weekendReferenceName} from './ap46-weekend-flow-fixture.mjs';

const base=new URL(process.env.ETF_SOURCE_BASE||'http://127.0.0.1:4173/');
const results={
 proved:{portfolio:'121',spread:'+1'},
 unvalued:null,
 internal:{portfolio:'126',spread:'+6'}
};

for(const engine of (process.env.ETF_SOURCE_ENGINES||'chromium').split(',')){
 const executablePath=engine==='chromium'?process.env.ETF_SOURCE_CHROMIUM:undefined;
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true,executablePath});
 try{
  for(const [scenario,expected] of Object.entries(results)){
   const context=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:'block'});
   try{
    await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
    await page.goto(base.href);
    await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
    await page.evaluate(async model=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage();
     try{await store.initialize();await store.save(model);}finally{store.close();}
    },weekendPortfolio(scenario));
    await page.reload();
    await page.locator('#mobileNav [data-page="history"]').click();
    await page.locator('#sectionNav [data-section="localBenchmark"]').click();
    const result=page.locator('#localBenchmarkResult');
    const chart=page.locator('#localBenchmarkChart');
    const show=text=>result.filter({hasText:text}).waitFor();
    async function upload(type){
     await page.locator('#localBenchmarkFile').setInputFiles({name:'synthetic-weekend-vwce.csv',mimeType:'text/csv',
      buffer:Buffer.from(weekendBenchmarkCsv(type))});
     await page.getByRole('button',{name:'Referenz importieren'}).click();
     await page.locator('#localBenchmarkImportStatus').filter({hasText:'Referenz lokal gespeichert.'}).waitFor();
    }
    async function noSpread(){
     assert.equal(await chart.locator('.chart-plot').count(),0);
     assert.doesNotMatch(await result.innerText(),/Prozentpunkte|EUR-Index/);
    }
    const missing='2026-11-28: Bewertung an einer Geldflussgrenze unvollständig.';
    await upload('AdjustedTotalReturn');
    if(expected){
     await show('EUR-Index ab 27.11.2026 (Basis 100) bis 30.11.2026 · Portfolio '+expected.portfolio+' · Referenz 120.');
     await show('Portfolio minus Referenz '+expected.spread+' Prozentpunkte.');
     const points=JSON.parse(await chart.locator('.chart-plot').getAttribute('data-chart-points'));
     assert.deepEqual(points.map(point=>[point.value,point.compareValue]),[
      ['100',weekendReferenceName+': 100'],[expected.portfolio,weekendReferenceName+': 120']
     ]);
    }else{
     await show(missing);
     await noSpread();
    }
    await upload('PriceReturn');
    await show('Diese Price-Return-Reihe enthält keine reinvestierten Erträge.');
    await show(expected?'Gemeinsam belegt vom 27.11.2026 bis 30.11.2026.':missing);
    await noSpread();
    assert.deepEqual(errors,[]);
    console.log('AP46_WEEKEND_FLOW_PASS '+engine+' '+scenario);
   }finally{await context.close();}
  }
 }finally{await browser.close();}
}
