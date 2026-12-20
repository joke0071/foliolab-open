import {chromium,firefox,webkit} from 'playwright';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';
import assert from 'node:assert/strict';

const base='http://127.0.0.1:4173/';
async function checkImages(engine,browser){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();
 const requests=[],errors=[],earlyOCR=[];
 let selected=false;
 const observe=r=>{
  const url=new URL(r.url());
  if(url.protocol!=='blob:'&&(url.origin!==new URL(base).origin||r.method()!=='GET'||url.search||r.postData()||
   !/^\/(?:src\/|icons\/|styles\.css|sw\.js|manifest\.webmanifest|$)/.test(url.pathname)))requests.push(url.pathname);
 };
 context.on('request',r=>{
  if(!selected&&new URL(r.url()).pathname.startsWith('/src/ocr/'))earlyOCR.push(new URL(r.url()).pathname);
  observe(r);
 });
 page.on('pageerror',err=>errors.push(err.message));
 const el=s=>page.locator(s),action=s=>el('#setupDialog [data-setup="'+s+'"]');
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return (await readPortfolioRecord(db))||null;}finally{db.close();}
 });
 const image=async lines=>{
  const png=await page.evaluate(lines=>{
   const c=document.createElement('canvas');c.width=1060;c.height=48+lines.length*52;
   const ctx=c.getContext('2d');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#111';ctx.font='32px Arial';
   lines.forEach((line,i)=>ctx.fillText(line,24,52+52*i));
   return c.toDataURL('image/png').split(',')[1];
  },lines);
  return {buffer:Buffer.from(png,'base64'),name:'synthetic-source.png',mimeType:'image/png'};
 };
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
 const klarna=await image(['Klarna','Stand 10.04.2025','Festgeld 1000,00 EUR 2,5 %','Festgeld 1000,00 EUR 2,5 %','Flexkonto 150 EUR']);
 const flatex=await image(['Flatex','Stand 10.04.2025','Test ETF 20 Stück 50 EUR 1000 EUR','Depotwert 1000 EUR']);
 const ledger=await image(['Ledger','Stand 10.04.2025','2,50 LINK Network Ethereum 50 EUR']);
 // Without an OCR engine the user can inspect the image and finish by hand.
 const fallback=await browser.newPage({serviceWorkers:'block'});
 fallback.context().on('request',observe);
 fallback.setDefaultTimeout(20000);
 await fallback.context().route('**/ocr/*.wasm',route=>route.abort());
 await fallback.goto(base);await fallback.locator('#dashboardAddAsset').click();
 await fallback.locator('#setupDialog [name=images]').setInputFiles(klarna);
 await fallback.getByText(/Lokale Erkennung nicht verfügbar/).waitFor();
 assert.ok(await fallback.locator('#setupDialog canvas').isVisible());
 await fallback.locator('#setupManual summary').click();
 await fallback.getByRole('combobox',{name:'Positionsart'}).selectOption('flex');
 await fallback.locator('#setupDialog [name=date]').fill('2025-04-10');
 await fallback.locator('#setupDialog [name=quantity]').fill('150');
 await fallback.locator('[data-setup=review]').click();
 await fallback.locator('#setupDialog [name=approved]').check();
 await fallback.locator('[data-setup=depot]').click();
 await fallback.locator('#setupDialog').waitFor({state:'hidden'});
 assert.match(await fallback.locator('#totalValue').innerText(),/150,00/);
 assert.deepEqual(requests,[]);
 await fallback.close();
 console.log(engine+' · manual fallback passed separately');
 const picker=el('#setupDialog [name=images]');
 await el('#dashboardAddAsset').click();
 assert.deepEqual(earlyOCR,[]);
 selected=true;
 await picker.setInputFiles([klarna,flatex,ledger]);
 await el('#setupImages figure:nth-child(3) [data-setup=suggest-0]').waitFor({timeout:45000});
 assert.deepEqual(await cachedOCR(),[
  '/src/ocr/deu.traineddata','/src/ocr/read-image.js','/src/ocr/tesseract-core-lstm.js','/src/ocr/tesseract-core-lstm.wasm'
 ]);
 console.log(engine+' · four local OCR assets cached on demand');
 assert.equal(await el('#setupImages figure').count(),3);
 assert.equal(await el('#setupImages canvas:visible').count(),3);
 assert.equal(await el('#setupImages [data-setup^=suggest-]').count(),5);
 assert.equal(await read(),null);
 await el('#setupImages [data-setup=suggest-0]').first().click();
 await el('#setupImages [data-setup=suggest-1]').first().click();
 await action('review').click();await el('[name=approved]').waitFor();
 page.once('dialog',d=>d.accept());await action('cancel').click();
 await el('#setupDialog').waitFor({state:'hidden'});assert.equal(await read(),null);
 await context.setOffline(true);await page.reload();await el('#dashboardAddAsset').click();
 await picker.setInputFiles([flatex,ledger]);
 await el('#setupImages figure:nth-child(2) [data-setup=suggest-0]').waitFor({timeout:40000});
 await el('#setupImages [data-setup=suggest-0]').first().click();
 await el('#setupImages [data-setup=suggest-0]').first().click();
 assert.equal(await el('#setupDialog [name=network]').inputValue(),'Ethereum');
 await el('#setupDialog [name=currency]').last().selectOption('EUR');
 await el('#setupDialog [name=price]').last().fill('20');
 await action('review').click();
 await el('#setupDialog [name=approved]').check();
 assert.match(await el('#setupDialog').innerText(),/Teilbestand/);
 await action('sources').click();
 await el('#setupDialog').waitFor({state:'hidden'});
 const sources=el('#sectionNav [data-section=moreSources][aria-current=page]');
 await sources.waitFor({state:'visible'});
 assert.ok(await sources.evaluate(x=>{
  const rect=x.getBoundingClientRect();
  return x===document.activeElement&&rect.top>=0&&rect.bottom<=innerHeight&&rect.width>1&&rect.height>1;
 }),'visible focus on moreSources');
 const record=await read(),model=JSON.parse(record.raw);
 assert.equal(record.revision,1);assert.deepEqual(model.positions.map(x=>x.quantityExact),['20','2.5']);
 assert.deepEqual(model.openingPositions.map(x=>x.asOf),['2025-04-10','2025-04-10']);
 assert.ok(!model.journalEntries.length&&!model.bookings.length&&!model.externalCashFlows.length);
 assert.doesNotMatch(record.raw,/synthetic-source|blob:|data:image|Klarna/);
 assert.equal(new URL(page.url()).searchParams.get('page'),'more');
 assert.equal(new URL(page.url()).hash,'#moreSources');
 assert.ok(await el('#dataSourcesPanel').isVisible());
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log(engine+' · OCR passed for three providers, offline reuse, explicit confirmation and no upload');
 await checkAssignments(browser,flatex,observe);
 assert.deepEqual(requests,[]);
 console.log(engine+' · separate assignment checks passed with synthetic OCR text');
}

