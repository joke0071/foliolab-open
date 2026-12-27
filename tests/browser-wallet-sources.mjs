import assert from 'node:assert/strict';
import {launchWalletBrowser} from './w05-browser.mjs';

const base='http://127.0.0.1:4173/';
const browser=await launchWalletBrowser(process.env.SETUP_BINARY);
const errors=[],unexpected=[];
async function mobile(){
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:850},hasTouch:true});
 p.setDefaultTimeout(7500);
 p.on('pageerror',err=>errors.push(err.message));
 await p.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  const more=req.isNavigationRequest()&&url.pathname==='/'&&url.search==='?page=more';
  if(url.origin!==new URL(base).origin||req.method()!=='GET'||url.pathname.startsWith('/api/')||url.search&&!more){
   unexpected.push(url.pathname);return route.abort();
  }
  return route.continue();
 });
 await p.goto(base);
 await p.locator('#dashboardAddAsset').waitFor();
 return p;
}
const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{return await readPortfolioRecord(db);}finally{db.close();}
});
async function staleClick(p,id){
 await p.locator('#walletSourceActions').evaluate((host,id)=>{
  const stale=document.createElement('button');
  stale.dataset.walletPosition=id;host.append(stale);stale.click();stale.remove();
 },id);
 assert.ok(await p.locator('#editDialog').isHidden());
}
try{
 // A setup observation has only the separate address editor.
 const setupPage=await mobile();
 await setupPage.locator('#dashboardAddAsset').tap();
 await setupPage.locator('#setupManual summary').tap();
 await setupPage.locator('#setupType').selectOption('crypto');
 const setup=setupPage.locator('#setupDialog');
 for(const [key,value] of Object.entries({date:'2025-04-10',name:'Test Token',symbol:'SOL',network:'Solana',quantity:'0,25'}))
  await setup.locator('[name='+key+']').fill(value);
 await setup.locator('[data-setup=review]').tap();
 await setup.locator('[name=approved]').check();
 await setup.locator('[data-setup=sources]').tap();
 await setupPage.waitForURL(url=>url.hash==='#moreSources');
 const snapshot=await read(setupPage),opening=JSON.parse(snapshot.raw).openingPositions[0];
 assert.equal(snapshot.revision,1);assert.equal(opening.setupObservation,true);
 assert.equal(await setupPage.locator('#walletSources').count(),1);
 await setupPage.locator('#walletSources > summary').tap();
 await setupPage.locator('[data-local-wallet]').tap();
 await setupPage.locator('#localWalletAddress').waitFor();
 assert.equal(await setupPage.locator('#walletEnabled').count(),0);
 await setupPage.locator('#cancelDialog').tap();
 await staleClick(setupPage,opening.positionId);
 await setupPage.goBack();
 await setupPage.locator('#totalValue').waitFor();
 assert.deepEqual(await read(setupPage),snapshot);
 await setupPage.close();

 const p=await mobile(),el=s=>p.locator(s);
 await p.evaluate(async()=>{
  const {createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const store=new PortfolioStorage(),providerId='prov',accountId='konto';
  try{
   const m=await store.initialize();m.settings.autoRefresh='off';
   m.providers.push(createProvider({id:providerId,name:'Lokal',type:'wallet'}));
   m.accounts.push(createAccount({id:accountId,providerId,name:'Testkonto',type:'wallet'},m));
   for(const [id,symbol,network,coinId] of [
    ['unknown','SOL'],['target','SOL','Solana','solana'],['other','SOL','Testnetz'],
    ['dup1','ABC','Solana'],['dup2','ABC','Solana'],['bound','XYZ','Solana'],['opening','XYZ','Ethereum']
   ]){
    m.positions.push(createPosition({id,accountId,providerId,kind:'crypto',name:'Test',symbol,coinId,
     price:2,quantity:'0',notes:network?'Netzwerk: '+network:''},m));
    executeTransaction(m,{type:id==='opening'?'deliver_in':'buy',date:'2025-01-02',positionId:id,quantity:'2',
     unitPrice:2,fxRate:1,opening:id==='opening'?{boundary:'start'}:undefined});
   }
   m.holdingObservations=[{positionId:'bound',accountId,providerId,instrument:JSON.stringify(['XYZ','solana']),
    asOf:'2025-01-10',quantityExact:'3'}];
   await store.save(m);
  }finally{store.close();}
 });
 await p.reload();
 await el('#mobileNav [data-page="more"]').tap();await el('[data-section="moreSources"]').tap();
 await el('#walletSources > summary').tap();
 const before=await read(p),original=JSON.parse(before.raw);
 assert.equal(original.positions.find(x=>x.id==='target').managementSource,'transactions');
 assert.deepEqual(await el('[data-wallet-position]').evaluateAll(nodes=>nodes.map(n=>n.dataset.walletPosition)),['unknown','target','other']);
 const button=id=>el('[data-wallet-position="'+id+'"]');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.match(await button('target').innerText(),/SOL · Solana/);
 assert.match(await button('other').innerText(),/SOL · Testnetz/);
 for(const id of ['bound','opening','dup1'])await staleClick(p,id);
 const focused=locator=>locator.evaluate(el=>el===document.activeElement);
 const close=async(id,dirty=true)=>{
  if(dirty)p.once('dialog',d=>d.accept());
  await el('#cancelDialog').tap();await el('#editDialog').waitFor({state:'hidden'});
  await p.waitForFunction(id=>document.activeElement?.dataset.walletPosition===id,id);
  assert.ok(await focused(button(id)),id);
  assert.equal(new URL(p.url()).hash,'#moreSources');
 };
 const chain=el('#walletChain'),address=el('[name=walletAddress]'),save=el('#saveDialog');
 const synthetic='Z'.repeat(38);
 for(const id of ['unknown','other']){
  await button(id).tap();assert.ok(await focused(el('#walletEnabled')));
  await el('#walletEnabled').check();
  assert.equal(await chain.inputValue(),'');
  await address.fill(synthetic);await save.tap();
  await el('#dialogError:not(.hidden)').waitFor();
  await close(id);
 }
 await button('target').tap();await el('#walletEnabled').check();
 assert.equal(await chain.inputValue(),'sol');assert.equal(await address.inputValue(),'');
 await save.tap();await el('#dialogError:not(.hidden)').waitFor();
 assert.deepEqual(await read(p),before);
 await address.fill(synthetic);
 await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){
   if(this.name==='records'&&args[1]==='portfolio'){
    IDBObjectStore.prototype.put=put;
    throw new DOMException('synthetic quota','QuotaExceededError');
   }
   return put.apply(this,args);
  };
 });
 const oldButton=await button('target').elementHandle();
 await save.tap();await el('#dialogError').filter({hasText:'synthetic quota'}).waitFor();
 assert.ok(await focused(el('#dialogError')));
 assert.equal(await oldButton.evaluate(el=>el.isConnected),false);
 await close('target');assert.deepEqual(await read(p),before);
 await button('target').tap();await el('#walletEnabled').check();await address.fill(synthetic);
 await save.tap();await el('#editDialog').waitFor({state:'hidden'});
 await p.waitForFunction(()=>document.activeElement?.dataset.walletPosition==='target');
 const saved=await read(p),next=JSON.parse(saved.raw),target=next.positions.find(x=>x.id==='target');
 assert.equal(saved.revision,before.revision+1);
 assert.equal(target.wallet.chain,'sol');assert.equal(target.wallet.address,synthetic);
 assert.equal(target.managementSource,'wallet');assert.equal(target.quantityExact,'2');
 for(const key of ['providers','accounts','bookings','journalEntries','openingPositions','holdingObservations','externalCashFlows'])
  assert.deepEqual(next[key],original[key],key);
 assert.deepEqual(next.positions.map(x=>x.id),original.positions.map(x=>x.id));
 assert.deepEqual(next.positions.filter(x=>x.id!=='target'),original.positions.filter(x=>x.id!=='target'));
 await p.reload();
 await el('#walletSources > summary').waitFor();
 if(!await el('#walletSources').evaluate(el=>el.open))await el('#walletSources > summary').tap();
 await button('target').tap();
 assert.equal(await chain.inputValue(),'sol');assert.equal(await address.inputValue(),synthetic);
 await close('target',false);assert.deepEqual(await read(p),saved);
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('Wallet sources: separate snapshot dialog, stale clicks, journal bindings, identity, network, quota, focus, save and reload PASS');
}finally{await browser.close();}
