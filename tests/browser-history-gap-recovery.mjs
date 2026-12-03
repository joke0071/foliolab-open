import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {v01Cases} from './ap46-v01-fixture.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';

const base=process.env.ETF_SOURCE_BASE||'http://127.0.0.1:4173/';
const days=['2026-11-30','2026-12-01','2026-12-02'];
const fixed=new Date('2026-12-03T08:00:00Z');
const worker='https://v02-source.workers.dev';
const authorization='synthetic-v02-worker-token';
const cors={'access-control-allow-origin':'*'};
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return {open,wait};};

for(const engine of (process.env.ETF_SOURCE_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:'block'});
 const calls=[];
 const makeTab=async()=>{
  const tab=await context.newPage();
  tab.setDefaultTimeout(20000);
  await tab.clock.setFixedTime(fixed);
  return tab;
 };
 let page=await makeTab();
 let fxLimited=true,priceWait=null;
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===new URL(base).origin)return route.continue();
  if(url.origin===worker){
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{...cors,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST'}});
   const body=request.postDataJSON();
   calls.push(['eodhd',body.from,body.to,body.symbol]);
   if(priceWait)await priceWait.wait;
   return route.fulfill({headers:cors,json:{schemaVersion:1,status:'ok',symbol:body.symbol,points:[{date:days[1],close:12}]}});
  }
  if(url.hostname==='api.frankfurter.dev'){
   calls.push(['fx',url.pathname]);
   if(fxLimited)return route.fulfill({status:429,headers:{...cors,'access-control-expose-headers':'Retry-After','retry-after':'120'},body:'rate limited'});
   return route.fulfill({headers:cors,json:{base:'USD',rates:{[days[0]]:{EUR:0.90},[days[2]]:{EUR:0.92}}}});
  }
  if(url.hostname==='www.alphavantage.co'){
   const symbol=url.searchParams.get('symbol');
   calls.push(['alpha',symbol,url.searchParams.get('outputsize')]);
   return route.fulfill({headers:cors,json:{'Meta Data':{'2. Symbol':symbol,'3. Last Refreshed':days[2]},'Time Series (Daily)':Object.fromEntries(days.map(day=>[day,{'4. close':'80'}]))}});
  }
  return route.abort();
 });
 const ready=tab=>tab.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=(tab=page)=>tab.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{const row=await readPortfolioRecord(db);return {raw:row.raw,revision:row.revision};}finally{db.close();}
 });
 const open=async(id='usd')=>{
  await page.locator('#mobileNav [data-page="positions"]').click();
  const action=page.locator('[data-action="booking-history"][data-id="'+id+'"]');
  await clickDisclosed(action);
  const dialog=page.locator('#bookingHistoryDialog');
  await dialog.locator('[data-booking-history="gaps"] > summary').click();
  return name=>dialog.locator('[data-booking-history="'+name+'"]');
 };
 const reload=async()=>{await page.reload();await ready(page);};
 const restart=async()=>{
  await page.close();
  page=await makeTab();
  await page.goto(base);
  await ready(page);
 };
 const seed=async(windowMode=false)=>page.evaluate(async({days,worker,authorization,windowMode})=>{
  const {blankModel,createProvider,createPosition}=await import('/src/model.js');
  const {captureOpenings}=await import('/src/transactions.js');
  const {retainedHistoryDraft}=await import('/src/history-evidence-cache.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const model=blankModel();
  model.providers.push(createProvider({id:'synthetic',type:'broker',name:'Synthetic broker'}));
  const listing=windowMode?{kind:'etf',symbol:'VWCE',mic:'XETR',exchange:'Xetra',isin:'IE00BK5BQT80',currency:'EUR'}:
   {kind:'stock',symbol:'SYN',mic:'XNYS',exchange:'New York',isin:'US0000000001',currency:'USD'};
  model.positions.push(createPosition({...listing,id:'usd',providerId:'synthetic',name:'Synthetic history',listingSource:'local-reference',quantity:2,price:10},model));
  captureOpenings(model);
  model.openingPositions.find(row=>row.positionId==='usd').asOf=days[0];
  Object.assign(model.settings,windowMode?{autoRefresh:false,securitySource:'alpha',alphaVantageKey:'synthetic-v02-alpha-key'}:
   {autoRefresh:false,securitySource:'eodhd',eodhdWorkerEndpoint:worker,eodhdWorkerAccessToken:authorization});
  const retained=retainedHistoryDraft(model,'usd',{currency:listing.currency,source:windowMode?'Alpha Vantage':'EODHD',
   points:[{date:days[0],total:10},{date:days[2],total:14}],
   fxPoints:windowMode?[]:[{date:days[0],referenceDate:days[0],currency:'USD',source:'Frankfurter',rate:'0.95'}]},{rightsConfirmed:true});
  const store=new PortfolioStorage();await store.initialize();await store.save(retained);store.close();
 },{days,worker,authorization,windowMode});
 const start=async controls=>{await controls('gaps-rights').check();await controls('gaps-load').click();};
 const status=(controls,phrase)=>controls('gap-progress').filter({hasText:phrase}).waitFor();
 try{
  await page.goto(base);await ready(page);await seed();await reload();
  const before=await read();
  let ui=await open();
  await ui('gaps-load').click();await status(ui,'Speicherrecht');assert.deepEqual(calls,[]);
  await status(ui,'1 Kurslücken');
  await start(ui);await status(ui,'Anbieterlimit erreicht');
  const checkpoint=await read();
  assert.equal(checkpoint.revision,before.revision+1);
  assert.deepEqual(calls,[['eodhd',days[1],days[1],'SYN.US'],['fx','/v1/2026-11-24..2026-12-02']]);
  assert.deepEqual(JSON.parse(checkpoint.raw).priceHistories.usd.points.map(x=>x.total),[10,12,14]);

  // Reload keeps the completed price write and the outstanding FX cooldown.
  await reload();ui=await open();
  await start(ui);await status(ui,'Anbieterlimit erreicht');
  assert.equal(calls.length,2);assert.deepEqual(await read(),checkpoint);
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:false}));
  await ui('gaps-load').click();await status(ui,'Offline');
  assert.equal(calls.length,2);assert.deepEqual(await read(),checkpoint);
  await page.evaluate(()=>delete navigator.onLine);
  fxLimited=false;
  await page.clock.setFixedTime(new Date(+fixed+121000));
  await ui('gaps-load').click();await status(ui,'Alle erwarteten Kurs- und FX-Beobachtungen sind gespeichert');
  const complete=await read(),history=JSON.parse(complete.raw).priceHistories.usd;
  assert.equal(complete.revision,checkpoint.revision+1);
  assert.deepEqual(calls.slice(2),[['fx','/v1/2026-11-24..2026-12-02']]);
  assert.deepEqual(history.fxPoints.map(row=>[row.date,row.rate,row.referenceDate]),[[days[0],'0.95',days[0]],[days[1],'0.9',days[0]],[days[2],'0.92',days[2]]]);
  assert.match(await ui('output').locator('tr').filter({has:page.locator('time[datetime="'+days[1]+'"]')}).innerText(),/21,60/);
  await ui('gaps-load').click();await status(ui,'Alle erwarteten');assert.deepEqual(await read(),complete);assert.equal(calls.length,3);

  await restart();
  // Try the V01 conflict cases through the V02 writer, from a newly read CAS record after each reload.
  for(const sample of v01Cases){
   await reload();
   const attempt=await page.evaluate(async({sample,date})=>{
    const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord}=await import('/src/atomic-storage.js');
    const {safeImport,backup}=await import('/src/model.js');
    const {historyGapDraft}=await import('/src/history-gap-recovery.js');
    const db=await openPortfolioDB();
    try{
     const before=await readPortfolioRecord(db),model=safeImport(JSON.parse(before.raw)),history=model.priceHistories.usd;
     const original=history.fxPoints.find(point=>point.date===date);
     const incoming={...original,...sample.overrides};
     let writes=0,error='';
     try{
      const draft=historyGapDraft(model,model.positions[0],history,{rightsConfirmed:true,fxPoints:[incoming]});
      if(draft!==model){writes++;await commitPortfolioRecord(db,{expectedRevision:before.revision,raw:backup(draft)});}
     }catch(failure){error=failure.message;}
     const after=await readPortfolioRecord(db);
     return {writes,error,sameBytes:after.raw===before.raw,sameRevision:after.revision===before.revision,
      fx:JSON.parse(after.raw).priceHistories.usd.fxPoints.find(point=>point.date===date)};
    }finally{db.close();}
   },{sample,date:days[1]});
   if(sample.conflict)assert.match(attempt.error,/Abweichender EUR-Wechselkursbeleg/,sample.name);
   else assert.equal(attempt.error,'');
   assert.deepEqual({...attempt,error:''},{writes:0,error:'',sameBytes:true,sameRevision:true,fx:history.fxPoints[1]});
   assert.deepEqual(await read(),complete);
  }
  console.log(engine+': V02 middle-day interval, FX-only reload after Retry-After, offline, historical EUR value, exact CAS no-op and V01 conflicts PASS');

  await seed(true);await reload();ui=await open();
  await start(ui);await status(ui,'Alle erwarteten');
  const overlap=JSON.parse((await read()).raw).priceHistories.usd;
  assert.deepEqual(calls.at(-1),['alpha','VWCE.DEX','compact']);
  assert.deepEqual(overlap.points.map(point=>point.total),[10,80,14]);

  await restart();
  for(const interruption of ['abort','second-tab','quota']){
   await seed();await reload();ui=await open();
   const original=await read();
   priceWait=gate();
   if(interruption==='quota')await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
     if(this.name==='records')throw new DOMException('Simulated portfolio quota','QuotaExceededError');
     return put.apply(this,args);
    };
   });
   await Promise.all([page.waitForRequest(request=>request.url().startsWith(worker)&&request.method()==='POST'),start(ui)]);
   if(interruption==='abort')await ui('gaps-stop').click();
   if(interruption==='second-tab'){
    const second=await context.newPage();await second.goto(base);await ready(second);
    await second.evaluate(async()=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage(),model=await store.initialize();
     try{model.positions[0].name='Changed in second tab';await store.save(model);}finally{store.close();}
    });
    await second.close();
   }
   priceWait.open();priceWait=null;
   await status(ui,{abort:'Abgebrochen',quota:'Browserspeicher voll','second-tab':'anderen Tab'}[interruption]);
   const after=await read();
   if(interruption==='second-tab'){
    assert.equal(after.revision,original.revision+1);
    assert.deepEqual(JSON.parse(after.raw).priceHistories,JSON.parse(original.raw).priceHistories);
   }else assert.deepEqual(after,original);
   await restart();
  }
  console.log(engine+': V02 compact-window overlap, abort, competing tab and real IndexedDB quota rollback PASS');
 }finally{await browser.close();}
}
