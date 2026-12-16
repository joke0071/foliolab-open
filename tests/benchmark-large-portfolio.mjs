import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {cpus,release,tmpdir,totalmem} from 'node:os';
import {dirname,join} from 'node:path';
import {chromium} from 'playwright';
import {ledger,reward} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

const base=process.env.BENCH_BASE||'http://127.0.0.1:4173/';
const output=process.env.BENCH_OUTPUT||'artifacts/gates/large-portfolio.json';
const viewport={width:390,height:844};
const browserOptions={viewport,args:['--enable-precise-memory-info']};
const sizes=[10_000,50_000,100_000];
const repetitions=5;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const readOptional=path=>{try{return readFileSync(path,'utf8').trim();}catch{return null;}};
const start=new Date().toISOString();
const sha=git('rev-parse','HEAD');
assert.equal(git('status','--porcelain','--','src','index.html','sw.js','styles.css'),'','Measure a clean product tree');
const scriptSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
const report={
 sha,scriptSha256,start,base,viewport,repetitions,node:process.version,
 platform:process.platform,arch:process.arch,kernel:release(),os:readOptional('/etc/os-release'),
 cpu:cpus()[0]?.model,visibleCPUs:cpus().length,hostMemoryBytes:totalmem(),
 cgroupCPU:readOptional('/sys/fs/cgroup/cpu.max'),cgroupMemory:readOptional('/sys/fs/cgroup/memory.max'),
 journal:[],csv:[],startup:{},csvUI:{},
};

async function prepare(page){
 await page.addInitScript(()=>{
  window.longTasks=[];
  if(PerformanceObserver.supportedEntryTypes.includes('longtask'))
   new PerformanceObserver(list=>window.longTasks.push(...list.getEntries().map(e=>({start:e.startTime,ms:e.duration}))))
    .observe({type:'longtask',buffered:true});
 });
}
const storageReady=page=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const waitForController=page=>page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
const pageClock=page=>page.evaluate(()=>performance.now());
const longTasksSince=(page,start)=>page.evaluate(async start=>{
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 return window.longTasks?.filter(task=>task.start>=start).map(task=>task.ms)??null;
},start);

