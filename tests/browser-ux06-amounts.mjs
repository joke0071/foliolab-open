import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction,previewTransferMatch,confirmTransferMatch} from '../src/transactions.js';

// Keep the original total, provider and row markers, with a populated mini chart.
const model=blankModel();
model.settings.autoRefresh=false;
model.providers.push(createProvider({id:'p',name:'Testbank'}));
model.accounts.push(createAccount({id:'a',providerId:'p',name:'Depot TEST-8462',type:'securities'},model));
for(const [id,quantity,price] of [['alpha',987.65,99],['beta',1,988.08]]){
 model.positions.push(createPosition({id,name:'Test-ETF '+id,kind:'etf',providerId:'p',accountId:'a',quantity:0,price},model));
 executeTransaction(model,{type:'deliver_in',positionId:id,date:'2026-01-05',quantity,
  opening:{boundary:'start',marketValueEUR:id==='alpha'?'96789.7':'988.08'}});
 model.priceHistories[id]={source:'CSV (selbst geprüft)',currency:'EUR',points:[
  {date:'2026-01-05',total:id==='alpha'?98:price},{date:'2026-01-06',total:price}]};
}

const base='http://127.0.0.1:4173/';
const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE});
try{
 for(const [width,height] of [[390,844],[1440,900]]){
  const mobile=width===390;
  const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  await page.goto(base);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const seed=data=>page.evaluate(async fixture=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(fixture);}finally{store.close();}
  },data);
  await seed(model);
  await page.reload();
  const provider=page.locator('#providerOverview .provider-accordion').first();
  const summary=provider.locator(':scope > summary');
  const holding=provider.locator('.provider-holding.asset-jump').first();
  await summary.waitFor();
  const total=page.locator('#totalValue');
  await total.waitFor();
  assert.match(await total.innerText(),/^98\.765,43\s€$/);
  const caption=await summary.innerText();
  assert.match(caption,/Depot TEST-8462/);
  assert.match(caption,/98\.765,43\s€/);
  assert.equal(await holding.isVisible(),false);
  const name=/Test-ETF alpha.*987,65.*97\.777,35\s€.*Position ansehen/;
  assert.match(await holding.getAttribute('aria-label'),name,'name already composed before expansion');
  if(mobile)await summary.tap();
  else{await summary.focus();await page.keyboard.press('Enter');}
  await holding.waitFor();
  const text=await holding.innerText();
  assert.match(text,/987,65/);
  assert.match(text,/97\.777,35\s€/);
  assert.equal(await provider.getByRole('button',{name}).count(),1);
  const dbRecord=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const saved=await dbRecord();
  assert.ok(saved?.revision);
  const cdp=await page.context().newCDPSession(page);
  const ax=async()=> (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored)
   .map(n=>[n.name,n.description,n.value,...(n.properties||[]).map(p=>p.value)].map(v=>v?.value).join(' ')).join('\n');
  assert.match(await ax(),name);
  const setHidden=hidden=>page.evaluate(async flag=>(await import('/src/app.js')).setDashboardAmountsHidden(flag),hidden);
  const snapshot=()=>page.locator('.dashboard-metrics,#allocationHead,.dashboard-change,#miniChart,#providerOverview,#liquidityOverview')
   .evaluateAll(nodes=>nodes.map(node=>node.outerHTML));
  const normal=await snapshot();
  await page.locator('#miniChart [data-chart-points]').focus();
  assert.match(await page.locator('#miniChart .chart-tooltip').innerText(),/98\.765,43/);
  assert.match(await page.locator('#dashboardChange').innerText(),/987,65/);
  const checkHidden=async(expected=saved)=>{
   const markers=/97[.\s]?777[,.]78|98[.\s]?765[,.]43|97[.\s]?777[,.]35|987[,.]65|988[,.]08|6[.\s]?543[,.]21|7632[,.]54|1089[,.]33|TEST-8462|TEST-5128|TEST-7286|Testbank|Test-ETF|pv-K29858|acct-773541|pos-873542|pos-883545|Orchidee-48152|Lilie-74195|12[.\s]?345[,.]67|85[.\s]?431[,.]68|61[,.]73|38[,.]27|99 EUR/i;
   const journalMarkers=/938247|238197|718326|695748|Schwertlilie|Quittung-Z742605|4[.\s]?387[,.]21|678[,.]91|Aug(?:ust|\.) 2025|2025-08|14\.08\.2025|Entwurf-M34761|Entwurf-B95164|Entwurf-S94381|Entwurf-J67258|Meldung-K76349/i;
   const chartMarkers=/Interaktiver Vermögensverlauf|Kapitalreferenz|TTWROR|99\.851,85|96\.148,15|98\.000,00|(?:1,01|1,21|0,45|-0,3)\s*%|0[56]\. Jän\. 2026|0[56]\.01\.2026|2026-01-0[56]/i;
   assert.equal(await total.innerText(),'Verdeckt');
   const tree=await ax();
   if(!await preview.isVisible()&&await total.isVisible())assert.match(tree,/Gesamtvermögen Verdeckt/);
   const fields=await page.locator('input,textarea,select').evaluateAll(nodes=>nodes.map(n=>n.value).join('\n'));
   for(const [channel,content] of [['text',await page.locator('body').innerText()],['AX',tree],['DOM',await page.content()],['fields',fields],['selection',await page.evaluate(()=>getSelection().toString())]]){
    assert.equal(content.match(markers)?.[0],undefined,channel+' contains a private marker');
    assert.equal(content.match(journalMarkers)?.[0],undefined,channel+' contains a journal or settings marker');
    assert.equal(content.match(chartMarkers)?.[0],undefined,channel+' contains a history marker');
   }
   assert.equal(await page.locator('#miniChart [data-chart-points],#miniChart .chart-tooltip,#allocationHead [style],#providerOverview .account-allocation').count(),0);
   assert.equal(await page.locator('#historyPage,#sectionNav,#historyValueMetric > *,#maskedHistory svg,canvas,'+
    '[data-chart-points],[data-chart-comparison-value],.chart-plot,.chart-tooltip,.chart-cursor,.chart-x-labels,.chart-y-labels').count(),0);
   assert.equal(await page.locator('#mobileContext,#bookingsPage,#morePage,#systemHeader,#mobileBackupTime,#notice,#toast,'+
    '[data-booking-id],[data-booking-net],#bookingSearch,#apiSettings,input[type=password],#backupFile,#openCSVImport,#exportBookingCSV').count(),0);
   assert.deepEqual(await dbRecord(),expected);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  const nav=tab=>page.locator((mobile?'#mobileNav':'#sidebarNav')+' [data-page="'+tab+'"]');
  const preview=page.getByRole('dialog',{name:'Ansicht verdeckt'});
  const focused=el=>el.evaluate(node=>node===document.activeElement);
  await setHidden(true);
  await checkHidden();
  assert.equal(await provider.getByRole('button',{name:/Position 1 · Menge und Wert verdeckt · Position ansehen/}).count(),1);
  async function blocked(control,record,key='Escape'){
   const url=page.url();
   if(mobile)await control.tap();
   else await control.press('Enter');
   await preview.waitFor();
   assert.equal(page.url(),url);
   assert.equal(await page.locator('#editDialog[open]').count(),0);
   await page.keyboard.press('Tab');
   assert.ok(await focused(preview.getByRole('button')));
   await page.keyboard.press('Shift+Tab');
   assert.ok(await focused(preview.getByRole('button')));
   await checkHidden(record);
   await page.keyboard.press(key);
   await preview.waitFor({state:'hidden'});
   assert.ok(await focused(control),'return to the masked opener');
   assert.equal(page.url(),url);
  }
  await blocked(holding,saved);
  const panel=page.locator('#maskedPositions');
  await page.locator('#dashboardPage [data-go=positions]').click();
  await panel.waitFor();
  assert.match(await panel.innerText(),/2 Positionen/);
  await checkHidden();
  for(const action of ['Suchen','Bearbeiten','Exportieren']){
   await blocked(panel.getByRole('button',{name:action}),saved);
  }
  await nav('dashboard').click();
  const historyPanel=page.locator('#maskedHistory');
  await page.locator('#dashboardPage [data-go=history]').click();
  await historyPanel.waitFor();
  await checkHidden();
  await nav('dashboard').click();
  if(!mobile)await blocked(page.locator('#dashboardReview'),saved);
  const bookingsPanel=page.locator('#maskedBookings'),morePanel=page.locator('#maskedMore');
  for(const tab of ['bookings','more','dashboard']){
   await nav(tab).click();
   await checkHidden();
  }
  await summary.click();
  assert.equal(await holding.isVisible(),false);
  await checkHidden();
  if(mobile)await summary.tap();
  else await summary.press('Enter');
  await holding.waitFor();
  await checkHidden();
  await setHidden(false);
  assert.deepEqual(await snapshot(),normal);
  assert.match(await ax(),name);
  assert.deepEqual(await dbRecord(),saved);

  // The only market response comes from the local fixture.
  const at=new Date().toISOString();
  await page.route(base+'api/market',route=>route.fulfill({json:{version:1,rows:[{
   id:'btc',provider:'coingecko',series:'bitcoin:USD:daily',value:83215.21,
   observed:at.slice(0,10),fetched:at,expires:Date.now()+3600000
  }]}}));
  await page.locator('[data-overview-mode="market"]').click();
  const btc=page.getByRole('button',{name:/Bitcoin · US-Dollar · 83\.215,21 USD/});
  await btc.waitFor();
  const market=await btc.innerText();
  assert.match(market,/83\.215/);
  for(const flag of [true,false]){
   await setHidden(flag);
   if(flag)await checkHidden();
   assert.equal(await btc.innerText(),market);
   assert.match(await ax(),/83\.215,21 USD/);
   assert.deepEqual(await dbRecord(),saved);
  }
  const cash=blankModel();
  cash.settings.autoRefresh=false;
  cash.providers.push(createProvider({id:'p',name:'Testbank'}));
  cash.accounts.push(createAccount({id:'a',providerId:'p',type:'savings',name:'Konto TEST-5128',
   cashTerms:{version:1,status:'free',fixedTerm:false,outcome:'unconfirmed'}},cash));
  cash.positions.push(createPosition({id:'cash',name:'TEST-5128',kind:'cash',providerId:'p',accountId:'a',quantity:6543.21,price:1},cash));
  await seed(cash);
  await page.reload();
  await summary.click();
  await provider.locator('.simple-cash-account > summary').click();
  await provider.locator('.simple-cash-account > summary[aria-label="Konto TEST-5128: Kontodetails einklappen"]').waitFor();
  await page.locator('#cashTermsOverview > summary').click();
  assert.match(await page.locator('#cashTermsOverview').innerText(),/6543,21 EUR/);
  const originalCash=await snapshot(),cashRecord=await dbRecord();
  await setHidden(true);
  await checkHidden(cashRecord);
  const balance=provider.locator('[data-action=check-cash-balance]');
  for(const action of ['check-cash-balance','cash-interest','cash-move','edit-account']){
   await blocked(provider.locator('[data-action="'+action+'"]'),cashRecord);
  }
  await checkHidden(cashRecord);

  await setHidden(false);
  assert.deepEqual(await snapshot(),originalCash);
  assert.deepEqual(await dbRecord(),cashRecord);
  // Suspend a real, already populated comparison without losing its input.
  await balance.click();
  await page.locator('#cashReference').fill('7632,54');
  await page.locator('#cashReferenceCurrent').check();
  await page.locator('#saveDialog').click();
  const result=page.locator('#cashComparisonResult');
  assert.match(await result.innerText(),/1089,33 EUR/);
  assert.ok(await focused(result));
  const notice=await page.locator('#toast').elementHandle();
  await notice.evaluate(el=>{el.classList.remove('hidden');el.textContent='Konto TEST-5128';});
  await setHidden(true);
  assert.equal(await page.locator('#cashReference,#cashComparisonResult').count(),0);
  await notice.evaluate(el=>{el.textContent='Differenz 1089,33 EUR';});
  await page.keyboard.press('Escape');
  await checkHidden(cashRecord);
  const tab=await page.context().newPage();
  await tab.bringToFront();
  await page.bringToFront();
  await tab.close();
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await blocked(balance,cashRecord);
  await checkHidden(cashRecord);
  await setHidden(false);
  assert.equal(await page.locator('#cashReference').inputValue(),'7632,54');
  assert.match(await result.innerText(),/1089,33 EUR/);
  assert.ok(await focused(result));
  await page.keyboard.press('Escape');
  await page.locator('#editDialog').waitFor({state:'hidden'});
  assert.ok(await focused(balance));
  await notice.evaluate(el=>{el.classList.add('hidden');el.replaceChildren();});
  // A dirty editor must survive masking and retain its normal discard guard.
  await provider.locator('[data-action=edit-account]').click();
  const draft=page.locator('#accountName');
  await draft.fill('Entwurf TEST-7286');
  await setHidden(true);
  await page.keyboard.press('Escape');
  await checkHidden(cashRecord);
  assert.ok(await focused(total));
  await setHidden(false);
  assert.equal(await draft.inputValue(),'Entwurf TEST-7286');
  assert.ok(await focused(draft));
  let confirmed=false;
  page.once('dialog',async dialog=>{confirmed=dialog.type()==='confirm';await dialog.accept();});
  await page.keyboard.press('Escape');
  await page.locator('#editDialog').waitFor({state:'hidden'});
  assert.ok(confirmed);
  for(const tab of ['history','bookings','more','positions']){
   await nav(tab).click();
   await page.locator('#'+tab+'Page.active').waitFor({state:'attached'});
  }
  await nav('dashboard').click();
  await setHidden(true);
  await checkHidden(cashRecord);
  await page.evaluate(()=>history.back());
  await panel.waitFor();
  await checkHidden(cashRecord);
  await page.evaluate(()=>history.forward());
  await panel.waitFor({state:'hidden'});
  await checkHidden(cashRecord);
  assert.ok(await balance.isVisible());
  await setHidden(false);
  assert.deepEqual(await dbRecord(),cashRecord);
  // Deep link, open details, target weights and a typed filter must all survive.
  const direct=blankModel();
  direct.settings.autoRefresh='off';
  const providerId='pv-K29858',accountId='acct-773541',id='pos-873542';
  direct.providers.push(createProvider({id:providerId,name:'Testbank'}));
  direct.accounts.push(createAccount({id:accountId,providerId,name:'Depot TEST-8462',type:'securities'},direct));
  direct.positions.push(createPosition({id,accountId,providerId,name:'Orchidee-48152',kind:'etf',quantity:0,price:99},direct),
   createPosition({id:'pos-883545',accountId,providerId,name:'Lilie-74195',kind:'stock',quantity:1,price:988.08},direct));
  executeTransaction(direct,{type:'deliver_in',positionId:id,date:'2026-01-05',quantity:987.65,
   opening:{boundary:'start',marketValueEUR:'96789.7',costBasisEUR:'12345.67'}});
  direct.settings.allocationPlan={kind:'class',accountId,targets:[{id:'etf',weight:6173},{id:'stock',weight:3827}]};
  await seed(direct);
  const deep=base+'?page=positions#position-detail='+id;
  await page.goto(deep);
  const detail=page.locator('#positionList [data-position-detail="'+id+'"]');
  await detail.waitFor();
  const search=page.locator('#positionSearch');
  await page.locator('#positionFilterPanel > summary').click();
  await search.fill('oRchiDee-48152');
  await detail.waitFor();
  assert.match(await detail.innerText(),/987,65/);
  assert.match(await detail.innerText(),/85\.?431,68/);
  await page.locator('#allocationPlan > summary').click();
  await page.locator('#allocationPlanReport').filter({hasText:/61,73/}).waitFor();
  await page.locator('#editAllocationPlan').click();
  await search.focus();
  const directAX=await ax();
  assert.match(directAX,/Orchidee-48152/);
  assert.match(directAX,/oRchiDee-48152/);
  assert.match(directAX,/61,73/);
  assert.match(directAX,/99 EUR/);
  assert.equal(page.url(),deep);
  const positionState=()=>page.evaluate(()=>JSON.stringify({
   html:document.getElementById('positionsPage').outerHTML,
   fields:[...document.querySelectorAll('#positionsPage :is(input,textarea,select)')].map(n=>[n.value,n.checked]),
   local:{...localStorage},session:{...sessionStorage},url:location.href,scrollY
  }));
  const transfer=()=>page.evaluate(()=>['copy','cut','dragstart'].map(type=>{
   const data=new DataTransfer(),options={bubbles:true,cancelable:true};
   const event=type==='dragstart'?new DragEvent(type,{...options,dataTransfer:data}):new ClipboardEvent(type,{...options,clipboardData:data});
   document.activeElement.dispatchEvent(event);
   return [event.defaultPrevented,data.types.length];
  }));
  assert.deepEqual(await transfer(),[[false,0],[false,0],[false,0]]);
  const before=await positionState(),record=await dbRecord();
  const observeWrites=()=>page.evaluate(()=>{
   window.writes=[];
   window.addEventListener('copy',event=>{if(event.isTrusted)window.copyEvent=event;},true);
   for(const [proto,methods] of [[IDBObjectStore.prototype,['add','put','clear','delete']],[Storage.prototype,['setItem','removeItem','clear']]]){
    for(const method of methods){
     const original=proto[method];
     proto[method]=function(...args){window.writes.push(method);return original.apply(this,args);};
    }
   }
  });
  await observeWrites();
  await page.evaluate(()=>{
   document.getSelection().selectAllChildren(document.querySelector('#positionList'));
  });
  assert.match(await page.evaluate(()=>getSelection().toString()),/Orchidee-48152/);
  await setHidden(true);
  await panel.waitFor();
  assert.equal(page.url(),base+'?page=positions');
  assert.ok(await focused(panel.getByRole('heading')));
  assert.equal(await page.evaluate(()=>getSelection().toString()),'');
  assert.equal(await page.locator('#positionsPage,#positionSearch,[data-position-detail]').count(),0);
  const groups=await panel.getByRole('listitem').evaluateAll(items=>items.map(item=>[...item.children].map(child=>child.textContent)));
  assert.deepEqual(groups,[['ETF','1 Position'],['Aktie','1 Position']]);
  await checkHidden(record);
  await page.evaluate(id=>{location.hash='position-detail='+id;},id);
  await page.waitForFunction(()=>!location.hash);
  await checkHidden(record);
  await panel.selectText();
  await page.keyboard.press('Control+c');
  assert.equal(await page.evaluate(()=>window.copyEvent?.defaultPrevented),true);
  assert.equal(await page.evaluate(()=>window.copyEvent.clipboardData.types.length),0);
  assert.deepEqual(await transfer(),[[true,0],[true,0],[true,0]]);
  await blocked(panel.getByRole('button',{name:'Suchen'}),record);
  await nav('dashboard').click();
  await checkHidden(record);
  await page.evaluate(()=>history.back());
  await panel.waitFor();
  await checkHidden(record);
  await page.evaluate(()=>history.forward());
  await panel.waitFor({state:'hidden'});
  await checkHidden(record);
  await nav('positions').click();
  await panel.waitFor();
  await checkHidden(record);
  await setHidden(false);
  assert.ok(await positionState()===before,'restore exact positions markup, controls, URL and browser storage');
  assert.ok(await focused(search));
  assert.deepEqual(await transfer(),[[false,0],[false,0],[false,0]]);
  assert.deepEqual(await dbRecord(),record);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  assert.ok(await ax()===directAX,'restore the previously accessible content');
  // Reveal into a different destination only after opting out.
  await setHidden(true);
  await nav('dashboard').click();
  await checkHidden(record);
  await setHidden(false);
  assert.equal(page.url(),base);
  assert.match(await total.innerText(),/^98\.765,43\s€$/);
  await nav('positions').click();
  assert.equal(await search.inputValue(),'oRchiDee-48152');
  assert.deepEqual(await dbRecord(),record);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  console.log('UX06 direct positions, search, gains, targets, copy/cut/drag, history, exact restore, zero writes PASS',width,height,record.revision);
  // The same synthetic history supplies both the absolute and the relative plot.
  await seed(model);
  const historyURL=base+'?page=history#historyDiagram';
  await page.goto(historyURL);
  const plot=page.locator('#historyChart [data-chart-points]');
  const tip=page.locator('#historyChart .chart-tooltip');
  await plot.waitFor();
  const historyRecord=await dbRecord();
  await observeWrites();
  const historyState=()=>page.evaluate(()=>JSON.stringify({
   markup:['historyValueMetric','sectionNav','historyPage'].map(id=>document.getElementById(id).outerHTML),
   controls:[...document.querySelectorAll('#historyPage :is(input,select,textarea)')].map(n=>[n.value,n.checked]),
   local:{...localStorage},session:{...sessionStorage},url:location.href,scrollY
  }));
  for(const mode of ['eur','comparison','percent']){
   const relative=mode==='percent',unit=relative?'percent':'eur';
   const change=relative?/\+1,01\s*%/:/\+987,65/,point=relative?/1,01\s*%/:/98\.765,43/;
   await page.locator('[data-history-unit="'+unit+'"]').click();
   if(mode==='comparison')await page.locator('#compareCapital').check();
   assert.match(await page.locator('#historyValueChange').innerText(),change);
   assert.equal(await plot.locator('svg').count(),1);
   assert.equal(JSON.parse(await plot.getAttribute('data-chart-points')).length,2);
   await plot.focus();
   await page.keyboard.press('End');
   await tip.waitFor();
   assert.match(await tip.innerText(),point);
   if(mode==='comparison')assert.match(await tip.locator('[data-chart-comparison-value]').innerText(),/97\.777,78/);
   else assert.ok(await tip.evaluate(el=>el.clientHeight>=el.scrollHeight),'open tooltip fits before masking');
   const initialAX=await ax(),initial=await historyState();
   assert.match(initialAX,/Interaktiver Vermögensverlauf/);
   assert.match(initialAX,change);
   assert.equal(page.url(),historyURL);
   await setHidden(true);
   await historyPanel.waitFor();
   assert.ok(await focused(historyPanel.getByRole('heading')));
   assert.equal(page.url(),base+'?page=history');
   await checkHidden(historyRecord);
   await blocked(historyPanel.getByRole('button',{name:'Details'}),historyRecord);
   await blocked(historyPanel.getByRole('button',{name:'Exportieren'}),historyRecord);
   if(mode==='eur'){
    await nav('positions').click();
    await panel.waitFor();
    await checkHidden(historyRecord);
    await page.evaluate(()=>history.back());
    await historyPanel.waitFor();
    assert.ok(await focused(historyPanel.getByRole('heading')));
    await checkHidden(historyRecord);
    await page.evaluate(()=>history.forward());
    await panel.waitFor();
    await checkHidden(historyRecord);
    await nav('history').click();
    await historyPanel.waitFor();
    await checkHidden(historyRecord);
   }
   await setHidden(false);
   assert.ok(await focused(plot));
   assert.match(await tip.innerText(),point);
   assert.ok(await historyState()===initial,'restore chart, controls, section, URL, scroll and storage');
   assert.ok(await ax()===initialAX,'restore accessible history and tooltip');
   await page.keyboard.press('Home');
   assert.match(await tip.innerText(),/05\. Jän\. 2026/);
   assert.deepEqual(await dbRecord(),historyRecord);
   assert.deepEqual(await page.evaluate(()=>window.writes),[]);
   console.log('UX06 history, direct link, tooltip, DOM, AX, focus, exact reveal, zero writes PASS',mode,width,height,historyRecord.revision);
  }
  await page.locator('#sectionNav [data-section=performanceDetails]').click();
  const returns=page.locator('#performanceDetails');
  assert.match(await returns.innerText(),/TTWROR/);
  const returnsState=await historyState();
  await setHidden(true);
  await checkHidden(historyRecord);
  await page.evaluate(()=>{location.hash='localBenchmark';});
  await page.waitForFunction(()=>!location.hash);
  await historyPanel.waitFor();
  await checkHidden(historyRecord);
  await setHidden(false);
  assert.ok(await historyState()===returnsState,'restore original return metrics and filter after blocked benchmark');
  assert.match(await returns.innerText(),/TTWROR/);
  assert.deepEqual(await dbRecord(),historyRecord);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  // Linked journal entry with a confirmed counterpart, filtered header and interest.
  const journal=blankModel();
  journal.settings.autoRefresh='off';
  journal.providers.push(createProvider({id:providerId,name:'Testbank'}));
  for(const [key,name,quantity] of [[accountId,'TEST-8462',98765.43],['acct-695748','TEST-5128',0]]){
   journal.accounts.push(createAccount({id:key,name:'Konto '+name,type:'savings',providerId},journal));
   journal.positions.push(createPosition({id:'cash-'+key,accountId:key,providerId,kind:'cash',name:'Guthaben '+name,quantity,price:1},journal));
  }
  for(const [key,type,account,quantity] of [['out-938247','withdraw',accountId,4387.21],['in-238197','deposit','acct-695748',4387.21],['int-718326','interest',accountId,678.91]]){
   executeTransaction(journal,{id:key,type,date:'2025-08-14',positionId:'cash-'+account,quantity,notes:'Schwertlilie-95832'});
  }
  confirmTransferMatch(journal,{...previewTransferMatch(journal,'out-938247',['in-238197']),reference:'Quittung-Z742605',confirmed:true});
  await seed(journal);
  const bookingURL=base+'?page=bookings#booking-detail=out-938247';
  await page.goto(bookingURL);
  const debit=page.locator('[data-booking-id="out-938247"]');
  await debit.waitFor();
  assert.match(await debit.innerText(),/Quittung-Z742605/);
  const journalRecord=await dbRecord();
  const downloads=[];
  page.on('download',item=>downloads.push(item.suggestedFilename()));
  page.on('filechooser',()=>downloads.push('file chooser'));
  await observeWrites();
  await page.locator('#summaryMonth').selectOption('2025-08');
  await page.locator('#bookingFilterAccount').selectOption(accountId);
  const journalSearch=page.locator('#bookingSearch');
  await journalSearch.fill('sCHwertlilie-95832');
  await debit.locator('.booking-meta > summary').click();
  assert.match(await debit.innerText(),/Eingang · Konto TEST-5128.*4\s387,21 EUR/);
  assert.match(await page.locator('#mobileContext').innerText(),/Aug\. 2025[\s\S]*678,91/);
  assert.match(await ax(),/Quittung-Z742605/);
  assert.equal(page.url(),bookingURL);
  const privateView=()=>page.evaluate(()=>JSON.stringify({
   url:location.href,local:{...localStorage},session:{...sessionStorage},
   markup:[...document.querySelectorAll('#mobileContext,#sectionNav,.page.active')].map(el=>el.outerHTML),
   controls:[...document.querySelectorAll('.page.active :is(input,select,textarea)')].map(el=>[el.value,el.checked])
  }));
  async function roundTrip(view,control,actions=[]){
   const target=view==='bookings'?bookingsPanel:morePanel;
   await control.focus();
   const initial=await privateView(),accessible=await ax();
   if(view==='bookings')await page.evaluate(()=>getSelection().selectAllChildren(document.querySelector('.page.active')));
   const messages=await page.locator('#notice,#toast,#mobileBackupTime,#bookingImportResult').elementHandles();
   assert.equal(messages.length,4);
   await setHidden(true);
   await target.waitFor();
   // Even a late message on a retained reference must stay outside the live document.
   for(const message of messages)await message.evaluate(node=>node.append('Meldung-K76349'));
   assert.equal(page.url(),base+'?page='+view);
   assert.ok(await focused(target.getByRole('heading')));
   assert.equal(await page.evaluate(()=>getSelection().toString()),'');
   await target.selectText();
   await page.keyboard.press('Control+c');
   assert.equal(await page.evaluate(()=>window.copyEvent?.defaultPrevented),true);
   assert.equal(await page.evaluate(()=>window.copyEvent.clipboardData.types.length),0);
   assert.deepEqual(await transfer(),[[true,0],[true,0],[true,0]]);
   await checkHidden(journalRecord);
   for(const action of actions)await blocked(target.getByRole('button',{name:action}),journalRecord);
   if(view==='bookings'&&actions.length){
    await nav('more').click();
    await morePanel.waitFor();
    await checkHidden(journalRecord);
    await page.evaluate(()=>history.back());
    await target.waitFor();
    await checkHidden(journalRecord);
   }
   for(const message of messages)await message.evaluate(node=>node.lastChild.remove());
   await setHidden(false);
   assert.ok(await focused(control),'restore focus in '+view);
   assert.ok(await privateView()===initial,'restore original controls, HTML, location and browser storage in '+view);
   assert.ok(await ax()===accessible,'restore accessible content in '+view);
   assert.deepEqual(await dbRecord(),journalRecord);
   assert.deepEqual(await page.evaluate(()=>window.writes),[]);
   assert.deepEqual(downloads,[]);
  }
  await roundTrip('bookings',journalSearch,['Bearbeiten','Beleg öffnen','Importieren','Exportieren']);
  assert.equal(await journalSearch.inputValue(),'sCHwertlilie-95832');
  const interest=page.locator('[data-booking-id="int-718326"]');
  const edit=interest.locator('[data-booking-row-action=edit-direct]');
  await edit.click();
  const notes=page.locator('#editDialog [name=notes]');
  await notes.fill('Entwurf-J67258');
  await setHidden(true);
  await checkHidden(journalRecord);
  assert.equal(await page.locator('#editDialog').count(),0);
  await setHidden(false);
  assert.equal(await notes.inputValue(),'Entwurf-J67258');
  assert.ok(await focused(notes));
  page.once('dialog',dialog=>dialog.accept());
  await page.keyboard.press('Escape');
  await page.locator('#editDialog').waitFor({state:'hidden'});
  assert.ok(await focused(edit));
  await debit.locator('a[href$="booking-detail=in-238197"]').click();
  const credit=page.locator('[data-booking-id="in-238197"]');
  await credit.locator('.booking-meta[open]').waitFor();
  assert.match(await credit.innerText(),/Quittung-Z742605/);
  await roundTrip('bookings',credit.locator('.booking-meta > summary'));
  const income=page.locator('#sectionNav [data-section=bookingIncomeDetails]');
  await income.click();
  assert.match(await page.locator('#bookingIncome').innerText(),/678,91/);
  await roundTrip('bookings',income);
  await page.goto(base+'?page=more#account-detail='+accountId);
  const account=page.locator('[data-account-evidence="'+accountId+'"][open] > summary');
  await account.waitFor();
  assert.match(await account.innerText(),/TEST-8462/);
  await observeWrites();
  await roundTrip('more',account,['Konten','Zugänge','Sicherung']);
  for(const [hash,selector,draft] of [['marketSettings','[name=alphaVantageKey]','Entwurf-M34761'],['backupPasswordSetup','#backupPassword','Entwurf-B95164']]){
   await page.goto(base+'?page=more#'+hash);
   const field=page.locator(selector);
   await field.fill(draft);
   await roundTrip('more',field);
   assert.equal(await field.inputValue(),draft);
  }
  // This field normally saves on change. Parking an unsaved draft must not write.
  await page.goto(base+'?page=more#blockchainSettings');
  await page.locator('#solanaRpcSetup > summary').click();
  const rpc=page.locator('#solanaRpc'),unsaved='https://example.invalid/Entwurf-S94381';
  await rpc.fill(unsaved);
  await roundTrip('more',rpc);
  assert.equal(await rpc.inputValue(),unsaved);
  assert.deepEqual(await dbRecord(),journalRecord);
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  console.log('UX06 linked transfer, income, More, drafts, copy, no exports or writes PASS',width,height,journalRecord.revision);
  assert.deepEqual(errors,[]);
  console.log('UX06 actions, Escape, focus, drafts, normal / hidden / revealed, DOM, AX, chart, market, liquidity, IndexedDB PASS',width,height);
  await context.close();
 }
}finally{await browser.close();}
