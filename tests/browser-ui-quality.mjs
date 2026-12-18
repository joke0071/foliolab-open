import {scanPageAccessibility} from './browser-page-accessibility.mjs';
import {returnFromSection} from './browser-disclosures.mjs';
import {accountAllocationBrowserContract} from './account-allocation-browser-contract.mjs';
import {positionValueFilterBrowserContract} from './position-value-filter-browser-contract.mjs';
import {combinedFilterAllocationBrowserContract} from './combined-filter-allocation-browser-contract.mjs';
import {manageList} from './browser-management-mode.mjs';
import {localeDisplayBrowserContract} from './locale-display-browser-contract.mjs';
import {ui300BrowserContract} from './ui300-browser-contract.mjs';
import {structuredQualityBrowserContract} from './structured-quality-browser-contract.mjs';
import {browserGateDeadline,waitForAppServiceWorker} from './browser-gate-deadline.mjs';
// The local Firefox/WebKit integration shards execute both flatex suites on the same commit.
// Live acceptance and standalone invocations run the full suite.
const sharedCrossRun=process.env.GITHUB_JOB==='quality-cross'&&process.env.UI_QUALITY_ENGINES==='firefox,webkit'&&!process.env.UI_QUALITY_BASE;
const dedicatedCrossChecks=new Set(['./browser-flatex-native-ui.mjs','./browser-flatex-native-commit.mjs']);
for(const check of [
 ...(process.env.UI_QUALITY_SCREENSHOTS==='1'?['./browser-material-matrix.mjs']:[]),
 // The overview matrix uses only synthetic local responses, including market data.
 ...(!process.env.UI_QUALITY_BASE?['./browser-overview.mjs']:[]),
 './browser-card29-cmc-private.mjs',
 './browser-local-cmc.mjs',
 './browser-md3-empty-states.mjs',
 './browser-navigation-installation.mjs',
 './browser-modal-lifecycle.mjs',
 './browser-compact-subviews.mjs',
 './browser-header-status.mjs',
 './browser-missing-position-value.mjs',
 './browser-chart-tooltip.mjs',
 './browser-blocked-reasons.mjs',
 './browser-ui-small-rests.mjs',
 './browser-ui-audit-controls.mjs',
 './browser-history-followup.mjs',
 './browser-ap07-entry-states.mjs',
 './browser-management-parity.mjs',
 './browser-kraken-ledger.mjs',
 './browser-bitpanda-evidence.mjs',
 './browser-bitpanda-preview.mjs',
 './browser-flatex-native.mjs',
 './browser-flatex-native-ui.mjs',
 './browser-flatex-order-links.mjs',
 './browser-flatex-native-identity.mjs',
 './browser-flatex-native-binding.mjs',
 './browser-flatex-native-amounts.mjs',
 './browser-flatex-native-projection.mjs',
 './browser-flatex-native-simulation-ui.mjs',
 './browser-flatex-native-commit.mjs',
 './browser-cosmos-reward.mjs',
 './browser-fractional-settlement.mjs',
 './browser-near-native-precision.mjs'
]){
 if(sharedCrossRun&&dedicatedCrossChecks.has(check)){
  console.log('Covered by cross-engine shard: '+check);
  continue;
 }
 const finish=browserGateDeadline('ui-quality import '+check);
 try{
  await import(check);
  console.log('BROWSER_GATE_PASS '+check);
 }finally{finish();}
}
import {clickDisclosed,revealAction} from './browser-disclosures.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const finishOwnSuite=browserGateDeadline('ui-quality primary suite',600000);process.once('exit',finishOwnSuite);
const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',live=base.startsWith('https:'),proxy=live&&process.env.HTTPS_PROXY;
const report={base,scope:'presentation only: actions/spacing/liquidity/history/income/coverage',engines:[]};mkdirSync('artifacts/gates',{recursive:true});
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:560},ignoreHTTPSErrors:live});
 await ctx.addInitScript({content:readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')});
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const nav=async page=>p.locator((await p.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav')+' [data-page="'+page+'"]').click();
 const record=()=>p.evaluate(async()=>{const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}});
 const scan=async label=>{await p.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));});assert.deepEqual((await p.evaluate(scanPageAccessibility)).map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[],label);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' page overflow');};
 try{
  await p.goto(base);await ready();
  // Complete the application's real first worker claim before fixture reload.
  await waitForAppServiceWorker(p);
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await p.evaluate(async()=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'provider',name:'Synthetic UI provider'}));m.accounts.push(createAccount({id:'a',name:'Synthetic account',providerId:'provider',type:'securities',cashTerms:{version:1,status:'free',fixedTerm:false,outcome:'unconfirmed'}},m));
   m.positions.push(createPosition({id:'cash',providerId:'provider',accountId:'a',name:'Synthetic cash',kind:'cash',quantity:1000,price:1},m));m.positions.push(createPosition({id:'etf',providerId:'provider',accountId:'a',name:'Synthetic ETF with a long readable title',kind:'etf',quantity:0,price:100},m));m.positions.push(createPosition({id:'crypto',providerId:'provider',accountId:'a',name:'Synthetic crypto',kind:'crypto',quantity:1,price:10},m));executeTransaction(m,{positionId:'etf',cashPositionId:'cash',date:'2023-01-02',type:'buy',quantity:2.123456789,unitPrice:100,feeEUR:0,taxEUR:0});m.openingPositions.find(o=>o.positionId==='cash').asOf='2023-01-01';m.priceHistories.etf={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:'2023-01-02',total:100},{date:'2023-01-03',total:105},{date:'2023-01-04',total:110}]};const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
  });await p.reload();await ready();const before=await record(),scans=[];
  try{assert.equal(await p.getByRole('link',{name:'FolioLab – Zur Übersicht',includeHidden:true}).count(),1);
   assert.equal(await p.locator('.logo-beta').count(),0);}
  catch(error){
   writeFileSync(`artifacts/gates/ui-quality-${engine}-startup-failure.json`,JSON.stringify({engine,errors,state:await p.evaluate(()=>({url:location.href,timeOrigin:performance.timeOrigin,readyState:document.readyState,controller:navigator.serviceWorker.controller?.scriptURL??null,controllerState:navigator.serviceWorker.controller?.state??null,storage:document.getElementById('portfolioStorageState')?.textContent??null,logos:[...document.querySelectorAll('.logo')].map(e=>e.outerHTML)}))},null,2));
   throw error;
  }
  assert.ok(await p.locator('#cashTermsOverview').evaluate(e=>e.parentElement.previousElementSibling?.id==='providerOverview'),'liquidity follows the accounts inside their panel');
  assert.ok(await p.locator('.dashboard-providers').evaluate(panel=>{
   const list=panel.querySelector('#providerOverview'),cards=[...list.querySelectorAll(':scope>.provider-accordion')];
   return getComputedStyle(panel).borderLeftWidth==='0px'&&getComputedStyle(panel).boxShadow==='none'&&
    ['h2','#providerOverview','#cashTermsOverview'].every(selector=>panel.querySelector(selector).closest('.panel')===panel)&&
    getComputedStyle(list).rowGap==='12px'&&cards.length>0&&cards.every(card=>{
     const style=getComputedStyle(card);
     return style.borderRadius==='16px'&&style.backgroundColor!=='rgba(0, 0, 0, 0)';
    });
  }),'heading, distinct tonal provider cards and liquidity share one unframed section');
  for(const width of (sharedCrossRun?[320,1440]:[320,390,430,768,1440])){
   await p.setViewportSize({width,height:560});assert.equal(await p.locator(width<=720?'#mobileNav .nav-overview-icon:visible':'a.logo:visible').count(),1);
   await nav('bookings');
   const brand=width<=720?p.locator('#mobileNav [data-page=dashboard]'):p.getByRole('link',{name:'FolioLab – Zur Übersicht'});
   await brand.focus();await p.keyboard.press('Enter');
   assert.equal(await p.evaluate(()=>document.activeElement?.dataset.page||document.activeElement?.id),width<=720?'dashboard':'pageTitle','Home link focuses the overview heading');
   assert.equal(await p.locator('#dashboardPage').isVisible(),true);
   // Read after the browser has applied keyboard-focus scrolling and painted the new page.
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await p.evaluate(()=>window.scrollY),0,'Home link leaves the overview at the top');
   for(const page of ['dashboard','history','positions','bookings','more']){
    await nav(page);
    if(page==='dashboard'){
     const titleStyle=el=>{const s=getComputedStyle(el);return [s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing];};
     assert.deepEqual(await p.locator('#cashTermsOverview>summary>span').evaluate(titleStyle),await p.locator('.dashboard-providers .panel-head h2').evaluate(titleStyle),'liquidity uses the overview section typography');
     await p.locator('#cashTermsOverview').evaluate(e=>e.open=true);
    }
    if(page==='history')await p.locator('#historyCoverage').evaluate(e=>e.open=true);
    if(page==='bookings'){
     assert.equal(await p.locator('#bookingTransferDetails').count(),0,'separate transfer accordion has been replaced');
     assert.equal(await p.locator('#bookingUndoActions').isVisible(),false,'no empty undo strip without an available receipt');
     assert.deepEqual(await p.locator('#sectionNav a').allTextContents(),['Buchungen','Erträge','Transfers']);
     assert.equal(await p.locator('#bookingIncomeDetails').isVisible(),false);
     assert.equal(await p.locator('#bookingTransferAction').isVisible(),false);
     const [heading,filters,list]=await Promise.all(['#bookingPanel>.panel-head-actions','.booking-filter-tools','#bookingList'].map(selector=>p.locator(selector).boundingBox()));
     assert.ok(filters.y-heading.y-heading.height>=10&&list.y-filters.y-filters.height>=16);
     await p.locator('[data-section="internalTransfers"]').click();
     assert.ok(await p.locator('#bookingTransferAction').isVisible());
     if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&[320,390,430,1440].includes(width))await p.locator('#bookingsPage').screenshot({path:'artifacts/gates/c5-bookings-'+width+'.png'});
     await p.locator('[data-section="bookingIncomeDetails"]').click();
     assert.match(await p.locator('#bookingTransferHint').innerText(),/Keine offenen Geldkonto-Auszahlungen/);
     assert.equal(await p.locator('.income-totals>div').count(),5);assert.equal(await p.locator('.income-totals').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'expanded income metrics fit');
    }
    if(page==='more'){
     await p.locator('[data-section="moreSources"]').click();
     assert.equal(await p.locator('#optionalConnections').evaluate(e=>e.open),false,'expert connections default closed');
     for(const id of ['publicSearchSetup','marketWorkerSetup'])assert.equal(await p.locator('#'+id).evaluate(e=>e.open),true,'connection inputs open directly');
     const headers=await p.locator('#marketSettings>summary .settings-summary strong,#optionalConnections>summary .settings-summary strong,#blockchainSettings>summary .settings-summary strong').evaluateAll(els=>els.map(e=>{const c=getComputedStyle(e);return [c.fontFamily,c.fontSize,c.fontWeight,c.lineHeight];}));assert.equal(headers.length,3);assert.deepEqual(headers[0],headers[1]);assert.deepEqual(headers[1],headers[2]);
     const arrows=await p.locator('#marketSettings>summary,#optionalConnections>summary,#blockchainSettings>summary').evaluateAll(els=>els.map(e=>{const c=getComputedStyle(e,'::after');return [c.width,c.borderRightColor,c.transform];}));
     for(const arrow of arrows)assert.deepEqual(arrow,arrows[0],'shared navigation chevron');
     await p.locator('#marketSettings>summary').click();
     const marketButton=await p.locator('#apiSettings button[type=submit]').boundingBox();
     await scan('market settings '+width);await returnFromSection(p);
     await p.locator('#blockchainSettings>summary').click();await scan('blockchain settings '+width);await returnFromSection(p);
     await revealAction(p.locator('#driveOAuthHelp a'));
     const driveLink=await p.locator('#driveOAuthHelp a').evaluate(link=>link.getBoundingClientRect().toJSON());
     assert.ok(driveLink.height>=44&&driveLink.width>=44&&driveLink.x>=0&&driveLink.x+driveLink.width<=width+1);
     await p.locator('#driveOAuthHelp>summary').click();await returnFromSection(p);
     await p.locator('[data-section="moreSources"]').click();await p.locator('#optionalConnections>summary').click();
     for(const id of ['publicSearchSetup','marketWorkerSetup'])assert.ok(await p.locator('#'+id+' input').first().isVisible());
     assert.equal(await p.locator('#optionalConnections>.more-panel-help').evaluate(e=>e.open),false);
     await p.locator('#optionalConnections>.more-panel-help>summary').click();
     const helpLink=await p.locator('#optionalConnections>.more-panel-help a').evaluate(link=>link.getBoundingClientRect().toJSON());
     assert.ok(helpLink.height>=44&&helpLink.width>=44&&helpLink.x>=0&&helpLink.x+helpLink.width<=width+1);
     const optionalButton=await p.locator('#optionalConnections>button[type=submit]').boundingBox();
     assert.ok(Math.abs(marketButton.x-optionalButton.x)<=1,'save actions align across settings views');
     if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&[320,390,430,1440].includes(width))await p.locator('#optionalConnections').screenshot({path:'artifacts/gates/c5-connections-'+width+'.png'});
     if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&[320,390,430].includes(width)){
      console.log('C5_VIEWPORT '+JSON.stringify(await p.evaluate(()=>({active:document.activeElement.className,skip:getComputedStyle(document.querySelector('.skip-to-content')).transform,skipRect:document.querySelector('.skip-to-content').getBoundingClientRect().toJSON(),viewport:{width:innerWidth,height:innerHeight,scrollY}}))));
      await p.screenshot({path:'artifacts/gates/c5-connections-viewport-'+width+'.png'});
     }
    }
    await scan(page+' '+width+' with changed disclosures expanded');scans.push({page,width,height:560});
    if(page==='more'){
     for(const selector of ['#optionalConnections>.more-panel-help'])await p.locator(selector+'>summary').click();
    }
    if(page==='bookings'||page==='more')await returnFromSection(p);
   }
   await nav('positions');if(await p.locator('#positionListHead [data-action=cancel-selection]').count())await p.locator('#positionListHead [data-action=cancel-selection]').click();assert.equal(await p.locator('.position-row-actions [data-action=archive-position]:visible').count(),0,'archive is available in management, not as permanent row icons');assert.equal(await p.locator('.position-detail-actions>.detail-edit[data-action=edit-position]:visible').count(),0,'normal rows hide editing; management has explicit editors');assert.equal(await p.locator('.position-row-actions svg').count(),0,'normal row editing uses text rather than icons');assert.equal(await p.locator('.position-actions [data-action=archive-position]').count(),0,'no large archive action');assert.equal(await p.locator('.position-actions button:visible').count(),0,'secondary actions stay collapsed');assert.equal(await p.locator('.position-actions').evaluateAll(groups=>groups.every(g=>g.parentElement.matches('.holding-expand'))),true,'shared detail action grouping');
   if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&[320,390,430,1440].includes(width))await p.screenshot({path:'artifacts/gates/ui-positions-'+width+'.png',fullPage:true});
   await manageList(p,'positions');for(const summary of await p.locator('.holding-expand>summary').all())await summary.click();await scan('expanded position actions '+width);
   const geometry=await p.locator('.position-entry').evaluateAll(rows=>rows.map(row=>{const rr=row.getBoundingClientRect(),buttons=[...row.querySelectorAll('.position-actions button,.position-row-actions button')].map(b=>{const r=b.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,bottom:r.bottom,height:r.height};});return {bottom:rr.bottom,buttons};}));
   for(const row of geometry)for(const [i,b] of row.buttons.entries()){assert.ok(b.height>=44);assert.ok(b.x>=0&&b.right<=width);assert.ok(row.bottom-b.bottom>=8,'button/focus clear of separator');for(const c of row.buttons.slice(i+1))assert.ok(b.right<=c.x||c.right<=b.x||b.bottom<=c.y||c.bottom<=b.y,'no action overlaps');}
   await clickDisclosed(p.locator('[data-action=booking-history][data-id=etf]'));const d=p.locator('#bookingHistoryDialog');await d.waitFor();await scan('history dialog '+width);assert.equal(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   assert.equal(await d.locator('.booking-value-table tr').last().locator('td').count(),5);assert.equal(await d.locator('.booking-value-table tr').last().evaluate(e=>getComputedStyle(e).display),width<=720?'grid':'table-row');
   assert.deepEqual(await d.locator('.chart-x-labels span').allTextContents(),['02.01.2023','04.01.2023'],'chart dates match labeled history records');
   const continuous=await d.locator('.chart-plot svg path[stroke="#3b8659"]').getAttribute('d');assert.equal((continuous.match(/M/g)||[]).length,1);assert.equal((continuous.match(/L/g)||[]).length,2,'three consecutive proven days form one line');
   const cell=d.locator('td[data-label="Bestand"]').first();await cell.focus();assert.match(await cell.innerText(),/2,1234568/);assert.match(await cell.getAttribute('title'),/Exakter Wert: 2\.123456789/);assert.match(await cell.evaluate(e=>getComputedStyle(e,'::after').content),/Exakter Wert: 2\.123456789/);
   if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&width===390)await p.screenshot({path:'artifacts/gates/ui-history-records-390.png'});
   assert.equal(await d.locator('h3').evaluate(e=>getComputedStyle(e).fontSize),'14px');
   if(width===320){await p.setViewportSize({width,height:360});await d.locator('[data-booking-history=close]').focus();await scan('history dialog320x360');assert.equal(await d.locator('[data-booking-history=close]').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),true,'close remains reachable in short viewport');await p.setViewportSize({width,height:560});}
   await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>document.activeElement.dataset.action),'booking-history');
  }
  // Targeted enlarged-text stress test, not a claim of physical Android OS testing.
  await p.setViewportSize({width:320,height:360});await nav('positions');await p.evaluate(()=>{const els=[...document.querySelectorAll('#positionsPage *')].map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,size]of els)e.style.fontSize=size*1.5+'px';});await scan('150percent synthetic text scale,320x360');
  assert.deepEqual(await record(),before,'presentation and navigation make zero portfolio writes');
  // Explicit synthetic evidence states; only fixture setup writes, then exact record equality.
  for(const state of ['partial','gap','missing']){
   await p.evaluate(async state=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const storage=new PortfolioStorage();const model=await storage.initialize();if(state==='missing')delete model.priceHistories.etf;else model.priceHistories.etf={currency:'EUR',source:'CSV (selbst geprüft)',points:state==='partial'?[{date:'2023-01-01',total:90},{date:'2023-01-04',total:110}]:[{date:'2023-01-02',total:100},{date:'2023-01-10',total:120}]};await storage.save(model);storage.close();},state);
   await p.reload();await ready();const fixtureBefore=await record();await p.setViewportSize({width:390,height:560});await nav('positions');await clickDisclosed(p.locator('[data-action=booking-history][data-id=etf]'));const d=p.locator('#bookingHistoryDialog'),out=d.locator('[data-booking-history=output]');await scan('history '+state+'390px');
   assert.equal(((await out.innerText()).match(/Teilweise verfügbar/g)||[]).length,1,'one partial notice; concrete missing evidence retained: '+state);
   assert.equal(await out.locator('td[data-label="Bestand"]').filter({hasText:'2,1234568'}).count(),state==='gap'?2:state==='partial'?2:1,'known quantities retained');
   if(state==='gap'){const path=await out.locator('.chart-plot svg path[stroke="#3b8659"]').getAttribute('d');assert.equal((path.match(/M/g)||[]).length,2,'two proven but separated observations');assert.equal((path.match(/L/g)||[]).length,0,'no false line across unknown days');assert.deepEqual(await out.locator('.chart-x-labels span').allTextContents(),['02.01.2023','10.01.2023']);}
   else{assert.match(await out.innerText(),state==='partial'?/Datierter Anfangsbestand fehlt/:/Historischer Schlusskurs fehlt/,'concrete missing balance or price explanation');assert.equal(await out.locator('td[data-label="Kurs"]').filter({hasText:'Fehlt'}).count(),1,'unpriced transaction date stays explicit');assert.equal(await out.locator('.chart-plot').count(),0,'zero or one known value does not invent a trend');assert.equal(await out.locator('td[data-label="Positionswert"]').filter({hasText:'Unbekannt'}).count(),state==='partial'?2:1,'unknown never rendered as zero');}
   if(state==='partial'||state==='gap'){await d.locator('[data-booking-history=view]').selectOption('balances');await scan('quantity evidence '+state+'390px');const path=await out.locator('.chart-plot svg path[stroke="#3b8659"]').getAttribute('d');assert.equal((path.match(/M/g)||[]).length,state==='gap'?2:1,'quantity time gap retained, price gap alone ignored');assert.equal((path.match(/L/g)||[]).length,state==='gap'?0:1);assert.equal(((await out.innerText()).match(/Teilweise verfügbar/g)||[]).length,1,'actual quantity uncertainty or time gap remains explicit');assert.equal(await out.locator('td[data-label="Bestand"]').filter({hasText:'Unbekannt'}).count(),state==='partial'?1:0,'unknown earlier quantity not filled with zero');await d.locator('[data-booking-history=view]').selectOption('eur');}
   if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&state==='partial')await p.screenshot({path:'artifacts/gates/ui-history-partial-390.png'});
   await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>document.activeElement.dataset.action),'booking-history');assert.deepEqual(await record(),fixtureBefore,'history '+state+' makes zero writes');console.log(engine+': history evidence '+state+', concrete cause/single notice/segments/dates/zero writes PASS');
  }
  // Proven quantity continuity is independent of an unavailable EUR valuation.
  await p.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{executeTransaction}=await import('/src/transactions.js');const storage=new PortfolioStorage();const model=await storage.initialize();executeTransaction(model,{positionId:'etf',cashPositionId:'cash',date:'2023-01-03',type:'buy',quantity:1,unitPrice:100,feeEUR:0,taxEUR:0});model.priceHistories.etf={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:'2023-01-02',total:100},{date:'2023-01-04',total:110}]};await storage.save(model);storage.close();});
  await p.reload();await ready();const metricBefore=await record();await nav('positions');await clickDisclosed(p.locator('[data-action=booking-history][data-id=etf]'));const metricDialog=p.locator('#bookingHistoryDialog'),metricOutput=metricDialog.locator('[data-booking-history=output]');
  const metricPath=()=>metricOutput.locator('.chart-plot svg path[stroke="#3b8659"]').getAttribute('d');
  const eurPath=await metricPath();assert.equal((eurPath.match(/M/g)||[]).length,2);assert.equal((eurPath.match(/L/g)||[]).length,0,'missing day price interrupts EUR value');assert.equal(await metricOutput.locator('td[data-label="Positionswert"]').filter({hasText:'Unbekannt'}).count(),1);
  await metricDialog.locator('[data-booking-history=view]').selectOption('balances');await scan('known balances despite missing price390px');
  const quantityPoints=JSON.parse(await metricOutput.locator('.chart-plot').getAttribute('data-chart-points'));assert.deepEqual(quantityPoints.map(x=>x.value),['2.123456789','3.123456789','3.123456789'],'independent exact three-day quantities');
  assert.doesNotMatch(await metricOutput.locator('.chart-y-labels').innerText(),/€|EUR|USD/,'quantity axis must not claim a monetary unit');
  const quantityPath=await metricPath();assert.equal((quantityPath.match(/M/g)||[]).length,1,'three proven consecutive quantities must form one segment: '+quantityPath);assert.equal((quantityPath.match(/L/g)||[]).length,2);assert.equal(((await metricOutput.innerText()).match(/Teilweise verfügbar/g)||[]).length,0,'price uncertainty is not unknown quantity');assert.match(await metricOutput.innerText(),/Datierte Bestandsnachweise/);assert.deepEqual(await metricOutput.locator('p.small-help').filter({hasText:'Datierte Bestandsnachweise'}).allTextContents(),['Datierte Bestandsnachweise · Keine Positionsbewertung.'],'quote CSV is not the source of journal quantities');assert.equal(await metricOutput.locator('td[data-label="Kurs"]').filter({hasText:'Fehlt'}).count(),1,'table still exposes missing price');
  if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium')await p.screenshot({path:'artifacts/gates/ui-history-quantity-390.png'});
  await metricDialog.locator('[data-booking-history=view]').selectOption('price');await scan('dated prices without interpolation390px');const pricePoints=JSON.parse(await metricOutput.locator('.chart-plot').getAttribute('data-chart-points'));assert.equal(pricePoints.length,2,'no synthetic intermediate price');assert.deepEqual(pricePoints.map(x=>x.date),['02.01.2023','04.01.2023']);
  await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>document.activeElement.dataset.action),'booking-history');assert.deepEqual(await record(),metricBefore,'all metric views make zero portfolio writes');console.log(engine+': metric-specific quantity continuity, EUR gap, no synthetic price and zero writes PASS');
  // A separate USD price fixture has no historical EUR rates: units must remain USD.
  await p.evaluate(async()=>{const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'unit-provider',name:'Synthetic unit provider'}));m.accounts.push(createAccount({id:'unit-account',name:'Synthetic USD account',providerId:'unit-provider',type:'securities'},m));m.positions.push(createPosition({id:'usd',providerId:'unit-provider',accountId:'unit-account',name:'Synthetic USD security',kind:'stock',currency:'USD',quantity:1,price:100},m));const {captureOpenings}=await import('/src/transactions.js');captureOpenings(m);m.openingPositions.find(o=>o.positionId==='usd').asOf='2023-01-01';m.priceHistories.usd={currency:'USD',source:'CSV (selbst geprüft)',points:[{date:'2023-01-02',total:1e-9},{date:'2023-01-03',total:1.1e-9}]};const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();});
  await p.reload();await ready();const unitBefore=await record();await nav('positions');await clickDisclosed(p.locator('[data-action=booking-history][data-id=usd]'));const unitDialog=p.locator('#bookingHistoryDialog'),unitOutput=unitDialog.locator('[data-booking-history=output]');
  assert.equal(await unitOutput.locator('td[data-label="Positionswert"]').filter({hasText:'Unbekannt'}).count(),2,'missing historical FX is never replaced by zero');
  for(const width of (sharedCrossRun?[320,1440]:[320,390,430,768,1440])){await p.setViewportSize({width,height:560});await unitDialog.locator('[data-booking-history=view]').selectOption('price');await scan('USD price units '+width);assert.match(await unitOutput.locator('h3').innerText(),/Kurs \(USD\)/,'ISO currency remains explicit in the existing heading');const labels=await unitOutput.locator('.chart-y-labels span').allTextContents();assert.equal(labels.length,3);for(const label of labels){assert.match(label,/^\$\s*[\d,]+E-\d+$/,'tiny actual USD price, not EUR or zero');assert.doesNotMatch(label,/€|EUR/);}assert.equal(await unitOutput.locator('.chart-y-labels').evaluate(e=>[...e.children].every(c=>c.getBoundingClientRect().width<=e.clientWidth+1)),true,'unit labels fit their existing axis column');const points=JSON.parse(await unitOutput.locator('.chart-plot').getAttribute('data-chart-points'));assert.deepEqual(points.map(x=>x.value),['1E-9 USD','1,1E-9 USD'],'full significant display retains tiny nonzero price');for(const key of ['Home','End']){await unitOutput.locator('.chart-plot').focus();await p.keyboard.press(key);assert.equal(await unitOutput.locator('.chart-plot').evaluate(plot=>{const t=plot.querySelector('.chart-tooltip'),a=plot.getBoundingClientRect(),b=t.getBoundingClientRect();return b.left>=a.left-1&&b.right<=a.right+1&&t.scrollWidth<=t.clientWidth+1&&b.width>=Math.min(plot.clientWidth,200)-1&&t.children[0].getBoundingClientRect().height<=22;}),true,'full historical tooltip stays inside plot at both ends');assert.match(await unitOutput.locator('.chart-tooltip').innerText(),/USD/);assert.doesNotMatch(await unitOutput.locator('.chart-tooltip').innerText(),/Bestand unbekannt|EUR-Faktor/,'price observation tooltip does not invent quantity or FX uncertainty');}await scan('visible USD tooltip '+width);if(process.env.UI_QUALITY_SCREENSHOTS&&engine==='chromium'&&width===390){await unitOutput.locator('.chart-plot').focus();await p.screenshot({path:'artifacts/gates/ui-history-price-usd-390.png'});}await unitDialog.locator('[data-booking-history=view]').selectOption('balances');assert.doesNotMatch(await unitOutput.locator('.chart-y-labels').innerText(),/€|EUR|USD/,'quantities remain currency-free even for USD security');}
  await p.keyboard.press('Escape');assert.equal(await p.evaluate(()=>document.activeElement.dataset.action),'booking-history');assert.deepEqual(await record(),unitBefore,'axis/metric choices leave exact USD evidence and portfolio unchanged');console.log(engine+': quantity/actual USD price axis units, tiny nonzero prices, five widths/Axe and zero writes PASS');
  await nav('bookings');
  assert.equal(await p.locator('[data-section="internalTransfers"]').isVisible(),false,'without bookings the transfer tab is hidden');
  assert.equal(await p.locator('#bookingTransferDetails').count(),0);
  assert.equal(await p.locator('#bookingTransferAction').isVisible(),false,'transfer matching requires a booking');
  assert.deepEqual(await record(),unitBefore,'opening the empty booking view keeps the exact record');
  await structuredQualityBrowserContract({p,nav,record,scan,engine,scans});
  await ui300BrowserContract({p,nav,record,scan,engine,scans});
  await localeDisplayBrowserContract({p,nav,record,scan,engine,scans});
  await positionValueFilterBrowserContract({p,nav,record,scan,engine,scans});
  await accountAllocationBrowserContract({p,record,engine});
  await combinedFilterAllocationBrowserContract({p,record,engine});
  assert.deepEqual(errors,[]);
  report.engines.push({engine,status:'PASS',scans,textScale:'synthetic 150% computed-text stress,320x360; not physical Android',checks:['direct deduplicated review/dedicated quality review/7 widths + compact UI300/archived scopes/no writes/offline/real editor progress','all five pages','archive visible without detail disclosure','44px actions,separator and focus clearance,no overlaps','liquidity below providers and closed','mobile labeled history records/desktop table','focused exact decimal disclosure','Escape/focus return','zero exact IndexedDB record mutations']});console.log(engine+': UI presentation,5pages/5widths/Axe,actions/spacing,history responsive/exact focus,150% text stress,zero IDB writes PASS');
 }finally{writeFileSync('artifacts/gates/ui-quality.json',JSON.stringify(report,null,2)+'\n');await ctx.close();await browser.close();}
}

finishOwnSuite();