async function journalSample(page,n){
 const start=await pageClock(page);
 const result=await page.evaluate(async n=>{
  const {blankModel,backup,createAccount,createPosition,createProvider,safeImport}=await import('/src/model.js');
  const {executeTransaction,replayJournalQuantities,restoreJournalCosts}=await import('/src/transactions.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {commitPortfolioRecord,readUnverifiedRecord}=await import('/src/atomic-storage.js');
  const {localJSONBackupFile,preflightBackup}=await import('/src/backup-limits.js');
  const {units,exact}=await import('/src/decimal.js');
  const heap=()=>performance.memory?.usedJSHeapSize??null;
  const errorOf=async run=>{try{return {value:await run()};}catch(e){return {error:e.message};}};
  const timed=async run=>{
   const before=heap(),start=performance.now(),result=await errorOf(run);
   const ms=performance.now()-start,after=heap();
   return {result,metrics:{ms,heapBeforeBytes:before,heapAfterBytes:after}};
  };
  const store=new PortfolioStorage();const current=await store.initialize();
  const original=await readUnverifiedRecord(store.db);
  function fixture(){
   const m=blankModel();
   m.settings.autoRefresh='off';
   m.providers.push(createProvider({id:'p',name:'Synthetic scale'}));
   for(const [id,kind,quantity,price] of [['cash','cash','1000','1'],['asset','etf','0','10']]){
    m.accounts.push(createAccount({id:'account-'+id,providerId:'p',name:id,type:kind==='cash'?'checking':'securities'},m));
    m.positions.push(createPosition({id,kind,quantity,price,name:id,providerId:'p',accountId:'account-'+id},m));
   }
   // Production-generated templates. Materialize unique, balanced pairs in
   // linear time so fixture generation does not benchmark repeated entry.
   for(const [type,unitPrice] of [['buy','10'],['sell','12']])
    executeTransaction(m,{type,date:'2025-01-01',positionId:'asset',cashPositionId:'cash',quantity:'1',unitPrice,feeEUR:'0.25'});
   const templates=[...m.bookings].reverse(),entries=[...m.journalEntries];
   m.bookings=[];m.journalEntries=[];
   for(let i=0;i<n;i++){
    const id='bench-'+i,entry=entries[i%2],booking=templates[i%2];
    m.bookings.push({...booking,id,journalEntryId:id});
    m.journalEntries.push({...entry,id,sequence:i+1,recordedAt:'2025-01-01T12:00:00.000Z',
     postings:entry.postings.map((p,index)=>({...p,id:id+'-'+index}))});
   }
   m.bookings.reverse();
   const cash=m.positions.find(p=>p.id==='cash');
   cash.quantity=1000+n*0.75;cash.quantityExact=String(cash.quantity);
   return m;
  }
  function facts(m,replay){
   const cash=m.positions.find(p=>p.id==='cash'),asset=m.positions.find(p=>p.id==='asset');
   const net=m.journalEntries.reduce((total,e)=>total+units(e.postings.find(p=>p.role==='cash').quantityDeltaExact),0n);
   return {bookings:m.bookings.length,journal:m.journalEntries.length,
    debitBookings:m.bookings.filter(b=>b.type==='buy').length,creditBookings:m.bookings.filter(b=>b.type==='sell').length,
    cash:cash.quantityExact,asset:asset.quantityExact,cashDelta:exact(net),
    realized:replay.costs?.get('asset')?.realizedPnLExact??null,replayOK:replay.ok};
  }
  try{
   const setup=await timed(fixture),model=setup.result.value;
   const replay=await timed(()=>replayJournalQuantities(model,{includeCosts:true}));
   const originalFacts=facts(model,replay.result.value);
   restoreJournalCosts(model);
   // Large candidates hit the existing storage validator directly. Running
   // the export's other semantic checks first would mix them into this timer.
   const serialized=await timed(()=>n===10_000?backup(model,{includeHistory:true}):JSON.stringify(model,null,2));
   const raw=serialized.result.value;
   const plain=await timed(()=>localJSONBackupFile(raw));
   const encrypted=await timed(()=>preflightBackup(raw,'v2'));
   const restore=await timed(()=>safeImport(JSON.parse(raw)));
   const restored=restore.result.value;
   const restoredFacts=restored?facts(restored,replayJournalQuantities(restored,{includeCosts:true})):null;
   const saved=await timed(()=>commitPortfolioRecord(store.db,{
    expectedRevision:original.revision,raw,settings:model.settings,confirmedActive:true,
   }));
   const after=await readUnverifiedRecord(store.db);
   const sameRecord=JSON.stringify(after)===JSON.stringify(original);
   const reopened=saved.result.error?null:await store.initialize();
   const reopenedFacts=reopened?facts(reopened,replayJournalQuantities(reopened,{includeCosts:true})):null;
   return {setup:setup.metrics,replay:replay.metrics,serialization:serialized.metrics,restore:restore.metrics,
    save:saved.metrics,backupChars:raw.length,backupBytes:new Blob([raw]).size,
    plainBackup:{...plain.metrics,acceptedBytes:plain.result.value?.size??null,error:plain.result.error??null},
    passwordBackupPreflight:{...encrypted.metrics,error:encrypted.result.error??null},
    originalFacts,restoredFacts,reopenedFacts,restoreError:restore.result.error??null,saveError:saved.result.error??null,
    candidateSerialization:n===10_000?'backup':'synthetic-JSON',
    storagePath:'commitPortfolioRecord',beforeRevision:original.revision,afterRevision:after.revision,sameRecord,
    beforeBookings:current.bookings.length,afterBookings:JSON.parse(after.raw).bookings.length};
  }finally{store.close();}
 },n);
 result.mainThreadLongTasksMs=await longTasksSince(page,start);
 const facts={bookings:n,journal:n,debitBookings:n/2,creditBookings:n/2,cash:String(1000+n*0.75),asset:'0',
  cashDelta:String(n*0.75),realized:String(n*0.75),replayOK:true};
 assert.deepEqual(result.originalFacts,facts);
 assert.equal(result.beforeBookings,1);
 assert.match(result.passwordBackupPreflight.error,/10 Millionen Textzeichen/);
 if(n===10_000){
  assert.equal(result.restoreError,null);
  assert.equal(result.saveError,null);
  assert.equal(result.plainBackup.acceptedBytes,result.backupBytes);
  assert.deepEqual(result.restoredFacts,facts);
  assert.deepEqual(result.reopenedFacts,facts);
  assert.equal(result.afterRevision,result.beforeRevision+1);
  assert.equal(result.afterBookings,n);
 }else{
  assert.match(result.restoreError,/Größenlimits/);
  assert.match(result.saveError,/Größenlimits/);
  assert.match(result.plainBackup.error,/20 MB/);
  assert.equal(result.sameRecord,true);
  assert.equal(result.afterBookings,1);
 }
 return result;
}

async function csvSample(page,n){
 const start=await pageClock(page);
 const result=await page.evaluate(async n=>{
  const {createCSVAnalysis,canReviewSharedImport,planBookingFileSelection}=await import('/src/shared-import.js');
  const {readCSVRecords,readCSVText}=await import('/src/csv-records.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {readPortfolioRecord}=await import('/src/atomic-storage.js');
  const beforeHeap=()=>performance.memory?.usedJSHeapSize??null;
  const csv=(text,name)=>({file:new File([text],name,{type:'text/csv'})});
  let start=performance.now();
  const single=csv('Date;Type;Quantity\n'+'2025-01-01;b;1\n'.repeat(n),'single.csv');
  const header='txid,refid,time,type,subtype,aclass,subclass,asset,wallet,amount,fee,balance,amountusd,feeusd,balanceusd,feecurrency';
  const shards=Array.from({length:n/5000},(_,i)=>csv([header,...Array.from({length:5000},(_,j)=>{
   const id=i*5000+j+1;
   return 'row-'+id+',ref-'+id+',2025-01-01 12:00:00,deposit,,currency,fiat,EUR,spot,1,0,'+id+',,,,EUR';
  })].join('\n')+'\n','kraken-'+String(i).padStart(2,'0')+'.csv'));
  const setupMs=performance.now()-start;
  const analysis=createCSVAnalysis(()=>{});
  const store=new PortfolioStorage();
  const model=await store.initialize();
  const original=await readPortfolioRecord(store.db);
  async function measure(files){
   const heapBeforeBytes=beforeHeap(),t=performance.now(),docs=await analysis.read(files),ms=performance.now()-t;
   const heapAfterBytes=beforeHeap();
   const planned=performance.now(),plan=planBookingFileSelection(model,docs,{});
   return {ms,heapBeforeBytes,heapAfterBytes,planMs:performance.now()-planned,files:files.length,
    bytes:files.reduce((sum,{file})=>sum+file.size,0),rowsByFile:docs.map(d=>d.rows),
    firstAndLastLineByFile:docs.map(d=>d.rows===null?null:[d.sourceRows[0].line,d.sourceRows.at(-1).line]),
    acceptedRows:docs.reduce((sum,d)=>sum+(d.rows??0),0),draftBookings:plan.count,
    draftJournalEvents:plan.draft.journalEntries.length-model.journalEntries.length,
    reviewEligible:canReviewSharedImport(docs),workerErrors:docs.filter(d=>d.failed).map(d=>d.findings[0].message),
    planErrors:plan.findings.map(f=>f.reason)};
  }
  try{
   const one=await measure([single]),multiple=await measure(shards);
   const bytes=new Uint8Array(await single.file.arrayBuffer());
   let parserError;
   try{readCSVRecords(readCSVText(bytes),{delimiter:';'});}catch(e){parserError=e.message;}
   // Boundaries of the identical strict production parser. Its failure
   // discards the document, including the prefix it already inspected.
   const text=readCSVText(bytes),lines=text.split('\n');
   const lastAcceptedRecords=readCSVRecords(lines.slice(0,5001).join('\n'),{delimiter:';'}).records.length;
   let firstRejectedRecords=null;
   try{readCSVRecords(lines.slice(0,5002).join('\n'),{delimiter:';'});}
   catch(e){if(e.message===parserError)firstRejectedRecords=5002;}
   const after=await readPortfolioRecord(store.db);
   return {setupMs,single:one,split:multiple,parserError,lastAcceptedRecords,firstRejectedRecords,
    unchanged:JSON.stringify(original)===JSON.stringify(after),revision:after.revision,existingBookings:model.bookings.length};
  }finally{store.close();}
 },n);
 assert.equal(result.unchanged,true);
 assert.equal(result.existingBookings,1);
 result.mainThreadLongTasksMs=await longTasksSince(page,start);
 assert.equal(result.single.acceptedRows,0);
 assert.equal(result.single.draftBookings,0);
 assert.equal(result.single.draftJournalEvents,0);
 assert.match(result.single.workerErrors[0],/5\.000/);
 assert.match(result.parserError,/5\.000/);
 assert.equal(result.lastAcceptedRecords,5001);
 assert.equal(result.firstRejectedRecords,5002);
 assert.equal(result.split.acceptedRows,n);
 assert.deepEqual(result.split.rowsByFile,Array(n/5000).fill(5000));
 assert.deepEqual(result.split.firstAndLastLineByFile,Array(n/5000).fill([2,5001]));
 assert.equal(result.split.draftBookings,0);
 assert.equal(result.split.draftJournalEvents,0);
 assert.equal(result.split.reviewEligible,false);
 assert.match(result.split.planErrors[0],/insgesamt maximal 5\.000 Quellzeilen/);
 return result;
}

const files=ledger('SYNTHETIC-seed.csv',[reward]);
async function pick(page,payload){
 const pending=page.waitForEvent('filechooser');
 await page.locator('#openCSVImport').click();
 await (await pending).setFiles(payload);
}
const closed=page=>page.locator('#editDialog').waitFor({state:'hidden'});
async function record(page){
 return page.evaluate(async()=>{
  const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const value=await readUnverifiedRecord(db);
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
   return {sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),revision:value.revision};
  }finally{db.close();}
 });
}

