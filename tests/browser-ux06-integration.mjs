import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {checkMaskedViews} from './ux06-masked-views.mjs';
import {resolve} from 'node:path';
import {base,localEntry,cleanupEntries,charts,monitor} from './ux06-start-fixture.mjs';
import {blankModel,createAccount,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {fund,proposal,start,newIsin,withPrices} from './w07-fixture.mjs';
import {MATURITY_REMINDER_KEY as key} from '../src/cash-terms-ui.js';

function synthetic(mixed){
 const rows=[{...fund,account:'Depot-X8124',name:'Anteil-X9135'}];
 if(mixed)rows.push({type:'fixed',account:'Vertrag-X5279',quantity:'8371',maturityDate:'2028-02-29'});
 const model=withPrices(prepareHoldings(blankModel(),{date:start,rows}).draft);
 const {view,bindings}=proposal(model,mixed?[{quantity:'12.3456'},{index:1,quantity:'8321.67'}]:
  [{fields:{isin:newIsin,name:'Zugang-X8136'},status:'new',quantity:'2'}]);
 if(!mixed)Object.assign(Object.values(bindings)[0],{positionId:null,isin:newIsin});
 const m=prepareHoldingUpdates(model,compareHoldingUpdates(model,view,bindings)).draft;
 m.providers.forEach((p,i)=>p.name='Anbieter-X714'+i);
 const providerId=m.providers[0].id;
 m.accounts.push(createAccount({id:'empty-X7234',name:'Leer-X7035',providerId,type:'securities'},m));
 if(mixed){
  const accountId='wallet-X7156',id='coin-X7123';
  m.accounts.push(createAccount({id:accountId,name:'Konto-X5823',providerId,type:'wallet'},m));
  m.positions.push(createPosition({id,accountId,providerId,kind:'crypto',name:'Coin-X8120',symbol:'SYN',price:2,quantity:'0',notes:'Netzwerk: Synthese'},m));
  executeTransaction(m,{type:'buy',date:'2025-01-02',positionId:id,quantity:'2',unitPrice:2,fxRate:1});
 }
 return m;
}
const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE});
async function check(mixed,width,entry,review=false){
 const model=synthetic(mixed),errors=[];
 if(review){
  for(const currency of ['HUF','NOK'])model.accounts.push(createAccount({type:'checking',currency,
   name:'Leer-X'+(9131+model.accounts.length),providerId:model.providers[0].id},model));
  for(const position of model.positions)if(position.kind!=='cash')position.quoteAsOf='2025-08-17T13:47:00Z';
 }
 const ids=[...model.providers,...model.accounts,...model.positions].map(x=>x.id);
 if(review)ids.push('\\b(?:HUF|NOK)\\b','17[.]08[.]2025','2025-08-17','13:47');
 const marker=new RegExp(['X[0-9]{4}','12[.,]3456','8[. ]?321[,.]67','31[.]03[.]2025','2025-03-31','2028-02-29','29[.]02[.]2028',
  'Belegter Teilbestand','Gesamtportfolio offen','Historie und Einstand offen','Journalbestand prüfen','Stand 31','Bestand ergänzen ·','Termine öffnen',...ids].join('|'),'i');
 const ctx=await browser.newContext({viewport:{width,height:900},timezoneId:'UTC',serviceWorkers:'block'});
 if(review)await ctx.setOffline(true);
 let source=process.env.UX06_MAIN||'.';
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),file=url.pathname.slice(1)||'index.html';
  if(req.method()==='GET'&&url.origin===new URL(base).origin&&/^(index\.html|ux06-[a-f0-9-]+\.(js|html)|styles\.css|manifest\.webmanifest|src\/[\w./-]+|icons\/[\w.-]+)$/.test(file))
   return route.fulfill({path:resolve(source,file)});
  errors.push(req.method()+' '+url.pathname);return route.abort();
 });
 const p=await ctx.newPage(),el=s=>p.locator(s);
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>{errors.push(e.message);console.error('pageerror URL',p.url(),e.stack||e.message);});
 await p.addInitScript(()=>addEventListener('foliolab:ready',()=>window.seen=true));
 // Shift only the local test date. Browser timers and animation frames stay native.
 await p.addInitScript(()=>{
  const NativeDate=Date;
  window.setDay=iso=>{window.shift=NativeDate.parse(iso)-NativeDate.now();};
  setDay('2028-02-28T23:58:00Z');
  window.Date=class extends NativeDate{
   constructor(...args){super(...(args.length?args:[NativeDate.now()+shift]));}
   static now(){return NativeDate.now()+shift;}
  };
 });
 const open=async url=>{
  await p.goto(url);await p.waitForFunction(()=>window.seen&&document.getElementById('appStartup').hidden);
  assert.deepEqual(errors,[]);
 };
 const state=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),{backup}=await import('/src/model.js');
  const db=await openPortfolioDB();
  try{
   const record=await readPortfolioRecord(db);
   return {record,backup:backup(JSON.parse(record.raw),{includeHistory:true,omitRetiredTotals:true})};
  }finally{db.close();}
 });
 const snapshot=()=>el('#totalValue,#miniScope,#providerOverview,#liquidityOverview,#maturityReminder').evaluateAll(nodes=>nodes.map(n=>n.outerHTML));
 const reminder=el('#maturityReminder'),scope=el('#miniScope'),toggle=el('#previewToggle');
 const focus=async loc=>assert.ok(await loc.evaluate(n=>n===document.activeElement),String(loc));
 const nav=page=>el((width<720?'#mobileNav':'#sidebarNav')+' [data-page="'+page+'"]').click();
 const mask=hidden=>p.evaluate(async value=>(await import('/src/app.js')).setDashboardAmountsHidden(value),hidden);
 await open(base);
 await p.evaluate(async({model,key,mixed})=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),s=new PortfolioStorage();
  try{await s.initialize();await s.save(model);}finally{s.close();}
  if(mixed)localStorage.setItem(key,JSON.stringify({lead:7,marks:{}}));
 },{model,key,mixed});
 if(review)await p.evaluate(()=>localStorage.setItem('foliolab-open-drive-backup-settings-v1',
  JSON.stringify({mode:'off',folderId:'synthetic-X5487',folderName:'Privat-X5487'})));
 await open(base);
 const saved=await state(),normal=await snapshot();
 const stored=()=>p.evaluate(k=>localStorage.getItem(k),key);
 assert.equal(JSON.parse(saved.backup).holdingObservations.length,mixed?2:1);
 assert.equal(await toggle.count(),0);
 assert.equal(await el('#providerOverview [data-action=add-holdings]').count(),2);
 assert.match(await el('#providerOverview').textContent(),/Stand 31\.03\.2025/);
 if(mixed){
  assert.match(await reminder.innerText(),/Vertrag-X5279.*Fällig am 29\.02\.2028/);
  assert.match(await el('#providerOverview .simple-cash-account').first().textContent(),/Stand 31\.03\.2025/);
 }else assert.match(await scope.textContent(),/Belegter Teilbestand vor dem 31\.03\.2025/);
 const driveView=async()=>{
  await p.waitForFunction(()=>document.getElementById('driveFolderCurrentName')?.textContent.includes('Privat-X5487'));
  return el('#driveBackupStatus,#driveFolderCurrentName,#driveConnectionBadge').evaluateAll(nodes=>nodes.map(n=>n.outerHTML));
 };
 const baselineDrive=review?await driveView():null;
 const hint=await el('#totalHint').textContent();
 source='.';
 await open(base);assert.deepEqual(await snapshot(),normal);assert.deepEqual(await state(),saved);assert.equal(await toggle.count(),0);
 if(review){
  assert.match(hint,/Offline .*Kursstand .*17\.08\.2025.*13:47/);
  assert.equal(await el('#totalHint').textContent(),hint);
  assert.deepEqual(await driveView(),baselineDrive);
  const status=await el('#driveBackupStatus').elementHandle(),offline=await status.textContent();
  assert.match(offline,/Google Drive ist offline/);
  const active=()=>p.evaluate(()=>document.activeElement?.id||document.activeElement?.tagName);
  const colors=()=>el('#providerOverview .provider-mark,#providerOverview .provider-holdings').evaluateAll(nodes=>
   nodes.map(n=>[n.dataset.assetKind,getComputedStyle(n).getPropertyValue('--asset').trim()]));
  const tree=await ctx.newCDPSession(p),before=await colors();
  const channels=async()=>[await p.content(),await el('body').innerText(),await el('body').ariaSnapshot(),
   JSON.stringify((await tree.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored))];
  assert.ok(new Set(before.map(row=>row[1])).size>1);
  await el('#providerOverview .provider-accordion > summary').first().click();
  for(const data of await channels())for(const token of ['HUF','NOK','17.08.2025','13:47'])assert.ok(data.includes(token),token);
  await mask(true);
  const after=await colors(),result={
   leaks:(await channels()).map(data=>['HUF','NOK','17.08.2025','13:47'].filter(t=>data.includes(t))),
   hint:await el('#totalHint').textContent(),kinds:[...new Set(after.map(row=>row[0]))],
   hues:new Set(after.map(row=>row[1])).size
  };
  assert.equal(after.length,before.length);
  // Keep Playwright offline. Only the page sees these synthetic connectivity transitions.
  for(const online of [true,false]){
   const observed=await status.evaluate((node,online)=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:online});
    try{
     dispatchEvent(new Event(online?'online':'offline'));
     const state=window.FolioDriveBackup.getStatus();
     return [node.isConnected,node.hidden,node.textContent,state.message,state.offline];
    }finally{delete navigator.onLine;}
   },online);
   const message=online?'':offline;
   assert.deepEqual(observed,[false,online,message,message,!online]);
   assert.equal(await el('#driveBackupStatus,#driveFolderCurrentName,#driveConnectionBadge').count(),0);
   for(const data of await channels())assert.doesNotMatch(data,/X5487|Google Drive ist offline/);
   assert.deepEqual(errors,[]);assert.deepEqual(await state(),saved);
  }
  await mask(false);assert.deepEqual(await colors(),before);assert.equal(await el('#totalHint').textContent(),hint);
  assert.ok(await status.evaluate(node=>node.isConnected&&node===document.getElementById('driveBackupStatus')));
  assert.deepEqual(await driveView(),baselineDrive);
  console.log('PASS synthetic Drive online/offline while masked, private folder absent, same status node restored');
  await reminder.click();
  await el('[data-remind=done]').focus();await mask(true);await mask(false);
  result.action=await p.evaluate(()=>document.activeElement?.dataset.remind);
  // Exercise the existing local entry without passing a trigger. No application URL flag.
  await p.route(entry.replace(/\.html$/,'.js'),route=>route.fulfill({contentType:'text/javascript',
   body:"import {startApplication} from './src/app.js';import './src/app-entry.js';startApplication({initiallyHidden:true});"}),{times:1});
  await open(entry+'?page=positions');result.cold=await active();
  await mask(false);result.revealed=await active();
  await open(base);
  // Fault injection only. A natural null activeElement has not been demonstrated.
  result.nullFocus=await p.evaluate(async()=>{
   const app=await import('/src/app.js');
   Object.defineProperty(document,'activeElement',{configurable:true,get(){delete document.activeElement;return null;}});
   try{app.setDashboardAmountsHidden(true);return document.getElementById('totalValue').textContent;}
   catch(error){return error.name;}
   finally{delete document.activeElement;}
  });
  assert.deepEqual(await state(),saved);assert.deepEqual(errors,[]);
  console.log('Offline / focus',JSON.stringify(result));
  assert.deepEqual(result,{leaks:[[],[],[],[]],hint:'Offline · lokale Daten',kinds:['other'],hues:1,
   action:'done',cold:'maskedPositionsTitle',revealed:'pageTitle',nullFocus:'Verdeckt'});
  for(const data of await channels())assert.doesNotMatch(data,marker);
  await tree.detach();
 }
 await p.addInitScript(monitor,{pattern:marker.source,charts});
 await open(entry);
 const ax=await ctx.newCDPSession(p);
 async function clean(label){
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const channels=[await p.content(),await el('body').innerText(),await el('body').ariaSnapshot(),
    JSON.stringify((await ax.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored)),
    await el('input,textarea,select').evaluateAll(fields=>fields.map(n=>n.value).join(' '))];
  for(const [i,s] of channels.entries())assert.equal(s.match(marker)?.[0],undefined,label+' channel '+i+' '+s.match(marker)?.[0]);
  assert.equal(await el('#maturityReminder,#maturityReminderLabel,#maturityDates,#moreDates,#walletSources,#setupDialog,#editDialog,[data-action=add-holdings],'+charts).count(),0);
  assert.deepEqual(await p.evaluate(()=>[audit.leaks.slice(0,5),audit.writes]),[[],[]],label);
  assert.deepEqual(await state(),saved);assert.deepEqual(errors,[]);
 }
 await clean('cold');await focus(toggle);
 assert.ok(await el('#maskedDashboard').isVisible());
 assert.ok(await p.evaluate(()=>audit.neutral&&audit.ready===1&&audit.frames>0));
 await p.keyboard.press('Enter');assert.deepEqual(await snapshot(),normal);
 await el('#providerOverview .provider-accordion > summary').first().click();
 if(mixed)await reminder.evaluate(node=>{window.parkedReminder=node;node.focus();});
 await toggle.click();await clean('warm');await focus(toggle);
 assert.equal(await el('#totalValue').innerText(),'Verdeckt');
 assert.equal(await scope.textContent(),'');assert.ok(await scope.isHidden());
 assert.equal(await el('#miniChart').getAttribute('aria-label'),'Vermögensverlauf verdeckt');
 assert.match(await el('#providerOverview').textContent(),/Anbieter 1/);
 assert.equal(await el('dialog[open] #previewToggle').count(),1);
 if(mixed){
  await p.evaluate(()=>{
   window.parkedChanges=0;
   new MutationObserver(()=>parkedChanges++).observe(parkedReminder,{subtree:true,attributes:true,childList:true,characterData:true});
  });
  const peer=await ctx.newPage();
  await peer.goto(base+'styles.css');
  await p.evaluate(k=>{window.storageCount=0;addEventListener('storage',e=>{if(e.key===k)storageCount++;});},key);
  const preference=async(lead,count)=>{
   await peer.evaluate(({key,lead})=>lead===null?localStorage.removeItem(key):localStorage.setItem(key,JSON.stringify({lead,marks:{}})),{key,lead});
   await p.waitForFunction(n=>storageCount===n,count);
   await clean('storage '+count);await focus(toggle);
  };
  await preference(null,1);await preference(14,2);
  assert.equal(await p.evaluate(()=>new Date().toISOString().slice(0,10)),'2028-02-28');
  await p.evaluate(()=>{setDay('2028-02-29T00:01:00Z');dispatchEvent(new Event('focus'));dispatchEvent(new Event('pageshow'));});
  assert.equal(await p.evaluate(()=>new Date().toISOString().slice(0,10)),'2028-02-29');
  await clean('midnight');await focus(toggle);
  assert.deepEqual(await p.evaluate(()=>[parkedChanges,parkedReminder.isConnected,parkedReminder.hidden,parkedReminder.querySelector('span:nth-child(2)').textContent]),[0,false,true,'']);
  await peer.close();
 }
 for(const page of ['more','positions','history','dashboard']){
  await p.evaluate(next=>{history.pushState(null,'','?page='+next);dispatchEvent(new PopStateEvent('popstate'));},page);
  await clean(page);await focus(toggle);
 }
 await p.keyboard.press('Enter');assert.ok(await el('#providerOverview details[open]').count());
 if(mixed){
  assert.equal(await p.evaluate(()=>new Date().toISOString().slice(0,10)),'2028-02-29');
  assert.match(await reminder.innerText(),/Heute fällig · 29\.02\.2028/);
  await reminder.click();assert.equal(await el('#maturityLead').inputValue(),'14');
  const later=el('[data-remind=later]');await later.focus();await mask(true);await clean('dates');await mask(false);await focus(later);
  await nav('more');await el('[data-section=moreSources]').first().click();await el('#walletSources > summary').click();
  const wallet=el('[data-wallet-position=coin-X7123]');
  await wallet.click();const editor=el('#walletEnabled');await focus(editor);
  await mask(true);await clean('wallet editor');await mask(false);await focus(editor);
  await el('#cancelDialog').click();await focus(wallet);
  await p.evaluate(()=>setDay('2028-02-29T23:59:58Z'));
  await nav('dashboard');
  assert.match(await reminder.innerText(),/Heute fällig/);
  await p.waitForFunction(()=>document.getElementById('maturityReminderLabel').textContent.includes('verstrichen'));
  assert.match(await reminder.innerText(),/verstrichen/);
  assert.deepEqual(JSON.parse(await stored()),{lead:14,marks:{}});
 }else assert.match(await scope.textContent(),/31\.03\.2025/);
 const action=el('#providerOverview [data-action=add-holdings]').first();
 if(!await action.isVisible())await el('#providerOverview .provider-accordion > summary').first().click();
 await action.click();
 const setup=el('#setupTitle');await focus(setup);
 await mask(true);await clean('setup');await mask(false);await focus(setup);
 await el('#setupDialog [data-setup=cancel]').click();await focus(action);
 assert.deepEqual(await state(),saved);assert.deepEqual(await p.evaluate(()=>audit.writes),[]);assert.deepEqual(errors,[]);
 console.log('PASS',browser.version(),width,mixed?'mixed':'scope','revision',saved.record.revision,'unchanged, identical normal DOM, backup, no writes, no external requests');
 await ctx.close();
}
try{
 const entry=localEntry(true);
 await check(true,1440,entry,true);
 for(const width of [1440,390])for(const mixed of [true,false])await check(mixed,width,entry);
 await checkMaskedViews(browser,entry);
}finally{cleanupEntries();await browser.close();}
