import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium,firefox,webkit} from 'playwright';
import {stoppableOrigin} from './browser-local-offline.mjs';
import {alteredCash,cashA,cashB,cashC,depotBuy,usesCash} from './import-batch-undo-fixture.mjs';

const engines={chromium,firefox,webkit};
const base=process.env.BATCH_UNDO_BASE||'http://127.0.0.1:4173/';
const shown=(locator)=>locator.waitFor({state:'visible'});
const hidden=(locator)=>locator.waitFor({state:'hidden'});
const active=locator=>locator.evaluate(el=>el===document.activeElement);
const record=([keys,values])=>values[keys.indexOf('portfolio')];
const model=disk=>JSON.parse(record(disk).raw);

function bRecords(m){
 const b=m.bookings.find(b=>b.importSource?.externalId==='B-IN');
 return [b,m.journalEntries.find(entry=>entry.id===b.journalEntryId),m.externalCashFlows.find(flow=>flow.id===b.id)];
}
const balance=m=>m.positions.find(p=>p.kind==='cash').quantityExact;
const batchFor=(m,externalId)=>{
 const booking=m.bookings.find(b=>b.importSource?.externalId===externalId);
 return m.csvSourceState.batches.find(batch=>batch.bookings?.includes(booking.id));
};
const read=page=>page.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{
  const store=db.transaction('records').objectStore('records');
  const result=request=>new Promise((resolve,reject)=>{
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  return await Promise.all([result(store.getAllKeys()),result(store.getAll())]);
 }finally{db.close();}
});

