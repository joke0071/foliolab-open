import {returnFromSection} from './browser-disclosures.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
const widths=[320,360,390,430,767,768,900,1024,1280,1440];
const assertActions=async(target,name,buttons,width,emptyBookings=false)=>{
 const mobile=width<=767;
 const book=name==='bookings';
 const group=target.locator(emptyBookings?'#bookingList .booking-start-card .action-group':book?'.booking-header-actions .action-group':'#'+name+'Page .action-group');
   const measured=await group.evaluate(el=>{
    const buttons=[...el.querySelectorAll('.responsive-action')];
    const rects=buttons.map(x=>x.getBoundingClientRect());
    const parent=el.closest('.toolbar,.panel-head-actions,.booking-header-actions,.booking-start-card').getBoundingClientRect();
    const labelVisible=buttons.map(x=>getComputedStyle(x.querySelector('.action-label')).display!=='none');
    return {
     labels:labelVisible,rects:rects.map(r=>({x:r.left,y:r.top,w:r.width,h:r.height})),
     labelsWithin:buttons.map((button,i)=>{const r=rects[i],label=button.querySelector('.action-label').getBoundingClientRect();return label.left>=r.left&&label.right<=r.right&&label.top>=r.top&&label.bottom<=r.bottom;}),
     within:rects.every(r=>r.left>=parent.left-1&&r.right<=parent.right+1),
     scroll:document.documentElement.scrollWidth,
     viewport:innerWidth,
     actualDisplay:getComputedStyle(el).display,
     nowrap:getComputedStyle(el).flexWrap==='nowrap'
    };
   }).catch(()=>null);
   assert.ok(measured,name+' action group absent at '+width);
   assert.equal(await group.locator('.responsive-action').count(),buttons.length);
   assert.ok(measured.within,name+' buttons exceed card at '+width+': '+JSON.stringify(measured));
   assert.ok(measured.scroll<=measured.viewport+1,name+' horizontal overflow at '+width+': '+JSON.stringify(measured));
   assert.ok(measured.rects.every(x=>Math.abs(x.y-measured.rects[0].y)<=1),name+' buttons wrapped at '+width);
   if(emptyBookings){
    assert.equal(await target.locator('.booking-header-actions').isVisible(),false);
    assert.equal(await target.locator('.booking-prompt').isVisible(),true);
    assert.equal(await target.locator('.booking-metrics').isVisible(),false);
    assert.deepEqual(await group.locator('.action-label').allInnerTexts(),['Buchung','CSV importieren']);
    assert.ok(measured.rects.every(r=>r.w>=44&&r.h>=44));
    assert.ok(measured.labelsWithin.every(Boolean));
    return;
   }
   if(book){
    const heading=await target.locator('.booking-scope').boundingBox(),pill=await group.boundingBox();
    assert.ok(heading.x+heading.width+4<=pill.x && heading.y<pill.y+pill.height && heading.y+heading.height>pill.y,'title and actions at '+width);
    const header=await target.locator('#mobileHeader').boundingBox();
    assert.ok(header.height>=100&&header.height<=145,'compact journal header at '+width);
    assert.equal(await target.locator('.booking-prompt').isVisible(),false);
    assert.equal(await target.locator('.booking-metrics').isVisible(),true);
    assert.equal(await group.locator('#openCSVImport svg').evaluate(svg=>getComputedStyle(svg).strokeWidth),'1.5px');
    assert.equal(await group.locator('#addBooking .booking-short-label').evaluate(label=>getComputedStyle(label).color),'rgb(255, 255, 255)');
    assert.match(await group.locator('#addBooking').evaluate(b=>getComputedStyle(b).backgroundImage),/linear-gradient/);
    assert.deepEqual(await group.locator('.booking-short-label').allTextContents(),['CSV','Buchung']);
    assert.ok(measured.rects.every(r=>r.w>=44&&r.h>=44));
    return;
   }
   const labelsVisible=!mobile||(name==='bookings'&&emptyBookings&&width<=720);
   assert.ok(measured.labels.every((x,i)=>x===(labelsVisible||(name==='bookings'&&i===0))),name+' labels do not match populated/empty breakpoint at '+width);
   assert.ok(measured.labelsWithin.every((within,i)=>!measured.labels[i]||within),name+' visible labels exceed their buttons at '+width+': '+JSON.stringify(measured));
   assert.equal(measured.nowrap,true,name+' action group wraps at '+width);
   const expectedLabels=name==='positions'
    ?['Anlage','Aktualisieren','Wallet']
    :['CSV importieren','Buchung'];
   assert.deepEqual(await group.locator('.action-label').allTextContents(),expectedLabels,name+' action labels');
   const description=await target.locator('#pageDescription').textContent();
   assert.ok(description?.length>35,name+' missing explanatory subtitle');
   for(const id of buttons){
    const button=target.locator('#'+id);
    assert.ok((await button.getAttribute('aria-label'))?.length>0,id+' lacks accessible label');
    assert.ok((await button.getAttribute('title'))?.length>0,id+' lacks title');
    assert.equal(await button.locator('.action-icon svg').count(),1,id+' lacks a real SVG icon');
    const stroke=await button.locator('.action-icon svg').evaluate(el=>parseFloat(getComputedStyle(el).strokeWidth));
    assert.ok(stroke>=2.1,id+' icon stroke too thin at '+width+': '+stroke);
   }
   // UI-A02 explicitly replaces the former38–41px visual contract with real
   //44px targets. Keep the compact square, wrapping and card-boundary gates.
   assert.ok(measured.rects.every(x=>x.w>=44&&x.h>=44),name+' below44px at '+width);
   assert.ok(measured.rects.every((x,i)=>measured.labels[i]?x.w>65:x.w===44&&x.h===44),name+' action size at '+width+': '+JSON.stringify(measured));
};
try{
 await page.goto('http://127.0.0.1:4173/');
 for(const width of widths){
  await page.setViewportSize({width,height:850});
  const nav=await page.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav';
  for(const [name,tab,buttons] of [
   ['positions','positions',['addWizard','refreshAll','addWallet']],
   ['bookings','bookings',['openCSVImport','addBooking']]
  ]){
   await page.locator(nav+' [data-page="'+tab+'"]').click();
   if(name==='positions'){
    const pill=page.locator('.position-start-pill');
    assert.deepEqual(await pill.locator('button:visible .action-label').allTextContents(),['Wallet']);
    for(const button of await pill.locator('button:visible').all()){
     const box=await button.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1);
    }
    for(const selector of ['#positionFilters','#positionFilterPanel','#refreshAll'])assert.equal(await page.locator(selector).isVisible(),false);
    assert.ok(await page.locator('#positionStartTitle').isVisible());
   }else await assertActions(page,name,buttons,width,true);
  }
  await page.locator(nav+' [data-page="dashboard"]').click();
  assert.ok(await page.locator('#overviewMode').isVisible());
  assert.equal(await page.locator('.allocation-units').isVisible(),false);
  assert.match(await page.locator('#miniChart').innerText(),/erste Anlage/);
  await page.locator(nav+' [data-page="positions"]').click();
  assert.equal(await page.locator('#positionsPage .action-group #resolveListings').count(),0,'Review action must not crowd the three primary actions');
  assert.equal(await page.locator('#positionsPage .position-review-action #resolveListings').count(),1);
  await page.locator(nav+' [data-page="history"]').click();
  assert.equal(await page.locator('#historyCoverage').isVisible(),false);
  assert.equal(await page.locator('[data-history-unit=eur]').isVisible(),false);
  assert.equal(await page.locator('#historyPage button[data-action="start-wizard"]:visible').count(),0);
  assert.equal(await page.locator('#historyPage #addWallet').count(),0,'History must not have a wallet action');
  assert.equal((await page.locator('#historyCalendarDisclosure > summary').textContent()).trim(),'','Calendar trigger must stay icon-only');
  assert.ok((await page.locator('#pageDescription').textContent())?.length>15,'History needs a descriptive subtitle');
  assert.equal(await page.locator('#historyPage .history-panel > .panel-head').count(),0,'History chart must not duplicate the page heading');
  assert.equal(await page.locator('#historyPage .history-panel[role="region"]').count(),1,'History chart needs an accessible region name');
  assert.equal((await page.locator('#addSnapshot .manual-snapshot-label').textContent()).trim(),'Stichtag hinzufügen','Desktop snapshot text must stay short');
  const calendarStroke=await page.locator('#historyCalendarDisclosure > summary svg').evaluate(el=>parseFloat(getComputedStyle(el).strokeWidth));
  assert.ok(calendarStroke>=2.1,'Calendar icon stroke should match the other actions');
  assert.equal(await page.locator('.history-controls #addSnapshot').count(),0,'Manual action must not dominate the chart toolbar');
  assert.equal(await page.locator('#snapshotManager').evaluate(el=>el.open),false,'Manual controls start closed');
  await page.locator('[data-section="snapshotManager"]').click();
  const manual=page.locator('#addSnapshot');assert.equal(await manual.isVisible(),true);
  assert.equal(await manual.getAttribute('aria-label'),'Stichtag hinzufügen');
  assert.ok(!(await manual.getAttribute('class')).includes('primary'),'Manual checkpoint is secondary');
  const size=await manual.evaluate(el=>({h:el.getBoundingClientRect().height,right:el.getBoundingClientRect().right,scroll:document.documentElement.scrollWidth}));
  assert.ok(size.h>=38&&size.right<=width+1&&size.scroll<=width+1,'Manual action remains usable at '+width);
  assert.equal(await page.locator('#historyCalendarDisclosure > summary').isVisible(),false,'Empty history has no date-selection action');
  await returnFromSection(page);
 }
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobileNav [data-page="dashboard"]').click();
 assert.equal((await page.locator('#pageDescription').textContent()).trim(),'','Dashboard does not need an action subtitle');
 await page.locator('#mobileNav [data-page="history"]').click();
 await page.locator('[data-section="performanceDetails"]').click();
 assert.equal(await page.locator('#historyPage #performanceDetails[open]').count(),1,'Renditeauswertung expands');
 assert.equal(await page.locator('#historyPage #snapshotManager[open]').count(),0,'Stichtage remains independently collapsed');
 assert.equal(await page.locator('#historyChart').isVisible(),false);
 await returnFromSection(page);
 await page.locator('[data-section="snapshotManager"]').click();
 assert.ok(await page.locator('#snapshotList').isVisible());
 assert.equal(await page.locator('#performanceDetails').isVisible(),false);
 await returnFromSection(page);
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 assert.equal(await page.locator('#wizardDialog').isVisible(),true,'Plus action must retain wizard');
 await page.keyboard.press('Escape');
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel(),provider=createProvider({name:'UI-Test'});m.providers.push(provider);
  const account=createAccount({name:'Testdepot',providerId:provider.id},m);m.accounts.push(account);
  m.positions.push(createPosition({name:'Test-ETF',kind:'etf',quantity:1,price:10,providerId:provider.id,accountId:account.id},m));
  persist(m);
 });
 await page.reload();
 await page.locator('#mobileNav [data-page="bookings"]').click();
 await page.locator('#openCSVImport').click();
 assert.equal(await page.locator('#editDialog').isVisible(),true,'CSV import must retain its form');
 const filledContext=await browser.newContext({viewport:{width:390,height:850}}),filled=await filledContext.newPage();
 try{
  await filled.goto('http://127.0.0.1:4173/');
  const ready=()=>filled.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await ready();
  const record=()=>filled.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
  const emptyBefore=await record();
  await filled.locator('#mobileNav [data-page="bookings"]').click();
  // Synthetic label typography stress; this is not a browser-zoom measurement.
  await filled.locator('#bookingList .booking-start-card .action-label').evaluateAll(labels=>{for(const label of labels)label.style.fontSize=parseFloat(getComputedStyle(label).fontSize)*2+'px';});
  for(const width of [320,390]){
   await filled.setViewportSize({width,height:850});
   const measured=await filled.locator('#bookingList .booking-start-card .action-group').evaluate(group=>{
    const box=group.getBoundingClientRect();
    return {viewport:innerWidth,scroll:document.documentElement.scrollWidth,groupWithin:box.left>=0&&box.right<=innerWidth+1,buttons:[...group.querySelectorAll('.responsive-action')].map(button=>{
     const r=button.getBoundingClientRect(),label=button.querySelector('.action-label'),l=label.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(label);
     return {width:r.width,height:r.height,labelWithin:l.left>=r.left-1&&l.right<=r.right+1&&l.top>=r.top-1&&l.bottom<=r.bottom+1,textWithin:[...range.getClientRects()].every(t=>t.left>=r.left-1&&t.right<=r.right+1&&t.top>=r.top-1&&t.bottom<=r.bottom+1),withinGroup:r.left>=box.left-1&&r.right<=box.right+1};
    })};
   });
   assert.ok(measured.scroll<=width+1&&measured.groupWithin,'2x empty-booking label font must not overflow at '+width+': '+JSON.stringify(measured));
   assert.ok(measured.buttons.every(button=>button.width>=44&&button.height>=44&&button.labelWithin&&button.textWithin&&button.withinGroup),'2x empty-booking labels and targets remain contained at '+width+': '+JSON.stringify(measured));
   assert.deepEqual(await record(),emptyBefore,'synthetic typography changes preserve the canonical empty record at '+width);
  }
  await filled.evaluate(async()=>{
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const model=blankModel();model.settings.autoRefresh=false;
   const provider=createProvider({id:'synthetic-provider',name:'SYNTHETIC responsive provider'});model.providers.push(provider);
   const account=createAccount({id:'synthetic-account',providerId:provider.id,name:'SYNTHETIC cash account',type:'checking'},model);model.accounts.push(account);
   const position=createPosition({id:'synthetic-cash',providerId:provider.id,accountId:account.id,name:'SYNTHETIC EUR cash',kind:'cash',quantity:100,price:1},model);model.positions.push(position);
   executeTransaction(model,{id:'synthetic-deposit',positionId:position.id,date:'2026-10-20',type:'deposit',quantity:25,unitPrice:1,notes:'SYNTHETIC responsive booking'});
   const storage=new PortfolioStorage();await storage.initialize();await storage.save(model);storage.close();
  });
  await filled.reload();await ready();
  const before=await record();assert.ok(before?.raw&&before?.revision,'filled fixture uses a canonical revisioned record');
  for(const width of widths){
   await filled.setViewportSize({width,height:850});
   const nav=await filled.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav';
   await filled.locator(nav+' [data-page="positions"]').click();
   await filled.locator(nav+' [data-page="bookings"]').click();
   assert.equal(await filled.locator('#bookingPanel').evaluate(el=>el.classList.contains('empty-ledger')),false,'populated booking ledger retains compact actions');
   assert.equal(await filled.locator('#bookingList [data-booking-id]').count(),1,'filled fixture displays its booking');
   assert.equal(await filled.locator('.booking-scope').innerText(),'1 Buchung · Alle');
   assert.deepEqual(await filled.locator('.booking-metrics dd').allInnerTexts(),['0,00 €','0,00 €']);
   await assertActions(filled,'bookings',['openCSVImport','addBooking'],width);
   assert.deepEqual(await record(),before,'filled navigation and breakpoint changes preserve exact canonical record/settings/revision at '+width);
  }
  await filled.evaluate(async()=>{
   const {blankModel}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();await storage.initialize();await storage.save(blankModel());storage.close();
  });
  await filled.reload();await ready();
  await filled.locator('#bookingList .booking-start-card').waitFor();
  assert.equal(await filled.locator('#bookingList [data-booking-id]').count(),0);
  assert.equal(await filled.locator('.booking-metrics').isVisible(),false);
  assert.ok(await filled.locator('.booking-prompt').isVisible());
  await assertActions(filled,'bookings',['openCSVImport','addBooking'],widths.at(-1),true);
 }finally{await filledContext.close();}
 console.log('RESPONSIVE ACTIONS: empty booking labels, populated mobile squares, one row desktop, icon accessibility, unchanged actions and canonical record, 320–1440px PASS');
}finally{
 await browser.close();
}
