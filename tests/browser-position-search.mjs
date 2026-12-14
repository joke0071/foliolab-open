import {openPositionFilters} from './browser-disclosures.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel(),provider=createProvider({name:'Test Provider'});m.providers.push(provider);
  const account=createAccount({name:'Test Depot',providerId:provider.id},m);m.accounts.push(account);
  for(const [name,price,symbol] of [['Global ETF',400,'GLO'],['Other ETF',100,'OTH']])
   m.positions.push(createPosition({name,price,symbol,kind:'etf',quantity:1,providerId:provider.id,accountId:account.id},m));
  m.positions.push(createPosition({name:'Guthaben',price:1,kind:'cash',quantity:25,providerId:provider.id,accountId:account.id},m));
  persist(m);
 });
 await page.reload();
 await page.locator('#mobileNav [data-page="positions"]').click();
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:800});
  assert.equal(await page.locator('#positionSearch').isVisible(),false);
  const firstRow=await page.locator('#positionList .holding-row').first().boundingBox();
  const navTop=(await page.locator('#mobileNav').boundingBox()).y;
  assert.ok(firstRow.y<Math.min(800,navTop),'First holding starts above bottom navigation at '+width);
  const widths=await page.locator('.position-count-bar i').evaluateAll(segments=>segments.map(el=>el.getBoundingClientRect().width));
  assert.equal(widths.length,2);assert.ok(Math.abs(widths[0]-2*widths[1])<1,'two ETFs and one cash position');
  const cash=page.locator('#mobileContext [data-kind=cash]');
  await cash.click();assert.equal(await cash.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#positionList .holding-row').count(),1);
  await cash.click();assert.equal(await page.locator('#positionList .holding-row').count(),3);
  for(const tab of ['history','more']){
   await page.locator('#mobileNav [data-page='+tab+']').click();
   const nav=page.locator('#sectionNav');
   await nav.evaluate(el=>{el.scrollLeft=0});
   await page.waitForFunction(()=>{const n=document.getElementById('sectionNav');return n.dataset.scrollFade?.split(' ').includes('end')===(n.scrollWidth-n.clientWidth>1);});
   await nav.evaluate(el=>{el.scrollLeft=el.scrollWidth});
   await page.waitForFunction(()=>!document.getElementById('sectionNav').dataset.scrollFade?.split(' ').includes('end'));
  }
  await page.locator('#mobileNav [data-page=positions]').click();
 }
 await openPositionFilters(page);await page.locator('#positionSearch').fill('global');
 assert.equal(await page.locator('#positionList .holding-row').count(),1);
 assert.match(await page.locator('#positionList .holding-name').first().innerText(),/Global/);
 await page.locator('#positionSearch').fill('');
 await page.locator('#positionSort').selectOption('name');
 assert.deepEqual(await page.locator('#positionList .holding-name').allTextContents(),['Global ETF','Guthaben','Other ETF']);
 await page.locator('#mobileNav [data-page="bookings"]').click();
 await page.locator('#addBooking').click();
 assert.equal(await page.locator('#editDialog').isVisible(),true);
 await page.locator('#cancelDialog').click();
 console.log('POSITION SEARCH / BOOKING EMPTY: filter, sort and header booking action PASS');
}finally{await browser.close();}
