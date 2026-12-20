// SETUP_BINARY="$(command -v chromium)" node tests/browser-ledger-detail.mjs
// Isolated browser storage. Compare the real wallet maintenance entry and the
// two CSV entries with the same clock, synthetic sources and verified outputs.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {clickDisclosed} from './browser-disclosures.mjs';
import {createPosition} from '../src/model.js';
import {ledgerCSV,ledgerModel,ledgerEvidence,txid} from './ledger-live-fixture.mjs';
import {validateHistorySession} from '../src/wallet-history-state.js';
import {validateUnifiedBitcoinEconomics} from '../src/unified-bitcoin.js';
import {replayJournalQuantities} from '../src/transactions.js';
const base='https://probe.invalid';
// Observe worker reads without changing any file or worker message.
const worker=readFileSync('src/csv-intake-worker.js','utf8')+`
for(const name of ['arrayBuffer','text','stream']){
 const original=File.prototype[name];
 File.prototype[name]=function(...args){console.debug('fixture:worker-read');return original.apply(this,args);};
}`;
const second='c'.repeat(64),later='2025-01-02T12:00:00.000Z';
function fixture(){
 const model=ledgerEvidence(ledgerModel()),s=model.walletHistory.sessions[0];
 const extra={...s.events[0],id:undefined,txid:second,timestamp:later,observedAt:later};
 model.walletHistory.sessions[0]=validateHistorySession({...s,acceptedAt:later,events:[...s.events,extra]});
 Object.assign(model.positions[0],{quantity:0.0496,quantityExact:'0.0496'});
 model.positions.push(createPosition({id:'existing-lot',providerId:'p',accountId:'own',kind:'etf',name:'Test ETF',quantity:'2',price:'70',costBasisExact:'120'},model));
 model.openingPositions.push({positionId:'existing-lot',quantityExact:'2',costBasisExact:'120',realizedPnLExact:null,source:'observed-opening',asOf:null});
 delete model.purchaseEvidence;model.settings.autoRefresh=false;
 const bittr=['Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp',
  ...[txid,second].map((id,i)=>'EUR,500,9,0.025,0.0002,0.0248,'+id+',2025-01-0'+(i+1)+' 12:00:00Z')].join('\n');
 const ledger=ledgerCSV([{}, {'Operation Hash':second,'Operation Date':later},
  {'Operation Hash':'d'.repeat(64),'Account xpub':'synthetic-unassigned'}]);
 return {model,files:[bittr,ledger].map((text,i)=>({name:'sample-'+i+'.csv',mimeType:'text/csv',buffer:Buffer.from(text)}))};
}
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
let reference;
async function run(width,embedded,direct=false,switchTo=null){
 const ctx=await browser.newContext({viewport:{width,height:820},hasTouch:true,serviceWorkers:'block',offline:true});
 const {model,files}=fixture();
 let pickers=0,workerReads=0,errors=0,prompts=0,discard=false;
 try{
  await ctx.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url()),path=url.pathname.slice(1)||'index.html';
   if(url.origin===base&&req.method()==='GET'&&!req.postData()){
    const js=body=>r.fulfill({contentType:'text/javascript',body});
    if(path==='seed')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'});
    if(path==='src/csv-intake-worker.js')return js(worker);
    if(/^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)&&existsSync(path))return r.fulfill({path});
   }
   errors++;return r.abort();
  });
  const p=await ctx.newPage(),el=s=>p.locator(s),u=k=>el('[data-unified="'+k+'"]');
  // Ownership snapshots include recordedAt. Keep the real snapshot in the
  // byte comparison and fix the browser wall clock for both paths.
  await p.clock.setFixedTime(new Date('2026-01-05T12:00:00Z'));
  p.setDefaultTimeout(6500);
  p.on('pageerror',()=>errors++);
  p.on('dialog',d=>{if(!d.message().startsWith('Eingaben verwerfen?'))errors++;prompts++;return discard?d.accept():d.dismiss();});
  p.on('filechooser',()=>pickers++);
  p.on('console',msg=>{if(msg.text()==='fixture:worker-read')workerReads++;});
  await p.goto(base+'/seed');
  await p.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  },model);
  await ctx.addInitScript(()=>{
   window.proof={batches:0,reads:0,writes:0};
   const post=Worker.prototype.postMessage,put=IDBObjectStore.prototype.put;
   Worker.prototype.postMessage=function(data,...rest){
    if((data?.files??data)?.[0]?.file instanceof File)proof.batches++;
    return post.call(this,data,...rest);
   };
   IDBObjectStore.prototype.put=function(value,key){
    if(this.name==='records'&&key==='portfolio')proof.writes++;
    return put.apply(this,arguments);
   };
   for(const name of ['arrayBuffer','text','stream']){
    const original=File.prototype[name];File.prototype[name]=function(...args){proof.reads++;return original.apply(this,args);};
   }
  });
  const state=()=>p.evaluate(async()=>{
   const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{
    const req=db.transaction('records').objectStore('records').get('portfolio');
    const rec=await new Promise((ok,fail)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);});
    return {revision:rec.revision,m:JSON.parse(rec.raw)};
   }finally{db.close();}
  });
  const counts=()=>p.evaluate(()=>window.proof);
  const check=async(n,writes)=>{
   assert.deepEqual(await counts(),{batches:embedded?n:0,reads:embedded?0:2*n,writes});
   assert.equal(pickers,n);assert.equal(workerReads,embedded?2*n:0);assert.equal(errors,0);
  };
  await p.goto(base+(embedded?'/?page=more#moreData':'/?page=positions'));
  await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  if(embedded)await el('#dataImportTools > summary').tap();
  const before=await state();
  const start=async()=>{
   if(!embedded){
    await clickDisclosed(el('[data-action=wallet-history][data-id=wallet]'));
    await u('files').locator('xpath=ancestor::details[1]/summary').tap();
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),u('files').tap()]);
    await picker.setFiles(files);
    await select(false);
    return;
   }
   await el('#detailedCSVReview').tap();
   await el('#csvFormatControls > summary').tap();
   await p.evaluate(()=>{
    window.savedNodes=['editDialog','editorForm','csvFile','sharedImportHost'].map(id=>document.getElementById(id));
    window.savedNodes[0].addEventListener('close',()=>window.wasClosed=true,{once:true});
    window.wasClosed=false;
   });
   if(direct)await el('#csvSource').selectOption('ledger');
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),el('#csvFile').tap()]);
   await picker.setFiles(files);
   if(!direct){
    await el('[data-shared=bitcoin]').waitFor();
    assert.ok(await el('#saveDialog').isDisabled());
    const funding=el('[data-shared-btc=funding]');
    await funding.check();
    await el('#csvSource').selectOption('ledger');
    assert.equal(await el('#csvSource').inputValue(),'preview');
    assert.ok(await funding.isChecked());
    discard=true;
   }
   await select(!direct);discard=false;
  };
  async function select(change=true){
   if(change)await el('#csvSource').selectOption('ledger');
   await u('status').filter({hasText:'lokal geprüft'}).waitFor();
   assert.equal(await el('dialog[open]').count(),1);
   assert.ok(await el('dialog[open]').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   if(embedded){
    assert.ok(await p.evaluate(()=>!window.wasClosed&&window.savedNodes.every(n=>n===document.getElementById(n.id))));
    assert.equal(await el('#csvReview [data-unified=accept]').count(),1);
    assert.equal(await el('#editDialog input[type=file]:visible').count(),1);
    assert.equal(await u('files').count(),0);
    assert.equal(await el('#walletHistoryDialog[open]').count(),0);
   }else assert.ok(await el('#walletHistoryDialog[open]').isVisible());
   assert.ok(await u('accept').isDisabled()&&!await u('funding').isChecked());
  }
  async function again(){
   if(!embedded){
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),u('files').tap()]);
    await picker.setFiles(files);await select(false);
   }else{
    discard=true;await el('#csvSource').selectOption('preview');discard=false;
    await el('[data-shared=bitcoin]').waitFor();
    await select();
   }
  }
  const submit=async(repeat=false)=>{
   assert.ok(!await u('scope').isChecked());
   await u('funding').check();
   assert.ok(await u('accept').isDisabled());
   await u('scope').check();
   assert.ok(await u('accept').isEnabled());
   if(embedded&&!repeat)await u('accept').evaluate(b=>{
    b.addEventListener('click',()=>{b.disabled=false;b.click();},{once:true});
   });
   await u('accept').tap();
   await u('status').filter({hasText:repeat?'Nichts gespeichert':'atomar gespeichert'}).waitFor();
  };
  await start();await check(1,0);
  assert.match(await u('preview').innerText(),/2 neue Käufe/);
  if(switchTo){
   const source=el('#csvSource'),file=el('#csvFile'),old=await u('accept').elementHandle();
   await u('funding').check();await u('scope').check();
   const original=await file.evaluateHandle(input=>[...input.files]);
   const promptCount=prompts;
   await source.focus();await source.selectOption(switchTo);
   assert.equal(prompts,promptCount+1);
   assert.equal(await source.inputValue(),'ledger');
   assert.ok(await source.evaluate(s=>document.activeElement===s));
   assert.equal(await file.evaluate(input=>input.files.length),2);
   assert.ok(await file.evaluate((input,prior)=>prior.every((f,i)=>f===input.files[i]),original));
   assert.ok(await u('funding').isChecked()&&await u('scope').isChecked());
   assert.ok(await old.evaluate(b=>b.isConnected&&!b.disabled));
   await check(1,0);
   discard=true;await source.selectOption(switchTo);
   assert.equal(prompts,promptCount+2);
   assert.equal(await source.inputValue(),switchTo);
   assert.ok(await el(switchTo==='flatex-native'?'#csvFlatexDepot':'#krakenApiTradesFile').isVisible());
   assert.ok(await p.evaluate(()=>!window.wasClosed&&window.savedNodes.every(n=>n===document.getElementById(n.id))));
   assert.ok(await el('#editDialog input[type=file]').evaluateAll(inputs=>inputs.every(input=>!input.files.length)));
   assert.equal(await u('accept').count(),0);
   await old.evaluate(b=>{b.disabled=false;b.click();});
   assert.ok(JSON.stringify(await state())===JSON.stringify(before));
   await check(1,0);
   console.log('PASS',width,'decline then confirm',switchTo,'same files and focus, no reread or write');
   return;
  }
  if(embedded){
   const startPrompts=prompts;
   await u('funding').check();
   await p.keyboard.press('Escape');
   await el('#cancelDialog').tap();
   await el('#csvSource').selectOption('preview');
   assert.equal(prompts,startPrompts+3);
   assert.equal(await el('#csvSource').inputValue(),'ledger');
   assert.ok(await u('funding').isChecked());
   await u('scope').check();
   const old=await u('accept').elementHandle();
   await again();
   await old.evaluate(b=>{b.disabled=false;b.click();});
   await check(1,0);
   await el('#editorForm').evaluate(form=>form.requestSubmit());
   await el('#dialogError:not(.hidden)').waitFor();
   assert.ok(await el('#saveDialog').isDisabled());
  }
  assert.ok(JSON.stringify(await state())===JSON.stringify(before));
  await submit();await check(1,1);
  const saved=await state(),m=saved.m;
  assert.equal(saved.revision,before.revision+1);
  assert.equal(m.bookings.length,2);
  assert.equal(m.purchaseEvidence.bitcoinLedger.length,2);
  assert.equal(m.purchaseEvidence.receipts.length,2);
  assert.ok(JSON.stringify(m.positions)===JSON.stringify(before.m.positions));
  validateUnifiedBitcoinEconomics(m);
  assert.equal(m.externalCashFlows.length,2);
  for(const b of m.bookings){
   const payload=JSON.parse(b.importSource.sourcePayload);
   const receipt=m.purchaseEvidence.receipts.find(r=>r.id===payload.facts.receipts[0]);
   const proof=m.purchaseEvidence.bitcoinLedger.find(r=>r.id===payload.ledgerRefs[0]);
   assert.ok(receipt&&proof&&payload.walletScopeDigest===m.walletHistory.sessions[0].walletScopeDigest);
   assert.ok(JSON.stringify(payload.facts.events)===JSON.stringify(proof.events));
   assert.ok(proof.events.every(event=>/^[a-f0-9]{64}$/.test(event.fingerprint)));
  }
  await again();await check(embedded?1:2,1);
  const undo=el('[data-unified-undo]');
  assert.equal(await undo.count(),2);
  if(embedded){
   // A changed button must not redirect an undo to a different valid purchase.
   await undo.evaluateAll(([a,b])=>{a.dataset.unifiedUndo=b.dataset.unifiedUndo;a.click();});
   await check(1,1);
   const oldUndo=await undo.last().elementHandle();
   await again();
   await oldUndo.evaluate(b=>{b.disabled=false;b.click();});
   await check(1,1);
   assert.ok(JSON.stringify(await state())===JSON.stringify(saved));
  }
  const target=m.bookings.find(b=>b.date==='2025-01-01');
  const row=u('preview').locator('details').filter({hasText:'2025-01-01'});
  await row.locator('summary').tap();
  assert.ok((await row.locator('[data-unified-undo]').getAttribute('data-unified-undo'))===target.id);
  await row.locator('[data-unified-undo]').tap();
  await u('status').filter({hasText:'Kaufbuchung zurückgenommen'}).waitFor();
  const undone=await state(),after=undone.m;
  assert.equal(undone.revision,saved.revision+1);
  validateUnifiedBitcoinEconomics(after);
  for(const k of ['positions','walletHistory','purchaseEvidence'])assert.ok(JSON.stringify(after[k])===JSON.stringify(m[k]),k);
  for(const k of ['bookings','externalCashFlows','journalEntries']){
   assert.ok(JSON.stringify(after[k].filter(r=>r.id!==target.id))===JSON.stringify(m[k].filter(r=>r.id!==target.id)),k);
  }
  assert.equal(after.bookings.length,1);assert.equal(after.externalCashFlows.length,1);
  const tomb=after.journalEntries.find(j=>j.id===target.id);
  assert.deepEqual([tomb.type,tomb.status,tomb.postings.map(x=>[x.role,x.amountBookEURExact,x.quantityDeltaExact])],
   ['uh02-undo','removed',[['documentation','0',null]]]);
  const audit=replayJournalQuantities(after,{includeCosts:true});
  assert.ok(audit.ok);
  assert.deepEqual(audit.costs.get('existing-lot').lots.map(l=>[l.quantityExact,l.costBasisExact]),[['2','120']]);
  const comparable=x=>[x.bookings,x.externalCashFlows,x.purchaseEvidence.receipts,x.purchaseEvidence.bitcoinLedger,
   x.journalEntries];
  const effect=JSON.stringify([comparable(m),comparable(after)]);
  reference??=effect;
  assert.ok(reference===effect,'wallet and embedded purchase / undo results differ');
  await again();
  assert.match(await u('preview').innerText(),/Wiederimport gesperrt/);
  assert.equal(await undo.count(),1);
  await submit(true);
  assert.ok(JSON.stringify(await state())===JSON.stringify(undone));
  await check(embedded?1:3,2);
  if(embedded){
   // Another storage client changes the revision after this review. A
   // stale reversal cannot touch the second purchase or its evidence.
   await again();
   const other=await p.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const store=new PortfolioStorage(),copy=await store.initialize();
    await store.save(copy);const revision=store.revision;store.close();return revision;
   });
   assert.equal(other,undone.revision+1);
   const concurrent=await state();
   await undo.locator('xpath=ancestor::details[1]/summary').tap();
   await undo.tap();
   await u('status').filter({hasText:/Nicht gespeichert.*anderen Tab/}).waitFor();
   assert.ok(JSON.stringify(await state())===JSON.stringify(concurrent));
   await check(1,3); // includes the other client's write
   await u('discard').tap();
   assert.equal(await el('#csvFile').evaluate(input=>input.files.length),0);
   assert.equal(await el('#csvAnalysisResults').innerText(),'');
   await el('#csvSource').selectOption('preview');
   await el('#csvSource').selectOption('ledger');
   assert.equal(await u('accept').count(),0);await check(1,3);
   discard=true;await el('#cancelDialog').tap();await el('#editDialog').waitFor({state:'hidden'});
   await p.reload();await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   assert.ok(JSON.stringify(await state())===JSON.stringify(concurrent));
   const restored=await p.evaluate(async m=>{
    const {backup,safeImport}=await import('/src/model.js');
    return safeImport(JSON.parse(backup(m,{includeHistory:true})));
   },after);
   validateUnifiedBitcoinEconomics(restored);
   assert.ok(JSON.stringify(comparable(restored))===JSON.stringify(comparable(after)));
  }
  assert.equal(errors,0);
  console.log('PASS',width,embedded?(direct?'Ledger first':'auto to Ledger'):'wallet maintenance','two purchases, one individual reversal, repeat blocked, source parity');
 }finally{await ctx.close();}
}
try{
 for(const width of [320,390]){
  for(const target of ['flatex-native','kraken-api'])await run(width,true,true,target);
  await run(width,false);
  await run(width,true);
  await run(width,true,true);
 }
}finally{await browser.close();}
