// Synthetic inputs and isolated profiles. Only static assets from this checkout.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {blankModel,createAccount,createPosition} from '../src/model.js';
import {fixture} from './flatex-net-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {bitpanda,csvFile} from './p0-multi-csv-fixture.mjs';
import {selectCSVFormat,undoFromBookings} from './csv-format-browser-fixture.mjs';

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
async function run(width,kind){
 const ctx=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(url.origin!==new URL(base).origin||req.method()!=='GET'||! /^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)||!existsSync(path)){
   errors.push(['blocked',path]);return route.abort();
  }
  return route.fulfill({path});
 });
 const p=await ctx.newPage(),el=s=>p.locator(s);
 p.setDefaultTimeout(7000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',async d=>{if(d.message()!=='Eingaben verwerfen? Nicht gespeicherte Änderungen gehen verloren.')errors.push(d.message());await d.accept();});
 const cash=kind==='cash',append=kind==='append',both=kind==='both',ambiguous=kind==='ambiguous';
 const sale='ORDER Verkauf IE00SYNTH001 200';
 const depot=csvFile('synthetic-depot.csv',nativeFlatexCSV('depot',[cash?{5:'-1',7:sale,9:'12'}:{5:'2',9:'10'}]));
 const account=csvFile('synthetic-cash.csv',nativeFlatexCSV('account',[cash?{4:sale,6:'11,75'}:{6:'-21,75'}]));
 const closed=()=>el('#editDialog').waitFor({state:'hidden'});
 const openDetails=async id=>{if(!await el(id).evaluate(e=>e.open))await el(id+' > summary').tap();};
 const open=async()=>{
  await p.goto(base+'?page=more#moreData');await ready(p);
  await openDetails('#dataImportTools');await el('#detailedCSVReview').tap();await selectCSVFormat(p,'flatex-native');
  await el('#csvFlatexDepot').setInputFiles(depot);
  if(!append&&!ambiguous)await el('#csvFlatexAccount').setInputFiles(account);
  await el('#flatexNativeBindings').waitFor();
  await p.evaluate(()=>{
   window.writes=[];
   const db=IDBDatabase.prototype,transaction=db.transaction,put=IDBObjectStore.prototype.put;
   db.transaction=function(names,mode){
    if(mode==='readwrite')window.writes.push('tx');
    return transaction.apply(this,arguments);
   };
   for(const method of ['delete','add','clear']){
    const original=IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method]=function(...args){
     if(this.name==='records')window.writes.push(method);
     return original.apply(this,args);
    };
   }
   IDBObjectStore.prototype.put=function(value,key){
    if(this.name==='records'){
     window.writes.push(key.split('/')[0]);
     if(key==='portfolio'&&window.quota){window.quota=false;throw new DOMException('Synthetic quota','QuotaExceededError');}
    }
    return put.apply(this,arguments);
   };
  });
 };
 const writes=()=>p.evaluate(()=>window.writes);
 const unchanged=async before=>{assert.deepEqual(await read(p),before);assert.deepEqual(await writes(),[]);};
 const propose=async type=>{
  const group='[data-csv-new-account='+type+']';
  await el(group+' input').fill('Test '+type);await el(group+' button').tap();
  await el('#flatexProposedAccounts').filter({hasText:'Test '+type}).waitFor();
  assert.ok(await el('#saveDialog').isDisabled());assert.equal(await el('dialog[open]').count(),1);
  assert.ok(await el('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 };
 const bind=async(i,id)=>{
  await openDetails('#flatexNativeBindings');
  await el('#flatexBindingAccount-'+i).selectOption(id);
  await el('#flatexBindingConfirm-'+i+':enabled').check();
  await el('#flatexBindingConfirm-'+i+':checked:enabled').waitFor();
 };
 const simulate=async()=>{
  await openDetails('#flatexNativeSimulation');
  await el('#flatexSimulationMode').selectOption(append||ambiguous?'append':'net');
  if(!append&&!ambiguous){
   await el('#flatexNetSelectAll').tap();await el('#flatexNetOpeningDate').fill('1999-01-01');
   await el('#flatexNetOpeningConfirmed').check();
  }
  await el('#flatexSimulationRun:enabled').tap();await el('#flatexSimulationResult').waitFor();
 };
 const approve=async before=>{
  await el('#flatexNativeBackup').waitFor();
  assert.ok(await el('#saveDialog').isDisabled());
  const [dl]=await Promise.all([p.waitForEvent('download'),el('#flatexNativeBackup').tap()]);
  const backup=JSON.parse(readFileSync(await dl.path(),'utf8'));await dl.delete();
  assert.deepEqual(backup.accounts,before.accounts);assert.deepEqual(backup.positions,before.positions);
  await el('#flatexNativeAccept:enabled').check();await el('#saveDialog:enabled').waitFor();
 };
 try{
  await p.goto(base+'?page=bookings');await ready(p);
  const seed=both||append?blankModel():fixture().model;
  if(cash||ambiguous){
   seed.accounts.pop();seed.positions.pop();
   if(cash)seed.positions=[createPosition({id:'etf',providerId:'p',accountId:'d',name:'ETF',kind:'etf',isin:'IE00SYNTH001',quantity:2,price:10},seed)];
   else seed.accounts.push(createAccount({id:'d2',providerId:'p',type:'securities',name:'Depot 2'},seed));
  }else if(!both&&!append){seed.accounts.shift();seed.positions.shift();}
  if(seed.accounts.length){
   if(!ambiguous)seed.openingPositions=seed.positions.map(x=>({positionId:x.id,quantityExact:x.quantityExact,costBasisExact:null,realizedPnLExact:null,source:'observed-opening',asOf:'1999-01-01'}));
   await p.evaluate(async m=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
   },seed);
   await p.reload();await ready(p);
  }
  // Keep a real, independently undoable journal operation during the whole preview.
  await el('#openCSVImport').tap();await el('#csvFile').setInputFiles(bitpanda);
  await el('#saveDialog:enabled').tap();await closed();
  const original=await read(p);
  await open();
  const before=await read(p),prior=before.records.portfolio,old=JSON.parse(prior.raw);
  assert.deepEqual(before.records,original.records);assert.equal(prior.bookingUndo.entries.length,1);
  if(both){
   await propose('depot');await propose('account');await unchanged(before);
   await simulate();assert.match(await el('#flatexSimulationResult').innerText(),/nicht genügend Guthaben/);
   assert.ok(await el('#saveDialog').isDisabled());await unchanged(before);
   await el('#csvFlatexAccount').setInputFiles([]);await el('[data-csv-create-flatex=depot]').waitFor();
   assert.equal(await el('#flatexProposedAccounts').count(),0);await unchanged(before);
   await propose('depot');await el('#csvSource').selectOption('preview');
   assert.equal(await el('#flatexProposedAccounts').count(),0);await unchanged(before);
   await el('#cancelDialog').tap();await closed();await unchanged(before);
   await open();await propose('account');await propose('depot');await p.keyboard.press('Escape');await closed();
   await unchanged(before);await undoFromBookings(p);
   await el('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
   assert.equal(JSON.parse((await read(p)).records.portfolio.raw).bookings.length,0);return;
  }
  if(ambiguous){
   await openDetails('#flatexNativeBindings');
   assert.equal(await el('[data-csv-create-flatex]').count(),0);
   assert.equal(await el('#flatexBindingAccount-0').inputValue(),'');
   assert.ok(await el('#flatexBindingConfirm-0').isDisabled());
   await bind(0,'d2');await simulate();assert.match(await el('#flatexSimulationResult').innerText(),/ISIN/);
   assert.ok(await el('#saveDialog').isDisabled());await unchanged(before);
   await bind(0,'d');
  }else{
   await propose(cash?'account':'depot');
   if(!append)await bind(cash?0:1,cash?'d':'c');
  }
  await simulate();await approve(old);await unchanged(before);
  if(kind==='race'){
   await p.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),save=PortfolioStorage.prototype.save;
    PortfolioStorage.prototype.save=function(...args){
     return new Promise((ok,no)=>{window.release=()=>save.apply(this,args).then(ok,no);});
    };
   });
   await el('#saveDialog').tap();await p.waitForFunction(()=>!!window.release);
   const other=await ctx.newPage();await other.goto(base);await ready(other);
   await other.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();
   });
   await other.close();const winner=await read(p);assert.equal(winner.records.portfolio.revision,prior.revision+1);
   await p.evaluate(()=>window.release());await el('#dialogError:not(.hidden)').waitFor();
   assert.deepEqual(await read(p),winner);assert.deepEqual(await writes(),['tx','tx','tx']);return;
  }
  if(append){
   await p.evaluate(()=>window.quota=true);await el('#saveDialog').tap();await el('#dialogError:not(.hidden)').waitFor();
   // After a failed commit reload() checks history and credentials in two further transactions, with no mutations.
   assert.deepEqual(await read(p),before);assert.deepEqual(await writes(),['tx','booking-undo','portfolio','tx','tx']);
   assert.ok(await el('#saveDialog').isDisabled());await p.evaluate(()=>window.writes=[]);
   await simulate();await approve(old);await unchanged(before);
  }
  await el('#editorForm').evaluate(f=>{f.requestSubmit();f.requestSubmit();});await closed();
  assert.deepEqual(await writes(),['tx','booking-undo','portfolio']);
  const saved=await read(p),rec=saved.records.portfolio,m=JSON.parse(rec.raw);
  assert.equal(rec.revision,prior.revision+1);assert.deepEqual(rec.bookingUndo.entries.slice(0,-1),prior.bookingUndo.entries);
  const key='booking-undo/'+prior.bookingUndo.entries[0].id;
  assert.deepEqual(saved.records[key],before.records[key]);
  assert.equal(m.accounts.length,old.accounts.length+Number(!ambiguous));
  assert.equal(m.providers.length,old.providers.length+Number(append));
  assert.equal(m.bookings.length,old.bookings.length+1);assert.equal(m.journalEntries.length,old.journalEntries.length+1);
  const b=m.bookings.find(x=>x.importSource?.sourceId.startsWith('flatex-native-'));
  const d=m.positions.find(x=>x.id===b.positionId),c=m.positions.find(x=>x.id===b.cashPositionId);
  assert.equal(d.quantityExact,cash?'1':'2');assert.equal(b.type,cash?'sell':'buy');
  assert.equal(b.feeEUR,null);assert.equal(b.taxEUR,null);
  if(!append&&!ambiguous){assert.equal(c.quantityExact,cash?'11.75':'78.25');assert.ok(b.netSettlement);}
  if(ambiguous||cash)assert.equal(d.accountId,'d');
  else assert.equal(m.accounts.find(a=>a.id===d.accountId).name,'Test depot');
  if(cash)assert.equal(m.accounts.find(a=>a.id===c.accountId).name,'Test account');
  await p.reload();await ready(p);await open();assert.deepEqual((await read(p)).records,saved.records);
  assert.equal(await el('[data-csv-create-flatex]').count(),0);
  await openDetails('#flatexNativeBindings');
  for(const [i,position] of [d,c].entries())if(position){
   assert.equal(await el('#flatexBindingAccount-'+i).inputValue(),position.accountId);
   assert.equal(await el('#flatexBindingConfirm-'+i).isChecked(),false);
   await el('#flatexBindingConfirm-'+i).check();
   await el('#flatexBindingConfirm-'+i+':checked:enabled').waitFor();
  }
  await simulate();assert.match(await el('#flatexSimulationResult').innerText(),/0 neue Buchungen · 1 bereits vorhanden/);
  assert.ok(await el('#saveDialog').isDisabled());assert.deepEqual(await writes(),[]);
  await el('#cancelDialog').tap();await closed();
  assert.deepEqual((await read(p)).records,saved.records);await undoFromBookings(p);
  await el('#toast').filter({hasText:'Buchungsänderung rückgängig gemacht.'}).waitFor();
  const undone=(await read(p)).records;
  assert.equal(undone.portfolio.raw,prior.raw);assert.equal(undone.portfolio.revision,prior.revision+2);
  assert.deepEqual(undone.portfolio.bookingUndo.entries,prior.bookingUndo.entries);assert.deepEqual(undone[key],before.records[key]);
 }catch(err){
  console.error(width,kind,errors,await el('#dialogError,#flatexSimulationResult,#csvReviewStatus').allTextContents(),await writes());throw err;
 }finally{await ctx.close();assert.deepEqual(errors,[]);}
}
try{
 for(const width of [320,390])for(const kind of ['both','append','depot','cash','ambiguous','race']){
  await run(width,kind);console.log('PASS',width,kind);
 }
}finally{await browser.close();}
