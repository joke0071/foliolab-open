import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {legacyContext} from './legacy-browser-fixture.mjs';

const base=process.env.UI_BASE||'http://127.0.0.1:4173';
const browser=await chromium.launch();
try{
 const context=await legacyContext(browser,{viewport:{width:390,height:820}});
 const page=await context.newPage();
 const day=86400000,now=Date.UTC(2026,11,9,12);
 await page.clock.setFixedTime(now);
 const market=page.getByRole('button',{name:'Markt',exact:true});
 const status=page.locator('#marketStatus'),sheet=page.locator('#marketSheet');
 const mood=page.getByRole('button',{name:/^US-Aktienstimmung .*Details$/});
 const fng=page.getByRole('button',{name:/^Krypto Fear & Greed .*Details$/});
 const fed=page.getByRole('button',{name:/^Effektiver Federal Funds Rate .*Details$/});
 const readValue=cell=>cell.locator('b').innerText();
 const observation=(id,provider,series,value,age=0)=>({
  id,provider,series,value,observed:new Date(now-age*day).toISOString().slice(0,10),
  fetched:new Date(now).toISOString(),expires:now+60000
 });
 const moodRow={...observation('usMood','fred','SP500:foliolab-mood-v1',66),momentum:.04,volatility:.12,range:{low:0,high:100}};
 const fngRow=observation('fng','alternative-me','crypto-fng',0,5);
 const fedRow=observation('fed','fred','DFF',4.2);
 let mode='seed',requests=0;
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==new URL(base).origin)return route.abort();
  if(url.pathname!=='/api/market')return route.continue();
  requests++;
  if(mode==='http-error')return route.fulfill({status:503});
  let rows=[moodRow,fngRow,fedRow];
  if(mode==='older'){
   rows=[moodRow,{...fngRow,observed:'2026-12-03',value:100},
    {...observation('fed','nyfed','EFFR',3.1,1),upstreamNote:'FRED DFF · HTTP 429'}];
  }
  if(mode==='switch'){
   rows=[{...moodRow,series:'DFF',value:99},{...fngRow,provider:'retired-provider',value:99},fedRow];
  }
  return route.fulfill({json:{version:1,rows}});
 });
 const showOnline=async()=>{
  await Promise.all([
   page.waitForResponse(response=>new URL(response.url()).pathname==='/api/market'),
   market.click()
  ]);
  await page.waitForFunction(()=>!document.querySelector('#marketStatus').textContent.includes('werden geladen'));
 };
 const showOffline=async()=>{
  await market.click();
  // A matching Fed value confirms the IndexedDB read finished, even when both sentiment cells stay empty.
  await fed.locator('b').filter({hasText:'4,2%'}).waitFor();
  assert.match(await status.innerText(),/Offline · gespeicherte Werte/);
 };
 const reload=async()=>{
  await page.reload();
  await page.locator('.market-cell').first().waitFor({state:'attached'});
 };
 const checkDetail=async(cell,patterns)=>{
  await cell.click();
  const content=await sheet.innerText();
  for(const pattern of patterns)assert.match(content,pattern);
  await sheet.getByRole('button',{name:'Verstanden'}).click();
 };
 const editCache=changes=>page.evaluate(async changes=>{
  const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('foliolab-market');
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('indicators','readwrite'),store=tx.objectStore('indicators');
    for(const [id,patch] of Object.entries(changes)){
     const request=store.get(id);
     request.onsuccess=()=>store.put({...request.result,...patch});
    }
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
   });
  }finally{db.close();}
 },changes);

 await page.goto(base);
 await page.evaluate(async()=>{
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
 });
 await showOnline();
 assert.equal(requests,1);
 assert.equal(await readValue(fng),'0');
 assert.match(await status.innerText(),/Älterer Stand.*Krypto/);
 await checkDetail(fng,[/Stand 04.12.2026/,/Letzter verfügbarer Datenstand/,/Alternative.me/]);

 await context.setOffline(true);
 await reload();
 await showOffline();
 assert.equal(requests,1);
 assert.equal(await readValue(mood),'66');
 assert.equal(await readValue(fng),'0');

 await editCache({usMood:{series:undefined,retryAfter:now+day},fng:{provider:'retired-provider',retryAfter:now+day}});
 await reload();
 await showOffline();
 assert.equal(await readValue(mood),'–');
 assert.equal(await readValue(fng),'–');
 assert.equal(await readValue(fed),'4,2%');
 assert.equal(requests,1);

 await reload();
 await context.setOffline(false);
 await showOnline();
 assert.equal(requests,2);
 await editCache({fng:{expires:0},fed:{expires:0}});
 mode='older';
 await reload();
 await showOnline();
 assert.equal(requests,3);
 assert.equal(await readValue(fng),'0');
 assert.equal(await readValue(fed),'3,1%');
 await checkDetail(fed,[/Federal Reserve Bank of New York/,/Stand 08.12.2026/]);

 await editCache({fng:{expires:0}});
 mode='http-error';
 await reload();
 await showOnline();
 assert.equal(requests,4);
 assert.equal(await readValue(fng),'0');
 assert.match(await status.innerText(),/Aktualisierung ausstehend/);
 await checkDetail(fng,[/HTTP 503/,/Alternative.me/]);
 assert.equal(await readValue(fed),'3,1%');
 await checkDetail(fed,[/Stand 08.12.2026/,/Federal Reserve Bank of New York/,/FRED DFF · HTTP 429/,/api\/market · HTTP 503/]);

 await context.setOffline(true);
 await reload();
 await market.click();
 await fed.locator('b').filter({hasText:'3,1%'}).waitFor();
 assert.match(await status.innerText(),/Offline · gespeicherte Werte/);
 await checkDetail(fed,[/3,1 %/,/Stand 08.12.2026/,/Federal Reserve Bank of New York/,/FRED DFF · HTTP 429/]);
 assert.equal(requests,4);

 mode='switch';
 await reload();
 await context.setOffline(false);
 await showOnline();
 assert.equal(requests,5);
 for(const cell of [mood,fng])assert.equal(await readValue(cell),'–');
 await checkDetail(fng,[/Kein gespeicherter Wert/,/Alternative.me/]);
 await context.setOffline(true);
 await reload();
 await showOffline();
 for(const cell of [mood,fng])assert.equal(await readValue(cell),'–');
 assert.equal(requests,5);
 console.log('Market cache · stale and matching offline values, foreign rows on reload, source switch and HTTP failure PASS');
}finally{await browser.close();}
