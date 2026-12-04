import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {distributionFile,distributionOracle,distributionPortfolio} from './flatex-distribution-fixture.mjs';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox']:[]});
 const context=await browser.newContext({viewport:{width:390,height:900},acceptDownloads:true});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 await context.route('**/*',route=>route.request().url().startsWith(base)||route.request().url().startsWith('blob:')?route.continue():route.abort());
 const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const field=name=>page.locator('[data-shared='+name+']');
 const flatex=name=>page.locator('[data-shared-flatex='+name+']');
 const choose=async(changes={})=>{
  await openCSVFromBookings(page);
  await selectCSVFormat(page,'shared');
  const file=distributionFile(changes);
  await field('files').setInputFiles({name:file.name,mimeType:'text/csv',buffer:Buffer.from(file.text)});
  await page.locator('#flatexBindingAccount-0').selectOption('c');
  await page.locator('#flatexBindingConfirm-0').check();
  await flatex('mode').selectOption('cash');
  await flatex('date').fill('1999-01-01');
  await flatex('date').dispatchEvent('change');
  await flatex('opening').check();
  await field('simulate').click();
 };
 try{
  await page.goto(base);await ready();
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   await storage.initialize();await storage.save(model);storage.close();
  },distributionPortfolio().model);
  await page.goto(new URL('?page=bookings',base).href);await ready();
  const before=await read();
  await choose({6:'-7,45'});
  await field('status').filter({hasText:'Keine Übernahme:'}).waitFor();
  assert.ok(await page.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);
  await page.locator('#cancelDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});

  await choose();
  await field('status').filter({hasText:'Gesamter Import geprüft'}).waitFor();
  assert.match(await field('preview').innerText(),/100 → 107\.45 EUR/);
  assert.deepEqual(await read(),before);
  assert.ok(await page.locator('#saveDialog').isDisabled());
  const download=page.waitForEvent('download');
  await field('backup').click();await download;
  await field('approve').check();
  await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const committed=await read(),model=JSON.parse(committed.raw);
  assert.equal(committed.revision,before.revision+1);
  assert.deepEqual(model.positions.map(position=>position.quantityExact),[distributionOracle.units,distributionOracle.cash]);
  assert.deepEqual(model.bookings.map(booking=>booking.type),['dividend','sell','buy','buy']);
  assert.deepEqual(model.externalCashFlows,JSON.parse(before.raw).externalCashFlows);

  const replay=await page.evaluate(async raw=>{
   const {safeImport}=await import('/src/model.js');
   const {replayJournalQuantities}=await import('/src/transactions.js');
   const restored=safeImport(JSON.parse(raw));
   const replay=replayJournalQuantities(restored,{includeCosts:true}),stock=replay.costs.get('etf');
   return {ok:replay.ok,lots:stock.lots.map(({origin,...lot})=>lot),basis:stock.costBasisExact,realized:stock.realizedPnLExact};
  },committed.raw);
  assert.deepEqual(replay,{ok:true,lots:distributionOracle.lots,basis:distributionOracle.costBasis,realized:distributionOracle.realized});
  await choose();
  await field('status').filter({hasText:'Alle gewählten Quellen bereits vorhanden'}).waitFor();
  assert.ok(await page.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),committed);
  assert.deepEqual(errors,[]);
  console.log(engine+': Flatex Classic Erträgnisausschüttung · Cash 107.45 EUR · 2 Stück · FIFO 24 EUR · Replay/Restore · Reimport ohne Write PASS');
 }finally{await context.close();await browser.close();}
}
