import {blankModel,createProvider,createAccount} from '../src/model.js';
import {addCard26EthereumPositions,card26Provider} from './card26-wallet-fixture.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';import {chromium,firefox,webkit} from 'playwright';
for(const name of (process.env.HISTORY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[name]).launch({headless:true});
 try{
  const page=await legacyPage(browser);await page.goto('http://127.0.0.1:4173/tests/');
  const r=await page.evaluate(async()=>{
   const {fetchEthereumHistory}=await import('/src/ethereum-history.js');
   const {wallets,tokens,openings,provider,now}=await import('/tests/ethereum-history-fixtures.mjs');
   const {blankModel,backup}=await import('/src/model.js');
   const model=blankModel(),before=backup(model),storage=JSON.stringify(Object.entries(localStorage)),db=JSON.stringify(await indexedDB.databases());
   const opts={wallets,tokens,openings,observedAt:now,retryDelayMs:0};
   const cursor={index:4,block_number:10,transaction_index:142,include_zero_value:true};
   const p=provider({pages:true,cursors:{'internal-transactions':cursor}});
   const first=await fetchEthereumHistory({...opts,fetcher:p.fetcher,maxPages:4});
   const internalCursor=first.resume?.jobs.find(job=>job.kind==='internal-transactions')?.cursor;
   if(internalCursor?.include_zero_value!==true)throw Error('Blockscout cursor not retained');
   const result=await fetchEthereumHistory({...opts,fetcher:p.fetcher,resume:first.resume});
   const bad=await fetchEthereumHistory({...opts,fetcher:provider({reorg:true}).fetcher});
   const c=new AbortController();c.abort();const cancel=await fetchEthereumHistory({...opts,fetcher:p.fetcher,signal:c.signal});
   if(before!==backup(model)||storage!==JSON.stringify(Object.entries(localStorage))||db!==JSON.stringify(await indexedDB.databases()))throw Error('state changed');
   return JSON.parse(JSON.stringify({result,first:first.issues,bad:bad.coverage,cancel:cancel.issues}));
  });
  assert.deepEqual(r.first,['page-limit']);assert.equal(r.result.replay.balances.find(b=>b.contract).quantityBaseUnits,'7');
  assert.equal(r.result.replay.balances.find(b=>!b.contract).quantityBaseUnits,null);assert.equal(r.bad,'partial');assert.deepEqual(r.cancel,['aborted']);
  console.log('ETHEREUM HISTORY '+name+': receipt-backed ETH/ERC20, real cursor, safe resume, exact reconciliation, reorg/abort, unchanged portfolio/backup/storage PASS');
  await checkCursorDialog(browser);
  console.log('ETHEREUM CURSOR UI '+name+': ETH/ERC-20 restart, no automatic retry, accepted history retained, cancel/reload/resume, 320/390/1280 PASS');
 }finally{await browser.close();}
}

async function checkCursorDialog(browser){
 const base='http://127.0.0.1:4173/',page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
 const origin=new URL(base).origin,model=blankModel(),provider=card26Provider({protocol:true,nativeOut:true});
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'p',name:'Synthetic',type:'wallet'}));
 model.accounts.push(createAccount({id:'own',providerId:'p',name:'Wallet',type:'wallet'},model));
 let invalid=null;
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===origin)return route.continue();
  if(!['eth.blockscout.com','ethereum-rpc.publicnode.com'].includes(url.hostname))return route.abort();
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET, POST, OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const response=await provider.fetcher(request.url(),{method:request.method(),body:request.postData()});
  const json=await response.json();
  if(invalid&&url.pathname.endsWith('/'+invalid))json.next_page_params={index:1,unsupported:'UNTRUSTED_CURSOR'};
  return route.fulfill({status:response.status,headers,json});
 });
 await page.clock.install();
 await page.goto(base+'tests/storage-origin.html');
 await page.evaluate(async seed=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const storage=new PortfolioStorage();await storage.initialize();await storage.save(seed);storage.close();
 },addCard26EthereumPositions(model));
 const saved=()=>page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const dialog=page.locator('#walletHistoryDialog'),control=key=>dialog.locator('[data-history="'+key+'"]');
 const status=text=>control('status').filter({hasText:text}).waitFor();
 const open=()=>clickDisclosed(page.locator('[data-action="wallet-history"][data-id="w02-token"]'));
 const reopen=async message=>{
  await page.reload();await open();await status(message);
  // Checkpoint lookup and rendering of the stored session finish independently.
  await control('output').getByRole('heading',{name:'Gespeicherte Historie'}).waitFor();
 };
 await page.goto(base+'?page=positions');await open();
 await control('start').click();await status('Vorschau bereit');await control('accept').click();
 await status('Historie dauerhaft gespeichert');
 const before=await saved();
 assert.ok(JSON.parse(before.raw).walletHistory.sessions[0].events.length);
 for(const [endpoint,section,pages] of [['transactions','Transaktionen',0],['token-transfers','ERC-20',1]]){
  invalid=endpoint;
  const first=provider.calls.length;
  await control('start').click();await status('Bitte neu abrufen.');
  const count=provider.calls.length;
  assert.equal(await control('status').innerText(),'Quelle: Blockscout · '+section+' · '+pages+' neue Seiten. Der Explorer hat einen nicht unterstützten Seitenzeiger geliefert. Bitte neu abrufen.');
  assert.equal(await control('start').innerText(),'Neu abrufen');
  assert.ok(await control('start').isEnabled());
  assert.ok(await control('resume').isDisabled());
  assert.ok(await control('accept').isHidden());
  assert.match(await control('output').innerText(),/Gespeicherte Historie/);
  for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:844});
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1),'cursor dialog '+width);
   for(const key of ['start','status'])assert.ok(await control(key).evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.width>0&&rect.left>=-1&&rect.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
   }),key+' overflow at '+width);
  }
  // Advance beyond the provider retry window without a real-time sleep.
  await page.clock.fastForward(6000);
  assert.equal(provider.calls.length,count,'no automatic retry after invalid cursor');
  assert.deepEqual(provider.calls.slice(first).filter(c=>c.startsWith(endpoint)),[endpoint]);
  assert.deepEqual(await saved(),before);
 }
 const failed=provider.calls.length;
 await reopen('Zum Starten Historie abrufen.');
 assert.equal(provider.calls.length,failed);
 assert.ok(await control('resume').isDisabled());
 assert.equal(await control('start').innerText(),'Neu abrufen');
 assert.deepEqual(await saved(),before);
 invalid=null;
 await control('one-page').check();await control('start').click();await status('Das Abrufbudget');
 // Cancel during the next page, after one verified page has been saved.
 let release;
 const hold=new Promise(resolve=>{release=resolve;});
 await page.route('**/token-transfers*',async route=>{await hold;await route.abort().catch(()=>{});},{times:1});
 try{
  await Promise.all([page.waitForRequest('**/token-transfers*'),control('resume').click()]);
  await control('cancel').click();await status('Abgebrochen.');
 }finally{release();}
 assert.ok(await control('resume').isEnabled());
 assert.ok(await control('accept').isHidden());
 assert.deepEqual(await saved(),before);
 const paused=provider.calls.length;
 await reopen('nach erneuter Quellenprüfung fortgesetzt');
 assert.equal(provider.calls.length,paused);
 assert.deepEqual(await saved(),before);
 assert.ok(await control('resume').isEnabled());
 await control('resume').click();await status('Vorschau bereit');
 assert.ok(await control('accept').isVisible());
 assert.deepEqual(await saved(),before,'preview alone must not replace accepted history');
}