export async function runImportBatchUndo(name,base){
 const browser=await engines[name].launch(name==='chromium'?{executablePath:process.env.P0_CSV_CHROMIUM,args:['--no-sandbox']}:undefined);
 const origin=await stoppableOrigin(base);
 const errors=[];
 const makeContext=async(width=390)=>{
  const context=await browser.newContext({viewport:{width,height:844},acceptDownloads:true});
  context.on('dialog',dialog=>dialog.accept());
  context.on('page',page=>{
   page.setDefaultTimeout(10000);
   page.on('pageerror',error=>errors.push(error.message));
  });
  return context;
 };
 const url=query=>new URL(query,origin.url).href;
 const ready=page=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const open=async page=>{
  const response=await page.goto(url('?page=bookings'));
  await ready(page);return response;
 };
 const dialog=page=>page.locator('#editDialog');
 const choose=async(page,file,key=false)=>{
  const button=page.getByRole('button',{name:'CSV importieren',exact:true}),chooser=page.waitForEvent('filechooser');
  if(key){await button.focus();await page.keyboard.press('Enter');}else await button.click();
  await (await chooser).setFiles(file);
 };
 const importCSV=async(page,file,key=false)=>{
  await choose(page,file,key);
  await shown(page.getByRole('heading',{name:'Importvorschau',exact:true}));
  await page.getByRole('button',{name:'Importieren',exact:true}).click();
  await hidden(dialog(page));await shown(page.locator('#undoBookingAction'));
 };
 const confirm=page=>page.locator('#saveDialog');
 const close=async page=>{await page.locator('#cancelDialog').click();await hidden(dialog(page));};
 const batchPreview=async(page,id,key=false)=>{
  const details=page.locator('#importBatchManagement'),summary=details.locator('summary');
  if(!(await details.evaluate(el=>el.open))){
   if(key){await summary.focus();await page.keyboard.press('Enter');}else await summary.click();
  }
  const selection=page.getByLabel('Importstapel',{exact:true});
  if(key){
   await page.keyboard.press('Tab');assert.ok(await active(selection));
   await page.keyboard.press('End');assert.equal(await selection.inputValue(),id);
  }else await selection.selectOption(id);
  if(key){
   await page.keyboard.press('Tab');assert.ok(await active(page.locator('#previewImportBatch')));
   await page.keyboard.press('Enter');
  }else await page.getByRole('button',{name:'Stapel prüfen',exact:true}).click();
  await shown(page.getByRole('heading',{name:'Importstapel zurücknehmen',exact:true}));
 };
 const consent=page=>page.getByRole('checkbox',{name:'Ich bestätige die Rücknahme dieses Importstapels.'});
 const blockedPreview=async(page,id,reason)=>{
  const before=await read(page);
  await batchPreview(page,id);
  assert.match(await dialog(page).innerText(),reason);
  assert.ok(await confirm(page).isHidden());
  await close(page);
  assert.deepEqual(await read(page),before);
 };
 const exportBackup=async page=>{
  await page.goto(url('?page=more#moreData'));await ready(page);
  const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#exportBackup').click()]);
  return {name:file.suggestedFilename(),mimeType:'application/json',buffer:await readFile(await file.path())};
 };
 const restore=async(page,file)=>{
  await page.goto(url('?page=more#moreData'));await ready(page);
  await page.locator('#backupFile').setInputFiles(file);
  await shown(page.locator('#toast').getByText(/Backup wiederhergestellt/));
  await hidden(page.locator('#restoreProgress'));await open(page);
 };
 const backupOf=raw=>({name:'Synthetisches-Portfolio.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
 const profile=async action=>{
  const context=await makeContext();
  try{const page=await context.newPage();await open(page);await action(page);}
  finally{await context.close();}
 };
 try{
  const context=await makeContext(320);
  let page=await context.newPage();await open(page);
  await importCSV(page,cashA,true);
  const stateA=await read(page);assert.equal(balance(model(stateA)),'80');
  await importCSV(page,cashB);
  const full=await read(page),m=model(full),a=batchFor(m,'A-IN'),b=batchFor(m,'B-IN'),independent=bRecords(m);
  assert.equal(balance(m),'87');
  const shippingBackup=await exportBackup(page);
  await open(page);

  // The live preview and Escape use the normal booking management controls.
  await batchPreview(page,a.id,true);
  assert.match(await dialog(page).innerText(),/2025-01-01 bis 2025-01-02/);
  assert.match(await dialog(page).innerText(),/87 → 7 EUR/);
  assert.equal(await dialog(page).evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  assert.deepEqual(await read(page),full);
  await page.keyboard.press('Escape');await hidden(dialog(page));
  assert.ok(await active(page.locator('#previewImportBatch')));
  assert.deepEqual(await read(page),full);

  // Force a storage abort after the reversal tried to write its local Undo.
  await batchPreview(page,a.id);
  await consent(page).check();
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    const result=put.call(this,value,key);
    if(String(key).startsWith('booking-undo/')){
     this.transaction.abort();
     IDBObjectStore.prototype.put=put;
    }
    return result;
   };
  });
  await confirm(page).click();
  await shown(page.locator('#dialogError:not(.hidden)'));
  assert.deepEqual(await read(page),full);
  await page.close();page=await context.newPage();await open(page);
  assert.deepEqual(await read(page),full);

  // A stale confirmation loses the CAS to a real import in another tab.
  await batchPreview(page,a.id);await consent(page).check();
  const tab=await context.newPage();await open(tab);await importCSV(tab,cashC);
  const winner=await read(tab);
  await confirm(page).click();
  await shown(page.locator('#dialogError:not(.hidden)'));
  assert.match(await page.locator('#dialogError').innerText(),/anderen Tab/);
  assert.ok(record(winner).revision>record(full).revision);
  assert.deepEqual(await read(page),winner);
  await tab.locator('#undoBookingAction').click();
  await tab.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
  await tab.close();
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await origin.setOffline(true);
  await page.close();page=await context.newPage();
  assert.ok((await open(page)).fromServiceWorker());
  const beforeReverse=await read(page);
  assert.deepEqual(model(beforeReverse),m);

  await batchPreview(page,a.id,true);
  const checkbox=consent(page),submit=confirm(page);
  for(let i=0;i<10&&!(await active(checkbox));i++)await page.keyboard.press('Tab');
  assert.ok(await active(checkbox));
  await page.keyboard.press('Space');
  for(let i=0;i<10&&!(await active(submit));i++)await page.keyboard.press('Tab');
  assert.ok(await active(submit));
  await page.keyboard.press('Enter');
  // A queued second click must not pop B or introduce a second revision.
  await page.keyboard.press('Enter');
  await hidden(dialog(page));
  const seven=await read(page);
  assert.equal(record(seven).revision,record(beforeReverse).revision+1);
  assert.equal(balance(model(seven)),'7');
  assert.deepEqual(bRecords(model(seven)),independent);
  assert.equal(model(seven).csvSourceState.batches.some(batch=>batch.id===a.id),false);
  assert.deepEqual(model(seven).csvSourceState.batches.find(batch=>batch.id===b.id),b);
  assert.ok((await page.reload()).fromServiceWorker());await ready(page);
  assert.deepEqual(await read(page),seven);

  await choose(page,alteredCash);await shown(page.getByRole('heading',{name:'Importvorschau',exact:true}));
  await page.locator('[data-import-details] > summary').click();
  assert.match(await page.locator('#csvReview').innerText(),/widerspricht dem zurückgenommenen Import/);
  assert.ok(await confirm(page).isHidden());await close(page);
  assert.deepEqual(await read(page),seven);
  await importCSV(page,cashA,true);
  const again=await read(page);
  assert.equal(balance(model(again)),'87');
  assert.equal(record(again).revision,record(seven).revision+1);
  assert.deepEqual(bRecords(model(again)),independent);
  assert.equal(model(again).csvSourceState.cashReimports,undefined);
  assert.ok((await page.reload()).fromServiceWorker());await ready(page);
  await page.locator('#undoBookingAction').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
  assert.deepEqual(model(await read(page)),model(seven));
  await origin.setOffline(false);

  await profile(async restored=>{
   await restore(restored,shippingBackup);
   const view=await read(restored);
   assert.deepEqual(model(view),m);
   const undo=record(view).bookingUndo;
   assert.equal(undo.revision,record(view).revision);
   assert.deepEqual(undo.entries,[record(full).bookingUndo.entries.at(-1)]);
   await restored.locator('#undoBookingAction').click();
   await restored.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
   assert.deepEqual(model(await read(restored)),model(stateA));
  });
  await profile(async restored=>{
   await restore(restored,shippingBackup);
   await batchPreview(restored,a.id);
   await consent(restored).check();
   await confirm(restored).click();await hidden(dialog(restored));
   const after=await read(restored);
   assert.equal(balance(model(after)),'7');
   assert.deepEqual(bRecords(model(after)),independent);
  });
  await profile(async restored=>{
   const old=structuredClone(m);delete old.csvSourceState.batches;
   await restore(restored,backupOf(old));
   const before=await read(restored);
   await restored.locator('#importBatchManagement summary').click();
   assert.match(await restored.locator('#importBatchUnavailable').innerText(),/ohne eindeutige Stapel-ID/);
   assert.ok(await restored.locator('#previewImportBatch').isHidden());
   assert.deepEqual(await read(restored),before);
  });
  await profile(async restored=>{
   const conflict=structuredClone(m);conflict.accounts[0].type='savings';
   await restore(restored,backupOf(conflict));
   await blockedPreview(restored,a.id,/Konten oder Quellzuordnungen/);
  });
  await profile(async restored=>{
   const conflict=structuredClone(m);
   const entry=conflict.journalEntries.find(e=>e.id===independent[1].id);
   const other=conflict.journalEntries.find(e=>e.id!==entry.id);
   entry.evidenceIds.push(other.evidenceIds[0]);
   await restore(restored,backupOf(conflict));
   await blockedPreview(restored,a.id,/gemeinsam genutzt/);
  });
  await profile(async target=>{
   await importCSV(target,cashA);await importCSV(target,cashB);await importCSV(target,usesCash);
   const current=model(await read(target));
   await blockedPreview(target,batchFor(current,'A-IN').id,/spätere Buchung/);
  });
  await profile(async target=>{
   await importCSV(target,depotBuy('01.01.2025','A-BUY','2'));
   const purchased=model(await read(target)),id=batchFor(purchased,'A-BUY').id;
   const sale=await target.evaluate(async raw=>{
    const {safeImport}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js');
    const draft=safeImport(raw),positionId=draft.bookings[0].positionId;
    executeTransaction(draft,{id:'other-lot',type:'buy',date:'2025-01-02',positionId,quantity:'3',unitPrice:'2.5'});
    executeTransaction(draft,{id:'uses-a',type:'sell',date:'2025-01-10',positionId,quantity:'1',unitPrice:'5'});
    return draft;
   },purchased);
   await restore(target,backupOf(sale));
   await blockedPreview(target,id,/FIFO-Lots/);
  });
  assert.deepEqual(errors,[]);
  console.log(name+' · 87 → 7 → 87 EUR, B unverändert, Doppelauslösung, Zweittab-CAS, Offline, Abbruch, Restore, Altbackup, Konto-/Quellkonflikt und FIFO');
 }finally{await browser.close();await origin.stop();}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 for(const name of (process.env.BATCH_UNDO_ENGINES||'chromium,firefox,webkit').split(','))await runImportBatchUndo(name,base);
}
