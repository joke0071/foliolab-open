import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {checkDurableBookingUndo,checkDurableOpeningUndo,checkUndoAfterPendingRequests} from './browser-booking-durable-undo.mjs';

const origin=process.env.BOOKING_QUICK_ORIGIN||'http://127.0.0.1:4173';
const history=Array.from({length:12},(_,i)=>({4:'Einzahlung Girokonto',5:'OLD-'+i,6:'10'}));
const input=(rows,name='Kontoumsätze.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('account',rows))});
const credit=(id,amount)=>({4:'Einzahlung Girokonto',5:id,6:String(amount)});
const followup=input([...history,credit('DELTA',25)]);
const browser=await chromium.launch({executablePath:process.env.BOOKING_QUICK_CHROMIUM,args:['--no-sandbox']});
const mobile={viewport:{width:390,height:844},hasTouch:true,isMobile:true};
const context=await browser.newContext(mobile);
let page=await context.newPage();
page.setDefaultTimeout(7000);
const start=async p=>{
 await p.goto(origin+'/');
 await p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
};
const nav=p=>p.locator('#mobileNav [data-page="bookings"]').tap();
const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{
  const {raw,revision,csvImport}=await readPortfolioRecord(db);
  return {m:JSON.parse(raw),revision,csvImport};
 }finally{db.close();}
});
const expectCash=(state,balance,bookingCount)=>{
 assert.equal(state.m.bookings.length,bookingCount);
 assert.equal(state.m.positions[0].quantityExact,String(balance));
 assert.equal(state.m.externalCashFlows.reduce((total,b)=>total+Number(b.amountExactEUR),0),balance);
};
const picker=async(p,file,{keyboard=false}={})=>{
 const button=p.locator('#openCSVImport'),opening=p.waitForEvent('filechooser');
 if(keyboard){await button.focus();await p.keyboard.press('Enter');}
 else await button.tap();
 const chooser=await opening;
 await chooser.setFiles(file);
};
const ready=async(p,label)=>{try{await p.getByRole('button',{name:label,exact:true}).waitFor();}catch(error){console.error(await p.locator('#editDialog').innerText());throw error;}};
const save=(p,keyboard=false)=>keyboard?p.keyboard.press('Enter'):p.locator('#saveDialog').tap();
const closed=async p=>{try{await p.locator('#editDialog').waitFor({state:'hidden'});}catch(error){console.error(await p.locator('#editDialog').innerText());throw error;}};
const rowAction=(p,id,action)=>p.locator('[data-booking-id="'+id+'"] [data-booking-row-action="'+action+'"]');
const noOverflow=p=>p.evaluate(()=>{
 const dialog=document.querySelector('#editDialog');
 return document.documentElement.scrollWidth<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1;
});
async function armStop(p,when){
 await p.evaluate(async when=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const prior=PortfolioStorage.prototype.save;
  PortfolioStorage.prototype.save=async function(model,options){
   if(options?.bookingOperation?.kind!=='import')return prior.call(this,model,options);
   if(when==='after')await prior.call(this,model,options);
   window.csvCommitPaused=true;
   await new Promise(()=>{});
  };
 },when);
}
try{
 await context.route('**/*',route=>route.request().url().startsWith(origin)||route.request().url().startsWith('blob:')?route.continue():route.abort());
 await start(page);
 await page.reload();
 await nav(page);
 await page.evaluate(()=>navigator.serviceWorker.ready);
 await page.reload();await nav(page);
 await context.setOffline(true);
 await page.reload();await nav(page);

 const startState=await read(page);
 assert.equal(startState.m.bookings.length,0);
 await picker(page,input(history,'Januar.csv'));
 await ready(page,'Import übernehmen');
 await save(page);await closed(page);
 const prior=await read(page);
 expectCash(prior,120,12);
 assert.equal(prior.revision,startState.revision+1);

 await page.setViewportSize({width:320,height:844});
 await picker(page,followup);
 await ready(page,'Import übernehmen');
 assert.ok(await page.locator('#csvReviewHeading').isVisible());
 assert.match(await page.locator('#csvReview').innerText(),/flatex/i);
 assert.ok(await noOverflow(page),'320 CSS pixels');
 assert.deepEqual(await read(page),prior);
 await page.setViewportSize({width:390,height:844});
 assert.ok(await noOverflow(page),'390 CSS pixels');
 await save(page);await closed(page);
 const committed=await read(page);
 expectCash(committed,145,13);
 assert.equal(committed.revision,prior.revision+1);
 await page.locator('#undoBookingAction').waitFor();
 console.log('Folgeexport: 2 App-Tipps plus Dateiauswahl, offline, 1 neu/12 vorhanden, 145 EUR und 13 Buchungen.');

 await picker(page,followup,{keyboard:true});await closed(page);
 await page.getByText('Alles bereits importiert · 0 Änderungen').waitFor();
 assert.equal(await page.locator('#undoBookingAction').isVisible(),true);
 assert.deepEqual(await read(page),committed);
 console.log('Vollständiger Wiederimport: 1 App-Tipp plus Dateiauswahl, kein Schreibvorgang.');

 const delta=input([credit('NEXT',11),credit('NEXT-2',12)]);
 await picker(page,delta);await ready(page,'Import übernehmen');
 await armStop(page,'before');
 await save(page);await page.waitForFunction(()=>window.csvCommitPaused);
 await page.reload();await nav(page);
 const beforeAttempt=await read(page);
 assert.deepEqual(beforeAttempt,committed);

 await picker(page,delta);await ready(page,'Import übernehmen');
 await armStop(page,'after');await save(page);await page.waitForFunction(()=>window.csvCommitPaused);
 await page.reload();await nav(page);
 await page.locator('#undoBookingAction').waitFor();
 const recovered=await read(page);
 expectCash(recovered,168,15);
 assert.equal(recovered.revision,beforeAttempt.revision+1);
 await picker(page,delta);await closed(page);assert.deepEqual(await read(page),recovered);
 console.log('Unterbrechung vor/nach dem atomaren Schreiben: 0/2 Buchungen übernommen, Wiederimport ohne Dubletten.');

 const other=await context.newPage();await start(other);await nav(other);
 const concurrent=input([credit('CONCURRENT',7)]);
 await Promise.all([picker(page,concurrent),picker(other,concurrent)]);
 await Promise.all([ready(page,'Import übernehmen'),ready(other,'Import übernehmen')]);
 await Promise.all([save(page),save(other)]);
 await Promise.race([closed(page),closed(other)]);
 const raced=await read(page);
 expectCash(raced,175,16);
 assert.equal(raced.revision,recovered.revision+1);
 await other.close();
 await page.reload();await nav(page);

 const failing=input([credit('RETRY',5)]);
 await picker(page,failing);await ready(page,'Import übernehmen');
 await page.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(record,key){
   if(typeof key==='string'&&key.startsWith('booking-undo/'))throw new DOMException('Test-Speichergrenze','QuotaExceededError');
   return put.call(this,record,key);
  };
 });
 await save(page);await page.locator('#dialogError').getByText(/Speichergrenze/).waitFor();
 const failed=await read(page);
 assert.equal(failed.revision,raced.revision);assert.deepEqual(failed.m,raced.m);
 await page.reload();await nav(page);
 await picker(page,failing);await ready(page,'Import übernehmen');
 await page.locator('#saveDialog').evaluate(button=>{button.click();button.click();});
 await closed(page);
 const retried=await read(page);
 expectCash(retried,180,17);
 assert.equal(retried.revision,raced.revision+1);
 console.log('Konkurrierende Tabs und Doppeltipp: genau eine Revision je Stapel. Quota-Fehler: keine Buchung, erneuter Import vollständig.');

 const wrong=input([credit('UNDO',10)]);
 await picker(page,wrong);await ready(page,'Import übernehmen');await save(page);await closed(page);
 expectCash(await read(page),190,18);
 await page.locator('#undoBookingAction').tap();
 await page.getByText('Buchungsänderung rückgängig gemacht.',{exact:true}).first().waitFor();
 const reverted=await read(page);
 assert.deepEqual(reverted.m,retried.m);
 assert.equal(reverted.revision,retried.revision+2);
 console.log('Fehlimport: 1 Tipp am Ergebnis, Cash und Buchungen wieder identisch.');

 const sealed=await page.evaluate(async model=>{
  const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');
  const {createCompleteBackup}=await import('/src/complete-backup.js');
  const password='Synthetic booking quick restore password';
  await configureBackupPassword(password,password);
  return encryptWithBackupPassword(JSON.stringify(createCompleteBackup(model)));
 },retried.m);
 const restoredContext=await browser.newContext(mobile);
 try{
  const restored=await restoredContext.newPage();await start(restored);
  restored.on('dialog',d=>d.type()==='prompt'?d.accept('Synthetic booking quick restore password'):d.accept());
  await restored.locator('#backupFile').setInputFiles({name:'Backup.json',mimeType:'application/json',buffer:Buffer.from(sealed)});
  await restored.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
  await restored.locator('#restoreProgress').waitFor({state:'hidden'});
  await nav(restored);
  const restoredPrior=await read(restored);
  expectCash(restoredPrior,180,17);
  await picker(restored,failing);await closed(restored);
  assert.deepEqual(await read(restored),restoredPrior);
  await picker(restored,followup);await closed(restored);assert.deepEqual(await read(restored),restoredPrior);
 }finally{await restoredContext.close();}

 const extra=await browser.newContext(mobile);
 try{
  const p=await extra.newPage();await start(p);await nav(p);
  const empty=await read(p);
  await picker(p,input([credit('FIRST',50)]));await ready(p,'Import übernehmen');
  assert.deepEqual(await read(p),empty);
  await save(p);await closed(p);
  expectCash(await read(p),50,1);
  const imported=(await read(p)).m.bookings[0];
  assert.equal(await rowAction(p,imported.id,'edit-direct').count(),0,'native source amounts are protected');
  const purchaseIds=await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {createPosition,createAccount}=await import('/src/model.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const s=new PortfolioStorage();
   try{
    const m=await s.initialize(),cash=m.positions[0],provider=m.providers[0];
    const otherAccount=createAccount({providerId:provider.id,name:'Konto B',type:'checking'},m);
    const depot=createAccount({providerId:provider.id,name:'Depot',type:'securities'},m);
    m.accounts.push(otherAccount,depot);
    m.positions.push(createPosition({providerId:provider.id,accountId:otherAccount.id,name:'EUR',symbol:'EUR',kind:'cash',quantity:0,price:1},m));
    for(const id of ['asset-a','asset-b'])m.positions.push(createPosition({id,providerId:provider.id,accountId:depot.id,name:id,symbol:id.toUpperCase(),kind:'stock',quantity:0,price:5},m));
    executeTransaction(m,{id:'buy-b',positionId:'asset-b',cashPositionId:cash.id,type:'buy',quantity:1,date:'2025-04-03',unitPrice:5,feeEUR:1});
    executeTransaction(m,{id:'sell-b',positionId:'asset-b',cashPositionId:cash.id,type:'sell',quantity:1,date:'2025-04-04',unitPrice:5,feeEUR:1});
    executeTransaction(m,{id:'buy-a',positionId:'asset-a',cashPositionId:cash.id,type:'buy',quantity:2,date:'2025-04-05',unitPrice:5,feeEUR:2});
    executeTransaction(m,{id:'manual-typo',positionId:cash.id,type:'deposit',quantity:100,date:'2025-04-06'});
    await s.save(m);return {cash:cash.id};
   }finally{s.close();}
  });
  await p.reload();await nav(p);
  const direct=rowAction(p,'manual-typo','edit-direct');
  await direct.tap();await p.locator('[name=quantity]').fill('10');await save(p);await closed(p);
  assert.equal(await direct.evaluate(e=>document.activeElement===e),true);
  assert.equal((await read(p)).m.journalEntries.at(-1).managementAudit.originals[0].booking.quantityExact,'100');
  const corrected=await read(p);
  await rowAction(p,'manual-typo','remove-direct').tap();await p.locator('#bookingUndo').getByText(/Buchung gelöscht/).waitFor();
  await p.locator('#undoBookingAction').tap();await rowAction(p,'manual-typo','remove-direct').waitFor();
  assert.deepEqual((await read(p)).m,corrected.m);
  await rowAction(p,'manual-typo','remove-direct').tap();await p.locator('#bookingUndo').getByText(/Buchung gelöscht/).waitFor();
  await rowAction(p,'buy-a','remove-direct').tap();
  await p.locator('#bookingUndo').getByText(/Buchung gelöscht/).waitFor();
  const group=await read(p),asset=group.m.positions.find(x=>x.id==='asset-a');
  assert.equal(asset.quantityExact,'0');assert.equal(asset.costBasisExact,null);
  assert.equal(group.m.positions.find(x=>x.id===purchaseIds.cash).quantityExact,'48');
  assert.ok(!group.m.journalEntries.some(entry=>entry.id==='buy-a'));
  await rowAction(p,'buy-b','remove-direct').press('Enter');
  assert.equal(await p.locator('#saveDialog').innerText(),'Trotzdem löschen');
  assert.match(await p.locator('#dialogFields').innerText(),/Verkauf behält Menge und Erlös/);
  assert.deepEqual(await read(p),group);
  await p.locator('#cancelDialog').click();await closed(p);
  console.log('Kaufgruppen: 1 Tipp entfernt 2 Stück und 12 EUR einschließlich 2 EUR Gebühr. Abhängiger Verkauf erscheint in der Löschvorschau.');

 }finally{await extra.close();}

}finally{await context.close();await browser.close();}
await checkDurableBookingUndo(origin,process.env.BOOKING_QUICK_CHROMIUM);
await checkDurableOpeningUndo(origin,process.env.BOOKING_QUICK_CHROMIUM);
await checkUndoAfterPendingRequests(origin,process.env.BOOKING_QUICK_CHROMIUM);
