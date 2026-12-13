import assert from 'node:assert/strict';
import {avaxCase} from './avax-principal-fixture.mjs';
import {openApp,readAppState,reloadApp} from './flh04-backup-app.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';

export async function checkAvaxPrincipalJournal(browser,base){
 for(const split of [false,true])await checkReturn(browser,base,split);
}

async function checkReturn(browser,base,split){
 const {model,packet}=avaxCase(split?'50.000000003':undefined);
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:900}});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  const page=await openApp(context,new URL('?page=positions',base).href),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(async seed=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   try{await storage.initialize();await storage.save(seed);}finally{storage.close();}
  },model);
  await reloadApp(page);
  const state=async()=>(await readAppState(page)).portfolio;
  const before=await state(),dialog=page.locator('#walletHistoryDialog');
  const open=()=>clickDisclosed(page.locator('[data-action="wallet-history"][data-id="watch-c"]'));
  const principal=dialog.locator('[data-principal-preview]'),button=principal.getByRole('button');
  const choose=value=>dialog.getByLabel('Lokales Belegpaket',{exact:false}).setInputFiles({
   name:'synthetic-avax.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  const confirm=async()=>{
   await choose(packet);
   await button.waitFor();
   assert.equal(await button.isDisabled(),true);
   if(split){
    assert.match(await principal.innerText(),/45\.000000003 AVAX · Kostenbasis 135\.900000009006 EUR/);
    assert.match(await principal.innerText(),/Bereits frei .*5 AVAX · Kostenbasis 15\.099999999994 EUR/);
   }else assert.match(await principal.innerText(),/45\.000000003 AVAX · Kostenbasis 136\.000000009 EUR/);
   await principal.getByRole('checkbox').check();
   await button.click();
  };
  await open();
  await choose({...packet,principal:{}});
  await principal.getByText(/Erstellungsblock/).waitFor();
  assert.equal(await button.count(),0);
  assert.deepEqual(await state(),before);
  await page.evaluate(()=>{
   window.avaxOriginalPut=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(){throw new DOMException('fixture','QuotaExceededError');};
  });
  await confirm();
  await principal.getByText(/Buchung offen/).waitFor();
  assert.deepEqual(await state(),before);
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.avaxOriginalPut;delete window.avaxOriginalPut;});
  await confirm();
  await principal.getByText(/als interner Transfer gebucht/).waitFor();
  const after=await state();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(JSON.parse(after.raw).positions.map(p=>p.quantityExact),[split?'75.000000003':'70.000000003','0','1']);
  await reloadApp(page);
  await open();
  await choose(packet);
  await principal.getByText(/bereits gebucht/).waitFor();
  assert.equal(await button.count(),0);
  assert.deepEqual(await state(),after);
  await dialog.getByRole('button',{name:'Schließen',exact:true}).first().click();
  await page.locator('#mobileNav [data-page=bookings]').click();
  await page.locator('#undoBookingAction').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
  assert.equal((await state()).raw,before.raw);
  // Reuse after durable undo must still check the original preview revision.
  await page.locator('#mobileNav [data-page=positions]').click();
  await open();
  await choose(packet);
  await button.waitFor();
  const other=await context.newPage();
  await other.goto(new URL('tests/storage-origin.html',base).href);
  await other.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();
   try{
    const current=await storage.initialize();
    current.providers[0].name='Synthetic concurrent update';
    await storage.save(current);
   }finally{storage.close();}
  });
  const concurrent=await state();
  assert.equal(JSON.parse(concurrent.raw).providers[0].name,'Synthetic concurrent update');
  await principal.getByRole('checkbox').check();
  await button.click();
  await principal.getByText(/Buchung offen/).waitFor();
  assert.deepEqual(await state(),concurrent);
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
}
