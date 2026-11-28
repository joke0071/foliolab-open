import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,persist}=await import('/src/model.js');
  const m=blankModel(),now=new Date(),last=new Date(now.getTime()-2*864e5).toISOString().slice(0,10);
  m.snapshots=[{id:'s1',date:'2025-01-01',total:1000},{id:'s2',date:last,total:1100},{id:'s3',date:now.toISOString().slice(0,10),total:1200}];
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
 const returns=page.getByRole('link',{name:'Rendite & Geldflüsse'});
 for(const width of [320,390,430,768,1440]){
  await page.setViewportSize({width,height:850});
  await returns.click();
  assert.equal(await returns.getAttribute('aria-current'),'page');
  assert.ok(await page.locator('#performanceDetails').evaluate(el=>el.open));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width);
  await page.getByRole('link',{name:'Vermögensverlauf',exact:true}).click();
  assert.equal(await returns.getAttribute('aria-current'),null);
  assert.equal(await page.locator('#performanceDetails').isVisible(),false);
 }
 console.log('Returns navigation across 320–1440px PASS');
 console.log('DASHBOARD PERIODS: real snapshot filtering and no persisted mutations PASS');
}finally{await browser.close();}
