import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {cash,debits,incoming,oldDuplicate,pair,peer,portfolio,regular,settlement} from './flatex-settlement-ownership-fixture.mjs';
import {flatexSettlementWarmOrigin} from './flatex-settlement-warm-origin.mjs';
import {dismissDuplicateDepotReview,openCSVFromBookings,selectCSVFormat,undoFromBookings} from './csv-format-browser-fixture.mjs';

const warm=process.argv.includes('--warm-sw478')?await flatexSettlementWarmOrigin():null;
const base=warm?.base??new URL(process.env.P0_CSV_BASE||'http://127.0.0.1:4173/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname),'Synthetic financial tests require loopback');
const browser=await chromium.launch({executablePath:process.env.P0_CSV_CHROMIUM||'/usr/bin/chromium',
 args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
const errors=[];
const upload=files=>files.map(({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)}));
const ready=page=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const closed=page=>page.locator('#editDialog').waitFor({state:'hidden'});
const preview=async page=>{
 await page.getByRole('heading',{name:'Importvorschau',exact:true}).waitFor();
 if(!warm)await page.locator('[data-import-details] > summary').click();
};
const writes=page=>page.evaluate(()=>window.flOwnershipWrites);
const shared=(page,key)=>page.locator('[data-shared="'+key+'"]');
const flatex=(page,key)=>page.locator('[data-shared-flatex="'+key+'"]');
const read=page=>page.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{return await readPortfolioRecord(db);}finally{db.close();}
});

async function open(page,route='?page=bookings'){
 await page.goto(new URL(route,base).href);
 await ready(page);
}

async function newPage(context){
 const page=await context.newPage();
 page.setDefaultTimeout(12000);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',async dialog=>{
  if(dialog.type()==='confirm'&&/^(Eingaben verwerfen\?|Backup mit \d+ Positionen und \d+ Anbietern wiederherstellen\?)/.test(dialog.message()))
   await dialog.accept();
  else{
   errors.push('Unexpected browser dialog: '+dialog.message());
   await dialog.dismiss();
  }
 });
 await open(page);
 return page;
}

async function inProfile(run){
 warm?.previous();
 const context=await browser.newContext({viewport:{width:390,height:844},
  serviceWorkers:warm?'allow':'block',acceptDownloads:true});
 try{
  // Routing disables Chromium's HTTP cache. The warm test instead uses a
  // loopback origin, a browser DNS restriction and offline verification.
  if(!warm)await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  await context.addInitScript(()=>{
   window.flOwnershipWrites=[];
   for(const method of ['put','delete']){
    const original=IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method]=function(...args){
     const key=method==='put'?args[1]:args[0];
     if(this.name==='records'&&(key==='portfolio'||String(key).startsWith('booking-undo/')))
      window.flOwnershipWrites.push([method,key]);
     return original.apply(this,args);
    };
   }
  });
  return await run(await newPage(context),context);
 }finally{await context.close();}
}

async function seed(page){
 await page.evaluate(async model=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage();
  try{await store.initialize();await store.save(model);}finally{store.close();}
 },portfolio());
 await open(page);
}

async function picker(page,files){
 const pending=page.waitForEvent('filechooser');
 await page.locator('#openCSVImport').press('Enter');
 const chooser=await pending;
 assert.equal(chooser.isMultiple(),true);
 await chooser.setFiles(upload(files));
}

async function drop(page,files){
 await page.locator('#bookingsPage').evaluate((target,items)=>{
  const dataTransfer=new DataTransfer();
  for(const {name,text} of items)dataTransfer.items.add(new File([text],name,{type:'text/csv'}));
  target.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
 },files);
}

async function abort(page){
 await page.keyboard.press('Escape');
 await closed(page);
}

async function prepareExplicit(page,files=pair){
 await openCSVFromBookings(page);
 await selectCSVFormat(page,'shared');
 await shared(page,'files').setInputFiles(upload(files));
 await shared(page,'files-status').filter({hasText:'2 von 2 Dateien erkannt'}).waitFor();
 const bindings=page.locator('[data-flatex-binding-account]');
 assert.equal(await bindings.count(),2);
 for(const [index,binding] of (await bindings.all()).entries()){
  const label=await binding.locator('xpath=ancestor::fieldset/legend').innerText();
  await binding.selectOption(label.startsWith('Depot')?'d':'c');
  await page.locator('#flatexBindingConfirm-'+index).check();
 }
 await flatex(page,'mode').selectOption('net');
 await flatex(page,'all').click();
 await flatex(page,'date').fill('1999-01-01');
 await flatex(page,'date').dispatchEvent('change');
 await flatex(page,'opening').check();
 await shared(page,'simulate').click();
}

