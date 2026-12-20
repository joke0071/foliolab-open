// Local synthetic order, Ledger and FX evidence. Observe actual worker submissions and IndexedDB writes.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {krakenOrderFixture,orderBalances} from './kraken-order-fixture.mjs';
import {undoFromBookings} from './csv-format-browser-fixture.mjs';

const base='http://127.0.0.1:4173/';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const ready=p=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{
  const store=db.transaction('records').objectStore('records');
  const get=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
  const [keys,values]=await Promise.all([get(store.getAllKeys()),get(store.getAll())]);
  return {records:Object.fromEntries(keys.map((key,i)=>[key,values[i]])),local:{...localStorage}};
 }finally{db.close();}
});
const references=new Map();
async function run(width,entry,fx=true){
 const ctx=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(url.origin!==new URL(base).origin||req.method()!=='GET'||! /^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)||!existsSync(path)){
   errors.push(['blocked',path]);return route.abort();
  }
  return route.fulfill({path});
 });
 await ctx.addInitScript(()=>{
  window.batches=[];window.writes=[];
  const send=Worker.prototype.postMessage,transaction=IDBDatabase.prototype.transaction,put=IDBObjectStore.prototype.put;
  Worker.prototype.postMessage=function(data){
   const files=data?.files??data;
   if(Array.isArray(files)&&files[0]?.file instanceof File)window.batches.push(files.map(x=>x.file.name));
   return send.apply(this,arguments);
  };
  IDBDatabase.prototype.transaction=function(names,mode){
   if(mode==='readwrite')window.writes.push('tx');
   return transaction.apply(this,arguments);
  };
  IDBObjectStore.prototype.put=function(value,key){
   if(this.name==='records')window.writes.push(key.split('/')[0]);
   return put.apply(this,arguments);
  };
 });
 const f=krakenOrderFixture({fx}),p=await ctx.newPage(),el=s=>p.locator(s);
 const shared=k=>el('[data-shared="'+k+'"]'),kraken=k=>el('[data-kraken="'+k+'"]');
 p.setDefaultTimeout(9000);
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{if(!d.message().startsWith('Eingaben verwerfen?'))errors.push(d.message());return d.accept();});
 let pickers=0;p.on('filechooser',()=>pickers++);
 const writes=()=>p.evaluate(()=>window.writes);
 const closed=()=>el('#editDialog').waitFor({state:'hidden'});
 const open=async()=>{
  await el('#detailedCSVReview').tap();
  await p.evaluate(()=>{
   window.batches=[];
   window.nodes=['editDialog','csvFile','csvAnalysisResults','sharedImportHost','csvReview','saveDialog'].map(id=>document.getElementById(id));
   window.closedEarly=false;window.nodes[0].addEventListener('close',()=>window.closedEarly=true,{once:true});
  });
  if(entry==='shared'){
   await el('#csvFormatControls > summary').tap();await el('#csvSource').selectOption('shared');
  }
 };
 const pick=async(input,files)=>{
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),input.tap()]);
  await chooser.setFiles(files.map(({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)})));
 };
 const drop=async files=>el(entry==='shared'?'#sharedImportHost':'#csvFileDropZone').evaluate((node,files)=>{
  const dt=new DataTransfer();
  for(const {name,text} of files)dt.items.add(new File([text],name,{type:'text/csv'}));
  if(node.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true})))throw Error('Drop ignored');
 },files);
 const load=async(files=f.files)=>{
  const before=pickers;
  if(entry==='pick')await pick(el('#csvFile'),files);
  else if(entry==='add'){
   await pick(el('#csvFile'),files.slice(0,1));
   await shared('files-status').filter({hasText:'Ledger-Export ergänzen'}).waitFor();
   assert.ok(await el('#saveDialog').isDisabled());
   await pick(shared('add-files'),files.slice(1));
  }else await drop(files);
  await shared('sources').locator('[data-csv-profile]').nth(files.length-1).waitFor();
  assert.equal(pickers-before,entry==='pick'?1:entry==='add'?2:0);
  const names=files.map(x=>x.name);
  assert.deepEqual(await p.evaluate(()=>window.batches),entry==='add'?[names.slice(0,1),names.slice(1)]:[names]);
  assert.equal(await el('dialog[open]').count(),1);
  assert.equal(await el('#csvSource').inputValue(),entry==='shared'?'shared':'preview');
  assert.ok(await p.evaluate(()=>!window.closedEarly&&window.nodes.every(n=>n===document.getElementById(n.id))&&
   document.querySelector('[data-shared=files]')===window.nodes[1]));
  assert.equal(await el('.csv-identity-review').count(),1);
 };
 const review=async()=>{
  await shared('kraken').locator('summary').first().tap();
  for(const [stream,id] of Object.entries(f.assignments))await el('[data-kraken-binding="'+stream+'"]').selectOption(id);
  await kraken('opening').check();await kraken('simulate').tap();await kraken('approve').check();
  assert.ok(await el('#saveDialog').isDisabled());
  await shared('simulate').tap();await shared('status').filter({hasText:/Gesamter Import geprüft|bereits vorhanden/}).waitFor();
  assert.ok(await el('#editDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  return shared('preview').innerText();
 };
 const approve=async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download'),shared('backup').tap()]);await dl.delete();
  await shared('approve').check();assert.ok(await el('#saveDialog').isEnabled());
 };
 try{
  await p.goto(base);await ready(p);
  await p.evaluate(async m=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
  },f.m);
  const start=async()=>{
   await p.goto(base+'?page=more#moreData');await ready(p);await el('#dataImportTools > summary').tap();
   await p.evaluate(()=>window.writes=[]);
  };
  await start();
  const initial=await read(p),prior=initial.records.portfolio;
  await open();
  if(entry==='drop'&&fx){
   await load(krakenOrderFixture({conflict:'reference'}).files);
   await shared('files-status').filter({hasText:/Ledger-IDs, Referenz/}).waitFor();
   assert.ok(await el('#saveDialog').isDisabled());await el('#editorForm').evaluate(f=>f.requestSubmit());
   await el('#cancelDialog').tap();await closed();assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   await open();
  }
  await load();
  const preview=await review();
  assert.match(preview,fx?/0\.8 EUR je USD/:/EUR-Wechselkurs unbekannt/);
  assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
  if(entry==='pick'&&fx){
   await approve();await p.keyboard.press('Escape');await closed();
   assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   await open();await load();assert.equal(await review(),preview);
  }
  await approve();assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
  await el('#editorForm').evaluate(f=>{f.requestSubmit();f.requestSubmit();});await closed();
  assert.deepEqual(await writes(),['tx','booking-undo','portfolio']);
  const saved=await read(p),rec=saved.records.portfolio,m=JSON.parse(rec.raw);
  assert.equal(rec.revision,prior.revision+1);assert.equal(rec.bookingUndo.entries.length,1);
  assert.equal(saved.records['booking-undo/'+rec.bookingUndo.entries[0].id].raw,prior.raw);
  assert.deepEqual(m.positions.map(x=>x.quantityExact),orderBalances);
  assert.deepEqual(m.bookings.map(x=>x.type).sort(),['buy','buy','fee','fee']);
  const effects={preview,bookings:m.bookings.map(b=>[b.positionId,b.type,b.amountExactEUR,b.fxRate,b.importSource.sourcePayload]),
   journal:m.journalEntries.map(j=>[j.status,j.postings.map(x=>[x.positionId,x.quantityDeltaExact,x.amountBookEURExact])])};
  if(references.has(fx))assert.deepEqual(effects,references.get(fx));else references.set(fx,effects);
  await p.reload();await ready(p);assert.deepEqual((await read(p)).records,saved.records);
  assert.deepEqual((await writes()).filter(key=>key!=='tx'),[]);
  await start();assert.deepEqual((await read(p)).records,saved.records);
  await open();await load();await review();assert.ok(await el('#saveDialog').isDisabled());
  await shared('status').filter({hasText:'Keine neue Wirkung'}).waitFor();
  await el('#cancelDialog').tap();await closed();
  assert.deepEqual((await read(p)).records,saved.records);assert.deepEqual(await writes(),[]);
  await undoFromBookings(p);await el('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=(await read(p)).records.portfolio;
  assert.equal(undone.revision,prior.revision+2);assert.equal(undone.raw,prior.raw);
  if(entry==='shared'){
   await start();const before=await read(p);
   await open();await load();await review();await approve();
   const batches=await p.evaluate(()=>window.batches);
   await el('#csvSource').selectOption('preview');
   assert.ok(await el('#saveDialog').isDisabled());
   assert.deepEqual(await p.evaluate(()=>window.batches),batches);
   assert.equal(await review(),preview);await approve();
   if(width===320){
    // Original files plus the supplement exceed the common 20-file limit.
    await pick(shared('add-files'),Array.from({length:18},(_,i)=>({...f.files[2],name:i+'.csv'})));
    await el('#csvReview').filter({hasText:'1 bis 20 CSV-Dateien'}).waitFor();
    assert.deepEqual(await p.evaluate(()=>window.batches),batches);
    assert.ok(await el('#saveDialog').isDisabled());assert.deepEqual(await read(p),before);
   }else{
    const tab=await ctx.newPage();await tab.goto(base);await ready(tab);
    await tab.evaluate(async()=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();
    });
    await tab.close();const winner=await read(p);
    assert.equal(winner.records.portfolio.revision,undone.revision+1);
    await el('#editorForm').evaluate(f=>f.requestSubmit());
    await el('#dialogError:not(.hidden)').waitFor();assert.ok(await el('#saveDialog').isDisabled());
    assert.deepEqual(await read(p),winner);
   }
   assert.deepEqual(await writes(),[]);
  }
  assert.deepEqual(errors,[]);console.log('PASS',width,entry,fx?'FX':'unknown','single intake + commit, reload, repeat, undo');
 }catch(error){
  console.error(width,entry,errors,await el('#csvAnalysisStatus,#dialogError,[data-shared=status]').allTextContents(),await writes());throw error;
 }finally{await ctx.close();}
}
try{
 for(const width of [320,390]){
  for(const entry of ['pick','drop','add','shared'])await run(width,entry);
  for(const entry of ['pick','drop'])await run(width,entry,false);
 }
}finally{await browser.close();}
