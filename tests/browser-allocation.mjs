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
 assert.equal(await page.locator('#donut .allocation-segment').count(),3);
 assert.equal(await page.locator('#allocationLegend button[data-allocation-index]').count(),3);
 assert.match(await page.locator('#allocationLegend').innerText(),/Verbindlichkeiten/);
 assert.match(await page.locator('#donutShare').innerText(),/Nettovermögen/);
 const selection=page.locator('#allocationLegend button[data-allocation-key="etf"]');
 await selection.click();
 assert.match(await page.locator('#donutLabel').innerText(),/ETF/);
 assert.match(await page.locator('#donutShare').innerText(),/26,7\s*%/);
 assert.equal(await selection.getAttribute('aria-pressed'),'true');
 await selection.click();
 assert.match(await page.locator('#donutLabel').innerText(),/Portfolio/);
 // Select sector with keyboard and move focus to adjacent sector.
 const sector=page.locator('#donut .allocation-segment[data-allocation-key="etf"]');
 await sector.focus();await page.keyboard.press('Enter');
 assert.equal(await sector.getAttribute('aria-pressed'),'true');
 await page.keyboard.press('ArrowRight');
 assert.equal(await page.locator('#donutLabel').innerText(),'Krypto');
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#donutLabel').innerText(),'Portfolio');
 const widths=await page.locator('#donut rect[data-allocation-key]').evaluateAll(parts=>parts.map(p=>Number(p.getAttribute('width'))));
 assert.ok(Math.abs(widths.reduce((a,b)=>a+b,0)-100)<1e-8);
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobilePortfolioHead #totalValue').waitFor({state:'visible'});
 for(const width of [320,360,390,430,720]){
  await page.setViewportSize({width,height:850});
  const bounds=el=>{const rect=el.getBoundingClientRect(),style=getComputedStyle(el);return [rect.left,rect.right,style.borderInlineStartWidth,style.borderRadius];};
  const card=await page.locator('.dashboard-providers').evaluate(bounds);
  assert.deepEqual(await page.locator('.dashboard-history').evaluate(bounds),card,'overview chart frame at '+width);
  assert.ok(await page.locator('#allocationHead .summary-bar').isVisible());
  for(const [route,label] of [['history',/Kein Stichtag im Zeitraum/],['positions',/4 Positionen/]]){
   await page.locator('#mobileNav [data-page='+route+']').click();
   assert.match(await page.locator(route==='history'?'#historyValueMetric':'#mobileContext').innerText(),label);
   assert.equal(await page.locator('#totalValue').isVisible(),false);
   if(route==='history')assert.deepEqual(await page.locator('#historyOverview').evaluate(bounds),card,'history chart frame at '+width);
  }
  await page.locator('#mobileNav [data-page=bookings]').click();
  assert.ok(await page.locator('#mobileHeader .booking-book').isVisible());
  assert.match(await page.locator('#mobileContext').innerText(),/Erste Buchung hinzufügen/);
  await page.locator('#mobileNav [data-page=more]').click();
  assert.match(await page.locator('.mobile-status-actions').innerText(),/Speicher/);
  assert.match(await page.locator('.mobile-status-actions').innerText(),/Drive/);
  await page.locator('#mobileNav [data-page=dashboard]').click();
 }
 await page.setViewportSize({width:390,height:850});
 await page.evaluate(()=>window.scrollTo({top:500,behavior:'instant'}));
 await page.waitForFunction(()=>Math.abs(document.querySelector('#mobileNav').getBoundingClientRect().top)<=1&&document.querySelector('#mobilePortfolioHead').getBoundingClientRect().bottom<=1);
 await page.locator('#mobileNav [data-page="history"]').click();
 assert.ok(await page.locator('#sectionNav').evaluate(el=>el.getBoundingClientRect().top>=document.getElementById('mobileNav').getBoundingClientRect().bottom-1));
 await page.locator('#mobileNav [data-page="dashboard"]').click();
 const saved=await page.evaluate(()=>localStorage.getItem('foliolab-open-v1'));
 for(const width of [320,360,390,430,768,1024,1440]){
  await page.setViewportSize({width,height:850});
  const rect=await page.evaluate(()=>{
   const mobile=innerWidth<=720;const pie=document.querySelector(mobile?'.summary-bar':'#donut svg').getBoundingClientRect();
   const legend=document.querySelector(mobile?'.summary-classes':'#allocationLegend').getBoundingClientRect();
   const panel=(mobile?document.querySelector('#mobileHeader'):document.querySelector('#donut').closest('.panel')).getBoundingClientRect();
   const outer=document.documentElement.scrollWidth;
   return {barBottom:pie.bottom,barHeight:pie.height,barWidth:pie.width,legendTop:legend.top,pieLeft:pie.left,pieRight:pie.right,legendLeft:legend.left,legendRight:legend.right,panelLeft:panel.left,panelRight:panel.right,scrollWidth:outer};
  });
  assert.ok(rect.barHeight>0&&rect.barWidth>rect.barHeight&&rect.barBottom<=rect.legendTop,'Horizontal bar must sit above the legend at '+width);
  assert.ok(rect.scrollWidth<=width+1,'Horizontal overflow at '+width+': '+JSON.stringify(rect));
  assert.ok(rect.pieLeft>=rect.panelLeft-1&&rect.pieRight<=rect.panelRight+1,'Pie escapes card at '+width);
  assert.ok(rect.legendLeft>=rect.panelLeft-1&&rect.legendRight<=rect.panelRight+1,'Legend escapes card at '+width);
 }
 // Mobile touch should pin selection without depending on hover.
 const mobile=await legacyContext(browser,{viewport:{width:390,height:850},isMobile:true,hasTouch:true});
 try{
  const touch=await mobile.newPage();await touch.goto('http://127.0.0.1:4173/');
  await touch.evaluate(value=>localStorage.setItem('foliolab-open-v1',value),saved);await touch.reload();
  await touch.locator('[data-allocation-unit=eur]').tap();
  assert.match(await touch.locator('.summary-classes').innerText(),/€/);
  await touch.locator('[data-allocation-unit=percent]').tap();
  assert.match(await touch.locator('.summary-classes').innerText(),/%/);
 }finally{await mobile.close();}
 console.log('INTERACTIVE ALLOCATION: euro + share, liability handling, touch, keyboard, seven widths PASS');
}finally{await context.close();await browser.close();}
