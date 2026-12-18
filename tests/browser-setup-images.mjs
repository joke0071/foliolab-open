import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY||undefined});
const base='http://127.0.0.1:4173/';
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();
 const requests=[],errors=[];
 context.on('request',r=>{
  const url=new URL(r.url());
  if(url.protocol!=='blob:'&&(url.origin!==new URL(base).origin||r.method()!=='GET'||url.search||r.postData()||
   !/^\/(?:src\/|icons\/|styles\.css|sw\.js|manifest\.webmanifest|$)/.test(url.pathname)))requests.push(url.pathname);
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
 await page.evaluate(()=>navigator.serviceWorker.ready);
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
 const klarna=await image(['Klarna','Stand 10.04.2025','Festgeld 1000,00 EUR 2,5 %','Festgeld 1000,00 EUR 2,5 %','Flexkonto 150 EUR']);
 const flatex=await image(['Flatex','Stand 10.04.2025','Test ETF 20 Stück 50 EUR 1000 EUR','Depotwert 1000 EUR']);
 const ledger=await image(['Ledger','Stand 10.04.2025','2,50 LINK Network Ethereum 50 EUR']);
 const picker=el('#setupDialog [name=images]');
 await el('#dashboardAddAsset').click();await picker.setInputFiles([klarna,flatex,ledger]);
 await el('#setupImages figure:nth-child(3) [data-setup=suggest-0]').waitFor({timeout:45000});
 assert.deepEqual(await cachedOCR(),[
  '/src/ocr/deu.traineddata','/src/ocr/read-image.js','/src/ocr/tesseract-core-lstm.js','/src/ocr/tesseract-core-lstm.wasm'
 ]);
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
 const record=await read(),model=JSON.parse(record.raw);
 assert.equal(record.revision,1);assert.deepEqual(model.positions.map(x=>x.quantityExact),['20','2.5']);
 assert.deepEqual(model.openingPositions.map(x=>x.asOf),['2025-04-10','2025-04-10']);
 assert.ok(!model.journalEntries.length&&!model.bookings.length&&!model.externalCashFlows.length);
 assert.doesNotMatch(record.raw,/synthetic-source|blob:|data:image|Klarna/);
 assert.equal(new URL(page.url()).searchParams.get('page'),'more');
 assert.equal(new URL(page.url()).hash,'#moreSources');
 assert.ok(await el('#dataSourcesPanel').isVisible());
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 // Without an OCR engine the user can inspect the image and finish by hand.
 const fallback=await browser.newPage({serviceWorkers:'block'});
 fallback.setDefaultTimeout(10000);
 await fallback.route('**/ocr/*.wasm',route=>route.abort());
 await fallback.goto(base);await fallback.locator('#dashboardAddAsset').click();
 await fallback.locator('#setupDialog [name=images]').setInputFiles(klarna);
 await fallback.getByText(/Lokale Erkennung nicht verfügbar/).waitFor();
 assert.ok(await fallback.locator('#setupDialog canvas').isVisible());
 await fallback.locator('[data-setup=add-flex]').click();
 await fallback.locator('#setupDialog [name=date]').fill('2025-04-10');
 await fallback.locator('#setupDialog [name=quantity]').fill('150');
 await fallback.locator('[data-setup=review]').click();
 await fallback.locator('#setupDialog [name=approved]').check();
 await fallback.locator('[data-setup=depot]').click();
 await fallback.locator('#setupDialog').waitFor({state:'hidden'});
 assert.match(await fallback.locator('#totalValue').innerText(),/150,00/);
 console.log('Synthetic images: three providers, cancellation, offline OCR, explicit confirmation, no image upload passed');
}finally{await browser.close();}
