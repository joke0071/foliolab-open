import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850},hasTouch:true});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,persist,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel(),now=new Date(),last=new Date(now.getTime()-2*864e5).toISOString().slice(0,10);
  m.settings.autoRefresh=false;
  m.providers.push(createProvider({id:'synthetic',name:'Synthetic period broker'}));
  m.accounts.push(createAccount({id:'account',providerId:'synthetic',name:'Synthetic depot',type:'securities'},m));
  m.positions.push(createPosition({id:'asset',kind:'etf',name:'Synthetic priced position',quantity:0,price:1200,providerId:'synthetic',accountId:'account'},m));
  executeTransaction(m,{type:'deliver_in',positionId:'asset',date:'2025-01-01',quantity:1,opening:{boundary:'start',marketValueEUR:'1000'}});
  m.priceHistories.asset={source:'CSV (selbst geprüft)',currency:'EUR',
   points:[['2025-01-01',1000],[last,1100],[now.toISOString().slice(0,10),1200]].map(([date,total])=>({date,total}))};
  persist(m);
 });
 await page.reload();
 const all=await page.locator('#miniChart [data-chart-points]').count();
 assert.equal(all,1);
 assert.equal(await page.locator('[data-mini-range]').count(),8);
 assert.equal(await page.locator('#miniChart [data-chart-points]').evaluate(el=>JSON.parse(el.dataset.chartPoints).length),3);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')).journalEntries.length),1);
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
  await page.getByRole('link',{name:'Tagesverlauf',exact:true}).click();
  assert.equal(await returns.getAttribute('aria-current'),null);
  assert.equal(await page.locator('#performanceDetails').isVisible(),false);
 }
 await page.clock.setFixedTime(new Date('2026-11-29T12:00:00Z'));
 const seedPeriod=fixture=>page.evaluate(async({prices,flows,gap})=>{
  const {blankModel,persist,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel();m.settings.autoRefresh=false;
  const [start,opening]=prices[0];
  m.providers.push(createProvider({id:'synthetic',name:'Synthetic portfolio'}));
  for(const [id,type] of [['depot','securities'],['bank','checking']])m.accounts.push(createAccount({id,providerId:'synthetic',name:id,type},m));
  m.positions.push(createPosition({id:'asset',kind:'etf',name:'Synthetic position',quantity:0,price:prices.at(-1)[1],providerId:'synthetic',accountId:'depot'},m));
  m.positions.push(createPosition({id:'cash',kind:'cash',name:'Synthetic cash',quantity:0,price:1,providerId:'synthetic',accountId:'bank'},m));
  executeTransaction(m,{type:'deliver_in',positionId:'asset',date:start,quantity:1,opening:{boundary:'start',marketValueEUR:String(opening)}});
  m.openingPositions.find(o=>o.positionId==='cash').asOf=start;
  for(const [type,date,quantity] of flows)executeTransaction(m,{type,positionId:'cash',date,quantity,unitPrice:1});
  if(gap)executeTransaction(m,{type:'deliver_in',positionId:'asset',date:'2026-11-27',quantity:1});
  m.priceHistories.asset={source:'CSV (selbst geprüft)',currency:'EUR',points:prices.map(([date,total])=>({date,total}))};
  persist(m);
 },fixture);
 await seedPeriod({
  prices:[['2026-10-01',123456700],['2026-11-23',123456700],['2026-11-24',123456800],
   ['2026-11-26',123457900],['2026-11-28',123457870],['2026-11-29',123457900]],
  flows:[['deposit','2026-11-25',1000]]
 });
 await page.reload();
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobileNav [data-page=history]').click();
 await page.locator('[data-range=week]').click();
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:850});
  await page.locator('[data-history-unit=eur]').click();
  assert.equal(await page.locator('#historyValueLabel').innerText(),'Gesamtvermögen am 29.11.2026');
  assert.equal(await page.locator('#historyGainLabel').innerText(),'Anlageergebnis seit 23.11.2026');
  await page.locator('#historyInfoToggle').tap();
  assert.match(await page.locator('#historyCardInfoBody').innerText(),/Startvermögen am 23\.11\.2026 betrug 123\.456\.700,00\s*€.+Nettozuflüsse \(\+1\.000,00\s*€\).+Anlageergebnis \(\+1\.200,00\s*€\)/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#historyChart .series-observation-link').count(),0);
  const ticks=await page.locator('#historyChart .chart-y-labels span').allTextContents();
  assert.ok(ticks.length>0&&ticks.every(label=>label.endsWith('€')),'currency suffix on chart at '+width);
  assert.match(await page.locator('#historyValueAmount').innerText(),/123[.]458[.]900/);
  assert.match(await page.locator('#historyNetFlow').innerText(),/1[.]000,00\s*€ Nettozufluss/);
  assert.match(await page.locator('#historyRange').innerText(),/Tief.*Hoch/s);
  const stable=page.locator('#historyValueLabel,#historyValueAmount,#historyNetFlow,#historyRange');
  const before=await stable.allTextContents();
  await page.evaluate(()=>scrollTo(0,0));
  await page.waitForFunction(()=>scrollY===0);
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
  assert.equal(await page.locator('#historyGainLabel').innerText(),'Seit 23.11.2026');
  assert.doesNotMatch(await page.locator('#historyCardInfoBody').textContent(),/Anlageergebnis/);
  assert.deepEqual(await stable.allTextContents(),before);
  await page.evaluate(()=>scrollTo(0,0));
  await page.waitForFunction(()=>scrollY===0);
  const [header,navigation]=await Promise.all([page.locator('#mobileHeader').boundingBox(),page.locator('#mobileNav').boundingBox()]);
  assert.ok(navigation.y>=header.y+header.height-1,'header and navigation do not overlap');
  assert.equal(await page.locator('#historyChart .chart-plot').count(),1);
  assert.equal(await page.locator('#compareCapital').isVisible(),false);
  const trigger=page.locator('#historyInfoToggle'),popover=page.locator('#historyCardInfo');
  const hit=await trigger.boundingBox();assert.ok(hit.width>=44&&hit.height>=44);
  await trigger.tap();assert.ok(await popover.isVisible());
  const box=await popover.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);
  await popover.getByRole('button',{name:'Verstanden'}).tap();assert.equal(await popover.isVisible(),false);
  await trigger.tap();await page.touchscreen.tap(2,2);assert.equal(await popover.isVisible(),false);
  await page.locator('[data-range=all]').click();
  assert.ok(await page.locator('#historySecondary').isVisible());
  await page.locator('[data-range=week]').click();
 }
 await page.locator('[data-history-unit=eur]').click();
 await page.locator('#chartPeriods .period-more>summary').click();
 await page.locator('#chartPeriods [data-open-history-calendar]').click();
 await page.locator('[data-calendar-day="2026-11-25"]').click();
 await page.locator('[data-calendar-day="2026-11-30"]').click();
 assert.equal(await page.locator('#historyGainLabel').innerText(),'Anlageergebnis seit 24.11.2026');
 assert.match(await page.locator('#historyNetFlow').innerText(),/1[.]000,00\s*€ Nettozufluss/);
 await page.locator('#compareCapital').check();
 assert.match(await page.locator('#historyChart path[stroke="#708c9a"]').getAttribute('d'),/ H120\.00 V/);
 await returns.click();
 assert.match(await page.locator('#performancePeriod').innerText(),/25\.11\.2026.+Schlusswerte: 24\.11\.2026.+29\.11\.2026.+Vortagsschluss.+vor dem gewählten Ende/);
 assert.match(await page.locator('#performanceBridge').innerText(),/24\.11\.2026.+Ergebnis .1\.100,00/);
 assert.match(await page.locator('#performanceInfo').innerText(),/im Zeitraum[\s\S]*TTWROR[\s\S]*offen[\s\S]*Modified Dietz/);
 assert.doesNotMatch(await page.locator('#performanceInfo').innerText(),/pro Jahr/);
 // #695: same closing wealth, but an unvalued second delivery leaves only the raw change.
 for(const gap of [false,true]){
  await seedPeriod({gap,prices:[['2026-11-23',10000],['2026-11-24',10000],['2026-11-26',10000],['2026-11-29',gap?5200:10400]],
   flows:[['deposit','2026-11-24',1200],['withdraw','2026-11-26',200]]});
  await page.goto('http://127.0.0.1:4173/');
  await page.locator('#mobileNav [data-page=history]').click();
  await page.locator('[data-range=week]').click();
  await page.locator('[data-history-unit=eur]').click();
  assert.match(await page.locator('#historyValueAmount').innerText(),/11\.400,00\s*€/);
  assert.equal(await page.locator('#historyGainLabel').innerText(),gap?'Seit 23.11.2026':'Anlageergebnis seit 23.11.2026');
  assert.match(await page.locator('#historyValueChange').innerText(),gap?/^\+1\.400,00\s*€$/:/^\+400,00\s*€$/);
  assert.match(await page.locator('#historyNetFlow').innerText(),gap?/^Wertänderung \(Geldflüsse offen\)$/:/^\+1\.000,00\s*€ Nettozufluss$/);
  assert.equal(await page.locator('#compareCapital').isVisible(),!gap);
  await page.locator('#historyInfoToggle').tap();
  const info=await page.locator('#historyCardInfoBody').innerText();
  if(gap)assert.doesNotMatch(info,/Anlageergebnis|[Zz]uflüsse|Abflüsse/);
  else assert.match(info,/10\.000,00\s*€.+Zuflüsse \(1\.200,00\s*€\) minus Abflüsse \(200,00\s*€\).+Nettozuflüsse \(\+1\.000,00\s*€\).+Anlageergebnis \(\+400,00\s*€\).+29\.11\.2026.+11\.400,00\s*€/);
  await page.keyboard.press('Escape');
 }
 await page.evaluate(async()=>{
  const {blankModel,persist,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel();m.settings.autoRefresh=false;
  m.providers.push(createProvider({id:'p',name:'Test'}));
  for(const [id,type,kind] of [['stock','securities','stock'],['cash','checking','cash']]){
   m.accounts.push(createAccount({id,providerId:'p',name:id,type},m));
   m.positions.push(createPosition({id,name:id,kind,providerId:'p',accountId:id,quantity:id==='cash'?1000:0,price:id==='cash'?1:120},m));
  }
  const trade={positionId:'stock',cashPositionId:'cash'};
  executeTransaction(m,{...trade,type:'buy',date:'2025-01-01',quantity:10,unitPrice:100});
  executeTransaction(m,{...trade,type:'sell',date:'2026-01-02',quantity:4,unitPrice:130});
  m.openingPositions.forEach(o=>o.asOf='2025-01-01');
  m.priceHistories.stock={source:'CSV (selbst geprüft)',currency:'EUR',
   points:[{date:'2025-01-01',total:100},{date:'2026-01-01',total:110}]};
  persist(m);
 });
 await page.goto('http://127.0.0.1:4173/');
 await page.locator('#providerOverview .provider-accordion>summary').first().click();
 const stock=page.locator('#positionList [data-position-id="stock"] .holding-expand');
 await page.locator('#providerOverview .asset-jump[data-position-id="stock"]').click();
 // Native details dispatches toggle after click. allTextContents takes an immediate snapshot.
 await stock.locator('.position-results dd').nth(2).waitFor({state:'visible'});
 assert.deepEqual((await stock.locator('.position-results dd').allTextContents()).map(t=>t.replace(/\s/g,'')),['120,00€','120,00€','100,00€']);
 await page.locator('#mobileNav [data-page=history]').click();
 await page.locator('[data-range=all]').click();
 await returns.click();
 assert.match(await page.locator('#performanceInfo').innerText(),/IZF · ACT\/365[\s\S]*10,00\s*% pro Jahr/);
 console.log('Returns navigation across 320–1440px PASS');
 console.log('DASHBOARD PERIODS: real journal and price filtering and no persisted mutations PASS');
}finally{await browser.close();}
