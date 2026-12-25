import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {retainedHistoryDraft} from '../src/history-evidence-cache.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {depot,flatexCash} from './p0-multi-csv-fixture.mjs';

const {draft}=planBookingFileSelection(blankModel(),rd6Documents([depot,flatexCash]),{});
draft.settings.autoRefresh='off';
const stock=draft.positions.find(p=>p.isin);
assert.equal(stock.priceExact,'0');
const local=retainedHistoryDraft(draft,stock.id,{source:'Alpha Vantage',currency:'EUR',points:[
 {date:'2026-12-22',total:10},{date:'2026-12-23',total:11}]},{rightsConfirmed:true});
const origin='http://127.0.0.1:4173',errors=[];
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const p=await browser.newPage({offline:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(6000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin||url.pathname.startsWith('/api/')||req.method()!=='GET'){
   errors.push(url.pathname);return route.abort();
  }
  return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
 });
 await p.clock.setFixedTime(new Date('2026-12-25T12:00Z'));
 await p.goto(origin+'/tests/storage-origin.html');
 await p.evaluate(async model=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
 },local);
 const record=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const before=await record();
 // The ready event precedes the asynchronous local CSV valuation.
 await p.addInitScript(()=>window.addEventListener('foliolab:ready',()=>{
  document.getElementById('dataStatusLink').click();
  window.initialQuotes=document.getElementById('statusQuotes').textContent;
 }));
 await p.goto(origin);
 await p.waitForFunction(()=>document.getElementById('csvValuationStatus').textContent.includes('1 von 1 Positionen mit bestätigtem Kurs'));
 assert.match(await p.evaluate(()=>window.initialQuotes),/1 ohne Kurs/);
 const quotes=p.locator('#statusQuotes'),facts=p.locator('.account-evidence-body');
 const late=await quotes.innerText(),details=await facts.allTextContents();
 assert.equal(await p.locator('#dataStatusTitle:focus').count(),1);
 await p.locator('[data-page=dashboard]:visible').click();
 assert.match(await p.locator('#totalHint').innerText(),/Offline.*Kursstand 23\.12\.2026/);
 await p.locator('#dataStatusLink').press('Enter');
 assert.deepEqual(await record(),before);
 assert.deepEqual(errors,[]);
 assert.deepEqual([late,await quotes.innerText()],['23.12.2026','23.12.2026']);
 assert.match(details.join(' '),/Kursstand 23\.12\.2026/);
 assert.deepEqual(await facts.allTextContents(),details);
 console.log('PASS offline CSV · late and reopened status, account evidence, dashboard, focus and unchanged record');
}finally{await browser.close();}
