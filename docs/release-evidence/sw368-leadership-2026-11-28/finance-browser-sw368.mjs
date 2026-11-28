import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(!process.env.REVIEW_ROOT)throw new Error('Set REVIEW_ROOT to the exact reviewed checkout.');
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(process.env.REVIEW_ROOT,'node_modules/playwright/index.mjs')));
const browser=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:900}});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const base=process.env.UI_BASE||'http://127.0.0.1:4186/';if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Disposable loopback origin required.');await p.goto(base);await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 await p.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{blankModel,createProvider,createAccount,createPosition,snapshot}=await import('/src/model.js');const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'r',name:'Synthetic Review'}));m.accounts.push(createAccount({id:'a',providerId:'r',name:'Review Cash',type:'cash'},m));m.positions.push(createPosition({id:'cash',providerId:'r',accountId:'a',name:'EUR',kind:'cash',quantity:170,price:1},m));m.performanceFlowTrackingSince='2026-01-01';m.externalCashFlows=[{id:'flow',date:'2026-01-06',amountEUR:50,amountExactEUR:'50'}];for(const [date,value] of [['2026-01-01','100'],['2026-01-06','155'],['2026-01-11','170']])snapshot(m,date,'SYNTHETIC review',{manualTotalEUR:value});const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();});
 await p.reload();await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const record=()=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const before=await record();const outcomes=[];
 for(const width of [320,390,768,1440]){
  await p.setViewportSize({width,height:900});const nav=key=>p.locator('#mobileNav [data-page="'+key+'"]:visible,#sidebarNav [data-page="'+key+'"]:visible').click();
  await nav('history');await p.locator('[data-range="all"]').click();assert.match(await p.locator('#historyValueAmount').innerText(),/170,00/);
  await p.locator('[data-history-unit="eur"]').click();assert.match(await p.locator('#historyValueChange').innerText(),/20,00/);
  await p.locator('[data-history-unit="percent"]').click();assert.match(await p.locator('#historyValueChange').innerText(),/16\s*%/);assert.match(await p.locator('#historyGainNote').innerText(),/Modified Dietz/);assert.match(await p.locator('#historyValueAmount').innerText(),/170,00/);
  assert.deepEqual(await record(),before,'actual history unit switch preserves canonical IDB at '+width);
  for(const key of ['positions','bookings','more','dashboard'])await nav(key);
  if(width<=720){await p.locator('[data-allocation-unit="eur"]').click();await p.locator('[data-allocation-unit="percent"]').click();}
  assert.deepEqual(await record(),before,'actual navigation/allocation unit switch preserves canonical IDB at '+width);outcomes.push({width,status:'PASS'});
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'PASS',outcomes,checks:['EUR total fixed at 170','EUR gain 20','Modified Dietz 16 percent','unit switch and all navigation preserve complete IDB raw/settings/revision'],errors}));await ctx.close();
}finally{await browser.close();}
