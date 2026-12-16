import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const screenshots=process.env.PROVIDER_DETAIL_SCREENSHOTS;
const kinds=['etf','crypto','cash'];
const day=offset=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10);
const points=Array.from({length:370},(_,i)=>({date:day(369-i),total:92+i/24+Math.sin(i/4)*2}));

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===new URL(base).origin)return route.continue();
   if(url.hostname==='api.coingecko.com'&&url.pathname.endsWith('/bitcoin/market_chart')){
    return route.fulfill({json:{prices:points.map(({date,total})=>[Date.parse(date+'T12:00:00Z'),total*670])}});
   }
   return route.abort();
  });
  const page=await context.newPage();
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  await page.goto(base);await ready();
  await page.evaluate(async points=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const model=blankModel();
   model.settings.autoRefresh=false;
   for(const [id,name,type] of [['flatex','Flatex','broker'],['ledger','Ledger','wallet'],['bank','Testbank','bank']])
    model.providers.push(createProvider({id,name,type}));
   for(const [id,name,type,providerId] of [
    ['depot','Wertpapierdepot','securities','flatex'],['empty','Verrechnungskonto','checking','flatex'],
    ['wallet','Kryptowallet','wallet','ledger'],['balance','Tagesgeld','savings','bank']
   ])model.accounts.push(createAccount({id,name,type,providerId,currency:'EUR'},model));
   for(const position of [
    {id:'etf',kind:'etf',name:'Vanguard FTSE All-World',symbol:'VWCE',quantity:14,price:108,costBasisEUR:1300,providerId:'flatex',accountId:'depot'},
    {id:'crypto',kind:'crypto',name:'Bitcoin',symbol:'BTC',coinId:'bitcoin',quantity:.25,price:71000,costBasisEUR:14000,providerId:'ledger',accountId:'wallet'},
    {id:'cash',kind:'cash',name:'Guthaben',symbol:'EUR',quantity:5000,price:1,providerId:'bank',accountId:'balance'}
   ])model.positions.push(createPosition({...position,currency:'EUR'},model));
   model.priceHistories.etf={source:'CSV (selbst geprüft)',currency:'EUR',points};
   const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  },points);
  await page.reload();await ready();
  const root=page.locator('#providerOverview');
  for(const summary of await root.locator('.provider-accordion > summary').all())await summary.click();
  const position=kind=>page.locator('#positionList [data-position-id="'+kind+'"] .holding-expand');
  await root.locator('.asset-jump[data-position-id=etf]').click();
  for(const kind of kinds)if(kind!=='etf')await position(kind).locator(':scope > summary').click();
  for(const kind of ['etf','crypto'])await position(kind).locator('.chart-plot').waitFor();

  for(const width of [320,390,430,1024,1440]){
   await page.setViewportSize({width,height:980});
   for(const kind of kinds){
    const holding=position(kind),detail=holding.locator('.provider-position-detail'),stats=detail.locator('.position-detail-grid');
    assert.equal(await holding.getAttribute('open'),'');
    assert.deepEqual(await stats.locator('.position-detail-stat span').allTextContents(),kind==='cash'?['Bestand','Kurs je Einheit']:['Bestand','Kurs je Einheit','Einstandswert']);
    const style=await holding.evaluate(el=>{
     const css=getComputedStyle(el.closest('.position-entry')),grid=getComputedStyle(el.querySelector('.position-detail-grid'));
     const probe=document.createElement('span');probe.style.backgroundColor='var(--surface-container)';el.append(probe);
     const tone=getComputedStyle(probe).backgroundColor;probe.remove();
     return {background:css.backgroundColor,tone,hairline:grid.borderBlockStartWidth,statRadius:grid.borderRadius,
      inner:[...el.querySelectorAll(':scope > summary,.provider-position-detail,.position-detail-grid,.position-booking-history>summary')]
       .map(inner=>getComputedStyle(inner).backgroundColor)};
    });
    assert.equal(style.background,style.tone);
    assert.ok(style.inner.every(color=>color==='rgba(0, 0, 0, 0)'),JSON.stringify({width,kind,style}));
    assert.equal(style.hairline,'1px');assert.equal(style.statRadius,'0px');
    if(kind==='cash'){
     assert.equal(await detail.locator('.chart-plot,.position-period').count(),0);
    }else{
     const chart=await detail.locator('.chart-plot').evaluate(el=>{
      const line=getComputedStyle(el.querySelector('.series-line')),area=getComputedStyle(el.querySelector('.series-area'));
      const ring=getComputedStyle(document.querySelector('.asset-jump[data-position-id="'+el.closest('.position-entry').dataset.positionId+'"] .account-allocation svg'));
      return {opacity:Number(area.opacity),mask:area.maskImage,line:line.stroke,ring:ring.color};
     });
     assert.ok(chart.opacity>=.06&&chart.opacity<=.08&&chart.mask.startsWith('linear-gradient('));
     assert.equal(chart.line,chart.ring);
     const toolbar=detail.locator('.position-period');
     assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
     const controls=await toolbar.locator('.position-period-presets button,.position-period-more > summary:visible').evaluateAll(nodes=>nodes.map(el=>{
      const box=el.getBoundingClientRect(),css=getComputedStyle(el);
      return {left:box.left,right:box.right,top:box.top,width:box.width,height:box.height,background:css.backgroundColor,active:el.getAttribute('aria-pressed')==='true'};
     }));
     assert.equal(controls.filter(control=>control.active).length,1);
     assert.ok(controls.every(c=>c.left>=0&&c.right<=width+.5&&c.width>=44&&c.height>=44&&Math.abs(c.top-controls[0].top)<.5&&
      (c.active?c.background!=='rgba(0, 0, 0, 0)':c.background==='rgba(0, 0, 0, 0)')),JSON.stringify({width,kind,controls}));
    }
    if(screenshots)await holding.screenshot({path:`${screenshots}/${engine}-${width}-${kind}.png`});
   }
   const empty=root.locator('.provider-empty-cash-card');
   assert.match(await empty.innerText(),/Verrechnungskonto[\s\S]*EUR[\s\S]*Kein Bestand erfasst/);
   assert.equal(await empty.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+.5));
   console.log(`${engine} · ${width} px · ETF · Krypto · Guthaben · leeres Konto`);
  }
  await context.close();
 }finally{await browser.close();}
}
