import {checkAvaxPrincipalJournal} from './browser-avax-principal.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {openWalletEntry} from './browser-wallet-entry.mjs';
import {openApp,readAppState,importPasswordFile} from './flh04-backup-app.mjs';

import {checkSonicPrincipalJournal} from './browser-sonic-principal.mjs';
import {checkSpecialChainWalletPreview} from './card25-wallet-preview.mjs';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const address='0x'+'a'.repeat(40);
const sfc='0xfc00face00000000000000000000000000000000';
const password='Synthetic Sonic restore fixture';
const free='34.000000000000000001';
const bonded='12.000000000000000003';

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await {chromium,firefox,webkit}[engine].launch();
 try{
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.addInitScript(({address,sfc})=>{
   // Supply only the existing latest-state methods for the scanner.
   window.syntheticSonicCalls=[];
   const localFetch=window.fetch.bind(window);
   window.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input,location.href);
    if(url.origin===location.origin)return localFetch(input,init);
    if(url.href!=='https://rpc.soniclabs.com/'||init?.method!=='POST')throw TypeError('External calls disabled');
    const {method,params}=JSON.parse(init.body);
    window.syntheticSonicCalls.push({method,params});
    let atomic;
    if(method==='eth_getBalance'&&params[0]===address&&params[1]==='latest')atomic=34000000000000000001n;
    if(method==='eth_call'&&params[1]==='latest'){
     const {to,data}=params[0];
     if(data==='0xc7be95de'&&to.toLowerCase()===sfc)atomic=1n;
     if(data==='0xcfd47663'+address.slice(2).padStart(64,'0')+'1'.padStart(64,'0')&&to.toLowerCase()===sfc)
      atomic=12000000000000000003n;
     if(data==='0x70a08231'+address.slice(2).padStart(64,'0'))atomic=0n;
    }
    if(atomic===undefined)throw Error('Unexpected synthetic Sonic RPC read: '+method);
    return new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:'0x'+atomic.toString(16)}),
     {headers:{'content-type':'application/json'}});
   };
  },{address,sfc});
  const page=await openApp(context,base);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.locator('#sidebarNav [data-page=positions]').click();
  await openWalletEntry(page);
  await page.locator('#scanNetwork').selectOption('146');
  await page.locator('#scanAddress').fill(address);
  await page.locator('#scanWalletButton').click();
  await page.locator('#scanWalletStatus').filter({hasText:'offene Auszahlungsanträge'}).waitFor();
  assert.deepEqual(await page.locator('.wallet-scan-info strong').allTextContents(),['Sonic','Sonic delegiert · Validator 1']);
  assert.equal(await page.locator('#scanWalletHistory').isHidden(),true);
  const calls=await page.evaluate(()=>window.syntheticSonicCalls);
  assert.deepEqual(calls.map(call=>call.method),['eth_getBalance',...Array(6).fill('eth_call')]);
  assert.ok(calls.every(call=>call.params.at(-1)==='latest'));
  await page.locator('#saveDialog').click();
  await page.locator('#editDialog').waitFor({state:'hidden'});
  const saved=JSON.parse((await readAppState(page)).portfolio.raw);
  assert.deepEqual(saved.positions.map(p=>[p.wallet.chain,p.wallet.address,p.wallet.decimals,p.quantityExact]),
   [['evm',address,18,free],['sonic-stake',address,18,bonded]]);
  assert.deepEqual(saved.bookings,[]);
  assert.deepEqual(saved.externalCashFlows,[]);
  assert.deepEqual(saved.walletHistory?.sessions??[],[]);
  async function verifyDetails(target){
   await target.locator('#sidebarNav [data-page=dashboard]').click();
   for(const [i,p] of saved.positions.entries()){
    const position=target.locator('#positionList [data-position-id="'+p.id+'"] .holding-expand');
    const provider=target.locator('details[data-provider-id]').filter({has:target.locator('.asset-jump[data-position-id="'+p.id+'"]')});
    if(!await provider.evaluate(node=>node.open))await provider.locator(':scope > summary').click();
    await target.locator('#providerOverview .asset-jump[data-position-id="'+p.id+'"]').click();
    const balance=position.locator('.position-detail-stat').filter({hasText:'Bestand'});
    assert.equal((await balance.innerText()).replace(/\s/g,''),'Bestand'+(i===0?free:bonded).replace('.',',')+'S');
    await target.goBack();await provider.waitFor();
   }
  }
  await verifyDetails(page);

  const envelope=await page.evaluate(async({password,saved})=>{
   const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');
   const {createCompleteBackup}=await import('/src/complete-backup.js');
   await configureBackupPassword(password,password);
   return encryptWithBackupPassword(JSON.stringify(createCompleteBackup(saved,null,saved.walletHistory??null)));
  },{password,saved});
  const restoredContext=await browser.newContext({serviceWorkers:'block'});
  const restored=await openApp(restoredContext,base);
  restored.on('pageerror',error=>errors.push(error.message));
  const rpcCalls=[];
  restored.on('request',request=>{if(new URL(request.url()).hostname==='rpc.soniclabs.com')rpcCalls.push(request.url());});
  await restoredContext.setOffline(true);
  await importPasswordFile(restored,{name:'synthetic-sonic.json',mimeType:'application/json',buffer:Buffer.from(envelope)},
   password,{replacement:'accept'});
  const recovered=JSON.parse((await readAppState(restored)).portfolio.raw);
  for(const key of ['positions','openingPositions','bookings','journalEntries','externalCashFlows','walletHistory'])
   assert.deepEqual(recovered[key],saved[key]);
  await verifyDetails(restored);
  assert.deepEqual(rpcCalls,[]);
  assert.deepEqual(errors,[]);
  console.log(engine+': Sonic Teilscan, 18 Dezimalstellen, Positionsdetail und verschlüsselter Offline-Restore PASS');
  await checkSpecialChainWalletPreview(browser,base);
  await checkAvaxPrincipalJournal(browser,base);
  console.log(engine+': AVAX P-Chain · Bestätigung, Quota, Neustart, Wiederimport und Undo PASS');
  await checkSonicPrincipalJournal(browser);
  console.log(engine+': Sonic Principal · Vorschau, CAS, Quota, Undo, Wiederimport und Neustart PASS');
  console.log(engine+': Karte 25 Wallet-Historie · AVAX C↔P, Sonic SFC, Dubletten, Lücken und Neustart PASS');
 }finally{await browser.close();}
}
