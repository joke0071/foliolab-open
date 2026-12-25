import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {openPositionFilters,revealAction} from './browser-disclosures.mjs';

const base=process.env.UI_BASE||'http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true,executablePath:process.env.ETF_SOURCE_CHROMIUM});
try{
 for(const width of [360,1440]){
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioBackupRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{
    return {portfolio:await readPortfolioBackupRecord(db),
     changes:localStorage.getItem('foliolab-open-unbacked-changes'),last:localStorage.getItem('foliolab-open-last-backup-at')};
   }finally{db.close();}
  });
  await page.goto(base);await ready();
  await page.evaluate(async()=>{
   const {blankModel,createPosition,createProvider}=await import('/src/model.js');
   const {captureOpenings}=await import('/src/transactions.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel();m.settings.autoRefresh=false;
   m.providers.push(createProvider({id:'p',name:'Synthetic broker',type:'broker'}));
   const dates=Array.from({length:11},(_,i)=>'2026-11-'+String(i+2).padStart(2,'0'));
   for(const [id,kind,currency,gaps] of [['A','etf','EUR',[3,4,9]],['B','stock','EUR',[5]],['C','fund','USD',[11]]]){
    m.positions.push(createPosition({id,name:'Synthetic '+id,kind,currency,providerId:'p',quantity:1,price:100},m));
    m.priceHistories[id]={source:'CSV (selbst geprüft)',currency,
     points:dates.filter(d=>!gaps.includes(Number(d.slice(-2)))).map(date=>({date,total:100})),
     ...(currency==='USD'?{fxPoints:dates.filter(d=>d!=='2026-11-10').map(date=>({date,currency,source:'Frankfurter',rate:'0.9'}))}:{})};
   }
   captureOpenings(m);
   for(const opening of m.openingPositions)opening.asOf=dates[0];
   const store=new PortfolioStorage();await store.initialize();
   try{await store.save(m);}finally{store.close();}
  });
  await page.reload();await ready();
  const nav=name=>page.locator((width<=720?'#mobileNav':'#sidebarNav')+' [data-page="'+name+'"]').click();
  const select=page.locator('#priceCSVPosition'),coverage=page.locator('#historyCoverage');
  const price=coverage.locator('[data-history-prices]'),direct=coverage.locator('[data-coverage-position]');
  await nav('positions');await openPositionFilters(page);
  await page.locator('#positionSearch').fill('Synthetic B');
  await page.locator('#positionSort').selectOption('name');
  await nav('more');await revealAction(select);await select.selectOption('B');
  await nav('history');
  await page.locator('#chartPeriods .period-more>summary').click();
  await page.locator('#historyBasis').selectOption('partial');
  await page.locator('#historyChartStyle').selectOption('points');
  await page.keyboard.press('Escape');
  await coverage.locator('summary').first().click();
  const period=async(from,to)=>{
   if(width<=720)await page.locator('#chartPeriods .period-more>summary').click();
   await page.locator('#chartPeriods [data-open-history-calendar]:visible,#historyCalendarDisclosure>summary:visible').click();
   for(const d of [from,to])await page.locator('[data-calendar-day="2026-11-'+String(d).padStart(2,'0')+'"]').click();
  };
  const snapshot=()=>page.evaluate(()=>['historyBasis','historyChartStyle','positionSearch','positionSort','historyCalendarHint'].map(id=>{
   const el=document.getElementById(id);return el.value??el.textContent;
  }));
  const before=await record();
  // Chromium rechecks the favicon on pushState. Serve only that browser request
  // from disk and fail the test on any application request, even to this origin.
  const blockRequests=route=>{
   const request=route.request();
   if(request.resourceType()==='other'&&request.url()===new URL('icons/flask.svg',base).href)
    return route.fulfill({path:'icons/flask.svg'});
   requests.push(request.url());
   return route.abort();
  };
  await page.route('**/*',blockRequests);
  const impact='An diesen Tagen lässt sich der Gesamtwert nicht vollständig berechnen.';
  const hint=coverage.getByText(impact);
  for(const [from,to] of [[6,8],[2,5],[10,10],[9,10],[10,11]]){
   await period(from,to);
   assert.equal(await direct.count(),0,'outside, multiple or FX '+from+'–'+to);
   assert.equal(await hint.count(),0);
   assert.equal(await price.innerText(),'Fehlende Kurse ergänzen →');
   assert.equal(await price.getAttribute('href'),'?page=more#marketSettings');
  }
  for(const [from,to,id] of [[5,6,'B'],[11,12,'C'],[2,4,'A']]){
   await period(from,to);
   assert.equal(await direct.getAttribute('data-coverage-position'),id);
   assert.equal(await hint.innerText(),'Im gewählten Zeitraum fehlen Schlusskurse. '+impact);
  }
  await page.locator('#chartPeriods .period-more>summary').click();
  await page.locator('#historyBasis').selectOption('model');
  assert.equal(await direct.count(),0);
  assert.equal(await hint.count(),0);
  await page.locator('#historyBasis').selectOption('partial');
  await page.keyboard.press('Escape');
  const filters=await snapshot();
  assert.deepEqual(filters,['partial','points','Synthetic B','name','2026-11-02 – 2026-11-04']);
  for(const cancel of [true,false]){
   await page.context().setOffline(cancel);
   await direct.click();
   assert.equal(new URL(page.url()).hash,'#marketSettings');
   assert.equal(await select.inputValue(),'A');
   assert.equal(await select.evaluate(el=>el===document.activeElement),true);
   assert.equal(await page.locator('#historicalPriceCSVTools [data-action=import-price-history]').getAttribute('data-id'),'A');
   assert.equal(await page.locator('#positionList .holding-expand[open]').count(),0);
   if(cancel){
    const chooser=page.waitForEvent('filechooser');
    await page.locator('#historicalPriceCSVTools [data-action=import-price-history]').click();
    await (await chooser).setFiles([]);
    await page.getByRole('button',{name:'Zurück zur Datenabdeckung'}).click();
   }else await page.goBack();
   await page.locator('#historyCoverage[open]>summary:focus').waitFor();
   assert.equal(new URL(page.url()).hash,'#historyCoverage');
   assert.deepEqual(await snapshot(),filters);
   assert.equal(await select.inputValue(),'B');
   assert.deepEqual(await record(),before);
   assert.deepEqual(requests,[]);
   assert.deepEqual(errors,[]);
  }
  // The first Back to a freshly loaded history page can lose focus after popstate.
  for(const viaButton of [false,true]){
   await page.unroute('**/*',blockRequests);
   await page.goto(new URL('?page=history',base).href);await ready();
   await page.route('**/*',blockRequests);
   await period(5,6);
   await coverage.locator('summary').first().press('Enter');
   assert.equal(await direct.getAttribute('data-coverage-position'),'B');
   await direct.press('Enter');
   assert.equal(await select.inputValue(),'B');
   if(viaButton)await page.locator('#returnToCoverage').press('Enter');
   else await page.goBack();
   await page.locator('#historyCoverage[open]>summary').waitFor();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('#historyCoverage[open]>summary')),
    true,'Stable coverage focus '+width+'px '+(viaButton?'button':'Back'));
   assert.deepEqual(await record(),before);
   assert.deepEqual(requests,[]);
   assert.deepEqual(errors,[]);
  }
  for(const withETF of [false,true]){
   await page.unroute('**/*',blockRequests);
   await page.evaluate(async withETF=>{
    const {blankModel,createPosition,createProvider}=await import('/src/model.js');
    const {captureOpenings}=await import('/src/transactions.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const m=blankModel();m.settings.autoRefresh=false;
    m.providers.push(createProvider({id:'p',name:'Synthetic broker',type:'broker'}));
    for(const kind of withETF?['crypto','etf']:['crypto']){
     m.positions.push(createPosition({id:kind,name:'Synthetic '+kind,kind,providerId:'p',quantity:1,price:100},m));
    }
    captureOpenings(m);
    for(const opening of m.openingPositions)opening.asOf='2026-11-02';
    const store=new PortfolioStorage();await store.initialize();
    try{await store.save(m);}finally{store.close();}
   },withETF);
   await page.goto(new URL('?page=history',base).href);await ready();
   const saved=await record();
   await page.route('**/*',blockRequests);
   await coverage.locator('summary').first().click();
   const evidence=coverage.locator('#coverageEvidence');
   assert.match(await evidence.innerText(),/Für manche Tage fehlen Kurse oder Wechselkurse/);
   assert.equal(await direct.count(),0);
   if(withETF)assert.equal(await price.innerText(),'Fehlende Kurse ergänzen →');
   else{
    assert.match(await evidence.innerText(),/keine Wertpapierposition verfügbar/);
    assert.equal(await evidence.locator('a,button').count(),0);
   }
   assert.deepEqual(await record(),saved);
   assert.deepEqual(requests,[]);
   assert.deepEqual(errors,[]);
  }
  console.log('PASS history coverage CSV '+width+'px · crypto-only, mixed, scoped gaps, selection, cancel, return, no writes or requests');
  await page.close();
 }
}finally{await browser.close();}
