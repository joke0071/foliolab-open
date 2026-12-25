import {dismissDuplicateDepotReview} from './csv-format-browser-fixture.mjs';
import {mixedSettlementView} from './browser-first-csv.mjs';
import {activeMinimumBrowser} from './browser-active-minimum.mjs';
import {ledgerDebitPicker} from './browser-ledger-debit-roles.mjs';
import {flatexQuantityBrowser} from './browser-flatex-quantity.mjs';
import {csvValuationBrowser} from './browser-csv-valuation.mjs';
import {allocationRows,krakenDiagnosisFile,rewards} from './ap43-rd5-kraken-diagnosis-fixture.mjs';
import {assertClosing,completeRows,csv as rd4CSV,partialRows,stake as rd4Stake,independentReward as rd4Reward} from './ap43-rd4-fixture.mjs';
import {cryptoCredit,custodyDeposit,earlyCash,lateBuy,laterFiat,manualEarn,manualPositions,oneBuy,
 replayLateBuy,replayLateCash,replayLateSale,unresolvedFiat} from './ap43-rd4-audit-fixture.mjs';
import {ambiguousComponents,inlineFeeComponent,linkedComponents,missingEvidence,missingThird,reverseSimultaneous,simultaneous} from './ap43-rd3-fixture.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,firefox,webkit} from 'playwright';
import {backup,blankModel,createAccount,createPosition,createProvider,safeImport} from '../src/model.js';
import {decryptPasswordBackup} from '../src/backup-vault.js';
import {acceptHistory,checkpointHistory,historyPreview,portableWalletHistory} from '../src/wallet-history-state.js';
import {replayWalletHistory} from '../src/wallet-history-core.js';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {ledgerModel,ledgerEvidence} from './ledger-live-fixture.mjs';
import {confirmUnifiedBitcoin,previewUnifiedBitcoin} from '../src/unified-bitcoin.js';
import {firstCSV,csvCashCoverage} from './browser-first-csv.mjs';
import {runReplayStorage} from './browser-ap43-rd10-replay.mjs';
import {runImportBatchUndo} from './browser-import-batch-undo.mjs';
import {runLinkedRemoval} from './browser-linked-removal.mjs';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';
import {stoppableOrigin} from './browser-local-offline.mjs';
import {manageList} from './browser-management-mode.mjs';
import {portfolioExternalFlows} from '../src/performance.js';
import {bitpanda,bitpandaCreditFile,bitpandaCreditRow,bitpandaCreditWallet,bitpandaDependentPurchase,bittr,csvFile,independentWalletFile,
 depot,deferredPair,ethIn,failedSolanaFee,flatexCash,kraken,ledger,reward,six,solanaOpening} from './p0-multi-csv-fixture.mjs';
import {fxConversion,fxFile,fxFunding,fxReuseFee} from './kraken-fiat-exchange-fixture.mjs';
import {mixedFile,mixedFunding,mixedOut,mixedBack,expectedOut,expectedBack,byWallet} from './kraken-mixed-allocation-fixture.mjs';
import {spendReceiveFunding,spendReceiveSwap,earnMigrationRows,krakenCSV} from './kraken-ledger-fixture.mjs';

import {readingPurchases,readingLedger,readingIncoming,readingOutgoing,readingTxid} from './bittr-ledger-reading-fixture.mjs';

import {swapOpeningRows,swapFeeRows,swapBalances,swapCSV} from './card16-kraken-swap-fixture.mjs';
import * as rd2Bitpanda from './ap43-rd2-fixture.mjs';
import * as rd2Identity from './ap43-rd2-identity-fixture.mjs';
import {pickerCancellationFixture} from './ap43-rd6-cancellation-fixture.mjs';
import {boundaryCash,boundaryPortfolio,sameDayOrders,mixedActionFiles,rd6Baseline,rd6Cases,rd6HoldReasons} from './ap43-rd6-flatex-fixture.mjs';

