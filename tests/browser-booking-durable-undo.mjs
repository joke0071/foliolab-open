import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {backup,blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {writeBookingCSV} from '../src/booking-csv.js';
import {A as address} from './bitcoin-history-fixtures.mjs';
import {projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';

const dates=['2023-01-01','2023-01-02','2023-01-03'];
const histories={etf:{currency:'EUR',source:'Synthetic',priceType:'close',points:[
 {date:dates[1],total:12},{date:dates[2],total:13},
]}};
function fixture(action){
 const model=blankModel();
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'provider',name:'Synthetic',type:'broker'}));
 model.positions.push(
  createPosition({id:'cash',providerId:'provider',name:'Cash',kind:'cash',currency:'EUR',quantity:0,price:1},model),
  createPosition({id:'etf',providerId:'provider',name:'ETF',kind:'etf',quantity:0,price:25},model),
 );
 executeTransaction(model,{id:'deposit',date:dates[0],type:'deposit',positionId:'cash',quantity:100,unitPrice:1});
 const trade=(id,type,date,quantity,unitPrice,feeEUR=0)=>
  executeTransaction(model,{id,type,date,positionId:'etf',cashPositionId:'cash',quantity,unitPrice,feeEUR});
 if(action==='edit'){
  trade('buy-a','buy',dates[1],2,10,1);
  model.openingPositions.find(p=>p.positionId==='etf').asOf=dates[0];
 }else{
  trade('buy-a','buy',dates[0],1,10);
  trade('buy-b','buy',dates[1],1,30);
  trade('sale','sell',dates[2],1,25);
 }
 return model;
}
const balances=({positions})=>{
 const cash=positions.find(p=>p.id==='cash'),asset=positions.find(p=>p.id==='etf');
 return [cash.quantityExact,asset.quantityExact,asset.costBasisExact,asset.realizedPnLExact];
};
const dayValues=model=>projectHistoricalPortfolio(model,{dates,histories}).days.map(day=>day.totalEURExact);

