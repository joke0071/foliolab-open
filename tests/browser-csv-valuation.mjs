import {settlements} from './browser-first-csv.mjs';
import assert from 'node:assert/strict';
import {depot,flatexCash,bitpanda,bitpandaCreditFile,bitpandaCreditRow,bitpandaDependentPurchase} from './p0-multi-csv-fixture.mjs';

const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{return await readPortfolioRecord(db);}finally{db.close();}
});
const ready=p=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));

export async function csvValuationBrowser(browser,base){
 const site='https://csv-valuation.example.test/';
 const deposit={...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'};
 const gap=bitpandaCreditFile([deposit,{...bitpandaDependentPurchase,'Tax Fiat':'2'}]);
 const fund=[depot,flatexCash].map(f=>({...f,buffer:Buffer.from(f.buffer.toString().replaceAll('IE00SYNTH001','IE00BK5BQT80'))}));
 const files=new Map();
 for(const mode of ['fund','quote','off','undo','cash']){
  const ctx=await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});
  const p=await ctx.newPage(),requests=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  let release;
  const delay=new Promise(resolve=>{release=resolve;});
  try{
   await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(site).origin){
     // A WebKit file read can expose a blob: URL with the page's origin.
     // Its pathname is an absolute URL. Only the browser can read that blob.
     if(url.protocol==='blob:')return route.continue();
     assert.equal(url.protocol,'https:');
     const target=new URL(base);
     target.pathname=url.pathname;
     target.search=url.search;
     const path=target.href;
     if(!files.has(path)){
      const response=await fetch(target,{redirect:'error'});
      files.set(path,{status:response.status,contentType:response.headers.get('content-type'),body:Buffer.from(await response.arrayBuffer())});
     }
     return route.fulfill(files.get(path));
    }
    if(mode==='fund'&&url.hostname==='www.alphavantage.co'){
     requests.push(url);
     const date=offset=>new Date(Date.now()-offset*864e5).toISOString().slice(0,10);
     return route.fulfill({json:{'Meta Data':{'2. Symbol':'VWCE.DEX','3. Last Refreshed':date(0),currency:'EUR'},
      'Time Series (Daily)':{[date(1)]:{'4. close':'130'},[date(0)]:{'4. close':'140'}}}});
    }
    if(url.hostname!=='api.coingecko.com')return route.abort();
    requests.push(url);
    if(mode==='undo')await delay;
    const day=86400000,today=Math.floor(Date.now()/day)*day;
    return route.fulfill({json:url.pathname.endsWith('market_chart')?
     {prices:[[today-day,1000],[today,1100]]}:{ethereum:{eur:1200,last_updated_at:Math.floor(Date.now()/1000)}}});
   });
   await p.goto(site);await ready(p);
   if(mode==='off'||mode==='fund'){
    await p.evaluate(async mode=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage(),m=await store.initialize();
     if(mode==='off')m.settings.autoRefresh='off';
     else m.settings.alphaVantageKey='synthetic';
     await store.save(m);store.close();
    },mode);
    await p.reload();await ready(p);
   }
   const before=await read(p);
   const pick=async selector=>{
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator(selector).click()]);
    await chooser.setFiles(mode==='fund'?fund:[mode==='cash'?gap:bitpanda]);
    if(selector!=='#openCSVImport')await p.locator('[data-csv-summary]').waitFor();
   };
   await p.locator('#dashboardAddAsset').click();
   await pick('#setupDialog [data-setup=csv]');
   assert.deepEqual(await read(p),before);assert.equal(requests.length,0);
   if(mode==='cash')await p.locator('[data-cash-review]').waitFor();
   await p.locator('#saveDialog').click();
   await p.locator('#editDialog').waitFor({state:'hidden'});
   const saved=await read(p);
   assert.equal(saved.revision,(before?.revision??0)+1);
   assert.equal(JSON.parse(saved.raw).bookings.length,mode==='fund'?3:1);
   if(mode==='fund'){
    await p.locator('#mobileNav [data-page=more]').click();
    await p.locator('#sectionNav [data-section=moreSources]').click();
    await p.locator('#csvValuationStatus').filter({hasText:'1 Kursreihe'}).waitFor();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    assert.equal(requests.length,1);
    assert.equal(requests[0].searchParams.get('symbol'),'VWCE.DEX');
    assert.deepEqual([...requests[0].searchParams.keys()].sort(),['apikey','function','outputsize','symbol']);
    assert.match(await p.locator('#totalValue').textContent(),/280,00/);
    await settlements(p,true);
    assert.match(await p.locator('#totalValue').textContent(),/358,25/);
    await settlements(p,false);
    assert.equal(JSON.parse(saved.raw).positions.find(p=>p.isin).priceExact,'0');
    assert.deepEqual(await read(p),saved);
    // The previous try consumed the automatic budget. Reload must use only
    // the existing verified local EOD cache, including the original series.
    await p.reload();await ready(p);
    await p.locator('#mobileNav [data-page=more]').click();
    await p.locator('#sectionNav [data-section=moreSources]').click();
    await p.locator('#csvValuationStatus').filter({hasText:'Automatischer Abruf pausiert'}).waitFor();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    assert.match(await p.locator('#totalValue').textContent(),/280,00/);
    await settlements(p,true);
    assert.match(await p.locator('#totalValue').textContent(),/358,25/);
    await settlements(p,false);
    assert.match(await p.locator('#csvValuationStatus').textContent(),/1 Kursreihe/);
    assert.equal(requests.length,1);assert.deepEqual(await read(p),saved);
    await p.locator('#mobileNav [data-page=bookings]').click();
   }else if(mode==='cash'){
    assert.doesNotMatch(await p.locator('#totalHint').textContent(),/Kontostand offen/);
    await settlements(p,true);
    assert.match(await p.locator('#totalHint').textContent(),/Kontostand offen/);
    assert.doesNotMatch(await p.locator('#totalValue').textContent(),/200/);
    assert.equal(requests.length,0);
   }else if(mode==='off'){
    await p.locator('#mobileNav [data-page=more]').click();
    await p.locator('#sectionNav [data-section=moreSources]').click();
    await p.locator('#csvValuationStatus').filter({hasText:'Automatische Kurse sind aus'}).waitFor();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    assert.equal(requests.length,0);assert.match(await p.locator('#totalValue').textContent(),/Nicht bewertet/);
   }else if(mode==='quote'){
    await p.locator('#mobileNav [data-page=more]').click();
    await p.locator('#sectionNav [data-section=moreSources]').click();
    await p.locator('#csvValuationStatus').filter({hasText:'1 Kursreihe'}).waitFor();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    assert.match(await p.locator('#totalValue').textContent(),/150,00/);
    assert.equal(requests.length,2);
    assert.equal(requests[0].searchParams.get('ids'),'ethereum');
    assert.equal(requests[1].pathname,'/api/v3/coins/ethereum/market_chart');
    assert.equal(JSON.parse(saved.raw).positions[0].coinId,'ethereum');
    assert.deepEqual(await read(p),saved);
    await p.locator('#providerOverview .provider-accordion>summary').first().click();
    const asset=p.locator('#providerOverview button.asset-jump[data-asset-kind="crypto"]');
    await asset.click();
    await p.locator('#positionList [data-csv-ratios]').waitFor();
    assert.match(await p.locator('.holding-expand[open]').textContent(),/Einstandswert nicht hinterlegt – Renditekennzahlen offen/);
    assert.match((await p.locator('#positionList [data-csv-ratios]').textContent()).replace(/\s/g,''),/Depotgewicht.*100,00%/);
    await p.locator('#mobileNav [data-page=history]').click();
    await p.locator('#historyCoverage > summary').click();
    const journal=p.locator('#coverageEvidence [data-daily-journal]');
    await journal.waitFor();
    assert.match(await journal.textContent(),/Nettozuflüsse seit Beginn 0,00.*FIFO-Einstand der Anlagen offen.*Buchgewinn offen/);
    assert.deepEqual(await read(p),saved);
    await p.goto(site+'?page=bookings');await ready(p);
    await pick('#openCSVImport');
    await p.waitForFunction(()=>document.querySelector('#bookingImportResult').textContent.includes('0 Änderungen')||
     document.querySelector('[data-csv-summary]')?.textContent.includes('0 Buchungen neu'));
    if(await p.locator('#editDialog').isVisible()){
     assert.ok(await p.locator('#saveDialog').isHidden());await p.keyboard.press('Escape');
     await p.locator('#editDialog').waitFor({state:'hidden'});
    }
    assert.deepEqual(await read(p),saved);
   }else{
    await p.locator('#mobileNav [data-page=more]').click();
    await p.locator('#sectionNav [data-section=moreSources]').click();
    await p.locator('#csvValuationStatus').filter({hasText:'Kursabfrage läuft'}).waitFor();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    await p.locator('#mobileNav [data-page=bookings]').click();
   }
   if(mode==='quote'||mode==='undo'||mode==='fund'){
    await p.locator('#undoBookingAction').click();
    await p.locator('#undoBookingAction').waitFor({state:'hidden'});
    release();
    await p.locator('#mobileNav [data-page=dashboard]').click();
    const undone=await read(p);
    assert.equal(undone.revision,saved.revision+1);
    assert.equal(JSON.parse(undone.raw).positions.length,0);
    assert.equal(await p.locator('#csvValuationStatus').isVisible(),false);
    assert.doesNotMatch(await p.locator('#totalValue').textContent(),/150,00/);
   }
   assert.deepEqual(errors,[]);
  }finally{release();await ctx.unrouteAll({behavior:'wait'});await ctx.close();}
 }
}