// Keep recognition quality separate from deterministic ambiguity checks.
// Only these extra fixtures replace the isolated worker's text response.
async function checkAssignments(browser,file,observe){
 const page=await browser.newPage({serviceWorkers:'block'});
 page.context().on('request',observe);
 await page.addInitScript(()=>{
  const NativeWorker=window.Worker;
  const results=[
   'Flatex\nStand 10.04.2025\nDepot: Nord\nTest ETF 2 Stück 50 EUR Zweiter ETF LU1681043599 4 Stück 100 EUR',
   'Flatex\nStand 10.04.2025\nDepot: Nord\nTest ETF 2 Stück 50 EUR 100 EUR\nDepotwert 100 EUR',
   'Flatex\nStand 10.04.2025\nDepot: Nord\nDepotwert 125 EUR',
   'Flatex\nStand 10.04.2025\nDepot: Nord\nTest ETF 2 Stück 50 EUR 100 EUR',
   'Flatex\nStand 10.04.2025\nDepot: Nord\nTest ETF IE00BK5BQT80 2,00 Stück 50 EUR 100 EUR',
   'Flatex\nStand 10.04.2025\nStand 09.04.2025\nDepot: Nord\nDepot: Süd\nZweiter ETF IE00BK5BQT80 LU1681043599 5 Stück 1.000 EUR 5.000 EUR'
  ];
  window.Worker=class {
   constructor(url,...args){
    if(!String(url).endsWith('/ocr/read-image.js'))return new NativeWorker(url,...args);
   }
   postMessage(){this.onmessage({data:{text:results.shift(),confidence:99}});}
   terminate(){}
  };
 });
 await page.goto(base);
 await page.locator('#dashboardAddAsset').click();
 const dialog=page.locator('#setupDialog');
 const picker=dialog.locator('[name=images]');
 const pick=i=>dialog.locator('figure').nth(i).locator('[data-setup=suggest-0]').click();
 const field=(i,key)=>dialog.locator('[data-row="'+i+'"] [name='+key+']');
 const review=()=>dialog.locator('[data-setup=review]').click();
 await picker.setInputFiles([file,file]);
 await pick(1);
 const first=dialog.locator('figure').first();
 assert.match(await first.innerText(),/Mehrere Positionen/);
 assert.equal(await first.locator('[data-setup^=suggest-]').count(),0);
 const total=dialog.locator('[name=depotTotal]');
 assert.equal(await total.inputValue(),'100');
 // A later image with no position row still invalidates the earlier suggestion.
 await picker.setInputFiles(file);
 await dialog.getByText(/Depotsumme klären/).waitFor();
 assert.match(await dialog.locator('#setupDepotTotal').innerText(),/Bild 2 · 100 EUR.*Bild 3 · 125 EUR/);
 assert.equal(await total.inputValue(),'');
 await review();
 assert.match(await dialog.locator('[role=alert]').innerText(),/Depotsumme/);
 await total.fill('100');await review();
 assert.match(await dialog.innerText(),/Geprüfte Depotsumme · 100 EUR/);
 page.once('dialog',d=>d.accept());await dialog.locator('[data-setup=cancel]').click();
 await page.locator('#dashboardAddAsset').click();
 await picker.setInputFiles([file,file,file]);
 await pick(0);await pick(1);
 assert.equal(await field(1,'account').inputValue(),'');
 await field(1,'account').fill('Nord');await review();
 assert.match(await dialog.locator('[role=alert]').innerText(),/Überschneidung/);
 await dialog.locator('[data-setup=remove]').last().click();
 await pick(2);
 for(const key of ['account','sourceDate','isin','price','reported'])assert.equal(await field(1,key).inputValue(),'',key);
 await field(1,'sourceDate').fill('2025-04-10');
 await field(1,'account').fill('Süd');
 await field(1,'isin').fill('LU1681043599');
 await review();
 assert.match(await dialog.locator('[role=alert]').innerText(),/Bildwert/);
 await field(1,'price').fill('1000');
 await field(1,'reported').fill('5000');
 await review();
 await dialog.locator('[name=approved]').waitFor();
 assert.equal(await dialog.locator('[data-row]').count(),2);
 assert.match(await dialog.innerText(),/Süd · Zweiter ETF/);
 await page.close();
}

const failures=[];
for(const engine of (process.env.SETUP_ENGINES||'chromium').split(',')){
 try{
  const browser=await ({chromium,firefox,webkit})[engine].launch({executablePath:engine==='chromium'?process.env.SETUP_BINARY:undefined});
  try{await checkImages(engine,browser);}finally{await browser.close();}
 }
 catch(error){console.error(engine+' · OCR test failed',error);failures.push(engine);}
}
assert.deepEqual(failures,[],'OCR gates did not pass');
