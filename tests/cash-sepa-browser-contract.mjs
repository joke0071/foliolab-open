import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';

export async function checkSavingsTransfer(browser,base){
 const statement=ref=>nativeFlatexCSV('account',[{4:'Einzahlung Girokonto',5:ref,6:ref==='FIRST'?'1':'100'}]);
 const seed=inspectCSVBytes(new TextEncoder().encode(statement('FIRST')),{name:'flatex.csv'});
 const model=planBookingFileSelection(blankModel(),[seed],{}).draft;
 model.settings.autoRefresh=false;
 const target=model.positions[0],bank=createProvider({name:'Testbank',type:'bank'});
 model.providers.push(bank);
 const account=createAccount({providerId:bank.id,name:'Festgeld',type:'savings',cashTerms:{
  version:1,status:'bound',fixedTerm:true,startDate:'1998-01-01',maturityDate:'1999-01-01',outcome:'unconfirmed'
 }},model);
 model.accounts.push(account);
 const savings=createPosition({providerId:bank.id,accountId:account.id,name:'Festgeld',kind:'cash',quantity:500,price:1},model);
 model.positions.push(savings);
 for(const manualFirst of [true,false]){
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try{
   const page=await context.newPage();page.setDefaultTimeout(7500);
   await page.goto(base);
   await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   await page.evaluate(async data=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const storage=new PortfolioStorage();
    try{await storage.initialize();await storage.save(data);}finally{storage.close();}
   },model);
   await page.reload();
   const record=()=>page.evaluate(async()=>{
    const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB();
    try{return await readPortfolioRecord(db);}finally{db.close();}
   });
   const baseline=await record(),accountRow=page.locator('[data-position-id="'+savings.id+'"].simple-cash-account');
   await clickDisclosed(accountRow.locator('[data-action=cash-interest]'));
   assert.equal(await page.locator('#bookingType').inputValue(),'interest');
   await page.locator('#cancelDialog').click();
   await accountRow.getByText(/Fälligkeit erreicht/).first().waitFor();
   assert.deepEqual(await record(),baseline);
   if(manualFirst){
    await accountRow.getByRole('button',{name:'Umbuchen'}).click();
    await page.locator('[name=other]').selectOption(target.id);
    await page.locator('[name=quantity]').fill('100');await page.locator('[name=date]').fill('1999-01-02');
    await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});
   }
   await page.locator('#mobileNav [data-page=bookings]').click();
   const choose=async()=>{
    await page.locator('#openCSVImport').click();
    await page.locator('#csvFile').setInputFiles({name:'Kontoumsätze.csv',mimeType:'text/csv',buffer:Buffer.from(statement('TRANSFER'))});
   };
   await choose();
   if(manualFirst){
    const select=page.locator('[data-bank-credit]');
    await clickDisclosed(select);
    assert.ok(await page.locator('#saveDialog').isDisabled());
    await select.selectOption({index:1});
   }
   await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});
   if(!manualFirst){
    const incoming=JSON.parse((await record()).raw).bookings.find(b=>b.quantityExact==='100');
    await clickDisclosed(page.locator('[data-action=cash-credit-transfer][data-id="'+incoming.id+'"]'));
    await page.locator('[name=other]').selectOption(savings.id);
    await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});
   }
   const committed=await record(),after=JSON.parse(committed.raw);
   assert.equal(after.positions.find(p=>p.id===target.id).quantityExact,'101');
   assert.equal(after.positions.find(p=>p.id===savings.id).quantityExact,'400');
   assert.equal(after.externalCashFlows.length,model.externalCashFlows.length);
   await choose();await page.locator('#bookingImportResult').getByText(/0 Änderungen/).waitFor();
   assert.deepEqual(await record(),committed);
  }finally{await context.close();}
 }
}
