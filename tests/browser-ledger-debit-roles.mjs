import assert from 'node:assert/strict';
import {events} from './kraken-spot-allocation-fixture.mjs';
import {mixedFile} from './kraken-mixed-allocation-fixture.mjs';
import {combined,linkChain,linkedExchange,source,opening,out,receipt,tokenRows} from './ledger-debit-roles-fixture.mjs';

export async function ledgerDebitPicker(browser,base){
 await checkIndependentDebits(browser,base);
 await checkWallet(browser,base,combined(),10,1);
 await checkWallet(browser,base,[source(linkChain()),linkedExchange()],15,4);
}

async function checkIndependentDebits(browser,base){
 const ctx=await browser.newContext({viewport:{width:360,height:800}});
 try{
  const page=await ctx.newPage();
  const ready=()=>page.waitForFunction(()=>!document.querySelector('.layout').inert&&
   document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const read=()=>page.evaluate(async()=>{
   const api=await import('/src/atomic-storage.js'),db=await api.openPortfolioDB();
   try{return await api.readPortfolioRecord(db);}finally{db.close();}
  });
  const exchange=mixedFile([{...receipt,txid:'SYN-SOL',wallet:'spot / main'}],'spot.csv');
  const files=[source([opening,out,...tokenRows()]),exchange,mixedFile(events('ATOM','2003-01-02 01:02:04'))];
  for(const first of [true,false]){
   await page.goto(new URL(first?'':'?page=bookings',base).href);await ready();
   const before=await read();
   if(first)assert.ok(!before);
   const [picker]=await Promise.all([page.waitForEvent('filechooser'),
    page.locator(first?'#onboarding [data-action=start-csv-import]':'#openCSVImport').click()]);
   await picker.setFiles(first?files:files.toReversed());
   await page.locator('[data-csv-summary]').filter({hasText:(first?9:0)+' Buchungen neu'}).waitFor();
   assert.deepEqual(await read(),before);
   assert.equal(await page.locator('[data-import-transfer]').inputValue(),'');
   await page.locator('[data-import-details] > summary').click();
   await page.getByText('Kraken-Buchungsgruppen und Quellsalden',{exact:true}).click();
   const balances=page.locator('[data-kraken-balances]');
   await balances.waitFor();
   assert.match(await balances.innerText(),/SOL .*UTC · 2 · Keine eindeutige Journalposition · Buchungen offen/);
   assert.match(await balances.innerText(),/spot .*ATOM .*UTC · 0 · Journal 0/);
   assert.match(await balances.innerText(),/earn .*ATOM .*UTC · 7.125 · Journal 7.125/);
   if(!first)assert.ok(await page.locator('#saveDialog').isHidden());
   await page.locator(first?'#saveDialog':'#cancelDialog').click();
   await page.locator('#editDialog').waitFor({state:'hidden'});
   const saved=await read(),model=JSON.parse(saved.raw);
   if(!first)assert.deepEqual(saved,before);
   assert.deepEqual(Object.fromEntries(model.positions.filter(p=>p.symbol!=='ATOM').map(p=>[p.symbol,p.quantityExact])),{SOL:'6.99999',UNI:'0',ETH:'1.998'});
   assert.equal(model.bookings.filter(b=>b.type==='fee').length,2);
   assert.equal(model.bookings.filter(b=>b.type==='transfer').length,1);
   assert.deepEqual(model.positions.filter(p=>p.symbol==='ATOM').map(p=>p.quantityExact).sort(),['0','7.125']);
   assert.ok(model.bookings.every(b=>!b.transferGroupId&&!b.external));
  }
  await page.reload();await ready();await page.locator('#undoBookingAction').click();
  await page.waitForFunction(async()=>{
   const api=await import('/src/atomic-storage.js'),db=await api.openPortfolioDB();
   try{return (await api.readPortfolioRecord(db)).revision===2;}finally{db.close();}
  });
  const empty=JSON.parse((await read()).raw);
  for(const k of ['positions','bookings','journalEntries','accounts','providers'])assert.deepEqual(empty[k],[]);
 }finally{await ctx.close();}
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
   if(first)assert.ok(!before);
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),
    p.locator(first?'#onboarding [data-action=start-csv-import]':'#openCSVImport').click()]);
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
