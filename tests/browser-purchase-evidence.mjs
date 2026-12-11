import {ledgerModel,ledgerEvidence} from './ledger-live-fixture.mjs';
import {previewUnifiedBitcoin,confirmUnifiedBitcoin} from '../src/unified-bitcoin.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {clickDisclosed} from './browser-disclosures.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.BASE_URL||'http://127.0.0.1:4173/';
for(const engine of (process.env.HISTORY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true,timeout:20000});
 try{
  const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:'block'}),page=await context.newPage();
  page.setDefaultTimeout(15000);page.on('pageerror',e=>console.error('PAGE',e.message));await page.goto(base+'tests/');
  await page.evaluate(async()=>{
   const {blankModel,createProvider,createPosition}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{validateHistorySession}=await import('/src/wallet-history-state.js');
   const m=blankModel();m.providers.push(createProvider({id:'provider',name:'Synthetic wallet',type:'wallet'}));
   m.positions.push(createPosition({id:'btc',providerId:'provider',name:'Synthetic BTC',kind:'crypto',coinId:'bitcoin',quantity:'0.0124',price:40000,wallet:{enabled:true,chain:'btc',address:'1BoatSLRHtKNngkdXEeobR76b53LETtpyT'}},m));
   const accountId=m.positions[0].accountId,at='2025-01-01T12:00:00.000Z';
   const event={network:'bitcoin',chainId:'mainnet',accountId,walletId:accountId,assetId:'bitcoin',contract:null,mint:null,decimals:8,txid:'a'.repeat(64),locator:{kind:'vout',index:'0',subindex:'0'},blockHeight:'10',blockHash:'b'.repeat(64),txIndex:null,timestamp:at,quantityBaseUnits:'1240000',type:'incoming',source:'synthetic',status:'confirmed',finality:'confirmed',observedAt:at,coverage:'verified',qualityCode:'synthetic'};
   m.walletHistory={schema:1,pending:[],sessions:[validateHistorySession({id:'wallet-history:btc',walletKey:'btc',chain:'btc',acceptedAt:at,events:[event],streams:[{network:'bitcoin',chainId:'mainnet',accountId,assetId:'bitcoin',contract:null,mint:null,decimals:8,throughBlock:'10',opening:{quantityBaseUnits:'0',beforeBlock:'0',source:'synthetic'},coverage:{status:'verified',fromBlock:'0',toBlock:'10',tipHash:'b'.repeat(64),source:'synthetic'}}],quotes:[],issues:[]})]};
   const store=new PortfolioStorage();await store.initialize();await store.save(m);
  });
  const read=()=>page.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');return await new PortfolioStorage().initialize();});
  const original=await read();
  await page.goto(base+'?page=positions');await clickDisclosed(page.locator('[data-action="wallet-history"][data-id="btc"]'));
  const d=page.locator('#walletHistoryDialog');await d.locator('[data-history="start"]').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('[data-history="start"]').disabled);
  const disclosure=d.locator('details').filter({has:page.locator('[data-evidence="file"]')});assert.equal(await disclosure.evaluate(e=>e.open),false);await disclosure.locator('summary').first().click();
  const tx='a'.repeat(64),csv='Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp,IBAN,From\nEUR,500.00,9.00,0.01250000,0.00010000,0.01240000,'+tx+',2025-01-01 12:00:00Z,PRIVATE-IBAN,<img src=x onerror=alert(1)>';
  await d.locator('[data-evidence="file"]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await d.locator('[data-evidence="save"]').waitFor({state:'visible'});assert.equal((await read()).purchaseEvidence,undefined);assert.ok(!(await d.innerText()).includes('PRIVATE-IBAN'));assert.equal(await d.locator('img').count(),0);
  const group=d.locator('[data-evidence="preview"] details').first();await group.locator('summary').click();await group.locator('[data-link]').click();
  await page.waitForFunction(()=>document.querySelector('[data-evidence="status"]').textContent.includes('Gespeichert'));
  const linked=await read();assert.equal(linked.purchaseEvidence.receipts.length,1);assert.equal(linked.purchaseEvidence.decisions.length,1);const {purchaseEvidence,...finance}=linked;assert.deepEqual(finance,original);
  for(const width of [320,390,430,768,1024,1440]){await page.setViewportSize({width,height:900});assert.equal(await d.evaluate(e=>e.scrollWidth>e.clientWidth+1),false,'dialog overflow '+width);}
  await page.addScriptTag({url:base+'node_modules/axe-core/axe.min.js'});assert.deepEqual(await page.evaluate(async()=> (await axe.run(document.getElementById('walletHistoryDialog'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>v.id)),[]);
  await d.locator('[data-history="close"]').click();await page.reload();await clickDisclosed(page.locator('[data-action="wallet-history"][data-id="btc"]'));await page.waitForFunction(()=>!document.querySelector('[data-history="start"]').disabled);
  await d.locator('details').filter({has:page.locator('[data-evidence="file"]')}).locator('summary').first().click();await d.locator('[data-evidence="preview"] details summary').first().click();await d.locator('[data-unlink]').click();await page.waitForFunction(()=>document.querySelector('[data-evidence="status"]').textContent.includes('Gespeichert'));assert.equal((await read()).purchaseEvidence.decisions.at(-1).action,'unlink');
  const restored=await page.evaluate(async()=>{const {backup,safeImport}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{createCompleteBackup,unpackCompleteBackup}=await import('/src/complete-backup.js'),{encryptBackup,decryptBackup}=await import('/src/crypto-backup.js');const m=await new PortfolioStorage().initialize(),full=createCompleteBackup(JSON.parse(backup(m)),null,m.walletHistory);return safeImport(unpackCompleteBackup(JSON.parse(await decryptBackup(JSON.parse(await encryptBackup(JSON.stringify(full),'synthetic-passphrase')),'synthetic-passphrase'))).data).purchaseEvidence;});assert.deepEqual(restored,(await read()).purchaseEvidence);
  await d.locator('[data-evidence="file"]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  const other=await context.newPage();await other.goto(base+'tests/');await other.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();m.providers[0].name='Synthetic other tab';await s.save(m);});assert.equal((await read()).providers[0].name,'Synthetic other tab');
  await d.locator('[data-evidence="save"]').click();await page.waitForFunction(()=>document.querySelector('[data-evidence="status"]').textContent.includes('Nicht gespeichert'));assert.equal((await read()).providers[0].name,'Synthetic other tab');await other.close();
  const saved=ledgerEvidence(ledgerModel()),input={receipts:saved.purchaseEvidence.receipts,operations:[]};
  const booked=confirmUnifiedBitcoin(saved,input,'wallet',{baseline:previewUnifiedBitcoin(saved,input,'wallet').baseline,confirmed:true,externalFunding:true});
  const id=booked.bookings[0].id;setArchivePresentation(booked,{bookingIds:[id]});
  await page.goto(base+'tests/');await page.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},booked);
  const record=()=>page.evaluate(async()=>{const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}});
  await page.setViewportSize({width:320,height:720});
  const prior=await record();await page.goto(base+'?page=positions');
  await clickDisclosed(page.locator('[data-action="wallet-history"][data-id="wallet"]'));
  await disclosure.locator('summary').first().click();await group.locator('summary').click();
  const links=group.getByRole('link',{name:/Kaufbuchung.*archiviert/});assert.equal(await links.count(),2);
  assert.ok(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await links.first().focus();await page.keyboard.press('Enter');
  await page.waitForFunction(id=>document.activeElement?.matches('.booking-meta > summary')&&document.activeElement.closest('[data-booking-id]').dataset.bookingId===id,id);
  assert.deepEqual(await record(),prior);
  const origin=page.locator('[data-booking-id="'+id+'"]'),returnButton=origin.getByRole('button',{name:'Gespeicherte Kaufbelege ansehen'});
  // A deep-linked archived row remains reachable despite a nonmatching list filter.
  await page.locator('#bookingSearch').fill('SYNTHETIC no matching row');
  await origin.locator('.booking-meta > summary').click();
  await returnButton.focus();await page.keyboard.press('Enter');
  await d.waitFor({state:'visible'});
  const focusedReceipt=d.locator('[data-purchase-receipt]:focus');
  await focusedReceipt.waitFor({state:'visible'});
  assert.equal(await focusedReceipt.count(),1);
  assert.equal(await focusedReceipt.getAttribute('data-purchase-receipt'),booked.purchaseEvidence.receipts[0].id);
  assert.equal(await group.evaluate(el=>el.open),true);
  assert.ok(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await record(),prior,'journal to stored receipt is read-only');
  await page.keyboard.press('Escape');await d.waitFor({state:'hidden'});
  assert.ok(await returnButton.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await record(),prior,'return keeps archived row, filters and stored bytes');
  await page.reload();await returnButton.waitFor();await returnButton.click();
  await focusedReceipt.waitFor({state:'visible'});
  assert.equal(await d.locator('[data-purchase-receipt]:focus').count(),1);
  assert.deepEqual(await record(),prior,'receipt remains reachable after reload');

  console.log('PURCHASE EVIDENCE '+engine+': preview/confirm/undo/reload, IDB, encrypted complete restore, six widths, axe, private-field/XSS exclusion, multitab PASS');
 }finally{await browser.close();}
}
