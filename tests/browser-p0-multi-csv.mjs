import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium,firefox,webkit} from 'playwright';
import * as rd2Identity from './ap43-rd2-identity-fixture.mjs';
import {backup,blankModel,createAccount,createPosition,createProvider,safeImport} from '../src/model.js';
import {decryptPasswordBackup} from '../src/backup-vault.js';
import {acceptHistory,checkpointHistory,historyPreview,portableWalletHistory} from '../src/wallet-history-state.js';
import {replayWalletHistory} from '../src/wallet-history-core.js';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {ledgerModel,ledgerEvidence} from './ledger-live-fixture.mjs';
import {confirmUnifiedBitcoin,previewUnifiedBitcoin} from '../src/unified-bitcoin.js';
import {runImportBatchUndo} from './browser-import-batch-undo.mjs';
import {runLinkedRemoval} from './browser-linked-removal.mjs';
import {stoppableOrigin} from './browser-local-offline.mjs';
import {manageList} from './browser-management-mode.mjs';
import {portfolioExternalFlows} from '../src/performance.js';
import {bitpanda,csvFile,depot,ethIn,flatexCash,kraken,ledger,reward,six} from './p0-multi-csv-fixture.mjs';
import {complete,conflictingLegacy,fee,funding,rd2CSV,transfer} from './ap43-rd2-fixture.mjs';
import {ambiguousComponents,inlineFeeComponent,linkedComponents,missingEvidence,missingThird,reverseSimultaneous,simultaneous} from './ap43-rd3-fixture.mjs';
import {assertClosing,completeRows,csv as rd4CSV,partialRows,stake as rd4Stake,independentReward as rd4Reward} from './ap43-rd4-fixture.mjs';
import {cryptoCredit,custodyDeposit,earlyCash,lateBuy,laterFiat,manualEarn,manualPositions,oneBuy,
 replayLateBuy,replayLateCash,replayLateSale,unresolvedFiat} from './ap43-rd4-audit-fixture.mjs';
import {amounts,assertFiatCreditJournal,chargedCredit,creditCSV,reference as fiatCreditReference} from './ap43-rd4-fiat-credit-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

const base=process.env.P0_CSV_BASE||'http://127.0.0.1:4173/';
const require=createRequire(import.meta.url);
const engines={chromium,firefox,webkit};
const backupPassword='Synthetisches P0-Backup-Passwort';
const backupKey='synthetischer-backup-api-key';
const labels={
 apply:'Import übernehmen',duplicate:'Alles bereits importiert · 0 Änderungen',partial:/Eindeutige Vorgänge übernehmen · \d+ offenlassen/,
};
const substantive=model=>({
 providers:model.providers,accounts:model.accounts,
 positions:model.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]).sort(),
 bookings:model.bookings,source:model.csvSourceState,journal:model.journalEntries,
});
const economics=model=>{
 const restore=safeImport(model);
 const {costs}=replayJournalQuantities(restore,{includeCosts:true});
 return {
  accounts:restore.accounts.map(a=>[a.id,a.name,a.currency]).sort(),
  assets:restore.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]).sort(),
  settlements:restore.bookings.map(b=>[b.id,b.feeEUR,b.amountExactEUR,b.transferGroupId??null]).sort(),
  lots:[...costs].map(([id,result])=>[id,result.lots.map(lot=>[lot.quantityExact,lot.costBasisExact,lot.origin])]).sort(),
  evidence:restore.journalEntries.filter(entry=>entry.evidenceIds).map(entry=>[entry.id,[...entry.evidenceIds].sort()]).sort(),
  source:restore.csvSourceState&&{
   bindings:[...restore.csvSourceState.bindings].sort((a,b)=>a.key.localeCompare(b.key)),
   links:[...restore.csvSourceState.links].sort((a,b)=>a.key.localeCompare(b.key)),
  },
 };
};

