import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {indicators} from '../src/market-indicators.js';
import {openPositionFilters,revealAction} from './browser-disclosures.mjs';

for(const name of (process.env.OVERVIEW_ENGINES||process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[name].launch();
 try{
  const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:850}});
  const errors=[],requests=[];
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  page.on('pageerror',error=>errors.push(error.message));
  const now=Date.parse('2026-11-29T12:00Z');
  await page.clock.setFixedTime(now);
  const rows=indicators.map(({id,primary:[provider,series]},i)=>({
   id,provider,series,value:[54,23.5,3.8,121,3520,103500,42][i],observed:'2026-11-29',
   fetched:new Date(now).toISOString(),expires:now+3600000,
   range:i===0||i===6?{low:0,high:100}:{low:[0,14,0,96,1510,62350][i],high:[0,30,6,130,4220,122330][i],lowDate:'2026-02-02',highDate:'2026-10-10'}
  }));
  Object.assign(rows[0],{momentum:.05,volatility:.2});
  const base='http://127.0.0.1:4173/';
  // WebKit can bypass Playwright routing on a worker-controlled reload.
  // Mock only the market GET at the app's fetch boundary, retaining the real worker and cache.
  await page.exposeFunction('overviewMarketReport',url=>{requests.push(url);return {version:1,rows};});
  await page.addInitScript(()=>{
   const fetch=window.fetch.bind(window);
   window.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input,location.href);
    if(url.href===location.origin+'/api/market'&&new Request(input,init).method==='GET')
     return new Response(JSON.stringify(await window.overviewMarketReport(url.href)),{headers:{'Content-Type':'application/json'}});
    return fetch(input,init);
   };
  });
  await page.route(url=>url.origin!==new URL(base).origin||url.pathname==='/api/market',route=>{
   errors.push('unexpected external or unmocked market request');return route.abort();
  });
  const el=selector=>page.locator(selector);
  const ready=()=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const reload=async()=>{await page.reload();await ready();};
  const capture=async label=>{
   if(!process.env.OVERVIEW_SHOTS)return;
   // Let Chromium's native tap highlight fade before capturing the resting state.
   await page.waitForTimeout(250);
   await page.screenshot({path:process.env.OVERVIEW_SHOTS+'/'+name+'-'+label+'.png',fullPage:false,animations:'disabled'});
  };
  const state=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const setup=async mode=>{
   await page.evaluate(async mode=>{
    const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
    const {executeTransaction}=await import('/src/transactions.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const m=blankModel();m.settings.autoRefresh=false;
    const date=i=>new Date(Date.parse('2026-11-29')-((mode==='old'?60:0)+13-i)*864e5).toISOString().slice(0,10);
    for(const [kind,provider,type,label,quantity,price] of [
     ['etf','Musterdepot','securities','Weltfonds mit besonders langem synthetischem Positionsnamen',1000,1234],
     ['crypto','Testbörse','exchange','Testmünze',12,8000],['cash','Beispielbank','checking','Reserve',58000,1]
    ]){
     m.providers.push(createProvider({id:kind,name:provider}));
     m.accounts.push(createAccount({id:kind,name:label,type,providerId:kind},m));
     m.positions.push(createPosition({id:kind,name:label,kind,providerId:kind,accountId:kind,quantity:0,price,updatedAt:'2026-11-29T10:00:00Z'},m));
     executeTransaction(m,{type:kind==='cash'?'deposit':'deliver_in',positionId:kind,date:date(0),quantity,
      ...(kind==='cash'?{unitPrice:1}:{opening:{boundary:'start',marketValueEUR:String(price*quantity)}})});
     if(kind!=='cash'&&mode!=='missing')m.priceHistories[kind]={currency:'EUR',source:'CSV (selbst geprüft)',
      points:[-95,-80,-86,-50,-65,-41,-60,-35,-42,-35,-20,-22,-9,0].flatMap((offset,i)=>
       kind==='etf'&&((mode==='gap'&&i===9)||(mode==='boundary'&&i===7))?[]:[{date:date(i),total:price+offset}])};
    }
    const storage=new PortfolioStorage();await storage.initialize();await storage.save(m);storage.close();
   },mode);
   await reload();
  };
  const fits=async label=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label);
  const nav=async tab=>{
   const button=el('[data-page='+tab+']:visible');await button.click();
   assert.equal(await button.getAttribute('aria-current'),'page');
   assert.equal(await el('[data-page][aria-current=page]:visible').count(),1);
   await fits(tab);
  };
  await page.goto(base);await ready();
  assert.ok(await el('#dashboardAddAsset').isVisible());
  const market=el('[data-overview-mode=market]'),depot=el('[data-overview-mode=depot]');
  assert.deepEqual(requests,[]);
  for(const width of [320,360,390,412]){
   await page.setViewportSize({width,height:850});
   assert.ok(await el('#setupMarket').isHidden());
   await market.press('Enter');
   await page.waitForFunction(()=>document.querySelector('#marketPanel .market-cell b')?.textContent==='54');
   assert.equal(await el('#marketPanel .market-cell:visible').count(),7);
   assert.equal(await el('#marketHeading:visible,#setupMarket h3:visible').count(),1);
   await fits('empty market '+width);
   await depot.press('Enter');
   assert.ok(await depot.evaluate(button=>button===document.activeElement));
   assert.ok(await el('#setupMarket').isHidden());
   assert.equal(await el('.market-cell:visible').count(),0);
   assert.ok(await el('#dashboardRestore').isVisible());
  }
  for(const mode of ['missing','gap','full']){
   await setup(mode);
   const before=await state(),total=await el('#totalValue').innerText();
   assert.match(total,/1.388.000/);
   assert.equal(await el('.dashboard-history').isVisible(),mode!=='missing');
   assert.equal(await el('#miniReview').isVisible(),mode!=='full');
   if(mode==='gap'){
    assert.equal(await el('#dashboardChange').innerText(),'–');
    assert.equal(await el('#miniChart .series-estimate,#miniChart .series-observation-link').count(),0);
    assert.equal((await el('#miniChart .series-line').getAttribute('d')).match(/M/g).length,2);
    assert.equal(await el('#miniChart .chart-plot').evaluate(e=>JSON.parse(e.dataset.chartPoints).length),13);
   }
   if(mode==='full')assert.match(await el('#dashboardChange').innerText(),/96.140,00/);
   for(const width of [320,360,390,412,768,1280,1440]){
    await page.setViewportSize({width,height:900});
    for(const theme of ['light','dark']){
     await page.emulateMedia({colorScheme:theme});
     for(const button of [depot,market]){
      const isMarket=button===market;
      if(width>=1100)await button.click();else await button.tap();
      await page.evaluate(()=>scrollTo(0,0));
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await el('.market-cell:visible').count(),isMarket?7:0);
      assert.equal(await el('.summary-classes b:visible').count(),3);
      assert.equal(await el('.summary-classes small:last-child:visible').count(),3);
      await fits([mode,width,theme,isMarket].join(' '));
      if(isMarket){
       await page.waitForFunction(()=>document.querySelector('.market-cell b').textContent==='54');
       const panel=await el('#marketPanel').boundingBox();
       const allocation=await el('#allocationHead').boundingBox();
       const left=await el(mode==='missing'?'.dashboard-side':'.dashboard-history').boundingBox();
       if(width>=1100){
        assert.ok(left.x+left.width<=panel.x&&Math.abs(left.y-panel.y)<1);
        assert.ok(left.width/panel.width>1.5&&left.width/panel.width<1.9);
       }else assert.ok(panel.y+panel.height<=allocation.y+1);
       assert.equal(await el('.market-cell small:visible').count(),width>=1100?14:0);
       if(mode==='missing'&&width===320&&theme==='light'){
        assert.ok(await el('#marketHint').isVisible());
        await el('.market-cell').first().tap();
        assert.match(await el('#marketSheet').innerText(),/Feste Indexgrenzen.*100/);
        await page.keyboard.press('Escape');
        assert.ok(await el('#marketHint').isHidden());
       }
      }
      if([320,390,1440].includes(width))await capture([mode,width,theme,isMarket?'market':'depot'].join('-'));
      if(mode==='full'&&isMarket&&[390,1440].includes(width)){
       const violations=await page.evaluate(async()=> (await axe.run({include:['#mobileHeader','#dashboardPage']},
        {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]));
       assert.deepEqual(violations,[]);
      }
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      await fits('200% '+width);
      if(mode==='full'&&isMarket&&[320,1440].includes(width))await capture(width+'-'+theme+'-large');
      await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
     }
    }
   }
   const btc=el('.market-cell').nth(5);
   await page.keyboard.press('Tab');await btc.focus();
   assert.ok(await btc.evaluate(n=>n.matches(':focus-visible')&&getComputedStyle(n).outlineStyle!=='none'));
   await btc.press('Enter');
   assert.match(await el('#marketSheet').innerText(),/Historische Bandbreite[\s\S]*52 Wochen/);
   await page.keyboard.press('Escape');
   assert.ok(await btc.evaluate(n=>n===document.activeElement));
   await depot.click();
   if(mode!=='full'){
    await el('#miniReview').click();
    assert.ok(await el('#historyCoverage[open] #coverageEvidence').isVisible());
    await nav('dashboard');
   }
   await reload();await market.click();
   assert.ok(await el('#marketHint').isHidden());
   await depot.click();
   assert.equal(await el('#totalValue').innerText(),total);
   assert.deepEqual(await state(),before);
   console.log(name,mode,'revision',before.revision,total);
  }
  const periodState=await state();
  await el('[data-mini-range=week]').click();
  await reload();
  assert.equal(await el('[data-mini-range=week]').getAttribute('aria-pressed'),'true');
  assert.equal(await el('#miniChart .chart-plot').evaluate(e=>JSON.parse(e.dataset.chartPoints).length),7);
  assert.deepEqual(await state(),periodState);
  await setup('boundary');
  assert.equal(await el('#dashboardChange').innerText(),'–');
  assert.match(await el('#dashboardChangeHint').innerText(),/Beginn/);
  assert.ok(await el('#miniReview').isVisible());
  await setup('old');
  assert.ok(await el('#miniChart .chart-zero').isVisible());
  await el('[data-mini-range=all]').click();
  assert.ok(await el('#miniChart .chart-plot').isVisible());
  await setup('full');
  await page.emulateMedia({colorScheme:'light'});
  const before=await state();
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   await nav('dashboard');
   const account=el('.provider-accordion').first();
   assert.ok(await account.locator('.provider-detail').isHidden());
   await account.locator('summary').first().click();
   assert.match(await account.innerText(),/Letzte Aktualisierung/);
   await account.locator('summary').first().click();
   await el('.dashboard-history [data-go=history]').click();
   await el('[data-range=all]').click();
   await el('[data-range=week]').click();await fits('history');
   await capture(width+'-history');
   await nav('positions');await openPositionFilters(page);
   await el('#positionSearch').fill('Weltfonds');
   assert.equal(await el('#positionList .holding-expand').count(),1);
   const summary=el('#positionList .holding-expand>summary');
   await summary.click();await fits('position');await capture(width+'-positions');
   await summary.click();await el('#positionSearch').fill('');
   await nav('bookings');await revealAction(el('#bookingSearch'));
   await el('#bookingSearch').fill('Reserve');
   await el('#bookingFilterType').selectOption('deposit');
   assert.match(await el('#bookingList').innerText(),/58.000/);
   await fits('bookings');await capture(width+'-bookings');
   await nav('more');await el('[data-section=moreData]').click();
   await el('#backupPasswordSetup>summary').click();
   await el('#saveBackupPassword').waitFor();
   await el('#sectionParent').click();
   await el('#deleteAll').scrollIntoViewIfNeeded();
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   assert.ok(await el('#deleteAll').evaluate(n=>n.getBoundingClientRect().bottom<=(document.querySelector('#mobileNav').getBoundingClientRect().top||innerHeight)+1));
   await fits('more');await capture(width+'-more');
   await nav('dashboard');assert.deepEqual(await state(),before);
  }
  assert.deepEqual(requests,[base+'api/market']);
  assert.deepEqual(errors,[]);
  console.log(name,'overview and five tabs PASS');
 }finally{await browser.close();}
}
