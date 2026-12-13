import {scanPageAccessibility} from './browser-page-accessibility.mjs';
import assert from 'node:assert/strict';import {chromium,firefox,webkit} from 'playwright';import {annualFixture} from './annual-overview-fixture.mjs';import {readFile,mkdir} from 'node:fs/promises';import {createRequire} from 'node:module';
import {annualAttributionFixture} from './annual-attribution-fixture.mjs';
import {annualSourceCoverageFixture} from './annual-source-coverage-fixture.mjs';
import {backup,createPosition,safeImport} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {bookedAnnualOverview} from '../src/booking-insights.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {readBookingCSV} from '../src/booking-csv.js';
const origin=new URL(process.env.ANNUAL_BASE||'http://127.0.0.1:4173').origin;
const require=createRequire(import.meta.url),axe=await readFile(require.resolve('axe-core/axe.min.js'),'utf8');
for(const engine of (process.env.ANNUAL_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true}),context=await browser.newContext(),page=await context.newPage();
 try{
  await page.addInitScript({content:axe});await openStorageOrigin(page);const {model,custody}=annualFixture();
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},model);
  await page.goto(origin+'/');
  const state=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}}),before=await state();
  for(const width of [320,390,430,768,1440]){
   await page.setViewportSize({width,height:900});await page.locator((width<720?'#mobileNav':'#sidebarNav')+' [data-page="bookings"]').click();await page.locator('[data-section="bookingIncomeDetails"]').click();
   await page.locator('#incomeYear').selectOption('2025');await page.locator('#incomeAccount').selectOption(custody.id);
   assert.match(await page.locator('#bookingIncome').innerText(),/-7,00\s*€/);assert.match(await page.locator('#incomeRecords summary').first().innerText(),/\(2\)/);
   await page.locator('#incomeRecords').evaluate(el=>el.open=true);await page.locator('#incomeRecords .annual-record summary').first().click();assert.match(await page.locator('#incomeRecords').innerText(),/Kaufbeleg SYN-TRADE/);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await mkdir('artifacts/gates/annual',{recursive:true});await page.screenshot({path:'artifacts/gates/annual/'+engine+'-'+width+'-layout.png'});
   const overflow=await page.locator('#bookingIncome').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,children:[...el.querySelectorAll('*')].filter(x=>x.getBoundingClientRect().right>el.getBoundingClientRect().right+1||x.scrollWidth>x.clientWidth+1).slice(0,10).map(x=>({tag:x.tagName,id:x.id,cls:x.className,width:x.getBoundingClientRect().width,client:x.clientWidth,scroll:x.scrollWidth,display:getComputedStyle(x).display,text:x.textContent.slice(0,70)}))}));
   assert.ok(overflow.scroll<=overflow.width+1,engine+' width '+width+': '+JSON.stringify(overflow));
   assert.deepEqual((await page.evaluate(scanPageAccessibility,'#bookingIncome')).map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),[]);
   await mkdir('artifacts/gates/annual',{recursive:true});await page.screenshot({path:'artifacts/gates/annual/'+engine+'-'+width+'.png'});
   await page.locator('[data-action="reset-income-filters"]').click();assert.equal(await page.locator('#incomeYear').inputValue(),'');assert.equal(await page.locator('#incomeAccount').inputValue(),'');assert.match(await page.locator('#bookingIncome').innerText(),/15,00/);
  }
  assert.deepEqual(await state(),before,'filters/details must not change revision or financial data');
  // Recompute from a real decrypted complete backup, including API-key opt-in.
  const result=await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const {backup,safeImport}=await import('/src/model.js');const {bookedAnnualOverview}=await import('/src/booking-insights.js');const {createCompleteBackup,unpackCompleteBackup}=await import('/src/complete-backup.js');const {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup}=await import('/src/backup-vault.js');const s=new PortfolioStorage(),m=await s.initialize();s.close();await configureBackupPassword('synthetic-annual-password','synthetic-annual-password');const encrypted=await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(JSON.parse(backup(m)),{settings:{...m.settings,alphaVantageKey:'SYNTHETIC_ANNUAL_KEY'},drive:{}})));const decoded=unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(JSON.parse(encrypted),'synthetic-annual-password')));return {same:JSON.stringify(bookedAnnualOverview(safeImport(decoded.data)))===JSON.stringify(bookedAnnualOverview(m)),key:decoded.configuration.settings.alphaVantageKey,leaked:JSON.stringify(bookedAnnualOverview(m)).includes('SYNTHETIC_ANNUAL_KEY')};});
  assert.equal(result.same,true);assert.equal(result.key,'SYNTHETIC_ANNUAL_KEY');assert.equal(result.leaked,false);
  console.log('ANNUAL '+engine+': year/account/detail/reset/5 widths/Axe/zero writes/encrypted restore PASS');
  await checkAttribution(browser,engine);
  await checkOpenBalance(browser,engine);
  await checkSourceCoverage(browser,engine);
 }finally{await context.close();await browser.close();}
}

