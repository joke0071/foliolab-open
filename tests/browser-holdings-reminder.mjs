import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {fund,proposal} from './w07-fixture.mjs';

const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 for(const width of [360,1280]){
  const context=await browser.newContext({timezoneId:'America/Los_Angeles',viewport:{width,height:844},offline:true,serviceWorkers:'block'});
  const errors=[];
  context.on('page',page=>{
   page.on('pageerror',e=>errors.push(e.message));
   page.on('filechooser',()=>errors.push('file chooser'));
  });
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin||url.pathname.startsWith('/api/')||route.request().method()!=='GET'){
    errors.push('Unexpected request');return route.abort();
   }
   return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
  });
  context.setDefaultTimeout(6000);
  await context.addInitScript(()=>window.addEventListener('foliolab:ready',()=>{window.appReady=true;}));
  const ready=p=>p.waitForFunction(()=>window.appReady);
  const p=await context.newPage();
  await p.clock.install({time:new Date('2024-02-29T08:01:00Z')});
  await p.goto(origin);await ready(p);
  const rows=[fund];
  if(width===1280)rows.push({type:'fixed',account:'B',quantity:'100',maturityDate:'2024-02-29'});
  const {draft}=prepareHoldings(blankModel(),{date:'2023-12-31',rows});
  draft.settings.autoRefresh='off';
  const {view,bindings}=proposal(draft,[{}],'2024-01-31');
  const confirmed=prepareHoldingUpdates(draft,compareHoldingUpdates(draft,view,bindings)).draft;
  await p.evaluate(async({draft,confirmed})=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   await store.initialize({deferNew:true});
   await store.save(draft);
   await store.save(confirmed,{bookingOperation:{kind:'import',id:'w07',count:0}});
   store.close();
  },{draft,confirmed});
  const snapshot=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioBackupRecord}=await import('/src/atomic-storage.js');
   const {backup,safeImport}=await import('/src/model.js');
   const db=await openPortfolioDB();
   try{
    const {record,importUndo}=await readPortfolioBackupRecord(db);
    const model=safeImport(JSON.parse(record.raw),{migrate:true});
    return {record,backup:backup(model,{includeHistory:true}),importUndo,
     changes:localStorage.getItem('foliolab-open-unbacked-changes'),last:localStorage.getItem('foliolab-open-last-backup-at')};
   }finally{db.close();}
  });
  const reload=async()=>{await p.reload();await ready(p);};
  const nav=page=>p.locator((width===360?'#mobileNav':'#sidebarNav')+' [data-page='+page+']').click();
  const dates=async()=>{await nav('more');await p.locator('#moreDates > summary').click();};
  const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const hint=p.locator('#maturityReminder'),setting=p.locator('#holdingsFrequency');
  await reload();
  const before=await snapshot();
  assert.equal(before.record.revision,2);assert.equal(before.importUndo.operation.id,'w07');
  assert.equal(await hint.isVisible(),false);
  await nav('more');
  assert.ok(await p.locator('#moreDates > summary').isVisible(),'Termine is reachable without a fixed deposit');
  await p.locator('#moreDates > summary').click();
  assert.equal(await setting.inputValue(),'');
  await setting.selectOption('monthly');await fits();
  assert.match(await p.locator('#holdingsStatus').innerText(),/31\.01\.2024/);
  if(width===1280){
   await p.locator('#maturityLead').selectOption('0');await nav('dashboard');
   assert.match(await hint.innerText(),/Heute fällig/);
   assert.doesNotMatch(await hint.innerText(),/Bestandsabgleich/);
   await hint.click();await p.locator('[data-remind=done]').click();
  }
  await nav('dashboard');await reload();
  assert.equal(await hint.count(),1);assert.match(await hint.innerText(),/Bestandsabgleich/);await fits();
  const other=await context.newPage();
  await other.goto(origin);await ready(other);
  const mirror=other.locator('#maturityReminder');
  await mirror.waitFor();await hint.click();
  assert.equal(new URL(p.url()).hash,'#moreDates');
  await p.locator('#holdingsReview').click();
  assert.equal(await p.locator('dialog[open]').count(),1);
  assert.equal(await p.locator('#editDialog[open] #setupTitle').innerText(),'Positionen aktualisieren');
  assert.ok(await p.locator('#setupManual summary').isVisible());
  assert.ok(await p.locator('[data-setup=csv]').isVisible());
  await p.getByRole('button',{name:'Abbrechen',exact:true}).click();
  assert.ok(await p.locator('#holdingsReview:focus').count());
  await setting.selectOption('');await mirror.waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(),before);
  await setting.selectOption('monthly');await mirror.waitFor();
  await p.locator('#holdingsSkip').click();
  await mirror.waitFor({state:'hidden'});
  await nav('dashboard');await reload();assert.equal(await hint.isVisible(),false);
  assert.deepEqual(await snapshot(),before);
  await p.clock.setSystemTime(new Date('2024-03-29T06:59:00Z')); // 23:59 Pacific after DST
  await reload();assert.equal(await hint.isVisible(),false);
  await other.reload();await ready(other);assert.equal(await mirror.isVisible(),false);
  // Startup expires the previous 24-hour undo, independently of reminders.
  const {bookingUndo,...record}=before.record;
  const expired={...before,record,importUndo:undefined};
  assert.deepEqual(await snapshot(),expired);
  await p.clock.fastForward(120000);
  await hint.waitFor();await mirror.waitFor();
  await hint.click();await setting.selectOption('');
  await mirror.waitFor({state:'hidden'});
  if(width===1280)assert.match(await p.locator('#maturityDates').innerText(),/Erinnerung erledigt/);
  await nav('dashboard');await reload();
  assert.equal(await hint.isVisible(),false);
  await p.locator('#dashboardAddAsset').click();
  assert.equal(await p.locator('#setupTitle').innerText(),'Positionen aktualisieren');
  await p.getByRole('button',{name:'Abbrechen',exact:true}).click();
  await dates();
  await p.evaluate(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(key.includes('holdings-reminder'))throw new DOMException('Test','QuotaExceededError');
    return set.call(this,key,value);
   };
  });
  await setting.selectOption('monthly');
  assert.equal(await setting.inputValue(),'');
  assert.match(await p.locator('#toast').innerText(),/nicht gespeichert/);
  assert.deepEqual(await snapshot(),expired);
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium',browser.version(),width,'px · W07, shared wizard, cancel, skip, two tabs, reload, local DST, off, quota, revision 2, backup/undo, no external requests');
  await context.close();
 }
}finally{await browser.close();}
