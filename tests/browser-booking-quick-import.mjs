import {selectCSVFormat} from './csv-format-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture} from './flatex-net-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {parseFlatexNativeCSV} from '../src/flatex-native.js';
import {inspectFlatexNetPairs,prepareFlatexNetPreview} from '../src/flatex-net-settlement.js';
import {reviewNativeFlatexBindings} from '../src/flatex-native-ui.js';
import {importCSV} from '../src/csv-import.js';
import {checkDurableBookingUndo,checkDurableOpeningUndo,checkUndoAfterPendingRequests} from './browser-booking-durable-undo.mjs';

const origin=process.env.BOOKING_QUICK_ORIGIN||'http://127.0.0.1:4173';
const history=Array.from({length:12},(_,i)=>'2025-01-'+String(i+2).padStart(2,'0')+';deposit;EUR;10;1;1;old-'+i);
const input=(rows,name='Kontoumsätze.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(
 ['date;type;position;quantity;price;fxRate;id',...rows].join('\n'))});
const followup=input([...history,'2025-01-15;deposit;EUR;25;1;1;delta']);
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
const picker=async(p,file,{keyboard=false,format}={})=>{
 const button=p.locator('#openCSVImport'),opening=p.waitForEvent('filechooser');
 if(keyboard){await button.focus();await p.keyboard.press('Enter');}
 else await button.tap();
 const chooser=await opening;
 if(format){
  await selectCSVFormat(p,format);
  await p.locator('#csvFile').setInputFiles(file);
 }else await chooser.setFiles(file);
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
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const m=blankModel(),provider=createProvider({name:'Testbank',type:'bank'});
  m.settings.autoRefresh=false;m.providers.push(provider);
  const account=createAccount({providerId:provider.id,name:'Konto A',type:'checking'},m);m.accounts.push(account);
  m.positions.push(createPosition({id:'cash-a',providerId:provider.id,accountId:account.id,name:'EUR',symbol:'EUR',kind:'cash',quantity:0,price:1},m));
  for(const [id,quantity] of [['manual-original',10],['manual-duplicate',10],['manual-typo',100]])
   executeTransaction(m,{id,positionId:'cash-a',type:'deposit',quantity,date:'2025-01-01'});
  const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
 });
 await page.reload();
 await nav(page);
 await page.evaluate(()=>navigator.serviceWorker.ready);
 await page.reload();await nav(page);
 await context.setOffline(true);
 await page.reload();await nav(page);

 const startState=await read(page);
 expectCash(startState,120,3);
 await picker(page,input(history,'Januar.csv'));
 await ready(page,'12 Buchungen importieren');
 await save(page);await closed(page);
 const prior=await read(page);
 expectCash(prior,240,15);
 assert.equal(prior.revision,startState.revision+1);

 await page.setViewportSize({width:320,height:844});
 await picker(page,followup);
 await ready(page,'1 Buchung importieren');
 assert.equal(await page.locator('#csvReviewHeading').innerText(),'Testbank · Konto A');
 assert.match(await page.locator('#csvReview').innerText(),/1 neue Buchung · 12 schon vorhanden/);
 assert.ok(await noOverflow(page),'320 CSS pixels');
 assert.deepEqual(await read(page),prior);
 await page.setViewportSize({width:390,height:844});
 assert.ok(await noOverflow(page),'390 CSS pixels');
 await save(page);await closed(page);
 const committed=await read(page);
 expectCash(committed,265,16);
 assert.equal(committed.revision,prior.revision+1);
 await page.locator('#bookingUndo').getByText(/1 Buchung importiert/).waitFor();
 console.log('Folgeexport: 2 App-Tipps plus Dateiauswahl, offline, 1 neu/12 vorhanden, 265 EUR und 16 Buchungen.');

 await picker(page,followup,{keyboard:true});await closed(page);
 await page.getByText('Alle 13 Buchungen schon vorhanden.').waitFor();
 assert.equal(await page.locator('#undoBookingAction').isVisible(),true);
 assert.deepEqual(await read(page),committed);
 console.log('Vollständiger Wiederimport: 1 App-Tipp plus Dateiauswahl, kein Schreibvorgang.');

 await rowAction(page,'manual-duplicate','remove-direct').tap();
 await page.locator('#bookingUndo').getByText(/Buchung gelöscht/).waitFor();
 const removed=await read(page);
 expectCash(removed,255,15);
 assert.match(await page.locator('.booking-scope').innerText(),/^15 Buchungen/);
 assert.equal(removed.revision,committed.revision+1);
 await page.locator('#undoBookingAction').focus();
 await page.keyboard.press('Enter');
 await rowAction(page,'manual-duplicate','remove-direct').waitFor();
 expectCash(await read(page),265,16);
 assert.match(await page.locator('.booking-scope').innerText(),/^16 Buchungen/);
 const edit=rowAction(page,'manual-typo','edit-direct');
 await edit.tap();
 assert.equal(await page.locator('[name=quantity]').inputValue(),'100');
 await page.locator('[name=quantity]').fill('10');
 await save(page);await closed(page);
 assert.equal(await edit.evaluate(e=>document.activeElement===e),true);
 const corrected=await read(page);
 expectCash(corrected,175,16);
 assert.equal(corrected.m.journalEntries.at(-1).managementAudit.originals[0].booking.quantityExact,'100');
 assert.deepEqual(corrected.m.snapshots,committed.m.snapshots);
 console.log('Manuelle Einzahlung: Entfernen und Rückgängig je 1 Tipp. Bearbeiten und Speichern je 1 Tipp, 100 → 10 EUR, Cash/Geldfluss −90 EUR.');

 const imported=corrected.m.bookings.find(b=>b.importSource?.externalId==='old-0');
 await rowAction(page,imported.id,'edit-direct').tap();
 await page.locator('[name=quantity]').fill('11');
 await save(page);await closed(page);
 const importedEdit=await read(page);
 expectCash(importedEdit,176,16);
 assert.equal(importedEdit.m.bookings.find(b=>b.id===imported.id).importSource.ownership,'manual');
 await picker(page,followup);
 await page.getByText('Manuell geänderte Buchung bleibt geschützt.',{exact:false}).first().waitFor();
 assert.equal(await page.locator('#saveDialog').isDisabled(),true);
 assert.deepEqual(await read(page),importedEdit);
 page.once('dialog',dialog=>dialog.accept());await page.locator('#cancelDialog').click();await closed(page);
 await page.locator('#undoBookingAction').tap();
 await page.getByText('Buchungsänderung rückgängig gemacht.',{exact:true}).first().waitFor();
 assert.deepEqual((await read(page)).m,corrected.m);
 await rowAction(page,imported.id,'remove-direct').tap();
 await page.locator('#bookingUndo').getByText(/Buchung gelöscht/).waitFor();
 const singleRemoved=await read(page);
 expectCash(singleRemoved,165,15);
 assert.deepEqual(singleRemoved.m.bookings.filter(b=>b.id!=='manual-typo'),
  corrected.m.bookings.filter(b=>b.id!==imported.id&&b.id!=='manual-typo'));
 await picker(page,followup);
 await page.getByText(/ausdrücklich gelöschte Importbuchung erneut anlegen/).first().waitFor();
 assert.equal(await page.locator('#saveDialog').isDisabled(),true);
 assert.deepEqual(await read(page),singleRemoved);
 page.once('dialog',dialog=>dialog.accept());await page.locator('#cancelDialog').click();await closed(page);
 console.log('Importierte Zeile: 1 Tipp, −10 EUR, alle übrigen Buchungen identisch, Wiederimport gesperrt.');

 const delta=input(['2025-01-17;deposit;EUR;11;1;1;next','2025-01-18;deposit;EUR;12;1;1;next-2']);
 await picker(page,delta);await ready(page,'2 Buchungen importieren');
 await armStop(page,'before');
 await save(page);await page.waitForFunction(()=>window.csvCommitPaused);
 await page.reload();await nav(page);
 const beforeAttempt=await read(page);
 assert.deepEqual(beforeAttempt,singleRemoved);

 await picker(page,delta);await ready(page,'2 Buchungen importieren');
 await armStop(page,'after');await save(page);await page.waitForFunction(()=>window.csvCommitPaused);
 await page.reload();await nav(page);
 await page.locator('#bookingUndo').getByText(/2 Buchungen importiert/).waitFor();
 const recovered=await read(page);
 expectCash(recovered,188,17);
 assert.equal(recovered.revision,beforeAttempt.revision+1);
 await picker(page,delta);await closed(page);assert.deepEqual(await read(page),recovered);
 console.log('Unterbrechung vor/nach dem atomaren Schreiben: 0/2 Buchungen übernommen, Wiederimport ohne Dubletten.');

 const other=await context.newPage();await start(other);await nav(other);
 const concurrent=input(['2025-01-19;deposit;EUR;7;1;1;concurrent']);
 await Promise.all([picker(page,concurrent),picker(other,concurrent)]);
 await Promise.all([ready(page,'1 Buchung importieren'),ready(other,'1 Buchung importieren')]);
 await Promise.all([save(page),save(other)]);
 await Promise.race([closed(page),closed(other)]);
 const raced=await read(page);
 expectCash(raced,195,18);
 assert.equal(raced.revision,recovered.revision+1);
 await other.close();
 await page.reload();await nav(page);

 const failing=input(['2025-01-20;deposit;EUR;5;1;1;fail']);
 await picker(page,failing);await ready(page,'1 Buchung importieren');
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
 await picker(page,failing);await ready(page,'1 Buchung importieren');
 await page.locator('#saveDialog').evaluate(button=>{button.click();button.click();});
 await closed(page);
 const retried=await read(page);
 expectCash(retried,200,19);
 assert.equal(retried.revision,raced.revision+1);
 console.log('Konkurrierende Tabs und Doppeltipp: genau eine Revision je Stapel. Quota-Fehler: keine Buchung, erneuter Import vollständig.');

 const wrong=input(['2025-01-21;deposit;EUR;10;1;1;wrong']);
 await picker(page,wrong);await ready(page,'1 Buchung importieren');await save(page);await closed(page);
 expectCash(await read(page),210,20);
 await page.locator('#toast').getByRole('button',{name:'Rückgängig'}).tap();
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
  expectCash(restoredPrior,200,19);
  await picker(restored,failing);await closed(restored);
  assert.deepEqual(await read(restored),restoredPrior);
  await picker(restored,followup);
  await restored.getByText(/ausdrücklich gelöschte Importbuchung erneut anlegen/).first().waitFor();
  assert.deepEqual(await read(restored),restoredPrior);
  console.log('Verschlüsselter Restore: 200 EUR, 19 Buchungen; Wiederimport unverändert, entfernte Zeile weiter gesperrt.');
 }finally{await restoredContext.close();}

 const extra=await browser.newContext(mobile);
 try{
  const p=await extra.newPage();await start(p);await nav(p);
  const first=input(['2025-04-01;deposit;EUR;50;1;1;first']);
  const empty=await read(p);
  await picker(p,first);
  await p.getByRole('heading',{name:'Konto für EUR anlegen'}).waitFor();
  await p.locator('[name=csvNewProvider]').fill('Testbank');
  await p.locator('[name=csvNewAccount]').fill('Konto A');
  await p.getByRole('button',{name:'EUR-Konto anlegen'}).tap();await ready(p,'1 Buchung importieren');
  assert.deepEqual(await read(p),empty);
  await save(p);await closed(p);
  expectCash(await read(p),50,1);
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
    await s.save(m);return {cash:cash.id};
   }finally{s.close();}
  });
  await p.reload();await nav(p);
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

  const ambiguous=input(['2025-04-06;deposit;EUR;8;1;1;ambiguous']);
  await picker(p,ambiguous);
  await p.getByRole('button',{name:'Testbank · Konto B'}).tap();
  await ready(p,'1 Buchung importieren');
  assert.deepEqual(await read(p),group);
  await save(p);await closed(p);
  const assigned=await read(p);
  assert.equal(assigned.m.positions.find(x=>x.accountId===assigned.m.accounts.find(a=>a.name==='Konto B').id).quantityExact,'8');
  assert.equal(assigned.m.positions.find(x=>x.id===purchaseIds.cash).quantityExact,'48');
  console.log('Erstimport und zwei Konten: je 3 App-Tipps plus Dateiauswahl und ggf. Texteingaben. Nur das gewählte Konto wurde gebucht.');
 }finally{await extra.close();}

 const nativeContext=await browser.newContext(mobile);
 try{
  const p=await nativeContext.newPage();await start(p);
  const {model,assignments}=fixture();
  model.settings.autoRefresh=false;model.accounts[0].name='Depot A';
  const cash=model.positions.find(position=>position.id==='cash');
  cash.quantity=1000;cash.quantityExact='1000';
  const archive=(count,changed=false)=>{
   const depot=[],cash=[];
   for(let i=1;i<=count;i++){
    const date=String(i).padStart(2,'0')+'.04.2025',details='ORDER Kauf IE00SYNTH001 '+(100+i);
    depot.push({1:date,2:date,5:'2',7:details,8:'SYN-DEPOT-'+i,9:'10'});
    cash.push({0:date,1:date,4:details,5:'SYN-CASH-'+i,6:changed&&i===1?'-22,75':'-21,75'});
   }
   return [nativeFlatexCSV('depot',depot),nativeFlatexCSV('account',cash)];
  };
  const initial=archive(12).map(parseFlatexNativeCSV),inspection=inspectFlatexNetPairs(initial);
  for(const binding of reviewNativeFlatexBindings(model,inspection.identities,assignments).contexts)
   Object.assign(assignments[binding.sourceId],{confirmed:true,accountSnapshot:binding.accountSnapshot});
  const baseline=prepareFlatexNetPreview(model,initial,assignments,{selectedIds:inspection.pairs.map(pair=>pair.id),
   openingDate:'2025-03-31',openingConfirmed:true});
  assert.equal(baseline.eligible,true,baseline.reason);importCSV(model,baseline.preview);
  const files=(changed=false)=>archive(13,changed).map((text,index)=>({name:'Flatex-'+index+'.csv',mimeType:'text/csv',buffer:Buffer.from(text)}));
  await p.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const s=new PortfolioStorage();try{await s.initialize();await s.save(model);}finally{s.close();}
  },model);
  await p.reload();await nav(p);
  await p.evaluate(()=>navigator.serviceWorker.ready);
  await p.reload();await nav(p);
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await nativeContext.setOffline(true);
  await p.reload();await nav(p);
  const before=await read(p);
  await picker(p,files(),{format:'preview'});await ready(p,'1 Buchung importieren');
  assert.equal(await p.locator('#csvReviewHeading').innerText(),'Flatex Synthetic · Depot A');
  assert.match(await p.locator('#csvReview').innerText(),/1 neue Buchung · 12 schon vorhanden/);
  assert.deepEqual(await read(p),before);
  await save(p);await closed(p);
  const outcome=await read(p);
  assert.equal(outcome.m.positions.find(x=>x.id==='etf').quantityExact,'26');
  assert.equal(outcome.m.positions.find(x=>x.id==='cash').quantityExact,'717.25');
  assert.equal(outcome.m.positions.find(x=>x.id==='etf').costBasisExact,null);
  assert.deepEqual(outcome.m.externalCashFlows,[]);assert.equal(outcome.m.bookings.length,13);
  assert.equal(outcome.revision,before.revision+1);
  await picker(p,files(),{format:'preview'});await closed(p);assert.deepEqual(await read(p),outcome);
  await picker(p,files(true),{format:'preview'});await p.locator('#flatexNativeBindings').waitFor();
  assert.equal(await p.locator('#saveDialog').isDisabled(),true);
  assert.deepEqual(await read(p),outcome);
  console.log('Flatex Depot12/Konto10: 2 App-Tipps für 1 neues von 13 Paaren, 26 Stück und 717,25 EUR. Wiederimport und geänderte Quelle ohne Schreibvorgang.');
  const emptyNative=await browser.newContext(mobile);
  try{
   const first=await emptyNative.newPage();await start(first);await nav(first);
   await picker(first,files(),{format:'preview'});
   await first.getByRole('button',{name:'Flatex-Depot anlegen'}).tap();
   await first.locator('#flatexBindingConfirm-0:checked').waitFor();
   await first.getByRole('button',{name:'Flatex-Verrechnungskonto anlegen'}).tap();
   await first.locator('#flatexBindingConfirm-1:checked').waitFor();
   assert.equal(await first.locator('#csvFile').evaluate(input=>input.files.length),2);
   const setup=await read(first);
   assert.deepEqual(setup.m.providers.map(provider=>provider.name),['Flatex']);
   assert.deepEqual(setup.m.accounts.map(account=>account.type),['securities','checking']);
   assert.equal(setup.m.bookings.length,0);
   console.log('Flatex-Erstimport: Depot und Verrechnungskonto im selben Ablauf angelegt, beide Dateien erhalten, keine Buchung ohne Anfangsbeleg.');
  }finally{await emptyNative.close();}

 }finally{await nativeContext.close();}
}finally{await context.close();await browser.close();}
await checkDurableBookingUndo(origin,process.env.BOOKING_QUICK_CHROMIUM);
await checkDurableOpeningUndo(origin,process.env.BOOKING_QUICK_CHROMIUM);
await checkUndoAfterPendingRequests(origin,process.env.BOOKING_QUICK_CHROMIUM);
