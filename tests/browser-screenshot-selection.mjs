// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-selection.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url)));
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width:320,height:800}});
 page.setDefaultTimeout(5000);
 const unexpected=[],errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(['https://preview.invalid','https://other.invalid'].includes(url.origin) &&
    request.method()==='GET' && !url.search){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="de"><meta charset="utf-8"><div id="root"></div></html>'});
   if(/^\/(src|packages\/screenshot-preview)\/[\w-]+\.js$/.test(url.pathname))
    return route.fulfill({contentType:'text/javascript',path:'.'+url.pathname});
  }
  unexpected.push(request.method());
  return route.abort();
 });
 await page.goto('https://other.invalid/');
 assert.ok(await page.evaluate(async()=>{
  const {mountWebSelection}=await import('/packages/screenshot-preview/web-selection.js');
  try{mountWebSelection(document.querySelector('#root'),{simulate:()=>{}});}
  catch{return true;}
  return false;
 }));
 await page.goto('https://preview.invalid/');
 const files=await page.evaluate(async response=>{
  const {mountWebSelection}=await import('/packages/screenshot-preview/web-selection.js');
  const {normalizeScreenshots}=await import('/packages/screenshot-preview/normalize.js');
  const {blankModel}=await import('/src/model.js');
  const model=blankModel();
  const make=async(w,h,color,type)=>{
   const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d');
   ctx.fillStyle=color;
   ctx.fillRect(0,0,w,h);
   return canvas.convertToBlob({type});
  };
  const blobs=[await make(4096,16,'red','image/jpeg'),await make(31,5,'green','image/png'),
   await make(23,11,'blue','image/webp')];
  const reference=await normalizeScreenshots(blobs);
  window.revision=1;
  window.calls=[];
  window.session=mountWebSelection(document.querySelector('#root'),{
   getModel:()=>model,getRevision:()=>window.revision,
   simulate:async(request,{attempt,signal})=>{
    const {image,png}=request, bytes=atob(png);
    const view=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
    const tags=[];
    for(let i=8;i<bytes.length;i+=12+view.getUint32(i))tags.push(bytes.slice(i+4,i+8));
    window.calls.push({image,attempt,keys:Object.keys(request).sort(),version:request.version,
     source:reference.findIndex(item=>item.png===png),width:view.getUint32(16),height:view.getUint32(20),
     clean:tags.join(',').match(/^IHDR,(IDAT,)+IEND$/)!==null && btoa(bytes)===png});
    if(window.pause)await new Promise(resolve=>signal.addEventListener('abort',()=>{
     window.aborted=true;
     resolve();
    },{once:true}));
    if(window.refuse && image===2)return {status:502,text:JSON.stringify({version:1,error:'refused'})};
    return {status:200,text:JSON.stringify({...response,image})};
   }
  });
  return Promise.all(blobs.map(async blob=>({type:blob.type,bytes:[...new Uint8Array(await blob.arrayBuffer())]})));
 },cases[0].response);
 const [red,green,blue]=files.map(({type,bytes},i)=>({
  name:'synthetic-private-'+i+'.bin',mimeType:type,buffer:Buffer.from(bytes)
 }));
 const bad={name:'synthetic-private-bad.png',mimeType:'image/png',buffer:Buffer.from('invalid')};
 const button=name=>page.getByRole('button',{name,exact:true});
 const send=button('Mit OpenAI auslesen'),cancel=button('Abbrechen');
 const input=page.locator('input[type=file]'),summary=page.getByRole('status');
 const content=()=>page.evaluate(()=>document.querySelector('#root').shadowRoot.textContent);
 const calls=()=>page.evaluate(()=>window.calls);
 const choose=async files=>{
  const chooser=page.waitForEvent('filechooser');
  await button('Bilder auswählen').click();
  await (await chooser).setFiles(files);
  assert.equal(await input.evaluate(i=>i.files.length),0);
 };
 await choose([red]);
 await send.waitFor();
 const old=await send.elementHandle();
 await choose([]);
 await old.evaluate(node=>node.click());
 assert.equal(await send.count(),0);
 await choose([bad]);
 await summary.getByText('1 ausgewählt · 0 in der Vorschau · 1 verworfen').waitFor();
 assert.equal(await send.count(),0);

 // A superseded decode cannot replace or confirm a newer selection.
 const delay=()=>page.evaluate(()=>{
  const decode=window.createImageBitmap;
  window.release=null;
  window.createImageBitmap=async(...args)=>{
   window.createImageBitmap=decode;
   window.late=await decode(...args);
   return new Promise(resolve=>{window.release=()=>resolve(window.late);});
  };
 });
 for(const replace of [false,true]){
  await delay();
  await choose([red]);
  await page.waitForFunction(()=>!!window.release);
  assert.equal(await send.count(),0);
  if(replace)await choose([green,blue]);
  else await cancel.click();
  await page.evaluate(()=>window.release());
  await page.waitForFunction(()=>window.late.width===0);
  if(replace){
   await send.waitFor();
   assert.match(await content(),/2 Bilder .*0,10 USD/);
   await page.evaluate(()=>window.revision++);
   await send.click();
   assert.match(await summary.innerText(),/Daten geändert/);
  }
  assert.equal(await send.count(),0);
 }
 assert.deepEqual(await calls(),[]);

 // Local failures must not leave a previously valid confirmation active.
 await input.setInputFiles([bad,red,green,blue]);
 await send.waitFor();
 const obsolete=await send.elementHandle();
 await input.evaluate(node=>{
  const files=new DataTransfer();
  files.items.add(new File([new Uint8Array(12_000_001)],'large.png',{type:'image/png'}));
  while(files.files.length<17)files.items.add(new File([],'empty.png',{type:'image/png'}));
  node.files=files.files;
  node.dispatchEvent(new Event('change'));
 });
 await summary.getByText('17 ausgewählt · 0 in der Vorschau · 17 verworfen').waitFor();
 assert.match(await summary.innerText(),/Zu groß \(1\) · Auswahl Nr. 1/);
 assert.match(await summary.innerText(),/Über der Grenze von 16 Bildern \(1\) · Auswahl Nr. 17/);
 assert.equal(await send.count(),0);
 // Remove a valid middle slot and check the compacted mapping after retry.
 await choose([bad,red,green,blue]);
 await send.waitFor();
 await obsolete.evaluate(node=>node.click());
 assert.match(await summary.innerText(),/Format nicht unterstützt oder unlesbar \(1\) · Auswahl Nr. 1/);
 assert.match(await content(),/3 Bilder .*0,15 USD/);
 const beforeRemoval=await send.elementHandle();
 const top=await send.evaluate(node=>node.offsetTop);
 await button('Bild 2 entfernen').click();
 await beforeRemoval.evaluate(node=>node.click());
 assert.equal(await send.evaluate(node=>node.offsetTop),top);
 assert.match(await summary.innerText(),/4 ausgewählt · 2 in der Vorschau · 2 verworfen/);
 assert.match(await summary.innerText(),/Entfernt \(1\) · Auswahl Nr. 3/);
 assert.match(await content(),/Bild 2 \(Auswahl Nr. 4\).*bereit/);
 assert.match(await content(),/2 Bilder .*0,10 USD/);
 assert.doesNotMatch(await content(),/synthetic-private|iVBOR|data:image/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(await calls(),[]);
 await page.evaluate(()=>{window.refuse=true;});
 await send.scrollIntoViewIfNeeded();
 const box=await send.boundingBox();
 for(let i=0;i<3;i++)await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
 const retry=page.getByRole('checkbox',{name:'Bild 2 erneut auswählen'});
 await retry.waitFor();
 assert.equal(await retry.isChecked(),false);
 assert.ok(await send.isDisabled());
 assert.match(await content(),/Flatex · Testfonds/);
 assert.match(await content(),/fehlgeschlagen · Analysefehler/);
 const first=await calls();
 assert.deepEqual(first.map(c=>[c.image,c.source,c.width,c.height]),[[1,0,2048,8],[2,2,23,11]]);
 for(const call of first){
  assert.deepEqual(call.keys,['image','png','version']);
  assert.ok(call.clean && call.version===1);
 }
 await page.evaluate(()=>{window.refuse=false;});
 await retry.check();
 assert.match(await content(),/1 Bild .*0,05 USD/);
 await send.press('Enter');
 const retried=await calls();
 assert.deepEqual(retried.map(c=>[c.image,c.source]),[[1,0],[2,2],[2,2]]);
 assert.equal(new Set(retried.map(c=>c.attempt)).size,3);
 await choose([green,blue]);
 await send.waitFor();
 await page.evaluate(()=>{window.pause=true;});
 await send.click();
 await cancel.click();
 await page.waitForFunction(()=>window.aborted);
 assert.deepEqual((await calls()).map(c=>c.source),[0,2,2,1]);
 assert.equal(await send.count(),0);
 assert.doesNotMatch(await content(),/Testfonds|synthetic-private/);
 await delay();
 await choose([red]);
 await page.waitForFunction(()=>!!window.release);
 await page.evaluate(()=>{window.session.close();window.release();});
 await page.waitForFunction(()=>window.late.width===0);
 assert.equal(await input.count(),0);
 assert.equal(await send.count(),0);
 assert.equal((await calls()).length,4);
 assert.deepEqual(errors,[]);
 assert.deepEqual(unexpected,[]);
 console.log('Chromium '+browser.version()+' · offline selection, normalized bytes, consent, retry and abort OK');
}finally{await browser.close();}
