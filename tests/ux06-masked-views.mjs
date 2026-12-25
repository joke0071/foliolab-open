import assert from 'node:assert/strict';
import {base,monitor,charts} from './ux06-start-fixture.mjs';
import {blankModel,createPosition,createProvider,backup,safeImport} from '../src/model.js';
import {captureOpenings} from '../src/transactions.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {fund,proposal,start,withPrices} from './w07-fixture.mjs';
import {recordImportBatch} from '../src/import-batch-undo.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {cashA} from './import-batch-undo-fixture.mjs';
import {HOLDINGS_REMINDER_KEY as key,HOLDINGS_SKIP_KEY as skip} from '../src/cash-terms-ui.js';
const now='2026-11-12T13:47:32Z',day=now.slice(0,10);
function make(type){
 const initial=blankModel();initial.settings.autoRefresh='off';
 if(type==='undo'){
  const normalize=m=>safeImport(JSON.parse(backup(m,{includeHistory:true})));
  const draft=planBookingFileSelection(initial,[inspectCSVBytes(cashA.buffer,{name:cashA.name})],{accounts:{},transfers:{}}).draft;
  const id='batch-X7985',m=normalize(recordImportBatch(initial,normalize(draft),{id,createdAt:Date.parse(now)}));
  m.providers[0].name='Bank-X8734';m.accounts[0].name='Konto-X8953';
  return {initial,m,bookingOperation:{kind:'import',id,count:2}};
 }
 if(type==='coverage'){
  const m=blankModel();m.settings.autoRefresh='off';
  m.providers.push(createProvider({id:'broker-X6437',name:'Bank-X8734',type:'broker'}));
  const id='price-X8590';
  m.positions.push(createPosition({id,name:'Titel-X9156',kind:'etf',currency:'EUR',quantity:1,price:100,providerId:m.providers[0].id},m));
  m.priceHistories[id]={source:'CSV (selbst geprüft)',currency:'EUR',points:[2,3,5,6,9,10,11,12].map(n=>({date:'2026-11-'+String(n).padStart(2,'0'),total:100}))};
  captureOpenings(m);m.openingPositions[0].asOf='2026-11-02';
  return {initial,m};
 }
 const first=withPrices(prepareHoldings(initial,{date:start,rows:[{...fund,account:'Depot-X9863',name:'Anteil-X5623'}]}).draft);
 const {view,bindings}=proposal(first,[{quantity:'12.3456'}]);
 const m=prepareHoldingUpdates(first,compareHoldingUpdates(first,view,bindings)).draft;
 m.positions[0].quoteAsOf='2025-08-17T14:34:00Z';
 return {initial:first,m};
}
// Reuse the isolated R3 entry. All data and browser contexts are disposable.
async function check(browser,entry,type,width){
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',timezoneId:'UTC',viewport:{width,height:880}});
 try{await scenario(ctx,entry,type,width);}finally{await ctx.close();}
}
async function scenario(ctx,entry,type,width){
 const {m,initial,bookingOperation}=make(type),errors=[];
 const markers=/X\d{4}|16[.,]7931|12[.,]3456|31\.03\.2025|08\.01\.2025|17\.08\.2025|14:34|13:47:32|2025-03-31|2025-08-17|Freiwilliger Bestandsabgleich|Jüngster bestätigter|Letzter bestätigter|Nächster Hinweis ab|Import übernommen|2 Buchungen|Nur dieser Stapel|Umfang nicht belegt|Kurs-CSV für|Im gewählten Zeitraum fehlen Schlusskurse|Ältere Angaben werden übersprungen|Fehlende Positionen bleiben unverändert|Neuauswahl ersetzt/i;
 await ctx.routeWebSocket('**/*',socket=>{errors.push('websocket');return socket.close();});
 await ctx.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url()),file=u.pathname.slice(1)||'index.html';
  if(req.method()==='GET'&&u.origin===new URL(base).origin&&!req.postDataBuffer()){
   // Provide only an in-memory comparison. No images, files, authentication or transport.
   if(file==='src/screenshot-preview/adapter.js')return route.fulfill({contentType:'text/javascript',body:`export function mountPreview(options){
    let issued;window.localProposal=({view,bindings})=>{
     if(!options.canSelect())return false;
     const receive=options.select();
     issued={view,receive,snapshot:JSON.stringify(view),confirmedSources:bindings};
     return receive(view);
    };return ()=>issued;
   }`});
   if(/^(index\.html|ux06-[a-f0-9-]+\.(js|html)|styles\.css|manifest\.webmanifest|src\/[\w./-]+|icons\/[\w.-]+)$/.test(file))return route.fulfill({path:file});
  }
  errors.push('request');return route.abort();
 });
 const p=await ctx.newPage(),q=s=>p.locator(s),toggle=q('#previewToggle');
 p.on('pageerror',()=>errors.push('pageerror'));
 p.setDefaultTimeout(5500);
 await p.clock.setFixedTime(new Date(now));
 await p.addInitScript(()=>addEventListener('foliolab:ready',()=>window.ready=true));
 const ready=()=>p.waitForFunction(()=>window.ready&&document.getElementById('appStartup').hidden);
 const open=async url=>{await p.goto(url);await ready();};
 const state=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioBackupRecord}=await import('/src/atomic-storage.js');
  const {backup}=await import('/src/model.js'),db=await openPortfolioDB();
  try{const data=await readPortfolioBackupRecord(db);return {data,backup:backup(JSON.parse(data.record.raw),{includeHistory:true})};}finally{db.close();}
 });
 // Seed synthetic IndexedDB and local preferences before the R3 write monitor.
 await open(base);
 await p.evaluate(async({m,initial,bookingOperation,key})=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),store=new PortfolioStorage();
  try{await store.initialize({deferNew:true});await store.save(initial);await store.save(m,{bookingOperation});}finally{store.close();}
  localStorage.setItem(key,'2025-03-01');
 },{m,initial,bookingOperation,key});
 const saved=await state(),ax=await ctx.newCDPSession(p);
 const active=()=>p.evaluate(()=>document.activeElement.id||document.activeElement.tagName);
 const focus=async loc=>assert.ok(await loc.evaluate(n=>n===document.activeElement),String(loc)+' instead focused '+await active());
 const clean=async label=>{
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const channels=[await p.content(),await q('body').innerText(),await q('body').ariaSnapshot(),
   JSON.stringify((await ax.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored)),
   await p.evaluate(()=>JSON.stringify([location.href,history.state,document.title,document.activeElement.outerHTML,Array.from(document.querySelectorAll('input,textarea,select,[title],[role=status],[role=tooltip]'),e=>[e.value,e.title,e.textContent])]))];
  for(const [i,data] of channels.entries())assert.doesNotMatch(data,markers,label+' channel '+i+' '+data.match(markers)?.[0]);
  assert.equal(await q('#maturityReminder,#holdingsStatus,#holdingsPreference,#bookingUndo,#importBatchManagement,#providerSettings,#coverageEvidence,#editDialog,#setupComparison,.chart-tooltip,[role=tooltip]:visible').count(),0);
  assert.notEqual(await active(),'BODY',label);
  assert.deepEqual(await state(),saved);assert.deepEqual(errors,[]);
  assert.deepEqual(await p.evaluate(()=>[audit.leaks.slice(0,5),audit.writes]),[[],[]],label);
 };
 const mask=value=>p.evaluate(async hidden=>{
  const app=await import('/src/app.js');
  if(!hidden)audit.locked=false;
  app.setDashboardAmountsHidden(hidden);
  if(hidden)audit.locked=true;
 },value);
 const cycle=async(loc,label)=>{
  await loc.focus();await focus(loc);await mask(true);await clean(label);await mask(false);await focus(loc);
 };
 const route=type==='undo'?'?page=bookings':type==='coverage'?'?page=history':'';
 await p.addInitScript(monitor,{pattern:markers.source,charts});
 await open(entry+route);await clean('cold');await focus(toggle);await toggle.click();
 if(type==='monthly'){
  const hint=q('#maturityReminder'),review=q('#holdingsReview');
  assert.match(await hint.innerText(),/Freiwilliger Bestandsabgleich/);
  await toggle.click();await clean('reminder');await focus(toggle);await toggle.click();
  await hint.click();assert.match(await q('#holdingsStatus').innerText(),/31\.03\.2025/);
  await cycle(q('#holdingsFrequency'),'monthly preference');
  await cycle(q('#holdingsSkip'),'skip');
  for(const older of [false,true]){
   await review.click();await p.waitForFunction(()=>typeof window.localProposal==='function');
   const selection=proposal(m,[{coverage:'partial',quantity:'16.7931'}],older?'2025-02-21':'2025-04-21');
   assert.ok(await p.evaluate(data=>window.localProposal(data),selection));
   const comparison=q('#setupComparison'),before=await comparison.innerText();
   assert.match(before,older?/Ältere Angaben werden übersprungen/:/Fehlende Positionen bleiben unverändert/);
   await cycle(q('#setupDialog [data-setup=cancel]'),older?'W07 older':'W07 partial');
   assert.equal(await comparison.innerText(),before);
   p.once('dialog',d=>d.accept());
   await q('#setupDialog [data-setup=cancel]').click();await focus(review);
   await p.evaluate(()=>delete window.localProposal);
  }
  // Only the second tab changes the skip preference after seeding.
  const peer=await ctx.newPage();await peer.goto(base+'styles.css');
  await p.evaluate(k=>{window.events=0;addEventListener('storage',e=>{if(e.key===k)events++;});},skip);
  const outcomes=[];
  for(const mode of ['review','skip','dialog']){
   const control=mode==='skip'?q('#holdingsSkip'):review;
   await control.focus();
   if(mode==='dialog'){await review.click();await focus(q('#setupTitle'));}
   await mask(true);
   await peer.evaluate(({skip,day})=>localStorage.setItem(skip,day),{skip,day});
   await p.waitForFunction(n=>events===n,2*outcomes.length+1);
   await clean(mode+' skip via sibling');
   await mask(false);
   assert.ok(await q('#holdingsActions').isHidden());assert.match(await q('#holdingsStatus').innerText(),/12\.12\.2026/);
   if(mode==='dialog'){
    await focus(q('#setupTitle'));
    await q('#setupDialog [data-setup=cancel]').click();
   }
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   outcomes.push(await active());
   console.log(width,mode,'after skip',['BODY','holdingsFrequency'].includes(outcomes.at(-1))?outcomes.at(-1):'unexpected');
   await peer.evaluate(skip=>localStorage.removeItem(skip),skip);
   await p.waitForFunction(n=>events===n,2*outcomes.length);
   assert.ok(await review.isVisible());
  }
  await peer.close();
  assert.deepEqual(await p.evaluate(()=>audit.writes),[]);
  await p.goto(entry+'?page=more#moreAccounts');
  // A fragment change alone would keep the revealed document.
  await p.reload();await ready();assert.ok(await p.evaluate(()=>audit.locked&&audit.neutral));
  await clean('restart accounts');await toggle.click();
  await q('[data-provider-settings]>summary').first().click();
  const summary=q('[data-account-evidence]>summary').first();await summary.click();
  const facts=await q('.account-evidence-body').first().innerText();
  assert.match(facts,/31\.03\.2025.*12\.3456.*Kursstand.*17\.08\.2025/);
  await cycle(summary,'dated evidence');
  assert.deepEqual(outcomes,['holdingsFrequency','holdingsFrequency','holdingsFrequency']);
 }else if(type==='undo'){
  const label=await q('#bookingUndoLabel').innerText();
  assert.match(label,/13:47:32.*Import übernommen.*2 Buchungen/s);assert.doesNotMatch(label,/Bank-X8734/);
  await cycle(q('#undoBookingAction'),'undo metadata');
  await q('#importBatchManagement >summary').click();await q('#importBatchSelect').selectOption('batch-X7985');
  await q('#previewImportBatch').click();
  assert.match(await q('#editDialog').innerText(),/Nur dieser Stapel.*Konto-X8953/s);
  await cycle(q('[name=confirmBatchUndo]'),'batch scope');await q('#cancelDialog').click();
 }else{
  // Verify Back while masked. Ordinary CSV return focus is a separate contract.
  await q('#historyCoverage>summary').click();
  const link=q('[data-coverage-position]');assert.match(await q('#coverageEvidence').innerText(),/fehl[et]n? Schlusskurse.*Gesamtwert nicht vollständig.*Titel-X9156/s);
  await link.hover();await cycle(link,'closing price hint');
  await link.click();assert.equal(await q('#priceCSVPosition').inputValue(),'price-X8590');
  await toggle.click();await clean('CSV');await p.goBack();await clean('Back');await focus(toggle);
  await toggle.click();assert.equal(new URL(p.url()).search,'?page=history');
 }
 await toggle.click();await clean('remask');await p.reload();await ready();await clean('reload');await focus(toggle);
}

export async function checkMaskedViews(browser,entry,types=['monthly','undo','coverage']){
 const failed=[];
 assert.ok(types.length&&types.every(type=>['monthly','undo','coverage'].includes(type)));
 for(const width of [1440,390])for(const type of types){
  try{
   await check(browser,entry,type,width);
   console.log('PASS UX06',width,type);
  }catch(error){
   // Assertion diffs and browser stacks can contain DOM, storage or request data.
   const line=error.stack?.match(/ux06-masked-views[.]mjs:(\d+)/)?.[1];
   failed.push(type+' '+width+' line '+(line||'?'));
  }
 }
 assert.deepEqual(failed,[]);
}
