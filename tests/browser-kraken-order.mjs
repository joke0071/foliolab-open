import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {krakenOrderFixture,orderBalances} from './kraken-order-fixture.mjs';
import {browserGateDeadline,waitForAppServiceWorker} from './browser-gate-deadline.mjs';

const done=browserGateDeadline('kraken-order');
const base=process.env.KRAKEN_ORDER_BASE||'http://127.0.0.1:4173/';
const dir='artifacts/gates/kraken-order';mkdirSync(dir,{recursive:true});
const payload=({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
for(const engine of (process.env.KRAKEN_ORDER_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
 const results=[];
 try{
  for(const scenario of ['trades-first','ledger-first','together','bad-reference','bad-fee','unknown']){
   const context=await browser.newContext(),page=await context.newPage(),errors=[];
   const f=krakenOrderFixture({fx:scenario!=='unknown',conflict:scenario==='bad-reference'?'reference':scenario==='bad-fee'?'fee':null});
   try{
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept());
    const active=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
    const record=()=>page.evaluate(async()=>{
     const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
     const db=await openPortfolioDB();
     try{return await readPortfolioRecord(db);}finally{db.close();}
    });
    const seed=async model=>{
     await page.evaluate(async m=>{
      const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
      const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
     },model);
     await page.reload();await active();
    };
    const field=(part,key)=>page.locator('[data-'+part+'="'+key+'"]');
    const save=page.locator('#saveDialog');
    const open=async files=>{
     await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
     await openCSVFromBookings(page);
     await selectCSVFormat(page,'preview');
     await page.locator('#csvFile').setInputFiles(files.map(payload));
     await field('shared','add-row').waitFor();
    };
    const bind=async()=>{
     await field('shared','kraken').locator('summary').first().click();
     for(const [stream,id] of Object.entries(f.assignments))await field('kraken-binding',stream).selectOption(id);
     await field('kraken','opening').check();
     await field('kraken','simulate').click();
    };
    const review=async()=>{
     await bind();
     await field('kraken','approve').check();
     await field('shared','simulate').click();
     await field('shared','status').filter({hasText:/Gesamter Import geprüft|bereits vorhanden/}).waitFor();
    };
    await page.goto(base);await active();await waitForAppServiceWorker(page);
    await seed(f.m);const original=await record();
    if(scenario.endsWith('-first')){
     const first=scenario==='trades-first'?0:1;
     await open([f.files[first]]);
     await field('shared','add-files').waitFor();
     assert.ok(await save.isDisabled());
     assert.deepEqual(await record(),original);
     if(first===0)await field('shared','files-status').filter({hasText:/Ledger-Export ergänzen/}).waitFor();
     else{await bind();assert.match(await field('kraken','groups').innerText(),/Trades-Export ergänzen/);}
     await field('shared','add-files').setInputFiles([f.files[1-first],f.files[2]].map(payload));
     await field('shared','files-status').filter({hasText:'3 von 3 Dateien erkannt'}).waitFor();
    }else await open(f.files);
    if(f.files.length===3&&scenario.startsWith('bad-')){
     await field('shared','files-status').filter({hasText:/Ledger-IDs, Referenz|Gebührenwährung/}).waitFor();
     assert.ok(await save.isDisabled());assert.deepEqual(await record(),original);
     await page.locator('#editorForm').dispatchEvent('submit');
     assert.deepEqual(await record(),original);
    }else{
     await review();
     const preview=await field('shared','preview').innerText();
     for(const s of ['INVENTED-FILL-1','INVENTED-FILL-2','500 USD','tatsächlich belastet in EUR'])assert.ok(preview.includes(s),preview);
     assert.match(preview,scenario==='unknown'?/EUR-Wechselkurs unbekannt/:/0\.8 EUR je USD/);
     assert.deepEqual(await record(),original);
     const download=page.waitForEvent('download');await field('shared','backup').click();await download;
     await field('shared','approve').check();await save.click();await page.locator('#editDialog').waitFor({state:'hidden'});
     const committed=await record(),model=JSON.parse(committed.raw);
     assert.equal(committed.revision,original.revision+1);assert.deepEqual(model.positions.map(p=>p.quantityExact),orderBalances);
     assert.equal(model.bookings.filter(b=>b.type==='buy').length,2);assert.equal(model.bookings.filter(b=>b.type==='fee').length,2);
     await open(f.files);await review();assert.ok(await save.isDisabled());assert.deepEqual(await record(),committed);
     await page.locator('#cancelDialog').click();
     const exported=await page.evaluate(async m=>{
      const {backup}=await import('/src/model.js');
      return backup(m);
     },model);
     await page.locator('#backupFile').setInputFiles({name:'invented-order-backup.json',mimeType:'application/json',buffer:Buffer.from(exported)});
     await page.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
     assert.equal(await page.evaluate(async ()=>{
      const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
      const {replayJournalQuantities}=await import('/src/transactions.js');
      const db=await openPortfolioDB();
      try{return replayJournalQuantities(JSON.parse((await readPortfolioRecord(db)).raw),{includeCosts:true}).ok;}finally{db.close();}
     }),true);
     const restored=await record();assert.deepEqual(JSON.parse(restored.raw).positions.map(p=>p.quantityExact),orderBalances);
     await open(f.files);await review();assert.ok(await save.isDisabled());assert.deepEqual(await record(),restored);
    }
    assert.deepEqual(errors,[]);results.push({scenario,result:'PASS'});console.log('KRAKEN_ORDER_PASS',engine,scenario);
   }finally{await context.close();}
  }
  writeFileSync(dir+'/report-'+engine+'.json',JSON.stringify({engine,version:browser.version(),base,balances:orderBalances,results},null,2));
 }finally{await browser.close();}
}
done();
