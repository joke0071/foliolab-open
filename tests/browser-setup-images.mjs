import {chromium,firefox,webkit} from 'playwright';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';
import assert from 'node:assert/strict';

const base='http://127.0.0.1:4173/';
async function checkImages(engine,browser){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();
 const requests=[],errors=[],earlyOCR=[];
 const observe=r=>{
  const url=new URL(r.url());
  if(url.protocol!=='blob:'&&(url.origin!==new URL(base).origin||r.method()!=='GET'||url.search||r.postData()||
   !/^\/(?:src\/|icons\/|styles\.css|sw\.js|manifest\.webmanifest|$)/.test(url.pathname)))requests.push(url.pathname);
 };
 context.on('request',r=>{
  if(new URL(r.url()).pathname.startsWith('/src/ocr/'))earlyOCR.push(new URL(r.url()).pathname);
  observe(r);
 });
 page.on('pageerror',err=>errors.push(err.message));
 const el=s=>page.locator(s),action=s=>el('#setupDialog [data-setup="'+s+'"]');
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return (await readPortfolioRecord(db))||null;}finally{db.close();}
 });
 page.setDefaultTimeout(15000);
 await page.goto(base);await el('#dashboardAddAsset').waitFor();
 await waitForAppServiceWorker(page);
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const cachedOCR=()=>page.evaluate(async()=>{
  const files=[];
  for(const key of await caches.keys()){
   for(const request of await (await caches.open(key)).keys()){
    if(request.url.includes('/src/ocr/'))files.push(request.url.slice(location.origin.length));
   }
  }
  return files.sort();
 });
 assert.deepEqual(await cachedOCR(),[]);
 console.log(engine+' · no OCR files in the initial cache');
 await el('#dashboardAddAsset').click();
 await el('[data-screenshot-selection]').filter({hasText:/nicht freigeschaltet/}).waitFor();
 assert.equal(await el('#setupDialog input[type=file]').count(),0);
 assert.equal(await page.getByText('Mit OpenAI auslesen').count(),0);
 assert.equal(await read(),null);
 await action('cancel').click();
 await el('#dashboardRestore').click();
 assert.equal(await el('[data-screenshot-selection]').count(),0);
 assert.ok(await action('local').isVisible()&&await action('drive').isVisible());
 await action('cancel').click();
 await context.setOffline(true);await page.reload();
 await el('#dashboardAddAsset').click();
 assert.ok(await action('csv').isVisible());
 await el('#setupManual summary').click();
 await page.getByRole('combobox',{name:'Positionsart'}).selectOption('flex');
 await el('#setupDialog [name=date]').fill('2025-04-10');
 await el('#setupDialog [name=quantity]').fill('150');
 await action('review').click();
 await el('#setupDialog [name=approved]').check();
 assert.equal(await read(),null);
 await action('depot').click();
 await el('#setupDialog').waitFor({state:'hidden'});
 assert.match(await el('#totalValue').innerText(),/150,00/);
 assert.equal(JSON.parse((await read()).raw).positions[0].quantityExact,'150');
 assert.deepEqual(await cachedOCR(),[]);
 assert.deepEqual(earlyOCR,[]);
 assert.deepEqual(requests,[]);
 assert.deepEqual(errors,[]);
 console.log(engine+' · disabled service, no OCR or upload, independent restore, CSV and offline manual save');
 await context.close();
}

const failures=[];
for(const engine of (process.env.SETUP_ENGINES||'chromium').split(',')){
 try{
  const browser=await ({chromium,firefox,webkit})[engine].launch({executablePath:engine==='chromium'?process.env.SETUP_BINARY:undefined});
  try{await checkImages(engine,browser);}finally{await browser.close();}
 }
 catch(error){console.error(engine+' · Disabled service test failed',error);failures.push(engine);}
}
assert.deepEqual(failures,[],'Disabled service tests failed');
