import {manageList} from './browser-management-mode.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:390,height:850}});
try{
 const record=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,snapshot}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel(),pr=createProvider({name:'Sample Broker'});m.providers.push(pr);
  const a=createAccount({name:'Sample Depot',providerId:pr.id},m);m.accounts.push(a);
  const p=createPosition({name:'Synthetic ETF',kind:'etf',symbol:'SYN',isin:'IE0000000001',quantityExact:'0',price:22,accountId:a.id,providerId:pr.id},m);
  p.quoteSource='EODHD';p.quoteAsOf='2026-10-21';p.updatedAt='2026-10-15T10:00:00Z';
  m.positions.push(p);
  executeTransaction(m,{type:'deliver_in',positionId:p.id,date:'2026-10-15',quantity:'0.123456789',unitPrice:22});
  const today=new Date().toISOString().slice(0,10);
  const previous=new Date(Date.now()-864e5).toISOString().slice(0,10);
  snapshot(m,previous,'Alter Portfolio-Wert',{manualTotalEUR:'100.50'});
  snapshot(m,today,'Startnotiz');
  const store=new PortfolioStorage();
  await store.initialize();try{await store.save(m);}finally{store.close();}
 });
 await page.reload();await page.locator('#mobileNav [data-page="positions"]').click();
 const entry=page.locator('.position-entry').first();
 const summary=await entry.locator('.holding-note').innerText();
 assert.match(summary,/Sample Broker · Sample Depot · 21\.10\.2026/);assert.doesNotMatch(summary,/EODHD/);
 assert.doesNotMatch(summary,/15\.10/,'Do not print edit date as another quote date');
 assert.equal(await entry.locator('.holding-facts').isVisible(),false);
 await manageList(page,'positions');
 await entry.locator('summary').click();
 assert.equal(await entry.locator('.holding-facts').isVisible(),true);
 const details=await entry.locator('.holding-facts').innerText();
 assert.match(details,/0,123456789/);
 assert.match(details,/IE0000000001/);
 assert.match(details,/Position zuletzt geändert/);assert.match(details,/EODHD/);
 for(const width of [320,390,430,768,1024,1280,1440]){
  await page.setViewportSize({width,height:850});
  const nav=await page.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav';
  await page.locator(nav+' [data-page="positions"]').click();
  await manageList(page,'positions');
  if(!await entry.locator('.holding-expand').evaluate(el=>el.open))await entry.locator('summary').click();
  assert.equal(await entry.locator('.holding-facts').isVisible(),true,'Managed position facts remain reachable at '+width);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=1,'Holding details overflow at '+width+': '+overflow);
 }
 await page.setViewportSize({width:390,height:850});
 await page.locator('#mobileNav [data-page="history"]').click();
 const journalBefore=JSON.parse((await record()).raw).journalEntries;
 assert.equal(await page.locator('#snapshotManager,#snapshotList').count(),0);
 assert.equal(await page.locator('#historyChart [data-chart-points]').count(),0,'old totals are not price evidence');
 await page.locator('#mobileNav [data-page="positions"]').click();
 await manageList(page,'positions');const remaining=page.locator('.position-entry').first();
 assert.equal(await remaining.locator('[data-action="edit-position"]').count(),1);
 assert.equal(await remaining.locator('[data-action="delete-position"]').count(),0,'no permanent destructive row icon');
 await remaining.locator('[data-action="edit-position"]').click();assert.ok(await page.locator('#deletePosition').isVisible(),'the existing permitted individual delete remains reachable through its editor');
 const removalBefore=await record();
 await page.locator('#deletePosition').click();
 await page.locator('#positionRemovalItems').waitFor();
 assert.ok(await page.locator('#saveDialog').isEnabled());
 assert.match(await page.locator('#dialogFields').innerText(),/1 zugehörige Buchung/);
 await page.keyboard.press('Escape');await page.locator('#editDialog').waitFor({state:'hidden'});
 assert.deepEqual(await record(),removalBefore,'Cancelling the removal preview preserves the exact record');
 await page.evaluate(async()=>{
  const {createPosition}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage(),m=await store.initialize(),p=m.positions[0];
  m.positions.push(createPosition({id:'unreferenced-delete',name:'Synthetic unreferenced',kind:'etf',quantity:1,price:10,accountId:p.accountId,providerId:p.providerId},m));
  try{await store.save(m);}finally{store.close();}
 });
 await page.reload();await page.locator('#mobileNav [data-page="positions"]').click();await manageList(page,'positions');
 await page.locator('[data-action="edit-position"][data-id="unreferenced-delete"]').click();await page.locator('#deletePosition').click();
 await page.locator('#positionRemovalItems').waitFor();await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});
 const finalModel=JSON.parse((await record()).raw);
 assert.equal(finalModel.positions.length,1);assert.equal(finalModel.positions.some(p=>p.id==='unreferenced-delete'),false);
 assert.deepEqual(finalModel.journalEntries,journalBefore,'Deleting an unrelated position preserves the journal');
 // The position-list facts are a separate renderer from provider details.
 // Exercise the real canonical missing-price default in this view as well.
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const m=blankModel();m.settings.autoRefresh=false;
  m.providers.push(createProvider({id:'p',name:'Synthetic quote facts'}));
  m.accounts.push(createAccount({id:'a',providerId:'p',name:'Synthetic depot',type:'securities'},m));
  for(const props of [
   {id:'missing-quote',name:'Missing quote'},
   {id:'zero-quote',name:'Recorded zero',price:0,quoteSource:'Manuell'},
   {id:'unknown-source',name:'Positive quote',price:123.45},
   {id:'exact-quote',name:'Exact quote',price:123.45,priceExact:'123.4567890123456789',quoteSource:'EODHD'}
  ])m.positions.push(createPosition({...props,providerId:'p',accountId:'a',kind:'etf',symbol:'SYN',quantity:1},m));
  const store=new PortfolioStorage();
  await store.initialize();try{await store.save(m);}finally{store.close();}
 });
 await page.reload();await page.locator('#mobileNav [data-page="positions"]').click();
 const beforeFacts=await record();
 await manageList(page,'positions');
 const quoteCases=[
  ['missing-quote','Nicht verfügbar','Unbekannt'],
  ['zero-quote','0 EUR','Manuell'],
  ['unknown-source','123,45 EUR','Unbekannt'],
  ['exact-quote','123,4567890123456789 EUR','EODHD']
 ];
 for(const [id,price,source] of quoteCases){
  const row=page.locator('.position-entry[data-position-id="'+id+'"]');
  await row.locator('summary').click();
  const fact=label=>row.locator('.holding-facts>div').filter({has:page.getByText(label,{exact:true})}).locator('dd');
  assert.equal(await fact('Kurs je Einheit').innerText(),price,id+' honest quote with original exact precision');
  assert.equal(await fact('Kursquelle').innerText(),source,id+' recorded source only');
 }
 for(const width of [320,390,430,768,1024,1280,1440]){
  await page.setViewportSize({width,height:850});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'quote facts overflow '+width);
  if(width===320)await page.screenshot({path:'artifacts/gates/position-facts-320.png',fullPage:true});
 }
 assert.deepEqual(await record(),beforeFacts,'fact disclosure and viewport changes preserve exact IndexedDB record/settings/revision');
 console.log('POSITION DETAILS: one quote date, full precision, honest missing/zero/unknown-source facts, exact IndexedDB preservation and seven widths PASS');
}finally{await browser.close();}
