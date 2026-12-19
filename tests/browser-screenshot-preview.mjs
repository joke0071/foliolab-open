// All resources are fulfilled from this checkout. No HTTP server, API or persistent browser profile.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url)));
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const page=await browser.newPage({serviceWorkers:'block',hasTouch:true});
 page.setDefaultTimeout(5000);
 const errors=[],unexpected=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin==='https://preview.invalid'&&req.method()==='GET'&&!url.search){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test</title><div id="root"></div></html>'});
   if(/^\/(src|packages\/screenshot-preview)\/[\w-]+\.js$/.test(url.pathname))
    return route.fulfill({contentType:'text/javascript',path:'.'+url.pathname});
  }
  unexpected.push(req.method());
  return route.abort();
 });
 const mount=async(update=false)=>{
  await page.goto('https://preview.invalid/');
  await page.evaluate(async({cases,update})=>{
   const {mountScreenshotPreview}=await import('/packages/screenshot-preview/view.js');
   const {blankModel}=await import('/src/model.js');
   const {prepareHoldings}=await import('/src/setup-holdings.js');
   const row=cases[0].response.rows[0];
   const model=update?prepareHoldings(blankModel(),{date:row.date,rows:[
    {...row,quantity:'10',price:'50',reported:'500'}
   ]}).draft:blankModel();
   const batch=update?[cases[5]]:cases.slice(0,4);
   const requests=batch.slice(0,3).map(x=>x.request);
   window.attempts=[];
   window.ids=[];
   const session=mountScreenshotPreview(document.querySelector('#root'),{
    getRevision:()=>1,getModel:()=>model,pick:async()=>requests,
    simulate:async({image},{attempt})=>{
     window.ids.push(attempt);
     const data=window.refuse && image===2?cases[1]:batch[window.attempts.length]??cases[3];
     window.attempts.push(image);
     return {status:data.http,text:JSON.stringify(data.response)};
    }
   });
   if(update)session.share(requests);
  },{cases,update});
 };
 const button=name=>page.getByRole('button',{name,exact:true});
 const text=()=>page.locator('main').innerText();
 const calls=()=>page.evaluate(()=>window.attempts);
 const fits=async()=>{
  const overflow=await page.evaluate(()=>{
   const root=document.querySelector('#root').shadowRoot;
   return [...root.querySelectorAll('*'),document.documentElement].filter(x=>x.clientWidth&&(
    x.scrollWidth>x.clientWidth+1||x.getBoundingClientRect().right>innerWidth+1||x.getBoundingClientRect().left<0
   )).map(x=>x.tagName+'.'+x.getAttribute('name'));
  });
  assert.deepEqual(overflow,[]);
 };
 const send=button('Mit OpenAI auslesen');
 const failed=page.getByRole('checkbox',{name:/Bild 2 · fehlgeschlagen/});
 // Click the same physical point, including after Chromium has dispatched a response
 // and the view has replaced its DOM. Locator retries alone miss layout shifts.
 async function burst(){
  await send.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await send.boundingBox();
  for(let click=0;click<3;click++){
   if(click)await page.waitForTimeout(35);
   await page.mouse.click(x+width/2,y+height/2);
  }
 }
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:800});
  await mount();
  await page.evaluate(()=>{window.refuse=true;});
  await button('Bilder auswählen').click();
  await burst();
  assert.deepEqual(await calls(),[1,2,3]);
  assert.equal(await send.count(),0);
  assert.equal(await failed.isChecked(),false);
  await failed.click();
  assert.match(await text(),/1 Bild .*0,05 USD.*erneut/);
  await burst();
  assert.deepEqual(await calls(),[1,2,3,2]);
  assert.equal(await page.evaluate(()=>new Set(window.ids).size),4);
  assert.equal(await send.count(),0);
  assert.equal(await failed.isChecked(),false);
  assert.match(await text(),/Kontrollsumme · 500 \/ 501/);
  // Select again and hold Enter through a second immediate failure. The next
  // deliberate attempt succeeds, and only the failed image is sent again.
  await failed.focus();
  await page.keyboard.press('Space');
  assert.ok(await failed.evaluate(node=>node.matches(':focus')));
  await page.keyboard.press('Tab');
  assert.ok(await send.evaluate(node=>node.matches(':focus')));
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  assert.deepEqual(await calls(),[1,2,3,2,2]);
  assert.ok(await page.getByRole('status').evaluate(node=>node.matches(':focus')));
  await page.evaluate(()=>{window.refuse=false;});
  await page.keyboard.press('Tab');
  assert.ok(await failed.evaluate(node=>node.matches(':focus')));
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  assert.deepEqual(await calls(),[1,2,3,2,2,2]);
  assert.equal(await page.evaluate(()=>new Set(window.ids).size),6);
  assert.equal(await failed.count(),0);
  assert.equal(await send.count(),0);
  assert.match(await text(),/Bild 2 · ausgewertet/);
  console.log('Chromium · '+width+' px · immediate 502, 35 ms triple clicks and held Enter OK');
 }
 for(const width of [320,360,390,412,768,1440]){
  await page.setViewportSize({width,height:800});
  await mount();
  assert.match(await text(),/Portfolio einrichten/);
  await button('Bilder auswählen').tap();
  await fits();
  assert.deepEqual(await calls(),[]);
  assert.match(await text(),/3 Bilder.*OpenAI.*0,15 USD/);
  await button('Mit OpenAI auslesen').tap();
  assert.deepEqual(await calls(),[1,2,3]);
  assert.match(await text(),/Kontrollsumme · 500 \/ 501/);
  assert.match(await text(),/Bild 3 · Teilbild|Bild 3 · ausgewertet · Teilbild/);
  await page.locator('summary').filter({hasText:'Bild 3 · Wallet A · Testtoken'}).first().tap();
  const date=page.locator('[name=date]').first();
  await date.focus();
  await fits();
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  assert.ok(await date.evaluate(x=>x.matches(':focus')));
  await fits();
  const wallet=page.locator('details').filter({hasText:'Bild 3 · Wallet A · Testtoken'}).first();
  await wallet.locator('[name=currency]').fill('EUR');
  await wallet.getByRole('button',{name:'Korrektur prüfen'}).tap();
  assert.deepEqual(await calls(),[1,2,3]);
  await failed.tap();
  await send.tap();
  assert.deepEqual(await calls(),[1,2,3,2]);
  await wallet.locator('summary').tap();
  assert.equal(await wallet.locator('[name=currency]').inputValue(),'EUR');
  await fits();
  await button('Abbrechen').tap();
  assert.doesNotMatch(await text(),/Testtoken|Bilder auswählen/);
  await mount(true);
  assert.match(await text(),/Positionen aktualisieren/);
  assert.deepEqual(await calls(),[]);
  await page.locator('summary').first().tap();
  assert.match(await text(),/Depot A · 2025-01-31/);
  await button('Mit OpenAI auslesen').focus();
  await page.keyboard.press('Enter');
  assert.match(await text(),/10 → 12 \(\+2\)/);
  assert.deepEqual(await calls(),[1]);
  await fits();
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  await fits();
  assert.deepEqual(await page.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).length]),[0,0,0]);
  console.log('Chromium · '+width+' px · setup + update, touch, keyboard, 100/200 % OK');
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(unexpected,[]);
}finally{await browser.close();}