const base=process.env.P0_CSV_BASE||'http://127.0.0.1:4173/';
const groupsOnly=process.argv.includes('--rd3-groups');
const identityOnly=process.argv.includes('--rd2-identity');
const rd6Only=process.argv.includes('--ap43-rd6');
const require=createRequire(import.meta.url);
const engines={chromium,firefox,webkit};
const backupPassword='Synthetisches P0-Backup-Passwort';
const backupKey='synthetischer-backup-api-key';
const labels={
 apply:'Importieren',duplicate:'Alles bereits importiert · 0 Änderungen',partial:'Importieren',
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
  if(location.search==='?page=more'&&location.hash==='#moreData'){
   // Observe the app's own reads without opening an extra database connection.
   const trace=window.exportStartup={reads:0,readErrors:0,controllerChanges:0};
   navigator.serviceWorker?.addEventListener('controllerchange',()=>trace.controllerChanges++);
   window.addEventListener('foliolab:ready',()=>trace.ready=true);
   window.addEventListener('foliolab:startup-error',()=>trace.failed=true);
   const get=IDBObjectStore.prototype.get;
   IDBObjectStore.prototype.get=function(key){
    const request=get.apply(this,arguments);
    if(this.name==='records'&&key==='portfolio'){
     trace.reads++;
     request.addEventListener('success',()=>{
      const revision=request.result?.revision;
      trace.revision=Number.isSafeInteger(revision)?revision:null;
     });
     request.addEventListener('error',()=>trace.readErrors++);
    }
    return request;
   };
  }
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
 const drop=async(files,selector='#bookingsPage')=>{
  await page.locator(selector).evaluate((target,files)=>{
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
 const exportState=(mark=false)=>page.evaluate(mark=>{
  if(mark)window.exportSourceDocument=true;
  const text=document.querySelector('#portfolioStorageState')?.textContent??'';
  return {sourceDocument:!!window.exportSourceDocument,document:document.readyState,visibility:document.visibilityState,
   destination:location.search==='?page=more'&&location.hash==='#moreData',
   dialogOpen:!!document.querySelector('dialog[open]'),controlled:!!navigator.serviceWorker?.controller,
   storage:!text?'absent':text.includes('IndexedDB aktiv')?'active':text.includes('wird geprüft')?'pending':
    text.includes('veraltet')?'stale':text.includes('nicht verfügbar')?'unavailable':text.includes('Bisheriger')?'legacy':'other',
   startup:window.exportStartup};
 },mark).catch(()=>null);
 const exportThroughUI=async({encrypted=false,full=false,expectedRevision}={})=>{
  const before=await exportState(true);
  let navigations=0,response;
  const navigated=frame=>{if(frame===page.mainFrame())navigations++;};
  const report=async outcome=>console.log(name+' CSV export readiness',JSON.stringify({
   outcome,expectedRevision,before,navigations,http:response?.status(),viaWorker:response?.fromServiceWorker(),
   after:await exportState(),pageErrors:jsErrors.length
  }));
  page.on('framenavigated',navigated);
  try{
   response=await page.goto(app('?page=more#moreData'));
   await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   if(expectedRevision!==undefined)await report('ready');
  }catch(error){
   await report('failed');
   throw error;
  }finally{page.off('framenavigated',navigated);}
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
 let restoreFailed=false;
 const restoreThroughUI=async(target,file)=>{
  try{
   await target.goto(app('?page=more#moreData'));
   await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   await target.locator('#backupFile').setInputFiles(file);
   await target.locator('#toast').getByText(/Backup wiederhergestellt/).waitFor();
   await target.locator('#restoreProgress').waitFor({state:'hidden'});
   await open(target);
  }catch(error){
   restoreFailed=true;
   try{
    const [state,pageErrors]=await Promise.race([
     Promise.all([
      target.evaluate(()=>{
       const toast=document.querySelector('#toast');
       return {
        toast:!toast?'missing':toast.classList.contains('toast-error')?'error':
         toast.textContent.includes('Backup wiederhergestellt')?'expected':toast.textContent?'other':'empty',
        toastVisible:!!toast?.getClientRects().length&&getComputedStyle(toast).visibility==='visible',
        progressOpen:!!document.querySelector('#restoreProgress[open]'),
        busy:!!document.querySelector('#backupStatus.lab-loading'),
       };
      }).catch(()=>null),
      target.pageErrors().then(errors=>errors.length).catch(()=>null),
     ]),
     delay(250,[null,null],{ref:false}),
    ]);
    console.error(name,'CSV restore target failure',{state,pageErrors});
   }catch{} // Diagnostics must never replace the original exception.
   throw error;
  }
 };
 const cleanProfile=async action=>{
  const clean=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  clean.on('dialog',dialog=>dialog.type()==='prompt'?dialog.accept(backupPassword):dialog.accept());
  try{
   const target=await clean.newPage();target.setDefaultTimeout(9000);
   await open(target);
   assert.deepEqual(await readDisk(target),[[],[]]);
   await action(target,{revision:null,model:blankModel()});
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
 const preview=async(target=page,expand=true)=>{
  const heading=target.getByRole('heading',{name:'Importvorschau',exact:true});
  await heading.waitFor();
  const details=target.locator('[data-import-details]');
  if(expand&&!await details.evaluate(d=>d.open)){
   await details.locator(':scope > summary').click();
   await heading.focus();
  }
 };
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
  await preview(page,false);
  const heading=page.getByRole('heading',{name:'Importvorschau',exact:true});
  assert.ok(await focused(heading));
  assert.deepEqual(await read(),before);
  await page.keyboard.press('Tab');
  assert.ok(await focused(page.locator('#csvReview summary').first()),'Tab führt vom Vorschautitel zur ersten Vorschauaktion');
  await page.keyboard.press('Enter');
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
 const verifyBitpandaFieldRoles=async()=>{
  const {complete,conflictingLegacy,fee,funding,rd2CSV,transfer}=rd2Bitpanda;
  const blank=await read(),initialDisk=await readDisk(page),beforeWrites=await writes();
  const cases=[

   [fee,'RD2-Gebühr.csv','Zeile 5 · Positive Gebühr von 0.0625 ohne belegte Währung oder belegtes Asset. Fee asset (Spalte 14).'],
  ];
  for(const [row,name,expected] of cases){
   const file=csvFile(name,rd2CSV([row,funding]));
   for(const openFile of [f=>picker(f,true),f=>drop([f])]){
    await openFile(file);await preview();
    assert.match(await page.locator('#csvReviewStatus').textContent(),/0 neue Buchungen.*1 offen/);
    assert.equal(await page.locator('#saveDialog').isVisible(),false);
    await page.getByText('Dateien und Formatdetails',{exact:true}).click();
    const source=page.locator('[data-csv-profile="bitpanda"]');
    assert.match(await source.innerText(),/2 Quellzeilen/);
    const rows=source.locator('details').filter({hasText:'Quellzeilen der gesperrten Datei'});
    await rows.locator('summary').click();
    assert.deepEqual(await rows.locator('li').allTextContents(),[expected,'Zeile 6 · Durch die Dateisperre zurückgehalten.']);
    assert.deepEqual(await readDisk(page),initialDisk);
    await page.keyboard.press('Escape');await closed();
    assert.deepEqual(await readDisk(page),initialDisk);
    assert.deepEqual(await writes(),beforeWrites);
   }
  }
  await picker(csvFile('RD2-Referenz.csv',rd2CSV([transfer,funding])),true);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/1 neue Buchung.*1 offen/);
  assert.ok(await page.locator('#saveDialog').isEnabled());
  assert.deepEqual(await readDisk(page),initialDisk);
  await page.keyboard.press('Escape');await closed();
  const valid=csvFile('RD2-Vollständig.csv',complete);
  await picker(valid,true);await preview();
  assert.match(await page.locator('#csvReviewStatus').textContent(),/3 neue Buchungen.*0 offen/);
  assert.deepEqual(await readDisk(page),initialDisk);
  await save(labels.apply,true);
  const booked=await read(),bookedDisk=await readDisk(page),bookedWrites=await writes();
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
  await page.locator('#bookingImportResult').getByText(labels.duplicate,{exact:true}).waitFor();
  assert.deepEqual(await readDisk(page),bookedDisk);
  assert.deepEqual(await writes(),bookedWrites);
  const file=await exportThroughUI();
  await cleanProfile(async(target,empty)=>{
   await restoreThroughUI(target,file);
   const restored=await read(target);
   assert.deepEqual(restored.model,booked.model);
   await picker(valid,false,target);await closed(target);
   await target.locator('#bookingImportResult').getByText(labels.duplicate,{exact:true}).waitFor();
   assert.deepEqual(await read(target),restored);
   await target.locator('#undoBookingAction').click();
   await target.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
   assert.deepEqual(substantive((await read(target)).model),substantive(empty.model));
  });
  await open(page);await undo(blank);
  console.log(name+' AP43.RD.2 · Bitpanda-Feldrollen und Quellzeilen über Picker, Drop, Abbruch, Wiederimport, Restore und Undo');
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
   assert.deepEqual(await page.locator('details:not([data-import-details])').filter({has:page.getByText('Bitpanda-Vorgänge',{exact:true})})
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
  await reset();
  const conflictDisk=await readDisk(page);
  const splitReward={...rd4Reward,Asset:'ETH','Product ID':'RD4-ETH'};
  await picker(csvFile('RD4-Konflikt.csv',rd4CSV([
   {...custodyDeposit,'Transaction ID':rd4Stake['Transaction ID']},rd4Stake,splitReward
  ])),true);await preview();
  assert.match(await page.locator('#csvReview').innerText(),/Reward-Ziel im getrennten Spot-.*Earn-Bestand/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.keyboard.press('Escape');await closed();
  assert.deepEqual(await readDisk(page),conflictDisk);
  await reset(manualEarn());
  const earnStake={...rd4Stake,'In/Out':'incoming'};
  const earnUnstake={...rd4Stake,'Transaction ID':'RD4-AUDIT-EARN-RETURN','Transaction Type':'transfer(unstake)',
   Timestamp:'2017-02-08T08:38:12Z','In/Out':'outgoing','Amount Asset':'0.25'};
  const movement=csvFile('RD4-Audit-Earn.csv',rd4CSV([earnStake,earnUnstake]));
  const before=await read();
  await picker(movement,true);await preview();
  for(const [label,value] of [['Bitpanda · Spotkonto','rd4-audit-spot'],['Bitpanda · Earn-Konto','rd4-audit-earn']]){
   await page.getByText(label+' zuordnen',{exact:true}).click();
   await page.locator('details:not([data-import-details])').filter({has:page.getByText(label+' zuordnen',{exact:true})})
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
 const verifyKrakenHold=async(target,reason)=>{
  const summary=target.locator('#csvReview [data-import-case] > summary').filter({hasText:reason});
  await summary.waitFor();
  const primary=target.locator('#csvReview [data-import-group] [data-import-primary]').filter({hasText:reason});
  assert.equal(await primary.textContent(),'Primärursache · '+await summary.innerText());
 };
 const verifyKrakenAllocationDiagnosis=async()=>{
  const disk=await readDisk(page),beforeWrites=await writes();
  for(const select of [files=>picker(files,true),drop]){
   for(const complete of [true,false]){
    const file=krakenDiagnosisFile({legs:complete?allocationRows:allocationRows.slice(0,-1),reverse:!complete});
    await select([file]);await preview();
    assert.match(await page.locator('#csvReviewStatus').innerText(),/6 neue Buchungen ·.*2 offen/);
    const balances=page.locator('h4').filter({hasText:'Saldoänderungen je Konto'}).locator('xpath=following-sibling::*[1]');
    assert.deepEqual((await balances.locator('span').allTextContents()).flatMap(text=>text.split(' · ')).sort(),
     ['+0.02 BTC','+0.25 ETH','+0.495 SOL','+0.5 BTC','+3 ETH']);
    await page.getByText('Kraken-Buchungsgruppen und Quellsalden',{exact:true}).click();
    const allocation=page.locator('[data-import-group]').filter({has:page.locator('summary').filter({hasText:'Nur im Quellenplan'})});
    await allocation.locator('summary').click();
    assert.equal(await allocation.getByText('Spot-/Earn-Bein · nur als Quelle dokumentiert').count(),complete?4:3);
    await allocation.getByText(/Interner Gebührencredit.*Quellsaldo 0\.75/).waitFor();
    const firstReward=page.locator('[data-import-group]').filter({has:page.locator('summary').filter({hasText:rewards[0].time})});
    await firstReward.locator('summary').click();
    if(complete){
     await firstReward.getByText('Folgebefund zu',{exact:true}).waitFor();
     assert.equal(await firstReward.locator('[data-import-primary]').count(),0);
    }else{
     assert.match(await firstReward.locator('[data-import-primary]').innerText(),/Quellsaldo passt nicht zum Bestand/);
     assert.equal(await firstReward.getByText('Folgebefund zu',{exact:true}).count(),0);
    }
    const reward=page.locator('[data-import-group]').filter({has:page.locator('summary').filter({hasText:rewards[1].time})});
    await reward.locator('summary').click();
    await reward.getByText(/2\.9 ETH · earn \/ liquid/).waitFor();
    await reward.getByText('Lotursprung offen. Kostenbasis offen. EUR-Bewertung offen.',{exact:true}).waitFor();
    assert.deepEqual(await readDisk(page),disk);
    await page.locator('#cancelDialog').click();await closed();
   }
   const late=krakenDiagnosisFile({legs:[],following:[rewards[1]],includeFunding:false,includeIsolated:false});
   await select([late]);await preview();
   assert.match(await page.locator('#csvReviewStatus').innerText(),/0 neue Buchungen ·.*1 offen/);
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.getByText('Kraken-Buchungsgruppen und Quellsalden',{exact:true}).click();
   await page.locator('[data-import-group] > summary').click();
   assert.equal(await page.getByText('Dokumentierter Mengenanker',{exact:true}).count(),0);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),disk);
   assert.deepEqual(await writes(),beforeWrites);
  }
  console.log(name+' AP43.RD.5 Diagnose · Vollständige Allokation, fehlendes Gegenbein und isolierter Spätsaldo über Picker und Drop');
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
 context.on('dialog',async dialog=>{
  if(dialog.type()==='confirm')await dialog.accept();else await dialog.dismiss();
 });
 let phase='multi-csv',failed=false;
 try{
  if(!rd6Only&&!identityOnly&&!groupsOnly){
   for(const check of [firstCSV,csvCashCoverage,mixedSettlementView,csvValuationBrowser,flatexQuantityBrowser,ledgerDebitPicker,activeMinimumBrowser]){
    phase=check.name;
    await check(browser,origin.url);
   }
   phase='multi-csv';
   console.log(name+' · Onboarding ohne Datensatz und nach Löschung, Abbruch, Wiederimport, Undo und mobile Details');
  }
  await open(page);
  // IndexedDB can be ready before the first worker has claimed this origin.
  await waitForAppServiceWorker(page);
  if(!rd6Only&&!identityOnly&&!groupsOnly){
   await reset();
   await picker([ledger('Ledger-Eingang.csv',[ethIn])]);await preview();await save();
   const before=await read();
   await page.getByRole('button',{name:'Externe Einlage bewerten',exact:true}).click();
   await page.getByText('Kein Kauf- oder Steuernachweis.',{exact:false}).waitFor();
   await page.locator('[name=externalIncoming]').check();
   await page.locator('[name=incomingPrice]').fill('50');
   await page.locator('#saveDialog').click();await closed();
   const after=await read();
   assert.deepEqual(after.model.journalEntries,before.model.journalEntries);
   assert.deepEqual(after.model.positions,before.model.positions);
   assert.deepEqual(after.model.bookings[0].incomingValuation,{status:'estimated',basis:'manual',coinId:'ethereum',unitPriceEURExact:'50'});
   await open(page);
   await page.getByRole('button',{name:'~ Manuell geschätzter Eingang',exact:true}).waitFor();
   await reset();
  }
  for(const out of [true,false]){
   await reset();
   const original=await read(),files=[...deferredPair(out),bitpanda,depot,flatexCash,bittr];
   await picker(files);await preview(page,false);
   assert.equal(await page.locator('[data-import-details]').evaluate(d=>d.open),false);
   assert.deepEqual(await read(),original);
   await save(labels.partial);
   const committed=await read();
   assert.equal(committed.revision,original.revision+1);
   assert.equal(committed.model.bookings.length,out?12:13);
   await open(page);await picker([...files].reverse());await preview(page,false);
   assert.match(await page.locator('[data-csv-summary]').innerText(),/0 Buchungen neu/);
   assert.ok(await page.locator('#saveDialog').isHidden());
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await read(),committed);
   await undo(original);
  }
  console.log(name+' · Offener Transfer mit späterem Wallet-Eingang, Wiederimport und Undo in beiden Richtungen');
  for(const boundary of ['end','unknown','start']){
   await reset(boundaryPortfolio(boundary));
   const original=await read();
   await picker(boundaryCash);await preview(page,false);
   assert.deepEqual(await read(),original);
   if(boundary==='start'){
    await save();
    const after=await read();
    assert.equal(after.model.positions[0].quantityExact,'200');
    assert.equal(after.model.externalCashFlows.length,2);
    await open(page);await picker(boundaryCash);await closed();
    assert.deepEqual(await read(),after);
    await undo(original);
   }else{
    assert.ok(await page.locator('#saveDialog').isHidden());
    await page.locator('[data-import-details] > summary').click();
    assert.match(await page.locator('#csvReview').textContent(),boundary==='end'?/Eröffnungsbestand enthalten/:/Überlappung/);
    await page.keyboard.press('Escape');await closed();
    assert.deepEqual(await read(),original);
   }
  }
  for(const saleFirst of [false,true]){
   await reset();
   const original=await read();
   await picker(sameDayOrders(saleFirst,saleFirst));await preview(page,false);
   assert.match(await page.locator('[data-csv-summary]').innerText(),/5 Buchungen neu.*0 offene Prüfgruppen/);
   await save();
   const after=await read();
   assert.deepEqual(after.model.positions.map(p=>p.quantityExact).sort(),['1','93']);
   assert.equal(after.model.positions.find(p=>p.kind!=='cash').costBasisExact,null);
   assert.equal(after.model.externalCashFlows.length,1);
   assert.ok(replayJournalQuantities(safeImport(after.model),{includeCosts:true}).ok);
   await undo(original);
  }
  console.log(name+' · flatex Eröffnungsgrenzen und tagesgleiche Orders über den Dateidialog');
  await reset(rd6Baseline());
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.state),'activated');
  const [walletHeader,receipt]=ledger('Wallet.csv',[{}]).buffer.toString().split(/\r?\n/);
  const [buyerHeader,buyerRow]=bittr.buffer.toString().split(/\r?\n/);
  const ambiguous=csvFile('Choose.csv',walletHeader+','+buyerHeader+'\n'+receipt+','+buyerRow);
  const priorChoice=await read();
  await picker(ambiguous);await preview(page,false);
  const choose=page.locator('[data-csv-profile-choice]');
  assert.deepEqual(await choose.locator('option').allTextContents(),['Nicht eindeutig','Ledger Live','Bittr']);
  assert.ok(await page.locator('#saveDialog').isHidden());
  await choose.selectOption('bittr');
  await page.locator('[data-csv-summary]').filter({hasText:/Bittr · 3 Buchungen neu/}).waitFor();
  assert.equal(await choose.count(),0);
  assert.deepEqual(await read(),priorChoice);
  await page.keyboard.press('Escape');await closed();
  assert.deepEqual(await read(),priorChoice);
  const five=[bittr,independentWalletFile(),...rd6Cases.unpairedAccrualTax,
   csvFile('References.csv',rd2Bitpanda.rd2CSV([rd2Bitpanda.transfer,rd2Bitpanda.funding]))];
  for(const files of [five,[...five,kraken()].reverse()]){
   const before=await read();
   if(files.length===5)await picker(files,true);
   else{
    const pending=page.waitForEvent('filechooser');
    await page.locator('#openCSVImport').click();await pending;
    await drop(files,'#csvFileDropZone');
   }
   await preview(page,false);
   assert.equal(await page.locator('[data-import-details]').evaluate(d=>d.open),false);
   assert.equal(await page.getByRole('button',{name:'Importieren',exact:true}).count(),1);
   const count=files.length===5?11:15;
   const status=page.locator('#csvReviewStatus');
   assert.ok((await status.innerText()).includes(count+' neue Buchungen'));
   assert.match(await page.locator('[data-csv-summary]').innerText(),new RegExp('Format erkannt.*'+count+' Buchungen neu · 0 bereits vorhanden · 3 offene Prüfgruppen · 4 offene Einzelbefunde'));
   assert.match(await status.innerText(),/1 verknüpfter Transfer.*4 offen/);
   assert.deepEqual(await read(),before);
   await save(labels.partial);
   const posted=await read();
   assert.equal(posted.revision,before.revision+1);
   assert.equal(posted.model.positions.some(p=>p.symbol==='AVAX'),false);
   assert.deepEqual(posted.model.positions.map(p=>p.quantityExact).sort(),
    ['3.625','70.375','0','0','0.0248','169.625',...(files.length===6?['40','0.99']:[])].sort());
   assert.ok(replayJournalQuantities(safeImport(JSON.parse(backup(posted.model))),{includeCosts:true}).ok);
   await open(page);
   await picker([...files].reverse());await preview();
   assert.match(await status.innerText(),/0 neue Buchungen.*4 offen/);
   assert.ok(await page.locator('#saveDialog').isHidden());
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await read(),posted);
   await undo(before);
  }
  console.log(name+' · Fünf und sechs Dateien mit unabhängigen Gruppen, BTC-Verknüpfung, Wiederwahl und Undo');
  const beforeRD6=await read(), writesBeforeRD6=await writes(),diskBeforeRD6=await readDisk(page);
  const {files:storno}=pickerCancellationFixture();
  const selections={...rd6Cases,linked:storno,reversed:[...storno].reverse(),repeated:storno};
  const hold=rd6HoldReasons.cancellation;
  assert.deepEqual(beforeRD6.model.positions.map(p=>p.quantityExact).sort(),['1.25','90']);
  for(const [entry,select] of [['Picker',files=>picker(files,true)],['Drop',drop]]){
   await select(mixedActionFiles());await preview();
   await page.locator('#csvReviewStatus').filter({hasText:/0 neue Buchungen.*3 offen/}).waitFor();
   const mixed=page.locator('#csvReview [data-import-case] > summary').filter({hasText:/Barausgleich.*Geldbeleg.*Wechselkurs.*Kauflose/});
   assert.equal(await mixed.count(),3);
   assert.ok(await page.locator('#saveDialog').isDisabled());
   assert.ok(await page.locator('#saveDialog').isHidden());
   await page.keyboard.press('Escape');await closed();
   assert.deepEqual(await readDisk(page),diskBeforeRD6);
   assert.deepEqual(await writes(),writesBeforeRD6);
   for(const [scenario,reason] of Object.entries({explicitDeposit:null,...rd6HoldReasons,linked:hold,reversed:hold,repeated:hold})){
    await select(selections[scenario]);
    await preview();
    const summary=page.locator('#csvReviewStatus');
    const apply=page.locator('#saveDialog');
    if(scenario==='taxLotHold'||scenario==='unpairedAccrualTax'){
     const independent=scenario==='unpairedAccrualTax';
     await summary.filter({hasText:independent?/3 neue Buchungen.*1 offen/:/0 neue Buchungen.*4 offen/}).waitFor();
     assert.ok((await page.locator('#csvReview').innerText()).includes(reason));
     assert.equal(await apply.isVisible(),independent);
    }else if(reason){
     await summary.filter({hasText:/0 neue Buchungen.*1 offen/}).waitFor();
     await page.locator('#csvReview [data-import-case] > summary').getByText(reason,{exact:true}).waitFor();
     assert.equal(await apply.isVisible(),false,entry+' '+scenario);
     assert.equal(await apply.isDisabled(),true,entry+' '+scenario);
    }else{
     await summary.filter({hasText:/3 neue Buchungen.*0 offen/}).waitFor();
     await apply.getByText(labels.apply,{exact:true}).waitFor();
     assert.equal(await apply.isEnabled(),true,entry+' '+scenario);
    }
    assert.deepEqual(await read(),beforeRD6,entry+' '+scenario+' preview');
    assert.deepEqual(await writes(),writesBeforeRD6);
    assert.deepEqual(await readDisk(page),diskBeforeRD6);
    await page.keyboard.press('Escape');
    await closed();
    assert.deepEqual(await read(),beforeRD6,entry+' '+scenario+' cancel');
    assert.deepEqual(await writes(),writesBeforeRD6);
    assert.deepEqual(await readDisk(page),diskBeforeRD6);
   }
  }
  assert.deepEqual(jsErrors,[]);
  const difference=rd6Cases.opaqueDifference;
  const rd6Disk=await readDisk(page);
  await picker(difference);await preview();
  assert.deepEqual(await readDisk(page),rd6Disk);
  await page.keyboard.press('Escape');await closed();
  assert.deepEqual(await readDisk(page),rd6Disk);
  assert.deepEqual(await writes(),writesBeforeRD6);
  await picker(difference);await preview();await save();
  const afterRD6=await read();
  assert.equal(afterRD6.revision,beforeRD6.revision+1);
  assert.deepEqual(afterRD6.model.positions.map(p=>p.quantityExact).sort(),['3.625','70.25']);
  const changes=afterRD6.model.bookings.filter(b=>!beforeRD6.model.bookings.some(old=>old.id===b.id));
  assert.equal(changes.length,2);
  const purchase=changes.find(b=>b.type==='buy');
  assert.deepEqual([purchase.feeEUR,purchase.taxEUR,purchase.costsVerified],[null,null,false]);
  await open(page);
  const rd6Saved=await readDisk(page);
  await picker([...difference].reverse());await dismissDuplicateDepotReview(page);
  await page.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed();
  assert.deepEqual(await readDisk(page),rd6Saved);
  await undo(beforeRD6);
  assert.deepEqual(jsErrors,[]);
  console.log(name+' AP43.RD.6 · Gutschrift offen, Differenz ohne Gebührenannahme, vier Stornobelege, Picker/Drop, Abbruch, Wiederimport und Undo');
  if(rd6Only)return;
  await reset();
  const openingBTC={'Operation Date':'2025-01-01T01:00:00Z','Operation Amount':'3'};
  const debitBTC={'Operation Date':'2025-01-01T02:00:00Z','Operation Type':'OUT','Operation Hash':'b'.repeat(64),
   'Operation Amount':'1.1','Operation Fees':'0.1'};
  const feeBTC={...debitBTC,'Operation Type':'FEES','Operation Amount':'0.1'};
  await picker(ledger('Anfang.csv',[openingBTC]));await preview();await save();
  const beforeDebit=await read(),beforeDebitDisk=await readDisk(page);
  await picker(ledger('Konflikt.csv',[debitBTC,{...feeBTC,'Operation Amount':'0.2'}]));await preview();
  await page.locator('[data-import-case] summary').filter({hasText:/Gebührenbeleg widerspricht/}).waitFor();
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),beforeDebitDisk);
  const pairedBTC=[ledger('Abgang.csv',[debitBTC]),ledger('Gebühr.csv',[feeBTC])];
  await picker(pairedBTC);await preview();await save();await open(page);
  const afterDebit=(await read()).model,afterDebitDisk=await readDisk(page);
  assert.equal(afterDebit.positions.find(p=>p.symbol==='BTC').quantityExact,'1.9');
  assert.equal(afterDebit.bookings.filter(b=>b.type==='fee').length,1);
  await drop(pairedBTC.reverse());await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await readDisk(page),afterDebitDisk);
  await undo(beforeDebit);
  console.log(name+' Ledger Live · gemeinsame Gebühr, Konflikt, Reload, Wiederimport und Undo');
  await reset();
  const stakingOut={'Operation Date':'2025-01-02T02:00:00Z','Operation Type':'OUT','Currency Ticker':'ETH',
   'Operation Hash':'a'.repeat(64),'Operation Amount':'2.01','Operation Fees':'0.01'};
  const stakingIn={...stakingOut,'Operation Type':'IN','Currency Ticker':'stETH','Account xpub':'synthetic-staking-target',
   'Operation Amount':'1.9','Operation Fees':'0'};
  await picker(ledger('Start.csv',[{...ethIn,'Operation Amount':'4'}]));await preview();await save();
  const beforeStaking=await read(),stakeFiles=[ledger('Ausgang.csv',[stakingOut]),ledger('Zugang.csv',[stakingIn])];
  await picker(stakeFiles);await preview();await save();await open(page);
  const stakeDisk=await readDisk(page),stakeModel=(await read()).model;
  assert.equal(stakeModel.positions.find(p=>p.symbol==='STETH').quantityExact,'1.9');
  assert.equal(stakeModel.positions.find(p=>p.symbol==='ETH').quantityExact,'1.99');
  assert.equal(stakeModel.bookings.filter(b=>b.type==='swap').length,1);
  await picker(stakeFiles[1]);await preview();
  await page.locator('[data-import-case] summary').filter({hasText:/Tausch bereits gebunden/}).waitFor();
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),stakeDisk);
  await drop(stakeFiles.reverse());await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await readDisk(page),stakeDisk);
  await undo(beforeStaking);
  console.log(name+' Ledger Liquid Staking · beide Seiten, Teilbeleg gesperrt, Wiederimport und Undo');
  await reset();
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await open(page);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await verifyKrakenSourceIdentity();
  await verifyBitpandaFieldRoles();
  assert.deepEqual(jsErrors,[]);
  if(identityOnly)return;
  await verifyKrakenSimultaneousScopes();
  await verifyKrakenGroupReview();
  await verifyKrakenAllocationDiagnosis();
  assert.deepEqual(jsErrors,[]);
  if(groupsOnly)return;
  await verifyBitpandaRD4();
  await verifyBitpandaAudit();
  assert.deepEqual(jsErrors,[]);
  for(const [rows,reason] of [
   [[{},{Status:'Failed'}],/widersprüchliche Statusangaben/],
   [[{'Account xpub':'tb1-fixture-only'}],/Testnetz-Kontokennung/],
  ]){
   const disk=await readDisk(page),initialWrites=await writes();
   await picker([bittr,ledger('Bittr-Gegenbeleg.csv',rows)]);await preview();
   await page.locator('[data-import-case] summary').filter({hasText:reason}).waitFor();
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   assert.deepEqual(await readDisk(page),disk);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),disk);
   assert.deepEqual(await writes(),initialWrites);
  }
  for(const rows of [
   [readingIncoming,readingOutgoing],
   [{...readingIncoming,'Operation Amount':'0.00582813'},readingOutgoing],
   [readingIncoming,{...readingIncoming,Status:'Failed'},readingOutgoing],
   [{...readingIncoming,'Account xpub':'tb1-fixture-only'},readingOutgoing],
  ]){
   const inputs=[readingPurchases,readingLedger(rows)],disk=await readDisk(page),initialWrites=await writes();
   const matched=rows[0]===readingIncoming&&rows.length===2;
   await picker(inputs);await preview();
   for(const repeat of [false,true]){
    if(repeat){await drop(inputs.map(file=>({...file,name:'Wiederwahl-'+file.name})));await preview();}
    assert.equal(await page.locator('[data-bitcoin-reading]').count(),matched?1:0);
    if(matched){
     await page.locator('[data-bitcoin-reading] summary').click();
     const text=await page.locator('[data-bitcoin-reading]').innerText();
     for(const value of [readingTxid,'582812','464522','651','463871','118976','35','118941','164.79','48.23'])
      assert.ok(text.includes(value),value);
     await page.locator('[data-import-case] summary').filter({hasText:/Gebühr oder Nullgebühr/}).waitFor();
    }
    assert.equal(await page.locator('#saveDialog').isVisible(),false);
    assert.deepEqual(await readDisk(page),disk);
    await page.locator('#cancelDialog').click();await closed();
    assert.deepEqual(await readDisk(page),disk);
    assert.deepEqual(await writes(),initialWrites);
   }
  }
  console.log(name+' Bittr/Ledger · lesende Kaufbeziehungen, fehlende Gebühr, 1 Sat, Failed, Testnetz, Wiederwahl und IDB');

  const directionOpening=csvFile('Kraken-Swap-Anfang.csv',krakenCSV([spendReceiveFunding]));
  await picker(directionOpening);await preview();await save();
  const directionBefore=await read(),directionDisk=await readDisk(page),directionWrites=await writes();
  for(const wrongTypes of [['receive','receive'],['spend','spend'],['receive','spend']]){
   const disputed=csvFile('Kraken-Swap-Richtung.csv',krakenCSV(spendReceiveSwap.map((row,i)=>({...row,type:wrongTypes[i]}))));
   await picker(disputed);await preview();
   await page.locator('[data-import-case] summary').filter({hasText:/spend\/receive: Vorzeichen/}).waitFor();
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   assert.deepEqual(await readDisk(page),directionDisk);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),directionDisk);
   assert.deepEqual(await writes(),directionWrites);
  }
  const validSwap=csvFile('Kraken-Swap-Belegt.csv',krakenCSV(spendReceiveSwap));
  await picker(validSwap);await preview();await save();
  const afterSwap=await read();
  assert.equal(afterSwap.model.bookings.filter(b=>b.type==='swap').length,1);
  assert.equal(afterSwap.model.positions.find(p=>p.symbol==='BTC').quantityExact,'0.08');
  assert.equal(afterSwap.model.positions.find(p=>p.symbol==='ETH').quantityExact,'3');
  await picker(validSwap);
  await page.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed();
  assert.deepEqual(await read(),afterSwap);
  await undo(directionBefore);
  console.log(name+' Kraken spend/receive · widersprüchliche Swap-Richtung, Vorschau und Abbruch ohne Write');
  await reset();

  await reset();
  await picker(csvFile('SYN-C16-Opening.csv',swapCSV(swapOpeningRows)));await preview();await save();
  const swapBefore=await read(),swapDisk=await readDisk(page),swapWrites=await writes();
  const swapFile=csvFile('SYN-C16-Swap.csv',swapCSV(swapFeeRows));
  await picker(swapFile);await preview();
  assert.equal(await page.locator('#saveDialog').isVisible(),true);
  assert.deepEqual(await readDisk(page),swapDisk);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),swapDisk);assert.deepEqual(await writes(),swapWrites);
  for(const rows of [
   [swapFeeRows[0]],
   [swapFeeRows[0],{...swapFeeRows[1],fee:''}],
   [swapFeeRows[0],{...swapFeeRows[1],balance:'8.753074086'}],
   [swapFeeRows[0],{...swapFeeRows[1],type:'spend'}],
  ]){
   await picker(csvFile('SYN-C16-Open.csv',swapCSV(rows)));await preview();
   assert.ok(await page.locator('[data-import-case]').count()>0);
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),swapDisk);assert.deepEqual(await writes(),swapWrites);
  }
  await picker(swapFile);await preview();await save();
  const swapped=await read();
  assert.equal(swapped.revision,swapBefore.revision+1);
  assert.equal(swapped.model.bookings.filter(b=>b.type==='swap').length,1);
  assert.equal(swapped.model.bookings.filter(b=>b.type==='fee').length,0);
  assert.deepEqual(Object.fromEntries(swapped.model.positions.map(p=>[p.symbol,p.quantityExact])),swapBalances.after);
  const swapBooking=swapped.model.bookings.find(b=>b.type==='swap');
  assert.equal(swapBooking.targetQuantityExact,swapBalances.net);
  assert.ok(swapped.model.positions.every(p=>p.costBasisExact===null));
  const committed=(await writes()).slice(swapWrites.length);
  assert.equal(committed.filter(w=>w.key==='portfolio').length,1);
  assert.equal(new Set(committed.map(w=>w.transaction)).size,1);
  await open(page);
  const repeatedSwapDisk=await readDisk(page);
  await picker({...swapFile,name:'SYN-C16-Reexport.csv'});
  await page.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed();
  assert.deepEqual(await readDisk(page),repeatedSwapDisk);
  await undo(swapBefore);
  console.log(name+' Karte 16 · Empfangsgebühr einmal, Quellsalden, offene Vorschau, atomarer Commit, Wiederimport und Undo');
  await reset();

  const earnMigration=csvFile('Kraken-Earn-Migration.csv',krakenCSV(earnMigrationRows));
  const beforeMigration=await readDisk(page),beforeMigrationWrites=await writes();
  await picker(earnMigration);await preview();
  for(const reimport of [false,true]){
   if(reimport){await drop([{...earnMigration,name:'Kraken-Earn-Wiederwahl.csv'}]);await preview();}
   await page.locator('[data-import-case] summary').filter({hasText:/Kraken Earn-Migration bleibt offen/}).waitFor();
   assert.equal(await page.locator('#saveDialog').isVisible(),false);
   await page.locator('#cancelDialog').click();await closed();
   assert.deepEqual(await readDisk(page),beforeMigration);
   assert.deepEqual(await writes(),beforeMigrationWrites);
  }
  console.log(name+' Kraken Earn-Migration · regulärer Picker, offene Review, Wiederwahl ohne Write');

  await picker(ledger('Solana-Eingang.csv',[{...solanaOpening,'Operation Amount':'0.1'}]));
  await preview();await save();
  const beforeFee=await read(),feeDisk=await readDisk(page);
  const solanaFee=ledger('Solana-Gebühr.csv',[failedSolanaFee]);
  const disputedFee=ledger('Solana-Konflikt.csv',[failedSolanaFee,{...failedSolanaFee,Status:'Confirmed'}]);
  await picker(disputedFee);await preview();
  await page.locator('#csvReview [data-csv-reason]').filter({hasText:/widersprüchliche Solana-Belege/}).waitFor();
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),feeDisk);

  await picker(solanaFee);await preview();
  await page.locator('#csvReview').getByText(/-0\.000005001 SOL/).waitFor();
  assert.deepEqual(await readDisk(page),feeDisk);
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    const request=put.call(this,value,key);
    if(key==='portfolio'){this.transaction.abort();IDBObjectStore.prototype.put=put;}
    return request;
   };
  });
  await page.locator('#saveDialog').click();
  await page.locator('#dialogError:not(.hidden)').waitFor();
  assert.deepEqual(await readDisk(page),feeDisk);
  await page.locator('#cancelDialog').click();await closed();

  await picker(solanaFee);await preview();await save();
  await open(page);
  const afterFee=await read(),afterFeeDisk=await readDisk(page);
  assert.equal(afterFee.revision,beforeFee.revision+1);
  const sol=afterFee.model.positions.find(position=>position.symbol==='SOL');
  assert.equal(sol.quantityExact,'0.099994999');
  const feeBookings=afterFee.model.bookings.filter(booking=>booking.type==='fee');
  assert.equal(feeBookings.length,1);
  assert.equal(feeBookings[0].amountExactEUR,null);
  await drop([{...solanaFee,name:'Solana-Neue-Datei.csv'}]);await closed();
  await page.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
  assert.deepEqual(await readDisk(page),afterFeeDisk);
  await undo(beforeFee);
  assert.deepEqual((await read()).model,beforeFee.model);
  const editedTarget=safeImport(beforeFee.model);
  Object.assign(editedTarget.positions.find(position=>position.id===sol.id),{symbol:'BTC',coinId:'bitcoin'});
  await reset(editedTarget);
  const editedDisk=await readDisk(page);
  await picker(solanaFee);await preview();
  await page.locator('[data-import-case] summary').filter({hasText:/gebundene SOL-Konto und die Zielposition/}).waitFor();
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await readDisk(page),editedDisk);
  console.log(name+' Solana · belegte Gebühr, Konflikte, atomarer Abbruch, Wiederimport nach Reload und Undo');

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
  assert.equal(etf.costBasisExact,null);
  const flatexBuy=m.bookings.find(b=>b.positionId===etf.id);
  assert.deepEqual([flatexBuy.feeEUR,flatexBuy.taxEUR,flatexBuy.costsVerified],[null,null,false]);
  assert.deepEqual(m.journalEntries.find(j=>j.id===flatexBuy.journalEntryId).postings.map(p=>[p.role,p.amountBookEURExact]),
   [['asset','20'],['clearing','-21.75000001'],['clearing','1.75000001']]);
  const costs=replayJournalQuantities(m,{includeCosts:true}).costs;
  // 3 ETH for EUR 60, of which 2 move and 0.01 pays the fee. The reward has no proven basis.
  const exactLots=symbol=>m.positions.filter(p=>p.symbol===symbol).flatMap(p=>costs.get(p.id).lots)
   .map(lot=>[lot.quantityExact,lot.costBasisExact]).sort();
  assert.deepEqual(exactLots('ETH'),[['0.125',null],['0.99','19.8'],['2','40']]);
  assert.deepEqual(exactLots('BTC'),[['0.0003',null],['0.0124','300'],['0.0124','500']]);
  const incoming=m.bookings.filter(b=>b.type==='deliver_in'&&b.transferGroupId);
  assert.equal(incoming.length,2);
  assert.deepEqual(incoming.map(b=>costs.get(b.positionId).lots.filter(lot=>lot.costBasisExact!==null)
   .map(lot=>lot.costBasisExact)).sort(),[['40'],['500','300']]);
  assert.deepEqual(portfolioExternalFlows(m).map(flow=>flow.amountExactEUR).sort(),['100','100','300','500']);
  assert.equal(m.journalEntries.filter(entry=>entry.source==='ledger-live-csv-v1'&&entry.postings.some(p=>p.role==='income')).length,1);
  await drop(six);await dismissDuplicateDepotReview(page);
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
     await picker(order,false,target);
     if(order.includes(depot))await dismissDuplicateDepotReview(target);
     else await closed(target);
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
  await page.locator('[data-import-case] > summary').filter({hasText:/Beleg wurde geändert|Altbeleg/}).click();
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
      bookingOperation:{kind:'import',id:'local-winner'},csvImport:null,confirmedActive:true,firstImport:true});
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

  // Carry the entire five-provider import across profiles, including matched
  // transfers. The explicitly selected device theme must stay on each side.
  const chooseTheme=async(target,value)=>{
   await target.goto(app('?page=more#moreData'));
   await target.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   await target.locator('#deviceDisplay input[value='+value+']').click();
   assert.equal(await target.locator('html').getAttribute('data-theme'),value);
  };
  const rejectMalformed=async target=>{
   const initial=await readDisk(target);
   const broken={name:'synthetic.csv',mimeType:'text/csv',
    buffer:Buffer.from('txid,refid,time,type,subtype,aclass,asset,wallet,amount,fee,balance\n"missing,1')};
   await picker(broken,false,target);await preview(target);
   await target.locator('#csvReviewStatus').filter({hasText:/0 neue Buchungen.*1 offen/}).waitFor();
   await target.locator('#dialogFields summary').filter({hasText:/^Kraken: CSV enthält ein nicht geschlossenes Anführungszeichen\.$/}).waitFor();
   assert.equal(await target.locator('#saveDialog').isVisible(),false);
   assert.deepEqual(await readDisk(target),initial);
   await target.locator('#cancelDialog').click();await closed(target);
   assert.deepEqual(await readDisk(target),initial);
  };
  await reset();await rejectMalformed(page);
  await picker(six);await preview();await save();
  const combined=await read();
  assert.deepEqual(economics(combined.model),economics(all.model));
  await chooseTheme(page,'dark');
  const portable=await exportThroughUI({encrypted:true,full:true});
  const contents=await decryptPasswordBackup(JSON.parse(portable.buffer),backupPassword);
  assert.doesNotMatch(contents,/foliolab-device-theme|deviceTheme/);
  await cleanProfile(async(target,empty)=>{
   await target.emulateMedia({colorScheme:'dark'});
   await chooseTheme(target,'light');
   await restoreThroughUI(target,portable);
   const restored=await read(target);
   assert.equal(restored.revision,empty.revision+1);
   assert.deepEqual(economics(restored.model),economics(combined.model));
   assert.equal(await target.locator('html').getAttribute('data-theme'),'light');
   assert.equal(await target.locator('meta[name=theme-color]').getAttribute('content'),'#f4f6fb');
   await rejectMalformed(target);
   const disk=await readDisk(target);
   await picker([...six].reverse(),true,target);await dismissDuplicateDepotReview(target);
   await target.getByRole('status').filter({hasText:labels.duplicate}).waitFor();
   assert.deepEqual(await readDisk(target),disk);
  });
  await page.locator('#sectionNav [data-section=moreData]').click();
  await page.locator('#deviceDisplay input[value=system]').click();
  console.log(name+' · Six files, encrypted full backup, opposite device themes and reversed reimport without a revision PASS');

  await reset(bitpandaCreditWallet());
  const beforeCredit=await read();
  const creditFields=()=>page.locator('[data-bitpanda-credit]');
  const openCreditFields=async()=>{
   await page.locator('[data-import-case]').getByText('EUR-Gutschrift mit Gebühr anhand eines separaten Bitpanda-Belegs prüfen.',{exact:true}).click();
   await creditFields().getByText('Bitpanda-Beleg · Synthetic EUR · EUR',{exact:true}).waitFor();
  };
  const checkCredit=async reference=>{
   await creditFields().getByLabel('Transaktionsreferenz').fill(reference);
   await creditFields().getByLabel('Brutto in EUR').fill('100,75');
   await creditFields().getByLabel('Gebühr in EUR').fill('0,25');
   await creditFields().getByLabel('Netto in EUR').fill('100,50');
   await creditFields().getByRole('checkbox').check();
   await creditFields().getByRole('button',{name:'Beleg prüfen'}).click();
  };
  await picker([bitpandaCreditFile(),kraken(false)],true);
  await preview();await openCreditFields();
  await creditFields().getByLabel('Transaktionsreferenz').press('Enter');
  await page.locator('#editDialog').waitFor({state:'visible'});
  await checkCredit('SYN-WRONG');
  await page.locator('[data-import-case]').getByText(/müssen zum Beleg passen/).waitFor();
  assert.deepEqual(await read(),beforeCredit);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeCredit);

  await picker(bitpandaCreditFile());await preview();await openCreditFields();
  await checkCredit(bitpandaCreditRow['Transaction ID']);
  await page.locator('[data-import-case]').getByText(/Kauf benötigt eine gesondert belegte EUR-Wallet-Belastung/).waitFor();
  await page.getByText('+100.5 EUR',{exact:true}).waitFor();
  const confirmedCredit=page.locator('[data-confirmed-credit]');
  await confirmedCredit.getByText('100.75 EUR brutto − 0.25 EUR Gebühr = 100.5 EUR netto',{exact:true}).waitFor();
  assert.match(await confirmedCredit.innerText(),/Bitpanda-Synthetic-Credit.csv · Zeile .*Synthetic EUR/);
  await page.getByText('Bitpanda-Vorgänge',{exact:true}).click();
  await page.getByText('1 per Beleg bestätigt',{exact:true}).waitFor();
  await page.getByText('0 automatisch zugeordnet',{exact:true}).waitFor();
  await confirmedCredit.getByRole('button',{name:'Belegbestätigung entfernen'}).press('Enter');
  assert.equal(await confirmedCredit.count(),0);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  assert.deepEqual(await read(),beforeCredit);
  await openCreditFields();
  await checkCredit(bitpandaCreditRow['Transaction ID']);
  await confirmedCredit.waitFor();
  assert.deepEqual(await read(),beforeCredit);
  await save(labels.partial);
  const postedCredit=await read();
  assert.equal(postedCredit.revision,beforeCredit.revision+1);
  assert.deepEqual(postedCredit.model.bookings.map(b=>b.type).sort(),['deposit','fee']);
  assert.deepEqual(portfolioExternalFlows(postedCredit.model).map(f=>f.amountExactEUR),['100.75']);
  assert.equal(postedCredit.model.positions[0].quantityExact,'100.5');
  assert.equal(JSON.stringify(postedCredit.model).includes(bitpandaCreditRow['Transaction ID']),false);

  await open(page);
  await picker(bitpandaCreditFile());await preview();
  await page.locator('[data-import-case]').getByText(/Kauf benötigt eine gesondert belegte EUR-Wallet-Belastung/).waitFor();
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),postedCredit);
  const creditBackup=await exportThroughUI();
  await cleanProfile(async target=>{
   await restoreThroughUI(target,creditBackup);
   const restored=await read(target);
   await picker(bitpandaCreditFile([bitpandaDependentPurchase]),false,target);await preview(target);
   await target.locator('[data-import-case]').getByText(/Kauf benötigt eine gesondert belegte EUR-Wallet-Belastung/).waitFor();
   assert.equal(await target.locator('#saveDialog').isVisible(),false);
   assert.deepEqual(portfolioExternalFlows(restored.model),portfolioExternalFlows(postedCredit.model));
   assert.deepEqual(await read(target),restored);
  });
  await open(page);await undo(beforeCredit);
  await drop([bitpandaCreditFile([bitpandaCreditRow])]);await preview();await openCreditFields();
  await checkCredit(bitpandaCreditRow['Transaction ID']);await save();
  assert.deepEqual(portfolioExternalFlows((await read()).model).map(f=>f.amountExactEUR),['100.75']);
  console.log(name+' · Bitpanda EUR: Standardpicker, Drop, falscher Beleg, Buchung einmal, Wiederwahl, Restore und Undo');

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
  console.log(name+' Alltag · 320/390 CSS-px, Offline-Neustart, Fokus, Live-Regionen');

  await reset();await picker(mixedFile(mixedFunding));await save();
  const beforeMixed=await read();
  await picker(mixedFile(mixedOut.slice(0,3)),true);await preview();
  await verifyKrakenHold(page,/benötigt vier eindeutige USD- und Gegenasset-Beine/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeMixed);

  const complete=[mixedFile(mixedOut.slice(2),'B.csv'),mixedFile(mixedOut.slice(0,2),'A.csv')];
  await picker(complete,true);await preview();
  await page.getByText('Spot → Earn · 35.25 USD · 1.625 ETH',{exact:true}).waitFor();
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeMixed);
  await picker([...complete].reverse());await save();
  const afterMixed=await read();
  assert.equal(afterMixed.revision,beforeMixed.revision+1);
  assert.deepEqual(byWallet(afterMixed.model),expectedOut);
  assert.equal(afterMixed.model.bookings.filter(b=>b.type==='transfer').length,2);
  assert.deepEqual(portfolioExternalFlows(afterMixed.model),portfolioExternalFlows(beforeMixed.model));

  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await picker(mixedFile([...mixedOut].reverse(),'Renamed-Synthetic-Mixed.csv'));
  await page.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed();
  assert.deepEqual(await read(),afterMixed);
  const mixedBackup=await exportThroughUI();
  await cleanProfile(async target=>{
   await restoreThroughUI(target,mixedBackup);
   const restored=await read(target);
   await picker(mixedFile(),false,target);
   await target.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();
   assert.deepEqual(await read(target),restored);
   await picker(mixedFile([...mixedBack].reverse()),false,target);await preview(target);
   await target.getByText('Earn → Spot · 5.125 USD · 0.3 ETH',{exact:true}).waitFor();
   await save(labels.apply,false,target);
   const returned=await read(target);
   assert.deepEqual(byWallet(returned.model),expectedBack);
   assert.deepEqual(portfolioExternalFlows(returned.model),portfolioExternalFlows(beforeMixed.model));
  });
  await open(page);await undo(beforeMixed);
  await picker(complete);await save();
  assert.deepEqual(byWallet((await read()).model),expectedOut);
  console.log(name+' · Kraken Spot/Earn: Vierbeiner, Picker-Reihenfolge, Abbruch, Wiederwahl, Restore, Gegenrichtung und Undo');
  await reset();await picker(fxFile(fxFunding));await save();
  const beforeFX=await read();
  await picker(fxFile(fxConversion.slice(0,2)),true);await preview();
  await verifyKrakenHold(page,/passenden FEE-Ledger-Abgang/);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeFX);

  await picker(fxFile(),true);await preview();
  await page.getByText('75.35 EUR → 81.2 USD · 0.025 FEE verbraucht',{exact:true}).waitFor();
  assert.deepEqual(await read(),beforeFX);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeFX);
  await picker(fxFile());await save();
  const afterFX=await read();
  assert.equal(afterFX.revision,beforeFX.revision+1);
  assert.equal(afterFX.model.bookings.filter(b=>b.type==='transfer').length,1);
  assert.deepEqual(afterFX.model.positions.map(p=>[p.currency,p.quantityExact]).sort(),[['EUR','104.65'],['USD','81.2']]);
  assert.deepEqual(portfolioExternalFlows(afterFX.model),portfolioExternalFlows(beforeFX.model));
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await picker(fxFile(fxConversion,'Synthetic-FX-Renamed.csv'));
  await page.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed();
  assert.deepEqual(await read(),afterFX);

  const fxBackup=await exportThroughUI();
  await cleanProfile(async target=>{
   await restoreThroughUI(target,fxBackup);
   const restored=await read(target);
   await picker(fxFile(fxReuseFee),false,target);await preview(target);
   await verifyKrakenHold(target,/FEE-Ledger-ID oder Fiatbein gehört bereits/);
   assert.equal(await target.locator('#saveDialog').isVisible(),false);
   assert.deepEqual(await read(target),restored);
  });
  await open(page);await undo(beforeFX);
  await picker(fxFile());await save();
  assert.deepEqual(portfolioExternalFlows((await read()).model),portfolioExternalFlows(beforeFX.model));
  console.log(name+' · Kraken EUR/USD: Picker, Vorschau/Abbruch, FEE-Einmalbindung, Umbenennung, Reload, Restore und Undo');

  await reset(bitpandaCreditWallet());
  await picker(fxFile(fxFunding));await save();
  const beforeCombined=await read();
  const creditFile=bitpandaCreditFile([bitpandaCreditRow]);
  const conversionFile=fxFile();
  const combinedFlows=portfolioExternalFlows(beforeCombined.model);
  const assertCombined=model=>{
   const credit=model.bookings.filter(b=>b.type==='deposit'&&b.importSource?.sourceId==='bitpanda-uh03-v1');
   assert.equal(credit.length,1);
   assert.equal(model.bookings.filter(b=>b.type==='fee'&&b.importSource?.sourceId==='bitpanda-uh03-v1').length,1);
   const exchanges=model.journalEntries.filter(entry=>entry.krakenFiatExchange);
   assert.equal(exchanges.length,1);
   assert.equal(exchanges[0].krakenFiatExchange.fee,'0.025');
   assert.equal(exchanges[0].evidenceIds.length,3);
   assert.equal(model.bookings.find(b=>b.journalEntryId===exchanges[0].id).external,false);
   const flows=portfolioExternalFlows(model),received=flows.find(f=>f.id===credit[0].id);
   assert.equal(received?.amountExactEUR,'100.75');
   assert.deepEqual(flows.filter(f=>f.id!==credit[0].id),combinedFlows);
   const providers=new Map(model.providers.map(p=>[p.id,p.name]));
   assert.deepEqual(model.positions.map(p=>[providers.get(p.providerId),p.currency,p.quantityExact]).sort(),
    [['Bitpanda','EUR','100.5'],['Kraken','EUR','104.65'],['Kraken','USD','81.2']]);
  };
  for(const files of [[creditFile,conversionFile],[conversionFile,creditFile]]){
   const before=await read();
   await picker(files,true);await preview();
   await page.getByText('75.35 EUR → 81.2 USD · 0.025 FEE verbraucht',{exact:true}).waitFor();
   await openCreditFields();await checkCredit(bitpandaCreditRow['Transaction ID']);
   assert.deepEqual(await read(),before);
   await save();
   const posted=await read();
   assert.equal(posted.revision,before.revision+1);
   assertCombined(posted.model);
   const combinedBackup=await exportThroughUI();
   await cleanProfile(async target=>{
    await restoreThroughUI(target,combinedBackup);
    const restored=await read(target);
    assertCombined(restored.model);
    await picker([fxFile(fxReuseFee,'Synthetic-Changed-Reference.csv'),creditFile],false,target);await preview(target);
    await verifyKrakenHold(target,/FEE-Ledger-ID oder Fiatbein gehört bereits/);
    assert.equal(await target.locator('#saveDialog').isVisible(),false);
    assert.deepEqual(await read(target),restored);
    await target.locator('#cancelDialog').click();await closed(target);
    await picker([...files].reverse(),false,target);
    await target.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed(target);
    assert.deepEqual(await read(target),restored);
   });
   await open(page);await undo(before);
  }
  console.log(name+' · Bitpanda + Kraken: gemeinsamer Picker, beide Dateireihenfolgen, einmalige Nachweise, Restore, Wiederwahl und Undo');

  await reset();
  const usdOpening={...mixedFunding[0],time:fxFunding[0].time,amount:'9.55',balance:'9.55'};
  await picker(mixedFile([...fxFunding,usdOpening,...mixedFunding.slice(1)]));await save();
  const exchange=mixedFile(fxConversion.map(row=>row.asset==='USD'?{...row,balance:'90.75'}:row),'Kraken-Combined-FX.csv');
  const allocation=mixedFile(mixedOut,'Kraken-Combined-Allocation.csv');
  const repeatedFee=fxReuseFee.map(row=>({...row,time:'2025-08-13 12:00:00',...(row.asset==='USD'?{balance:'27.1'}:{})}));
  const allocationAsFee=repeatedFee.map(row=>row.asset==='FEE'?{...row,txid:mixedOut[0].txid}:row);
  const feeAsAllocation=mixedBack.map((row,i)=>i===0?{...row,txid:fxConversion[2].txid}:row);
  const beforeConflict=await read();
  await picker([exchange,mixedFile(mixedOut.map((row,i)=>i===0?{...row,txid:fxConversion[2].txid}:row))],true);
  await preview();
  assert.equal(await page.locator('[data-import-case] > summary').filter({hasText:/Dieselbe Ledger-ID enthält widersprüchliche Quellfelder/}).count(),2);
  assert.equal(await page.locator('#saveDialog').isVisible(),false);
  await page.locator('#cancelDialog').click();await closed();
  assert.deepEqual(await read(),beforeConflict);
  for(const [index,files] of [[exchange,allocation],[allocation,exchange]].entries()){
   const before=await read();
   const assertKrakenCombination=model=>{
    const fx=model.journalEntries.find(entry=>entry.krakenFiatExchange);
    const moves=model.journalEntries.filter(entry=>entry.krakenMixedAllocation);
    assert.equal(model.journalEntries.filter(entry=>entry.krakenFiatExchange).length,1);
    assert.equal(fx.krakenFiatExchange.fee,'0.025');
    assert.equal(fx.evidenceIds.length,3);
    assert.equal(moves.length,2);
    assert.deepEqual(moves[0].krakenMixedAllocation,moves[1].krakenMixedAllocation);
    assert.ok(moves[0].krakenMixedAllocation.predecessorIds.includes(fx.id));
    assert.equal(new Set([fx.krakenFiatExchange.feeId,...moves[0].krakenMixedAllocation.ledgerIds]).size,5);
    assert.deepEqual(moves[0].postings.map(post=>post.amountBookEURExact),['UNKNOWN','UNKNOWN']);
    assert.deepEqual(moves[1].postings.map(post=>post.amountBookEURExact),['0','0']);
    for(const entry of moves){
     const booking=model.bookings.find(candidate=>candidate.journalEntryId===entry.id);
     assert.equal(booking.amountExactEUR,null);
     assert.equal(booking.external,false);
    }
    assert.equal(model.bookings.find(booking=>booking.journalEntryId===fx.id).external,false);
    const balance=new Map(model.positions.map(p=>[p.id,p.quantityExact]));
    assert.deepEqual(moves.map(entry=>entry.postings.map(post=>balance.get(post.positionId))),[['55.5','47.65'],['2.575','1.975']]);
    assert.equal(balance.get(fx.postings[0].positionId),'104.65');
    assert.equal(fx.postings[1].positionId,moves[0].postings[0].positionId);
    assert.deepEqual(model.externalCashFlows,before.model.externalCashFlows);
    assert.deepEqual(portfolioExternalFlows(model),portfolioExternalFlows(before.model));
   };
   await picker(files,true);await preview();
   await page.getByText('75.35 EUR → 81.2 USD · 0.025 FEE verbraucht',{exact:true}).waitFor();
   await page.getByText('Spot → Earn · 35.25 USD · 1.625 ETH',{exact:true}).waitFor();
   await page.getByText('1 Buchung mit offener EUR-Bewertung (UNKNOWN)',{exact:true}).waitFor();
   assert.deepEqual(await read(),before);
   if(index===0){
    await page.locator('#cancelDialog').click();await closed();
    assert.deepEqual(await read(),before);
    await picker(files);
   }
   await save();
   const posted=await read();
   assert.equal(posted.revision,before.revision+1);
   assertKrakenCombination(posted.model);
   if(index===0){
    const archive=await exportThroughUI({expectedRevision:posted.revision});
    await cleanProfile(async target=>{
     await restoreThroughUI(target,archive);
     const restored=await read(target);
     assertKrakenCombination(restored.model);
     for(const [file,message] of [
      [fxFile(repeatedFee),/FEE-Ledger-ID oder Fiatbein gehört bereits/],
      [fxFile(allocationAsFee),/bereits als FEE-Beleg oder Spot\/Earn-Bein gebunden/],
      [mixedFile(feeAsAllocation),/bereits als FEE-Beleg oder Spot\/Earn-Bein gebunden/],
     ]){
      await picker(file,false,target);await preview(target);
      await verifyKrakenHold(target,message);
      assert.equal(await target.locator('#saveDialog').isVisible(),false);
      await target.locator('#cancelDialog').click();await closed(target);
      assert.deepEqual(await read(target),restored);
     }
     await picker([...files].reverse(),false,target);
     await target.locator('#bookingImportResult').getByText(labels.duplicate).waitFor();await closed(target);
     assert.deepEqual(await read(target),restored);
    });
   }
   await open(page);await undo(before);
  }
  console.log(name+' · Kraken EUR/USD + Spot/Earn: gemeinsamer USD-Saldo, exklusive Ledger-IDs, UNKNOWN, Abbruch, Restore, Wiederwahl und Undo');
  if(['127.0.0.1','localhost'].includes(new URL(base).hostname))await runReplayStorage(browser,base);
  assert.deepEqual(jsErrors,[]);
 }catch(error){
  failed=true;
  if(restoreFailed)throw error; // The runner page belongs to the export profile.
  try{
   // Onboarding uses separate contexts. The runner page may still be about:blank.
   const runnerPage=await Promise.race([
    page.evaluate(()=>({
     blank:location.href==='about:blank',
     dialog:document.querySelector('#editDialog')?.innerText??null,
     toast:document.querySelector('#toast')?.innerText??null,
    })).catch(()=>null),
    delay(250,null,{ref:false}),
   ]);
   console.error(name,'CSV failure',{phase,runnerPage,jsErrors});
  }catch{} // Diagnostics must never replace the original exception.
  throw error;
 }finally{
  try{
   try{await browser.close();}finally{await origin.stop();}
  }catch(cleanupError){if(!failed)throw cleanupError;}
 }
}

for(const engine of (process.env.P0_CSV_ENGINES||'chromium,firefox,webkit').split(',')){
 await run(engine);
 if(!rd6Only&&!identityOnly&&!groupsOnly&&['127.0.0.1','localhost'].includes(new URL(base).hostname)){
  await runImportBatchUndo(engine,base);
  await runLinkedRemoval(engine,base);
 }
}
