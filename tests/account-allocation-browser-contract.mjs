import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';

// Use fixed categories. Browser messages, URLs and stacks can contain data.
function bootErrorKind(message){
 if(/anderen Tab geändert|Speichermodus wurde geändert/.test(message))return 'storage-conflict';
 if(/IndexedDB|QuotaExceededError|InvalidStateError/.test(message))return 'storage';
 if(/fetch dynamically imported module|load module script|Importing a module script failed/i.test(message))return 'module-load';
 if(/net::ERR_|NS_ERROR_|NetworkError/i.test(message))return 'network';
 if(/\b(?:ReferenceError|TypeError|SyntaxError|RangeError)\b/.test(message))return 'javascript';
 return 'other';
}

async function bootFailureSnapshot(p,record,origin){
 if(new URL(p.url()).origin!==origin){
  return {dom:{status:'different-origin'},canonicalRevision:{status:'different-origin'}};
 }
 let timer;
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'timed-out'}),750);});
 const observe=read=>Promise.race([
  Promise.resolve().then(read).then(value=>({status:'read',value}),()=>({status:'unavailable'})),
  deadline
 ]);
 try{
  const [dom,canonicalRevision]=await Promise.all([
   observe(()=>p.evaluate(()=>{
    const label=document.getElementById('portfolioStorageState')?.textContent;
    const labels=[['IndexedDB aktiv','indexeddb-ready'],['wird geprüft','checking'],
     ['Speicher nicht verfügbar','unavailable'],['Datenstand veraltet','conflict'],
     ['Bisheriger Browser-Speicher aktiv','legacy']];
    return {readyState:document.readyState,visibility:document.visibilityState,online:navigator.onLine,
     storage:labels.find(([text])=>label?.includes(text))?.[1]??(label?'other':'missing'),
     startupHidden:document.getElementById('appStartup')?.hidden??null,
     timeOrigin:performance.timeOrigin,controller:navigator.serviceWorker?.controller?.state??null};
   })),
   observe(async()=>{
    const revision=(await record())?.revision;
    return Number.isSafeInteger(revision)?revision:null;
   })
  ]);
  return {dom,canonicalRevision};
 }finally{clearTimeout(timer);}
}