const read=page=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
const loadBookings=async (page,origin)=>{
  const response=await page.goto(origin+'/?page=bookings');
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  return response;
};
export async function checkDurableBookingUndo(origin,executablePath){
 const load=page=>loadBookings(page,origin);
 for(const action of ['import','edit','delete'])for(const mode of action==='import'?['reload','restart','crash']:['reload','restart']){
  const profile=await mkdtemp(join(tmpdir(),'foliolab-booking-undo-'));
  const start=()=>chromium.launchPersistentContext(profile,{executablePath,viewport:{width:390,height:900}});
  let context;
  try{
   context=await start();
   let page=context.pages()[0];
   await load(page);
   const model=fixture(action);
   if(action!=='import'){
    await page.evaluate(async candidate=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage();
     try{await store.initialize();await store.save(candidate);}finally{store.close();}
    },model);
    await load(page);
   }
   const before=await read(page);
   const row=page.locator('[data-booking-id="buy-a"]');
   if(mode==='crash')await page.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),save=PortfolioStorage.prototype.save;
    PortfolioStorage.prototype.save=async function(model,options){
     await save.call(this,model,options);
     if(options?.bookingOperation?.kind==='import'){
      window.portfolioCommitCompleted=true;
      await new Promise(()=>{});
     }
    };
   });
   if(action==='import'){
    await page.locator('#mobileNav [data-page=more]').click();
    await page.locator('#sectionNav [data-section=moreData]').click();
    await page.locator('#dataImportTools > summary').click();
    await page.locator('#readBookingCSV').click();
    await page.locator('#csvFile').setInputFiles({name:'foliolab-buchungen.csv',mimeType:'text/csv',buffer:Buffer.from(writeBookingCSV(model))});
    await page.locator('#csvReview').getByText(/Buchungen mit Referenzen zur Übernahme bereit/).waitFor();
    assert.deepEqual(await read(page),before);
    await page.locator('#saveDialog').click();
   }else if(action==='edit'){
    assert.deepEqual(dayValues(JSON.parse(before.raw)),['100','103','105']);
    await row.getByRole('button',{name:/Bearbeiten/}).click();
    await page.locator('[name=feeEUR]').fill('2');
    await page.locator('#saveDialog').click();
   }else await row.getByRole('button',{name:/Löschen/}).click();
   if(mode==='crash'){
    await page.waitForFunction(()=>window.portfolioCommitCompleted===true);
    assert.ok(await page.locator('#bookingUndo').isHidden());
   }else{
    await page.locator('#editDialog').waitFor({state:'hidden'});
    if(action==='import')await page.locator('#mobileNav [data-page=bookings]').click();
    await page.locator('#undoBookingAction').waitFor();
   }
   const changed=await read(page),after=JSON.parse(changed.raw);
   if(action==='import')assert.equal(before,null);
   assert.equal(changed.revision,action==='import'?1:before.revision+1);
   if(action==='import')assert.deepEqual(balances(after),['85','1','30','15']);
   if(action==='edit')assert.deepEqual(dayValues(after),['100','102','104']);
   if(action==='delete'){
    assert.deepEqual(balances(after),['95','0','0','-5']);
    assert.ok(after.bookings.some(b=>b.id==='sale'));
    const other=page.locator('[data-booking-id="buy-b"]');
    await other.getByRole('button',{name:/Löschen/}).press('Enter');
    await page.getByRole('button',{name:'Trotzdem löschen',exact:true}).waitFor();
    assert.match(await page.locator('#dialogFields').innerText(),/Verkauf behält Menge und Erlös/);
    await page.locator('#cancelDialog').click();
    await page.locator('#editDialog').waitFor({state:'hidden'});
    assert.deepEqual(await read(page),changed);
   }
   if(mode!=='reload'){
    if(mode==='crash'){
     assert.equal(after.bookings.length,model.bookings.length);
     const session=await context.newCDPSession(page);
     const closed=context.waitForEvent('close',{timeout:15000});
     const crash=session.send('Browser.crash').catch(error=>{
      if(!/closed|crash/i.test(error.message))throw error;
     });
     // A crashed process cannot acknowledge its CDP request.
     await Promise.race([closed,crash.then(()=>closed)]);
    }else await context.close();
    context=await start();
    await context.setOffline(true);
    page=context.pages()[0];
    assert.equal((await load(page)).fromServiceWorker(),true);
   }else await load(page);
   assert.deepEqual(await read(page),changed);
   await page.locator('#undoBookingAction').focus();
   await page.keyboard.press('Enter');
   await page.locator('#bookingUndo').waitFor({state:'hidden'});
   const restored=await read(page);
   assert.equal(restored.raw,action==='import'?backup(blankModel(),{includeHistory:true}):before.raw);
   assert.deepEqual(restored.settings,action==='import'?blankModel().settings:before.settings);
   assert.equal(restored.revision,changed.revision+1);
   if(action==='edit')assert.deepEqual(dayValues(JSON.parse(restored.raw)),['100','103','105']);
   if(action==='import'&&mode==='reload'){
    await page.locator('#undoBookingAction').evaluate(button=>button.click());
    await page.locator('#toast').getByText('Diese Rücknahme ist abgelaufen oder bereits verbraucht.').waitFor();
    assert.deepEqual(await read(page),restored,'An Undo action without an active operation never writes');
   }
   console.log('BOOKING UNDO '+action+' '+(mode==='reload'?'online reload':'offline via service worker after '+mode)+' PASS');
  }finally{
   await context?.close();
   await rm(profile,{recursive:true,force:true});
  }
 }
}

