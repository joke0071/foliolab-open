import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {openWalletEntry} from './browser-wallet-entry.mjs';
import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import {address,contract,cutoff,expectedEvents,expectedDeltas,card26Provider as fixture,card26LedgerModel,ledgerXpub,
 addCard26EthereumPositions,ethereumLedgerCSV,ethereumLedgerRows} from './card26-wallet-fixture.mjs';
import {ledgerCSV} from './ledger-live-fixture.mjs';
import {replayWalletHistory} from '../src/wallet-history-core.js';

const card26Provider=options=>fixture({...options,protocol:true,nativeOut:true});
const base='http://127.0.0.1:4173/',origin=new URL(base).origin;
const password='Synthetic Card 26 restore only';
const seed=addCard26EthereumPositions(await card26LedgerModel());
seed.providers[0].type='wallet';
seed.settings.autoRefresh=false;
const read=page=>page.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();try{
  const record=await readPortfolioRecord(db);return {...record,model:JSON.parse(record.raw)};
 }finally{db.close();}
});
const checkpoint=page=>page.evaluate(async()=>{
 const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
 const storage=new PortfolioStorage();await storage.initialize();
 try{return await storage.readEthereumCheckpoint();}finally{storage.close();}
});
const replaceCheckpoint=(page,expected,next)=>page.evaluate(async({expected,next})=>{
 const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
 const storage=new PortfolioStorage();await storage.initialize();
 try{await storage.replaceEthereumCheckpoint(storage.revision,expected,next);}finally{storage.close();}
},{expected,next});
const ready=page=>page.locator('#portfolioStorageState').filter({hasText:'IndexedDB aktiv'}).waitFor({state:'attached'});
const file=(name,mimeType,buffer)=>({name,mimeType,buffer});
const stripTimes=({acceptedAt,events,...record})=>({...record,events:events.map(({observedAt,...facts})=>facts)});
const listing=events=>events.map(e=>[e.locator.kind,e.locator.index,e.quantityBaseUnits,e.contract,e.timestamp]);
function checkHistory(session){
 assert.deepEqual(listing(session.events),[...expectedEvents.slice(0,2),
  ['fee','0','-6',null,expectedEvents[1][4]],['subindex','0','-17',null,expectedEvents[1][4]],
  ...expectedEvents.slice(2),['withdrawal','81','2000000000',null,cutoff+'T00:00:00.000Z']]);
 assert.equal(session.events.at(-1).txid,null);
 assert.equal(new Set(session.events.map(e=>e.id)).size,8);
 const balances=replayWalletHistory(session).balances;
 assert.deepEqual(balances.map(b=>[b.contract,b.knownDeltaBaseUnits,b.quantityBaseUnits,b.coverage]),
  [[contract,expectedDeltas.token,null,'missing'],[null,'2000000186',null,'missing']]);
}

