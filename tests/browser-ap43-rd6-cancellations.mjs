import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {pickerCancellationFixture} from './ap43-rd6-cancellation-fixture.mjs';

const base=process.env.P0_CSV_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
const selected=(process.env.P0_CSV_ENGINES||'chromium,firefox,webkit').split(',');
const {files}=pickerCancellationFixture();

for(const name of selected){
 const browser=await engines[name].launch();
 try{
  const page=await browser.newPage();
  page.setDefaultTimeout(12_000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
   const put=IDBObjectStore.prototype.put;
   window.portfolioWrites=0;
   IDBObjectStore.prototype.put=function(value,key){
    if(key==='portfolio'||String(key).startsWith('booking-undo/'))window.portfolioWrites++;
    return put.call(this,value,key);
   };
  });
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return {record:await readPortfolioRecord(db),writes:window.portfolioWrites};}
   finally{db.close();}
  });
  await page.goto(new URL('?page=bookings',base).href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const baseline=await read();
  for(const selection of [files,[...files].reverse(),files]){
   const pending=page.waitForEvent('filechooser');
   await page.locator('#openCSVImport').click();
   const chooser=await pending;
   assert.ok(chooser.isMultiple());
   await chooser.setFiles(selection);
   await page.getByRole('heading',{name:'Importvorschau',exact:true}).waitFor();
   await page.locator('#csvReviewStatus').filter({hasText:/0 neue Buchungen.*1 offen/}).waitFor();
   await page.locator('#csvReview').getByText('Flatex-Quellereignis benötigt einen gesonderten Abgleich.',{exact:true}).waitFor();
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   assert.equal(await page.locator('#saveDialog').isDisabled(),true);
   assert.deepEqual(await read(),baseline);
   await page.keyboard.press('Escape');
   await page.locator('#editDialog').waitFor({state:'hidden'});
   assert.deepEqual(await read(),baseline);
  }
  assert.deepEqual(errors,[]);
  console.log(name+' · standard picker holds the cancellation in repeated and reversed selections without writes');
 }finally{await browser.close();}
}
