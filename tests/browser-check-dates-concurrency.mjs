import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {CHECK_DATES_KEY} from '../src/cash-terms-ui.js';
import {fund} from './w07-fixture.mjs';

const origin='http://127.0.0.1:4173',url=origin+'/?page=more#moreDates';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',timezoneId:'Europe/Vienna',reducedMotion:'reduce'});
 const errors=[];
 ctx.setDefaultTimeout(6000);
 ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
 await ctx.route('**/*',route=>{
  const request=route.request(),u=new URL(request.url());
  if(u.origin!==origin||u.pathname.startsWith('/api/')||request.method()!=='GET'){
   errors.push(u.pathname);return route.abort();
  }
  return route.fulfill({path:u.pathname==='/'?'index.html':u.pathname.slice(1)});
 });
 await ctx.addInitScript(()=>window.addEventListener('foliolab:ready',()=>{window.appReady=true;}));
 // Fix the calendar only. Both tabs still use the same real time origin for races.
 if(process.env.CHECK_FIXED_DATE)await ctx.addInitScript(()=>{
  const fixed=Date.parse('2024-02-29T15:00:00Z');
  window.Date=class extends Date{
   constructor(...args){super(...(args.length?args:[fixed]));}
   static now(){return fixed;}
  };
 });
 const tabs=await Promise.all([ctx.newPage(),ctx.newPage()]),[a,b]=tabs;
 const both=fn=>Promise.all(tabs.map(fn));
 const ready=p=>p.waitForFunction(()=>window.appReady);
 await a.goto(origin);await ready(a);
 const {draft}=prepareHoldings(blankModel(),{date:'2023-12-31',rows:[fund]});
 draft.settings.autoRefresh='off';
 await a.evaluate(async model=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage();await store.initialize({deferNew:true});
  await store.save(model);await store.save(model,{bookingOperation:{kind:'import',id:'race',count:0}});store.close();
  localStorage.setItem('foliolab-open-last-backup-at','2023-12-31T10:00:00Z');
  localStorage.setItem('foliolab-open-unbacked-changes','15');
 },draft);
 await both(async p=>{await p.goto(url);await ready(p);});
 for(const [p,width,colorScheme] of [[a,360,'dark'],[b,1280,'light']]){
  await p.setViewportSize({width,height:844});await p.emulateMedia({colorScheme});
  const link=p.locator('#datesBackup a');
  assert.ok(await link.isVisible());assert.match(await link.innerText(),/Backup offen/);
  assert.equal(await link.getAttribute('href'),'?page=more#moreData');
  assert.ok(await link.evaluate(e=>e.getBoundingClientRect().height>=44&&document.documentElement.scrollWidth<=innerWidth));
 }
 const snapshot=()=>a.evaluate(async key=>{
  const {openPortfolioDB,readPortfolioBackupRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const {record,importUndo}=await readPortfolioBackupRecord(db);
   return {record,importUndo,prefs:Object.fromEntries(Object.entries(localStorage).filter(([k])=>k!==key))};
  }finally{db.close();}
 },CHECK_DATES_KEY);
 const before=await snapshot();
 await a.locator('#datesBackup a').click();
 assert.equal(new URL(a.url()).hash,'#moreData');
 assert.ok(await a.locator('#backupReminder').isVisible());
 assert.equal(await a.locator('dialog[open]').count(),0);
 await a.goBack();await a.locator('#checkAdd').waitFor();
 assert.equal(before.record.revision,2);assert.equal(before.importUndo.operation.id,'race');
 const read=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),CHECK_DATES_KEY);
 const closed=p=>p.waitForFunction(()=>document.querySelector('#checkForm').hidden);
 const kinds=['savings','interest'];
 const prepare=(p,i)=>p.evaluate(kind=>{
  document.querySelector('#checkAdd').click();
  document.querySelector('#checkKind').value=kind;
  document.querySelector('#checkDay').value='2024-02-29';
 },kinds[i]);
 // Schedule short overlapping UI tasks on the renderers' clock, even with a fixed Date.

 const settled=p=>p.waitForFunction(()=>{
  const form=document.querySelector('#checkForm');
  return !form.inert&&(form.hidden||!document.querySelector('#checkError').hidden);
 });
 let rejected=0;
 for(let n=0;n<10;n++){
  await both(prepare);
  const at=Date.now()+80;
  await both(p=>p.evaluate(time=>{
   while(performance.timeOrigin+performance.now()<time){}
   document.querySelector('#checkForm [type=submit]').click();
  },at));
  await both(settled);
  const waiting=[];
  for(const [i,p] of tabs.entries()){
   if(!await p.locator('#checkForm').isVisible())continue;
   assert.ok(await p.locator('#checkError').isVisible());
   assert.match(await p.locator('#checkError').innerText(),/anderer Tab/);
   assert.equal(await p.locator('#checkKind').inputValue(),kinds[i]);
   assert.equal(await p.locator('#checkDay').inputValue(),'2024-02-29');
   waiting.push(p);
  }
  assert.ok(waiting.length<=1);
  rejected+=waiting.length;
  for(const p of waiting){
   await p.evaluate(()=>document.querySelector('#checkForm [type=submit]').click());
   await closed(p);
  }
 }
 await both(async p=>{await p.reload();await ready(p);});
 const rows=await read(a);
 assert.deepEqual(await read(b),rows);
 const counts=kinds.map(kind=>rows.filter(row=>row.kind===kind).length);
 console.log('Chromium',browser.version(),'20 drafts, explicit conflicts retried:',rejected,'persisted after reload:',rows.length,counts);
 // Keep the rendered button in the second tab until the first tab has changed its kind.
 const key=rows[0].key;
 const act=(p,action,at=0)=>p.evaluate(({key,action,at})=>{
  const button=document.querySelector('[data-reminder-key="'+key+'"] [data-remind="'+action+'"]');
  while(performance.timeOrigin+performance.now()<at){}
  button.click();
 },{key,action,at});
 await act(a,'edit');
 await a.locator('#checkKind').selectOption('staking');
 const at=Date.now()+100;
 await Promise.all([a.evaluate(at=>{
  while(performance.timeOrigin+performance.now()<at){}
  document.querySelector('#checkForm [type=submit]').click();
 },at),act(b,'done',at+250)]);
 await closed(a);
 await b.waitForFunction(()=>document.querySelector('#toast').innerText.includes('nicht gespeichert'));
 assert.ok(await b.locator('#toast').isVisible());
 const current=async()=> (await read(a)).find(r=>r.key===key);
 const changed=await current();
 console.log('Delayed done after kind change:',changed.kind,changed.mark);
 assert.deepEqual(counts,[10,10]);
 assert.equal(new Set(rows.map(r=>r.key)).size,20);
 assert.equal(changed.kind,'staking');assert.equal(changed.mark,null);
 // An already open edit must not erase another tab's decision or resurrect a removed row.
 await act(b,'edit');await b.locator('#checkDay').fill('2024-03-01');
 await act(a,'done');
 await a.waitForFunction(key=>JSON.parse(localStorage.getItem(key))[0].mark==='done',CHECK_DATES_KEY);
 const staleSave=async()=>{
  await b.locator('#checkForm [type=submit]').click();await settled(b);
  assert.ok(await b.locator('#checkError').isVisible());
  assert.match(await b.locator('#checkError').innerText(),/geändert/);
  assert.ok(await b.locator('#checkForm').isVisible());
  assert.equal(await b.locator('#checkDay').inputValue(),'2024-03-01');
  assert.equal(await b.locator('#checkKind').inputValue(),'staking');
 };
 await staleSave();
 assert.deepEqual(await current(),{...changed,mark:'done'});
 await act(a,'edit');await a.locator('#checkRemove').click();await closed(a);
 await staleSave();assert.equal(await current(),undefined);
 await b.locator('#checkCancel').click();
 const remaining=rows.slice(1);
 assert.deepEqual(await read(b),remaining);
 console.log('PASS delayed action, stale completed/deleted edits, preserved draft, due backup link');
 // Simulate an unavailable Web Locks API only after the real two-tab races.
 await b.evaluate(()=>Object.defineProperty(navigator,'locks',{value:undefined,configurable:true}));
 await prepare(b,1);
 await b.locator('#checkForm [type=submit]').click();
 await settled(b);
 assert.ok(await b.locator('#checkError').isVisible());
 assert.match(await b.locator('#checkError').innerText(),/Web Locks/);
 assert.ok(await b.locator('#checkForm').isVisible());
 assert.equal(await b.locator('#checkKind').inputValue(),'interest');
 assert.equal(await b.locator('#checkDay').inputValue(),'2024-02-29');
 assert.deepEqual(await read(b),remaining);
 assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);
 console.log('PASS missing locks fail closed, IDB revision 2, import undo, backup preferences unchanged');
}finally{await browser.close();}