async function run(name){
 const browser=await engines[name].launch(name==='chromium'?{executablePath:process.env.P0_CSV_CHROMIUM,args:['--no-sandbox']}:{});
 const origin=await stoppableOrigin(base);
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 await context.addInitScript({path:require.resolve('axe-core/axe.min.js')});
 await context.addInitScript(()=>{
  const put=IDBObjectStore.prototype.put,transactions=new WeakMap();
  window.importWrites=[];
  let next=0;
  IDBObjectStore.prototype.put=function(value,key){
   if(key==='portfolio'||String(key).startsWith('booking-undo/')){
    if(!transactions.has(this.transaction))transactions.set(this.transaction,++next);
    window.importWrites.push({key,transaction:transactions.get(this.transaction)});
   }
   return put.call(this,value,key);
  };
 });
 let page=await context.newPage();
 const writes=()=>page.evaluate(()=>window.importWrites);
 const jsErrors=[];
 const watch=target=>{
  target.setDefaultTimeout(9000);
  target.on('pageerror',error=>jsErrors.push(error.message));
 };
 watch(page);
 const app=path=>new URL(path,origin.url).href;
 const open=async target=>{
  const response=await target.goto(app('?page=bookings'));
  await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  return response;
 };
 const closed=(target=page)=>target.locator('#editDialog').waitFor({state:'hidden'});
 const picker=async(files,key=false,target=page)=>{
  const pending=target.waitForEvent('filechooser');
  const button=target.locator('#openCSVImport');
  if(key){await button.focus();await target.keyboard.press('Enter');}else await button.click();
  const chooser=await pending;
  assert.ok(chooser.isMultiple());
  await chooser.setFiles(files);
 };
 const drop=async files=>{
  await page.locator('#bookingsPage').evaluate((target,files)=>{
   const dataTransfer=new DataTransfer();
   for(const {name,mimeType,buffer} of files)dataTransfer.items.add(new File([new Uint8Array(buffer.data)],name,{type:mimeType}));
   target.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
  },files.map(f=>({...f,buffer:f.buffer.toJSON()})));
 };
 const read=(target=page)=>target.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const {raw,revision,bookingUndo}=await readPortfolioRecord(db);
   return {model:JSON.parse(raw),revision,bookingUndo};
  }finally{db.close();}
 });
 const seed=(m=blankModel(),target=page)=>target.evaluate(async ({raw,settings})=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {safeImport}=await import('/src/model.js');
  const model=safeImport(JSON.parse(raw));model.settings={...settings,autoRefresh:'off'};
  const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
 },{raw:backup(m,{includeHistory:true}),settings:m.settings});
 const reset=async(model)=>{await seed(model);await open(page);};
 const save=async(label=labels.apply,key=false,target=page)=>{
  const button=target.getByRole('button',{name:label,exact:typeof label==='string'});
  if(key){await button.focus();await target.keyboard.press('Enter');}else await button.click();
  await closed(target);
  await target.locator('#bookingUndo').getByText('Import übernommen ·',{exact:true}).waitFor();
 };
 const undo=async previous=>{
  await page.locator('#undoBookingAction').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('status').filter({hasText:/rückgängig gemacht|zurückgenommen/i}).waitFor();
  const after=await read();
  assert.equal(substantive(after.model).bookings.length,previous.model.bookings.length);
  assert.deepEqual(substantive(after.model),substantive(previous.model));
 };
 let passwordConfigured=false;
 const exportThroughUI=async({encrypted=false,full=false}={})=>{
  await page.goto(app('?page=more#moreData'));
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  if(encrypted){
   await page.locator('#backupPasswordSetup > summary').click();
   if(!passwordConfigured){
    await page.locator('#backupPassword').fill(backupPassword);
    await page.locator('#backupPasswordConfirm').fill(backupPassword);
    await page.locator('#saveBackupPassword').click();
    await page.locator('#backupPasswordStatus').filter({hasText:'Backup-Passwort eingerichtet'}).waitFor();
    passwordConfigured=true;
   }
   await page.locator('#fullBackupIncludeSettings').setChecked(full);
   await page.locator('#fullBackupIncludeHistory').setChecked(full);
  }
  const [file]=await Promise.all([
   page.waitForEvent('download'),
   page.locator(encrypted?'#exportEncryptedBackup':'#exportBackup').click(),
  ]);
  return {name:file.suggestedFilename(),mimeType:'application/json',buffer:await readFile(await file.path())};
 };
 const restoreThroughUI=async(target,file)=>{
  await target.goto(app('?page=more#moreData'));
  await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await target.locator('#backupFile').setInputFiles(file);
  await target.locator('#toast').getByText(/Backup wiederhergestellt/).waitFor();
  await target.locator('#restoreProgress').waitFor({state:'hidden'});
  await open(target);
 };
 const cleanProfile=async action=>{
  const clean=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  clean.on('dialog',dialog=>dialog.type()==='prompt'?dialog.accept(backupPassword):dialog.accept());
  try{
   const target=await clean.newPage();target.setDefaultTimeout(9000);
   await open(target);
   const empty=await read(target);
   assert.equal(empty.revision,1);
   assert.deepEqual(empty.model.accounts,[]);
   assert.equal(empty.bookingUndo,undefined);
   await action(target,empty);
  }finally{await clean.close();}
 };
 const readDisk=target=>target.evaluate(async()=>{
  const {openPortfolioDB}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const store=db.transaction('records').objectStore('records');
   const get=request=>new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
   });
   return await Promise.all([get(store.getAllKeys()),get(store.getAll())]);
  }finally{db.close();}
 });
 const preview=(target=page)=>target.getByRole('heading',{name:'Importvorschau',exact:true}).waitFor();
 const deleteControl=async id=>{
  await page.goto(app('?page=more#moreAccounts'));
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const detail=page.locator('[data-account-evidence="'+id+'"]');
  await detail.locator('xpath=../..').locator(':scope > summary').click();
  await detail.locator(':scope > summary').click();
  return detail;
 };
 const noOverflow=()=>page.evaluate(()=>{
  const dialog=document.querySelector('#editDialog'),body=document.querySelector('#dialogFields');
  return document.documentElement.scrollWidth<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1&&body.scrollWidth<=body.clientWidth+1;
 });
 const focused=locator=>locator.evaluate(node=>node===document.activeElement);
 const tabTo=async(locator,key='Tab')=>{
  for(let step=0;step<30;step++){
   if(await focused(locator))return;
   await page.keyboard.press(key);
  }
  assert.fail('Nicht per Tab erreicht: '+locator);
 };
 const mobileImport=async(files,before,amount,{resolve=false}={})=>{
  const opener=page.getByRole('button',{name:'CSV importieren',exact:true});
  await tabTo(opener,await focused(page.locator('#undoBookingAction'))?'Shift+Tab':'Tab');
  const pending=page.waitForEvent('filechooser');
  assert.ok(await focused(opener));
  await page.keyboard.press('Enter');
  const chooser=await pending;
  assert.ok(chooser.isMultiple());
  await chooser.setFiles(files);
  await preview();
  const heading=page.getByRole('heading',{name:'Importvorschau',exact:true});
  assert.ok(await focused(heading));
  assert.deepEqual(await read(),before);
  await page.keyboard.press('Tab');
  assert.ok(await focused(page.locator('#csvReview summary').first()),'Tab führt vom Vorschautitel zur ersten Vorschauaktion');
  if(resolve){
   const conflict=page.locator('[data-import-case] > summary').filter({hasText:/Beleg wurde geändert|Altbeleg/});
   await tabTo(conflict);
   await page.keyboard.press('Enter');
   const retain=page.getByRole('button',{name:'Gespeicherten Beleg behalten'});
   await page.keyboard.press('Tab');
   assert.ok(await focused(retain));
   await page.keyboard.press('Enter');
   assert.ok(await focused(heading));
   assert.match(await page.locator('#csvReviewStatus').ariaSnapshot(),/0 offen/);
   assert.deepEqual(await read(),before);
  }
  const value=page.locator('.native-import-preview li > span').filter({hasText:amount});
  assert.ok(await value.isVisible());
  assert.ok(await noOverflow());
  assert.ok(await value.evaluate(element=>{
   const range=document.createRange();range.selectNodeContents(element);
   const dialog=document.querySelector('#editDialog').getBoundingClientRect();
   return [...range.getClientRects()].every(rect=>rect.width>0&&rect.left>=dialog.left&&rect.right<=dialog.right);
  }));
  await page.evaluate(()=>{
   window.importAnnouncements=[];
   const observer=new MutationObserver(records=>{
    const changed=new Set(records.map(({target})=>(target.parentElement&&target.nodeType===Node.TEXT_NODE?target.parentElement:target)
     .closest('[role="status"],[aria-live="polite"]')).filter(Boolean));
    for(const status of changed)if(!status.matches('.hidden,[hidden]')&&status.textContent.includes('Import übernommen'))
     window.importAnnouncements.push({text:status.textContent,modal:document.querySelector('#editDialog').open});
   });
   observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden']});
   window.stopImportAnnouncements=()=>observer.disconnect();
  });
  await tabTo(page.getByRole('button',{name:labels.apply,exact:true}));
  await page.keyboard.press('Enter');
  await closed();
  await page.waitForFunction(()=>document.activeElement?.id==='openCSVImport');
  const undoButton=page.locator('#bookingUndo').getByRole('button',{name:'Rückgängig'});
  await undoButton.waitFor();
  const after=await read();
  assert.equal(after.revision,before.revision+1);
  assert.equal(after.bookingUndo.revision,after.revision);
  assert.match(await undoButton.ariaSnapshot(),/button "Rückgängig"/);
  const status=page.getByRole('status').filter({hasText:'Import übernommen'});
  assert.equal(await status.count(),1);
  assert.match(await status.ariaSnapshot(),/Import übernommen\. Du kannst den Import rückgängig machen\./);
  assert.deepEqual(await page.evaluate(()=>{
   window.stopImportAnnouncements();
   return window.importAnnouncements;
  }),[{text:'Import übernommen. Du kannst den Import rückgängig machen.',modal:false}]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  return {after,undoButton};
 };
 const undoFromKeyboard=async(undoButton,before)=>{
  await tabTo(undoButton);
  await page.keyboard.press('Enter');
  await page.getByRole('status').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=await read();
  assert.equal(undone.revision,before.revision+2);
  assert.deepEqual(undone.model,before.model);
  assert.equal(await page.locator('#undoBookingAction').isVisible(),Boolean(before.bookingUndo));
  await page.waitForFunction(id=>document.activeElement?.id===id,before.bookingUndo?'undoBookingAction':'openCSVImport');
 };
 const verifyKrakenSourceIdentity=async()=>{
  const {original,duplicate,changed,foreign,otherBranch,bittrRepeat,balance,quantity,fee}=rd2Identity;
  const blank=await read(),initialDisk=await readDisk(page);
  await picker(original);await preview();
  await page.getByText('+'+balance+' S',{exact:true}).waitFor();
  assert.deepEqual(await readDisk(page),initialDisk);
  await save();
  const imported=await read(),stored=await readDisk(page),afterWrites=await writes();
  assert.equal(imported.revision,blank.revision+1);
  assert.deepEqual(imported.model.bookings.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in',quantity],['fee',fee]]);
  assert.equal(imported.model.csvSourceState.links.length,1);
  for(const openFiles of [files=>picker(files,true),drop]){
   await openFiles([changed,foreign]);await preview();
   assert.match(await page.locator('#csvReviewStatus').textContent(),/1 neue Buchung ·.*1 offen/);
   await page.getByText('+37 EUR',{exact:true}).waitFor();
   assert.match(await page.locator('[data-import-case] > summary').textContent(),/Ledger-ID.*widersprüchliche Quellfelder/);
   assert.deepEqual(await readDisk(page),stored);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),stored);
   assert.deepEqual(await writes(),afterWrites);
  }
  await picker(duplicate);await closed();
  await page.locator('#bookingImportResult').getByText(labels.duplicate,{exact:true}).waitFor();
  assert.deepEqual(await readDisk(page),stored);
  await undo(blank);
  const undone=await readDisk(page),undoneWrites=await writes();
  await drop([otherBranch,original]);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/1 neue Buchung ·.*2 offen/);
  await page.getByText('+0.75 ETH',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-import-case] > summary').filter({hasText:/Ledger-ID.*widersprüchliche Quellfelder/}).count(),2);
  assert.deepEqual(await readDisk(page),undone);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),undone);
  assert.deepEqual(await writes(),undoneWrites);
  await picker(bittrRepeat);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen ·.*0 offen/);
  await page.getByText('Dateien und Formatdetails',{exact:true}).click();
  const bittrSource=page.locator('[data-csv-profile=bittr]');
  assert.match(await bittrSource.innerText(),/2 Quellzeilen/);
  await bittrSource.getByText('1 Formatbefunde',{exact:true}).click();
  await bittrSource.getByText('Zeile 4 · Identische Wiederholung eines Bittr-Kaufbelegs.',{exact:true}).waitFor();
  assert.deepEqual(await readDisk(page),undone);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),undone);
  assert.deepEqual(await writes(),undoneWrites);
  console.log(name+' AP43.RD.2 · Kraken-Ledger-ID, Bittr-Zeilenstatus, exakte Mengen, Wiederimport und Vorschau');
 };
 const verifyKrakenGroupReview=async()=>{
  const before=await read(),disk=await readDisk(page),beforeWrites=await writes();
  for(const select of [files=>picker(files,true),drop]){
   await select([missingThird]);await preview();
   await page.getByText('+14.25 EUR',{exact:true}).waitFor();
   await page.getByText('+0.31223 ETH',{exact:true}).waitFor();
   await page.getByText('Kraken-Buchungsgruppen und Quellsalden',{exact:true}).click();
   const primary=page.locator('[data-import-group]').filter({has:page.locator(':scope > summary').filter({hasText:'Zeile 4'})});
   await primary.locator('summary').click();
   assert.match(await primary.locator('[data-import-primary]').innerText(),/Primärursache · Quellsaldo/);
   const follow=page.locator('[data-import-group]').filter({has:page.locator(':scope > summary').filter({hasText:'Zeile 5'})});
   await follow.locator('summary').click();
   for(const text of ['Gruppenmitglieder','Vorgänger im Quellbereich','Folgebefund zu','Dokumentierter Mengenanker'])
    await follow.getByText(text,{exact:true}).waitFor();
   await follow.getByText(/35\.625 EUR/).waitFor();
   await follow.getByText('Lotursprung offen. Kostenbasis offen. EUR-Bewertung offen.',{exact:true}).waitFor();
   assert.equal(await follow.locator('[data-import-primary]').count(),0);
   assert.deepEqual(await readDisk(page),disk);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),disk);
   assert.deepEqual(await writes(),beforeWrites);
  }
  await picker(missingThird);await preview();await save(labels.partial);
  const partial=await read(),partialDisk=await readDisk(page);
  assert.equal(partial.revision,before.revision+1);
  const eth=partial.model.positions.find(p=>p.symbol==='ETH');
  const ethBookings=partial.model.bookings.filter(b=>b.positionId===eth.id);
  assert.deepEqual(ethBookings.map(b=>[b.type,b.quantityExact,b.amountExactEUR]).sort(),[['deliver_in','0.31234',null],['fee','0.00011',null]]);
  await drop([missingEvidence,missingThird]);await preview();
  await page.getByText('+42.75 EUR',{exact:true}).waitFor();
  assert.match(await page.locator('#csvReviewStatus').innerText(),/6 neue Buchungen ·.*2 offen/);
  assert.deepEqual(await readDisk(page),partialDisk);
  await save(labels.partial);
  const resolved=await read(),resolvedDisk=await readDisk(page),resolvedWrites=await writes();
  assert.equal(resolved.revision,partial.revision+1);
  assert.deepEqual(resolved.model.positions.map(p=>[p.kind==='cash'?p.currency:p.symbol,p.quantityExact]).sort(),[['ETH','0.31223'],['EUR','57']]);
  assert.deepEqual(resolved.model.bookings.filter(b=>b.positionId===eth.id),ethBookings);
  await picker([{...missingThird,name:'Teilreihe-Kopie.csv'},missingEvidence]);await preview();
  assert.match(await page.locator('#csvReviewStatus').innerText(),/0 neue Buchungen ·.*2 offen/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),resolvedDisk);
  assert.deepEqual(await writes(),resolvedWrites);
  await reset();
  console.log(name+' AP43.RD.3 · Gruppenursache, Saldoanker, Nachlieferung und Abbruch über Picker und Drop');
 };
 const verifyKrakenSimultaneousScopes=async()=>{
  const disk=await readDisk(page),beforeWrites=await writes();
  for(const select of [files=>picker(files,true),drop]){
   for(const [file,status,expected,reason] of [
    [simultaneous,/2 neue Buchungen ·.*3 offen/,['+0.71307 ETH'],/Folgebefund/],
    [linkedComponents,/2 neue Buchungen ·.*4 offen/,['+0.0903 BTC','+1.27 ADA'],/Folgebefund/],
    [ambiguousComponents,/1 neue Buchung ·.*4 offen/,['+0.425 SOL'],/mehrere vollständige Reihenfolgen/],
    [inlineFeeComponent,/1 neue Buchung ·.*2 offen/,['+0.06 BTC'],/Drittgebühr ohne eigenen exakt abgleichbaren Saldobeleg/],
   ]){
    await select([file]);await preview();
    assert.match(await page.locator('#csvReviewStatus').innerText(),status);
    const balances=page.locator('h4').filter({hasText:'Saldoänderungen je Konto'}).locator('xpath=following-sibling::*[1]');
    assert.deepEqual((await balances.locator('span').allTextContents()).flatMap(text=>text.split(' · ')).sort(),expected.sort());
    assert.ok(await page.locator('[data-import-case] > summary').filter({hasText:reason}).count()>0);
    await page.getByText('Kraken-Buchungsgruppen und Quellsalden',{exact:true}).click();
    assert.equal(await page.getByText('Dokumentierter Mengenanker',{exact:true}).count(),0);
    assert.deepEqual(await readDisk(page),disk);
    await page.locator('#cancelDialog').click();await closed();
    assert.deepEqual(await readDisk(page),disk);
    assert.deepEqual(await writes(),beforeWrites);
   }
  }
  await picker(simultaneous);await preview();await save(labels.partial);
  const stored=await read(),after=await readDisk(page),afterWrites=await writes();
  assert.deepEqual(stored.model.positions.map(p=>[p.symbol,p.quantityExact]),[['ETH','0.71307']]);
  assert.deepEqual(stored.model.bookings.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in','0.71324'],['fee','0.00017']]);
  await drop([reverseSimultaneous]);await preview();
  assert.match(await page.locator('#csvReviewStatus').innerText(),/0 neue Buchungen ·.*3 offen/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),after);
  assert.deepEqual(await writes(),afterWrites);
  await reset();
  console.log(name+' AP43.RD.3 · Zeitgleiche Quellbereiche, transitive Beine, Drittgebühr und Wiederwahl über Picker und Drop');
 };
 const verifyBitpandaFieldRoles=async()=>{
  const blank=await read(),beforeWrites=await writes();
  const cases=[
   [transfer,'RD2-Referenz.csv','Zeile 5 · Optionale Referenzwährung ungeklärt. Asset market price currency (Spalte 10).'],
   [fee,'RD2-Gebühr.csv','Zeile 5 · Positive Gebühr ohne belegte Währung oder belegtes Asset. Fee asset (Spalte 14).'],
  ];
  for(const [row,name,expected] of cases){
   const file=csvFile(name,rd2CSV([row,funding]));
   for(const openFile of [f=>picker(f,true),f=>drop([f])]){
    await openFile(file);await preview();
    assert.match(await page.locator('#csvReviewStatus').textContent(),/1 neue Buchung.*1 offen/);
    assert.equal(await page.getByRole('button',{name:labels.partial}).isVisible(),true);
    await page.getByText('Dateien und Formatdetails',{exact:true}).click();
    const source=page.locator('[data-csv-profile="bitpanda"]');
    assert.match(await source.innerText(),/2 Quellzeilen/);
    const rows=source.locator('details').filter({hasText:'1 Formatbefunde'});
    await rows.locator('summary').click();
    assert.deepEqual(await rows.locator('li').allTextContents(),[expected]);
    assert.deepEqual(await read(),blank);
    await page.keyboard.press('Escape');await closed();
    assert.deepEqual(await read(),blank);
    assert.deepEqual(await writes(),beforeWrites);
   }
  }
  const valid=csvFile('RD2-Vollständig.csv',complete);
  await picker(valid,true);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen.*0 offen/);
  assert.deepEqual(await read(),blank);
  await save(labels.apply,true);
  const booked=await read(),bookedWrites=await writes();
  assert.equal(booked.revision,blank.revision+1);
  assert.deepEqual(booked.model.positions.map(p=>[p.symbol,p.quantityExact,p.costBasisExact]).sort(),[
   ['ETH','3.25','83.2'],['EUR','100.875',null],
  ]);
  await drop([csvFile('RD2-Uneindeutig.csv',conflictingLegacy)]);await preview();
  assert.match(await page.locator('#csvReview').innerText(),/Dieselbe Bitpanda-ID enthält widersprüchliche Quellfelder/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.getByText('Dateien und Formatdetails',{exact:true}).click();
  await page.getByText('2 Formatbefunde',{exact:true}).click();
  assert.deepEqual(await page.locator('[data-csv-profile="bitpanda"] details li').allTextContents(),[5,6].map(line=>
   'Zeile '+line+' · Widersprüchliche ID-Zeilen; keine automatische Auflösung.'));
  await page.keyboard.press('Escape');await closed();
  await drop([valid]);await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await read(),booked);
  assert.deepEqual(await writes(),bookedWrites);
  const file=await exportThroughUI();
  await cleanProfile(async(target,empty)=>{
   await restoreThroughUI(target,file);
   const restored=await read(target);
   assert.deepEqual(restored.model,booked.model);
   await picker(valid,false,target);await closed(target);
   await target.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
   assert.deepEqual(await read(target),restored);
   await target.locator('#undoBookingAction').click();
   await target.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
   assert.deepEqual(substantive((await read(target)).model),substantive(empty.model));
  });
  await open(page);await undo(blank);
  console.log(name+' AP43.RD.2 · Bitpanda-Feldrollen und Quellzeilen über Picker, Drop, Abbruch, Wiederimport, Restore und Undo');
 };
 const verifyBitpandaRD4=async()=>{
  const full=csvFile('RD4-Vollständig.csv',rd4CSV(completeRows));
  const partial=csvFile('RD4-Gruppenprüfung.csv',rd4CSV(partialRows));
  const routes=[f=>picker(f,true),f=>drop([f])];
  for(const [index,openFile] of routes.entries()){
   const hasOpen=index===1,file=hasOpen?partial:full,reselect=routes[1-index];
   const before=await readDisk(page),modelBefore=await read(),beforeWrites=await writes();
   await openFile(file);await preview();
   assert.match(await page.locator('#csvReviewStatus').innerText(),hasOpen?/13 neue Buchungen.*4 offen/:/12 neue Buchungen.*0 offen/);
   assert.deepEqual(await readDisk(page),before);
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),before);
   assert.deepEqual(await writes(),beforeWrites);
   await openFile(file);await preview();
   await save(hasOpen?labels.partial:labels.apply,true);
   const after=await read(),afterDisk=await readDisk(page),afterWrites=await writes();
   assert.equal(after.revision,modelBefore.revision+1);
   assertClosing(after.model,{partial:hasOpen});
   await reselect(file);
   if(hasOpen){
    await preview();
    assert.match(await page.locator('#csvReviewStatus').innerText(),/0 neue Buchungen.*4 offen/);
    assert.equal(await page.locator('#saveDialog').isVisible(),false);
    await page.keyboard.press('Escape');
   }else await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
   await closed();
   assert.deepEqual(await readDisk(page),afterDisk);
   assert.deepEqual(await writes(),afterWrites);
   await undo(modelBefore);
  }
  await reset();
  console.log(name+' AP43.RD.4 · Bitpanda-Gruppen, exakte Endbestände und FIFO über Picker und Drop');
 };
 const verifyBitpandaAudit=async()=>{
  const operationCounts=async expected=>{
   await page.getByText('Bitpanda-Vorgänge',{exact:true}).click();
   assert.deepEqual(await page.locator('details').filter({has:page.getByText('Bitpanda-Vorgänge',{exact:true})})
    .locator('ul li').allTextContents(),expected);
  };
  const file=csvFile('RD4-Audit-Gutschrift.csv',rd4CSV([unresolvedFiat,laterFiat,oneBuy,cryptoCredit,rd4Reward]));
  for(const openFile of [f=>picker(f,true),f=>drop([f])]){
   await reset();
   const before=await read(),disk=await readDisk(page),beforeWrites=await writes();
   await openFile(file);await preview();
   assert.match(await page.locator('#csvReviewStatus').innerText(),/3 neue Buchungen.*2 offen/);
   await operationCounts(['3 automatisch zugeordnet','0 bereits vorhanden','0 im Eröffnungsbestand enthalten',
    '0 ohne Bestandswirkung','2 offene Quellvorgänge']);
   assert.deepEqual(await readDisk(page),disk);
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),disk);
   assert.deepEqual(await writes(),beforeWrites);
   await openFile(file);await preview();
   await save(labels.partial,true);
   const after=await read();
   assert.equal(after.revision,before.revision+1);
   assert.deepEqual(after.model.positions.map(p=>[p.symbol,p.quantityExact]).sort(),
    [['BNB','0.5'],['DOT','0.187500000000000001'],['EUR','95']]);
   assert.equal(replayJournalQuantities(after.model,{includeCosts:true}).costs.get(after.model.positions.find(p=>p.symbol==='BNB').id).costBasisExact,null);
   await undo(before);
  }
  await reset(manualEarn());
  const earnStake={...rd4Stake,'In/Out':'incoming'};
  const earnUnstake={...rd4Stake,'Transaction ID':'RD4-AUDIT-EARN-RETURN','Transaction Type':'transfer(unstake)',
   Timestamp:'2017-02-08T08:38:12Z','In/Out':'outgoing','Amount Asset':'0.25'};
  const movement=csvFile('RD4-Audit-Earn.csv',rd4CSV([earnStake,earnUnstake]));
  const before=await read();
  await picker(movement,true);await preview();
  for(const [label,value] of [['Bitpanda · Spotkonto','rd4-audit-spot'],['Bitpanda · Earn-Konto','rd4-audit-earn']]){
   await page.getByText(label+' zuordnen',{exact:true}).click();
   await page.locator('details').filter({has:page.getByText(label+' zuordnen',{exact:true})})
    .locator('select[data-import-account]').selectOption(value);
  }
  assert.match(await page.locator('#csvReviewStatus').innerText(),/2 neue Buchungen.*0 offen/);
  assert.deepEqual(await read(),before);
  await save(labels.apply,true);
  const booked=await read();
  assert.equal(booked.model.accounts.length,2);
  assert.deepEqual(booked.model.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]).sort(),
   [['earn','1.5','150'],['spot','0.75','75']]);
  const incoming=csvFile('RD4-Audit-Zielwallet.csv',rd4CSV([custodyDeposit]));
  for(const openFile of [f=>picker(f,true),f=>drop([f])]){
   const disk=await readDisk(page);
   await openFile(incoming);await preview();
   assert.match(await page.locator('#csvReview').innerText(),/Krypto-Zugang benötigt einen belegten Zielbereich/);
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),disk);
  }
  await drop([movement]);await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await read(),booked);
  await undo(before);
  await reset(manualPositions([
   {id:'cash',openingDate:'2017-02-03',boundary:'end',quantity:'150'},
   {id:'spot',openingDate:'2017-02-03',boundary:'end',quantity:'1'},
  ]));
  const beforeOpening=await read();
  await drop([csvFile('RD4-Audit-Start.csv',rd4CSV([oneBuy,lateBuy]))]);await preview();
  assert.match(await page.locator('#csvReviewStatus').innerText(),/1 neue Buchung.*0 offen/);
  await operationCounts(['1 automatisch zugeordnet','0 bereits vorhanden','1 im Eröffnungsbestand enthalten',
   '0 ohne Bestandswirkung','0 offene Quellvorgänge']);
  await save(labels.apply,true);
  assert.deepEqual((await read()).model.positions.map(p=>[p.id,p.quantityExact]).sort(),[['cash','50'],['spot','2']]);
  await undo(beforeOpening);
  await reset();
  await picker(csvFile('RD4-Audit-Spaeter.csv',rd4CSV([replayLateCash,replayLateBuy,replayLateSale])));await preview();
  await save(labels.apply);
  const disk=await readDisk(page),beforeRetroactive=await writes();
  await drop([csvFile('RD4-Audit-Frueher.csv',rd4CSV([earlyCash,oneBuy]))]);await preview();
  assert.match(await page.locator('#csvReviewStatus').innerText(),/0 neue Buchungen.*2 offen/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.keyboard.press('Escape');await closed();
  assert.deepEqual(await readDisk(page),disk);
  assert.deepEqual(await writes(),beforeRetroactive);
  await reset();
  console.log(name+' AP43.RD.4 Audit · getrennte Gutschrift, manuelles Earn und belegte Eröffnungsgrenze über Picker und Drop');
 };
 const verifyBitpandaFiatCredit=async()=>{
  const file=csvFile('Labor-EUR.csv',creditCSV);
  const unknown=csvFile('Labor-USD.csv',krakenCSV([{txid:'LAB-USD-BEECH',refid:'LAB-USD-FUND',time:'2018-04-11 12:34:00',
   type:'deposit',subtype:'',subclass:'fiat',asset:'USD',amount:'27.375',fee:'0',balance:'27.375',feecurrency:'USD'}]));
  const card=page.locator('[data-fiat-credit-card]').filter({hasText:'Labor-EUR.csv · Zeile 6'});
  const confirm=async({reference=fiatCreditReference,net=amounts.net}={})=>{
   if(!await card.locator('input').first().isVisible())await card.locator('summary').click();
   await card.getByLabel('Transaktionsreferenz laut Anbieterbeleg').fill(reference);
   await card.getByLabel('Brutto laut Beleg in EUR').fill(amounts.gross);
   await card.getByLabel('Gebühr laut Beleg in EUR').fill(amounts.fee);
   await card.getByLabel('Wallet-Gutschrift laut Beleg in EUR').fill(net);
   await card.getByRole('checkbox').check();
   await card.getByRole('button',{name:'Anbieterbeleg abgleichen'}).click();
  };
  for(const [index,route] of [picker,drop].entries()){
   const reselect=index===0?drop:picker;
   await reset();
   const start=await read(),disk=await readDisk(page),beforeWrites=await writes();
   await route([file,unknown]);await preview();
   assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen/);
   await card.locator('summary').click();
   const referenceField=card.getByLabel('Transaktionsreferenz laut Anbieterbeleg');
   await referenceField.fill(fiatCreditReference);
   await referenceField.press('Enter');
   assert.equal(await page.locator('#editDialog').isVisible(),true);
   assert.deepEqual(await readDisk(page),disk);
   await confirm({reference:'LAB-EUR-FERN'});
   await page.getByText('Anbieterbeleg muss zur selben Referenz, zum EUR-Wallet und zu Brutto, Gebühr und Netto der Quellzeile passen.').waitFor();
   await confirm({net:'171.37499'});
   assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen/);
   await confirm();
   await card.getByText(/Beleg bestätigt.*171\.375 EUR/).waitFor();
   await page.getByText(/gesondert belegte EUR-Wallet-Belastung und eindeutige Reihenfolge/).waitFor();
   await page.getByText(/offener EUR-Bewertung \(UNKNOWN\)/).waitFor();
   assert.match(await page.locator('#csvReviewStatus').textContent(),/5 neue Buchungen.*2 offen/);
   assert.deepEqual(await readDisk(page),disk);
   await card.getByRole('button',{name:'Belegbestätigung entfernen'}).click();
   assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen/);
   await confirm();
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),disk);
   assert.deepEqual(await writes(),beforeWrites);
   await route([file,unknown]);await preview();
   await confirm();
   await save(labels.partial,true);
   const stored=await read(),after=await readDisk(page),afterWrites=await writes();
   assert.equal(stored.revision,start.revision+1);
   assert.equal(afterWrites.slice(beforeWrites.length).filter(write=>write.key==='portfolio').length,1);
   assertFiatCreditJournal(stored.model);
   const usd=stored.model.positions.find(position=>position.currency==='USD');
   assert.equal(usd.quantityExact,'27.375');
   assert.ok(stored.model.journalEntries.some(entry=>entry.postings.some(posting=>
    posting.positionId===usd.id&&posting.amountBookEURExact==='UNKNOWN')));
   await reselect([file,unknown]);await preview();
   assert.match(await page.locator('#csvReviewStatus').textContent(),/0 neue Buchungen.*2 offen/);
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.keyboard.press('Escape');await closed();
   await reselect([csvFile('Labor-Korrektur.csv',rd4CSV([{...chargedCredit,'Amount Asset':'0.5'}]))]);await preview();
   await page.getByText('Gespeicherter Bitpanda-Beleg ist geändert, unvollständig oder widersprüchlich.').waitFor();
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),after);
   assert.deepEqual(await writes(),afterWrites);
   await undo(start);
   const restored=await read();
   assert.equal(restored.revision,stored.revision+1);
   assert.deepEqual(restored.model.externalCashFlows,start.model.externalCashFlows);
  }
  console.log(name+' AP43.RD.4 · Beleggebundene EUR-Gutschrift über Picker und Drop mit atomarer Übernahme und Undo');
 };
 context.on('dialog',async dialog=>{
  if(dialog.type()==='confirm')await dialog.accept();else await dialog.dismiss();
 });
 try{
  await open(page);
  await reset();
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await open(page);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await verifyKrakenSourceIdentity();
  await verifyKrakenSimultaneousScopes();
  await verifyKrakenGroupReview();
  await verifyBitpandaFieldRoles();
  await verifyBitpandaRD4();
  await verifyBitpandaAudit();
  await verifyBitpandaFiatCredit();
  const initial=ledger('Januar.csv',[reward]);
  const secondReward={...reward,'Operation Date':'2025-02-01T04:00:00Z','Operation Hash':'b'.repeat(64)};
  const update=ledger('Februar.csv',[reward,secondReward]);
  const correction=ledger('Februar mit geändertem Altbeleg.csv',[{...reward,'Operation Amount':'0.0004'},secondReward]);
  for(const width of [320,390]){
   await page.setViewportSize({width,height:844});
   await reset();
   const blank=await read();
   assert.equal(blank.model.bookings.length,0);
   const first=await mobileImport(initial,blank,'+0.0003 BTC');
   await undoFromKeyboard(first.undoButton,blank);
   const original=await mobileImport(initial,await read(),'+0.0003 BTC');
   const single=await mobileImport(update,original.after,'+0.0003 BTC');
   assert.equal(single.after.model.bookings.length,2);
   await undoFromKeyboard(single.undoButton,original.after);
   const beforeConflict=await read();
   const conflict=await mobileImport(correction,beforeConflict,'+0.0003 BTC',{resolve:true});
   assert.equal(conflict.after.model.bookings.length,2);
   await undoFromKeyboard(conflict.undoButton,beforeConflict);
  }
  console.log(name+' Alltag · Erstimport, Einzelupdate und Altbelegkonflikt mit Tastatur und Undo bei 320/390 CSS-px');
  await reset();
  const empty=await read(),initialWrites=await writes();
  await drop(six);await preview();
  assert.equal(await page.locator('#dialogFields #csvReviewHeading').evaluate(node=>node===document.activeElement),true);
  assert.match(await page.locator('#csvReviewStatus').ariaSnapshot(),/2 verknüpfte Transfers/);
  assert.equal(await page.locator('#csvReview details').last().getAttribute('open'),null);
  await page.locator('#csvReview details').last().locator('summary').click();
  assert.equal(await page.locator('#csvReview [data-csv-profile]').count(),6);
  assert.deepEqual(await read(),empty);
  for(const width of [320,390]){
   await page.setViewportSize({width,height:844});
   assert.ok(await noOverflow(),name+' horizontal overflow at '+width);
   assert.deepEqual(await page.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{
    type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa'],
   }})).violations.map(v=>[v.id,v.nodes.map(n=>n.target)])),[]);
  }
  await page.keyboard.press('Escape');
  await closed();assert.deepEqual(await read(),empty);
  assert.deepEqual(await writes(),initialWrites);
  await picker(six,true);await preview();await save(labels.apply,true);
  const all=await read();
  assert.equal(all.revision,empty.revision+1);
  const commitWrites=(await writes()).slice(initialWrites.length);
  assert.equal(commitWrites.length,2);
  assert.equal(new Set(commitWrites.map(write=>write.transaction)).size,1);
  assert.equal(all.model.providers.length,5);
  const m=safeImport(all.model),quantities=symbol=>m.positions.filter(p=>(p.kind==='cash'?p.currency:p.symbol)===symbol).map(p=>p.quantityExact).sort();
  assert.deepEqual(quantities('EUR'),['0','40','78.24999999']);
  assert.deepEqual(quantities('BTC'),['0','0.0251']);
  assert.deepEqual(quantities('ETH'),['0.125','0.99','2']);
  const etf=m.positions.find(p=>p.isin==='IE00SYNTH001');
  assert.equal(etf.costBasisExact,'21.75000001');
  assert.equal(m.bookings.find(b=>b.positionId===etf.id).feeEUR,1.75000001);
  const costs=replayJournalQuantities(m,{includeCosts:true}).costs;
  const incoming=m.bookings.filter(b=>b.type==='deliver_in'&&b.transferGroupId);
  assert.equal(incoming.length,2);
  assert.deepEqual(incoming.map(b=>costs.get(b.positionId).lots.filter(lot=>lot.costBasisExact!==null)
   .map(lot=>lot.costBasisExact)).sort(),[['40'],['500','300']]);
  assert.deepEqual(portfolioExternalFlows(m).map(flow=>flow.amountExactEUR).sort(),['100','100','300','500']);
  assert.equal(m.journalEntries.filter(entry=>entry.source==='ledger-live-csv-v1'&&entry.postings.some(p=>p.role==='income')).length,1);
  await drop(six);await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await read(),all);
  assert.deepEqual((await writes()).slice(initialWrites.length),commitWrites);
  await undo(empty);
  await drop(six);await save();
  assert.deepEqual(economics((await read()).model),economics(all.model));
  console.log(name+' A · Drop, Tastaturpicker, Gebühren, Salden, Lots, Ledger-Reward, kein Vorab-Write');

  for(const pair of [[depot,flatexCash],[kraken(),ledger('Ledger-Eingang.csv',[ethIn])]]){
   await reset();await picker(pair);await save();
   const together=economics((await read()).model);
   for(const order of [pair,[...pair].reverse()]){
    await reset();await picker(order[0]);await save();
    const first=await read();
    const file=await exportThroughUI();
    await open(page);
    const followUp=async(target,empty,download,withUndo)=>{
     await restoreThroughUI(target,download);
     const before=await read(target);
     assert.equal(before.revision,empty.revision+1);
     assert.notEqual(before.revision,first.revision);
     assert.deepEqual(before.model,first.model);
     if(withUndo)assert.deepEqual(before.bookingUndo,{revision:before.revision,entries:first.bookingUndo.entries});
     else assert.equal(before.bookingUndo,undefined);
     await picker(order[1],false,target);await preview(target);
     assert.match(await target.locator('#csvReviewStatus').textContent(),/[1-9] ergänzte[r]? Gegenbeleg/);
     await save(labels.apply,false,target);
     const second=await read(target);assert.deepEqual(economics(second.model),together);
     await picker(order,false,target);await closed(target);
     await target.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
     assert.deepEqual(await read(target),second);
     await target.locator('#undoBookingAction').click();
     await target.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
     assert.deepEqual((await read(target)).model,before.model);
    };
    await cleanProfile((target,empty)=>followUp(target,empty,file,true));
    if(order[0]===depot){
     const legacy=JSON.parse(file.buffer);
     delete legacy.importUndo;
     await cleanProfile((target,empty)=>followUp(target,empty,{...file,buffer:Buffer.from(JSON.stringify(legacy))},false));
    }
   }
  }
  const scanned=ledgerEvidence(ledgerModel()),receipts={receipts:scanned.purchaseEvidence.receipts,operations:[]};
  const scanPreview=previewUnifiedBitcoin(scanned,receipts,'wallet');
  const recorded=confirmUnifiedBitcoin(scanned,receipts,'wallet',{
   baseline:scanPreview.baseline,confirmed:true,externalFunding:true,
  });
  await reset(recorded);
  const proofBefore=await read(),proof=ledger('Wallet-Gegenbeleg.csv',[{}]);
  await picker(proof);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/0 neue Buchungen · 1 ergänzter Gegenbeleg/);
  assert.match(await page.locator('#csvReview').innerText(),/Keine Saldoänderung/);
  assert.deepEqual(await read(),proofBefore);
  await save();
  const proofAfter=await read();
  assert.equal(proofAfter.model.purchaseEvidence.bitcoinLedger.length,1);
  assert.equal(proofAfter.model.bookings.length,proofBefore.model.bookings.length);
  assert.deepEqual(proofAfter.model.positions,proofBefore.model.positions);
  await picker(proof);await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await read(),proofAfter);
  await undo(proofBefore);
  console.log(name+' B · UI-Backup in leere Profile, beide Reihenfolgen, älteres Backup ohne Undo, Gegenbelege und Wiederimport');

  const history=historyPreview({replay:replayWalletHistory({events:[event()],streams:[stream()]})},{
   id:'p0-wallet-history',chain:'eth',walletKey:'synthetic-wallet',acceptedAt:NOW,
  });
  const conflicting=checkpointHistory(acceptHistory(blankModel(),history),{
   id:'resume-only',chain:'eth',walletKey:'synthetic-wallet',provider:'synthetic',filter:'all',updatedAt:NOW,
  });
  conflicting.settings.alphaVantageKey=backupKey;
  const flatex=createProvider({name:'Flatex AT',type:'broker'});
  conflicting.providers.push(flatex);
  for(const id of ['Depot Nord','Depot Süd'])conflicting.accounts.push(createAccount({providerId:flatex.id,type:'securities',name:id},conflicting));
  await reset(conflicting);
  const original=ledger('Original.csv',[reward]);
  await picker(original);await save();
  const beforeC=await read();
  const changed=ledger('Geänderter-Beleg.csv',[{...reward,'Operation Amount':'0.0004'}]);
  const rival={...ethIn,'Account xpub':'second-account','Account Name':'Ledger Zweitkonto','Operation Hash':'e'.repeat(64)};
  const candidates=ledger('Zwei-ETH-Eingänge.csv',[ethIn,rival]);
  const stack=[depot,kraken(false,'USD'),candidates,changed,bitpanda];
  await drop(stack);await preview();
  await page.getByText('Flatex AT · Depot zuordnen',{exact:true}).click();
  assert.equal(await page.getByLabel('Flatex AT · Depot').locator('option').count(),3);
  await page.getByText('Mehrere mögliche Transferpartner.',{exact:true}).click();
  assert.equal(await page.getByLabel('Transfer-Gegenbuchung wählen').locator('option').count(),3);
  assert.match(await page.locator('#csvReview').innerText(),/Beleg wurde geändert|Altbeleg/);
  assert.match(await page.locator('#csvReview').innerText(),/UNKNOWN/);
  assert.deepEqual(await read(),beforeC);
  await save(labels.partial);
  const partial=await read();
  assert.equal(partial.model.bookings.some(b=>b.type==='deliver_out'||b.type==='deliver_in'),false);
  assert.equal(partial.model.positions.find(p=>p.currency==='USD').quantityExact,'40');
  assert.equal(partial.model.bookings.find(b=>b.type==='buy').amountExactEUR,null);
  await undo(beforeC);

  await picker(stack);await preview();
  await page.getByText('Flatex AT · Depot zuordnen',{exact:true}).click();
  await page.getByLabel('Flatex AT · Depot').selectOption({label:'Flatex AT · Depot Nord'});
  await page.getByText('Mehrere mögliche Transferpartner.',{exact:true}).click();
  await page.getByLabel('Transfer-Gegenbuchung wählen').selectOption({index:1});
  await page.getByText(/Beleg wurde geändert|Altbeleg/).first().click();
  await page.getByRole('button',{name:'Gespeicherten Beleg behalten'}).click();
  await save();
  const resolved=await read();
  assert.ok(resolved.model.bookings.some(b=>b.transferGroupId?.startsWith('csv-transfer-confirmed-')));
  assert.ok(resolved.model.positions.some(p=>p.isin==='IE00SYNTH001'&&p.accountId===conflicting.accounts[0].id));
  const describedHistory=portableWalletHistory(conflicting.walletHistory);
  const scoped=(state,full)=>{
   const {walletHistory,...rest}=state.model;
   return full?{...rest,walletHistory:portableWalletHistory(walletHistory)}:rest;
  };
  const exportedBefore=full=>JSON.parse(backup(safeImport(scoped(beforeC,full)),{
   includeHistory:full,omitRetiredTotals:true,
  }));
  const plain=await exportThroughUI();
  const unencrypted=JSON.parse(plain.buffer);
  assert.deepEqual(unencrypted.importUndo.before,exportedBefore(false));
  assert.equal(unencrypted.walletHistory,undefined);
  assert.ok(!plain.buffer.includes(backupKey));
  const encryptedDefault=await exportThroughUI({encrypted:true});
  const minimal=JSON.parse(await decryptPasswordBackup(JSON.parse(encryptedDefault.buffer),backupPassword));
  assert.equal(minimal.configuration,undefined);
  assert.equal(minimal.walletHistory,undefined);
  assert.deepEqual(minimal.data.importUndo,unencrypted.importUndo);
  const encryptedFull=await exportThroughUI({encrypted:true,full:true});
  assert.ok(!encryptedFull.buffer.includes(backupKey));
  const full=JSON.parse(await decryptPasswordBackup(JSON.parse(encryptedFull.buffer),backupPassword));
  assert.equal(full.configuration.settings.alphaVantageKey,backupKey);
  assert.deepEqual(full.walletHistory,describedHistory);
  assert.deepEqual(full.data.importUndo.before,exportedBefore(true));
  assert.equal(full.data.importUndo.before.settings.alphaVantageKey,'');
  for(const [file,includeHistory] of [[plain,false],[encryptedFull,true]]){
   await cleanProfile(async(target,empty)=>{
    await restoreThroughUI(target,file);
    const restored=await read(target);
    assert.deepEqual(restored.model,scoped(resolved,includeHistory));
    assert.equal(restored.revision,empty.revision+1);
    assert.deepEqual(restored.bookingUndo,{revision:restored.revision,entries:[resolved.bookingUndo.entries.at(-1)]});
    const [,values]=await readDisk(target);
    assert.equal(values.find(record=>record.schemaVersion===1).settings.alphaVantageKey,includeHistory?backupKey:'');
    await target.locator('#undoBookingAction').click();
    await target.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
    const undone=await read(target);
    assert.deepEqual(undone,{model:scoped(beforeC,includeHistory),revision:restored.revision+1,bookingUndo:undefined});
    await target.locator('#bookingUndo').waitFor({state:'hidden'});
    await picker(original,false,target);await closed(target);
    await target.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
    assert.deepEqual(await read(target),undone);
    await picker(bitpanda,false,target);await save(labels.apply,false,target);
    assert.ok((await read(target)).model.positions.some(p=>p.symbol==='BTC'));
   });
  }
  await cleanProfile(async(target,empty)=>{
   await target.goto(app('?page=more#moreData'));
   await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   const {importUndo}=unencrypted;
   const outcome=await target.evaluate(async ({expectedRevision,raw,importUndo})=>{
    const {openPortfolioDB,commitPortfolioRecord}=await import('/src/atomic-storage.js');
    const {blankModel,backup,createProvider}=await import('/src/model.js');
    const db=await openPortfolioDB();
    try{
     const m=blankModel();m.providers.push(createProvider({name:'Zweittab gewinnt',type:'bank'}));
     const winner=commitPortfolioRecord(db,{expectedRevision,raw:backup(m),settings:m.settings,
      bookingOperation:{kind:'import',id:'local-winner'},csvImport:null});
     const restore=commitPortfolioRecord(db,{expectedRevision,raw,settings:m.settings,csvImport:null,importUndo});
     const [committed,rejected]=await Promise.allSettled([winner,restore]);
     return [committed.status,rejected.status,rejected.reason?.message];
    }finally{db.close();}
   },{expectedRevision:empty.revision,raw:plain.buffer.toString(),importUndo});
   assert.deepEqual(outcome,['fulfilled','rejected','Portfolio wurde in einem anderen Tab geändert. Bitte Daten neu laden.']);
   const afterConflict=await readDisk(target);
   assert.deepEqual(afterConflict[0],['booking-undo/local-winner','portfolio']);
   assert.equal((await read(target)).model.providers[0].name,'Zweittab gewinnt');
   await target.locator('#backupFile').setInputFiles(plain);
   await target.locator('#toast').filter({hasText:/in einem anderen Tab geändert/}).waitFor();
   assert.deepEqual(await readDisk(target),afterConflict);
   await target.reload();
   await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   await target.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
     const request=put.call(this,value,key);
     if(key==='portfolio'&&value.bookingUndo){
      this.transaction.abort();
      IDBObjectStore.prototype.put=put;
     }
     return request;
    };
   });
   await target.locator('#backupFile').setInputFiles(plain);
   await target.locator('#toast').filter({hasText:/abgebrochen/}).waitFor();
   assert.deepEqual(await readDisk(target),afterConflict);
   const invalid=structuredClone(unencrypted);
   invalid.importUndo.before.accounts=[];
   await target.locator('#backupFile').setInputFiles({...plain,buffer:Buffer.from(JSON.stringify(invalid))});
   await target.locator('#toast').filter({hasText:/Konto|Konten/}).waitFor();
   assert.deepEqual(await readDisk(target),afterConflict);
   const expired=structuredClone(unencrypted);
   expired.importUndo.operation.createdAt-=25*60*60*1000;
   await restoreThroughUI(target,{...plain,buffer:Buffer.from(JSON.stringify(expired))});
   assert.deepEqual((await read(target)).model,scoped(resolved,false));
   assert.deepEqual((await readDisk(target))[0],['portfolio']);
  });
  await open(page);
  await undo(beforeC);
  console.log(name+' Backup · JSON und Vollbackup, exakter Vorzustand mit einem Klick, Wiederimport, Restore-CAS und Abbruch');

  // The pending draft meets a newer CAS revision and requires another confirmation.
  await picker(bitpanda);await preview();
  const tab=await context.newPage();await open(tab);
  const other=safeImport(beforeC.model);
  other.providers.push(createProvider({name:'Zweittab',type:'bank'}));
  await seed(other,tab);
  const concurrent=await read(tab);
  await page.locator('#saveDialog').click();
  await page.getByRole('status').filter({hasText:/Aktualisierte Vorschau/}).waitFor();
  assert.deepEqual(await read(),concurrent);
  await save();await tab.close();

  // Fail the real IndexedDB transaction while the write is still pending.
  await picker(depot);await preview();
  await page.getByText('Flatex AT · Depot zuordnen',{exact:true}).click();
  await page.getByLabel('Flatex AT · Depot').selectOption({label:'Flatex AT · Depot Nord'});
  const beforeAbort=await read();
  await page.evaluate(()=>{
   const prior=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    const req=prior.call(this,value,key);
    if(key==='portfolio'){this.transaction.abort();IDBObjectStore.prototype.put=prior;}
    return req;
   };
  });
  await page.locator('#saveDialog').click();
  await page.locator('#dialogError:not(.hidden)').waitFor();
  assert.deepEqual(await read(),beforeAbort);
  await page.locator('#cancelDialog').click();await closed();
  console.log(name+' C · Inline-Konflikte, Teilübernahme, UNKNOWN, Zweittab und Transaktionsabbruch');

  await reset();await picker([original,bitpanda]);await save();
  const isolated=safeImport((await read()).model),asset=isolated.positions.find(p=>p.symbol==='BTC');
  const bank=createProvider({name:'Andere Bank',type:'bank'});isolated.providers.push(bank);
  const account=createAccount({providerId:bank.id,name:'Anderes Konto',type:'checking'},isolated);isolated.accounts.push(account);
  isolated.positions.push(createPosition({id:'independent-eur',name:'EUR',kind:'cash',quantity:0,
   price:1,accountId:account.id,providerId:bank.id},isolated));
  executeTransaction(isolated,{id:'later-deposit',positionId:'independent-eur',date:'2025-01-09',type:'deposit',quantity:'15'});
  await reset(isolated);
  const beforeDelete=await read(),remove=await deleteControl(asset.accountId);
  await remove.getByRole('button',{name:'Konto löschen'}).click();
  const confirmAccount=page.getByRole('button',{name:'Löschen',exact:true});
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    const request=put.call(this,value,key);
    if(String(key).startsWith('booking-undo/')){
     IDBObjectStore.prototype.put=put;
     this.transaction.abort();
    }
    return request;
   };
  });
  await confirmAccount.click();
  await page.locator('#dialogError:not(.hidden)').waitFor();
  assert.deepEqual(await read(),beforeDelete,'Abort during the undo snapshot put rolls back both records');
  await confirmAccount.click();
  await closed();
  await page.locator('#toast').filter({hasText:'Konto gelöscht · Rückgängig'}).waitFor();
  const deleted=await read();
  assert.equal(deleted.revision,beforeDelete.revision+1);
  assert.equal(deleted.model.accounts.some(a=>a.id===asset.accountId),false);
  assert.deepEqual(deleted.model.bookings,beforeDelete.model.bookings.filter(b=>b.accountId!==asset.accountId));
  assert.equal(deleted.model.positions.find(p=>p.id==='independent-eur').quantityExact,'15');
  const undoRemoval=async previous=>{
   await page.locator('#toast').getByRole('button',{name:'Rückgängig'}).click();
   await page.locator('#toast').filter({hasText:/rückgängig gemacht/}).waitFor();
   assert.deepEqual(substantive((await read()).model),substantive(previous.model));
  };
  await undoRemoval(beforeDelete);

  await reset();await picker([kraken(),ledger('Ledger-Transfer.csv',[ethIn])]);await save();
  const transfer=safeImport((await read()).model);
  const partner=transfer.bookings.find(b=>b.type==='deliver_out');
  const target=transfer.bookings.find(b=>b.type==='deliver_in');
  executeTransaction(transfer,{id:'wallet-sale',positionId:target.positionId,date:'2025-01-03',type:'sell',quantity:'0.5',unitPrice:'30'});
  await reset(transfer);
  const wallet=await deleteControl(partner.accountId);
  await wallet.getByRole('button',{name:'Konto löschen'}).click();
  const blockedRemoval=async previous=>{
   const dialog=page.locator('#editDialog');
   assert.match(await dialog.innerText(),/Löschen gesperrt/);
   assert.ok(await dialog.locator('#linkedRemovalConflicts a').first().isVisible());
   assert.ok(await dialog.locator('#saveDialog').isHidden());
   await dialog.getByRole('button',{name:'Schließen',exact:true}).last().click();await closed();
   assert.deepEqual(await read(),previous);
  };
  const detach=async previous=>{
   const dialog=page.locator('#editDialog');
   assert.match(await dialog.innerText(),/exakter Menge und Kostenbasis UNKNOWN/);
   assert.match(await dialog.innerText(),/Verkauf behält Menge und Erlös/);
   await dialog.getByRole('button',{name:'Trotzdem löschen',exact:true}).click();
   await closed();
   const after=await read(),m=safeImport(after.model);
   assert.equal(after.revision,previous.revision+1);
   const p=m.positions.find(p=>p.id===target.positionId);
   assert.equal(p.quantityExact,'1.5');
   assert.equal(p.costBasisExact,null);
   assert.equal(p.realizedPnLExact,null);
   assert.equal(m.bookings.find(b=>b.id===target.id).transferGroupId,undefined);
   assert.equal(m.bookings.find(b=>b.id==='wallet-sale').quantityExact,'0.5');
   assert.equal(replayJournalQuantities(m,{includeCosts:true}).costs.get(p.id).lots[0].costBasisExact,null);
   await undoRemoval(previous);
  };
  await blockedRemoval(await read());

  await page.goto(app('?page=positions'));
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await manageList(page,'positions');
  await page.locator('[data-position-select="'+partner.positionId+'"]').check();
  await page.locator('[data-action="preview-removal"]').click();
  await blockedRemoval(await read());

  await open(page);
  await page.locator('[data-booking-id="'+partner.id+'"] [data-booking-row-action="remove-direct"]').click();
  await detach(await read());

  const purchaseSource=kraken();
  await reset();await picker(purchaseSource);await save();
  const basis=safeImport((await read()).model),buy=basis.bookings.find(b=>b.type==='buy');
  executeTransaction(basis,{id:'dependent-sale',positionId:buy.positionId,date:'2025-01-10',type:'sell',quantity:'0.5',unitPrice:'30'});
  await reset(basis);
  const purchased=await read();
  await page.locator('[data-booking-id="'+buy.id+'"] [data-booking-row-action="remove-direct"]').click();
  const confirm=page.locator('#editDialog');
  assert.match(await confirm.innerText(),/Verkauf behält Menge und Erlös/);
  await confirm.getByRole('button',{name:'Trotzdem löschen',exact:true}).click();
  await closed();
  const sold=await read(),remaining=safeImport(sold.model);
  assert.equal(sold.revision,purchased.revision+1);
  assert.equal(remaining.positions.find(p=>p.id===buy.positionId).quantityExact,'-2.51');
  assert.equal(remaining.positions.find(p=>p.id===buy.positionId).realizedPnLExact,null);
  assert.equal(remaining.positions.find(p=>p.kind==='cash'&&p.currency==='EUR').quantityExact,'100');
  assert.ok(replayJournalQuantities(remaining,{includeCosts:true}).ok);
  await picker(purchaseSource);await preview();
  assert.match(await page.locator('#csvReview').innerText(),/Wiederimport bleibt gesperrt/);
  assert.ok(await page.locator('#saveDialog').isHidden());
  assert.deepEqual(await read(),sold);
  await page.locator('#cancelDialog').click();await closed();
  await undoRemoval(purchased);
  await reset(safeImport(sold.model));
  const deletionBackup=await exportThroughUI();
  await cleanProfile(async target=>{
   await restoreThroughUI(target,deletionBackup);
   const restored=await read(target);
   assert.deepEqual(restored.model,sold.model);
   await picker(purchaseSource,false,target);await preview(target);
   assert.match(await target.locator('#csvReview').innerText(),/Wiederimport bleibt gesperrt/);
   assert.ok(await target.locator('#saveDialog').isHidden());
   assert.deepEqual(await read(target),restored);
  });
  console.log(name+' D · isoliertes Konto und Einzelbuchungen rückgängig gemacht; verknüpftes Konto und Position geschützt; UNKNOWN und Wiederimport-Schutz');

  const next=ledger('Februar-Reward.csv',[reward,{...reward,'Operation Date':'2025-02-01T04:00:00Z','Operation Hash':'b'.repeat(64)}]);
  for(const width of [320,390]){
   await reset(isolated);
   const dependent=await read();
   await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
   await origin.setOffline(true);
   await page.close();
   page=await context.newPage();watch(page);
   await page.setViewportSize({width,height:844});
   assert.ok((await open(page)).fromServiceWorker());
   await picker(original,true);await closed();
   await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
   assert.ok(await focused(page.locator('#openCSVImport')));
   assert.deepEqual(await read(),dependent);
   const offline=await mobileImport(next,dependent,'+0.0003 BTC');
   assert.equal(offline.after.model.bookings.filter(b=>b.type==='reward'&&b.positionId===asset.id).length,2);
   assert.ok((await page.reload()).fromServiceWorker());
   await offline.undoButton.waitFor();
   assert.deepEqual(await read(),offline.after);
   await undoFromKeyboard(offline.undoButton,dependent);
   await origin.setOffline(false);
  }
  assert.deepEqual(jsErrors,[]);
  console.log(name+' Alltag · 320/390 CSS-px, Offline-Neustart, Fokus, Live-Regionen');
 }catch(error){
  console.error(name,await page.locator('#editDialog').innerText(),await page.locator('#toast').innerText(),jsErrors);
  throw error;
 }finally{await browser.close();await origin.stop();}
}

for(const engine of (process.env.P0_CSV_ENGINES||'chromium,firefox,webkit').split(',')){
 await run(engine);
 if(['127.0.0.1','localhost'].includes(new URL(base).hostname)){
  await runImportBatchUndo(engine,base);
  await runLinkedRemoval(engine,base);
 }
}
