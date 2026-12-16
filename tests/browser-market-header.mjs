import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {legacyContext} from './legacy-browser-fixture.mjs';
import {indicators} from '../src/market-indicators.js';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await legacyContext(browser,{viewport:{width:390,height:820},hasTouch:true});
const page=await context.newPage();let requests=0;
const base=process.env.UI_BASE||'http://127.0.0.1:4173';
const market=page.locator('[data-overview-mode=market]'),depot=page.locator('[data-overview-mode=depot]');
const wordmark=page.locator('.mobile-brand>span');
const visibleBrand=page.locator('.mobile-brand>span:visible,.sidebar .logo>span:visible');
const cells=page.locator('.market-cell'),sheet=page.locator('#marketSheet');
const now=Date.now(),at=new Date(now).toISOString();
let failBtc=false;
await page.route('**/api/market',route=>{
 requests++;
 const values=[23.45,26.5,3.63,121,4026,104300,31];
 const rows=indicators.map(({id,primary:[provider,series]},i)=>({
  id,provider,series,value:values[i],observed:at.slice(0,10),fetched:at,expires:now+3600000,
  range:{low:id==='gold'?1157:id==='btc'?43028:0,high:id==='btc'?987654:values[i]*2,lowDate:'2025-11-29',highDate:'2026-10-01',from:'2025-11-29'}
 }));
 Object.assign(rows[0],{value:66,classification:'Optimistisch',momentum:.042,volatility:.118,range:{low:0,high:100}});
 rows[2]={id:'fed',provider:'fred',series:'DFF',state:'unavailable',retryAfter:now+3600000,upstreamNote:'FRED DFF · HTTP 503'};
 if(failBtc)rows[5]={id:'btc',provider:'coingecko',series:'bitcoin:USD:daily',state:'unavailable',retryAfter:Date.now()+120000};
 return route.fulfill({json:{version:1,rows}});
});
try{
 await page.goto(base);await depot.waitFor();assert.equal(requests,0);
 assert.ok(!(await page.evaluate(()=>indexedDB.databases())).some(db=>db.name==='foliolab-market'));
 assert.equal(await page.locator('.allocation-units').isVisible(),false);
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel(),provider=createProvider({name:'Testanbieter'});m.providers.push(provider);
  const account=createAccount({providerId:provider.id,name:'Testkonto'},m);m.accounts.push(account);
  m.settings.autoRefresh=false;
  for(const [kind,count] of [['etf',4],['crypto',11],['cash',3]]){
   for(let i=0;i<count;i++){
    const position=createPosition({providerId:provider.id,accountId:account.id,name:kind+' '+i,kind,quantity:0,price:1},m);
    m.positions.push(position);
    if(kind==='cash')executeTransaction(m,{type:'deposit',positionId:position.id,date:'2026-11-07',quantity:5,unitPrice:1});
    else{
     executeTransaction(m,{type:'deliver_in',positionId:position.id,date:'2026-11-07',quantity:5,opening:{boundary:'start',marketValueEUR:'5'}});
     m.priceHistories[position.id]={source:'CSV (selbst geprüft)',currency:'EUR',points:[{date:'2026-11-07',total:1},{date:'2026-11-29',total:2}]};
    }
   }
  }
  persist(m);
 });
 await page.reload();await page.locator('[data-allocation-unit=percent]').tap();assert.equal(requests,0);
 for(const colorScheme of ['light','dark'])for(const width of [320,360,390,412,430,768,899,900,960,1024,1280,1440]){
  await page.emulateMedia({colorScheme});
  await page.setViewportSize({width,height:820});
  const go=tab=>page.locator('[data-page="'+tab+'"]:visible').tap();
  await go('positions');
  const legend=page.locator('.position-legend button');
  assert.deepEqual(await legend.allTextContents(),['4 ETF','11 Krypto','3 Guthaben']);
  const boxes=await legend.evaluateAll(buttons=>buttons.map(b=>({y:b.offsetTop,height:b.offsetHeight,background:getComputedStyle(b).backgroundColor})));
  assert.ok(boxes.every(box=>box.y===boxes[0].y&&box.height>=44&&box.background==='rgba(0, 0, 0, 0)'));
  const filter=legend.filter({hasText:'11 Krypto'});
  await filter.tap();
  assert.equal(await filter.getAttribute('aria-pressed'),'true');
  assert.equal(await filter.evaluate(b=>getComputedStyle(b).textDecorationLine),'none');
  assert.equal(await filter.evaluate(b=>getComputedStyle(b).fontWeight),'700');
  assert.equal(await page.locator('#positionList .position-entry').count(),11);
  await filter.tap();assert.equal(await page.locator('#positionList .position-entry').count(),18);
  await go('dashboard');
  const firstDate=page.locator('#miniChart .chart-x-labels span').first();
  for(const unit of ['eur','percent']){
   await page.locator('[data-allocation-unit='+unit+']').tap();
   assert.equal(await firstDate.textContent(),'07.11.2026');
  }
  const modes=await page.locator('#overviewMode').boundingBox(),units=await page.locator('.allocation-units').boundingBox();
  const subtitle=await page.locator('#dashboardEntry p').boundingBox();
  assert.ok(Math.abs(modes.x-units.x)<1&&units.y>=modes.y+modes.height&&units.y>=subtitle.y+subtitle.height);
  const logo=await wordmark.boundingBox();
  if(width<=720)assert.ok(logo && logo.x+logo.width<=modes.x && logo.y<=modes.y+modes.height,JSON.stringify({logo,modes,width}));
  assert.equal(await visibleBrand.count(),1);
  await market.tap();assert.equal(await visibleBrand.count(),1);await page.waitForFunction(()=>document.querySelectorAll('.market-cell b')[5]?.textContent==='104,3k');
  assert.equal(await cells.count(),7);assert.equal(await page.locator('.allocation-units').isVisible(),false);
  if(process.env.MATERIAL_SCREENSHOTS)await page.screenshot({path:process.env.MATERIAL_SCREENSHOTS+'/quotes-'+colorScheme+'-'+width+'.png',animations:'disabled'});
  assert.equal(await cells.nth(5).locator('small').first().textContent(),'987,7k');
  const layout=await page.locator('#marketGrid').evaluate(grid=>{
   const rect=grid.getBoundingClientRect(),tile=grid.firstElementChild;
   return {x:rect.x,width:rect.width,gap:getComputedStyle(grid).columnGap,radius:getComputedStyle(tile).borderRadius,
    rail:tile.querySelector('.market-rail').offsetWidth,
    sizes:['.market-label','b','small'].map(sel=>getComputedStyle(tile.querySelector(sel)).fontSize)};
  });
  assert.equal(layout.rail,12);
  if(width<900){
   assert.equal(layout.gap,'normal');
   assert.deepEqual(layout.sizes,['11px','13px',width>=360?'11px':'10px']);
   if(width<=720)assert.deepEqual([layout.x,layout.width],[6,width-12]);
  }else{
   assert.equal(layout.radius,'16px');
   assert.ok(parseFloat(layout.gap)>=5&&parseFloat(layout.gap)<=12);
   assert.deepEqual(layout.sizes,['13px','16px','12px']);
  }
  const dimensions=await cells.evaluateAll(nodes=>nodes.map(el=>{
   const r=el.getBoundingClientRect(),n=el.querySelector('b');
   return {x:r.left,right:r.right,w:r.width,h:r.height,tab:getComputedStyle(n).fontVariantNumeric,
    inside:[...el.querySelectorAll('.market-label span,b,small')].every(child=>{const text=document.createRange();text.selectNodeContents(child);const box=text.getBoundingClientRect();return !box.width||(box.left>=r.left-.5&&box.right<=r.right+.5);})};
  }));
  assert.ok(dimensions.every(r=>Math.abs(r.w-dimensions[0].w)<.1));
  assert.ok(dimensions.every(r=>r.x>=0&&r.right<=width+.1&&r.w>=44&&r.h>=44&&r.inside&&r.tab.includes('tabular-nums')),width+' '+JSON.stringify(dimensions));
  assert.deepEqual(await cells.locator('small:last-child').allTextContents(),['0','0','','0','1.157','43.028','0']);
  for(const [i,low] of [[4,'1.157'],[5,'43.028']]){
   assert.ok((await cells.nth(i).getAttribute('aria-description')).startsWith('Tief '+low+' · Hoch '));
  }
  assert.equal(await cells.nth(2).getAttribute('aria-description'),null);
  const bounds=await cells.evaluateAll(nodes=>nodes.map(cell=>{
   const rail=cell.querySelector('.market-rail').getBoundingClientRect();
   const low=cell.lastElementChild.getBoundingClientRect();
   return {gap:low.top-rail.bottom,left:low.left,right:low.right};
  }));
  assert.ok(bounds.every((r,i)=>r.gap>=5&&(!i||r.left-bounds[i-1].right>=4)),JSON.stringify(bounds));
  if(width>=360)assert.ok(dimensions.every(r=>r.w>=48));
  const rails=await cells.locator('.market-rail').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().top));
  assert.ok(rails.every(y=>Math.abs(y-rails[0])<1),'aligned even without bounds');
  assert.equal(await page.locator('#marketGrid').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.equal(await page.locator('#marketPanel').getByText('Alternative.me',{exact:false}).count(),0);
  const signal=page.locator('#marketInfoToggle'),popup=page.locator('#marketInfo');
  assert.equal(await signal.getAttribute('aria-label'),'Marktklima: Ausgewogen');
  const hit=await signal.boundingBox(),dot=await signal.locator('.climate-dot').boundingBox();
  assert.ok(hit.width>=36&&hit.height>=36&&dot.width>=10&&dot.width<=12);
  const heading=await page.locator('#marketHeading').boundingBox();
  assert.ok(Math.abs(heading.y+heading.height/2-dot.y-dot.height/2)<=1,'dot centred on heading at '+width);
  await signal.tap();
  const divider=popup.locator('hr');
  assert.equal(await divider.evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
  assert.ok(await divider.evaluate(el=>el.previousElementSibling.matches('.climate-legend')&&el.nextElementSibling.matches('.climate-help')));
  assert.match(await popup.innerText(),/Punkt.*Tief und Hoch/);
  const popupBox=await popup.boundingBox();assert.ok(popupBox.x>=0&&popupBox.x+popupBox.width<=width+1);
  assert.equal(await page.locator('#climateSentiment').innerText(),'48,5');
  assert.equal(await page.locator('#climateMacro').innerText(),'–');
  const colors=await popup.locator('.climate-legend li').evaluateAll(items=>items.map(item=>getComputedStyle(item,'::before').backgroundColor));
  assert.deepEqual(colors,['rgb(84, 124, 165)','rgb(82, 132, 116)','rgb(213, 121, 24)','rgb(198, 56, 53)']);
  assert.equal(await signal.locator('.climate-dot').evaluate(el=>getComputedStyle(el).backgroundColor),colors[1]);
  assert.equal(await popup.locator('.climate-dot').evaluate(el=>getComputedStyle(el).backgroundColor),colors[1]);
  const legendFits=await popup.locator('.climate-legend').evaluate(legend=>{
   const bounds=legend.getBoundingClientRect();
   return [...legend.children].every(item=>{const box=item.getBoundingClientRect();return box.width>0&&box.left>=bounds.left&&box.right<=bounds.right+1;});
  });
  assert.ok(legendFits,'legend remains within the dialog at '+width);
  assert.match(await popup.innerText(),/Reine Daten-Einordnung, keine Anlageberatung/);
  await popup.getByRole('button',{name:'Verstanden'}).tap();assert.equal(await popup.isVisible(),false);
  await cells.nth(2).tap();assert.match(await sheet.innerText(),/FRED DFF · HTTP 503/);
  await sheet.getByRole('button',{name:'Verstanden'}).tap();
  await cells.last().tap();assert.ok(await sheet.getByRole('link',{name:/Alternative.me/}).isVisible());
  await sheet.getByRole('button',{name:'Verstanden'}).tap();
  await cells.first().tap();
  const moodText=await sheet.innerText();
  for(const expected of [/US-Aktienstimmung/,/Optimistisch/,/\+4,2\s*%/,/11,8\s*%/,/504 Handelstage/,/FRED SP500/])assert.match(moodText,expected);
  await sheet.getByRole('button',{name:'Verstanden'}).tap();
  const target=cells.nth(5);await target.tap();assert.ok(await sheet.isVisible());
  assert.match(await sheet.innerText(),/52 Wochen/);let r=await sheet.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=width+.1);
  await sheet.getByRole('button',{name:'Verstanden'}).tap();assert.equal(await sheet.isVisible(),false);
  await target.tap();await page.touchscreen.tap(2,2);assert.equal(await sheet.isVisible(),false);
  await target.tap();await page.keyboard.press('Escape');assert.equal(await sheet.isVisible(),false);
  await depot.tap();assert.equal(await visibleBrand.count(),1);assert.equal(await signal.isVisible(),false);assert.ok(await page.locator('[data-allocation-unit=percent]').isVisible());
  assert.equal(await page.locator('[data-allocation-unit=percent]').getAttribute('aria-pressed'),'true');
 }
 assert.equal(requests,1);
 await page.setViewportSize({width:320,height:820});await market.tap();
 await page.evaluate(()=>document.documentElement.style.fontSize='200%');
 const grid=page.locator('#marketGrid');
 await page.waitForFunction(()=>document.getElementById('marketGrid').hasAttribute('data-more-right'));
 await grid.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
 await page.waitForFunction(()=>!document.getElementById('marketGrid').hasAttribute('data-more-right'));
 await cells.last().tap();assert.match(await sheet.innerText(),/Krypto Fear & Greed/);
 await page.locator('#marketSheetClose').tap();
 await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
 await depot.tap();
 await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('foliolab-market');q.onsuccess=()=>resolve(q.result);q.onerror=reject;});
  await new Promise(resolve=>{const tx=db.transaction('indicators','readwrite'),store=tx.objectStore('indicators'),r=store.get('btc');r.onsuccess=()=>store.put({...r.result,expires:0});tx.oncomplete=resolve;});db.close();
 });
 failBtc=true;await page.reload();await depot.waitFor();assert.equal(requests,1);
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/market')),market.tap()]);
 await page.waitForFunction(()=>document.getElementById('marketStatus').textContent.includes('BTC')&&document.querySelectorAll('.market-cell b')[5]?.textContent==='104,3k');
 assert.equal(await cells.nth(5).locator('b').textContent(),'104,3k');assert.equal(requests,2);
 await context.setOffline(true);await depot.tap();await market.tap();
 assert.equal(await cells.nth(5).locator('b').textContent(),'104,3k');assert.match(await page.locator('#marketStatus').innerText(),/Offline/);assert.equal(requests,2);
 for(const tab of ['history','positions','bookings','more']){
  await page.locator('#mobileNav [data-page='+tab+']').tap();
  assert.equal(await market.isVisible(),false);assert.equal(await wordmark.isVisible(),true);
 }
 await page.locator('#mobileNav [data-page=dashboard]').tap();assert.ok(await wordmark.isVisible());
 console.log('Position legend and market header 320–1440 light/dark · seven targets, no clipping, units, detail touch, no cold requests, IndexedDB and partial/offline fallback PASS');
}finally{await browser.close();}
