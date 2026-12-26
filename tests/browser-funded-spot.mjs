// SETUP_BINARY="$(command -v chromium)" node tests/browser-funded-spot.mjs
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {undoFromBookings} from './csv-format-browser-fixture.mjs';
import {blankModel,backup} from '../src/model.js';
import {bitpandaCreditFile,bitpandaCreditRow} from './p0-multi-csv-fixture.mjs';
import {conflictingLinks,filesFor,portfolio,oldJournal,oldShared,asset,restore,rows} from './funded-spot-fixture.mjs';

const receipt=m=>({
 accounts:m.accounts,providers:m.providers,positions:m.positions.map(p=>[p.id,p.accountId,p.quantityExact,p.costBasisExact]),
 flows:m.externalCashFlows,links:m.csvSourceState.links,bindings:m.csvSourceState.bindings,
 batches:m.csvSourceState.batches.map(({count,bookings,blocked})=>[count,bookings,blocked]),
 ledger:m.bookings.map(b=>[b.id,b.type,b.positionId,b.date,b.quantityExact,b.amountExactEUR,b.feeEUR,b.taxEUR,b.importSource.sourcePayload,
  m.journalEntries.find(j=>j.id===b.journalEntryId).evidenceIds])
});
const reference=new Map();
const baseURL='http://127.0.0.1:4173/';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const ready=p=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
 try{return await new Promise((ok,no)=>{
  const req=db.transaction('records').objectStore('records').get('portfolio');
  req.onsuccess=()=>ok(req.result??null);req.onerror=()=>no(req.error);
 });}finally{db.close();}
});
async function run(width,profile,entry){
 const ctx=await browser.newContext({viewport:{width,height:800},hasTouch:true,serviceWorkers:'block'});
 const errors=[],reads=[];
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(url.origin!==new URL(baseURL).origin||req.method()!=='GET'||! /^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)||!existsSync(path)){
   errors.push(['blocked',path]);return route.abort();
  }
  if(path==='src/csv-intake-worker.js'){
   const counter="const readFile=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){console.info('synthetic csv read '+this.name);return readFile.apply(this,arguments)};\n";
   return route.fulfill({contentType:'text/javascript',body:counter+readFileSync(path,'utf8')});
  }
  return route.fulfill({path});
 });
 await ctx.addInitScript(()=>{
  window.writes=[];window.batches=0;
  const put=IDBObjectStore.prototype.put,send=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(x){
   if((x?.files??x)?.[0]?.file instanceof File)window.batches++;
   return send.apply(this,arguments);
  };
  IDBObjectStore.prototype.put=function(value,key){
   if(this.name==='records'){
    window.writes.push(key.split('/')[0]);
    if(window.failQuota&&key==='portfolio')throw new DOMException('Synthetic quota','QuotaExceededError');
   }
   return put.apply(this,arguments);
  };
 });
 const p=await ctx.newPage(),el=s=>p.locator(s);
 let pickers=0;
 p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>d.accept());p.on('filechooser',()=>pickers++);
 p.on('console',msg=>{if(msg.text().startsWith('synthetic csv read '))reads.push(msg.text().slice(19));});
 const writes=()=>p.evaluate(()=>window.writes);
 const seed=async model=>p.evaluate(async m=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
 },model);
 const trigger={journal:'#openCSVImport',sources:'#csvHistory'}[entry];
 const start=async()=>{
  if(p.url().includes('?page='))await p.goto(baseURL);
  await p.goto(baseURL+(entry==='journal'?'?page=bookings':entry==='sources'?'?page=more#moreSources':'?page=more#moreData'));
  await ready(p);if(!trigger&&!await el('#detailedCSVReview').isVisible())await el('#dataImportTools > summary').tap();
  await p.evaluate(()=>window.writes=[]);
 };
 const pick=async(files=filesFor())=>{
  const n=pickers;
  reads.length=0;await p.evaluate(()=>window.batches=0);
  if(!trigger)await el('#detailedCSVReview').tap();
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),el(trigger??'#csvFile').tap()]);
  await picker.setFiles(files);
  await el('#csvAnalysisStatus').filter({hasText:/Drei Buchungen bereits vorhanden|Keine Übernahme/})
   .or(el('[data-shared=targets]')).first().waitFor();
  assert.equal(pickers-n,1);assert.equal(await p.evaluate(()=>window.batches),1);
  assert.deepEqual(reads,files.map(f=>f.name));assert.equal(await el('dialog[open]').count(),1);
  assert.ok(await el('#saveDialog').isDisabled());assert.deepEqual(await writes(),[]);
 };
 const close=async()=>{await el('#cancelDialog').tap();await el('#editDialog').waitFor({state:'hidden'});};
 const force=()=>el('#editorForm').evaluate(f=>{f.requestSubmit();f.requestSubmit();});
 const approve=async()=>{
  for(const key of ['targets','opening','kraken-external','bitpanda-external'])await el('[data-shared='+key+']').check();
  await el('[data-shared=closing]').fill('50,00');
  await el('[data-shared=simulate]').tap();
  await el('[data-shared=backup]:enabled').waitFor();
  const preview=await el('[data-shared=preview]').innerText();
  assert.match(preview,/3 Buchungen neu/);assert.match(preview,/0 offene Prüfgruppen/);assert.match(preview,/Einstand für 3 ETH laut Kaufbeleg beträgt 60 EUR/);
  assert.equal(await el('dialog[open]').evaluate(d=>d.scrollWidth<=d.clientWidth+1),true);
  assert.ok(await el('#saveDialog').isDisabled());
  await Promise.all([p.waitForEvent('download'),el('[data-shared=backup]').tap()]);
  await el('[data-shared=approve]').check();assert.ok(await el('#saveDialog').isEnabled());
  assert.deepEqual(await writes(),[]);assert.equal(reads.length,2);assert.equal(await p.evaluate(()=>window.batches),1);
 };
 const repeat=async(files=filesFor([...rows].reverse()).reverse())=>{
  const before=await read(p);
  await pick(files);
  assert.match(await el('#csvAnalysisStatus').innerText(),/Drei Buchungen bereits vorhanden/);
  assert.ok(await el('[data-shared=simulate]').isHidden());
  await force();await close();
  assert.deepEqual(await writes(),[]);assert.deepEqual(await read(p),before);
 };
 try{
  await p.goto(baseURL);await ready(p);
  if(profile!=='empty')await seed(portfolio(profile));
  await start();const before=await read(p);
  if(profile==='empty'){
   await pick();await el('[data-shared=simulate]').tap();
   await el('[data-shared=status]').filter({hasText:/ausdrücklich bestätigen/}).waitFor();
   assert.ok(await el('[data-shared=backup]').isDisabled());await force();await close();
   assert.deepEqual(await writes(),[]);assert.deepEqual(await read(p),before);
   await pick();await approve();await el('[data-shared=closing]').fill('49');
   assert.ok(await el('#saveDialog').isDisabled());await force();await close();assert.deepEqual(await writes(),[]);
  }
  await pick();await approve();await force();
  await el('#editDialog').waitFor({state:'hidden'});
  const saved=await read(p),model=JSON.parse(saved.raw);
  assert.equal(saved.revision,(before?.revision??0)+1);
  assert.deepEqual(await writes(),['booking-undo','portfolio']);
  assert.deepEqual(model.csvSourceState.batches.map(b=>b.count),[3]);assert.ok(model.csvSourceState.batches[0].proof);
  assert.equal(model.bookings.length,3);assert.equal(model.csvSourceState.links.length,2);
  assert.deepEqual([asset(model).costBasisExact,...model.positions.map(p=>p.quantityExact).sort()],['60','3','40','50']);
  if(!reference.has(profile))reference.set(profile,receipt(model));
  assert.deepEqual(receipt(model),reference.get(profile));
  await p.reload();await ready(p);assert.deepEqual(await read(p),saved);
  await start();await repeat();
  await undoFromBookings(p);await el('#toast').filter({hasText:/rückgängig gemacht/}).waitFor();
  const undo=await read(p);assert.equal(undo.revision,saved.revision+1);
  assert.equal(undo.raw,before?.raw??backup(blankModel(),{includeHistory:true}));
  await seed(restore(model));await start();await repeat(filesFor());
  if(entry==='sources'&&profile==='empty'){
   for(const [why,changed] of conflictingLinks(model)){
    await seed(restore(changed));await start();const prior=await read(p);
    for(const files of [filesFor(),filesFor([...rows].reverse()).reverse()]){
     await pick(files);
     const status=el('#csvAnalysisStatus');
     assert.ok(await status.isVisible());
     assert.match(await status.innerText(),/Keine Übernahme: Kraken-Belegzuordnung offen/,why);
     assert.doesNotMatch(await el('#editDialog').innerText(),/Drei Buchungen bereits vorhanden|0 offene Prüfgruppen/);
     assert.ok(await el('[data-shared=simulate]').isHidden());
     await el('[data-shared=simulate]').evaluate(button=>button.click());
     await el('[data-shared=approve]').evaluate(box=>{box.disabled=false;box.checked=true;box.dispatchEvent(new Event('change'));});
     assert.ok(await el('#saveDialog').isDisabled());
     await force();await close();
     assert.deepEqual(await writes(),[]);assert.deepEqual(await read(p),prior);
    }
   }
   console.log(width,entry,'restored foreign amount, foreign ETH, removed and manual links stay open in both orders, forced submit inert');
  }
  if(profile==='empty'){
   for(const legacy of [oldJournal,oldShared()]){await seed(restore(legacy));await start();await repeat();}
   await seed(blankModel());await start();
   await pick(filesFor(rows.map((r,i)=>i===2?{...r,feeusd:'0.5'}:r)));
   assert.match(await el('#csvAnalysisStatus').innerText(),/Keine Übernahme/);
   await force();await close();assert.deepEqual(await writes(),[]);
  }
  if(entry==='journal'&&profile==='empty'){
   // The independent gross/fee credit still requires its own receipt.
   await seed(portfolio('partial'));await start();
   const beforeCredit=await read(p);
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),el('#openCSVImport').tap()]);
   await picker.setFiles(bitpandaCreditFile());
   const details=el('[data-import-details]');await details.waitFor();
   if(!await details.evaluate(d=>d.open))await details.locator(':scope > summary').tap();
   await el('[data-import-case]').getByText(/EUR-Gutschrift mit Gebühr anhand/).tap();
   for(const [key,value] of Object.entries({reference:bitpandaCreditRow['Transaction ID'],gross:'100,75',fee:'0,25',net:'100,50'}))
    await el('[data-credit-field='+key+']').fill(value);
   await el('[data-credit-field=external]').check();await el('[data-check-bitpanda-credit]').tap();
   await el('[data-confirmed-credit]').getByText(/100.75 EUR brutto − 0.25 EUR Gebühr = 100.5 EUR netto/).waitFor();
   assert.deepEqual(await writes(),[]);await el('#saveDialog').tap();await el('#editDialog').waitFor({state:'hidden'});
   const posted=await read(p),credit=JSON.parse(posted.raw);
   assert.equal(posted.revision,beforeCredit.revision+1);
   assert.deepEqual(credit.bookings.map(b=>b.type).sort(),['deposit','fee']);
   assert.equal(credit.positions[0].quantityExact,'100.5');
   await seed(blankModel());await start();await pick();await approve();const prior=await read(p);
   await p.evaluate(()=>window.failQuota=true);await force();
   await el('#dialogError:not(.hidden)').waitFor();
   assert.ok((await writes()).includes('portfolio'));assert.deepEqual(await read(p),prior);
   await p.reload();await ready(p);await start();await pick();await approve();
   const other=await ctx.newPage();await other.goto(baseURL);await ready(other);
   await other.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();
   });
   const winner=await read(other);await other.close();
   await force();
   await el('#csvAnalysisStatus,#dialogError').filter({hasText:/anderen Tab|Datenstand/}).first().waitFor({state:'attached'});
   assert.deepEqual(await writes(),[]);assert.deepEqual(await read(p),winner);await close();
  }
  assert.deepEqual(errors,[]);
  console.log(width,profile,entry,'3 bookings, one picker/worker, one read per file, one revision, reload, undo, restore and replay OK');
 }catch(e){
  console.error(width,profile,entry,errors,reads,await el('#csvAnalysisStatus,#dialogError,[data-shared=status]').allTextContents());throw e;
 }finally{await ctx.close();}
}
try{
 for(const width of [320,390])for(const profile of ['empty','partial','prepared'])for(const entry of ['journal','sources','data'])await run(width,profile,entry);
}finally{await browser.close();}
