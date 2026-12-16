import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium,firefox,webkit} from 'playwright';
import {backup,safeImport} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {linkedRemovalFixture} from './linked-removal-fixture.mjs';

const engines={chromium,firefox,webkit};
const ready=page=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const record=disk=>disk.portfolio;
const model=disk=>safeImport(JSON.parse(record(disk).raw));
const shown=locator=>locator.waitFor({state:'visible'});
const hidden=locator=>locator.waitFor({state:'hidden'});
const active=locator=>locator.evaluate(el=>el===document.activeElement);
const key=async(page,control)=>{await control.focus();await page.keyboard.press('Enter');};
const read=page=>page.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{
  const store=db.transaction('records').objectStore('records');
  const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const [keys,values]=await Promise.all([result(store.getAllKeys()),result(store.getAll())]);
  return Object.fromEntries(keys.map((key,index)=>[key,values[index]]));
 }finally{db.close();}
});
const fifo=disk=>replayJournalQuantities(model(disk),{includeCosts:true}).costs;

export async function runLinkedRemoval(name,base){
 const url=route=>new URL(route,base).href;
 const browser=await engines[name].launch({headless:true});
 const context=await browser.newContext({viewport:{width:320,height:730},acceptDownloads:true});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 const dialog=page.locator('#editDialog'),save=page.locator('#saveDialog'),cancel=page.locator('#cancelDialog');
 const toast=page.locator('#toast'),undo=toast.getByRole('button',{name:'Rückgängig',exact:true});
 const positionUndo=page.locator('#positionUndo button'),accountUndo=page.locator('#accountUndo button');
 const open=async(route)=>{await page.goto(url(route));await ready(page);};
 const position=id=>page.locator('#positionList [data-position-id="'+id+'"]');
 const enterAccount=async id=>{
  const provider=page.locator('[data-provider-settings=bank]'),account=provider.locator('[data-account-evidence="'+id+'"]');
  if(!await provider.evaluate(el=>el.open))await key(page,provider.locator(':scope > summary'));
  if(!await account.evaluate(el=>el.open))await key(page,account.locator(':scope > summary'));
  return account;
 };
 const noOverflow=async()=>assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 try{
  await open('?page=more#moreData');
  const fixture=linkedRemovalFixture(),proofId='a'.repeat(64);
  fixture.journalEntries.find(e=>e.id==='asset-buy').evidenceIds=[proofId];
  setArchivePresentation(fixture,{bookingIds:['asset-buy']});
  await page.locator('#backupFile').setInputFiles({name:'Synthetische-Verknuepfungen.json',mimeType:'application/json',
   buffer:Buffer.from(backup(fixture,{includeHistory:true}))});
  await shown(toast.getByText(/Backup wiederhergestellt/));
  await open('?page=positions');
  const initial=await read(page),direct=position('empty').getByRole('button',{name:'Leere Position löschen'});
  const manager=page.locator('#positionListHead');
  await key(page,manager.getByRole('button',{name:'Verwalten'}));
  const cashDetail=position('cash').locator('.holding-expand');
  await key(page,cashDetail.locator(':scope>summary'));
  const cashLinks=cashDetail.getByRole('button',{name:'Buchungen und Belege'});
  await key(page,cashLinks);await shown(dialog);
  assert.equal(await dialog.locator('#linkedObjectBookingRows details').count(),6);
  await page.keyboard.press('Escape');await hidden(dialog);assert.ok(await active(cashLinks));
  await key(page,cashLinks);await shown(dialog);
  const done=manager.getByRole('button',{name:'Fertig'});
  await done.evaluate(async button=>{
   const editor=document.getElementById('editDialog');
   const closed=new Promise(resolve=>editor.addEventListener('close',resolve,{once:true}));
   // Move focus after cancellation but before the native close event runs.
   editor.dispatchEvent(new Event('cancel',{cancelable:true}));
   button.focus();
   await closed;
  });
  assert.ok(await active(done),'The queued close event preserves the newer keyboard focus');
  await key(page,manager.getByRole('button',{name:'Fertig'}));
  assert.deepEqual(await read(page),initial);
  await key(page,position('empty').locator('.holding-expand>summary'));
  await key(page,direct);await shown(dialog);assert.ok(await active(cancel));await noOverflow();
  await page.keyboard.press('Escape');await hidden(dialog);assert.ok(await active(direct));
  assert.deepEqual(await read(page),initial);
  await key(page,direct);await page.clock.install();await key(page,save);await hidden(dialog);
  await shown(undo);await shown(positionUndo);
  const emptyRemoved=await read(page),emptyReceipt=emptyRemoved['booking-undo/'+record(emptyRemoved).bookingUndo.entries.at(-1).id];
  assert.equal(record(emptyRemoved).revision,record(initial).revision+1);
  assert.equal(model(emptyRemoved).positions.some(p=>p.id==='empty'),false);
  assert.ok(emptyReceipt.linked);assert.equal(emptyReceipt.raw,undefined);
  await page.clock.runFor(6500);assert.ok(await undo.isVisible());
  await page.clock.runFor(650);await hidden(undo);await shown(positionUndo);
  await page.reload();await ready(page);await shown(positionUndo);await key(page,positionUndo);await hidden(positionUndo);
  assert.equal(record(await read(page)).raw,record(initial).raw);

  const beforeDefi=await read(page);
  assert.equal(await position('defi-child').count(),0);
  const baseDetail=position('defi-base').locator('.holding-expand');
  const defiDetail=position('defi-child').locator('.holding-expand');
  await key(page,page.locator('#positionFilterPanel > summary'));
  await page.locator('#positionSearch').fill('Test-Token');
  assert.equal(await position('defi:second').count(),0);
  await key(page,page.locator('#positionListHead').getByRole('button',{name:'Verwalten'}));
  await key(page,baseDetail.locator(':scope>summary'));
  const dependents=baseDetail.getByRole('link');
  assert.deepEqual(await dependents.allTextContents(),['Gebundener Test-Token ansehen','Zweiter <Synthetik-Token> ansehen']);
  await key(page,dependents.first());
  await shown(defiDetail);
  await page.waitForFunction(()=>document.activeElement?.closest('[data-position-id]')?.dataset.positionId==='defi-child');
  const representative=defiDetail.getByRole('link',{name:'Test-Token ansehen',exact:true});
  await shown(representative);
  await page.goBack();
  await position('defi-child').waitFor({state:'detached'});
  await key(page,baseDetail.locator(':scope>summary'));
  await key(page,dependents.first());
  await key(page,representative);
  await page.waitForFunction(()=>document.activeElement?.closest('[data-position-id]')?.dataset.positionId==='defi-base');
  assert.equal(await position('defi:second').count(),0);
  await key(page,baseDetail.getByRole('link',{name:'Zweiter <Synthetik-Token> ansehen'}));
  await page.waitForFunction(()=>document.activeElement?.closest('[data-position-id]')?.dataset.positionId==='defi:second');
  await key(page,position('defi:second').getByRole('link',{name:'Test-Token ansehen',exact:true}));
  await page.waitForFunction(()=>document.activeElement?.closest('[data-position-id]')?.dataset.positionId==='defi-base');
  assert.ok(await baseDetail.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.locator('#positionSearch').fill('');
  await key(page,page.locator('#positionListHead').getByRole('button',{name:'Fertig'}));
  if(!await position('defi-base').locator('.holding-expand').evaluate(e=>e.open))await key(page,position('defi-base').locator('.holding-expand>summary'));
  await key(page,position('defi-base').getByRole('button',{name:'Test-Token löschen'}));await shown(dialog);await hidden(save);
  await key(page,dialog.getByRole('link',{name:'Gebundener Test-Token ansehen'}));await hidden(dialog);
  await shown(defiDetail);await page.waitForFunction(()=>document.activeElement?.closest('[data-position-id]')?.dataset.positionId==='defi-child');
  await shown(representative);
  const archivedLinks=defiDetail.getByRole('button',{name:'Buchungen und Belege'});
  await key(page,archivedLinks);await shown(dialog);await hidden(save);
  await shown(dialog.getByText('Keine Buchungen mit bestätigtem Positionsbezug im Journal.'));
  await key(page,dialog.getByRole('button',{name:'Zurück zur Position'}));await hidden(dialog);
  assert.ok(await active(archivedLinks));
  assert.deepEqual(await read(page),beforeDefi,'Relationship navigation and the blocked deletion leave every stored value unchanged');

  await open('?page=more#moreData');
  const incomplete=linkedRemovalFixture();
  incomplete.positions.find(p=>p.id==='defi-child').representedByPositionId='missing-representative';
  await page.locator('#backupFile').setInputFiles({name:'Synthetische-Verknuepfung-ohne-Ziel.json',mimeType:'application/json',
   buffer:Buffer.from(backup(incomplete,{includeHistory:true}))});
  await shown(toast.getByText(/Verknüpfte wirtschaftliche Position fehlt/));
  assert.deepEqual(await read(page),beforeDefi,'Restore rejects a missing reference without a write');

  // The in-app tab switches synchronously. A hash-only goto can defer route focus to the next frame.
  const accountsTab=page.locator('#sectionNav [data-section="moreAccounts"]');
  await key(page,accountsTab);
  assert.equal(await accountsTab.getAttribute('aria-current'),'page');
  const bankAccount=await enterAccount('bank-account');
  const baseline=await read(page),deleteBank=bankAccount.getByRole('button',{name:'Konto löschen'});
  const accountLinks=bankAccount.getByRole('button',{name:'Buchungen und Belege'});
  await key(page,accountLinks);await shown(dialog);await hidden(save);
  const related=dialog.locator('#linkedObjectBookingRows details');
  assert.equal(await related.count(),6);
  const archivedBuy=related.filter({hasText:/Test-ETF.*Archiviert/});
  await key(page,archivedBuy.locator('summary'));await noOverflow();
  await shown(archivedBuy.getByText(proofId,{exact:true}));
  await shown(archivedBuy.getByText('Verrechnungsposition',{exact:true}));
  assert.equal(await dialog.getByText('asset-opening',{exact:true}).count(),0);
  const journalJump=archivedBuy.getByRole('link',{name:'Buchung im Journal ansehen'});
  await key(page,journalJump);await hidden(dialog);
  await page.waitForFunction(()=>document.activeElement?.matches('.booking-meta > summary')&&document.activeElement.closest('[data-booking-id]')?.dataset.bookingId==='asset-buy');
  assert.deepEqual(await read(page),baseline,'account evidence jump is read-only');
  await page.reload();await ready(page);
  await page.waitForFunction(()=>document.activeElement?.closest('[data-booking-id]')?.dataset.bookingId==='asset-buy');
  assert.deepEqual(await read(page),baseline,'archived journal target survives reload');
  // Reload retains the earlier account entry in browser history.
  await page.goBack();await ready(page);
  assert.equal(new URL(page.url()).hash,'#moreAccounts');
  await enterAccount('bank-account');
  await key(page,accountLinks);await shown(dialog);

  await key(page,dialog.getByRole('button',{name:'Zurück zum Konto'}));await hidden(dialog);
  assert.ok(await active(accountLinks));
  assert.deepEqual(await read(page),baseline);
  await key(page,deleteBank);await shown(dialog);await hidden(save);await noOverflow();
  const conflict=dialog.getByRole('link',{name:/Test-ETF.*Kauf.*ansehen/}).first();
  assert.ok(await conflict.isVisible());assert.deepEqual(await read(page),baseline);
  const destination=await conflict.getAttribute('href');
  await key(page,conflict);await hidden(dialog);await page.waitForURL(url(destination));
  const details=page.locator('[data-booking-id="asset-buy"] .booking-meta');
  await shown(details);assert.ok(await details.evaluate(el=>el.open));
  await page.waitForFunction(()=>document.activeElement?.closest('[data-booking-id]')?.dataset.bookingId==='asset-buy');
  await page.reload();await ready(page);await shown(details);assert.ok(await details.evaluate(el=>el.open));
  assert.deepEqual(await read(page),baseline,'A blocked preview and its conflict link are read-only');

  await open('?page=more#moreAccounts');
  const emptyAccount=await enterAccount('empty-account');
  await key(page,emptyAccount.getByRole('button',{name:'Konto bearbeiten'}));
  await key(page,page.locator('#deleteAccount'));await shown(dialog);await key(page,save);await hidden(dialog);
  await shown(accountUndo);await shown(undo);
  await toast.hover();await page.clock.runFor(7100);assert.ok(await undo.isVisible());
  await undo.focus();await page.mouse.move(10,10);await page.clock.runFor(7100);assert.ok(await undo.isVisible());
  assert.ok(await active(undo));await page.keyboard.press('Enter');await hidden(accountUndo);
  assert.equal(record(await read(page)).raw,record(baseline).raw);

  // Use the existing dashboard position detail for the complete financial action.
  await open('');
  const provider=page.locator('#providerOverview details[data-provider-id=bank]');
  await key(page,provider.locator(':scope > summary'));
  const detail=position('asset').locator('.holding-expand');
  await key(page,provider.locator('.asset-jump[data-position-id=asset]'));
  await key(page,detail.getByRole('button',{name:'Test-ETF löschen'}));await shown(dialog);await noOverflow();
  assert.match(await dialog.locator('#linkedRemovalBalances').innerText(),/Verrechnungskonto.*212 → 196 EUR \(-16 EUR\)/);
  assert.match(await dialog.innerText(),/Eröffnungen.*\(1\)/);
  const before=await read(page);
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    if(String(key).startsWith('booking-undo/')){
     IDBObjectStore.prototype.put=put;
     throw new DOMException('Synthetisches Speicherlimit','QuotaExceededError');
    }
    return put.call(this,value,key);
   };
  });
  await key(page,save);await shown(page.locator('#dialogError'));
  assert.deepEqual(await read(page),before,'Quota leaves every stored value and the revision byte-identical');
  await key(page,save);await hidden(dialog);
  const removed=await read(page),prior=model(before),after=model(removed);
  assert.equal(record(removed).revision,record(before).revision+1);
  assert.deepEqual(after.journalEntries,prior.journalEntries.filter(e=>!e.postings.some(p=>p.positionId==='asset')));
  assert.deepEqual(after.bookings,prior.bookings.filter(b=>b.positionId!=='asset'));
  assert.deepEqual(fifo(removed).get('retained'),fifo(before).get('retained'));
  await open('?page=positions');await shown(positionUndo);
  if(!await position('empty').locator('.holding-expand').evaluate(e=>e.open))await key(page,position('empty').locator('.holding-expand>summary'));
  await key(page,position('empty').getByRole('button',{name:'Leere Position löschen'}));await shown(dialog);
  await key(page,save);await hidden(dialog);
  await key(page,positionUndo);await shown(position('empty'));
  const latestUndone=await read(page);
  assert.equal(record(latestUndone).raw,record(removed).raw);
  assert.equal(record(latestUndone).bookingUndo.entries.at(-1).id,record(removed).bookingUndo.entries.at(-1).id);
  await key(page,positionUndo);await hidden(positionUndo);
  const undone=await read(page);
  assert.equal(record(undone).raw,record(before).raw);
  assert.deepEqual(fifo(undone),fifo(before));

  if(!await position('asset').locator('.holding-expand').evaluate(e=>e.open))await key(page,position('asset').locator('.holding-expand>summary'));
  await key(page,position('asset').getByRole('button',{name:'Test-ETF löschen'}));await shown(dialog);
  const second=await context.newPage();await second.goto(url('?page=positions'));await ready(second);
  await key(second,second.locator('#positionListHead').getByRole('button',{name:'Verwalten'}));
  await key(second,second.getByRole('button',{name:'Leere Position bearbeiten'}));
  const secondDialog=second.locator('#editDialog');
  await secondDialog.getByLabel('Notiz (optional)',{exact:true}).fill('Synthetischer Zweittab');
  await key(second,second.locator('#saveDialog'));await hidden(secondDialog);
  const winner=await read(second);
  assert.equal(model(winner).positions.find(p=>p.id==='empty').notes,'Synthetischer Zweittab');
  await key(page,save);await shown(page.locator('#dialogError'));
  assert.deepEqual(await read(page),winner,'Stale confirmation keeps the winning tab’s bytes and revision');
  await second.close();
  assert.deepEqual(errors,[]);
  console.log(name+' · Karte 19 · 320 CSS-px · Positionszuordnungen, Liste, Konto, Detail, Konfliktlink, sieben Sekunden, Hover, Fokus, dauerhafte Rücknahme, exakte Postings und FIFO, Restore, Quota, CAS');
 }finally{await context.close();await browser.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const base=process.env.LINKED_REMOVAL_BASE||'http://127.0.0.1:4173/';
 for(const name of (process.env.LINKED_REMOVAL_ENGINES||'chromium').split(','))await runLinkedRemoval(name,base);
}
