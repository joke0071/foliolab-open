import {manageList} from './browser-management-mode.mjs';
import {clickDisclosed,returnFromSection} from './browser-disclosures.mjs';
import {observeLiveStartup} from './live-startup-diagnostics.mjs';
import {seedWealthModelHistory} from './browser-wealth-model-history.mjs';
import {seedHistoryEstimate,verifyHistoryEstimate} from './browser-history-display-estimates.mjs';
// Manual release gate: actual published bytes, isolated synthetic profiles, no API credentials.
// Run from the matching release checkout: RELEASE_SHA=<sha> node tests/browser-live-acceptance.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {historyFixture} from './booking-history-fixture.mjs';
import {annualFixture} from './annual-overview-fixture.mjs';
import {transferFixture} from './transfer-matching-fixture.mjs';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
const base=process.env.ACCEPTANCE_BASE||'http://127.0.0.1:4173/',sha=process.env.RELEASE_SHA;
assert.match(sha||'',/^[0-9a-f]{40}$/,'Specify the actual matching release SHA');
const require=createRequire(import.meta.url),axe=await readFile(require.resolve('axe-core/axe.min.js'),'utf8');
const sw=await readFile('sw.js','utf8'),cache=sw.match(/const CACHE='([^']+)'/)[1],assets=JSON.parse(sw.match(/const ASSETS=(\[[^\n]+\]);/)[1].replaceAll("'",'"'));
assert.equal(new Set(assets).size,assets.length,'unique precache');
const useProxy=!!process.env.HTTPS_PROXY&&new URL(base).hostname!=='127.0.0.1';
const browser=await chromium.launch({headless:true,args:useProxy?['--ignore-certificate-errors']:[],...(useProxy?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}}:{})});
// The execution environment's HTTPS inspection proxy uses a CA outside Chromium's store.
// This is transport setup only; HTTPS certificate validation is not part of this acceptance.
const options={ignoreHTTPSErrors:useProxy,viewport:{width:390,height:900},acceptDownloads:true};
const report={sha,cache,base,startedAt:new Date().toISOString(),proxyCertificateException:useProxy,assetHashes:[],assetResponses:[],loadedAssets:[],checks:[],scans:[]},contexts=[],errors=[];
let diagnoseStartup=null;
const hash=b=>createHash('sha256').update(b).digest('hex');
const local=async path=>readFile(path==='./'?'index.html':path.replace(/^\.\//,''));
const context=async()=>{const c=await browser.newContext(options);contexts.push(c);await c.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());return c;};
const nav=(p,tab)=>p.locator(':is(#mobileNav,#sidebarNav) [data-page="'+tab+'"]:visible').click();
const verifyBackupHelp=async p=>{
 await p.locator('#backupPasswordSetup > summary').click();
 await p.getByText('Was wird gesichert?',{exact:true}).click();
 const copy=p.locator('.backup-password-help p').first();
 assert.ok(await copy.isVisible());
 assert.match(await copy.innerText(),/Das Backup enthält weder Google-Zugriffstokens noch private Geräteschlüssel\. Bei verbundenem Drive verwendet FolioLab den kurzlebigen Zugriffstoken für Anfragen an Google\./);
};
const state=async p=>p.evaluate(async()=>{const {PortfolioStorage}=await import('./src/browser-portfolio-storage.js');const s=new PortfolioStorage();try{return await s.initialize();}finally{s.close();}});
const scan=async(p,scope,label)=>{const v=await p.evaluate(async scope=>(await axe.run(scope,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),scope);assert.deepEqual(v,[],label);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow');report.scans.push({label,violations:0});};
const restore=async(p,bytes,password=null)=>{await nav(p,'more');const dialogs=[];const handle=async d=>{dialogs.push(d.type());await d.accept(d.type()==='prompt'?password:undefined);};p.on('dialog',handle);try{await p.locator('#backupFile').setInputFiles({name:'synthetic-release.json',mimeType:'application/json',buffer:Buffer.from(bytes)});await p.waitForFunction(()=>/Backup wiederhergestellt|Import abgeschlossen/.test(document.getElementById('toast').textContent));}finally{p.off('dialog',handle);}assert.ok(dialogs.includes('confirm'));if(password)assert.ok(dialogs.includes('prompt'));};
try{
 await mkdir('artifacts/gates/live',{recursive:true});
 const c=await context(),p=await c.newPage();await p.addInitScript({content:axe});p.on('pageerror',e=>errors.push(e.message));
 const observed=[];p.on('response',r=>{if(r.url().startsWith(base))observed.push(r);});
 diagnoseStartup=await observeLiveStartup(p,base);
 assert.equal((await p.goto(base,{waitUntil:'networkidle'})).status(),200);
 // Independent HTTP requests bypass browser/SW caches and compare deployed files.
 const paths=[...assets,'./sw.js','./LICENSE'];let next=0;
 await Promise.all(Array.from({length:8},async()=>{while(next<paths.length){const path=paths[next++],url=new URL(path,base);url.searchParams.set('release-check',sha);const observation={path,url:url.href,requestedAt:Date.now()};report.assetResponses.push(observation);let r;try{r=await c.request.get(url.href);observation.status=r.status();observation.headers=r.headers();if(r.status()!==200)observation.body=(await r.text()).slice(0,2048);}catch(error){observation.networkError=String(error);throw error;}assert.equal(r.status(),200,path);const actual=hash(await r.body()),expected=hash(await local(path));assert.equal(actual,expected,'published bytes '+path);report.assetHashes.push({path,sha256:actual});if(report.assetHashes.length%25===0)console.log('Asset hashes verified: '+report.assetHashes.length+'/'+paths.length);}}));
 console.log('LIVE published bytes: '+paths.length+' exact SHA-256 matches, '+cache);
 for(const r of observed){const url=new URL(r.url()),path='./'+url.pathname.slice(new URL(base).pathname.length);if(paths.includes(path)){assert.equal(hash(await r.body()),hash(await local(path)),'loaded '+path);report.loadedAssets.push(path);}}
 assert.ok(report.loadedAssets.includes('./src/app.js'));assert.ok(report.loadedAssets.includes('./styles.css'));
 report.checks.push('all published precache files + service worker and actual loaded application bytes match checkout');
 await nav(p,'more');await p.locator('[data-section="moreSources"]').click();assert.match(await p.locator('#portfolioStorageState').innerText(),/IndexedDB aktiv/);await p.locator('#autoRefresh').selectOption('off');await p.waitForFunction(()=>document.getElementById('autoRefresh').value==='off');
 // Actual UI account and position creation, edit and reload in a new installation.
 await nav(p,'positions');await p.locator('#addWizard').click();await p.locator('#wizardProvider').selectOption('__new__');await p.locator('#wizardProviderName').fill('SYNTHETIC Live Broker');await p.locator('#wizardAccountName').fill('SYNTHETIC Live Depot');await p.locator('#wizardName').fill('SYNTHETIC Live ETF');await p.locator('#wizardSymbol').fill('SYN');await p.locator('#wizardQuantity').fill('2.5');await p.locator('#wizardNext').click();await p.waitForFunction(()=>document.getElementById('wizardTitle')?.textContent==='Anlage hinzugefügt');await p.locator('#wizardPortfolio').click();
 let created=await state(p);assert.equal(created.positions[0].quantityExact,'2.5');assert.equal(created.accounts[0].name,'SYNTHETIC Live Depot');
 await manageList(p,'positions');await p.locator('[data-action="edit-position"]').first().click();await p.locator('#dialogFields [name="name"]').fill('SYNTHETIC Live ETF edited');await p.locator('#saveDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});await p.reload();assert.equal((await state(p)).positions[0].name,'SYNTHETIC Live ETF edited');
 report.checks.push('real UI provider/account/position creation, edit, IndexedDB commit and reload');
 const h=historyFixture(),m=h.model;m.settings.autoRefresh=false;
 for(const other of [annualFixture().model,transferFixture()]){
  // These independent synthetic models start their own sequence at 1. Give the
  // composed fixture global identities before its first storage/restore.
  let next=Math.max(0,...m.journalEntries.map(j=>j.sequence))+1;
  for(const entry of other.journalEntries)entry.sequence=next++;
  for(const key of ['providers','accounts','positions','bookings','journalEntries','openingPositions','externalCashFlows','snapshots'])m[key].push(...other[key]);
 }
 // Synthetic data only, assembled using the actually delivered model/history engines.
 const synthetic=await p.evaluate(async({m,event,stream,NOW})=>{const {createPosition,snapshot,backup}=await import('./src/model.js');const {acceptHistory,historyPreview}=await import('./src/wallet-history-state.js');const {replayWalletHistory}=await import('./src/wallet-history-core.js');const w=createPosition({providerId:m.providers[0].id,accountId:m.accounts[0].id,name:'SYNTHETIC Live ETH',kind:'crypto',symbol:'ETH',coinId:'ethereum',quantity:1,price:0,wallet:{enabled:true,chain:'evm',chainId:1,address:'0x1111111111111111111111111111111111111111'}},m);m.positions.push(w);m=acceptHistory(m,historyPreview({replay:replayWalletHistory({events:[event],streams:[stream]}),issues:[]},{id:'wallet-history:'+w.id,chain:'eth',walletKey:w.id,acceptedAt:NOW}));snapshot(m,'2026-10-24','SYNTHETIC',{manualTotalEUR:'30000'});return {json:backup(m,{includeHistory:true}),wallet:w.id};},{m,event:event(),stream:stream(),NOW});
 await restore(p,synthetic.json);assert.equal((await state(p)).bookings.length,m.bookings.length);
 assert.match(await p.locator('#toast').innerText(),/frühere Gesamtwerte wurden übersprungen|früherer Gesamtwert wurde übersprungen/);
 assert.deepEqual((await state(p)).snapshots,[]);
 for(const width of [320,390,1440]){await p.setViewportSize({width,height:1000});for(const tab of ['dashboard','history','positions','bookings','more']){await nav(p,tab);await scan(p,'#'+tab+'Page',width+' '+tab);}await p.screenshot({path:'artifacts/gates/live/'+width+'.png'});}
 await nav(p,'positions');const hist=p.locator('[data-action="booking-history"][data-id="'+h.ids[0]+'"]');await clickDisclosed(hist);await p.locator('#bookingHistoryDialog').waitFor({state:'visible'});assert.match(await p.locator('#bookingHistoryDialog').innerText(),/6.200/);await scan(p,'#bookingHistoryDialog','ETF history');await p.keyboard.press('Escape');assert.ok(await hist.evaluate(el=>document.activeElement===el));
 await clickDisclosed(p.locator('[data-action="wallet-history"][data-id="'+synthetic.wallet+'"]'));await p.waitForFunction(()=>document.querySelector('#walletHistoryDialog [data-history="output"]').textContent.includes('Gespeicherte Historie'));await scan(p,'#walletHistoryDialog','saved synthetic crypto history');await p.keyboard.press('Escape');
 await p.locator('[data-filter="__review"]').click();assert.ok(await p.locator('#qualityReviewTools').isVisible());
 await nav(p,'bookings');await p.locator('[data-section="bookingIncomeDetails"]').click();assert.ok(await p.locator('#incomeYear').isVisible());
 await clickDisclosed(p.locator('[data-action="transfer-matching"]'));await p.locator('[data-transfer="out"]').selectOption('out');await p.locator('[data-transfer-in][value="in"]').check();await p.locator('[data-transfer-in][value="in2"]').check();assert.match(await p.locator('[data-transfer="preview"]').innerText(),/Mengen stimmen überein/);await scan(p,'#transferMatchingDialog','split transfer preview');await p.keyboard.press('Escape');
 report.checks.push('five tabs at 320/390/1440, ETF and saved crypto histories, bookings, annual filters, quality actions, transfer preview and dialog focus');
 await nav(p,'more');await p.locator('[data-section="moreData"]').click();const plainDownload=p.waitForEvent('download');await p.locator('#exportBackup').click();const plain=await readFile(await(await plainDownload).path(),'utf8');assert.equal(JSON.parse(plain).positions.length,m.positions.length+1);assert.equal(JSON.parse(plain).walletHistory,undefined);
 await p.locator('#backupPasswordSetup').evaluate(el=>el.open=true);const password='synthetic-release-password-2026';await p.locator('#backupPassword').fill(password);await p.locator('#backupPasswordConfirm').fill(password);await p.locator('#saveBackupPassword').click();await p.locator('#exportEncryptedBackup').waitFor({state:'visible'});await p.waitForFunction(()=>!document.getElementById('exportEncryptedBackup').disabled);await p.locator('#fullBackupIncludeHistory').check();await p.locator('#fullBackupIncludeSettings').check();const encryptedDownload=p.waitForEvent('download');await p.locator('#exportEncryptedBackup').click();const encrypted=await readFile(await(await encryptedDownload).path(),'utf8');assert.equal(encrypted.includes('SYNTHETIC Live ETH'),false);
 for(const [label,bytes,pwd] of [['plain',plain,null],['encrypted',encrypted,password]]){const rc=await context(),rp=await rc.newPage();rp.on('pageerror',e=>errors.push(e.message));await rp.goto(base);await restore(rp,bytes,pwd);await rp.reload();const restored=await state(rp);assert.equal(restored.positions.length,m.positions.length+1);assert.deepEqual(restored.bookings,(await state(p)).bookings);if(pwd){assert.equal(restored.walletHistory.sessions.length,1);assert.equal(restored.settings.autoRefresh,'off');}else assert.equal(restored.walletHistory,undefined);report.checks.push(label+' actual UI download -> fresh profile UI restore -> reload, exact bookings');}
 await p.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?.active?.state==='activated';},null,{timeout:60000});await p.reload();await p.waitForFunction(()=>!!navigator.serviceWorker.controller);const reg=await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update();return {url:r.active.scriptURL,caches:await caches.keys()};});assert.ok(reg.caches.includes(cache));assert.equal(reg.caches.filter(k=>k.startsWith('foliolab-open-')).length,1);
 await c.setOffline(true);await p.reload();await nav(p,'positions');assert.ok(await p.locator('#positionList').innerText().then(t=>t.includes('SYNTHETIC Live ETH')));await nav(p,'bookings');assert.ok(await p.locator('#bookingList .history-row').count()>0);await nav(p,'more');await p.locator('#addProvider').click();await p.locator('#providerName').fill('SYNTHETIC offline saved');await p.locator('#saveDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});await p.reload();assert.ok((await state(p)).providers.some(x=>x.name==='SYNTHETIC offline saved'));report.checks.push('actual service-worker control/cache update, offline reload/navigation and IndexedDB save/reload');
 await nav(p,'more');
 await p.locator('[data-section="moreData"]').click();
 await verifyBackupHelp(p);
 report.checks.push('Q05 backup help visible after offline restart with the release service worker');
 const beforeProjection=await state(p);
 await nav(p,'history');
 const projection=p.locator('#portfolioProjection');
 await p.locator('[data-section="portfolioProjection"]').click();
 await projection.locator('[name="start"]').fill('1000');
 await projection.locator('[name="monthly"]').fill('25');
 await projection.getByRole('button',{name:'Szenarien berechnen'}).click();
 assert.equal(await projection.locator('.projection-result').count(),3);
 assert.match(await projection.locator('.projection-results').innerText(),/Kaufkraft heute/);
 await scan(p,'#portfolioProjection','controlled offline projection');
 assert.deepEqual(await state(p),beforeProjection,'projection must not change portfolio or history');
 report.checks.push('actual controlled offline projection changes no portfolio data');
 await returnFromSection(p);
 const historicalReference=p.locator('[data-section="performanceDetails"]');
 await historicalReference.focus();
 await p.keyboard.press('Enter');
 assert.ok(await historicalReference.evaluate(node=>document.getElementById('performanceDetails').open&&document.activeElement===node));
 await returnFromSection(p);
 assert.ok(await p.locator('[data-section="historyDiagram"]').evaluate(node=>document.activeElement===node));
 await p.locator('[data-section="portfolioProjection"]').press('Enter');
 assert.equal(await projection.locator('[name="start"]').inputValue(),'1000');
 assert.deepEqual(await state(p),beforeProjection,'history disclosures must preserve the portfolio and simulation draft');
 report.checks.push('actual controlled offline history disclosures preserve portfolio and projection input');
 const shortHistoryId=h.ids[0];
 const readRecord=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('./src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 await p.evaluate(async id=>{
  const {PortfolioStorage}=await import('./src/browser-portfolio-storage.js');
  const store=new PortfolioStorage();
  try{
   const model=await store.initialize();
   const days=[8,5,2].map(offset=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10));
   model.priceHistories[id]={source:'CSV (selbst geprüft)',currency:'EUR',points:days.map((date,index)=>({date,total:98+index}))};
   await store.save(model);
  }finally{store.close();}
 },shortHistoryId);
 const beforeChartTools=await readRecord();
 await p.reload();
 await p.setViewportSize({width:390,height:900});
 await nav(p,'dashboard');
 const row=p.locator('[data-position-id="'+shortHistoryId+'"]');
 await p.locator('.provider-accordion').filter({has:row}).locator(':scope > summary').click();
 await row.locator(':scope > summary').click();
 await row.locator('.position-history-chart .chart-plot').waitFor();
 assert.deepEqual(await row.locator('.position-period-presets button').allTextContents(),['7 T']);
 assert.equal(await row.locator('[data-position-range="365"]').count(),0);
 const csvTools=row.locator('.position-period-more > summary');
 const replaceHistory=row.getByRole('button',{name:'CSV-Kursverlauf ersetzen',includeHidden:true});
 assert.equal(await replaceHistory.isVisible(),false);
 await csvTools.press('Enter');
 assert.equal(await replaceHistory.isVisible(),true);
 await scan(p,'[data-position-id="'+shortHistoryId+'"]','controlled offline position periods and CSV menu');
 await replaceHistory.press('Escape');
 assert.equal(await csvTools.evaluate(el=>document.activeElement===el),true);
 assert.deepEqual(await readRecord(),beforeChartTools,'opening chart tools must not persist financial data');
 report.checks.push('controlled offline position chart shows only evidenced periods and accessible read-only CSV menu');
 await seedWealthModelHistory(p);
 const beforeModelHistory=await readRecord();
 await p.reload();
 await nav(p,'history');
 await p.locator('#historyCoverage>summary').click();
 const historySource=p.locator('#historySourceStatus');
 assert.doesNotMatch(await historySource.innerText(),/erfasste Stichtage/);
 const historyOptions=p.locator('#chartPeriods .history-period-options>summary');
 await historyOptions.press('Enter');
 await p.locator('#historyBasis').selectOption('model');
 assert.match(await historySource.innerText(),/heutige Stückzahlen angenommen · keine persönliche Rendite/);
 const modelPlot=p.locator('#historyChart .chart-plot');
 const chartValues=await modelPlot.evaluate(el=>JSON.parse(el.dataset.chartPoints).map(point=>point.value.match(/[\d.]+,\d{2}/)?.[0]));
 assert.deepEqual(chartValues,['70,00','79,00','88,00','97,00']);
 assert.deepEqual((await modelPlot.locator('path[stroke="#3b8659"]').getAttribute('d')).match(/[ML]/g),['M','L','M','L']);
 await scan(p,'#chartPeriods','controlled offline model history controls');
 await p.locator('#historyBasis').press('Escape');
 assert.equal(await historyOptions.evaluate(el=>document.activeElement===el),true);
 assert.deepEqual(await readRecord(),beforeModelHistory,'model history must not change the exact IndexedDB record');
 report.checks.push('controlled offline model history is opt-in, honors gaps and preserves the exact portfolio record');
 await historyOptions.press('Enter');
 await p.locator('#historyBasis').selectOption('auto');
 await p.locator('#historyBasis').press('Escape');
 await seedHistoryEstimate(p);
 const beforeWealthEstimate=await readRecord();
 await p.reload();
 await nav(p,'history');
 await verifyHistoryEstimate(p,{scan:()=>scan(p,'#chartPeriods','controlled offline estimated chart overlay')});
 assert.deepEqual(await readRecord(),beforeWealthEstimate,'estimated overlay must not change the exact IndexedDB record');
 report.checks.push('controlled offline opt-in estimate is graphically distinct and never persists values');
 assert.deepEqual(errors,[]);report.finishedAt=new Date().toISOString();report.result='PASS';console.log('LIVE acceptance PASS: '+report.checks.length+' groups, '+report.scans.length+' Axe scans, '+paths.length+' asset matches');
}catch(error){report.result='FAIL';report.failure=String(error);if(diagnoseStartup)report.startupDiagnostics=await diagnoseStartup();throw error;}finally{report.errors=errors;await writeFile('artifacts/gates/live/report.json',JSON.stringify(report,null,2));for(const c of contexts)await c.close();await browser.close();}
