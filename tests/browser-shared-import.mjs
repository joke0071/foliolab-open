import {assignOriginals,simulateOriginals} from './shared-import-browser-fixture.mjs';
import {openCSVFromBookings,undoFromBookings,selectCSVFormat,reconcileOriginals} from './csv-format-browser-fixture.mjs';
/** Actual five-provider UI, canonical IDB commit and independent synthetic oracles. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {fixture,economic} from './shared-import-fixture.mjs';
import {ap02SmallFiles,ap02LargeFiles,ap02Defects} from './ap02-intake-fixture.mjs';
import {arch,availableParallelism,cpus,platform,release} from 'node:os';
import {stoppableOrigin} from './browser-local-offline.mjs';
import {waitForAppServiceWorker,browserGateDeadline} from './browser-gate-deadline.mjs';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {readSharedImportFiles,draftSharedImportIdentity} from '../src/shared-import.js';
import {parseCSV,inferMapping,previewCSV,importCSV} from '../src/csv-import.js';
import {manageList} from './browser-management-mode.mjs';
const finish=browserGateDeadline('shared-import'),configuredBase=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',dir='artifacts/gates/shared-import';mkdirSync(dir,{recursive:true});const report={engines:[]};
const password='Synthetic shared import 2026!';
const intakeOnly=process.env.AP02_INTAKE_ONLY==='1';
report.profile={platform:platform(),release:release(),arch:arch(),cpu:cpus()[0]?.model,parallelism:availableParallelism(),node:process.version,viewport:[390,900],headless:true,heartbeatMs:50};

const payload=files=>files.map(({name,bytes})=>({name,mimeType:'text/csv',buffer:Buffer.from(bytes)}));
const expected=files=>files.map(({kind,rows})=>[kind,rows]).sort();
async function drop(target,files){
 await target.evaluate((el,entries)=>{
  const transfer=new DataTransfer();
  for(const {name,base64} of entries)transfer.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name,{type:'text/csv'}));
  const event=new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true});
  if(el.dispatchEvent(event))throw Error('CSV drop was not handled');
 },files.map(({name,bytes})=>({name,base64:Buffer.from(bytes).toString('base64')})));
}
async function checkIntake(page,setOffline,read){
 const button=page.locator('#openCSVImport'),main=page.locator('#csvFile'),booking=page.locator('#bookingsPage');
 const status=page.locator('#csvAnalysisStatus'),results=page.locator('#csvAnalysisResults');
 const cancel=page.locator('#csvCancelAnalysis'),close=()=>page.locator('#cancelDialog').click();
 const inspect=target=>target.locator('[data-csv-profile]').evaluateAll(nodes=>nodes.map(node=>[node.dataset.csvProfile,node.dataset.csvRows===''?null:Number(node.dataset.csvRows)]).sort());
 const finished=(target,count)=>target.filter({hasText:count+' Quellzeilen'}).waitFor();
 const selector=async files=>{
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
  const chooser=page.waitForEvent('filechooser');
  await button.click();await chooser;await selectCSVFormat(page,'preview');await main.setInputFiles(payload(files));
 };
 await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 const baseline=await read(),small=ap02SmallFiles(),large=ap02LargeFiles(),defects=ap02Defects();
 assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
 await selector(small);await finished(status,12);
 assert.deepEqual(await inspect(results),expected(small));
 await drop(page.locator('#csvFileDropZone'),[...small].reverse());await finished(status,12);
 assert.deepEqual(await inspect(results),expected(small));
 await close();
 const originals=small.slice(0,6);
 await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 await drop(booking,[...originals].reverse());
 await page.locator('#sharedImportHost').waitFor();
 assert.deepEqual(await inspect(results),expected(originals));
 assert.ok(await page.locator('#saveDialog').isDisabled());
 assert.deepEqual(await read(),baseline);
 await selectCSVFormat(page,'preview');

 await drop(page.locator('#csvFileDropZone'),defects);await finished(status,1);
 assert.deepEqual(await inspect(results),expected(defects));
 await results.locator('[data-csv-profile=generic] summary').last().click();
 const messages=await results.innerText();
 assert.match(messages,/Kraken.*benötigte Spalten fehlen/s);
 assert.match(messages,/Zeile 2.*Widersprüchliche Pflichtspalten/);
 assert.match(messages,/Zeile 2.*Betragswährung nicht bestimmbar/);
 assert.ok(await page.locator('#saveDialog').isDisabled());

 await main.setInputFiles(payload(originals));await finished(status,9);
 await page.locator('#sharedImportHost').waitFor();
 await drop(page.locator('#sharedImportHost'),[...small].reverse());await finished(status,12);
 assert.deepEqual(await inspect(results),expected(small));
 assert.ok(await page.locator('#saveDialog').isDisabled()&&await page.locator('#sharedImportHost').isHidden());
 await main.setInputFiles(payload(small));await finished(status,12);
 assert.deepEqual(await inspect(results),expected(small));
 assert.ok(await page.locator('#saveDialog').isDisabled());
 await close();

 await selector([small[8]]);await finished(status,1);
 // Start the clock at the actual input change and keep it running until the
 // analysis status and document summary have both reached the DOM.
 await page.evaluate(()=>{
  const file=document.getElementById('csvFile'),status=document.getElementById('csvAnalysisStatus');
  file.addEventListener('change',()=>{
   const started=performance.now(),ticks=[];let last=started;
   const timer=setInterval(()=>{const now=performance.now();ticks.push(now-last);last=now;},50);
   const observer=new MutationObserver(()=>{
    if(!status.textContent.includes('10000 Quellzeilen'))return;
    clearInterval(timer);observer.disconnect();
    window.ap02Heartbeat={elapsedMs:performance.now()-started,ticks};
   });
   observer.observe(status,{childList:true,subtree:true});
  },{once:true});
 });
 await main.setInputFiles(payload(large));await finished(status,10000);
 assert.deepEqual(await inspect(results),expected(large));
 const measured=await page.evaluate(()=>window.ap02Heartbeat);
 assert.ok(measured.ticks.length>=2,JSON.stringify(measured));
 const ordered=[...measured.ticks].sort((a,b)=>a-b),p95Ms=ordered[Math.ceil(ordered.length*.95)-1];
 assert.ok(p95Ms<150,JSON.stringify(measured));
 assert.ok(await page.locator('#saveDialog').isDisabled());
 assert.deepEqual(await read(),baseline);

 await drop(page.locator('#csvFileDropZone'),[...large].reverse());await finished(status,10000);
 assert.deepEqual(await inspect(results),expected(large));
 const cancellable=Array.from({length:20},(_,i)=>({...large[i%2],name:'abgelöst-'+i+'.csv'}));
 const pending=async()=>{
  await main.setInputFiles(payload(cancellable));
  await status.filter({hasText:/Dateien werden lokal geprüft.*von 20/}).waitFor();
 };
 await pending();await cancel.press('Enter');
 await status.filter({hasText:'CSV-Analyse abgebrochen'}).waitFor();
 assert.deepEqual(await inspect(results),[]);assert.ok(await cancel.isHidden());
 await pending();await main.setInputFiles(payload([small[8]]));await finished(status,1);
 assert.deepEqual(await inspect(results),expected([small[8]]));
 await pending();await close();await selector([small[7]]);await finished(status,1);
 assert.deepEqual(await inspect(results),expected([small[7]]));
 assert.deepEqual(await read(),baseline);
 for(const width of [320,390,430,1024,1440]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.locator('#editDialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1));
  assert.deepEqual(await page.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>v.id)),[]);
 }
 await close();await page.setViewportSize({width:390,height:900});

 await setOffline(true);assert.equal((await page.reload()).fromServiceWorker(),true);
 await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 await selector(small);await finished(status,12);
 assert.deepEqual(await inspect(results),expected(small));assert.deepEqual(await read(),baseline);
 await close();await setOffline(false);
 return {profiles:expected(small),largeRows:10000,krakenRows:6000,p95Ms,analysisMs:measured.elapsedMs,samples:measured.ticks.length,
  beforeRevision:baseline.revision,afterRevision:(await read()).revision,identicalPortfolioRecord:true,offline:true};
}

async function checkIdentity(browser,base,makeOffline){
 const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage();
 page.setDefaultTimeout(15000);page.on('dialog',d=>d.accept());
 const ready=()=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const seed=m=>page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();},m);
 const reload=async()=>{const response=await page.reload();await ready();return response;};
 const close=()=>page.locator('#cancelDialog').click();
 const nav=()=>page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 const bounds=page.locator('.csv-identity-review'),status=bounds.locator('[data-csv-binding-status]');
 const pick=async (files,explicit=false)=>{
  await nav();
  const payload=files.map(({name,text})=>({name,mimeType:'text/csv',buffer:Buffer.from(text)}));
  await openCSVFromBookings(page);
  await selectCSVFormat(page,'preview');await page.locator('#csvFile').setInputFiles(payload);
  await bounds.locator(':scope > summary').click();
 };
 const checked=(newCount,duplicate,open=0,protectedCount=0)=>bounds.locator(
  '[data-csv-binding-status][data-new="'+newCount+'"][data-duplicate="'+duplicate+'"][data-open="'+open+'"][data-protected="'+protectedCount+'"]'
 ).waitFor().catch(async error=>{throw Error(error.message+' '+await status.textContent());});
 const fill='2025-03-20,buy,IE00SYNTH001,2,13.50,EUR,SYN-ORDER';
 const file=(n,name)=>({name,text:'Date,Type,ISIN,Quantity,Unit Price,Currency,Order ID\n'+Array(n).fill(fill).join('\n')});
 const two=file(2,'synthetic-2021-25.csv'),three=file(3,'synthetic-2021-26.csv'),renamed={...two,name:'synthetic-renamed.csv'};
 try{
  await page.goto(base);await ready();await waitForAppServiceWorker(page);
  const original=await read();await pick([two]);await checked(2,0);assert.deepEqual(await read(),original);await close();
  const fresh=blankModel();fresh.settings.autoRefresh=false;
  const docs=readSharedImportFiles([two]).documents,first=draftSharedImportIdentity(fresh,docs);
  const proof={from:'2021-01-01',to:'2025-12-31',complete:true};
  const accepted=draftSharedImportIdentity(fresh,docs,{coverage:{[first.views[0].key]:proof}});
  await seed({...fresh,...accepted.proposed,version:6,csvSourceState:accepted.sourceState});await reload();
  const established=await read();
  await pick([renamed]);await checked(0,2);await close();
  await pick([three]);await checked(0,0,3);
  await bounds.locator('details>summary').last().click();
  await bounds.locator('[data-from]').fill('2021-01-01');await bounds.locator('[data-to]').fill('2026-12-31');
  await bounds.locator('[data-complete]').check();await checked(1,2);await close();
  await makeOffline(context,true);assert.ok((await reload()).fromServiceWorker());await pick([renamed]);await checked(0,2);
  assert.deepEqual(await read(),established);await close();await makeOffline(context,false);

  const m=blankModel();m.settings.autoRefresh=false;
  m.providers.push(createProvider({id:'legacy-provider',name:'Synthetic Bank'}));
  m.accounts.push(createAccount({id:'legacy-account',providerId:'legacy-provider',name:'Synthetic EUR',type:'checking'},m));
  m.positions.push(createPosition({id:'legacy-cash',providerId:'legacy-provider',accountId:'legacy-account',kind:'cash',name:'Synthetic cash',price:1},m));
  const legacy=(id,date)=>({name:'synthetic-'+id+'.csv',text:'Date,Type,Position,Quantity,Price,ID,Currency\n'+date+',deposit,legacy-cash,5,1,'+id+',EUR'});
  const edited=legacy('keep-edited','2025-01-12'),removed=legacy('keep-removed','2025-01-13');
  for(const file of [edited,removed]){const parsed=parseCSV(file.text);importCSV(m,previewCSV(m,parsed,inferMapping(parsed.headers)));}
  m.bookings.find(booking=>booking.importSource?.externalId==='keep-edited').notes='Synthetische manuelle Korrektur';
  const target=m.bookings.find(booking=>booking.importSource?.externalId==='keep-removed').id;
  await seed(m);await reload();
  const beforeEditCheck=await read();await pick([edited],true);await checked(0,0,0,1);assert.deepEqual(await read(),beforeEditCheck);await close();
  await nav();await manageList(page,'bookings');
  await page.locator('[data-booking-row-action="edit"][data-id="'+target+'"]').click();
  await page.locator('#deleteBooking').click();await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});const afterDelete=await read();
  assert.equal(afterDelete.revision,beforeEditCheck.revision+1);
  await reload();await pick([removed],true);await checked(0,0,0,1);assert.deepEqual(await read(),afterDelete);
  return {freshNew:2,renamedNew:0,extendedNew:1,duplicates:2,analysisRevisionDelta:0,deleteRevisionDelta:1,offline:true};
 }finally{await makeOffline(context,false);await context.close();}
}

async function checkWalletBackup(browser,source,base,expected,open){
 // The Ledger purchase and accepted history both bind this legacy wallet.
 // Keep the real CSV exchange test below for separable portfolios.
 await source.locator('#mobileNav [data-page=bookings]').click();
 const downloads=[];
 source.on('download',d=>downloads.push(d.suggestedFilename()));
 await source.click('#exportBookingCSV');
 await source.locator('#toast').filter({hasText:'Klartext-Export gestoppt'}).waitFor();
 assert.deepEqual(downloads,[]);
 await source.goto(new URL('?page=more#moreData',base).href);
 await source.click('#backupPasswordSetup > summary');
 const file=source.waitForEvent('download');
 await source.click('#exportEncryptedBackup');
 const buffer=readFileSync(await (await file).path());
 assert.equal(JSON.parse(buffer).format,'foliolab-open-encrypted-v2');
 assert.ok(!buffer.includes(expected.positions.find(p=>p.wallet).wallet.address));
 const context=await browser.newContext({viewport:{width:320,height:900}});
 try{
  const page=await context.newPage();
  page.on('dialog',d=>d.accept(d.type()==='prompt'?password:undefined));
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  await page.goto(new URL('?page=bookings',base).href);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  assert.equal(await read(),null);assert.ok(await page.locator('#exportBookingCSV').isHidden());
  await page.locator('#backupFile').setInputFiles({name:'wallet.encrypted.json',mimeType:'application/json',buffer});
  await page.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
  const saved=await read(),restored=JSON.parse(saved.raw);
  assert.equal(saved.revision,1);assert.deepEqual(economic(restored),economic(expected));
  assert.deepEqual(restored,expected);
  await open(false,page);
  assert.match(await page.innerText('[data-shared=status]'),/bereits vorhanden/);
  assert.ok(await page.isDisabled('#saveDialog'));assert.deepEqual(await read(),saved);
  await page.click('#cancelDialog');
  assert.ok(await page.locator('#mobileContext').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 }finally{await context.close();}
}

async function checkBookingCSV(browser,source,base,expected){
 const exportFile=async page=>{
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
  const download=page.waitForEvent('download');
  await page.locator('#exportBookingCSV').click();
  return readFileSync(await (await download).path());
 };
 const fixture=await exportFile(source);
 const context=await browser.newContext({viewport:{width:320,height:900}});
 const page=await context.newPage();
 const read=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const pick=async()=>{
  await page.goto(new URL('?page=more#moreData',base).href);
  await page.locator('#dataImportTools > summary').click();
  await page.locator('#readBookingCSV').click();
  await page.locator('#csvFile').setInputFiles({name:'foliolab-buchungen.csv',mimeType:'text/csv',buffer:fixture});
 };
 try{
  await page.goto(new URL('?page=bookings',base).href);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  assert.ok(await page.locator('#exportBookingCSV').isHidden());
  const before=await read();
  await pick();
  await page.locator('#csvReview').filter({hasText:expected.bookings.length+' Buchungen mit Referenzen'}).waitFor();
  assert.deepEqual(await read(),before);
  await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const saved=await read();
  assert.equal(before,null);assert.equal(saved.revision,1);
  const restored=JSON.parse(saved.raw);
  assert.deepEqual(economic(restored),economic(expected));
  for(const position of expected.positions){
   const result=restored.positions.find(p=>p.id===position.id);
   assert.deepEqual([result.costBasisExact,result.realizedPnLExact],[position.costBasisExact,position.realizedPnLExact]);
  }
  await page.locator('#mobileNav [data-page=bookings]').click();
  assert.deepEqual(await exportFile(page),fixture);
  await pick();
  await page.locator('#csvReview').getByText('Alles bereits importiert · 0 Änderungen').waitFor();
  assert.ok(await page.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),saved);
  await page.locator('#cancelDialog').click();
  assert.ok(await page.locator('#mobileContext').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 }finally{await context.close();}
}

async function checkFifoBookingCSV(browser,base){
 const {executeTransaction}=await import('../src/transactions.js');
 const model=blankModel(),provider=createProvider({id:'fifo-provider',name:'Synthetic FIFO'});
 model.providers.push(provider);
 const asset=createPosition({id:'fifo-etf',providerId:provider.id,kind:'etf',name:'Synthetic FIFO ETF',price:25},model);
 const cash=createPosition({id:'fifo-cash',providerId:provider.id,kind:'cash',name:'Synthetic FIFO Settlement',price:1,quantity:100},model);
 model.positions.push(asset,cash);
 for(const [id,type,date,unitPrice] of [
  ['fifo-buy-a','buy','2026-10-01',10],['fifo-buy-b','buy','2026-10-02',30],['fifo-sell','sell','2026-10-03',25],
 ]){
  executeTransaction(model,{id,type,date,positionId:asset.id,cashPositionId:cash.id,quantity:1,unitPrice});
 }
 assert.deepEqual([asset.costBasisExact,asset.realizedPnLExact,cash.quantityExact],['30','15','85']);
 const context=await browser.newContext({viewport:{width:390,height:900}});
 const page=await context.newPage();
 try{
  await page.goto(base);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.evaluate(async candidate=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(candidate);}finally{store.close();}
  },model);
  await page.goto(new URL('?page=bookings',base).href);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await checkBookingCSV(browser,page,base,model);
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const before=await read();
  await page.locator('[data-booking-row-action="edit-direct"][data-id="fifo-buy-b"]').click();
  await page.locator('[name=feeEUR]').fill('1');
  await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const changed=await read(),edited=JSON.parse(changed.raw);
  const costs=edited.positions.find(position=>position.id==='fifo-etf');
  assert.equal(changed.revision,before.revision+1);
  assert.deepEqual([costs.costBasisExact,costs.realizedPnLExact],['31','15']);
  assert.equal(edited.positions.find(position=>position.id==='fifo-cash').quantityExact,'84');
  await undoFromBookings(page);
  await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=await read();
  assert.equal(undone.revision,changed.revision+1);
  assert.equal(undone.raw,before.raw);
 }finally{await context.close();}
}

async function checkFlatexStatement(browser,base,mode){
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {nativeFlatexCSV}=await import('./flatex-native-fixture.mjs');
 const {model,documents,assignments,options}=flatex();
 const split=mode==='split',isinChange=mode==='isin-change',cancellation=mode==='cancellation',corporate=split||isinChange;
 if(corporate)Object.assign(model.positions[0],{quantity:10,quantityExact:'10',costBasisEUR:100,costBasisExact:'100'});
 if(cancellation){
  const {prepareNativeFlatexPreview}=await import('../src/flatex-backfill.js');
  importCSV(model,prepareNativeFlatexPreview(model,documents,assignments,{...options,mode:'net'}).preview);
 }
 model.settings.autoRefresh=false;
 const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage();
 try{
  await page.goto(new URL('tests/storage-origin.html',base).href);
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const storage=new PortfolioStorage();await storage.initialize();await storage.save(model);storage.close();
  },model);
  await page.goto(new URL('?page=bookings',base).href);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const before=await read();
  await openCSVFromBookings(page);
  const text=corporate?nativeFlatexCSV('depot',[
   {5:'10',7:split?'Split 1:2':'ISIN-Wechsel von IE00SYNTH001 auf IE00SYNTH002',8:'SYN-CORPORATE',9:'0'},
  ]):nativeFlatexCSV('account',[
   {4:'Zinsgutschrift',5:'SYN-INT',6:'4,25'},
   {4:'Kapitalertragsteuer',5:'SYN-TAX',6:'-1,17'},
  ]);
  const order='Storno ABR ORDER Kauf IE00SYNTH001 0009007199254740993';
  const input=cancellation?[
   {name:'cancel-depot.csv',mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('depot',[
    {1:'05.01.1999',2:'07.01.1999',5:'-2',7:order,8:'SYN-STORNO-DEPOT',9:'10'},
   ]))},
   {name:'cancel-cash.csv',mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('account',[
    {0:'05.01.1999',1:'07.01.1999',4:order,5:'SYN-STORNO-CASH',6:'21,75'},
   ]))},
  ]:{name:'synthetic-account.csv',mimeType:'text/csv',buffer:Buffer.from(text)};
  await reconcileOriginals(page,input);
  const ids=corporate?['d']:cancellation?['d','c']:['c'];
  for(const [i,id] of ids.entries()){
   await page.locator('#flatexBindingAccount-'+i).selectOption(id);
   await page.locator('#flatexBindingConfirm-'+i).check();
  }
  await page.locator('[data-shared-flatex=mode]').selectOption(mode);
  if(!cancellation){
   await page.locator('[data-shared-flatex=date]').fill('1999-01-01');
   await page.locator('[data-shared-flatex=date]').dispatchEvent('change');
   await page.locator('[data-shared-flatex=opening]').check();
  }
  if(corporate){
   await page.locator('[data-shared-end=etf]').fill(split?'20':'10');
   await page.locator('[data-shared-flatex=closing]').check();
  }
  await page.locator('[data-shared=simulate]').click();
  await page.locator('[data-shared=status]').filter({hasText:'Gesamter Import geprüft'}).waitFor();
  assert.deepEqual(await read(),before);
  const download=page.waitForEvent('download');
  await page.locator('[data-shared=backup]').click();
  await download;
  await page.locator('[data-shared=approve]').check();
  await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const saved=await read(),record=JSON.parse(saved.raw);
  assert.equal(saved.revision,before.revision+1);
  assert.deepEqual(record.positions.map(p=>p.quantityExact),split?['20','100']:isinChange?['10','100']:cancellation?['0','100']:['0','103.08']);
  assert.deepEqual(record.bookings.map(booking=>booking.type).sort(),split?['split']:isinChange?['isin_change']:cancellation?['buy','flatex_cancellation']:['interest','tax']);
  if(corporate)assert.equal(record.positions[0].costBasisExact,'100');
  if(isinChange)assert.equal(record.positions[0].isin,'IE00SYNTH002');
  if(cancellation)assert.equal(record.bookings.find(booking=>booking.flatexCancellation).flatexCancellation.originalBookingId,
   JSON.parse(before.raw).bookings[0].id);
  assert.equal(record.externalCashFlows.length,0);
 }finally{await context.close();}
}

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,...(engine==='chromium'?{args:['--no-sandbox'],...(process.env.SHARED_CHROMIUM_EXECUTABLE?{executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE}:{})}:{})});
 const origin=engine==='webkit'&&configuredBase.startsWith('http:')?await stoppableOrigin(configuredBase):null,base=origin?.url??configuredBase;
 const context=await browser.newContext({viewport:{width:390,height:900}});await context.addInitScript({content:readFileSync('node_modules/axe-core/axe.min.js','utf8')});const page=await context.newPage(),errors=[],external=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));const f=fixture();
 let cancelBackup=false;
 const prompts=[];
 page.on('dialog',d=>{prompts.push(d.message());return cancelBackup?d.dismiss():d.accept(d.type()==='prompt'?password:undefined);});
 const setOffline=offline=>origin?origin.setOffline(offline):context.setOffline(offline);
 const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const open=async(reverse=false,tab=page)=>{
  await tab.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await openCSVFromBookings(tab);await selectCSVFormat(tab,'preview');
  await tab.locator('#csvFile').setInputFiles((reverse?[...f.files].reverse():f.files).map(file=>({name:file.name,mimeType:'text/csv',buffer:Buffer.from(file.text)})));
  await tab.locator('[data-shared=files-status]').filter({hasText:'Dateien erkannt'}).waitFor();
  await assignOriginals(tab,f);
  await simulateOriginals(tab);
 };
 const simulate=()=>simulateOriginals(page);
 const approve=async()=>{
  const before=await read(),download=page.waitForEvent('download');
  await page.click('[data-shared=backup]');
  const envelope=JSON.parse(readFileSync(await (await download).path(),'utf8'));
  assert.equal(envelope.format,'foliolab-open-encrypted-v2');
  assert.match(prompts.at(-1),/Verschlüsselte Rückfallsicherung/);
  const data=await page.evaluate(async({envelope,password})=>{
   const {decryptPasswordBackup}=await import('/src/backup-vault.js');
   const {unpackCompleteBackup}=await import('/src/complete-backup.js');
   const {safeImport,backup}=await import('/src/model.js');
   const {data}=unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(envelope,password)));
   return JSON.parse(backup(safeImport(data,{migrate:true}),{includeHistory:true}));
  },{envelope,password});
  assert.deepEqual(data,JSON.parse(before.raw));assert.deepEqual(await read(),before);
  assert.ok(await page.isDisabled('#saveDialog'));
  await page.locator('[data-shared=approve]').check();assert.ok(await page.locator('#saveDialog').isEnabled());
 };
 const commit=async()=>{await page.locator('#saveDialog').click();await page.locator('#editDialog').waitFor({state:'hidden'});};
 try{
  console.log(engine+": initial navigation");await page.goto(base);await ready();console.log(engine+": app ready");await waitForAppServiceWorker(page);console.log(engine+": SW ready");await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},f.m);await page.reload();await ready();
  context.on('request',r=>{if(!r.url().startsWith('blob:')&&new URL(r.url()).origin!==new URL(base).origin)external.push(new URL(r.url()).origin);});
  const intake=await checkIntake(page,setOffline,read);
  intake.offlineTransport=origin?'HTTP origin stopped':'offline browser context';
  console.log(engine+' AP02 '+JSON.stringify(intake));
  const identity=await checkIdentity(browser,base,(ctx,offline)=>origin?origin.setOffline(offline):ctx.setOffline(offline));
  console.log(engine+' AP03 '+JSON.stringify(identity));
  if(intakeOnly){assert.deepEqual(errors,[]);assert.deepEqual(external,[]);report.engines.push({engine,version:browser.version(),intake,identity,result:'PASS'});continue;}
  const before=await read();console.log(engine+": opening shared UI");await open();console.log(engine+": shared simulation ready");assert.deepEqual(await read(),before);
  const declined=[];
  const onDownload=d=>declined.push(d.suggestedFilename());
  page.on('download',onDownload);
  const refuse=async message=>{
   await page.click('[data-shared=backup]');
   await page.locator('[data-shared=status]').filter({hasText:message}).waitFor();
   assert.ok(await page.isDisabled('[data-shared=approve]')&&await page.isDisabled('#saveDialog'));
   assert.deepEqual(await read(),before);assert.deepEqual(declined,[]);
  };
  await refuse(/Backup-Passwort/);
  await page.click('#cancelDialog');
  await page.goto(new URL('?page=more#moreData',base).href);await ready();
  await page.click('#backupPasswordSetup > summary');
  await page.fill('#backupPassword',password);await page.fill('#backupPasswordConfirm',password);
  await page.click('#saveBackupPassword');await page.locator('#exportEncryptedBackup:enabled').waitFor();
  await open();await refuse(/Bestätigte Wallet-Historien einschließen/);
  await page.click('#cancelDialog');
  await page.goto(new URL('?page=more#moreData',base).href);await ready();
  await page.click('#backupPasswordSetup > summary');await page.check('#fullBackupIncludeHistory');
  await open();cancelBackup=true;await refuse(/Sicherung abgebrochen/);cancelBackup=false;
  page.off('download',onDownload);await simulate();
  await approve();await page.locator('[data-shared-btc=partial]').uncheck();assert.ok(await page.locator('#saveDialog').isDisabled());assert.ok(await page.locator('[data-shared=approve]').isDisabled());assert.ok(await page.locator('[data-kraken=approve]').isChecked()===false);await page.locator('[data-shared-btc=partial]').check();await simulate();
  for(const width of [320,360,390,412,430]){await page.setViewportSize({width,height:900});assert.ok(await page.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));assert.deepEqual(await page.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>v.id)),[]);}await page.setViewportSize({width:390,height:900});await page.locator('[data-shared=status]').scrollIntoViewIfNeeded();await page.screenshot({path:dir+'/'+engine+'-390.png'});
  // Both synchronous quota and abort after put must leave the complete old record.
  for(const failure of ['quota','post-put']){
   await approve();await page.evaluate(mode=>{window.sharedOriginalPut??=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='records'&&args[1]==='portfolio'){if(mode==='quota')throw new DOMException('Synthetic quota','QuotaExceededError');const r=window.sharedOriginalPut.apply(this,args);r.addEventListener('success',()=>this.transaction.abort(),{once:true});return r;}return window.sharedOriginalPut.apply(this,args);};},failure);
   await page.locator('#saveDialog').click();await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),before);await page.evaluate(()=>IDBObjectStore.prototype.put=window.sharedOriginalPut);await simulate();
  }
  await approve();await commit();const saved=await read(),m=JSON.parse(saved.raw);assert.equal(saved.revision,before.revision+1);assert.equal(m.bookings.length,6);assert.deepEqual(Object.fromEntries(m.positions.map(p=>[p.id,p.quantityExact])),{wallet:'0.0248',p0:'100',p1:'3',p2:'0.00000083',bp0:'3.1',bp1:'99',etf:'2',cash:'78.25'});assert.equal(m.externalCashFlows.length,1);assert.equal(m.externalCashFlows[0].amountExactEUR,'1000');assert.equal(m.bookings.find(b=>b.netSettlement).feeEUR,null);assert.equal(m.bookings.find(b=>b.notes.startsWith('Kraken-Gebühr')).quantityExact,'0.00000017');
  await undoFromBookings(page);await page.locator('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();assert.equal((await read()).raw,before.raw);await open(true);await approve();await commit();assert.deepEqual(economic(JSON.parse((await read()).raw)),economic(m));
  await checkWalletBackup(browser,page,base,JSON.parse((await read()).raw),open);
  await checkFifoBookingCSV(browser,base);
  await checkFlatexStatement(browser,base,'cash');
  await checkFlatexStatement(browser,base,'split');
  await checkFlatexStatement(browser,base,'isin-change');
  await checkFlatexStatement(browser,base,'cancellation');
  await setOffline(true);assert.equal((await page.reload()).fromServiceWorker(),true);await ready();const stable=await read();await open(true);assert.match(await page.locator('[data-shared=status]').innerText(),/bereits vorhanden/);assert.ok(await page.locator('#saveDialog').isDisabled());assert.deepEqual(await read(),stable);await page.locator('#cancelDialog').click();await setOffline(false);
  const envelope=await page.evaluate(async raw=>{const {encryptWithBackupPassword}=await import('/src/backup-vault.js');return encryptWithBackupPassword(raw);},stable.raw);
  const rc=await browser.newContext(),rp=await rc.newPage();try{rp.on('dialog',d=>d.accept(d.type()==='prompt'?password:undefined));await rp.goto(base);await rp.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));await rp.locator('#backupFile').setInputFiles({name:'synthetic-shared-v5.json',mimeType:'application/json',buffer:Buffer.from(envelope)});await rp.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();const restored=await rp.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();s.close();return m;});assert.deepEqual(economic(restored),economic(m));}finally{await rc.close();}
  // Pause precisely at the existing CAS boundary, then let a real second tab write.
  await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},f.m);await page.reload();await ready();await open();await approve();await page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),save=PortfolioStorage.prototype.save;PortfolioStorage.prototype.save=function(m){return new Promise((resolve,reject)=>window.releaseShared=()=>save.call(this,m).then(resolve,reject));};});await page.locator('#saveDialog').click();await page.waitForFunction(()=>Boolean(window.releaseShared));
  const other=await context.newPage();await other.goto(base);await other.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));await other.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();});await other.close();const concurrent=await read();await page.evaluate(()=>window.releaseShared());await page.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await read(),concurrent);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);report.engines.push({engine,version:browser.version(),result:'PASS',intake,identity,checks:['all five native sources, overlapping and duplicate exports, both file orders','one CAS revision, independent quantities/cash/fees, no invented costs','wallet: plain CSV refused, encrypted rollback and fresh restore with original-file dedup','FIFO CSV download, fresh-profile picker, exact repeat and one revision','Flatex statement income and tax, exact cash only and one revision','independently matched Flatex share split and ISIN change','paired Flatex cancellation on an existing order with a single revision','selection revokes all approvals; full zero-write quota/post-put rollback','actual Undo/recommit/reimport/offline reload','encrypted v5 backup and actual restore in fresh profile','real second-tab race at canonical save','five widths/Axe, no external requests']});
 }finally{await context.close();await browser.close();await origin?.stop();}
}
report.result='PASS';writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));finish();

if(!intakeOnly){
 await import('./browser-kraken-allocation.mjs');
 await import('./browser-kraken-fiat-binding.mjs');
 await import('./browser-unknown-fx.mjs');
 await import('./browser-kraken-usd-principal.mjs');
}
