import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(!process.env.REVIEW_ROOT)throw new Error('Set REVIEW_ROOT to the exact reviewed checkout.');
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||resolve(process.env.REVIEW_ROOT,'node_modules/playwright/index.mjs')));
const root=resolve(process.env.REVIEW_ROOT),files=['src/app.js','src/tab-summaries.js','index.html','styles.css'];
const hashes=()=>Object.fromEntries(files.map(f=>[f,createHash('sha256').update(readFileSync(root+'/'+f)).digest('hex')]));
const initialHashes=hashes();const browser=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});
const report={baseCommit:'37f5821977c0f8a9a6b592c32d01f865fc4ace0f',origin:process.env.UI_BASE||'http://127.0.0.1:4191/',initialHashes,scenarios:[]};
try{
 if(!['127.0.0.1','localhost','[::1]'].includes(new URL(report.origin).hostname))throw new Error('Disposable loopback origin required.');
 const ctx=await browser.newContext({viewport:{width:390,height:900}});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(report.origin);await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const setup=async missing=>{await p.evaluate(async missing=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{blankModel,createProvider,createAccount,createPosition,snapshot}=await import('/src/model.js');const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'r',name:'Synthetic Review'}));m.accounts.push(createAccount({id:'a',providerId:'r',name:'Review Cash',type:'cash'},m));m.positions.push(createPosition({id:'cash',providerId:'r',accountId:'a',name:'EUR',kind:'cash',quantity:170,price:1},m));m.performanceFlowTrackingSince='2026-01-01';m.externalCashFlows=missing?[]:[{id:'flow',date:'2026-01-06',amountEUR:50,amountExactEUR:'50'}];if(missing)m.bookings.push({id:'legacy-untracked-deposit',positionId:'cash',date:'2026-01-06',type:'deposit',quantity:50,quantityExact:'50'});for(const [date,value] of [['2026-01-01','100'],['2026-01-06','155'],['2026-01-11','170']])snapshot(m,date,'SYNTHETIC review',{manualTotalEUR:value});const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},missing);await p.reload();await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));};
 const record=()=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const nav=key=>p.locator('#mobileNav [data-page="'+key+'"]:visible,#sidebarNav [data-page="'+key+'"]:visible').click();
 for(const missing of [false,true]){
  await setup(missing);const before=await record();
  for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:900});await nav('dashboard');const metric=p.locator('#dashboardGainMetric');const compact=width<=720;
   assert.equal(await metric.isVisible(),compact,'mobile metric exclusively mobile');assert.equal(await p.locator('.dashboard-change').isVisible(),!compact,'one visible change/gain metric');
   assert.match(await p.locator('#totalValue').innerText(),/170,00/);
   let dashboardLabel;
   if(compact){
    dashboardLabel=await p.locator('#dashboardGainLabel').innerText();
    for(const unit of ['eur','percent','eur']){await p.locator('[data-dashboard-gain-unit="'+unit+'"]').click();assert.equal(await p.locator('[data-dashboard-gain-unit="'+unit+'"]').getAttribute('aria-pressed'),'true');
     const text=await p.locator('#dashboardGainValue').innerText();if(missing){assert.equal(text,'–');assert.match(await p.locator('#dashboardGainNote').innerText(),/Cashflows unvollständig/);}else{assert.match(text,unit==='eur'?/20,00/:/16\s*%/);if(unit==='percent')assert.match(await p.locator('#dashboardGainNote').innerText(),/Modified Dietz/);}assert.match(await p.locator('#totalValue').innerText(),/170,00/);}
   }
   assert.deepEqual(await record(),before,'dashboard changes preserve complete IDB at '+width);
   await nav('history');await p.locator('[data-range="all"]').click();assert.match(await p.locator('#historyValueAmount').innerText(),/170,00/);if(compact)assert.equal(await p.locator('#historyGainLabel').innerText(),dashboardLabel,'same opening date and total period');
   for(const unit of ['eur','percent']){await p.locator('[data-history-unit="'+unit+'"]').click();const text=await p.locator('#historyValueChange').innerText();if(missing){assert.equal(text,'–');assert.match(await p.locator('#historyGainNote').innerText(),/Cashflows unvollständig/);}else assert.match(text,unit==='eur'?/20,00/:/16\s*%/);}
   for(const key of ['positions','bookings','more','dashboard'])await nav(key);
   assert.deepEqual(await record(),before,'navigation/history/dashboard preserve complete IDB at '+width);report.scenarios.push({missingFlow:missing,width,result:'PASS'});
  }
 }
 assert.deepEqual(errors,[]);report.errors=errors;await ctx.close();report.finalHashes=hashes();assert.deepEqual(report.finalHashes,report.initialHashes,'reviewed files unchanged during verification');report.result='PASS';console.log(JSON.stringify(report));if(process.env.REPORT_PATH)writeFileSync(process.env.REPORT_PATH,JSON.stringify(report,null,2)+'\n');
}finally{await browser.close();}
