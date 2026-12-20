// Native controllerchange with two local, synthetic workers. No fetch handler or cache.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const stored='https://example.invalid/Test-S94381',draft='https://example.invalid/Entwurf-S94381';
const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE});
let generation=0;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/sw.js'){
  res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
  return res.end(`// synthetic ${generation}
   self.oninstall=e=>e.waitUntil(self.skipWaiting());
   self.onactivate=e=>e.waitUntil(self.clients.claim());`);
 }
 const file=path==='/'?'/index.html':path;
 const mime={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
 if(/^\/(?:index\.html|styles\.css|manifest\.webmanifest|(?:icons|src)\/[\w./-]+)$/.test(file)){
  const data=await readFile(new URL('..'+file,import.meta.url)).catch(()=>null);
  if(data){res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]||'application/octet-stream'});return res.end(data);}
 }
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/';
try{
 for(const width of [390,1440]){
  const mobile=width===390,context=await browser.newContext({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
  const page=await context.newPage(),errors=[],writes=[];
  page.setDefaultTimeout(8000);
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base)&&!url.startsWith(base+'api/'))return route.continue();
   errors.push('unexpected network request');return route.abort();
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.text().startsWith('RPC_WRITE '))writes.push(m.text());});
  let navigations=0;
  page.on('load',()=>navigations++);
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv')&&navigator.serviceWorker.controller?.state==='activated');
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  await page.goto(base);await ready();
  await page.evaluate(async rpc=>{
   const {blankModel}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel(),s=new PortfolioStorage();m.settings.autoRefresh='off';m.settings.solanaRpc=rpc;
   try{await s.initialize();await s.save(m);}finally{s.close();}
  },stored);
  await page.goto(base+'?page=more#blockchainSettings');await ready();
  const field=page.locator('#solanaRpc'),button=page.locator('#testMask'),notice=page.locator('#pwaUpdateNotice button');
  await page.locator('#solanaRpcSetup > summary').click();
  assert.equal(await field.inputValue(),stored);
  const before=await record(),initial=navigations;
  await page.evaluate(async()=>{
   const button=document.createElement('button');button.id='testMask';button.textContent='Test';
   button.style.cssText='position:fixed;top:0;right:0;z-index:99999;padding:12px';
   document.body.append(button);(await import('/src/app.js')).bindDashboardMaskPreview(button);
   for(const [proto,methods] of [[IDBObjectStore.prototype,['add','put','delete','clear']],[Storage.prototype,['setItem','removeItem','clear']]]){
    for(const method of methods){
     const original=proto[method];
     proto[method]=function(...args){console.info('RPC_WRITE '+method);return original.apply(this,args);};
    }
   }
  });
  const toggle=()=>mobile?button.tap():button.click();
  await field.fill(draft);await toggle();await page.locator('#maskedMore').waitFor();
  assert.equal(await field.count(),0);assert.deepEqual(await record(),before);
  const update=async()=>{
   generation++;
   await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
  };
  const navigation=()=>page.waitForEvent('load');
  const change=Promise.race([navigation().then(()=>true),notice.waitFor().then(()=>false)]);
  await update();
  if(await change){
   await ready();
   console.log(width,'unexpected automatic reload',navigations-initial,'stored value restored',await field.inputValue()===stored,'revision',(await record()).revision,'writes',writes);
   assert.equal(await field.inputValue(),stored);assert.deepEqual(await record(),before);assert.deepEqual(writes,[]);
   assert.fail('automatic reload lost the masked RPC draft');
  }
  assert.equal(navigations,initial);assert.deepEqual(await record(),before);
  await toggle();assert.equal(await field.inputValue(),draft);
  const discard=async accept=>{
   const pending=page.waitForEvent('dialog'),click=notice.click(),dialog=await pending;
   assert.equal(dialog.type(),'confirm');assert.match(dialog.message(),/noch nicht gespeichert/);
   if(accept)await dialog.accept();else await dialog.dismiss();
   await click;
  };
  await discard(false);assert.equal(navigations,initial);assert.equal(await field.inputValue(),draft);
  assert.deepEqual(await record(),before);assert.deepEqual(writes,[]);
  await Promise.all([navigation(),discard(true)]);await ready();
  assert.equal(navigations,initial+1);assert.equal(await button.count(),0);
  assert.equal(await field.inputValue(),stored);assert.deepEqual(await record(),before);assert.deepEqual(writes,[]);
  // Clean normal view after intentional discard: an edit commits once, an update reloads directly.
  if(!await field.isVisible())await page.locator('#solanaRpcSetup > summary').click();
  await field.fill(draft+'-B');await field.press('Tab');
  await page.waitForFunction(()=>document.getElementById('solanaRpcTestStatus').textContent.includes('RPC-Adresse gespeichert'));
  const edited=await record();assert.equal(edited.revision,before.revision+1);
  await Promise.all([navigation(),update()]);await ready();
  assert.equal(navigations,initial+2);assert.equal(await field.inputValue(),draft+'-B');
  assert.deepEqual(await record(),edited);assert.deepEqual(errors,[]);
  console.log(width,'deferred, cancelled, discarded once, normal edit + reload',before.revision,edited.revision);
  await context.close();
 }
}finally{await browser.close();server.close();}