async function checkEthereumPreview(page,baseline,{conflict=false}={}){
 const {log,trace,native,withdrawal,outgoing}=ethereumLedgerRows;
 const hashOnly=row=>({...row,'Operation Hash':row['Operation Hash'].split(':')[2]});
 const csv=ethereumLedgerCSV([log,trace,native,withdrawal,outgoing,hashOnly(log),hashOnly(trace),{...log,'Account xpub':'foreign synthetic wallet'}]);
 await page.locator('#mobileNav [data-page="bookings"]').click();
 await openCSVFromBookings(page);await selectCSVFormat(page,'preview');
 await page.locator('#csvFile').setInputFiles(file('synthetic-ethereum.csv','text/csv',Buffer.from(csv)));
 const scopes=page.locator('[data-ledger-scope]');
 await scopes.nth(0).selectOption('w02-token');await scopes.nth(1).selectOption('w02-eth');await scopes.nth(2).selectOption('w02-token');
 const rows=await page.locator('#csvReview details').all();
 for(const row of rows)await row.locator('summary').press('Enter');
 assert.equal(rows.length,8);
 assert.match(await rows[0].innerText(),conflict?/Widersprüchliche Ethereum-Historie/:/Quellenüberschneidung belegt · ERC-20-Log 3/);
 assert.match(await rows[0].innerText(),/1\.234567890123456789012345/);
 assert.match(await rows[1].innerText(),conflict?/Widersprüchliche Ethereum-Historie/:/Quellenüberschneidung belegt · Interner ETH-Transfer · Blockscout-Index 2/);
 assert.match(await rows[2].innerText(),conflict?/Widersprüchliche Ethereum-Historie/:/Quellenüberschneidung belegt · Direkter ETH-Eingang/);
 assert.match(await rows[3].innerText(),conflict?/Widersprüchliche Ethereum-Historie/:/Quellenüberschneidung belegt · ETH-Protokollauszahlung · Index 81/);
 assert.match(await rows[4].innerText(),conflict?/Widersprüchliche Ethereum-Historie/:/Quellenüberschneidung belegt · Direkter ETH-Ausgang und eigene Gebühr/);
 if(!conflict)assert.match(await rows[4].innerText(),/0\.000000000000000006 ETH · eigener Gebührenabzug separat belegt/);
 if(conflict)for(const row of rows.slice(0,5))assert.doesNotMatch(await row.innerText(),/Quellenüberschneidung belegt/);
 for(const row of rows.slice(5)){
  assert.match(await row.innerText(),/ungeklärt/);assert.doesNotMatch(await row.innerText(),/Quellenüberschneidung belegt/);
 }
 assert.ok(await page.locator('#saveDialog').isDisabled());
 assert.deepEqual(await read(page),baseline);
 await page.locator('#cancelDialog').press('Enter');await page.locator('#editDialog').waitFor({state:'hidden'});
 assert.deepEqual(await read(page),baseline);
}