async function seedCSV(page){
 await page.goto(new URL('?page=bookings',base).href);
 await storageReady(page);
 await pick(page,files);
 await page.getByRole('button',{name:'Importieren',exact:true}).click();
 await closed(page);
 await page.locator('#bookingUndo').getByRole('button',{name:'Rückgängig'}).waitFor();
 return page.evaluate(async()=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {ledgerQuantityAudit}=await import('/src/transactions.js');
  const store=new PortfolioStorage();
  try{
   const m=await store.initialize(),b=m.bookings[0];
   return {bookings:m.bookings.length,journal:m.journalEntries.length,quantity:m.positions[0].quantityExact,
    sourceQuantity:b.quantityExact,source:m.journalEntries[0].source,
    evidenceIds:m.journalEntries[0].evidenceIds.length,
    audit:ledgerQuantityAudit(m).ok,revision:store.revision};
  }finally{store.close();}
 });
}

async function csvUI(browser){
 const ctx=await browser.newContext({...browserOptions,serviceWorkers:'block'});
 try{
  const page=await ctx.newPage();
  page.on('dialog',dialog=>dialog.accept());
  const state=await seedCSV(page);
  assert.deepEqual(state,{bookings:1,journal:1,quantity:'0.0003',sourceQuantity:'0.0003',source:'ledger-live-csv-v1',evidenceIds:1,audit:true,revision:1});
  const expected=await record(page),rejections=[];
  const oversizedRows=sizes.map(n=>['rows-'+n,[{name:'rows.csv',mimeType:'text/csv',
   buffer:Buffer.from('Date;Type;Quantity\n'+'2025-01-01;b;1\n'.repeat(n))}],/maximal 5\.000 Datenzeilen/,'#csvReview']);
  const shardFiles=Array.from({length:2},(_,i)=>({name:'kraken-'+i+'.csv',mimeType:'text/csv',
   buffer:Buffer.from(krakenCSV(Array.from({length:5000},(_,j)=>({
    txid:'SYN-'+i+'-'+j,refid:'SYN-REF-'+i+'-'+j,type:'deposit',subtype:'',subclass:'fiat',
    asset:'EUR',amount:'1',fee:'0',balance:String(i*5000+j+1),feecurrency:'EUR',
   }))))}));
  for(const [mode,files,pattern,target] of [
   ...oversizedRows,
   ['split-10000',shardFiles,/insgesamt maximal 5\.000 Quellzeilen/,'#csvReview'],
   ['bytes',[{name:'bytes.csv',mimeType:'text/csv',buffer:Buffer.alloc(2_000_001,97)}],/höchstens 2 MB/,'#csvReview'],
   ['fileCount',Array.from({length:10},(_,i)=>({...ledger(i+'.csv',[reward])})),/höchstens sechs CSV-Dateien/,'#csvReview'],
  ]){
   await pick(page,files);
   await page.locator(target).filter({hasText:pattern}).waitFor();
   assert.ok(await page.locator('#saveDialog').isDisabled());
   const message=(await page.locator(target).innerText()).trim();
   await page.locator('#cancelDialog').click();
   await closed(page);
   assert.deepEqual(await record(page),expected);
   rejections.push({mode,message});
  }
  let unblock,arrived,requested=false;
  const paused=new Promise(resolve=>{unblock=resolve;});
  const workerRequested=new Promise(resolve=>{arrived=resolve;});
  await ctx.route('**/src/csv-intake-worker.js',async route=>{
   requested=true;arrived();
   await paused;
   await route.continue().catch(()=>{});
  });
  try{
   await pick(page,files);
   await Promise.race([workerRequested,page.waitForTimeout(5000)]);
   assert.ok(requested,'The actual module worker must request its script before cancellation');
   assert.match(await page.locator('#csvAnalysisStatus').innerText(),/lokal geprüft/);
   assert.ok(await page.locator('#saveDialog').isDisabled());
   await page.locator('#cancelDialog').click();
   await closed(page);
  }finally{unblock();}
  assert.equal(await page.locator('#csvReviewHeading').count(),0);
  await page.reload();
  await storageReady(page);
  assert.deepEqual(await record(page),expected);
  assert.ok(await page.locator('#openCSVImport').isEnabled());
  return {positiveControl:state,unchangedRecordAfterRejectionCancelAndReload:expected,rejections,
   cancellation:'Real chooser and cancel button while the module worker response is held'};
 }finally{await ctx.close();}
}