async function checkSourceCoverage(browser,engine){
 const model=safeImport(JSON.parse(backup(annualSourceCoverageFixture())));
 const context=await browser.newContext(),page=await context.newPage();
 try{
  await openStorageOrigin(page);
  await page.evaluate(async data=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   await storage.initialize();await storage.save(data);storage.close();
  },model);
  const state=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const before=await state(),account=model.csvSourceState.links[0].accountId;
  await page.goto(origin+'/?page=bookings#bookingIncomeDetails');
  await page.locator('#incomeAccount').selectOption(account);
  await page.locator('#incomeYear').selectOption('2024');
  const coverage=page.locator('#annualSourceCoverage');
  await coverage.locator(':scope > summary').press('Enter');
  assert.match(await coverage.innerText(),/2024-12-15 bis 2025-09-30/);
  assert.match(await coverage.innerText(),/Bestätigte CSV-Exportzeiträume \(1\)/);
  await coverage.locator('.annual-record > summary').press('Enter');
  assert.ok((await coverage.innerText()).includes(model.csvSourceState.links[0].view));
  await page.setViewportSize({width:320,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('#incomeYear').selectOption('2026');
  assert.equal(await coverage.count(),0);
  await page.locator('#incomeYear').selectOption('2025');
  assert.equal(await coverage.count(),1);
  await page.locator('#incomeAccount').selectOption(model.accounts.find(a=>a.id!==account).id);
  assert.equal(await coverage.count(),0);
  await page.reload();
  await page.locator('#incomeYear').selectOption('2024');
  await page.locator('#incomeAccount').selectOption(account);
  assert.equal(await coverage.count(),1);
  assert.deepEqual(await state(),before);
  console.log('ANNUAL '+engine+': explicit CSV source periods, year/account filters, narrow layout, reload and zero writes PASS');
 }finally{await context.close();}
}

async function checkAttribution(browser,engine){
 const context=await browser.newContext(),page=await context.newPage();
 try{
  const {model,depot}=annualAttributionFixture();
  const restored=safeImport(JSON.parse(backup(model)));
  await page.addInitScript({content:axe});
  await openStorageOrigin(page);
  await page.evaluate(async data=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   await storage.initialize();await storage.save(data);storage.close();
  },restored);
  const saved=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const baseline=await saved();
  for(const [width,zoom,offline] of [[320,1,false],[1440,1,false],[800,2,true]]){
   await page.setViewportSize({width,height:900});
   await context.setOffline(offline);
   await page.goto(origin+'/?page=bookings#bookingIncomeDetails');
   await page.evaluate(scale=>{document.documentElement.style.zoom=String(scale);},zoom);
   await page.locator('#incomeYear').selectOption('2025');
   await page.locator('#incomeAccount').selectOption(depot.id);
   const detail=page.locator('#annualAttribution'),summary=detail.locator(':scope > summary');
   await summary.press('Enter');
   for(const [metric,value] of [
    ['Restkostenbasis','140,00'],['Realisiertes FIFO-Ergebnis nach Handelskosten','50,00'],
    ['Unrealisiert zu Jahresbeginn','20,00'],['Unrealisiert zu Jahresende','20,00'],
    ['Veränderung unrealisiert','0,00'],['Jahresergebnis aus Vermögen und Flüssen','50,00'],
   ]){
    const row=detail.getByText(metric,{exact:true}).locator('..');
    assert.equal(await row.isVisible(),true,metric);
    assert.ok((await row.locator('dd').innerText()).startsWith(value),metric);
   }
   await detail.locator('#annualFifoRecords > summary').press('Enter');
   await detail.getByText(/2025-03-01 · Verkauf/).press('Enter');
   assert.equal(await detail.getByText('year-sale',{exact:true}).first().isVisible(),true);
   const positions=detail.locator('#annualPositions');
   await positions.locator(':scope > summary').press('Enter');
   await positions.locator('details > summary').press('Enter');
   const opening=positions.getByLabel('Anfangsbasis laut Bericht (EUR)'),closing=positions.getByLabel('Endbasis laut Bericht (EUR)');
   assert.equal(await opening.inputValue(),'');
   await opening.fill('100,00');await closing.fill('139,99');
   assert.deepEqual(await positions.locator('output').allTextContents(),['0 EUR','-0,01 EUR']);
   assert.equal(await positions.getByRole('link',{name:'Buchung im Journal ansehen'}).count(),2);
   assert.deepEqual(await saved(),baseline);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),engine+' '+width+' '+zoom);
   assert.deepEqual((await page.evaluate(scanPageAccessibility,'#annualAttribution')).map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
   if(!offline){
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
   }
  }
  console.log('AP43 '+engine+': gespeicherter Restore, 320/1440 px, 200 % Zoom, Axe, Tastatur und Offline-Neustart bestanden.');
 }finally{await context.close();}
}

