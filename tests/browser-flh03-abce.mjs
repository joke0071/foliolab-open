import {selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.FLH03_ABCE_BASE||'http://127.0.0.1:4173/',engines={chromium,firefox,webkit},live=base.startsWith('https:'),proxy=live&&process.env.HTTPS_PROXY;

const axeSource=readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8');
const report={base,scope:['A','B','C','E'],engines:[],scans:[]};
mkdirSync('artifacts/gates',{recursive:true});
for(const engine of (process.env.FLH03_ABCE_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,ignoreHTTPSErrors:live});
 await ctx.addInitScript({content:axeSource});// Intercept external traffic only: routing app requests can stall Firefox
 // Keep actual same-origin app and service-worker delivery in this release gate.
 await ctx.route(url=>url.origin!==new URL(base).origin,r=>r.abort());
 let p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const nav=async name=>p.locator('#mobileNav [data-page="'+name+'"]:visible,#sidebarNav [data-page="'+name+'"]:visible').click();
 const scan=async label=>{report.scans.push({engine,label,status:'started'});assert.deepEqual(await p.evaluate(async()=> (await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))),[],label);const overflow=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,nodes:[...document.querySelectorAll('body *')].flatMap(el=>{const r=el.getBoundingClientRect();return r.width&&r.right>innerWidth+1?[{tag:el.tagName,id:el.id,className:String(el.className).slice(0,100),right:Math.round(r.right),width:Math.round(r.width),text:el.children.length?'':el.textContent?.slice(0,80)}]:[];}).slice(-25)}));assert.ok(overflow.scroll<=overflow.width+1,label+' overflow '+JSON.stringify(overflow));report.scans.at(-1).status='PASS';};
 const read=()=>p.evaluate(async base=>{const {openPortfolioDB,readUnverifiedRecord}=await import(new URL('src/atomic-storage.js',base));const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}},base);
 try{
  await p.goto(base);await p.waitForFunction(()=>document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  assert.equal(await p.locator('#onboarding').isVisible(),true);assert.equal(await p.locator('#dashboardEntry h2').isVisible(),true);assert.equal(await p.locator('#totalValue').isVisible(),false);
  const recovery=await p.evaluate(async base=>{
   const {openPortfolioDB}=await import(new URL('src/atomic-storage.js',base)),{blankModel,createProvider,backup}=await import(new URL('src/model.js',base));
   const m=blankModel();m.providers.push(createProvider({name:'Synthetic recovered'}));m.settings.autoRefresh=false;
   // This fixture models an existing installation, including its canonical storage marker.
   const {MODE_KEY,MODE_VALUE}=await import(new URL('src/browser-portfolio-storage.js',base));
   localStorage.setItem(MODE_KEY,MODE_VALUE);
   const db=await openPortfolioDB();await new Promise((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put({schemaVersion:1,revision:7,raw:'{damaged',settings:{},deleted:false,updatedAt:'2026-10-25'},'portfolio');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();return backup(m);
  },base);
  const original=await read();await p.reload();await p.locator('#downloadRaw').waitFor();
  for(const [width,height] of [[320,360],[390,844],[430,740],[667,320],[768,500],[1024,768],[1440,900]]){
   await p.setViewportSize({width,height});await nav('dashboard');
   assert.equal(await p.locator('#onboarding').isVisible(),false);assert.equal(await p.locator('#summaryStats').count(),0);assert.equal(await p.locator('#dashboardChange').innerText(),'–');
   assert.equal(await p.locator('#totalValue').textContent(),'–');
   if(width<=720){
    const rects=()=>p.evaluate(()=>['#dashboardEntry h2','#dashboardEntry p','#overviewMode'].map(selector=>{
     const r=document.querySelector(selector).getBoundingClientRect();
     const header=document.querySelector('#mobileHeader').getBoundingClientRect();
     return [r.x-header.x,r.y-header.y,r.width,r.height];
    }));
    const initial=await rects();
    assert.ok(initial.every(r=>r[2]>0&&r[3]>0));
    // Recovery blocks ordinary commands in capture phase, including a switch to Market.
    for(const colorScheme of ['dark','light']){
     await p.emulateMedia({colorScheme});
     await p.waitForFunction(scheme=>document.documentElement.dataset.theme===scheme,colorScheme);
     // The overview switch now changes colours instantly. The recovery controls
     // and navigation still transition independently when the theme changes.
     await p.locator('#overviewMode,#mobileNav,#downloadRaw,#recoverBackup').evaluateAll(controls=>
      Promise.all(controls.flatMap(el=>el.getAnimations({subtree:true})).map(a=>a.finished)));
     for(const mode of ['market','depot']){
      await p.locator('[data-overview-mode='+mode+']').press('Enter');
      assert.equal(await p.locator('#marketPanel').isVisible(),false);
      assert.deepEqual(await rects(),initial,'stable recovery header '+width);
     }
    }
    assert.ok(await p.locator('#totalHint').isVisible());
   }
   for(const id of ['localPortfolioStatus','mobilePortfolioStatus'])assert.match(await p.locator('#'+id).textContent(),/nicht verfügbar/);assert.equal(await p.locator('#sidebarPortfolioStatus').getAttribute('hidden'),null,'unavailable storage status is retained');
   await scan('recovery '+width+'x'+height);
  }
  for(const tab of ['positions','bookings','more']){await nav(tab);for(const id of tab==='positions'?['addWizard','addWallet','refreshAll']:tab==='bookings'?['addBooking','openCSVImport']:['addProvider','addAccount','deleteAll'])assert.ok(await p.locator('#'+id).isDisabled(),id+' recovery gate');}
  await p.evaluate(()=>document.querySelector('#addProvider').dispatchEvent(new MouseEvent('click',{bubbles:true})));
  assert.equal(await p.locator('#editDialog').isVisible(),false);assert.equal(await p.locator('#wizardDialog').isVisible(),false);
  assert.deepEqual(await read(),original,'Read-only recovery does not rewrite original bytes');
  const download=p.waitForEvent('download');await p.locator('#downloadRaw').click();const saved=await download;
  const bytes=JSON.parse(readFileSync(await saved.path(),'utf8'));assert.equal(bytes.raw,'{damaged');
  // Preserve the full restore gate and capture only non-sensitive phase evidence.
  const probe={engine,phase:'recovery',before:original.revision,dialog:null,mainFrameCommits:0};
  report.recovery??=[];report.recovery.push(probe);
  const navigation=frame=>{if(frame===p.mainFrame())probe.mainFrameCommits++;};
  p.on('framenavigated',navigation);
  try{
   await p.evaluate(()=>{window.__flh03RecoveryDocument=true;});
   p.once('dialog',async d=>{probe.dialog=d.type();await d.accept();probe.accepted=true;});
   await p.locator('#backupFile').setInputFiles({name:'synthetic-restore.json',mimeType:'application/json',buffer:Buffer.from(recovery)});
   await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   probe.phase='ready';
  }catch(error){
   probe.phase='failed';throw error;
  }finally{
   p.off('framenavigated',navigation);
   probe.pageErrors=errors.length;
   try{
    Object.assign(probe,await p.evaluate(()=>({
     originalDocument:window.__flh03RecoveryDocument===true,readyState:document.readyState,
     controlled:Boolean(navigator.serviceWorker?.controller),recovery:Boolean(document.querySelector('#downloadRaw')),
     restoring:Boolean(document.querySelector('#restoreProgress[open]')),
     active:Boolean(document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'))
    })));
   }catch{probe.domUnreadable=true;}
   try{
    const record=await read();
    probe.revision=record?.revision;probe.damaged=record?.raw==='{damaged';
   }catch{probe.idbUnreadable=true;}
   console.log('FLH03 restore',JSON.stringify(probe));
  }
  assert.equal(probe.dialog,'confirm');
  assert.ok(probe.mainFrameCommits>0);
  assert.equal(probe.originalDocument,false);
  assert.equal(probe.revision,original.revision+1);
  assert.match(await p.locator('#localPortfolioStatus').textContent(),/lokal gespeichert/);await nav('more');assert.ok(await p.locator('#addProvider').isEnabled());
  assert.equal(JSON.parse((await read()).raw).providers[0].name,'Synthetic recovered');
  console.log(engine+': A recovery/empty distinction, safe actions, 7 geometries/full axe, unchanged original download and controlled restore PASS');
  // B: independent source fixture, no observations, one existing FLH02 projection.
  await p.evaluate(async base=>{
   const {blankModel,createProvider,createPosition}=await import(new URL('src/model.js',base)),{executeTransaction}=await import(new URL('src/transactions.js',base)),{PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base));
   const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'provider',name:'Synthetic'}));
   m.positions.push(createPosition({id:'cash',providerId:'provider',name:'Cash',symbol:'A',kind:'cash',quantity:1000,price:1},m),createPosition({id:'etf',providerId:'provider',name:'ETF',symbol:'ETF',kind:'etf',quantity:0,price:100},m));
   executeTransaction(m,{positionId:'etf',cashPositionId:'cash',date:'2023-01-02',type:'buy',quantity:6,unitPrice:100,feeEUR:1,taxEUR:0});m.openingPositions.find(p=>p.positionId==='cash').asOf='2023-01-01';m.priceHistories.etf={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:'2023-01-02',total:100},{date:'2023-01-03',total:110}]};
   const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
  },base);
  const setCashStart=asOf=>p.evaluate(async ({base,asOf})=>{
   const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base));
   const s=new PortfolioStorage(),m=await s.initialize();
   m.openingPositions.find(p=>p.positionId==='cash').asOf=asOf;await s.save(m);s.close();
  },{base,asOf});
  // The ETF's zero opening is evidenced only from its first movement on Jan 2.
  await p.reload();await nav('dashboard');const incomplete=await read();
  assert.equal(await p.locator('#dashboardChange').innerText(),'–');
  assert.match(await p.locator('#dashboardChangeHint').innerText(),/Beginn des Zeitraums/);
  assert.ok(await p.locator('#miniReview').isVisible());assert.deepEqual(await read(),incomplete);
  await setCashStart('2023-01-02');
  await p.reload();await nav('dashboard');const proven=await read();
  assert.deepEqual(await p.locator('#miniChart .chart-plot').evaluate(el=>JSON.parse(el.dataset.chartPoints).map(p=>p.value.replace(/\s/g,''))),['999,00€','1.059,00€']);
  assert.match(await p.locator('#dashboardChange').innerText(),/^\+60,00\s*€$/);assert.match(await p.locator('.dashboard-change').last().innerText(),/inkl. Geldflüsse · keine Rendite/);
  assert.ok(!(await p.locator('.dashboard-change').innerText()).includes('Stichtage nötig'));assert.deepEqual(await read(),proven);
  await setCashStart(null);
  await p.reload();await nav('dashboard');assert.match(await p.locator('.dashboard-change').last().innerText(),/Teilportfolio/);assert.equal(await p.locator('#dashboardChange').innerText(),'–');
  await p.evaluate(async ({base,record})=>{const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base)),{safeImport}=await import(new URL('src/model.js',base));const s=new PortfolioStorage();await s.initialize();const m=safeImport(JSON.parse(record.raw));m.settings=record.settings;await s.save(m);s.close();},{base,record:proven});
  await p.reload();await nav('dashboard');const provenRestored=await read();
  // C: expanded source help and the always-visible backup guidance for disconnected Drive.
  await nav('more');await p.evaluate(()=>{for(const id of ['marketSettings','blockchainSettings','googleDriveBackupSetup','backupPasswordSetup']){const root=document.getElementById(id);root.open=true;root.querySelectorAll('details').forEach(d=>d.open=true);}});
  const expectedHelp={
   moreSources:[
    ['alphaVantageKey',/ETF-Tageskurse und Xetra-Suche/],
    ['marketstackKey',/Historienlücken bleiben sichtbar/],
    ['coinGeckoKey',/ohne Schlüssel nutzbar/],
    ['etherscanKey',/Fallback für weitere EVM-Netzwerke/],
    ['binplorerKey',/BEP-20 auf der BNB Smart Chain/]
   ].map(([field,text])=>[p.locator('.source-detail label').filter({has:p.locator('[name="'+field+'"]')}).locator('small'),text]),
   moreData:[
    [p.locator('#googleDriveBackupSetup .drive-footer-note'),/Nach einem Neustart Drive erneut verbinden\. Bei geschlossener App erfolgt keine Sicherung\./],
    [p.locator('#googleDriveBackupSetup').getByText(/Fehlt eine verschlüsselte Sicherung/),/lade sie aus Drive herunter und wähle sie als Datei/]
   ]
  };
  for(const [tab,help] of Object.entries(expectedHelp)){
   await p.locator('[data-section="'+tab+'"]').click();
   if(tab==='moreData'){
    assert.equal(await p.locator('#driveReady').isVisible(),false,'Drive controls require a verified target');
    assert.equal(await p.locator('#driveRestoreLocal').isVisible(),true,'Local backup remains reachable');
   }
   for(const [hint,text] of help){
    await hint.waitFor({state:'visible'});
    assert.match(await hint.innerText(),text);
    assert.equal(await hint.evaluate(node=>getComputedStyle(node).color),'rgb(75, 81, 93)');
   }
   for(const [width,height] of [[320,360],[390,844],[768,500],[1440,900]]){await p.setViewportSize({width,height});await scan('expanded settings '+tab+' '+width);}
  }
  assert.equal(await p.locator('[name="eodhdKey"]').count(),0,'Retired direct EODHD field must not return');
  assert.deepEqual(await read(),provenRestored,'Disclosure/summary changes are read-only');
  console.log(engine+': B proven 999→1059 change/no return and C expanded settings/7 help nodes/full axe PASS');
  // E: valid empty versus existing positions with missing evidence, never zero curves.
  await p.evaluate(async base=>{const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base)),{blankModel}=await import(new URL('src/model.js',base));const s=new PortfolioStorage();await s.initialize();const m=blankModel();m.settings.autoRefresh=false;await s.save(m);s.close();},base);
  await p.reload();await nav('history');assert.equal(await p.locator('#historyChart .chart-plot').count(),0);assert.equal(await p.locator('#chartPeriods').isVisible(),false);assert.equal(await p.locator('#historyCalendarDisclosure > summary').isVisible(),false);assert.equal((await p.locator('#historyPage').innerText()).split('Historische Werte noch nicht belegbar').length-1,0);
  await nav('positions');assert.equal(await p.locator('[data-action=select-positions]').count(),0,'empty portfolio has no selection action');
  for(const width of [320,390,430,768,1440]){await p.setViewportSize({width,height:850});await nav('dashboard');assert.ok(await p.locator('#onboarding').evaluate(e=>e.getBoundingClientRect().top-document.getElementById('mobileHeader').getBoundingClientRect().bottom>=7&&e.getBoundingClientRect().top<(document.getElementById('mobileNav').getBoundingClientRect().top||innerHeight)),'welcome card clears the shared header and navigation');await nav('history');assert.equal(await p.locator('.history-insights').evaluate(e=>getComputedStyle(e).borderTopWidth),'1px');await scan('C6 empty UI '+width);}
  assert.equal(await p.locator('#historyChart [data-action="start-csv-import"]').count(),0);
  assert.equal(await p.locator('#headerAddSnapshot').count(),0);
  await nav('bookings');await p.locator('#openCSVImport').click();
  assert.ok(await p.locator('#editDialog').isVisible());await p.keyboard.press('Escape');
  await p.evaluate(async base=>{const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base)),{blankModel,createProvider,createPosition}=await import(new URL('src/model.js',base));const s=new PortfolioStorage();await s.initialize();const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'p',name:'Synthetic'}));m.positions.push(createPosition({providerId:'p',name:'Unproven ETF',symbol:'UNK',kind:'etf',quantity:2,price:100},m));await s.save(m);s.close();},base);
  await p.reload();await nav('history');assert.match(await p.locator('#historyChart').innerText(),/fehlen historische Kurse oder Bestände/);
  for(const [width,height] of [[320,360],[390,844],[768,500],[1440,900]]){await p.setViewportSize({width,height});await scan('empty history '+width);}
  await p.locator('#historyChart [data-action="history-positions"]').click();assert.ok(await p.locator('#positionsPage').isVisible());
  console.log(engine+': E contextual empty/missing-history actions, compact layout/no fake curves/full axe PASS');
  // A runtime read failure must not trap an already-open dirty modal over rescue.
  await nav('more');await p.locator('#addProvider').click();await p.locator('#providerName').fill('Must not overwrite');
  await p.evaluate(async base=>{const {openPortfolioDB}=await import(new URL('src/atomic-storage.js',base));const db=await openPortfolioDB();await new Promise((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put({schemaVersion:1,revision:99,raw:'{runtime-unreadable',settings:{},deleted:false,updatedAt:'2026-10-25'},'portfolio');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();},base);
  const runtimeOriginal=await read();await p.locator('#saveDialog').click();await p.locator('#downloadRaw').waitFor({state:'attached'});
  assert.ok(await p.locator('#saveDialog').isDisabled());assert.ok(await p.locator('#cancelDialog').isEnabled());
  p.once('dialog',d=>d.accept());await p.locator('#cancelDialog').click();assert.ok(await p.locator('#downloadRaw').isVisible());assert.deepEqual(await read(),runtimeOriginal);
  console.log(engine+': A runtime failed save/read retains bytes, blocks writer and preserves modal escape/rescue PASS');
  // Runtime recovery is independent of the deferred navigation feature D.
  // Restore only through the same original-download + explicit UI restore path.
  const runtimeDownload=p.waitForEvent('download');await p.locator('#downloadRaw').click();
  const runtimeSaved=await runtimeDownload;
  assert.equal(JSON.parse(readFileSync(await runtimeSaved.path(),'utf8')).raw,runtimeOriginal.raw);
  p.once('dialog',d=>d.accept());await p.locator('#backupFile').setInputFiles({name:'synthetic-runtime-restore.json',mimeType:'application/json',buffer:Buffer.from(recovery)});
  await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await nav('more');assert.ok(await p.locator('#addProvider').isEnabled());
  // CSV review needs the same real manual-position fixture used for B.
  await p.evaluate(async ({base,record})=>{const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base)),{safeImport}=await import(new URL('src/model.js',base));const store=new PortfolioStorage();await store.initialize();const m=safeImport(JSON.parse(record.raw));m.settings=record.settings;await store.save(m);store.close();},{base,record:provenRestored});
  await p.reload();await nav('more');
  // Independent baseline navigation/discard regression. Feature D is absent:
  // ordinary dirty local cancel/Escape still needs consent; navigation is tested
  // after successful save, without pretending to solve dirty native Back.
  await p.locator('#addProvider').click();await p.locator('#providerName').fill('ABCE local draft');
  let rejectLocal=p.waitForEvent('dialog');p.once('dialog',d=>d.dismiss());await p.keyboard.press('Escape');
  assert.equal((await rejectLocal).type(),'confirm');assert.ok(await p.locator('#editDialog').isVisible());
  assert.equal(await p.locator('#providerName').inputValue(),'ABCE local draft');
  p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'addProvider');
  const beforeDraft=await read();
  await nav('positions');await p.locator('#addWizard').click();await p.locator('#wizardManual').click();await p.locator('#wizardName').fill('ABCE asset draft');
  p.once('dialog',d=>d.dismiss());await p.keyboard.press('Escape');assert.equal(await p.locator('#wizardName').inputValue(),'ABCE asset draft');
  p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');
  await nav('bookings');await p.locator('#openCSVImport').click();
  await p.locator('#csvFile').setInputFiles({name:'draft.csv',mimeType:'text/csv',buffer:Buffer.from('date;type;quantity\n2023-01-04;deposit;1')});
  await p.locator('#csvReview').getByText(/Dateiformat nicht unterstützt/).first().waitFor();
  assert.ok(await p.locator('#saveDialog').isDisabled());
  await p.locator('#cancelDialog').click();assert.deepEqual(await read(),beforeDraft);
  const previous='https://abce-navigation.invalid/previous';
  // Fulfilled synthetic document is outside production SW scope even at a root domain.
  await ctx.route(previous,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Synthetic predecessor</title><a id="enter" href="'+base+'">Open app</a></html>'}));
  const openSavedNavigation=async()=>{
   const old=p;p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await old.close();
   await p.goto(previous);await p.locator('#enter').click();
   await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv')&&document.querySelector('#mobileNav [data-page]'));
   await nav('more');
  };
  await openSavedNavigation();
  await p.locator('#addProvider').click();await p.locator('#providerName').fill('ABCE navigation saved');await p.locator('#saveDialog').click();
  await p.waitForFunction(()=>!document.getElementById('editDialog').open);const savedRecord=await read();
  assert.ok(JSON.parse(savedRecord.raw).providers.some(x=>x.name==='ABCE navigation saved'));
  const unexpected=[];p.on('dialog',async d=>{unexpected.push(d.type());await d.accept();});
  await p.reload();await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv')&&document.querySelector('#mobileNav [data-page]'));assert.deepEqual(await read(),savedRecord,'Saved state survives reload');
  // Firefox's automation reload adds a history entry here (3 -> 4); test Back
  // independently in a fresh actual predecessor/app history, keeping both checks.
  assert.deepEqual(unexpected,[],'Clean saved reload needs no warning');
  await openSavedNavigation();assert.deepEqual(await read(),savedRecord);
  p.on('dialog',async d=>{unexpected.push(d.type());await d.accept();});
  // A selected destination has its own entry. Back traverses Mehr → Übersicht
  // before leaving the app. Forward must restore both entries and the saved record.
  await Promise.all([p.waitForURL(base),p.evaluate(()=>{setTimeout(()=>history.back(),0);})]);
  await p.locator('#dashboardPage.active').waitFor();assert.deepEqual(await read(),savedRecord);
  await Promise.all([p.waitForURL(previous),p.evaluate(()=>{setTimeout(()=>history.back(),0);})]);assert.equal(p.url(),previous);
  await Promise.all([p.waitForURL(url=>url.origin===new URL(base).origin),p.evaluate(()=>{setTimeout(()=>history.forward(),0);})]);await p.waitForFunction(()=>document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  await p.locator('#dashboardPage.active').waitFor();
  await Promise.all([p.waitForURL(url=>url.searchParams.get('page')==='more'),p.evaluate(()=>{setTimeout(()=>history.forward(),0);})]);
  await p.locator('#morePage.active').waitFor();
  assert.deepEqual(await read(),savedRecord,'Saved state survives native Back/Forward');assert.deepEqual(unexpected,[],'Clean saved navigation needs no discard warning');
  console.log(engine+': baseline dirty local Escape/cancel/focus, zero draft writes, saved Reload/Back/Forward persistence PASS');
  report.engines.push({engine,status:'PASS',checks:['A startup/runtime rescue+restore','B proven/partial history','C expanded contrast','E empty history','baseline local discard+saved navigation']});
  assert.deepEqual(errors,[]);
 }finally{writeFileSync('artifacts/gates/flh03-abce.json',JSON.stringify(report,null,2)+'\n');await ctx.close();await browser.close();}
}
