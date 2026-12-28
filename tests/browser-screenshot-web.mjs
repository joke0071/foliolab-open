// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-web.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchScreenshotBrowser,navigateOffline} from './screenshot-browser.mjs';
import {reply as workerReply} from '../screenshot-worker/src/http.js';
import service from '../src/screenshot-preview/service.js';

assert.equal(service,null);
const origin='https://folio.example.invalid',url=origin+'/api/v1/screenshots';
const {cases}=JSON.parse(readFileSync('tests/fixtures/screenshot-v1.json'));
const fixture=cases.find(c=>c.id==='priceOnly');
const browser=await launchScreenshotBrowser();
try{
 const errors=[],calls=[],statuses=[];
 const mock=`
 import {createWebService} from '/offline/screenshot-web.js';
 const initialOnline=navigator.onLine;
 Object.defineProperty(navigator,'onLine',{get:()=>window.simulatedOnline??initialOnline});
 export default createWebService(async request=>{
  const {version,image,png,...extra}=await request.json();
  if(image===3){
   const bytes=Uint8Array.fromBase64(png),view=new DataView(bytes.buffer);
   if(view.getUint32(16)!==600||view.getUint32(20)!==600)throw Error('Wrong normalized image');
  }
  await window.recordPlan({url:request.url,method:request.method,mode:request.mode,credentials:request.credentials,
   cache:request.cache,redirect:request.redirect,referrerPolicy:request.referrerPolicy,headers:[...request.headers],
   version,image,clean:png.startsWith('iVBORw0KGgo')&&!Object.keys(extra).length});
  if(window.reply.hold)await new Promise(resolve=>{
   request.signal.addEventListener('abort',()=>{window.stopped=true;resolve();},{once:true});
   window.waiting=true;
  });
  const result=await window.replyFor(image,window.reply);
  const reply=new Response(new Uint8Array(result.bytes),{status:result.status,headers:result.headers});
  Object.defineProperties(reply,{url:{value:window.reply.url},redirected:{value:window.reply.redirected},type:{value:'basic'}});
  if(window.reply.hold)window.lateReply=reply;
  return reply;
 });`;
 // One service response per browser context, including module preloads.
 async function createFixture(simulated){
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname.slice(1)||'index.html';
   if(u.origin===origin&&req.method()==='GET'&&!u.search&&!req.postData()){
    if(simulated&&path==='src/screenshot-preview/service.js')
     return route.fulfill({contentType:'text/javascript',body:mock});
    if(/^(offline\/screenshot-web\.js|index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
     return route.fulfill({path});
   }
   errors.push(req.method());
   return route.abort();
  });
  async function open(){
   await navigateOffline(page,origin+'/',simulated?'web':'wizard');
   await page.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
   await page.locator('#dashboardAddAsset').click();
  }
  return {page,open,panel:page.locator('[data-screenshot-selection]')};
 }
 const disabled=await createFixture(false);
 await disabled.open();
 await disabled.panel.getByText(/nicht freigeschaltet.*Manuelle Eingabe/).waitFor();
 assert.equal(await disabled.panel.locator('input[type=file]').count(),0);
 assert.equal(await disabled.page.evaluate(async()=>(await import('/src/screenshot-preview/service.js')).default),null);
 await disabled.page.close();

 const {page,open,panel}=await createFixture(true);
 const comparison=page.locator('#setupComparison');
 const button=name=>panel.getByRole('button',{name,exact:true});
 // Use the draft's own v1 HTTP serializer without binding a route or a provider.
 let answers=[fixture.response];
 await page.exposeFunction('replyFor',async(image,change)=>{
  const response=workerReply(change.error??{...answers[image-1],image:change.image??image});
  statuses.push(response.status);
  const bytes=await response.bytes();
  return {status:response.status,headers:[...response.headers],bytes:change.large?[...bytes,...Array(65537-bytes.length).fill(32)]:[...bytes]};
 });
 await page.exposeFunction('recordPlan',plan=>{calls.push(plan);});
 await open();
 assert.deepEqual(await page.evaluate(async()=>{
  const {default:service}=await import('/src/screenshot-preview/service.js');
  const {createWebService}=await import('/offline/screenshot-web.js');
  return {globalOrigin:globalThis.origin,pageOrigin:location.origin,mockLoaded:Object.hasOwn(navigator,'onLine'),
   unbound:createWebService()===null,type:typeof service,nonNull:service!==null,
   frozen:Object.isFrozen(service),ownKeys:service===null?null:Reflect.ownKeys(service).length};
 }),{globalOrigin:origin,pageOrigin:origin,mockLoaded:true,
  unbound:true,type:'object',nonNull:true,frozen:true,ownKeys:0});
 const tall=Buffer.from(await page.evaluate(async()=>{
  const canvas=new OffscreenCanvas(1080,2400);
  canvas.getContext('2d').fillRect(0,0,1080,2400);
  return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
 })).toString('base64');
 async function select(count){
  const before=calls.length;
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('Bilder auswählen').click()]);
  await chooser.setFiles(cases.slice(0,count).map(({request},i)=>({
   name:'synthetic-'+i+'-'.repeat(100)+'.png',mimeType:'image/png',buffer:Buffer.from(i===3?tall:request.png,'base64')})));
  for(let i=1;i<=count;i++){
   await panel.getByText('Bild '+i+' von '+count+' · Bereich wählen',{exact:true}).waitFor();
   assert.equal(await panel.locator('#notice').count(),0);
   if(i===4){
    await panel.locator('.crop summary').click();
    await panel.getByLabel('Oben',{exact:true}).fill('2400');
    assert(await button('Bereich übernehmen').isDisabled());
    await panel.getByLabel('Oben',{exact:true}).fill('660');
    await panel.getByLabel('Unten',{exact:true}).fill('660');
    await panel.getByText(/Vorschau 1:1 · 600 × 600 px/).waitFor();
    const previous=page.viewportSize();
    await page.setViewportSize({width:360,height:640});
    const zoom=panel.locator('.zoom');
    await zoom.scrollIntoViewIfNeeded();
    assert.ok(await page.locator('#setupDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'crop overflows dialog');
    assert.ok(await zoom.evaluate(z=>{
     const canvas=z.querySelector('canvas'),box=canvas.getBoundingClientRect();
     if(box.width!==600||box.height!==600||z.scrollWidth!==600||z.scrollHeight!==600)return false;
     const root=z.getRootNode();
     for(const x of [0,600])for(const y of [0,600]){
      z.scrollLeft=x;z.scrollTop=y;
      const r=canvas.getBoundingClientRect();
      if(root.elementFromPoint(x?r.right-1:r.left+1,y?r.bottom-1:r.top+1)!==canvas)return false;
     }
     return true;
    }),'every corner of the 1:1 preview must be reachable');
    await page.setViewportSize(previous);
   }
   await button('Bereich übernehmen').click();
  }
  await panel.locator('#notice').waitFor();
  if(count===4)await panel.getByText(/Teilbild · 600 × 600 px/).waitFor();
  assert.equal(calls.length,before);
 }
 await select(1);
 assert.equal(await page.locator('#setupEntryFields').isVisible(),false);
 assert.match(await panel.locator('#notice').innerText(),/^Du sendest 1 Bild.*OpenAI.*0,05.*aufbewahren/);
 assert.doesNotMatch(await panel.locator('#notice').innerText(),/Simulation|Kein Versand/);
 await panel.getByText(/Erst „Mit OpenAI auslesen“/).waitFor();
 const send=button('Mit OpenAI auslesen');
 const again=panel.getByRole('checkbox',{name:/Bild 1 erneut/});
 await send.click();
 await panel.getByText(/Offline.*Verbindung/).waitFor();
 assert.equal(await again.isChecked(),false);
 assert.equal(await send.isDisabled(),true);
 await page.evaluate(()=>{window.simulatedOnline=true;});
 await again.check();
 assert.equal(calls.length,0);
 await send.evaluate(b=>b.click());
 assert.equal(await send.isEnabled(),true);
 assert.equal(calls.length,0);
 const attempts=new Set();
 const failures=[
  ['unauthorized',401,'Anmeldung fehlt oder ist abgelaufen'],
  ['forbidden',403,'Kein Zugriff'],['too_large',413,'Bild zu groß'],['limited',429,'Limit erreicht']
 ];
 for(const change of [...failures.map(([error])=>({error})),{url:''},{url:origin+'/other'},{url:url+'?x'},{url:url.replace('folio.','alias.')},
                      {redirected:true},{image:2},{large:true},null]){
  await page.evaluate(reply=>{window.reply=reply;},{url,redirected:false,image:1,...change});
  assert.equal(calls.length,attempts.size);
  await button('Mit OpenAI auslesen').click();
  if(change){
   const retry=panel.getByRole('checkbox',{name:/Bild 1 erneut/});
   await retry.waitFor();
   if(change.error){
    const [,status,message]=failures.find(([code])=>code===change.error);
    assert.equal(statuses.at(-1),status);
    await panel.getByText(message).waitFor();
    assert.equal(await panel.getByText('Keine Positionen erkannt.').count(),0);
   }
   assert.equal(await comparison.innerText(),'');
   assert.equal(await retry.isChecked(),false);
   await retry.check();
  }else await comparison.locator('input:checked').waitFor();
  assert.equal(calls.length,attempts.size+1);
  const plan=calls.at(-1),id=Object.fromEntries(plan.headers)['x-foliolab-attempt'];
  assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.ok(!attempts.has(id));
  attempts.add(id);
  assert.deepEqual(plan,{url,method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',
   redirect:'error',referrerPolicy:'no-referrer',version:1,image:1,clean:true,
   headers:[['content-type','application/json'],['x-foliolab-attempt',id],['x-foliolab-csrf','1']]});
 }
 await button('Abbrechen').click();
 await page.locator('#setupEntryFields').waitFor();
 assert.equal(await comparison.innerText(),'');
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const record=await readPortfolioRecord(db);
   return record?{revision:record.revision,data:JSON.parse(record.raw)}:null;
  }finally{db.close();}
 });
 assert.equal(await read(),null);
 await page.evaluate(()=>{window.reply.hold=true;});
 await select(1);
 await send.click();
 await page.waitForFunction(()=>window.waiting);
 await button('Abbrechen').click();
 await page.waitForFunction(()=>window.stopped&&window.lateReply?.bodyUsed);
 assert.equal(calls.length,attempts.size+1);
 attempts.add(Object.fromEntries(calls.at(-1).headers)['x-foliolab-attempt']);
 assert.equal(await comparison.innerText(),'');
 assert.equal(await read(),null);
 const action=key=>page.locator('#setupDialog [data-setup='+key+']');
 async function confirm(key){
  const before=await read();
  await action('review').click();
  if(before)assert.equal(await action('sources').count(),0);
  else assert.match(await page.locator('#setupDialog').innerText(),/Stand 2025-01-31/);
  await page.locator('#setupDialog [name=approved]').check();
  assert.deepEqual(await read(),before);
  await action(key).evaluate(b=>{b.click();b.click();});
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const saved=await read();
  assert.equal(saved.revision,(before?.revision??0)+1);
  assert.doesNotMatch(JSON.stringify(saved),/iVBOR|synthetic-|attempt|uncertain/);
  return saved.data;
 }
 const mixed=cases.find(c=>c.id==='mixed').response,partial=cases.find(c=>c.id==='partial').response;
 answers=[{...mixed,rows:[mixed.rows[0]]},{...mixed,rows:mixed.rows.slice(2)},
  {...partial,rows:[partial.rows[0],{...partial.rows[1],date:null,uncertain:['currency']}]}];
 await page.evaluate(url=>{window.reply={url,redirected:false};},url);
 await select(4);
 await button('Bild 2 entfernen').click();
 assert.match(await panel.locator('#selection').innerText(),/4 ausgewählt · 3 in der Vorschau · 1 verworfen/);
 assert.match(await panel.locator('#notice').innerText(),/3 Bilder.*0,15/);
 assert.equal(calls.length,attempts.size);
 await send.dblclick();
 await panel.getByText('Ledger · 1 Position',{exact:true}).waitFor();
 assert.deepEqual(calls.slice(attempts.size).map(c=>c.image),[1,2,3]);
 assert.deepEqual(await panel.locator('h3').allTextContents(),['Flatex · 1 Position','Klarna · 3 Positionen','Ledger · 1 Position']);
 await panel.getByText(/3 von 3 · 2520 EUR/).waitFor();
 await panel.getByText('Überschneidung · nur einmal gezählt.').waitFor();
 assert.equal(await comparison.locator('input:checked').count(),4);
 const day=panel.getByLabel('Gemeinsamer Stichtag für fehlende Datumsangaben');
 const viewport=page.viewportSize();
 await page.evaluate(()=>{document.documentElement.style.fontSize='125%';});
 for(const width of [320,360,390,412]){
  await page.setViewportSize({width,height:600});
  await day.focus();
  await day.scrollIntoViewIfNeeded();
  assert.ok(await day.evaluate(input=>input.matches(':focus')&&input.getBoundingClientRect().right<=innerWidth&&
   input.getBoundingClientRect().left>=0&&[document.documentElement,document.querySelector('#editDialog'),
    document.querySelector('#setupDialog'),input.getRootNode().host].every(el=>el.scrollWidth<=el.clientWidth+1)),String(width));
 }
 await page.evaluate(()=>{document.documentElement.style.removeProperty('font-size');});
 await page.setViewportSize(viewport);
 await day.fill('2025-02-28');
 await button('Stichtag prüfen').click();
 assert.equal(await action('review').count(),0);
 assert.equal(await panel.locator('details').filter({hasText:'Testfonds'}).first().locator('[name=date]').inputValue(),'2025-01-31');
 await day.fill('2025-01-31');
 await button('Stichtag prüfen').click();
 const wallet=panel.locator('details').filter({hasText:'Testtoken'});
 await wallet.locator('summary').click();
 assert.equal(await wallet.locator('[name=date]').inputValue(),'2025-01-31');
 await wallet.locator('[name=currency]').fill('EUR');
 await wallet.getByText('Korrektur prüfen').click();
 await day.fill('2099-12-31');
 await button('Stichtag prüfen').click();
 await panel.getByRole('alert').filter({hasText:/Datum nicht übernommen.*weiterhin 2025-01-31/}).waitFor();
 assert.equal(await day.inputValue(),'2099-12-31');
 assert.equal(await day.getAttribute('aria-invalid'),'true');
 assert.equal(await comparison.locator('input:checked').count(),5);
 assert.equal(await read(),null);
 const initial=await confirm('sources');
 await page.locator('#sectionNav [data-section=moreSources][aria-current=page]').waitFor();
 await page.locator('#dataSourcesPanel').waitFor();
 assert.equal(new URL(page.url()).hash,'#moreSources');
 assert.equal(initial.positions.length,5);
 assert.deepEqual(initial.openingPositions.map(o=>o.asOf),Array(5).fill('2025-01-31'));
 assert.equal(new Set(initial.positions.filter(p=>p.quantityExact==='1250').map(p=>p.accountId)).size,2);
 for(const k of ['bookings','journalEntries','externalCashFlows'])assert.deepEqual(initial[k],[]);
 await page.locator('#sidebarNav [data-page=dashboard]').click();
 await page.locator('#dashboardAddAsset').click();
 answers=[cases.find(c=>c.id==='newBalance').response];
 await select(1);
 await send.click();
 await comparison.getByText(/10 → 12 · Differenz \+2/).waitFor();
 const updated=await confirm('depot');
 await page.locator('#dashboardPage.active').waitFor();
 assert.deepEqual(updated.holdingObservations.map(r=>r.quantityExact),['12']);
 for(const k of ['positions','openingPositions','bookings','journalEntries','externalCashFlows'])
  assert.deepEqual(updated[k],initial[k]);
 await open();
 assert.deepEqual((await read()).data,updated);
 await page.evaluate(url=>{window.reply={url,redirected:false};window.simulatedOnline=true;},url);
 await select(1);
 await send.click();
 await comparison.getByText(/Bereits bestätigt/).waitFor();
 assert.equal(await action('review').count(),0);
 assert.deepEqual((await read()).data,updated);
 assert.deepEqual(errors,[]);
 console.log('PASS',browser.version(),'disabled default, offline wizard, exact web request and reply URL, manual attempts, discard, 401/403/413/429, three images, sources, update and repeat');
}finally{await browser.close();}