async function checkOpenBalance(browser,engine){
 const {model,depot,cash}=annualAttributionFixture({firstBasis:false});
 const coin=createPosition({providerId:depot.providerId,accountId:depot.id,kind:'crypto',
  name:'Synthetic BTC',symbol:'BTC',currency:'EUR',quantity:0,price:100},model);
 model.positions.push(coin);
 for(const [id,type,date,fields] of [
  ['coin-opening','deliver_in','2024-12-30',{quantity:4,unitPrice:100}],
  ['coin-fee-2024','fee','2024-12-31',{quantity:1}],
  ['coin-sale','sell','2025-03-02',{quantity:1,unitPrice:100,cashPositionId:cash.id,feeEUR:2}],
  ['coin-fee-2025','fee','2025-12-31',{quantity:1}],
 ])executeTransaction(model,{id,type,date,positionId:coin.id,...fields});
 const restored=safeImport(JSON.parse(backup(model)));
 const context=await browser.newContext(),page=await context.newPage();
 try{
  await openStorageOrigin(page);
  await page.evaluate(async data=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   await storage.initialize();await storage.save(data);storage.close();
  },restored);
  await page.goto(origin+'/?page=bookings#bookingIncomeDetails');
  await page.locator('#incomeAccount').selectOption(depot.id);
  const balance=page.locator('.income-totals dt').filter({hasText:'Saldo erfasster Erträge und Abzüge'}).locator('..').locator('dd');
  await page.locator('#incomeYear').selectOption('2024');
  assert.equal(await balance.innerText(),'Betrag offen','an unvalued year-end fee must not produce a zero balance');
  await page.locator('#incomeYear').selectOption('2025');
  assert.match(await balance.innerText(),/^Betrag offen · -2,00\s*€ belegt$/);
  await page.locator('#annualAttribution > summary').press('Enter');
  const detail=page.locator('#annualAttribution');
  const realized=detail.getByText('Realisiertes FIFO-Ergebnis nach Handelskosten',{exact:true}).locator('..').locator('dd');
  assert.equal(await realized.innerText(),'Offen','the sale has no evidenced acquisition cost');
  await detail.getByText(/^Offene Belege und Differenzen/).press('Enter');
  assert.ok(await detail.getByText(/FIFO-Basis offen: .*\(2025-03-02\)/).isVisible());

  const state=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const before=await state();
  await detail.locator('#annualFifoRecords > summary').press('Enter');
  const sale=detail.locator('.annual-record').filter({hasText:'2025-03-02 · Verkauf'});
  await sale.locator('summary').press('Enter');
  await sale.getByRole('link',{name:'Buchung im Journal ansehen'}).press('Enter');
  const destination=id=>page.locator('[data-booking-id="'+id+'"] summary[aria-label^="Buchungsdetails"]');
  await destination('coin-sale').waitFor();
  assert.ok(await destination('coin-sale').evaluate(summary=>summary===document.activeElement&&summary.parentElement.open));
  await page.reload();
  await destination('coin-sale').waitFor();
  assert.ok(await destination('coin-sale').evaluate(summary=>summary===document.activeElement&&summary.parentElement.open));

  await page.goto(origin+'/?page=bookings#bookingIncomeDetails');
  await page.locator('#incomeYear').selectOption('2025');
  await page.locator('#incomeAccount').selectOption(depot.id);
  await page.locator('#incomeRecords > summary').press('Enter');
  const fee=page.locator('#incomeRecords .annual-record').filter({hasText:'2025-12-31'});
  await fee.locator('summary').press('Enter');
  await fee.getByRole('link',{name:'Buchung im Journal ansehen'}).click();
  await destination('coin-fee-2025').waitFor();
  assert.ok(await destination('coin-fee-2025').evaluate(summary=>summary===document.activeElement&&summary.parentElement.open));

  // Give the fee summary focus while native fragment navigation is still settling.
  const keptFeeFocus=await page.evaluate(()=>new Promise(resolve=>{
   window.addEventListener('hashchange',()=>{
    const records=document.getElementById('incomeRecords');
    if(!records.open)records.querySelector(':scope > summary').click();
    const link=records.querySelector('a[href$="#booking-detail=coin-fee-2025"]');
    const summary=link?.closest('details')?.querySelector(':scope > summary');
    summary?.focus();
    requestAnimationFrame(()=>resolve(Boolean(summary)&&document.activeElement===summary));
   },{once:true});
   location.hash='bookingIncomeDetails';
  }));
  assert.ok(keptFeeFocus,'a pending route frame must preserve newer focus on the fee summary');
  await page.keyboard.press('Enter');
  assert.ok(await fee.getByRole('link',{name:'Buchung im Journal ansehen'}).isVisible());

  await fee.getByRole('link',{name:'Buchung im Journal ansehen'}).click();
  await destination('coin-fee-2025').waitFor();
  const focusedIncomeTab=await page.evaluate(()=>new Promise(resolve=>{
   window.addEventListener('hashchange',()=>{
    requestAnimationFrame(()=>resolve(document.activeElement?.matches(
     '#sectionNav [data-section="bookingIncomeDetails"][aria-current="page"]')));
   },{once:true});
   location.hash='bookingIncomeDetails';
  }));
  assert.ok(focusedIncomeTab,'an uninterrupted hash return must focus the active income tab');

  await page.goto(origin+'/?page=bookings#booking-detail=deleted-synthetic-booking');
  await page.reload();
  const missing=page.locator('#linkedBookingMissing');
  await missing.waitFor();
  assert.match(await missing.innerText(),/nicht verfügbar/);
  assert.ok(await missing.evaluate(node=>node===document.activeElement));
  assert.deepEqual(await state(),before);

  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
  const downloadPromise=page.waitForEvent('download');
  await page.locator('#exportBookingCSV').click();
  const download=await downloadPromise;
  assert.equal(download.suggestedFilename(),'foliolab-buchungen.csv');
  const exported=readBookingCSV(inspectCSVBytes(await readFile(await download.path())).document);
  for(const [year,expected] of [
   ['2024',[['coin-fee-2024',null]]],
   ['2025',[['coin-fee-2025',null],['coin-sale','2']]],
  ]){
   const report=bookedAnnualOverview(exported,{year,accountId:depot.id});
   assert.deepEqual(report.records.map(r=>[r.journalId,r.amountExactEUR]),expected);
  }
  assert.equal(exported.bookings.find(b=>b.id==='coin-fee-2024').amountExactEUR,null);
  assert.equal(exported.bookings.find(b=>b.id==='coin-fee-2025').amountExactEUR,null);
  console.log('AP43 '+engine+': offene Salden am Jahreswechsel, fehlende FIFO-Basis und CSV-Download bestanden.');
 }finally{await context.close();}
}

async function openStorageOrigin(page){
 const fixtureURL=origin+'/annual-test-origin';
 await page.route(fixtureURL,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Annual test storage</title>'}),{times:1});
 await page.goto(fixtureURL);
}
