import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {CHECK_DATES_KEY,HOLDINGS_REMINDER_KEY,MATURITY_REMINDER_KEY} from '../src/cash-terms-ui.js';
import {fund} from './w07-fixture.mjs';

const origin='http://127.0.0.1:4173',browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 for(const width of [360,1280]){
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'America/Los_Angeles',offline:true,serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[];
  context.on('page',p=>p.on('pageerror',err=>errors.push(err.message)));
  context.setDefaultTimeout(7500);
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin||url.pathname.startsWith('/api/')||req.method()!=='GET'){
    errors.push(url.pathname);return route.abort();
   }
   return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
  });
  await context.addInitScript(()=>window.addEventListener('foliolab:ready',()=>{window.appReady=true;}));
  const p=await context.newPage(),ready=page=>page.waitForFunction(()=>window.appReady);
  const el=id=>p.locator('#'+id),nav=name=>p.locator('[data-page='+name+']:visible').click();
  const reload=async()=>{await p.reload();await ready(p);};
  const hint=el('maturityReminder'),checks=el('checkDates'),kind=el('checkKind'),day=el('checkDay');
  const save=async()=>{
   await el('checkForm').locator('[type=submit]').click();
   await p.waitForFunction(()=>!document.querySelector('#checkForm').inert);
  };
  const stored=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),CHECK_DATES_KEY);
  const action=(key,verb)=>checks.locator('[data-reminder-key="'+key+'"] [data-remind='+verb+']').click();
  const add=async(type,date)=>{
   await el('checkAdd').click();await kind.selectOption(type);await day.fill(date);await save();
  };
  const views=async name=>{
   for(const colorScheme of ['light','dark']){
    await p.emulateMedia({colorScheme});
    await p.waitForFunction(theme=>document.documentElement.dataset.theme===theme,colorScheme);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
     [...document.querySelectorAll('#checkPreference :is(button,input,select),#maturityReminder')].every(e=>{
      const r=e.getBoundingClientRect();
      return !r.width||r.left>=0&&r.right<=innerWidth&&r.height>=44&&e.scrollWidth<=e.clientWidth+1;
     })),name+' '+width+' '+colorScheme);
    if(process.env.CHECK_SHOTS)await p.screenshot({path:process.env.CHECK_SHOTS+'/'+[width,colorScheme,name].join('-')+'.png',fullPage:true});
   }
  };
  const snapshot=()=>p.evaluate(async key=>{
   const {openPortfolioDB,readPortfolioBackupRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{
    const {record,importUndo}=await readPortfolioBackupRecord(db);
    const prefs=Object.fromEntries(Object.entries(localStorage).filter(([k])=>k!==key));
    return {record,importUndo,prefs};
   }finally{db.close();}
  },CHECK_DATES_KEY);
  // 23:55 on February 28 in Los Angeles. The existing settings predate check dates.
  await p.clock.install({time:new Date('2024-02-29T07:55:00Z')});
  await p.goto(origin);await ready(p);
  const {draft}=prepareHoldings(blankModel(),{date:'2024-01-31',rows:[fund,
   {type:'fixed',account:'PRIVATE',quantity:'98765',maturityDate:'2024-02-28'}]});
  draft.settings.autoRefresh='off';
  await p.evaluate(async({draft,monthly,maturity})=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   await store.initialize({deferNew:true});await store.save(draft);
   await store.save(draft,{bookingOperation:{kind:'import',id:'ux07',count:0}});store.close();
   localStorage.setItem(monthly,'2024-01-31');
   localStorage.setItem(maturity,JSON.stringify({lead:0,marks:{}}));
   localStorage.setItem('foliolab-open-last-backup-at','2024-02-01T10:00:00Z');
  },{draft,monthly:HOLDINGS_REMINDER_KEY,maturity:MATURITY_REMINDER_KEY});
  await reload();assert.equal(await stored(),null);
  assert.match(await hint.innerText(),/Heute fällig/);
  await hint.click();
  assert.equal(await checks.locator('time').count(),0);assert.equal(await el('datesBackup').isVisible(),false);
  await el('checkAdd').click();assert.equal(await kind.inputValue(),'');assert.equal(await day.inputValue(),'');
  await save();assert.equal(await stored(),null);
  await kind.selectOption('savings');await day.fill('2024-02-28');await views('form');await save();
  await nav('dashboard');assert.match(await hint.innerText(),/Heute fällig/);
  await hint.click();await el('maturityDates').locator('[data-remind=done]').click();
  const before=await snapshot();
  assert.equal(before.record.revision,2);assert.equal(before.importUndo.operation.id,'ux07');
  await add('savings','2024-02-28');await add('interest','2024-02-29');await add('staking','2024-03-01');
  const [a,b,c,d]=await stored();
  assert.equal(new Set([a.key,b.key,c.key,d.key]).size,4);
  assert.match(await checks.innerText(),/Sparplanausführung \(2\)/);
  await views('list');
  await action(a.key,'later');await action(b.key,'done');await nav('dashboard');await reload();
  assert.equal(await hint.isVisible(),false);assert.deepEqual(await snapshot(),before);
  await p.clock.fastForward(360000);
  await hint.waitFor();assert.equal(await hint.count(),1);
  assert.equal(await el('maturityReminderLabel').innerText(),'Prüftermin offen · Termine öffnen');
  await views('overview');
  await hint.click();assert.equal(new URL(p.url()).hash,'#moreDates');
  assert.ok(await el('checkTitle').evaluate(e=>e===document.activeElement));
  assert.match(await checks.innerText(),/Prüfung offen/);assert.match(await checks.innerText(),/Heute prüfen/);
  assert.match(await checks.innerText(),/Erinnerung erledigt/);
  await action(a.key,'done');await action(c.key,'done');await nav('dashboard');
  assert.match(await hint.innerText(),/Bestandsabgleich/);
  await hint.click();await action(b.key,'edit');await day.fill('2024-02-29');await save();
  assert.equal((await stored()).length,4);assert.equal((await stored())[1].mark,null);
  await action(d.key,'edit');await el('checkCancel').click();await reload();
  assert.equal(await checks.locator('time').count(),4);assert.deepEqual(await snapshot(),before);
  const other=await context.newPage();await other.goto(origin);await ready(other);
  const mirror=other.locator('#maturityReminderLabel');
  assert.match(await mirror.innerText(),/Prüftermin/);
  await action(b.key,'later');await other.waitForFunction(()=>document.querySelector('#maturityReminderLabel').textContent.includes('Bestandsabgleich'));
  await action(b.key,'reset');await other.waitForFunction(()=>document.querySelector('#maturityReminderLabel').textContent.includes('Prüftermin'));
  await action(d.key,'edit');
  await mirror.click();
  await other.locator('[data-reminder-key="'+d.key+'"] [data-remind=edit]').click();
  await other.locator('#checkDay').fill('2024-03-02');
  await other.locator('#checkForm [type=submit]').click();
  await other.locator('#checkForm').waitFor({state:'hidden'});
  await el('checkRemove').click();await el('checkError').waitFor();assert.match(await el('checkError').innerText(),/geändert/);
  assert.equal((await stored())[3].date,'2024-03-02');
  await el('checkCancel').click();
  for(const row of [a,b,c,d]){await action(row.key,'edit');await el('checkRemove').click();await el('checkForm').waitFor({state:'hidden'});}
  assert.equal(await stored(),null);
  await p.evaluate(key=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
    if(k===key)throw new DOMException('Test','QuotaExceededError');
    return set.call(this,k,v);
   };
  },CHECK_DATES_KEY);
  await add('staking','2024-02-29');assert.equal(await stored(),null);
  assert.ok(await el('checkError').isVisible());assert.match(await el('checkError').innerText(),/nicht gespeichert/);
  assert.equal(await day.inputValue(),'2024-02-29');
  await nav('dashboard');await reload();assert.match(await hint.innerText(),/Bestandsabgleich/);
  assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);
  console.log('PASS Chromium',browser.version(),width,'light/dark · local leap midnight, same dates, later/done/edit/remove, reload, two tabs, existing preferences, quota, unchanged IDB/undo and backup status, offline');
  await context.close();
 }
}finally{await browser.close();}
