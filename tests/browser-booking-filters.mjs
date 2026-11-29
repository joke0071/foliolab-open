import {manageList} from './browser-management-mode.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
const listFrame=async selector=>page.locator(selector).first().evaluate(el=>{
 const css=getComputedStyle(el),box=el.getBoundingClientRect();
 return [css.borderTopWidth,css.borderTopStyle,css.borderTopColor,css.borderRadius,css.paddingInlineStart,box.left,box.width];
});
const expectMatchingLists=async(filled=false)=>{
 await page.locator('#mobileNav [data-page="positions"]').click();
 assert.equal(await page.locator('#positionListHead h3').count(),0);
 assert.equal((await listFrame('#positionPanel'))[0],'0px','position controls are unframed');
 assert.equal(await page.locator('#positionList .list-frame').count(),filled?1:0);
 const frame=filled?await listFrame('#positionList .list-frame'):null;
 if(filled)assert.ok(parseFloat(frame[0])>0&&frame[1]==='solid','the asset class has one outline');
 await page.locator('#mobileNav [data-page="bookings"]').click();
 assert.equal(await page.locator('#sectionNav [aria-current]').innerText(),'Buchungen');
 assert.equal(await page.locator('#bookingListHead h2').isVisible(),false);
 assert.equal((await listFrame('#bookingPanel'))[0],'0px','booking controls are unframed');
 if(filled){
  assert.equal(await page.locator('#summaryMonth').inputValue(),'');
  assert.equal(await page.locator('#mobileHeader select').count(),0);
  assert.equal(await page.locator('.booking-scope').innerText(),'Alle Buchungen · 2 Einträge');
  assert.match(await page.locator('.trade-title').innerText(),/Netto investiert.*2026/);
  assert.match(await page.locator('.trade-title strong').innerText(),/6,00/);
  assert.match(await page.locator('.monthly-net svg').getAttribute('aria-label'),/Sep 2026 .*4,00/);
  await page.locator('#summaryMonth').selectOption('2026-10');
  assert.equal(await page.locator('.monthly-net').count(),0);
  assert.equal(await page.locator('.booking-scope').innerText(),'Oktober 2026 · 1 Buchung');
  assert.match(await page.locator('.booking-distribution').getAttribute('aria-label'),/15.10.2026–21.10.2026 · 1 Buchung/);
  assert.match(await page.locator('.trade-title strong').innerText(),/10,00/);
  await page.locator('#summaryMonth').selectOption('');
 }
 assert.equal(await page.locator('#bookingList .list-frame').count(),filled?2:0);
 if(filled){
  assert.deepEqual(await page.locator('#bookingList .list-section>h3').allTextContents(),['Oktober 2026','September 2026']);
  assert.deepEqual(await listFrame('#bookingList .list-frame'),frame,'groups share outline, radius, padding and width');
 }
};
try{
 await page.clock.setFixedTime(new Date('2026-10-21T12:00:00Z'));
 await page.goto('http://127.0.0.1:4173/');
 await expectMatchingLists();
 assert.equal(await page.locator('.booking-start-actions #addBooking').count(),1);
 assert.equal(await page.locator('.booking-start-actions #openCSVImport').count(),1);
 assert.equal(await page.locator('#bookingsPage #openCSVImport').count(),0);
 assert.equal(await page.locator('#mobileHeader').isVisible(),true);
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel(),p=createProvider({name:'Synthetic Bank'});m.providers.push(p);
  const a=createAccount({name:'Depot',providerId:p.id},m);m.accounts.push(a);
  const position=createPosition({providerId:p.id,accountId:a.id,name:'Synthetic Equity',kind:'stock',symbol:'SYN',quantity:10,price:2},m);m.positions.push(position);
  m.bookings=[
   {id:'one',positionId:position.id,positionName:position.name,type:'buy',date:'2026-10-20',quantity:5,amountEUR:10,notes:'Brokerausführung'},
   {id:'two',positionId:position.id,positionName:position.name,type:'sell',date:'2026-09-19',quantity:2,amountEUR:4,notes:'Verkauf'}
  ];
  persist(m);
 });
 await page.reload();await expectMatchingLists(true);
 for(const width of [320,390,720,1024]){
  await page.setViewportSize({width,height:850});
  await page.locator('.monthly-net').waitFor({state:'visible'});
  assert.ok(await page.locator('.trade-summary').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
 await page.setViewportSize({width:390,height:850});
 await page.clock.setFixedTime(new Date('2026-11-01T12:00:00Z'));
 await page.reload();
 await page.locator('#mobileNav [data-page="bookings"]').click();
 await page.locator('#summaryMonth').selectOption('');
 assert.match(await page.locator('.trade-summary').innerText(),/Netto je Monat/);
 assert.equal(await page.locator('#bookingList .history-row').count(),2);
 await page.locator('#bookingFilterType').selectOption('buy');
 assert.equal(await page.locator('#bookingList .history-row').count(),1);
 assert.equal(await page.locator('#bookingList .booking-meta').evaluate(el=>el.open),false);
 await manageList(page,'bookings');await page.locator('#bookingList .booking-meta>summary').click();
 assert.match(await page.locator('#bookingList').innerText(),/Brokerausführung/);
 await page.locator('#bookingSearch').fill('nomatch');
 assert.match(await page.locator('#bookingList').innerText(),/Keine Buchungen/);
 assert.equal(await page.locator('.booking-scope').innerText(),'Alle Buchungen · 0 Einträge');
 assert.equal(await page.locator('.booking-bins rect').count(),0);
 await page.locator('#bookingFilterType').selectOption('');
 await page.locator('#bookingSearch').fill('');
 assert.equal(await page.locator('#bookingList .history-row').count(),2);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')).bookings.length),2);
 console.log('BOOKING FILTERS: type and full text with zero portfolio writes PASS');
}finally{await browser.close();}