export async function checkDurableOpeningUndo(origin,executablePath){
 const model=blankModel();model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'synth',name:'Synthetic AP07'}));
 for(const [id,type] of [['custody','securities'],['savings','savings']]){
  model.accounts.push(createAccount({id,type,providerId:'synth',name:'Synthetic '+id},model));
 }
 model.positions.push(
  createPosition({id:'cash',kind:'cash',providerId:'synth',accountId:'savings',name:'Synthetic cash',price:1,quantity:0},model),
  createPosition({id:'etf',kind:'etf',providerId:'synth',accountId:'custody',name:'Synthetic ETF',price:12,quantity:0},model));
 executeTransaction(model,{id:'opening-cash',type:'deposit',positionId:'cash',date:dates[0],quantity:'1000',opening:{boundary:'start'}});
 executeTransaction(model,{id:'opening-etf',type:'deliver_in',positionId:'etf',date:dates[0],quantity:'10',
  opening:{boundary:'start',marketValueEUR:'120',costBasisEUR:'100'}});
 const seed=(page,candidate)=>page.evaluate(async candidate=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),store=new PortfolioStorage();
  try{await store.initialize();await store.save(candidate);}finally{store.close();}
 },candidate);
 for(const kind of ['cash','etf']){
  const profile=await mkdtemp(join(tmpdir(),'foliolab-opening-undo-'));
  const start=()=>chromium.launchPersistentContext(profile,{executablePath,viewport:{width:390,height:900}});
  let context;
  try{
   context=await start();let page=context.pages()[0];
   await loadBookings(page,origin);await seed(page,model);await loadBookings(page,origin);
   const row=()=>page.locator(`[data-booking-id="opening-${kind}"]`);
   const original=await read(page);
   assert.equal(await page.locator('[data-action=booking-transfer]').count(),0,'opening deposit is unavailable for transfer matching');
   for(const action of ['edit','remove']){
    const before=await read(page);
    await row().locator(`[data-booking-row-action="${action}-direct"]`).click();
    if(action==='edit'){
     await page.locator(kind==='cash'?'[name=quantity]':'[name=costBasisEUR]').fill(kind==='cash'?'800':'90');
     await page.locator('#saveDialog').click();
    }
    await page.locator('#undoBookingAction').waitFor();
    const changed=await read(page),candidate=JSON.parse(changed.raw),position=candidate.positions.find(p=>p.id===kind);
    assert.equal(changed.revision,before.revision+1);
    if(action==='edit'){
     assert.equal(kind==='cash'?position.quantityExact:position.costBasisExact,kind==='cash'?'800':'90');
     assert.equal(candidate.externalCashFlows.find(flow=>flow.id==='opening-etf').amountExactEUR,'120');
    }else{
     assert.equal(position.quantityExact,'0');
     assert.equal(candidate.bookings.some(b=>b.id==='opening-'+kind),false);
    }
    await context.close();context=await start();await context.setOffline(true);page=context.pages()[0];
    assert.equal((await loadBookings(page,origin)).fromServiceWorker(),true);
    await page.locator('#undoBookingAction').press('Enter');
    await page.locator('#bookingUndo').waitFor({state:'hidden'});
    const restored=await read(page);
    assert.equal(restored.raw,original.raw);
    assert.equal(restored.revision,changed.revision+1);
   }
   if(kind==='etf'){
    const withSale=structuredClone(model);
    executeTransaction(withSale,{id:'sale',date:dates[1],type:'sell',positionId:'etf',cashPositionId:'cash',quantity:'4',unitPrice:'15'});
    await seed(page,withSale);await loadBookings(page,origin);
    const oldOpening=await read(page);
    await row().locator('[data-booking-row-action=remove-direct]').click();
    const confirm=page.getByRole('button',{name:'Trotzdem löschen',exact:true});
    assert.ok(await confirm.isEnabled());
    await confirm.click();
    await page.locator('#undoBookingAction').waitFor();
    const removed=await read(page);
    const deleted=JSON.parse(removed.raw);
    assert.equal(removed.revision,oldOpening.revision+1);
    assert.ok(deleted.bookings.some(b=>b.id==='sale'));
    assert.equal(deleted.positions.find(p=>p.id==='etf').quantityExact,'-4');
    await page.locator('#undoBookingAction').press('Enter');
    await page.locator('#bookingUndo').waitFor({state:'hidden'});
    const before=await read(page);
    assert.equal(before.raw,oldOpening.raw);
    await row().locator('[data-booking-row-action=edit-direct]').click();
    await page.locator('[name=quantity]').fill('2');await page.locator('#saveDialog').click();
    await page.locator('#dialogError:not(.hidden)').waitFor();
    assert.match(await page.locator('#dialogError').innerText(),/Bestand/i);
    assert.deepEqual(await read(page),before);
   }
   console.log(kind+' opening direct edit/delete, real offline restarts and exact undo PASS');
  }finally{await context?.close();await rm(profile,{recursive:true,force:true});}
 }
}

