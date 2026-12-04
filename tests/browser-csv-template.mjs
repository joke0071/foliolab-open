import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium,firefox,webkit} from 'playwright';
import {firstCSV} from './csv-template-fixture.mjs';

const base=process.env.CSV_TEMPLATE_BASE||'http://127.0.0.1:4173/';
for(const engine of (process.env.CSV_TEMPLATE_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(new URL('?page=more#moreData',base).href);
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.locator('#backupFile').setInputFiles(fileURLToPath(new URL('./legacy-mapped-portfolio.json',import.meta.url)));
  await page.locator('#toast').getByText(/Backup wiederhergestellt/).waitFor();
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const before=await read(),model=JSON.parse(before.raw);
  assert.equal(model.csvTemplates[0].accountId,'bank-a');
  assert.equal(model.positions.find(p=>p.id==='cash-bank-a').quantityExact,'115.25');
  assert.equal(model.bookings.filter(b=>b.importFingerprint).length,2);
  await page.locator('#mobileNav [data-page=bookings]').click();
  await page.locator('#openCSVImport').click();
  await page.locator('#csvFile').setInputFiles({name:'Monatsauszug.csv',mimeType:'text/csv',buffer:Buffer.from(firstCSV)});
  await page.locator('#csvReview').getByText(/Dateiformat nicht unterstützt/).first().waitFor();
  assert.ok(await page.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);
  console.log(engine+' · Altbackup, Kontobindung und Wiederimport ohne Doppelbuchung PASS');
 }finally{await browser.close();}
}
