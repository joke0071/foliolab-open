// Local Kraken orders, mixed original exports (--mixed) or cross-entry parity (--entries). Observe actual worker submissions and IndexedDB writes.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {krakenOrderFixture,orderBalances} from './kraken-order-fixture.mjs';
import {krakenBuyFixture} from './kraken-shared-buy-fixture.mjs';
import {bitpandaCreditWallet,bitpandaCreditRow,bitpandaCreditFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {backup,blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {initialDepositReview,planBookingFileSelection,readSharedImportFiles} from '../src/shared-import.js';
import {fixture,economic} from './shared-import-fixture.mjs';
import {assignOriginals,simulateOriginals} from './shared-import-browser-fixture.mjs';
import {ap02SmallFiles,ap02Defects,ap02LargeFiles} from './ap02-intake-fixture.mjs';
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
function depositFixture(profile){
 const m=profile==='empty'?blankModel():bitpandaCreditWallet();
 if(profile==='prepared'){
  m.providers.push(createProvider({id:'k',name:'Kraken'}));
  m.accounts.push(createAccount({id:'ka',providerId:'k',name:'EUR',type:'checking',currency:'EUR'},m));
  m.positions.push(createPosition({id:'kc',providerId:'k',accountId:'ka',kind:'cash',name:'Kraken EUR',
   symbol:'EUR',currency:'EUR',price:1,managementSource:'transactions'},m));
 }
 const files=[1,2,3].flatMap(n=>[
  {name:'kraken-'+n+'.csv',text:krakenCSV([{txid:'K-'+n,refid:'deposit-'+n,time:'2025-01-0'+n+' 01:00:00',
   type:'deposit',subtype:'',subclass:'fiat',asset:'EUR',wallet:'spot',amount:'100',fee:'0',feeusd:'0',balance:String(n*100),feecurrency:'EUR'}])},
  {name:'bitpanda-'+n+'.csv',text:bitpandaCreditFile([{...bitpandaCreditRow,'Transaction ID':'BP-'+n,Timestamp:'2025-01-0'+n+'T02:00:00.000Z',
   'Amount Fiat':'50','Amount Asset':'50',Fee:'0','Fee asset':'EUR','Fee percent':'0',Spread:'0','Spread Currency':'EUR',
   'Asset market price currency':'EUR','Tax Fiat':'0'}]).buffer.toString()}
 ]);
 return {m,files};
}
const references=new Map();
async function run(width,entry,scenario='FX'){
 const buy=scenario==='EUR buy';
 const deposits=['empty','partial','prepared'].includes(scenario);
 const across=scenario==='six originals',mixed=across||scenario==='five providers',fx=scenario==='FX';
 const trigger={bookings:'#openCSVImport',sources:'#csvHistory'}[entry];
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
 const f=buy?krakenBuyFixture():deposits?depositFixture(scenario):mixed?fixture():krakenOrderFixture({fx}),p=await ctx.newPage(),el=s=>p.locator(s);
 const shared=k=>el('[data-shared="'+k+'"]'),kraken=k=>el('[data-kraken="'+k+'"]');
 p.setDefaultTimeout(9000);
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{if(!d.message().startsWith('Eingaben verwerfen?'))errors.push(d.message());return d.accept();});
 let pickers=0;p.on('filechooser',()=>pickers++);
 const writes=()=>p.evaluate(()=>window.writes);
 const closed=()=>el('#editDialog').waitFor({state:'hidden'});
 let picker;
 const six=mixed?[0,2,4,6,8,9].map(i=>f.files[i]):[];
 const open=async()=>{
  if(trigger){
   [picker]=await Promise.all([p.waitForEvent('filechooser'),el(trigger).tap()]);
   assert.equal(await picker.element().getAttribute('id'),'csvFile');
  }else await el('#detailedCSVReview').tap();
  await p.evaluate(()=>{
   window.batches=[];
   window.nodes=['editDialog','csvFile','csvAnalysisResults','sharedImportHost','csvReview','saveDialog'].map(id=>document.getElementById(id));
   window.closedEarly=false;window.nodes[0].addEventListener('close',()=>window.closedEarly=true,{once:true});
  });
  assert.equal(await el('#csvSource option[value=shared]').count(),0);
  if(trigger)assert.match(await el('#csvFileDropZone').innerText(),/6 CSV-Dateien.*bis zu 20/);
  else assert.match(await el('#csvFileLabel').innerText(),/20 Dateien, je 2 MB/);
 };
 const pick=async(input,files)=>{
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),input.tap()]);
  await chooser.setFiles(files.map(({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)})));
 };
 const drop=async(files,zone='#csvFileDropZone')=>el(zone).evaluate((node,files)=>{
  const dt=new DataTransfer();
  for(const {name,text} of files)dt.items.add(new File([text],name,{type:'text/csv'}));
  if(node.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true})))throw Error('Drop ignored');
 },files);
 const load=async(files=across?six:f.files)=>{
  const before=pickers;
  if(trigger){
   await picker.setFiles(files.map(({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)})));picker=null;
  }else if(entry==='pick'||entry==='data')await pick(el('#csvFile'),files);
  else if(entry==='add'){
   await pick(el('#csvFile'),files.slice(0,1));
   await shared('files-status').filter({hasText:'Ledger-Export ergänzen'}).waitFor();
   assert.ok(await el('#saveDialog').isDisabled());
   await pick(shared('add-files'),files.slice(1));
  }else if(entry==='shared'){
   await drop(files.slice(0,1));
   await shared('files-status').filter({hasText:'Ledger-Export ergänzen'}).waitFor();
   await drop(files,'#sharedImportHost');
  }else await drop(files);
  if(buy)await el('#csvReconcile').tap();
  await shared('sources').locator('[data-csv-profile]').nth(files.length-1).waitFor();
  assert.equal(pickers-before,entry==='pick'||entry==='data'?1:entry==='add'?2:0);
  const names=files.map(x=>x.name);
  assert.deepEqual(await p.evaluate(()=>window.batches),entry==='add'?[names.slice(0,1),names.slice(1)]:entry==='shared'?[names.slice(0,1),names]:[names]);
  assert.equal(await el('dialog[open]').count(),1);
  if(trigger)assert.equal(await el('#csvSource').count(),0);
  else assert.equal(await el('#csvSource').inputValue(),'preview');
  assert.ok(await p.evaluate(()=>!window.closedEarly&&window.nodes.every(n=>n===document.getElementById(n.id))&&
   document.querySelector('[data-shared=files]')===window.nodes[1]));
  assert.equal(await el('.csv-identity-review').count(),1);
  assert.equal(await el('#csvReconcile').count(),0);
 };
 const checkKraken=async()=>{
  await shared('kraken').locator('summary').first().tap();
  for(const [stream,id] of Object.entries(f.assignments))await el('[data-kraken-binding="'+stream+'"]').selectOption(id);
  await kraken('opening').check();await kraken('simulate').tap();
 };
 const review=async()=>{
  if(deposits&&scenario!=='prepared'){
   await shared('proposals').waitFor();
   const preview=await shared('proposals').innerText();
   if(!await shared('opening').count()){
    await shared('files-status').filter({hasText:'Keine neue Wirkung'}).waitFor();
    return preview;
   }
   await shared('external').check();await shared('opening').check();
   assert.match(preview,/300 EUR bei Kraken und 150 EUR bei Bitpanda/);
   await shared('closing').fill('123');await shared('simulate').tap();
   await shared('status').filter({hasText:'Endbestand'}).waitFor();
   assert.ok(await shared('backup').isDisabled()&&await el('#saveDialog').isDisabled());
   await shared('closing').fill('150');await shared('simulate').tap();
   await shared('status').filter({hasText:'Gesamter Import geprüft'}).waitFor();
   assert.ok(await el('#editDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   return preview;
  }
  if(deposits){
   for(const kind of ['kraken','bitpanda']){
    await shared(kind).locator('summary').first().tap();
    const binding=el('[data-'+kind+'-binding]');
    if(!await binding.inputValue()){
     assert.equal(scenario,'prepared');
     await binding.selectOption(kind==='kraken'?'kc':'synthetic-cash');
    }
    await el('[data-'+kind+'=opening]').check();
    for(const control of await el('[data-'+kind+'-external]').all())await control.check();
   }
   await el('[data-bitpanda=net]').check();await el('[data-bitpanda-closing]').fill('150');
   await simulateOriginals(p);
   assert.ok(await el('#editDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   return shared('preview').innerText();
  }
  if(mixed){
   await assignOriginals(p,f);await simulateOriginals(p);
   assert.ok(await el('#editDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   return shared('preview').innerText();
  }
  await checkKraken();await kraken('approve').check();
  assert.ok(await el('#saveDialog').isDisabled());
  if(buy)await p.evaluate(()=>{
   const uuid=crypto.randomUUID.bind(crypto);
   window.previewIds=[];
   crypto.randomUUID=()=>{const id=uuid();window.previewIds.push(id);return id;};
  });
  await shared('simulate').tap();await shared('status').filter({hasText:/Gesamter Import geprüft|bereits vorhanden/}).waitFor();
  if(buy)await p.evaluate(()=>{delete crypto.randomUUID;});
  assert.ok(await el('#editDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  return shared('preview').innerText();
 };
 const approve=async()=>{
  const [dl]=await Promise.all([p.waitForEvent('download'),shared('backup').tap()]);await dl.delete();
  await shared('approve').check();assert.ok(await el('#saveDialog').isEnabled());
 };
 // Replace an approved draft with invalid selections. Even a forced submit must fail closed.
 const limits=async initial=>{
  const fromBytes=file=>({name:file.name,text:Buffer.from(file.bytes).toString()});
  const small=ap02SmallFiles(),large=ap02LargeFiles(),kr=f.files[4];
  const twenty=f.files.concat(f.files.map(file=>({...file,name:'copy-'+file.name})));
  const invalid=[
   [[kr,{name:'unknown.csv',text:'x,y\n1,2'}],/Nur Originalexporte/],
   [[kr,{name:'generic.csv',text:'date,type,quantity\n1999-01-01,buy,1'}],/Nur Originalexporte/],
   [[kr,fromBytes(small[7])],/Nur Originalexporte/],
   [[kr,fromBytes(small[8])],/Nur Originalexporte/],
   [[kr,fromBytes(ap02Defects()[1])],/Widersprüchliche Pflichtspalten/],
   [[...f.files,{name:'conflict.csv',text:kr.text.replace('spot,-100','spot,-101')}],/Quell-ID mit abweichenden Angaben/],
   [large.slice(0,2).map(fromBytes),/5.000 Quellzeilen/],
   [[...twenty,kr],/1 bis 20 CSV-Dateien/],
   [[kr,{name:'large.csv',text:'x'.repeat(2_000_001)}],/höchstens 2 MB/]
  ];
  for(const [files,reason] of invalid){
   if(entry==='pick')await pick(el('#csvFile'),files);else await drop(files);
   await el('#csvReview').filter({hasText:reason}).waitFor();
   if(files.length<=20&&files.every(file=>file.text.length<=2_000_000))
    assert.equal(await el('#csvAnalysisResults [data-csv-profile]').count(),files.length);
   assert.ok(await el('#sharedImportHost').isHidden()&&await el('#saveDialog').isDisabled());
   await el('#editorForm').evaluate(form=>form.requestSubmit());
   await el('#dialogError:not(.hidden)').waitFor();assert.ok(await el('#saveDialog').isDisabled());
   assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
  }
  await p.evaluate(()=>window.batches=[]);
  twenty[4]={...kr,text:'x'.repeat(2_000_000-Buffer.byteLength(kr.text)-1)+'\n'+kr.text};
  assert.equal(Buffer.byteLength(twenty[4].text),2_000_000);
  await load(twenty);assert.ok(await shared('simulate').isVisible());
  assert.ok(await el('#saveDialog').isDisabled());
  await el('#cancelDialog').tap();await closed();
  assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
 };
 try{
  await p.goto(base);await ready(p);
  if(scenario!=='empty')await p.evaluate(async m=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
  },f.m);
  const start=async()=>{
   const path=entry==='bookings'?'?page=bookings':entry==='sources'?'?page=more#moreSources':'?page=more#moreData';
   await p.goto(base+path);await ready(p);
   if(!trigger)await el('#dataImportTools > summary').tap();
   await p.evaluate(()=>window.writes=[]);
  };
  await start();
  const initial=await read(p);
  if(scenario==='empty')assert.deepEqual(initial.records,{});
  const prior=scenario==='empty'?{revision:0,raw:backup(blankModel(),{includeHistory:true})}:initial.records.portfolio;
  await open();
  if(buy){
   const [file]=f.files;
   for(const text of [file.text.replace('SYN-ETH','-'),file.text.replace('SYN-ETH','SYN-EUR')]){
    await load([{...file,text}]);await checkKraken();
    if(await kraken('approve').isEnabled()){
     await kraken('approve').check();await shared('simulate').tap();
     await shared('status').filter({hasText:'Ledger-IDs'}).waitFor();
    }
    assert.ok(await shared('backup').isDisabled()&&await el('#saveDialog').isDisabled());
    await el('#editorForm').evaluate(form=>form.requestSubmit());await el('#dialogError:not(.hidden)').waitFor();
    await el('#cancelDialog').tap();await closed();
    assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
    await open();
   }
  }
  if(mixed&&entry==='drop'){
   await limits(initial);await open();
  }
  if(entry==='drop'&&fx){
   await load(krakenOrderFixture({conflict:'reference'}).files);
   await shared('files-status').filter({hasText:/Ledger-IDs, Referenz/}).waitFor();
   assert.ok(await el('#saveDialog').isDisabled());await el('#editorForm').evaluate(f=>f.requestSubmit());
   await el('#cancelDialog').tap();await closed();assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   await open();
  }
  await load();
  const preview=await review();
  if(deposits){
   assert.equal(await shared('proposals').isVisible(),scenario!=='prepared');
   assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   await approve();
   if(scenario!=='prepared'){
    // Bypass the input listener to exercise the final receipt check.
    await shared('closing').evaluate(input=>input.value='123');
    await el('#editorForm').evaluate(form=>form.requestSubmit());
    await el('#dialogError:not(.hidden)').waitFor();assert.ok(await el('#saveDialog').isDisabled());
    assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   }
   const copies=Array.from({length:21},(_,i)=>({...f.files[i%6],name:'copy-'+i+'.csv'}));
   for(const n of [7,20]){
    await drop(copies.slice(0,n));await shared('sources').locator('[data-csv-profile]').nth(n-1).waitFor();
    if(scenario==='prepared')assert.ok(await shared('simulate').isVisible());
    else await shared('files-status').filter({hasText:'höchstens sechs'}).waitFor();
    assert.ok(await el('#saveDialog').isDisabled());
   }
   await drop(copies);await el('#csvReview').filter({hasText:'1 bis 20 CSV-Dateien'}).waitFor();
   await el('#editorForm').evaluate(form=>form.requestSubmit());await el('#dialogError:not(.hidden)').waitFor();
   await p.keyboard.press('Escape');await closed();assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
   await open();await load();assert.equal(await review(),preview);
  }else if(buy){
   assert.match(preview,/100 → 40 EUR/);assert.match(preview,/0 → 3 ETH/);
  }else if(mixed){
   for(const name of ['Bittr / Ledger Live','Kraken','Bitpanda','Flatex'])assert.ok(preview.includes(name));
  }else assert.match(preview,fx?/0\.8 EUR je USD/:/EUR-Wechselkurs unbekannt/);
  assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
  if(across||entry==='pick'&&(mixed||fx)){
   if(across){
    await approve();
    await drop([...six,{name:'conflict.csv',text:six[2].text.replace('spot,-100','spot,-101')}],'#sharedImportHost');
    await el('#csvReview').filter({hasText:'Quell-ID mit abweichenden Angaben'}).waitFor();
    await el('#editorForm').evaluate(form=>form.requestSubmit());await el('#dialogError:not(.hidden)').waitFor();
    assert.ok(await el('#saveDialog').isDisabled()&&await el('#sharedImportHost').isHidden());
    await drop([...six,{name:'generic.csv',text:'date,type,quantity\n1999-01-01,buy,1'}]);
    await el('#csvReview').filter({hasText:'generic.csv'}).waitFor();
    assert.ok(await el('#saveDialog').isDisabled()&&await el('#sharedImportHost').isHidden());
    const seven=[...six,f.files[1]];
    await drop(seven);await shared('sources').locator('[data-csv-profile]').nth(6).waitFor();
    assert.ok(await shared('simulate').isVisible()&&await el('#saveDialog').isDisabled());
    await drop([...f.files,...f.files,...six.slice(0,1)]);
    await el('#csvReview').filter({hasText:'1 bis 20 CSV-Dateien'}).waitFor();
    assert.ok(await el('#saveDialog').isDisabled()&&await el('#sharedImportHost').isHidden());
    assert.deepEqual(await read(p),initial);assert.deepEqual(await writes(),[]);
    await el('#cancelDialog').tap();await closed();await open();await load();assert.equal(await review(),preview);
   }else if(mixed){
    await approve();await limits(initial);await open();await load();assert.equal(await review(),preview);
   }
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
  if(buy){
   const journal=planBookingFileSelection(f.m,readSharedImportFiles(f.files).documents,{}).draft;
   const posted=m.journalEntries.find(j=>j.type==='buy');
   assert.deepEqual(posted.postings.map(p=>p.id),await p.evaluate(()=>window.previewIds.slice(-2)));
   assert.deepEqual(posted.evidenceIds,journal.journalEntries.find(j=>j.type==='buy').evidenceIds);
   assert.deepEqual(m.csvSourceState.links,journal.csvSourceState.links);
   assert.deepEqual(m.externalCashFlows,f.m.externalCashFlows);
   assert.deepEqual(m.positions.map(p=>[p.quantityExact,p.costBasisExact]),[['40',null],['3','60']]);
  }else if(deposits){
   assert.equal(m.bookings.length,6);assert.ok(m.bookings.every(b=>b.type==='deposit'&&b.external));
   assert.equal(m.providers.length,2);assert.equal(m.accounts.length,2);assert.equal(m.positions.length,2);
   assert.deepEqual(m.positions.map(x=>[m.providers.find(v=>v.id===x.providerId).name,x.quantityExact]).sort(),
    [['Bitpanda','150'],['Kraken','300']]);
   if(scenario!=='prepared'){
    assert.equal(m.csvSourceState.links.length,3);assert.equal(m.csvSourceState.bindings.length,2);
    assert.ok(m.journalEntries.every(j=>j.evidenceIds.length===1));
    assert.ok(m.csvSourceState.batches[0].proof);
    // The same sources must remain recognized when subsequently selected alone.
    const docs=files=>readSharedImportFiles(files).documents;
    const unbound=bitpandaCreditWallet();unbound.positions=[];
    assert.equal(initialDepositReview(unbound,docs(f.files)),undefined);
    for(const file of f.files){
     const again=planBookingFileSelection(m,docs([file]),{});
     assert.equal(again.draft,m);assert.deepEqual(again.findings,[]);
    }
    const changed={name:'changed.csv',text:f.files[0].text.replace('deposit-1','other').replace('2025-01-01','2025-01-04').replace('spot,100,0,100','spot,100,0,400')};
    const disputed=planBookingFileSelection(m,docs([changed]),{});
    assert.equal(disputed.draft,m);assert.match(disputed.findings[0].reason,/Ledger-ID/);
    assert.equal(initialDepositReview(m,docs([changed,f.files[1]])),'conflict');
   }
   if(scenario!=='empty')assert.equal(m.positions.find(x=>x.id==='synthetic-cash').quantityExact,'150');
   assert.deepEqual(m.csvSourceState.batches.map(b=>b.count),[6]);
  }else if(mixed){
   assert.equal(m.csvSourceState.batches.length,1);
   assert.deepEqual(m.csvSourceState.batches.map(b=>[b.count,b.blocked]),[[6,'shared']]);
   assert.equal(m.bookings.length,6);assert.equal(m.externalCashFlows[0].amountExactEUR,'1000');
   assert.deepEqual(Object.fromEntries(m.positions.map(x=>[x.id,x.quantityExact])),
    {wallet:'0.0248',p0:'100',p1:'3',p2:'0.00000083',bp0:'3.1',bp1:'99',etf:'2',cash:'78.25'});
  }else{
   assert.deepEqual(m.positions.map(x=>x.quantityExact),orderBalances);
   assert.deepEqual(m.bookings.map(x=>x.type).sort(),['buy','buy','fee','fee']);
  }
  const effects=mixed||deposits?{preview,model:economic(m)}:{preview,bookings:m.bookings.map(b=>[b.positionId,b.type,b.amountExactEUR,b.fxRate,b.importSource.sourcePayload]),
   journal:m.journalEntries.map(j=>[j.status,j.postings.map(x=>[x.positionId,x.quantityDeltaExact,x.amountBookEURExact])])};
  if(references.has(scenario))assert.deepEqual(effects,references.get(scenario));else references.set(scenario,effects);
  await p.reload();await ready(p);assert.deepEqual((await read(p)).records,saved.records);
  assert.deepEqual((await writes()).filter(key=>key!=='tx'),[]);
  await start();assert.deepEqual((await read(p)).records,saved.records);
  await open();await load();await review();assert.ok(await el('#saveDialog').isDisabled());
  await shared(deposits&&scenario!=='prepared'?'files-status':'status').filter({hasText:'Keine neue Wirkung'}).waitFor();
  await el('#cancelDialog').tap();await closed();
  assert.deepEqual((await read(p)).records,saved.records);assert.deepEqual(await writes(),[]);
  await undoFromBookings(p);await el('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=(await read(p)).records.portfolio;
  assert.equal(undone.revision,prior.revision+2);assert.equal(undone.raw,prior.raw);
  if(across||deposits){
   // Restore just the portable backup, without the local undo snapshot.
   await p.evaluate(async raw=>{
    const {backup,safeImport}=await import('/src/model.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();await s.initialize();
    await s.save(safeImport(JSON.parse(backup(JSON.parse(raw),{includeHistory:true}))));s.close();
   },rec.raw);
   await start();const restored=await read(p);
   assert.deepEqual(economic(JSON.parse(restored.records.portfolio.raw)),economic(m));
   await open();await load();await review();await shared(deposits&&scenario!=='prepared'?'files-status':'status').filter({hasText:'Keine neue Wirkung'}).waitFor();
   assert.ok(await el('#saveDialog').isDisabled());await el('#cancelDialog').tap();await closed();
   assert.deepEqual(await read(p),restored);assert.deepEqual(await writes(),[]);
  }
  if(entry==='shared'||mixed&&entry==='drop'||buy){
   await start();const before=await read(p);
   await open();await load();await review();await approve();
   const batches=await p.evaluate(()=>window.batches);
   await el('#csvFormatControls > summary').tap();await el('#csvSource').selectOption('kraken');
   assert.ok(await el('#saveDialog').isDisabled()&&await el('#sharedImportHost').isHidden());
   await el('#csvSource').selectOption('preview');
   assert.ok(await el('#saveDialog').isDisabled());
   assert.deepEqual(await p.evaluate(()=>window.batches),batches);
   if(buy)await el('#csvReconcile').tap();
   assert.equal(await review(),preview);await approve();
   if(width===320&&!mixed&&!buy){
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
  if(mixed&&entry==='pick'){
   await p.evaluate(()=>{window.batches=[];window.writes=[];});
   const single=Array.from({length:7},(_,i)=>({...f.files[4],name:'ledger-'+i+'.csv'}));
   const seven=[...six,f.files[1]];
   await drop(six,'#bookingsPage');await shared('simulate').waitFor();
   assert.match(await el('#csvFileDropZone').innerText(),/Bis zu 6 CSV-Dateien/);
   await drop(seven);await shared('sources').locator('[data-csv-profile]').nth(6).waitFor();
   await drop(single.slice(0,6));await el('#csvReview .native-import-preview').waitFor();
   await drop(single);await el('#csvReview').filter({hasText:'höchstens sechs'}).waitFor();
   assert.deepEqual(await p.evaluate(()=>window.batches),[six,seven,single.slice(0,6),single].map(list=>list.map(file=>file.name)));
   assert.ok(await el('#saveDialog').isDisabled());assert.deepEqual(await writes(),[]);
   await el('#cancelDialog').tap();await closed();
   await start();const before=await read(p);
   for(const [index,key] of [[4,'kraken'],[6,'bitpanda'],[8,'flatex'],[2,'bitcoin']]){
    await open();await pick(el('#csvFile'),[f.files[index]]);
    await el('#csvReconcile').tap();await shared(key).waitFor();
    assert.deepEqual(await p.evaluate(()=>window.batches),[[f.files[index].name]]);
    assert.ok(await el('#saveDialog').isDisabled());
    await el('#cancelDialog').tap();await closed();
   }
   await open();await load([f.files[0],f.files[2]]);
   await shared('bitcoin').waitFor();assert.ok(await el('#walletHistoryDialog').isHidden());
   await el('#csvFormatControls > summary').tap();await el('#csvSource').selectOption('ledger');
   await el('#csvReview [data-unified=accept]').waitFor();
   assert.ok(await el('#walletHistoryDialog').isHidden()&&await p.evaluate(()=>!window.closedEarly));
   assert.equal(await el('[data-unified=files]').count(),0);
   assert.deepEqual(await p.evaluate(()=>window.batches),[[f.files[0].name,f.files[2].name]]);
   assert.deepEqual(await read(p),before);assert.deepEqual(await writes(),[]);
  }
  assert.deepEqual(errors,[]);console.log('PASS',width,entry,scenario,'single intake + commit, reload, repeat, undo');
 }catch(error){
  console.error(width,entry,errors,await el('#csvAnalysisStatus,#csvReview,#dialogError,[data-shared=status]').allTextContents(),await writes());throw error;
 }finally{await ctx.close();}
}
try{
 for(const width of [320,390]){
  if(process.argv.includes('--buy')){
   await run(width,'pick','EUR buy');
   continue;
  }
  if(process.argv.includes('--deposits')){
   for(const scenario of ['empty','partial','prepared'])for(const entry of ['bookings','sources','data'])await run(width,entry,scenario);
   continue;
  }
  if(process.argv.includes('--entries')){
   for(const entry of ['bookings','sources','data'])await run(width,entry,'six originals');
   continue;
  }
  if(process.argv.includes('--mixed')){
   for(const entry of ['pick','drop'])await run(width,entry,'five providers');
   continue;
  }
  for(const entry of ['pick','drop','add','shared'])await run(width,entry);
  for(const entry of ['pick','drop'])await run(width,entry,'unknown');
 }
}finally{await browser.close();}