async function startup(profile,expected){
 const modes={cold:[],warm:[],offline:[]};
 for(let i=0;i<repetitions;i++){
  const ctx=await chromium.launchPersistentContext(profile,browserOptions);
  try{
   const page=ctx.pages()[0];
   await prepare(page);
   for(const mode of Object.keys(modes)){
    if(mode==='offline')await ctx.setOffline(true);
    if(mode==='cold')await page.goto(base);
    else{
     const response=await page.reload();
     if(mode==='offline'){
      assert.ok(response.fromServiceWorker());
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
     }
    }
    await storageReady(page);
    await waitForController(page);
    await page.locator('#mobileNav [data-page=positions]').click();
    await page.locator('#addWizard').waitFor({state:'visible'});
    assert.ok(await page.locator('#addWizard').isEnabled());
    const sample=await page.evaluate(async()=>{
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     return {ms:performance.now(),heapBytes:performance.memory?.usedJSHeapSize??null,
      longTasksMs:window.longTasks?.map(t=>t.ms)??null};
    });
    assert.deepEqual(await record(page),expected);
    modes[mode].push(sample);
    // Warm and offline measurements start at the same dashboard URL.
    if(mode==='cold'||mode==='warm')await page.goto(base);
   }
  }finally{await ctx.close();}
 }
 return modes;
}