async function approveExplicit(page){
 await shared(page,'status').filter({hasText:'Gesamter Import geprüft'}).waitFor();
 const pending=page.waitForEvent('download');
 await shared(page,'backup').click();
 await (await pending).delete();
 await shared(page,'approve').check();
 assert.equal(await page.locator('#saveDialog').isEnabled(),true);
}

async function save(page){
 await page.locator('#saveDialog').click();
 await closed(page);
}

function assertDebits(record,expected){
 const model=JSON.parse(record.raw);
 assert.deepEqual(debits(model),expected);
 assert.equal(cash(model),String(70-19*expected.length));
 return model;
}

async function waitDuplicate(page){
 await page.getByText('Alles bereits importiert · 0 Änderungen',{exact:true}).waitFor();
 await closed(page);
}

async function pauseWriter(page){
 await page.evaluate(async()=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const original=PortfolioStorage.prototype.save;
  PortfolioStorage.prototype.save=function(...args){
   return new Promise((resolve,reject)=>{
    window.releaseFlatexWrite=()=>original.apply(this,args).then(value=>{
     window.flatexWriteResult={ok:true};
     resolve(value);
    },error=>{
     window.flatexWriteResult={ok:false,message:error.message};
     reject(error);
    });
   });
  };
 });
 await page.locator('#saveDialog').click();
 await page.waitForFunction(()=>typeof window.releaseFlatexWrite==='function');
}

