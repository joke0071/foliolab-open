import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {MATURITY_REMINDER_KEY} from '../src/cash-terms-ui.js';

const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
const origin='http://127.0.0.1:4173';
try{
 for(const width of [360,1280]){
  const p=await browser.newPage({timezoneId:'America/Los_Angeles',viewport:{width,height:844},serviceWorkers:'block'});
  const errors=[];
  p.setDefaultTimeout(6000);
  p.on('pageerror',error=>errors.push(error.stack));
  await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin||url.pathname.startsWith('/api/')||route.request().method()!=='GET'){
    errors.push('Unexpected request');return route.abort();
   }
   return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
  });
  await p.addInitScript(()=>window.addEventListener('foliolab:ready',()=>{window.appReady=true;}));
  const ready=()=>p.waitForFunction(()=>window.appReady);
  const restart=async()=>{await p.reload();await ready();};
  const nav=page=>p.locator((width<720?'#mobileNav':'#sidebarNav')+' [data-page='+page+']').click();
  const dates=async()=>{await nav('more');await p.locator('#moreDates > summary').click();};
  const record=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const stored=()=>p.evaluate(key=>localStorage.getItem(key),MATURITY_REMINDER_KEY);
  const hint=p.locator('#maturityReminder'),lead=p.locator('#maturityLead');
  const row=id=>p.locator('[data-maturity-account="'+id+'"]');
  const action=(id,key)=>row(id).locator('[data-remind="'+key+'"]').click();
  const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.clock.install({time:new Date('2028-02-16T07:58:00Z')}); // Feb 15, 23:58 local
  await p.goto(origin);await ready();
  await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {createProvider,createAccount,createPosition}=await import('/src/model.js');
   const store=new PortfolioStorage(),model=await store.initialize({deferNew:true});
   model.settings.autoRefresh=false;
   model.providers.push(createProvider({id:'bank',name:'SYNTHETIC Bank',type:'bank'}));
   for(const id of ['one','two','missing']){
    const cashTerms={version:1,fixedTerm:true,status:'bound',outcome:'unconfirmed',maturityDate:id==='missing'?null:'2028-02-29'};
    model.accounts.push(createAccount({id,providerId:'bank',type:'savings',name:'Testvertrag',cashTerms},model));
    model.positions.push(createPosition({id:'cash-'+id,providerId:'bank',accountId:id,name:'Testvertrag',kind:'cash',quantity:1000,price:1},model));
   }
   await store.save(model);store.close();
  });
  await restart();
  const before=await record();
  assert.equal(before.revision,1);
  assert.equal(await hint.isVisible(),false);assert.equal(await stored(),null);
  await dates();
  assert.equal(await lead.inputValue(),'');assert.equal(await row('missing').count(),0);
  assert.equal(await p.locator('#maturityDates time').count(),2);
  assert.equal(await p.locator('[data-remind]').count(),0);
  await lead.selectOption('7');await nav('dashboard');assert.equal(await hint.isVisible(),false);
  await dates();await lead.selectOption('14');await fits();
  assert.equal(await p.locator('[data-remind=later]').count(),2);
  await nav('dashboard');await restart();
  assert.equal(await hint.count(),1);assert.ok(await hint.isVisible());
  assert.match(await hint.innerText(),/29\.02\.2028/);await fits();
  await hint.click();assert.equal(new URL(p.url()).hash,'#moreDates');
  await action('one','done');await nav('dashboard');await restart();
  assert.match(await hint.innerText(),/Testvertrag \(2\)/);
  await hint.click();await action('two','later');await restart();
  assert.match(await row('one').innerText(),/Erinnerung erledigt/);
  assert.match(await row('two').innerText(),/Bis morgen verschoben/);
  await nav('dashboard');assert.equal(await hint.isVisible(),false);
  await p.clock.fastForward(120000);
  assert.ok(await hint.isVisible());assert.match(await hint.innerText(),/Testvertrag \(2\)/);
  await hint.click();await lead.selectOption('0');await nav('dashboard');
  assert.equal(await hint.isVisible(),false);
  await p.clock.setSystemTime(new Date('2028-03-01T07:59:00Z'));await restart();
  assert.match(await hint.innerText(),/Heute fällig/);
  await p.clock.fastForward(120000);
  assert.match(await hint.innerText(),/verstrichen/);await restart();
  assert.match(await hint.innerText(),/verstrichen/);
  await hint.click();await action('two','done');await nav('dashboard');
  assert.equal(await hint.isVisible(),false);
  assert.deepEqual(await record(),before);
  // Only this explicit synthetic contract amendment is allowed to change the revision.
  await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage(),model=await store.initialize();
   Object.assign(model.accounts[0].cashTerms,{outcome:'renewed',outcomeDate:'2028-02-29',evidence:'Test',renewalMaturityDate:'2028-03-08'});
   await store.save(model);store.close();
  });
  const renewed=await record();assert.equal(renewed.revision,2);
  await restart();await dates();await lead.selectOption('7');
  assert.equal(await row('one').locator('time').count(),1);
  assert.equal(await row('one').locator('time').innerText(),'08.03.2028');
  assert.equal(await p.locator('#maturityDates time').count(),2);
  await nav('dashboard');await restart();assert.match(await hint.innerText(),/08\.03\.2028/);
  await hint.click();await action('one','later');await action('one','reset');
  await lead.selectOption('');assert.equal(await stored(),null);
  await nav('dashboard');await restart();assert.equal(await hint.isVisible(),false);
  await dates();
  await p.evaluate(key=>{
   const write=Storage.prototype.setItem;
   Storage.prototype.setItem=function(name,value){
    if(name===key)throw new DOMException('Test','QuotaExceededError');
    return write.call(this,name,value);
   };
  },MATURITY_REMINDER_KEY);
  await lead.selectOption('14');
  assert.equal(await lead.inputValue(),'');assert.equal(await stored(),null);
  assert.match(await p.locator('#toast').innerText(),/nicht gespeichert/);
  assert.deepEqual(await record(),renewed);assert.deepEqual(errors,[]);
  console.log('PASS Chromium',browser.version(),width,'px · local lead/off, same name/value/date, missing, done/later, leap midnight, overdue, reload, renewal, exact IDB revisions 1/2, write failure, no external requests');
  await p.close();
 }
}finally{await browser.close();}