const profile=mkdtempSync(join(tmpdir(),'foliolab-large-portfolio-'));
try{
 const ctx=await chromium.launchPersistentContext(profile,browserOptions);
 let expected;
 try{
  const page=ctx.pages()[0];
  await prepare(page);
  report.chromium=ctx.browser().version();
  report.csvUI=await csvUI(ctx.browser());
  const seed=await seedCSV(page);
  assert.equal(seed.bookings,1);
  await page.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{window.benchmarkSeed=await store.initialize();}finally{store.close();}
  });
  for(const n of sizes){
   const scenario={inputRows:n,samples:[]};
   for(let i=0;i<repetitions;i++)scenario.samples.push(await csvSample(page,n));
   report.csv.push(scenario);
   console.log('CSV',n,'PASS');
  }
  // Oversize attempts retain the nonempty seed. The last step installs the
  // accepted 10k model for independent cold, warm and offline startup.
  for(const n of [50_000,100_000,10_000]){
   const scenario={inputJournalEvents:n,samples:[]};
   for(let i=0;i<repetitions;i++){
    if(n===10_000&&i>0)await page.evaluate(async()=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage();
     try{await store.initialize();await store.save(window.benchmarkSeed);}finally{store.close();}
    });
    scenario.samples.push(await journalSample(page,n));
   }
   report.journal.push(scenario);
   console.log('Journal',n,'PASS');
  }
  await page.goto(base);
  await storageReady(page);
  await waitForController(page);
  expected=await record(page);
 }finally{await ctx.close();}
 report.startup={inputJournalEvents:10_000,record:expected,...await startup(profile,expected)};
}finally{rmSync(profile,{recursive:true,force:true});}
report.end=new Date().toISOString();
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log('Evidence',output);