/** Real canonical IDB fixture; shared by regular UI-quality PR/Main/live runs. */
export async function accountAllocationBrowserContract({p,record,engine,touch=false}){
 const dir='artifacts/gates/account-allocation';mkdirSync(dir,{recursive:true});
 const report={engine,scope:'UI-ALLOC01 canonical IDB read-only account/depot rings',result:'NOT_REACHED',nativeDevice:false,touch,stages:[]};
 const stage=name=>{report.stages.push(name);writeFileSync(dir+'/'+engine+'.json',JSON.stringify(report,null,2));console.log('ACCOUNT_ALLOCATION_STAGE '+engine+' '+name);};
 try{
 stage('BEGIN');await p.context().setOffline(false);
 const setup=async variant=>{
  stage('fixture-'+variant);
  const beforeReload=await p.evaluate(async variant=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel();m.settings.autoRefresh=false;
   const wallet=variant==='wallet';
   m.providers.push(createProvider({id:'alloc-provider',name:wallet?'Ledger':'Synthetische Testbank'}));
   const accounts=wallet?[['alloc-depot','Kryptowallet','wallet']]:[['alloc-depot','Depot','securities'],['alloc-cash','Tagesgeld','savings'],['alloc-empty','Leeres Depot','securities']];
   for(const [id,name,type]of accounts)m.accounts.push(createAccount({id,name,type,providerId:'alloc-provider'},m));
   for(const [i,amount]of [400,300,200,100].entries())m.positions.push(createPosition({id:'alloc-'+i,name:wallet?'Coin '+i:i===0?'Synthetischer ETF mit sehr langem Namen und eindeutigem Depotbezug':'ETF '+i,kind:wallet?'crypto':i===3?'cash':'etf',quantity:1,price:amount,providerId:'alloc-provider',accountId:'alloc-depot'},m));
   if(!wallet)m.positions.push(createPosition({id:'alloc-savings',name:'Separates Guthaben',kind:'cash',quantity:5000,price:1,providerId:'alloc-provider',accountId:'alloc-cash'},m));
   if(variant==='unknown')Object.assign(m.positions[0],{currency:'USD',fxRate:null,fxRateExact:'UNKNOWN'});
   if(variant==='separate'){
    m.positions.push(createPosition({id:'alloc-excluded',name:'Ausgeschlossen',kind:'etf',quantity:1,price:900,valuationMode:'excluded',representedByPositionId:'alloc-0',providerId:'alloc-provider',accountId:'alloc-depot'},m));
    m.positions.push(createPosition({id:'alloc-debt',name:'Verbindlichkeit',kind:'etf',quantity:1,price:70,valuationMode:'liability',economicRole:'borrowed',providerId:'alloc-provider',accountId:'alloc-depot'},m));
   }
   if(variant==='empty')m.positions=[];
   const store=new PortfolioStorage();await store.initialize();await store.save(m);
   const revision=store.revision;store.close();
   return {expectedRevision:Number.isSafeInteger(revision)?revision:null,timeOrigin:performance.timeOrigin,
    readyState:document.readyState,indexedDBReady:!!document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'),
    controller:navigator.serviceWorker?.controller?.state??null};
  },variant);
  const origin=new URL(p.url()).origin;
  const events=[];
  let droppedEvents=0,phase='reload',response=null;
  const note=event=>{if(events.length<16)events.push(event);else droppedEvents++;};
  const onNavigation=frame=>{if(frame===p.mainFrame())note({kind:'navigation'});};
  const onConsole=message=>{if(message.type()==='error')note({kind:'console-error',category:bootErrorKind(message.text())});};
  const onPageError=error=>note({kind:'page-error',category:bootErrorKind(error.name+' '+error.message)});
  const onRequestFailed=request=>{
   if(request.isNavigationRequest()||request.resourceType()==='script')
    note({kind:'request-failed',resource:request.isNavigationRequest()?'navigation':'script'});
  };
  const listeners={framenavigated:onNavigation,console:onConsole,pageerror:onPageError,requestfailed:onRequestFailed};
  for(const [event,listener] of Object.entries(listeners))p.on(event,listener);
  try{
   const reload=await p.reload();
   if(reload)response={status:reload.status(),fromServiceWorker:reload.fromServiceWorker()};
   phase='readiness';
   await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  }catch(error){
   try{
    report.bootFailure={variant,phase,beforeReload,response,tabs:p.context().pages().length,
     events:events.slice(),droppedEvents,...await bootFailureSnapshot(p,record,origin)};
    console.log('ACCOUNT_ALLOCATION_BOOT_FAILURE '+JSON.stringify(report.bootFailure));
   }catch{} // Diagnostics must preserve the original test error.
   throw error;
  }finally{
   for(const [event,listener] of Object.entries(listeners))p.off(event,listener);
  }
  await p.locator('#mobileNav [data-page=dashboard]:visible,#sidebarNav [data-page=dashboard]:visible').click();
  const summary=p.locator('#providerOverview .provider-accordion>summary');
  if(await summary.locator('..').getAttribute('open')===null)await summary.click();
 };
 const rows=p.locator('#providerOverview .has-account-allocation');
 await setup('known');const before=await record();
 assert.equal(await rows.count(),4);
 const separators=p.locator('#providerOverview :is(.provider-accordion,.provider-row,.provider-account,.asset-jump,.cash-terms-overview)');
 assert.ok(await separators.evaluateAll(nodes=>nodes.every(node=>{
  const style=getComputedStyle(node);
  return style.borderTopWidth==='0px'&&style.borderBottomWidth==='0px';
 })), 'provider, account, holding and liquidity rows are separated by spacing');
 assert.deepEqual(await rows.locator('.account-allocation>span').allTextContents(),['40 %','30 %','20 %','10 %']);
 assert.equal(await p.locator('#providerOverview .simple-cash-account').count(),1);
 assert.equal(await p.locator('#providerOverview .account-allocation-note').count(),0);
 assert.match(await p.locator('#providerOverview').innerText(),/Leeres Depot/);
 const scans=[];
 for(const width of [320,360,390,412,430,768,1440]){
  stage('width-'+width);await p.setViewportSize({width,height:850});
  const geometry=await rows.evaluateAll(nodes=>nodes.map(el=>{
   const r=el.getBoundingClientRect(),parts=[...el.querySelectorAll('.provider-holding-name,.provider-holding-right>strong,.account-allocation,.provider-position-chevron')].map(n=>n.getBoundingClientRect());
   return {height:r.height,inside:parts.every(part=>part.left>=r.left-1&&part.right<=r.right+1&&part.top>=r.top-1&&part.bottom<=r.bottom+1)};
  }));
  assert.ok(geometry.every(g=>g.inside&&g.height>=44),JSON.stringify({width,geometry}));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow '+width);
  assert.deepEqual(await p.evaluate(async()=>(await axe.run('#providerOverview',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))),[]);
  await rows.first().scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/'+engine+'-'+width+'.png'});scans.push({width,result:'PASS'});
 }
 stage('keyboard-touch-text');const first=rows.first();
 for(const keyboard of [true,false]){
  if(keyboard){await first.focus();await p.keyboard.press('Enter');}else await (touch?first.tap():first.click());
  await p.locator('#positionList .holding-expand[open] .provider-position-detail').waitFor();
  assert.ok(await p.locator('.holding-expand[open]>summary').evaluate(e=>e===document.activeElement));
  await p.goBack();await first.waitFor();
  assert.ok(await first.evaluate(e=>e===document.activeElement));
 }
 assert.equal(await first.locator('.account-allocation button,.account-allocation [tabindex]').count(),0);
 await p.setViewportSize({width:320,height:850});
 await p.evaluate(()=>document.documentElement.style.fontSize='200%');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'200% CSS system-text approximation overflow');
 assert.deepEqual(await record(),before,'all quantities/journals/raw/revision/settings unchanged');
 await setup('unknown');const unknownBefore=await record();
 assert.deepEqual(await rows.locator('.account-allocation>span').allTextContents(),[]);
 assert.match(await p.locator('.account-allocation-note').innerText(),/Gewichtung unvollständig/);
 assert.match(await rows.first().getAttribute('aria-label'),/nicht verfügbar/);
 await p.screenshot({path:dir+'/'+engine+'-unknown.png'});assert.deepEqual(await record(),unknownBefore);
 await setup('separate');const separateBefore=await record();
 assert.deepEqual(await rows.locator('.account-allocation>span').allTextContents(),['40 %','30 %','20 %','10 %']);
 assert.equal(await p.locator('#providerOverview .account-allocation-note').count(),0);
 assert.match(await rows.last().getAttribute('aria-label'),/Verbindlichkeit/);
 assert.deepEqual(await record(),separateBefore);
 await setup('wallet');const walletBefore=await record();
 assert.equal(await p.locator('#providerOverview .provider-note').innerText(),'Kryptowallet · 4 Positionen');
 assert.equal(await p.locator('#providerOverview :is(.provider-account-head,.account-allocation-note)').count(),0);
 assert.deepEqual(await rows.locator('.account-allocation>span').allTextContents(),['40 %','30 %','20 %','10 %']);
 await p.screenshot({path:dir+'/'+engine+'-wallet.png'});assert.deepEqual(await record(),walletBefore);
 await setup('empty');const emptyBefore=await record();assert.equal(await rows.count(),0);
 assert.doesNotMatch(await p.locator('#providerOverview').innerText(),/NaN|Infinity/);assert.deepEqual(await record(),emptyBefore);
 Object.assign(report,{result:'PASS',scans,checks:['40/30/20/10 including depot cash; separate savings excluded from denominator','UNKNOWN suppresses every share in its account','excluded/liability no share; no denominator dilution','empty account no fabricated shares','keyboard/click/detail retained; no new focus stops','exact complete IDB invariance; enlarged text'],nativeDevice:false});stage('RESULT_PASS');
 }catch(error){report.result='FAIL';report.error=String(error);stage('RESULT_FAIL');throw error;}
 finally{writeFileSync(dir+'/'+engine+'.json',JSON.stringify(report,null,2));}
}
