import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {annualSourceCoverageFixture} from './annual-source-coverage-fixture.mjs';
import {revealAction} from './browser-disclosures.mjs';

const base=new URL(process.env.SETUP_BASE||'http://127.0.0.1:4173/');
const {draft}=prepareHoldings(blankModel(),{date:'2025-11-30',rows:[
 {type:'etf',name:'Test ETF',quantity:'1',currency:'EUR',price:'12',account:'Depot'},
 {type:'flex',account:'Flex',quantity:'100'}
]});
Object.assign(draft.positions[0],{quoteAsOf:'2026-01-15',quoteSource:'Test',quoteQuality:'verified-listing'});
const model=annualSourceCoverageFixture(draft);
const [depot,flex]=model.accounts;
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const page=await browser.newPage({hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 page.setDefaultTimeout(10000);
 const errors=[],unexpected=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!==base.origin||request.method()!=='GET'||url.pathname.startsWith('/api/')||url.search){
   unexpected.push(url.pathname);return route.abort();
  }
  return route.continue();
 });
 await page.goto(new URL('tests/storage-origin.html',base).href);
 await page.evaluate(async data=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const storage=new PortfolioStorage();
  try{await storage.initialize();await storage.save(data);}finally{storage.close();}
 },model);
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const before=await read();
 const account=a=>page.locator('[data-account-evidence="'+a.id+'"]');
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});
  await page.goto(base.href);
  await page.locator('#totalValue').waitFor();
  await page.locator('[data-page=more]:visible').click();
  for(const a of [depot,flex]){
   await revealAction(account(a));
   const summary=account(a).locator(':scope > summary');
   if(width<720)await summary.tap();else await summary.press('Enter');
   if(width>=720)assert.ok(await summary.evaluate(el=>el.matches(':focus-visible')));
   const panel=account(a).locator('.account-evidence-body');
   await panel.waitFor();
   const periods=panel.locator('li').filter({hasText:'CSV-Exportzeitraum'});
   if(a===depot){
    assert.match(await panel.innerText(),/Bestandsstichtag bei Einrichtung 30\.11\.2025 · Kursstand 15\.01\.2026/);
    assert.deepEqual(await periods.allInnerTexts(),['Beim Import bestätigter CSV-Exportzeitraum · 15.12.2024 bis 30.09.2025']);
    assert.match(await panel.innerText(),/Importherkunft allein belegt keine vollständige Historie/);
   }else{
    assert.equal(await periods.count(),0);
    assert.match(await panel.innerText(),/Bestandsstichtag bei Einrichtung 30\.11\.2025/);
   }
   const fits=()=>panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1);
   assert.ok(await fits());
   await panel.evaluate(el=>el.style.fontSize='125%');
   assert.ok(await fits());
   await panel.evaluate(el=>el.style.removeProperty('font-size'));
  }
  await account(flex).locator('[data-action=view-account]').click();
  await page.locator('#positionList .position-entry').waitFor();
  assert.equal(await page.locator('#positionList .position-entry').count(),1);
  assert.match(await page.locator('#positionList').innerText(),/Flexkonto/);
  assert.deepEqual(await read(),before);
  console.log('CSV account coverage '+width+'px PASS');
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(unexpected,[]);
}finally{await browser.close();}
