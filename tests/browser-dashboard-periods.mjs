import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850},hasTouch:true});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,persist}=await import('/src/model.js');
  const m=blankModel(),now=new Date(),last=new Date(now.getTime()-2*864e5).toISOString().slice(0,10);
  m.snapshots=[{id:'s1',date:'2025-01-01',total:1000},{id:'s2',date:last,total:1100},{id:'s3',date:now.toISOString().slice(0,10),total:1200}];
  for(const point of m.snapshots)point.valuationStatus='manual';
  persist(m);
 });
 await page.reload();
 const all=await page.locator('#miniChart [data-chart-points]').count();
 assert.equal(all,1);
 assert.equal(await page.locator('[data-mini-range]').count(),0);
 assert.equal(await page.locator('#miniChart [data-chart-points]').evaluate(el=>JSON.parse(el.dataset.chartPoints).length),3);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')).snapshots.length),3);
 await page.locator('#mobileNav [data-page="history"]').click();
 await page.locator('[data-range="all"]').click();
 assert.match(await page.locator('#historyRange').innerText(),/Vermögensspanne/);
 assert.equal(await page.locator('#historyRange .range-track i').evaluate(el=>el.style.left),'100%');
 const returns=page.getByRole('link',{name:'Rendite'});
 for(const width of [320,390,430,768,1440]){
  await page.setViewportSize({width,height:850});
  await returns.click();
  assert.equal(await returns.getAttribute('aria-current'),'page');
  assert.ok(await page.locator('#performanceDetails').evaluate(el=>el.open));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width);
  await page.getByRole('link',{name:'Verlauf',exact:true}).click();
  assert.equal(await returns.getAttribute('aria-current'),null);
  assert.equal(await page.locator('#performanceDetails').isVisible(),false);
 }
 await page.clock.setFixedTime(new Date('2026-11-29T12:00:00Z'));
 await page.evaluate(async()=>{
  const {blankModel,persist}=await import('/src/model.js');
  const m=blankModel();
  m.settings.autoRefresh=false;
  m.performanceFlowTrackingSince='2026-11-24';
  m.snapshots=[
   ['2026-10-01',123456700,'manual'],['2026-11-23',75,'partial'],
   ['2026-11-24',123456800,'manual'],['2026-11-26',123457900,'manual'],
   ['2026-11-28',123457870,'manual'],['2026-11-29',50,'partial']
  ].map(([date,total,valuationStatus])=>({id:date,date,total,valuationStatus}));
  m.externalCashFlows=[{id:'in',date:'2026-11-25',amountEUR:1000}];
  persist(m);
 });
 await page.reload();
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobileNav [data-page=history]').click();
 await page.locator('[data-range=week]').click();
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:850});
  await page.locator('[data-history-unit=eur]').click();
  assert.equal(await page.locator('#historyValueLabel').innerText(),'Gesamtvermögen am 29.11.2026');
  assert.equal(await page.locator('#historyGainLabel').innerText(),'Seit 23.11.2026');
  const link=page.locator('#historyChart .series-observation-link');
  assert.equal(await link.getAttribute('stroke-dasharray'),'4 4');
  assert.equal((await link.getAttribute('d')).split('M').length-1,4);
  assert.ok(await link.evaluate(el=>getComputedStyle(el).strokeDasharray!=='none'),'dashed observations at '+width);
  const ticks=await page.locator('#historyChart .chart-y-labels span').allTextContents();
  assert.ok(ticks.length>0&&ticks.every(label=>label.endsWith('€')),'currency suffix on chart at '+width);
  assert.match(await page.locator('#historyValueChange').innerText(),/25,00/);
  assert.match(await page.locator('#historyNetFlow').innerText(),/Wertänderung \(Geldflüsse offen\)/);
  assert.match(await page.locator('#historyRange').innerText(),/Tief.*Hoch/s);
  const stable=await page.locator('#historyValueLabel,#historyValueAmount,#historyGainLabel,#historyNetFlow,#historyRange').allTextContents();
  const navTop=(await page.locator('#mobileNav').boundingBox()).y;
  for(const unit of ['eur','percent']){
   await page.locator('[data-history-unit='+unit+']').tap();
   assert.ok(await page.locator('#historyValueMetric').evaluate(card=>{
    if(document.documentElement.scrollWidth>innerWidth)return false;
    return [...card.querySelectorAll('strong,button,small,.range-limits span')].filter(el=>el.getClientRects().length).every(el=>{
     const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
    });
   }),'contained values and buttons at '+width+' '+unit);
   assert.ok(await page.locator('#historyValueAmount').evaluate(el=>{
    const r=document.createRange();r.selectNodeContents(el);return new Set([...r.getClientRects()].map(box=>Math.round(box.y))).size===1;
   }),'main value fits on one line at '+width+' '+unit);
  }
  assert.deepEqual(await page.locator('#historyValueLabel,#historyValueAmount,#historyGainLabel,#historyNetFlow,#historyRange').allTextContents(),stable);
  assert.ok(Math.abs((await page.locator('#mobileNav').boundingBox()).y-navTop)<=1);
  assert.match(await page.locator('#historyValueChange').innerText(),/-33,33\s*%/);
  assert.equal(await page.locator('#historyChart .chart-plot').count(),1);
  assert.equal(await page.locator('#compareCapital').isVisible(),false);
  const trigger=page.locator('#historyInfoToggle'),popover=page.locator('#historyCardInfo');
  const hit=await trigger.boundingBox();assert.ok(hit.width>=44&&hit.height>=44);
  await trigger.tap();assert.ok(await popover.isVisible());
  const box=await popover.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);
  await trigger.tap();assert.equal(await popover.isVisible(),false);
  await trigger.tap();await page.locator('#historyValueAmount').tap();assert.equal(await popover.isVisible(),false);
  await page.locator('[data-range=all]').click();
  assert.ok(await page.locator('#historySecondary').isVisible());
  await page.locator('[data-range=week]').click();
 }
 console.log('Returns navigation across 320–1440px PASS');
 console.log('DASHBOARD PERIODS: real snapshot filtering and no persisted mutations PASS');
}finally{await browser.close();}