export async function checkUndoAfterPendingRequests(origin,executablePath){
 const read = page => page.evaluate(async () => {
   const {openPortfolioDB,readPortfolioRecord} = await import('/src/atomic-storage.js');
   const db = await openPortfolioDB();
   try {return await readPortfolioRecord(db);} finally {db.close();}
 });
 const ready = page => page.waitForFunction(() => document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const browser = await chromium.launch({headless:true,executablePath});
 try {
   for (const source of ['quote','wallet']) {
     const context = await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'});
     try {
       const entered = Promise.withResolvers();
       const response = Promise.withResolvers();
       const endpoint = source === 'quote'
         ? 'https://api.coingecko.com/api/v3/simple/price**'
         : 'https://blockstream.info/api/address/**';
       await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
       await context.route(endpoint, async route => {
         entered.resolve();
         await response.promise;
         const json = source === 'quote'
           ? {bitcoin:{eur:999,last_updated_at:Math.floor(Date.now()/1000)}}
           : {chain_stats:{funded_txo_sum:250000000,spent_txo_sum:0},mempool_stats:{funded_txo_sum:0,spent_txo_sum:0}};
         await route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
       });
       const booking = await context.newPage();
       await booking.goto(origin+'/?page=bookings'); await ready(booking);
       await booking.evaluate(async ({source,address}) => {
         const {createProvider,createPosition} = await import('/src/model.js');
         const {executeTransaction} = await import('/src/transactions.js');
         const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
         const store = new PortfolioStorage(), model = await store.initialize();
         const provider = createProvider({id:'synthetic',name:'Synthetic'});
         model.settings.autoRefresh = false;
         model.providers.push(provider);
         model.positions.push(createPosition({id:'cash',providerId:provider.id,name:'EUR',kind:'cash',price:1},model));
         model.positions.push(createPosition({id:'btc',providerId:provider.id,name:'Synthetic Bitcoin',kind:'crypto',quantity:1,price:200,
           ...(source==='quote'?{coinId:'bitcoin'}:{wallet:{enabled:true,chain:'btc',address}})},model));
         executeTransaction(model,{id:'funding',type:'deposit',positionId:'cash',date:'2025-01-01',quantity:100});
         await store.save(model); store.close();
       },{source,address});
       await booking.reload(); await ready(booking);
       const before = await read(booking);
       await booking.locator('[data-booking-row-action=edit-direct][data-id=funding]').click();
       await booking.locator('[name=quantity]').fill('110');
       await booking.locator('#saveDialog').click();
       await booking.locator('#editDialog').waitFor({state:'hidden'});
       const changed = await read(booking);
       assert.equal(changed.revision,before.revision+1);

       const refreshing = await context.newPage();
       await refreshing.goto(origin+'/?page=positions'); await ready(refreshing);
       await refreshing.locator('#refreshAll').click();
       await Promise.race([entered.promise,new Promise((_,reject) => {const t=setTimeout(() => reject(new Error('Source never requested '+source)),10000);t.unref();})]);
       await booking.locator('#undoBookingAction').click();
       await booking.locator('#bookingUndo').waitFor({state:'hidden'});
       const after = await read(booking);
       assert.equal(after.revision,changed.revision+1);
       assert.equal(after.raw,before.raw);
       response.resolve();
       await refreshing.waitForFunction(() => !document.querySelector('#refreshAll').disabled);
       assert.deepEqual(await read(booking),after);
       console.log(JSON.stringify({source,oldRevision:changed.revision,undoRevision:after.revision,recordUnchangedByLateResponse:true}));
     } finally {await context.close();}
   }
 } finally {await browser.close();}
}
