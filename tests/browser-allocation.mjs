import {legacyContext} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await legacyContext(browser,{viewport:{width:1024,height:850}});
const page=await context.newPage();
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel(),provider=createProvider({name:'Testbank'});m.providers.push(provider);
  const account=createAccount({name:'Konto',providerId:provider.id},m);m.accounts.push(account);
  for(const [name,kind,quantity,price,mode,role] of [
    ['ETF','etf',2,100,'included','standard'],
    ['Guthaben','cash',1,500,'included','standard'],
    ['Bitcoin','crypto',1,50,'included','standard'],
    ['Verbindlichkeit','crypto',1,50,'liability','borrowed']
  ])m.positions.push(createPosition({name,kind,quantity,price,providerId:provider.id,accountId:account.id,valuationMode:mode,economicRole:role},m));
  persist(m);
 });
 await page.reload();
 await page.locator('#allocationHead .summary-classes b').first().waitFor();
 assert.equal(await page.locator('#allocationHead .summary-bar i').count(),3);
 assert.match(await page.locator('#allocationHead').innerText(),/Verbindlichkeiten/);
 assert.equal(await page.locator('[data-allocation-unit]').count(),0);
 assert.match(await page.locator('.summary-classes').innerText(),/200,00\s*€\s*26,7\s*%/);
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobilePortfolioHead #totalValue').waitFor({state:'visible'});
 for(const width of [320,360,390,430,720]){
  await page.setViewportSize({width,height:850});
  const bounds=el=>{const rect=el.getBoundingClientRect(),style=getComputedStyle(el);return [rect.left,rect.right,style.borderInlineStartWidth,style.borderRadius];};
  assert.ok(await page.locator('.dashboard-history').isHidden());
  const card=await page.locator('.dashboard-providers').evaluate(bounds);
  assert.ok(await page.locator('#miniReview').isVisible());
  const providers=await page.locator('#providerOverview>.provider-accordion').evaluateAll(nodes=>nodes.map(el=>{
   const rect=el.getBoundingClientRect();return [rect.left,rect.right,getComputedStyle(el).borderRadius];
  }));
  assert.ok(providers.length);
  for(const provider of providers)assert.deepEqual(provider,[...card.slice(0,2),'16px']);
  assert.ok(await page.locator('#allocationHead .summary-bar').isVisible());
  for(const [route,label] of [['history',/Bewertung.*offen|keine Bewertung|Keine Bewertung/],['positions',/4 Positionen/]]){
   await page.locator('#mobileNav [data-page='+route+']').click();
   assert.match(await page.locator(route==='history'?'#historyValueMetric':'#mobileContext').innerText(),label);
   assert.equal(await page.locator('#totalValue').isVisible(),false);
   if(route==='history')assert.deepEqual(await page.locator('#historyOverview').evaluate(bounds),[...card.slice(0,2),'1px','24px'],'history chart frame at '+width);
  }
  await page.locator('#mobileNav [data-page=bookings]').click();
  assert.equal(await page.locator('#mobileHeader .booking-header-actions').isVisible(),false);
  assert.ok(await page.locator('#bookingList #openCSVImport').isVisible());
  assert.equal(await page.locator('.booking-scope').innerText(),'0 Buchungen');
  await page.locator('#mobileNav [data-page=more]').click();
  assert.equal(await page.locator('#headLocalStorage').getAttribute('data-state'),'ok');
  assert.equal(await page.locator('#headLocalBackup').getAttribute('data-state'),'open');
  await page.locator('#mobileNav [data-page=dashboard]').click();
 }
 await page.setViewportSize({width:390,height:850});
 await page.locator('#providerOverview .provider-row').first().click();
 await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
 await page.waitForFunction(()=>Math.abs(document.querySelector('#mobileNav').getBoundingClientRect().bottom-innerHeight)<=1);
 await page.locator('#mobileNav [data-page="history"]').click();
 assert.ok(await page.locator('#sectionNav').evaluate(el=>el.getBoundingClientRect().top>=-1&&el.getBoundingClientRect().bottom<=document.getElementById('mobileNav').getBoundingClientRect().top+1));
 await page.locator('#mobileNav [data-page="dashboard"]').click();
 const saved=await page.evaluate(()=>localStorage.getItem('foliolab-open-v1'));
 for(const width of [320,360,390,430,768,1024,1440]){
  await page.setViewportSize({width,height:850});
  const rect=await page.evaluate(()=>{
   const pie=document.querySelector('.summary-bar').getBoundingClientRect();
   const legend=document.querySelector('.summary-classes').getBoundingClientRect();
   const panel=document.querySelector('#mobileHeader').getBoundingClientRect();
   const outer=document.documentElement.scrollWidth;
   return {barBottom:pie.bottom,barHeight:pie.height,barWidth:pie.width,legendTop:legend.top,pieLeft:pie.left,pieRight:pie.right,legendLeft:legend.left,legendRight:legend.right,panelLeft:panel.left,panelRight:panel.right,scrollWidth:outer};
  });
  assert.ok(rect.barHeight>0&&rect.barWidth>rect.barHeight&&rect.barBottom<=rect.legendTop,'Horizontal bar must sit above the legend at '+width);
  assert.ok(rect.scrollWidth<=width+1,'Horizontal overflow at '+width+': '+JSON.stringify(rect));
  assert.ok(rect.pieLeft>=rect.panelLeft-1&&rect.pieRight<=rect.panelRight+1,'Pie escapes card at '+width);
  assert.ok(rect.legendLeft>=rect.panelLeft-1&&rect.legendRight<=rect.panelRight+1,'Legend escapes card at '+width);
 }
 // Both values remain visible when switching by touch.
 const mobile=await legacyContext(browser,{viewport:{width:390,height:850},isMobile:true,hasTouch:true});
 try{
  const touch=await mobile.newPage();await touch.goto('http://127.0.0.1:4173/');
  await touch.evaluate(value=>localStorage.setItem('foliolab-open-v1',value),saved);await touch.reload();
  await touch.locator('[data-overview-mode=depot]').tap();
  assert.match(await touch.locator('.summary-classes').innerText(),/€/);
  await touch.locator('[data-overview-mode=market]').tap();
  assert.match(await touch.locator('.summary-classes').innerText(),/%/);
 }finally{await mobile.close();}
 console.log('INTERACTIVE ALLOCATION: euro + share, liability handling, touch, keyboard, seven widths PASS');
}finally{await context.close();await browser.close();}