for(const name of (process.env.HISTORY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[name]).launch({headless:true});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:900},timezoneId:'America/Los_Angeles'});
 const errors=[];
 async function newPage(){
  const tab=await context.newPage();
  tab.on('pageerror',error=>errors.push(error.message));
  tab.on('dialog',dialog=>dialog.accept());
  return tab;
 }
 let page=await newPage();
 let provider=card26Provider(),hold=null;
 const hosts=['eth.blockscout.com','ethereum-rpc.publicnode.com'];
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET, POST, OPTIONS'};
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin)return route.continue();
  if(!hosts.includes(url.hostname))return route.abort();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(hold&&url.pathname.endsWith('/token-transfers')&&url.searchParams.has('index')){
   await hold;
   return route.abort().catch(()=>{});
  }
  const response=await provider.fetcher(req.url(),{method:req.method(),body:req.postData()});
  return route.fulfill({status:response.status,headers,json:await response.json()});
 });
 const control=key=>page.locator('#walletHistoryDialog [data-history="'+key+'"]');
 async function openHistory(target=page){
  await openWalletEntry(target);
  const open=target.locator('#scanWalletHistory');
  assert.ok(await open.isHidden());
  await target.locator('#scanAddress').fill(address);
  assert.ok(await target.locator('#saveDialog').isDisabled());
  await open.click();
  await target.locator('#walletHistoryDialog').waitFor();
 }
 const status=text=>control('status').filter({hasText:text}).waitFor();
 const start=()=>control('start').click();
 const resume=()=>control('resume').click();
 const pause=()=>status('Das Abrufbudget für diesen Schritt ist erreicht.');
 const accept=async()=>{
  await control('accept').waitFor();await control('accept').evaluate(button=>{button.click();button.click();});
  await status(/Historie dauerhaft gespeichert|Nicht gespeichert/).catch(async error=>{
   throw Error('Historienübernahme: '+await control('status').innerText(),{cause:error});
  });
  assert.match(await control('status').innerText(),/Historie dauerhaft gespeichert/);
 };
 const blocked=async before=>{
  assert.equal(await control('accept').isHidden(),true);
  assert.deepEqual(await read(page),before);
 };
 async function restartTab(){
  await page.close();page=await newPage();
  await page.goto(base+'?page=positions');await ready(page);
  await openHistory();await control('wallet').selectOption('w02-token');
 }
 try{
  await page.goto(base+'tests/storage-origin.html');
  await page.evaluate(async m=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
  },seed);
  await page.goto(base+'?page=positions');await ready(page);
  const before=await read(page);
  await openHistory();
  assert.deepEqual(await control('wallet').locator('option').evaluateAll(options=>options.map(o=>o.value)),['w02-eth','w02-token']);
  await control('wallet').selectOption('w02-token');
  await control('one-page').check();await start();await pause();await blocked(before);
  assert.deepEqual(provider.calls.filter(x=>x==='transactions'||x.startsWith('token-transfers')),['transactions']);
  const saved=await checkpoint(page);
  assert.ok(saved);
  // A competing tab cannot replace the checkpoint with a stale expectation.
  const competingTab=await newPage();
  try{
   await competingTab.goto(base+'tests/storage-origin.html');
   await assert.rejects(replaceCheckpoint(competingTab,null,'competing checkpoint'),/checkpoint-replaced/);
   assert.equal(await checkpoint(competingTab),saved);
  }finally{await competingTab.close();}
  for(const value of [address,contract,'w02-token','next_page_params','block_number','items','receipt','private'])
   assert.ok(!saved.includes(value));
  await restartTab();await status('Vorheriger Abruf kann nach erneuter Quellenprüfung fortgesetzt werden.');
  await blocked(before);
  assert.deepEqual(provider.calls.filter(x=>x==='transactions'||x.startsWith('token-transfers')),['transactions']);
  provider=card26Provider({advance:true});
  await control('one-page').check();
  await control('resume').evaluate(button=>{button.click();button.click();});await pause();await blocked(before);
  assert.ok(!provider.calls.includes('token-transfers:next'),'first token page is a real nonterminal page');
  await resume();await pause();await blocked(before);
  assert.ok(provider.calls.includes('token-transfers:next'));
  assert.ok(!provider.calls.includes('internal-transactions'));
  await resume();await status('Vorschau bereit');assert.equal(await control('accept').isVisible(),true);
  assert.deepEqual(await read(page),before);
  await restartTab();await status('Vorheriger Abruf kann nach erneuter Quellenprüfung fortgesetzt werden.');
  await blocked(before);
  await resume();await status('Vorschau bereit');
  assert.deepEqual(await read(page),before);
  assert.match(await control('native-window').innerText(),/Block 8–11 · 2 Bewegungen und 2 eigene Gebühren .*12 Wei/);
  assert.match(await control('withdrawals').innerText(),/Block 8–11 · 1 für diese Adresse/);
  assert.match(await control('token-window').innerText(),/Block 0–11 .*2 Transfer-Logs stimmen mit 2 Bewegungen überein.*6 Wei/);
  assert.match(await control('range-check').innerText(),/Block 10–11 · Nettobewegungen stimmen überein/);
  await control('range-check').locator('summary').click();
  assert.match(await control('range-check').innerText(),/beobachtet 2000000186 · Ende 2000000186 · Differenz 0/);
  await control('view').selectOption('events');
  await control('records').getByText('Ereignisse (8)',{exact:true}).waitFor();
  assert.match(await control('records').innerText(),/1\.234567890123456789012345/);
  assert.equal(await control('records').getByRole('link',{name:/ETH-Protokollauszahlung #81/}).getAttribute('href'),'https://etherscan.io/block/11');
  await control('from').fill(cutoff);
  await control('records').getByText('Ereignisse (4)',{exact:true}).waitFor();
  assert.match(await control('records').innerText(),/-0\.234567890123456789012345/);
  assert.doesNotMatch(await control('records').innerText(),/1\.234567890123456789012345/);
  await control('from').fill('');await control('from').press('Tab');
  await control('records').getByText('Ereignisse (8)',{exact:true}).waitFor();await accept();
  const resumed=await read(page),session=resumed.model.walletHistory.sessions.find(s=>s.walletKey==='w02-token');
  checkHistory(session);
  assert.equal(resumed.revision,before.revision+1);
  for(const key of ['positions','bookings','journalEntries','openingPositions','externalCashFlows'])assert.deepEqual(resumed.model[key],before.model[key]);
  assert.deepEqual(resumed.model.walletHistory.pending,[]);
  assert.equal(await checkpoint(page),null);

  provider=card26Provider();
  await control('one-page').uncheck();await start();await status('Vorschau bereit');await accept();
  const tokenFull=await read(page),fullSession=tokenFull.model.walletHistory.sessions.find(s=>s.walletKey==='w02-token');
  assert.deepEqual(stripTimes(fullSession),stripTimes(session));
  assert.equal(tokenFull.revision,resumed.revision+1);

  await control('wallet').selectOption('w02-eth');await start();await status('Vorschau bereit');await accept();
  const full=await read(page);
  assert.equal(full.revision,tokenFull.revision+1);
  await control('close').click();await checkEthereumPreview(page,full);
  await page.locator('#mobileNav [data-page="positions"]').click();await openHistory();await control('wallet').selectOption('w02-token');

  // During the scan only the temporary page checkpoint may change.
  assert.equal(await checkpoint(page),null);
  await page.evaluate(()=>{
   const writes=[],restore=[];
   for(const method of ['put','add','delete','clear']){
    const original=IDBObjectStore.prototype[method];
    restore.push(()=>{IDBObjectStore.prototype[method]=original;});
    IDBObjectStore.prototype[method]=function(...args){
     const key=args[method==='delete'?0:1];
     if(this.name==='records'&&key!=='ethereum-scanner-checkpoint')writes.push(method);
     return original.apply(this,args);
    };
   }
   window.restoreTraceObserver=()=>{for(const reset of restore)reset();return writes;};
  });
  provider=card26Provider({traceConflict:true});
  await start();await status('Widersprüchliche interne ETH-Ausführungen');
  await blocked(full);
  assert.equal(await checkpoint(page),null);
  assert.deepEqual(await page.evaluate(()=>window.restoreTraceObserver()),[]);

  provider=card26Provider({finalHeight:21});
  await start();await status('Vorschau bereit');
  assert.match(await control('eth-backfill').innerText(),/Block 12–15 .*abgeglichen/);
  assert.match(await control('eth-gap').innerText(),/Block 16–17 noch nicht lückenlos/);
  assert.match(await control('native-window').innerText(),/Block 18–21/);
  assert.deepEqual(await read(page),full);
  provider=card26Provider({omitDebit:true});
  await start();await status('ETH-Blockdaten und direkte Bewegungen oder Gebühren widersprechen sich.');
  await blocked(full);
  provider=card26Provider({hiddenSelf:true});
  await start();await status('ERC-20-Belege im Receipt und in der Transferliste widersprechen sich.');
  await blocked(full);
  assert.equal(await control('token-window').count(),0);
  // The omitted self-transfer is in block 10, outside the recent 13–140 query.
  provider=card26Provider({hiddenSelf:true,finalHeight:140});
  await start();await status('ERC-20-Belege im Receipt und in der Transferliste widersprechen sich.');
  await blocked(full);
  provider=card26Provider({omitOutgoing:true});
  await start();await status('ERC-20-Logs und Explorer-Ereignisse widersprechen sich.');
  await blocked(full);
  provider=card26Provider();
  await control('one-page').check();await start();await pause();
  await restartTab();await status('Vorheriger Abruf kann nach erneuter Quellenprüfung fortgesetzt werden.');
  provider=card26Provider({advance:true,latePage:true});
  await resume();await status('Die Explorer-Seite reicht über den gespeicherten finalisierten Blockstand hinaus.');
  await blocked(full);assert.ok(await control('resume').isDisabled());
  assert.equal(await checkpoint(page),null);
  assert.match(await control('status').innerText(),/0 neue Seiten.*Bitte neu abrufen/);

  provider=card26Provider();
  await control('one-page').check();await start();await pause();await resume();await pause();
  provider=card26Provider({expired:true});
  await resume();await status('Bitte neu abrufen.');await blocked(full);
  assert.ok(await control('resume').isDisabled());
  assert.equal(await checkpoint(page),null);

  provider=card26Provider();await start();await pause();await resume();await pause();
  provider=card26Provider({loop:true});
  await resume();await status('Der Explorer wiederholt denselben Seitenzeiger.');await blocked(full);
  assert.ok(await control('resume').isDisabled());

  provider=card26Provider();await start();await pause();await resume();await pause();
  provider=card26Provider({reorg:true});
  await resume();await status('Blockchain-Stand oder Quelldaten widersprüchlich.');await blocked(full);
  assert.ok(await control('resume').isDisabled());
  assert.equal(await control('output').innerText(),'');

  provider=card26Provider();await start();await pause();await resume();await pause();
  let release;
  hold=new Promise(done=>{release=done;});
  const requested=page.waitForRequest(request=>{
   const url=new URL(request.url());return url.pathname.endsWith('/token-transfers')&&url.searchParams.has('index');
  });
  await resume();
  try{await requested;await control('cancel').click();await status('Abgebrochen.');}
  finally{release();hold=null;}
  await blocked(full);
  assert.ok(await control('resume').isEnabled());
  await restartTab();await status('Vorheriger Abruf kann nach erneuter Quellenprüfung fortgesetzt werden.');
  await blocked(full);

  // A changed/corrupt record cannot be mistaken for a preview or make network requests.
  const abortedCheckpoint=await checkpoint(page);
  await replaceCheckpoint(page,abortedCheckpoint,abortedCheckpoint.slice(0,-3));
  const callsBeforeCorruption=provider.calls.length;
  await restartTab();await status('Der temporäre Abrufstand ist nicht mehr verwendbar.');
  await blocked(full);assert.ok(await control('resume').isDisabled());
  assert.equal(provider.calls.length,callsBeforeCorruption);
  await control('one-page').check();await start();await pause();
  await control('discard').click();await status('Vorschau verworfen.');
  assert.equal(await checkpoint(page),null);await blocked(full);
  await start();await pause();

  await control('close').click();
  await checkEthereumPreview(page,full,{conflict:true});
  await openCSVFromBookings(page);await selectCSVFormat(page,'preview');
  const ledger=ledgerCSV([{'Account xpub':ledgerXpub,'Operation Fees':'0'},{'Account xpub':'different synthetic wallet','Operation Fees':'0'}]);
  await page.locator('#csvFile').setInputFiles(file('synthetic-ledger.csv','text/csv',Buffer.from(ledger)));
  await page.locator('[data-ledger-scope]').first().selectOption('wallet');
  await page.locator('[data-ledger-scope]').last().selectOption('wallet');
  for(const row of await page.locator('#csvReview details summary').all())await row.press('Enter');
  assert.match(await page.locator('#csvReview').innerText(),/Quellenüberschneidung belegt · Bitcoin-Ausgang 0/);
  assert.match(await page.locator('#csvReview').innerText(),/Quellenkonflikt/);
  assert.ok(await page.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(page),full);
  await page.locator('#cancelDialog').press('Enter');
  await page.locator('#editDialog').waitFor({state:'hidden'});

  const encrypted=await page.evaluate(async password=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {backup}=await import('/src/model.js');
   const {createCompleteBackup}=await import('/src/complete-backup.js');
   const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');
   const store=new PortfolioStorage(),model=await store.initialize();store.close();
   await configureBackupPassword(password,password);
   return encryptWithBackupPassword(JSON.stringify(createCompleteBackup(JSON.parse(backup(model)),null,model.walletHistory)));
  },password);
  const fresh=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:900}});
  try{
   await fresh.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const restored=await fresh.newPage();
   restored.on('dialog',dialog=>dialog.accept(dialog.type()==='prompt'?password:undefined));
   await restored.goto(base+'?page=positions');await ready(restored);
   await restored.locator('#backupFile').setInputFiles(file('synthetic-backup.json','application/json',Buffer.from(encrypted)));
   await restored.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
   const afterRestore=await read(restored);
   assert.deepEqual(afterRestore.model.walletHistory,full.model.walletHistory);
   checkHistory(afterRestore.model.walletHistory.sessions.find(s=>s.walletKey==='w02-token'));
   await openHistory(restored);
   const restoredDialog=restored.locator('#walletHistoryDialog');
   await restoredDialog.locator('[data-history="wallet"]').selectOption('w02-token');
   await restoredDialog.getByText('Gespeicherte Historie',{exact:true}).waitFor();
   assert.ok(await restoredDialog.locator('[data-history="resume"]').isDisabled());
   await restoredDialog.locator('[data-history="close"]').click();
   await checkEthereumPreview(restored,afterRestore);
   // A saved scan must not be displayed as belonging to a changed wallet scope.
   const changedScope=JSON.parse(afterRestore.raw);
   changedScope.positions.find(p=>p.id==='w02-token').wallet.decimals=25;
   await restored.locator('#backupFile').setInputFiles(file('synthetic-changed-scope.json','application/json',Buffer.from(JSON.stringify(changedScope))));
   await restored.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
   const changedRecord=await read(restored);
   assert.deepEqual(changedRecord.model.walletHistory,afterRestore.model.walletHistory);
   await restored.locator('#mobileNav [data-page="positions"]').click();
   await openHistory(restored);
   await restoredDialog.locator('[data-history="wallet"]').selectOption('w02-token');
   await restoredDialog.getByText('Die gespeicherte Ethereum-Historie gehört zu einer anderen Wallet-Konfiguration. Historie neu abrufen und bestätigen.',{exact:true}).waitFor();
   await restoredDialog.locator('[data-history="view"]').selectOption('events');
   assert.equal(await restoredDialog.locator('[data-history="records"]').count(),0);
   assert.ok(await restoredDialog.locator('[data-history="accept"]').isHidden());
   assert.deepEqual(await read(restored),changedRecord);
  }finally{await fresh.close();}

  // Replace the portfolio through the restore entry while this tab retains the old checkpoint.
  const changedModel=JSON.parse(full.raw);
  changedModel.positions.find(p=>p.id==='w02-token').wallet.decimals=25;
  await page.locator('#mobileNav [data-page="positions"]').click();
  await page.locator('#backupFile').setInputFiles(file('different-token-scope.json','application/json',Buffer.from(JSON.stringify(changedModel))));
  await page.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
  const changed=await read(page);assert.equal(changed.model.positions.find(p=>p.id==='w02-token').wallet.decimals,25);
  await openHistory();await control('wallet').selectOption('w02-token');
  const callsBefore=provider.calls.length;
  await status('Wallet-Zuordnung des Abrufstands passt nicht mehr');await blocked(changed);
  assert.ok(await control('resume').isDisabled());
  assert.equal(provider.calls.length,callsBefore);
  await start();await pause();await blocked(changed);
  await control('close').click();
  const other=await newPage();
  try{
   await other.goto(base+'tests/storage-origin.html');
   await other.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const storage=new PortfolioStorage(),changed=await storage.initialize();
    changed.providers[0].name='Synthetic new revision';
    await storage.save(changed);storage.close();
   });
   const latest=await read(other);
   await restartTab();await status('Der Portfolio-Datenstand des Abrufs hat sich geändert.');
   await blocked(latest);assert.ok(await control('resume').isDisabled());
  }finally{await other.close();}
  // Restore the original synthetic scope before confirming consecutive windows.
  await control('close').click();
  await page.locator('#backupFile').setInputFiles(file('synthetic-windows.json','application/json',Buffer.from(full.raw)));
  await page.locator('#toast').filter({hasText:'Backup wiederhergestellt'}).waitFor();
  await openHistory();await control('wallet').selectOption('w02-eth');
  provider=card26Provider({finalHeight:21});
  await control('one-page').uncheck();await start();await status('Vorschau bereit');
  await control('eth-gap').waitFor();await accept();
  await page.reload();await ready(page);await openHistory();await control('wallet').selectOption('w02-eth');
  await control('eth-gap').waitFor();
  assert.match(await control('eth-gap').innerText(),/Block 16–17 noch nicht lückenlos/);
  await control('one-page').uncheck();await start();await status('Vorschau bereit');
  assert.match(await control('eth-backfill').innerText(),/Block 16–17 .*abgeglichen/);
  assert.equal(await control('eth-gap').count(),0);
  await accept();
  const recovered=await read(page);
  for(const key of ['positions','bookings','journalEntries','openingPositions','externalCashFlows'])
   assert.deepEqual(recovered.model[key],full.model[key]);
  assert.equal(recovered.model.walletHistory.sessions.find(s=>s.walletKey==='w02-eth').events.length,8);

  assert.deepEqual(errors,[]);
  console.log('CARD 26 '+name+' '+browser.version()+': 4 one-page scanner steps and full fetch equal; 8 exact events including one protocol withdrawal, UTC/24 decimals, unknown balances; tab restarts, double clicks, abort, expiry, corruption, scope/revision/reorg/loop zero writes; Ledger BTC, ERC-20 log, direct ETH, withdrawal and internal ETH overlap/conflicts and encrypted UI restore PASS');
 }finally{await context.close();await browser.close();}
}
