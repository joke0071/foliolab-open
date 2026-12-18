import assert from 'node:assert/strict';
import {combined,linkChain,linkedExchange,source} from './ledger-debit-roles-fixture.mjs';

export async function ledgerDebitPicker(browser,base){
 await checkWallet(browser,base,combined(),10,1);
 await checkWallet(browser,base,[source(linkChain()),linkedExchange()],15,4);
}

async function checkWallet(browser,base,files,count,choices){
 const ctx=await browser.newContext({viewport:{width:360,height:800}});
 try{
  const p=await ctx.newPage();
  const ready=()=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const read=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  for(const first of [true,false]){
   await p.goto(new URL(first?'':'?page=bookings',base).href);await ready();
   const before=await read();
   if(first){assert.ok(!before);await p.locator('#dashboardAddAsset').click();}
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),
    p.locator(first?'#setupDialog [data-setup=csv]':'#openCSVImport').click()]);
   await picker.setFiles(first?files:files.toReversed());
   await p.locator('[data-csv-summary]').filter({hasText:(first?count:0)+' Buchungen neu'}).waitFor();
   assert.deepEqual(await read(),before);
   assert.equal(await p.locator('[data-import-transfer]').count(),choices);
   for(const option of await p.locator('[data-import-transfer]').all())assert.equal(await option.inputValue(),'');
   if(!first)assert.ok(await p.locator('#saveDialog').isHidden());
   await p.locator(first?'#saveDialog':'#cancelDialog').click();
   await p.locator('#editDialog').waitFor({state:'hidden'});
   const record=await read(),m=JSON.parse(record.raw);
   assert.equal(record.revision,1);
   assert.equal(m.bookings.length,count);
   assert.equal(m.bookings.filter(b=>b.type==='fee').length,choices===1?3:2);
   assert.deepEqual(m.externalCashFlows,[]);
   assert.ok(m.bookings.every(b=>!b.transferGroupId));
   if(choices===4){
    assert.deepEqual(m.positions.filter(x=>x.symbol==='LINK').map(x=>x.quantityExact).sort(),['0','24.1']);
    assert.equal(m.positions.find(x=>x.symbol==='ETH').quantityExact,'1.994');
   }else assert.deepEqual(Object.fromEntries(m.positions.map(x=>[x.symbol,x.quantityExact])),
    {BTC:'1.997',ETH:'1.998',LINK:'16.6',XRP:'57.999977'});
   if(!first)assert.deepEqual(record,before);
  }
  await p.reload();await ready();
  await p.locator('#undoBookingAction').click();
  await p.waitForFunction(async()=>{
   const s=await import('/src/atomic-storage.js'),db=await s.openPortfolioDB();
   try{return (await s.readPortfolioRecord(db)).revision===2;}finally{db.close();}
  });
  const back=JSON.parse((await read()).raw);
  for(const key of ['bookings','positions','accounts','providers','journalEntries'])assert.deepEqual(back[key],[]);
 }finally{await ctx.close();}
}
