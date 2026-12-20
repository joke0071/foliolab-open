// Run on the #724 candidate with the verified main commit locally available.
// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-shell.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const main='b2a6235b25bd0ca0ce3490c52129095610df7dc7';
const cache=new Map();
function shellFile(path){
 if(!cache.has(path))cache.set(path,execFileSync('git',['show',main+':'+path],{maxBuffer:8_000_000}));
 return cache.get(path);
}
assert.match(shellFile('sw.js').toString().split('\n')[0],/foliolab-open-v634/);
const {cases}=JSON.parse(readFileSync('tests/fixtures/screenshot-v1.json'));
const origin='https://preview.invalid';
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',
 svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
// Only this test wraps the setup binding. The actual app, model, storage,
// modal, dashboard and legacy setup code come from the same main revision.
const binding=`
 import {bindHoldingsSetup as original} from './setup-ui.js?original';
 import {bindScreenshotShell} from '/packages/screenshot-preview/shell.js';
 export function bindHoldingsSetup(dialog,options){
  original(dialog,options);
  const {getModel,getRevision}=options;
  bindScreenshotShell({getModel,getRevision,enabled:window.testEnabled,simulate:window.testSimulation});
 }
`;
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const run=async(width,mode,filled=false)=>{
  const page=await browser.newPage({viewport:{width,height:850},offline:true,serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  const errors=[],unexpected=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(/Content Security Policy/i.test(msg.text()))errors.push(msg.text());});
  await page.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());
   const path=url.pathname.slice(1)||'index.html';
   if(url.origin===origin && request.method()==='GET'){
    if(path==='seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
    if(path==='src/setup-ui.js' && !url.search)return route.fulfill({contentType:types.js,body:binding});
    if(/^packages\/screenshot-preview\/[\w-]+\.js$/.test(path) && !url.search)
     return route.fulfill({contentType:types.js,path});
    if((!url.search || (path==='src/setup-ui.js' && url.search==='?original')) &&
     /^(index\.html|styles\.css|manifest\.webmanifest|src\/[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
     return route.fulfill({contentType:types[path.split('.').at(-1)],body:shellFile(path)});
   }
   unexpected.push(request.method()+' '+url.pathname);
   return route.abort();
  });
  if(filled){
   await page.goto(origin+'/seed');
   await page.evaluate(async row=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const {prepareHoldings}=await import('/src/setup-holdings.js');
    const store=new PortfolioStorage();
    const blank=await store.initialize({deferNew:true});
    const {draft}=prepareHoldings(blank,{date:row.date,rows:[{...row,quantity:'10',price:'50',reported:'500'}]});
    draft.settings.autoRefresh='off';
    await store.save(draft);
    store.db.close();
   },cases[0].response.rows[0]);
  }
  await page.addInitScript(({mode,response})=>{
   window.calls=[];
   if(mode!=='off')window.testEnabled=true;
   if(mode!=='missing')window.testSimulation=async({image,png,version},{signal})=>{
    const bytes=atob(png);
    const header=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
    window.calls.push([image,version,bytes.slice(1,4),header.getUint32(16),header.getUint32(20),signal.aborted]);
    return {status:200,text:JSON.stringify({...response,image})};
   };
  },{mode,response:cases[5].response});
  await page.goto(origin+'/');
  await page.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length>0);
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return {record:await readPortfolioRecord(db)??null,local:{...localStorage}};}
   finally{db.close();}
  });
  const before=await read();
  assert.equal(Boolean(before.record),filled);
  const entry=page.locator('#dashboardPage #screenshotEntry');
  const dialog=page.locator('#screenshotDialog');
  const send=dialog.getByRole('button',{name:'Mit OpenAI auslesen'});
  const calls=()=>page.evaluate(()=>window.calls);
  const fits=()=>page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#screenshotDialog .dialog-body')]
   .every(node=>node.scrollWidth<=node.clientWidth+1));
  if(mode==='off'){
   assert.equal(await entry.count(),0);
   assert.equal(await page.locator('#dashboardAddAsset').innerText(),'Portfolio einrichten');
  }else{
   const title=filled?'Positionen aktualisieren':'Portfolio einrichten';
   assert.equal(await entry.innerText(),title);
   assert.ok(await entry.isVisible() && await fits());
   await entry.press('Enter');
   await dialog.waitFor();
   assert.equal(await dialog.locator('h2').first().innerText(),title);
   assert.ok(await page.locator('#screenshotTitle').evaluate(el=>el===document.activeElement));
   assert.equal(await page.locator('#setupDialog[open]').count(),0);
   if(mode==='missing'){
    assert.match(await dialog.innerText(),/Bilddienst nicht eingerichtet/);
    assert.equal(await dialog.locator('input').count(),0);
    assert.equal(await send.count(),0);
   }else{
    await page.keyboard.press('Tab');
    assert.ok(await dialog.locator('.icon-close').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await dialog.getByRole('button',{name:'Bilder auswählen'}).evaluate(el=>el===el.getRootNode().activeElement));
    const raw=await page.evaluate(async()=>{
     const canvas=new OffscreenCanvas(4096,24);
     canvas.getContext('2d').fillRect(0,0,4096,24);
     return [...new Uint8Array(await (await canvas.convertToBlob({type:'image/jpeg'})).arrayBuffer())];
    });
    const select=async()=>{
     const chooser=page.waitForEvent('filechooser');
     await dialog.getByRole('button',{name:'Bilder auswählen'}).click();
     await (await chooser).setFiles({name:'example.jpg',mimeType:'image/jpeg',buffer:Buffer.from(raw)});
     await send.waitFor();
    };
    await select();
    assert.match(await dialog.locator('#notice').innerText(),/Simulation ohne Versand.*1 Bild .*an OpenAI.*0,05 USD/);
    assert.ok(await fits());
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await calls(),[]);
    assert.ok(await entry.evaluate(el=>el===document.activeElement));
    await entry.click();
    assert.equal(await send.count(),0);
    await select();
    assert.deepEqual(await calls(),[]);
    if(width===320)await send.dblclick();
    else{
     await send.focus();
     await page.keyboard.down('Enter');
     await page.keyboard.down('Enter');
     await page.keyboard.up('Enter');
    }
    await dialog.getByText(filled?'Bisher → Neu · 10 → 12 · Differenz +2':'Menge laut Bild · 12',{exact:true}).waitFor();
    assert.deepEqual(await calls(),[[1,1,'PNG',2048,12,false]]);
    assert.ok(await send.isDisabled() && await fits());
    assert.equal(await dialog.getByRole('button',{name:/Speichern|Übernehmen/}).count(),0);
   }
   await dialog.getByRole('button',{name:'Zurück zur Übersicht'}).click();
   await dialog.waitFor({state:'hidden'});
   if(!filled){
    await page.locator('#dashboardAddAsset').click();
    await page.locator('#setupDialog [data-setup=add-fixed]').waitFor();
    assert.ok(await page.locator('#setupDialog [data-setup=csv]').isVisible());
    await page.keyboard.press('Escape');
    await page.locator('#dashboardRestore').click();
    await page.locator('#setupDialog [data-setup=local]').waitFor();
    await page.keyboard.press('Escape');
   }
  }
  if(mode!=='simulation')assert.deepEqual(await calls(),[]);
  assert.deepEqual(await read(),before);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(browser.version(),width,mode,filled?'update':'empty','OK');
 };
 await run(320,'off');
 await run(320,'missing');
 for(const width of [320,1440])for(const filled of [false,true])await run(width,'simulation',filled);
}finally{await browser.close();}
