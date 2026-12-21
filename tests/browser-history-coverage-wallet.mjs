import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {openPositionFilters} from './browser-disclosures.mjs';

const base=process.env.UI_BASE||'http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true,executablePath:process.env.ETF_SOURCE_CHROMIUM});
try{
 for(const [width,chain] of [[360,'btc'],[1440,'sol']]){
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(20000);
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  const coverage=page.locator('#historyCoverage'),action=coverage.locator('[data-action="wallet-history"]');
  for(const scenario of ['absent','stale','multiple','ambiguous','wrong-provider','wrong-chain','pending']){
   await page.goto(new URL('tests/storage-origin.html',base).href);
   await page.evaluate(async({scenario,chain})=>{
    const {blankModel,createProvider,createPosition}=await import('/src/model.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const {captureOpenings}=await import('/src/transactions.js');
    const {checkpointHistory}=await import('/src/wallet-history-state.js');
    let m=blankModel();m.settings.autoRefresh=false;m.settings.solanaRpc='https://synthetic-rpc.test/history';
    m.providers.push(createProvider({id:'p',name:'Synthetic'}));
    m.positions.push(createPosition({id:'cash',name:'Cash',kind:'cash',providerId:'p',quantity:100,price:1},m));
    for(const network of scenario==='multiple'?['btc','sol']:[chain]){
     const wallet={enabled:true,chain:network,address:network==='btc'?'1'+'A'.repeat(32):'B'.repeat(32)};
     const p=createPosition({id:network,name:'Synthetic '+network,kind:'crypto',providerId:'p',quantity:1,price:50,wallet},m);
     m.positions.push(p);
     if(scenario==='absent')continue;
     const identity=JSON.stringify([p.wallet,m.settings.solanaRpc]);
     const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
     const scope=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
     const checkpoint={id:'wallet-history:'+p.id,walletKey:p.id,chain:network,
      provider:network==='btc'?'blockstream.info':new URL(m.settings.solanaRpc).hostname,
      filter:'all:',scope,updatedAt:'2026-11-06T12:00:00.000Z'};
     if(scenario==='stale')checkpoint.scope='0'.repeat(64);
     if(scenario==='wrong-provider')checkpoint.provider='other.test';
     if(scenario==='wrong-chain')checkpoint.chain=network==='btc'?'sol':'btc';
     m=checkpointHistory(m,checkpoint);
     if(scenario==='ambiguous')m=checkpointHistory(m,{...checkpoint,id:'wallet-history:other'});
    }
    captureOpenings(m);
    for(const o of m.openingPositions)o.asOf=o.positionId==='cash'?'2026-11-02':'2026-11-06';
    const store=new PortfolioStorage();await store.initialize();
    try{await store.save(m);}finally{store.close();}
   },{scenario,chain});
   await page.goto(new URL('?page=history#historyCoverage',base).href);
   await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   assert.equal(await action.count(),Number(scenario==='pending'),scenario+' '+await coverage.innerText());
   assert.equal(await coverage.locator('[data-history-holdings]').count(),Number(scenario!=='pending'));
  }
  const nav=name=>page.locator((width<=720?'#mobileNav':'#sidebarNav')+' [data-page="'+name+'"]').click();
  await nav('positions');await openPositionFilters(page);await page.locator('#positionSearch').fill('Cash');
  await nav('history');
  if(width<=720)await page.locator('#chartPeriods .period-more>summary').click();
  await page.locator('#chartPeriods [data-open-history-calendar]:visible,#historyCalendarDisclosure>summary:visible').click();
  for(const day of ['03','05'])await page.locator('[data-calendar-day="2026-11-'+day+'"]').click();
  if(!await coverage.evaluate(el=>el.open))await coverage.locator('summary').first().click();
  const snapshot=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return [await readPortfolioRecord(db),location.href,document.querySelector('#positionSearch').value,
    document.querySelector('#historyCalendarHint').textContent,document.querySelector('#historyCoverage').innerText];}
   finally{db.close();}
  });
  const before=await snapshot();
  assert.deepEqual(before.slice(2,4),['Cash','2026-11-03 – 2026-11-05']);
  assert.doesNotMatch(before[4],/A{32}|B{32}|synthetic-rpc|blockstream/);
  assert.equal(await action.isVisible(),true);
  assert.ok(await action.evaluate(el=>el.getBoundingClientRect().height>=44&&el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth+1));
  await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  for(const offline of [false,true]){
   await page.context().setOffline(offline);
   await action.click();
   const dialog=page.locator('#walletHistoryDialog[open]');
   assert.equal(await dialog.locator('[data-history="wallet"]').inputValue(),chain);
   assert.ok((await dialog.locator('[data-history="status"]').innerText()).includes(chain==='btc'?'blockstream.info':'synthetic-rpc.test'));
   assert.equal(await dialog.locator('[data-history="resume"]').isEnabled(),true);
   if(offline)await page.keyboard.press('Escape');
   else await dialog.locator('[data-history="close"]').click();
   await coverage.locator('[data-action="wallet-history"]:focus').waitFor();
   assert.deepEqual(await snapshot(),before);
   assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  }
  await page.close();
  console.log('Wallet coverage PASS',width,chain);
 }
}finally{await browser.close();}
