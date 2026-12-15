import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try {
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
   const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const m=blankModel(),provider=createProvider({name:'Broker Audit'});m.providers.push(provider);
   const dep=createAccount({name:'Wertpapierdepot',type:'securities',providerId:provider.id},m);
   const bank=createAccount({name:'Cash Konto',type:'checking',providerId:provider.id},m);m.accounts.push(dep,bank);
   for(const [kind,name,quantity,price,acc] of [
     ['etf','World ETF',1,100,dep],['cash','Guthaben',600,1,bank],['crypto','Bitcoin',1,50,dep]
   ])m.positions.push(createPosition({kind,name,quantity,price,providerId:provider.id,accountId:acc.id},m));
   const etf=m.positions.find(position=>position.kind==='etf');
   const cash=m.positions.find(position=>position.kind==='cash');
   executeTransaction(m,{type:'buy',date:'2026-10-17',positionId:etf.id,cashPositionId:cash.id,
     quantity:1,unitPrice:100,feeEUR:0,taxEUR:0});
   const bitcoin=m.positions.find(position=>position.kind==='crypto');
   for(const opening of m.openingPositions)opening.asOf='2026-10-17';
   for(const [position,values] of [[etf,[175,175,175,175,100]],[bitcoin,[50,50,50,50,50]]])
    m.priceHistories[position.id]={source:'CSV (selbst geprüft)',currency:'EUR',
     points:values.map((total,i)=>({date:'2026-10-'+(17+i),total}))};
   persist(m);
 });
 await page.reload();
 for(const width of [320,390,430,768,1024,1440]){
   await page.setViewportSize({width,height:850});
   const nav=await page.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav';
   for(const [tab,selector] of [
    ['bookings','#mobileContext .booking-summary'],
    ['more','#morePage .panel-head-actions']
   ]){
     await page.locator(nav+' [data-page="'+tab+'"]').click();
     const result=await page.locator(selector).evaluate(el=>{
       const title=el.querySelector('.panel-title, :scope.booking-summary > div:first-child').getBoundingClientRect();
       const group=el.matches('.booking-summary')?el.querySelector('.panel-actions'):el.parentElement.querySelector('#accountCommands');
       const actions=group.getBoundingClientRect();
       const parent=el.parentElement.getBoundingClientRect();
       const buttons=[...(el.matches('.booking-summary')?el:group).querySelectorAll('.btn')].map(x=>x.getBoundingClientRect());
       const footer=group.id!=='accountCommands'||(actions.top>=el.parentElement.querySelector('#providerSettings').getBoundingClientRect().bottom-1&&
        buttons.length===3&&buttons.every(r=>r.width>=44&&r.height>=(innerWidth<=720?48:44)));
       const overlap=title.left<actions.right&&title.right>actions.left&&title.top<actions.bottom&&title.bottom>actions.top;
       return {overlap,footer,within:buttons.every(x=>x.left>=parent.left-1&&x.right<=parent.right+1),width:innerWidth,scroll:document.documentElement.scrollWidth};
     });
     assert.equal(result.footer,true,tab+' account commands must follow the provider list at '+width);
     assert.equal(result.overlap,false,tab+' title/button collision at '+width+' px');
     assert.equal(result.within,true,tab+' button escapes section at '+width+' px');
     assert.ok(result.scroll<=width+1,tab+' horizontal overflow at '+width+' px');
   }
   await page.locator(nav+' [data-page="history"]').click();
   const compact=await page.locator('#historyPage .history-controls').evaluate(el=>{
     const parent=el.closest('.panel').getBoundingClientRect();
     const items=[...el.querySelectorAll('#chartPeriods button,#chartPeriods summary,.history-calendar-popover>summary')].map(x=>x.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
     return {within:items.length>0&&items.every(x=>x.left>=parent.left-1&&x.right<=parent.right+1),scroll:document.documentElement.scrollWidth};
   });
   assert.equal(compact.within,true,'compact history controls escape card at '+width+' px');
   assert.ok(compact.scroll<=width+1,'history horizontal overflow at '+width+' px');
   const more=page.locator('#chartPeriods .period-more>summary');
   if(await more.isVisible()){
    await more.click();
    const expanded=await page.locator('#historyOptionsPanel[open]').evaluate((el,wide)=>{
     const bounds=el.getBoundingClientRect();
     const targets=[...el.querySelectorAll(wide?'select':'.period-more-list button')].map(button=>button.getBoundingClientRect());
     return {
      within:bounds.left>=0&&bounds.right<=innerWidth&&targets.length>0&&targets.every(rect=>rect.width>=44&&rect.height>=44&&rect.left>=bounds.left&&rect.right<=bounds.right),
      scroll:document.documentElement.scrollWidth
     };
    },width>=721);
    assert.equal(expanded.within,true,'expanded history controls stay inside the dialog at '+width+' px');
    assert.ok(expanded.scroll<=width+1,'expanded history controls have no page overflow at '+width+' px');
    await page.keyboard.press('Escape');
    assert.ok(await more.evaluate(el=>el===document.activeElement));
   }
   assert.equal(await page.locator('#snapshotManager').count(),0);
   await page.locator(nav+' [data-page="dashboard"]').click();
   assert.equal(await page.locator('.hero,#summaryStats').count(),0);
   assert.match(await page.locator('#dashboardValueLabel').innerText(),/Gesamtvermögen/);
   assert.match(await page.locator('#dashboardChangeHint').innerText(),/inkl. Geldflüsse · keine Rendite/);
   assert.match(await page.locator('#dashboardChange').innerText(),/-.*150,00/);
   assert.ok(await page.locator('#miniChart .chart-y-labels').isVisible());
   const axis=await page.locator('#miniChart .chart-y-labels span').allTextContents();
   assert.deepEqual(axis.map(value=>value.replace(/\s/g,' ')),['930,00 €','817,50 €','705,00 €'],'EUR axis labels retain both cents and the currency suffix');
 }
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobileNav [data-page="history"]').click();
 assert.match(await page.locator('#pageTitle').innerText(),/Verlauf/);
 await page.locator('#chartPeriods .period-more>summary').click();
 await page.locator('#chartPeriods [data-open-history-calendar]').click();
 assert.ok(await page.locator('#historyCalendarGrid [data-calendar-day="2026-10-18"]').count());
 await page.locator('#historyCalendarGrid [data-calendar-day="2026-10-18"]').click();
 await page.locator('#historyCalendarGrid [data-calendar-day="2026-10-21"]').click();
 assert.equal(await page.locator('#historyCalendarDisclosure').getAttribute('open'),null);
 await page.locator('#chartPeriods .period-more>summary').click();
 await page.locator('#chartPeriods [data-open-history-calendar]').click();
 assert.equal(await page.locator('#historyCalendarDisclosure').getAttribute('open'),'');
 assert.equal(await page.locator('#historyCalendarGrid [data-calendar-day="2026-10-20"]').getAttribute('aria-pressed'),'true');
 await page.locator('#historyCalendarReset').click();
 assert.equal(await page.locator('#chartPeriods [data-range="all"]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#snapshotManager').count(),0);
 assert.equal(await page.locator('#historyChart [data-chart-points]').count(),1);
 await page.locator('#mobileNav [data-page="dashboard"]').click();
 const accordion=page.locator('#providerOverview details').first();
 assert.equal(await accordion.getAttribute('open'),null);
 await accordion.locator(':scope > summary').click();
 assert.ok(await accordion.getAttribute('open')!==null);
 assert.match(await accordion.innerText(),/Wertpapierdepot/);
 assert.match(await accordion.innerText(),/World ETF/);
 await page.locator('#miniChart .chart-plot').focus();
 await page.keyboard.press('ArrowLeft');
 assert.ok(await page.locator('#miniChart .chart-tooltip').isVisible());
 assert.match(await page.locator('#miniChart .chart-tooltip').innerText(),/900,00/);
 console.log('DASHBOARD UI responsive actions 320–1440px, history calendar, chart, KPIs and provider drilldowns PASS');
}finally{
 await browser.close();
}