async function verifyWarmUpdate(){
 for(const first of ['net','standard']){
  await inProfile(async(page,context)=>{
   await seed(page);
   await warm.assertPrevious(page);
   const renamed=[...pair].reverse().map(file=>({...file,name:'renamed-'+file.name}));
   if(first==='net'){
    await prepareExplicit(page);
    await approveExplicit(page);
   }else{
    await drop(page,renamed);
    await preview(page);
   }
   await save(page);
   await open(page);
   const oldPortfolio=await read(page);
   assertDebits(oldPortfolio,['-19']);
   if(first==='net'){
    // The exact SW478 bytes reproduce the unsafe action. Leave the
    // proposed debit unconfirmed before installing the fix.
    await picker(page,[renamed[0]]);
    await preview(page);
    assert.equal(await page.getByRole('button',{name:'Import übernehmen',exact:true}).isEnabled(),true);
    await abort(page);
    assert.deepEqual(await read(page),oldPortfolio);
   }

   await warm.upgrade(page);
   await ready(page);
   assert.deepEqual(await read(page),oldPortfolio);
   await warm.takeOffline();
   await context.setOffline(true);
   await page.reload();
   await ready(page);
   await warm.assertOfflineCandidate(page);
   if(first==='standard'){
    const priorWrites=await writes(page);
    await prepareExplicit(page,renamed);
    await shared(page,'status').filter({hasText:/vorhandenes Stück-\/Cashbein/}).waitFor();
    assert.equal(await page.locator('#saveDialog').isDisabled(),true);
    await abort(page);
    assert.deepEqual(await read(page),oldPortfolio);
    assert.deepEqual(await writes(page),priorWrites);
    await open(page);
   }
   const priorWrites=await writes(page);
   await picker(page,[renamed[0]]);
   await waitDuplicate(page);
   await drop(page,renamed);
   await dismissDuplicateDepotReview(page);
   const confirmed=await read(page);
   assertDebits(confirmed,['-19']);
   assert.deepEqual(confirmed,oldPortfolio);
   assert.deepEqual(await writes(page),priorWrites);
  });
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: exact warm SW478 → '+warm.version+', candidate asset hashes, both import orders and one debit offline.');
}

async function verifyOwnership(){
 const established=await inProfile(async page=>{
  await seed(page);
  const start=await read(page),initialWrites=await writes(page);
  for(const select of [picker,drop]){
   await select(page,[...pair,incoming]);
   await preview(page);
   assert.match(await page.locator('#csvReview').innerText(),/Flatex-Gutschrift mit Kaufreferenz/);
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await abort(page);
   assert.deepEqual(await read(page),start);
   assert.deepEqual(await writes(page),initialWrites);
  }
  await prepareExplicit(page);
  await approveExplicit(page);
  assert.deepEqual(await read(page),start);
  await save(page);
  const committed=await read(page),model=assertDebits(committed,['-19']);
  assert.equal(committed.revision,start.revision+1);
  assert.equal(model.bookings.length,1);
  assert.deepEqual([model.bookings[0].feeEUR,model.bookings[0].taxEUR,model.bookings[0].costsVerified],[null,null,false]);
  assert.deepEqual(model.externalCashFlows,[]);
  await open(page);
  const beforeRetryWrites=await writes(page);
  await picker(page,[{...pair[1],name:'renamed-02.csv'}]);
  await waitDuplicate(page);
  await drop(page,[...pair].reverse());
  await dismissDuplicateDepotReview(page);
  const confirmed=await read(page);
  assert.deepEqual(confirmed,committed);
  assert.deepEqual(await writes(page),beforeRetryWrites);

  await undoFromBookings(page);
  await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=await read(page);
  assert.equal(undone.revision,committed.revision+1);
  assert.equal(undone.raw,start.raw);
  assert.equal(undone.bookingUndo,undefined);
  return {raw:confirmed.raw,model};
 });

 await inProfile(async page=>{
  await open(page,'?page=more#moreData');
  await page.locator('#backupFile').setInputFiles({name:'synthetic-original.json',mimeType:'application/json',
   buffer:Buffer.from(established.raw)});
  await page.locator('#toast').filter({hasText:/Backup wiederhergestellt/}).waitFor();
  await open(page);
  const restored=await read(page);
  assert.deepEqual(assertDebits(restored,['-19']).bookings,established.model.bookings);
  const before=await writes(page);
  const candidates=[oldDuplicate(established.model),regular(portfolio(),[pair[1]]).draft];
  for(const candidate of candidates){
   const outcome=await page.evaluate(async({candidate,revision})=>{
    const {openPortfolioDB,commitPortfolioRecord}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB();
    try{
     await commitPortfolioRecord(db,{expectedRevision:revision,raw:JSON.stringify(candidate),confirmedActive:true,
      bookingOperation:{id:'synthetic-stale-draft',kind:'import',count:1}});
     return null;
    }catch(error){return error.message;}finally{db.close();}
   },{candidate,revision:restored.revision});
   assert.match(outcome,/Flatex-Quellkonflikt/);
  }
  assert.deepEqual(await read(page),restored);
  assert.deepEqual(await writes(page),before);

  await drop(page,[...peer,{...pair[1],name:'renamed-existing.csv'}].reverse());
  await preview(page);
  assert.deepEqual(await read(page),restored);
  await save(page);
  const withPeer=await read(page),model=assertDebits(withPeer,['-19','-19']);
  assert.equal(withPeer.revision,restored.revision+1);
  assert.deepEqual(model.bookings.find(b=>b.netSettlement),established.model.bookings[0]);
  assert.ok(model.bookings.some(b=>b.importSource?.externalId==='SYN-PEER-SETTLEMENT'));
  await picker(page,[settlement({6:'-19,01'})]);
  await preview(page);
  assert.match(await page.locator('#csvReview').innerText(),/Flatex-Altbeleg wurde geändert/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await abort(page);
  assert.deepEqual(await read(page),withPeer);
 });

 for(const winner of ['net','standard']){
  await inProfile(async(loser,context)=>{
   await seed(loser);
   const winningPage=await newPage(context),before=await read(loser);
   if(winner==='net'){
    await picker(loser,[pair[1]]);
    await preview(loser);
   }else{
    await prepareExplicit(loser);
    await approveExplicit(loser);
   }
   await pauseWriter(loser);
   if(winner==='net'){
    await prepareExplicit(winningPage);
    await approveExplicit(winningPage);
   }else{
    await drop(winningPage,[...pair].reverse());
    await preview(winningPage);
   }
   await save(winningPage);
   await open(winningPage);
   const won=await read(winningPage);
   assert.equal(won.revision,before.revision+1);
   assertDebits(won,['-19']);
   const beforeRelease=await writes(loser);
   await loser.evaluate(()=>{window.releaseFlatexWrite();});
   await loser.waitForFunction(()=>Boolean(window.flatexWriteResult));
   const stale=await loser.evaluate(()=>window.flatexWriteResult);
   assert.equal(stale.ok,false);
   assert.match(stale.message,/anderen Tab/);
   // The UI responds to the stale save without storing an extra revision.
   await loser.waitForFunction(()=>[...document.querySelectorAll('#csvReviewStatus,#bookingImportResult,#dialogError,#toast')]
    .some(node=>/anderen Tab|Alles bereits importiert/i.test(node.textContent)));
   assert.deepEqual(await read(winningPage),won);
   assert.deepEqual(await writes(loser),beforeRelease);

   if(winner==='standard'){
    await prepareExplicit(winningPage);
    await shared(winningPage,'status').filter({hasText:/vorhandenes Stück-\/Cashbein/}).waitFor();
    assert.equal(await winningPage.locator('#saveDialog').isDisabled(),true);
    await abort(winningPage);
    assert.deepEqual(await read(winningPage),won);
   }
  });
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: picker and drop, both cross-path CAS races, current-revision collision guard, portable restore, exact Undo, distinct equal debit and trio hold.');
}

try{
 if(warm)await verifyWarmUpdate();
 else await verifyOwnership();
}finally{
 await browser.close();
 await warm?.close();
}
