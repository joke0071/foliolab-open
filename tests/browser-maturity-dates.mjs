import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const p=await browser.newPage({timezoneId:'America/Los_Angeles',viewport:{width:390,height:844},serviceWorkers:'block'});
 const origin='http://127.0.0.1:4173',errors=[];
 p.setDefaultTimeout(5000);
 p.on('pageerror',error=>errors.push(error.stack));
 await p.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin||url.pathname.startsWith('/api/')||route.request().method()!=='GET'){
   errors.push('Unexpected request');return route.abort();
  }
  return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
 });
 await p.clock.install({time:new Date('2028-03-01T07:58:00Z')});
 await p.goto(origin);
 await p.locator('#dashboardAddAsset').click();
 const field=name=>p.locator('#setupDialog [name='+name+']'),action=name=>p.locator('[data-setup="'+name+'"]').click();
 await field('date').fill('2028-01-01');
 await p.locator('#setupManual summary').click();
 for(let i=0;i<2;i++){
  if(i)await action('another');
  await p.getByRole('combobox',{name:'Positionsart'}).selectOption('fixed');
  await field('quantity').last().fill('1000');
 }
 await action('review');
 await field('maturityDate').first().fill('2028-02-29');
 await field('maturityDate').last().fill('2028-03-01');
 await field('approved').check();await action('depot');
 await p.locator('#setupDialog').waitFor({state:'hidden'});
 const read=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const before=await read();assert.equal(before.revision,1);
 await p.locator('#mobileNav [data-page=more]').click();
 await p.locator('#moreDates > summary').click();
 const rows=p.locator('#maturityDates time');
 const dates=()=>rows.evaluateAll(nodes=>nodes.map(t=>[t.dateTime,t.nextElementSibling.textContent]));
 const leap=[['2028-02-29','Heute fällig'],['2028-03-01','Bevorstehend']];
 const march=[['2028-03-01','Heute fällig'],['2028-02-29','Verstrichen']];
 assert.deepEqual(await dates(),leap);
 await p.locator('#sectionParent').focus();
 await p.clock.fastForward(120000);
 const visible=await dates();
 assert.equal(await p.evaluate(()=>document.activeElement.id),'sectionParent');
 const visibility=state=>p.evaluate(state=>{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:state});
  Object.defineProperty(document,'hidden',{configurable:true,value:state==='hidden'});
  document.dispatchEvent(new Event('visibilitychange'));
 },state);
 // Replay the same local midnight with the document hidden.
 await p.clock.setSystemTime(new Date('2028-03-01T07:59:00Z'));
 await visibility('visible');
 assert.deepEqual(await dates(),leap);
 await visibility('hidden');
 await p.clock.fastForward(120000);
 const hidden=await dates();
 await visibility('visible');
 const resumed=await dates();
 assert.deepEqual(await read(),before);
 assert.equal(new URL(p.url()).hash,'#moreDates');
 await p.reload();await rows.first().waitFor();
 assert.deepEqual(await read(),before);
 console.log({visible,hidden,resumed,reloaded:await dates(),revision:before.revision});
 assert.deepEqual(errors,[]);
 assert.deepEqual(visible,march);
 assert.deepEqual(hidden,leap);
 assert.deepEqual(resumed,march);
 assert.deepEqual(await dates(),resumed);
}finally{await browser.close();}
