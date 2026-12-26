// Only synthetic local inputs. Fulfil static files in memory, deny other requests.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {twoFixture} from './flatex-two-fill-fixture.mjs';
import {bitpanda,depot,flatexCash} from './p0-multi-csv-fixture.mjs';
import {writeBookingCSV} from '../src/booking-csv.js';

const base='http://127.0.0.1:4173/';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const isin='IE00SYNTH001',start='1999-01-01',end='1999-01-03';
const buy={5:'1',7:'Ausführung ORDER Kauf '+isin+' 123',8:'A',9:'10'};
const other={...buy,7:'Ausführung ORDER Kauf '+isin+' 124',8:'B'};
const csv=(name,rows)=>({name,mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('depot',rows))});
const a=csv('a.csv',Array(500).fill(buy));
const issues=[];
const results=new Map();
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
const ready=p=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const transactions=p=>p.evaluate(()=>window.trace);
const economic=m=>({
 positions:m.positions.map(p=>[p.accountId,p.isin,p.quantityExact,p.costBasisExact]).sort(),
 bookings:m.bookings.map(b=>[b.importSource?.externalId,b.date,b.type,b.quantityExact,b.amountExactEUR,b.feeEUR,b.importSource?.sourceId]).sort(),
 journal:m.journalEntries.map(e=>[e.postings.map(({id,...posting})=>posting),e.evidenceIds]).sort(),
 bindings:m.csvSourceState?.bindings,links:m.csvSourceState?.links
});
async function scenario(width,entry,seeded=false,variant='normal'){
 const split=variant==='split';
 const b=csv('b.csv',[buy,split?{...buy,8:'B'}:other]);
 const ctx=await browser.newContext({viewport:{width,height:width===320?568:844},hasTouch:true,serviceWorkers:'block'});
 const requests=[];
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(url.origin!==new URL(base).origin||req.method()!=='GET'||! /^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)||!existsSync(path)){
   issues.push(['blocked',url.origin,path]);return route.abort();
  }
  requests.push(path);return route.fulfill({path});
 });
 await ctx.addInitScript(()=>{
  window.trace=[];
  const put=IDBObjectStore.prototype.put,txs=new Map();
  IDBObjectStore.prototype.put=function(value,key){
   if(this.name==='records'){
    if(!txs.has(this.transaction))txs.set(this.transaction,txs.size+1);
    window.trace.push([txs.get(this.transaction),key.split('/')[0]]);
    if(key==='portfolio'&&window.failOnce){window.failOnce=false;this.transaction.abort();throw new DOMException('Test voll','QuotaExceededError');}
   }
   return put.apply(this,arguments);
  };
 });
 const p=await ctx.newPage(),el=s=>p.locator(s);
 p.setDefaultTimeout(6000);
 const choosers=[];
 p.on('filechooser',f=>choosers.push(f));
 p.on('pageerror',err=>issues.push(err.message));
 p.on('download',()=>issues.push('unexpected download'));
 const focus=selector=>p.evaluate(s=>document.activeElement===document.querySelector(s)&&document.activeElement.getClientRects().length>0,selector);
 const closed=()=>el('#editDialog').waitFor({state:'hidden'});
 const fit=async()=>assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#dialogFields,#setupDialog:not([hidden])')].every(x=>x.scrollWidth<=x.clientWidth+1)));
 const pick=async(trigger,files)=>{
  const before=choosers.length;
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),el(trigger).tap()]);
  assert.equal(choosers.length,before+1);assert.equal(await chooser.element().getAttribute('id'),'csvFile');
  assert.equal(await el('dialog[open]').count(),1);assert.ok(await focus('#dialogTitle'));
  assert.equal(await el('#editDialog input[type=file]').count(),1);
  await chooser.setFiles(files);
 };
 const summary=async()=>{await el('[data-csv-summary]').filter({hasText:/Format erkannt · flatex/i}).waitFor();await fit();};
 async function check(files,expected,prices=start+' 10\n1999-01-02 11\n'+end+' 12'){
  if(files)await el('#csvFile').setInputFiles(files);
  await el('#depotPreview > summary').click();
  assert.equal(await el('#depotResult .chart-plot').count(),0);
  assert.match(await el('#depotPreview').innerText(),/Depot-CSV.*Konto-CSV ist optional.*Cash-Abgleich/s);
  assert.match(await el('#depotPreview').innerText(),/keine Exporte von Kraken oder Bitpanda/);
  assert.doesNotMatch(await el('#editDialog').innerText(),/config\.json/i);
  assert.equal(await el('#depotStart').evaluate(node=>node.form),null);
  const before=requests.length;
  await el('#depotCheck').click();assert.match(await el('#depotStatus').innerText(),/Stichtage/);
  await el('#depotStart').fill(start);await el('#depotEnd').fill(end);
  await el('[data-opening]').fill('1');await el('[data-closing]').fill('3');
  await el('[data-prices]').fill(prices);await el('#depotCheck').click();
  assert.match(await el('#depotStatus').innerText(),expected);
  assert.deepEqual(requests.slice(before),[]);
  await fit();
 }
 const source='#csvHistory',booking='#openCSVImport';
 try{
  await p.goto(base);await ready(p);
  if(seeded){
   await p.evaluate(async model=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();await s.initialize();await s.save(model);s.close();
   },twoFixture().model);
   await p.reload();await ready(p);
  }
  const before=await read(p);
  assert.equal(await el('#openDepotPreview,#depotConfig,#depotFiles').count(),0);
  const at=async name=>{
   if(name==='setup'){
    await el('#dashboardAddAsset').tap();assert.ok(await focus('#setupTitle'));await fit();
    await p.evaluate(()=>{window.host=document.querySelector('dialog[open]');window.host.addEventListener('close',()=>window.hostClosed=true);});
    await el('#setupManual summary').tap();await el('#setupType').selectOption('fixed');
    await el('#setupDialog [name=quantity]').fill('2000');await fit();
    const alt='#setupDialog [data-setup=csv]';
    p.once('dialog',d=>d.dismiss());await el(alt).tap();
    assert.equal(await el('#setupDialog [name=quantity]').inputValue(),'2000');assert.equal(choosers.length,0);
    p.once('dialog',d=>d.accept());return alt;
   }
   const target=name==='source'?'more':'bookings';
   await el('#mobileNav [data-page='+target+']:visible,#sidebarNav [data-page='+target+']:visible').tap();
   if(name==='source')await el('#sectionNav [data-section=moreSources]').click();
   return name==='source'?source:booking;
  };
  if(entry==='manual'){
   await el('#dashboardRestore').tap();
   const [backup]=await Promise.all([p.waitForEvent('filechooser'),el('#setupDialog [data-setup=local]').tap()]);
   assert.equal(await backup.element().getAttribute('id'),'backupFile');
   await closed();
   await el('#dashboardAddAsset').tap();await el('#setupManual summary').tap();
   await el('#setupType').selectOption('fixed');
   const action=k=>el('#setupDialog [data-setup='+k+']');
   await el('#setupDialog [name=date]').fill('2025-04-10');
   await el('#setupDialog [name=quantity]').fill('2000');
   await action('review').tap();await fit();await action('depot').tap();
   assert.match(await el('#setupDialog [role=alert]').innerText(),/bestätigen/);
   await action('back').tap();assert.equal(await el('#setupDialog [name=quantity]').inputValue(),'2000');
   await action('review').tap();await el('#setupDialog [name=approved]').check();
   assert.deepEqual(await read(p),before);assert.deepEqual(await transactions(p),[]);
   await action('depot').tap();await closed();
   await p.waitForFunction(()=>document.activeElement.id==='totalValue');
   const stored=await read(p),m=JSON.parse(stored.records.portfolio.raw);
   assert.deepEqual(await transactions(p),[[1,'portfolio']]);
   assert.equal(m.positions[0].quantityExact,'2000');assert.equal(m.openingPositions[0].setupObservation,true);
   assert.deepEqual(m.bookings,[]);assert.deepEqual(m.externalCashFlows,[]);
   await p.reload();await ready(p);assert.deepEqual((await read(p)).records,stored.records);
   assert.deepEqual(issues,[]);
   console.log('PASS',width,entry,'backup picker isolated, back, approval required, one observation, no order, reload');
   return;
  }
  const trigger=await at(entry);
  if(entry==='drop'){
   await el('#bookingsPage').evaluate((target,bytes)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)],'b.csv',{type:'text/csv'}));
    target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
   },Array.from(b.buffer));
   assert.equal(choosers.length,0);
  }else await pick(trigger,b);
  await summary();
  if(entry==='setup')assert.ok(await p.evaluate(()=>window.host===document.querySelector('dialog[open]')&&!window.hostClosed));
  if(entry==='source'&&seeded){
   await check(null,/3 Kalendertage/);
   await p.keyboard.press('Escape');await closed();
   await p.waitForFunction(()=>document.activeElement.id==='csvHistory');
   assert.deepEqual(await read(p),before);
   await pick(source,b);await summary();await p.goBack();await closed();
   await p.waitForFunction(()=>{
    const el=document.activeElement,r=el.getBoundingClientRect();
    return el.matches('#sectionNav [aria-current=page]')&&r.top>=0&&r.bottom<=innerHeight&&
     el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   });
   assert.equal(await el('#depotPreview').count(),0);
   assert.deepEqual(await read(p),before);
   await el('#sectionNav [data-section=moreSources]').click();
   await pick(source,b);await summary();
   assert.equal(await el('#depotResult .chart-plot').count(),0);
   await check([a],/500 Zeilen.*gestoppt.*Bestandsabweichung/);
   for(const files of [[a,b],[b,a],[a,b,b]]){
    await check(files,/3 Kalendertage/);
    assert.match(await el('#depotResult').innerText(),/36,00/);
    const plot=el('#depotResult .chart-plot');await plot.press('ArrowLeft');
    assert.ok(await plot.locator('.chart-tooltip').isVisible());
   }
   await check([b,csv('c.csv',[{...buy,9:'9'}])],/TA-Nr/);
   await check([b],/Kurs fehlt/,end+' 12');
   assert.equal(await el('#depotResult .chart-plot').count(),0);
   assert.ok(await el('#saveDialog').isEnabled());
   await el('#cancelDialog').click();await closed();
   assert.ok(await focus(source));assert.deepEqual(await read(p),before);
   await pick(source,b);await summary();await check(null,/3 Kalendertage/);
   await p.reload();await ready(p);assert.deepEqual(await read(p),before);
   await pick(source,b);await summary();
  }
  if(split){
   await check(null,/Teilfüllungen/);
   assert.equal(await el('#depotResult .chart-plot').count(),0);
   assert.ok(await el('#saveDialog').isEnabled());
  }else if(entry==='bookings'&&!seeded){
   await el('#cancelDialog').click();await closed();assert.ok(await focus(booking));
   await pick(booking,[depot,flatexCash]);await summary();
   assert.equal(await el('#depotPreview').count(),1);
   await el('#cancelDialog').click();await closed();assert.deepEqual(await read(p),before);
   await pick(booking,b);await summary();
  }
  assert.deepEqual(await read(p),before);assert.deepEqual(await transactions(p),[]);
  if(entry==='setup'&&width===320){
   await p.evaluate(()=>window.failOnce=true);await el('#saveDialog').click();await el('#dialogError').waitFor();
   assert.deepEqual(await read(p),before);
   assert.deepEqual(await transactions(p),[[1,'booking-undo'],[1,'portfolio']]);
   await p.evaluate(()=>window.trace=[]);
  }
  if(entry==='drop'&&width===390){
   const competitor=await ctx.newPage();await competitor.goto(base+'?page=bookings');await ready(competitor);
   const [chooser]=await Promise.all([competitor.waitForEvent('filechooser'),competitor.locator(booking).click()]);
   await chooser.setFiles(csv('first.csv',[buy]));
   await competitor.locator('#saveDialog:enabled').click();
   await competitor.locator('#editDialog').waitFor({state:'hidden'});
   const other=await read(p);assert.equal(JSON.parse(other.records.portfolio.raw).bookings.length,1);
   await competitor.close();await el('#saveDialog').tap();
   await el('#csvAnalysisStatus').filter({hasText:/anderen Tab/}).waitFor();
   assert.deepEqual(await read(p),other);assert.deepEqual(await transactions(p),[]);
   // The first fill is now a protected position. An incremental backfill is
   // not approved by this test. The old two-fill plan must be unreachable.
   assert.match(await el('[data-csv-summary]').innerText(),/0 Buchungen neu.*offene Prüfgruppe/);
   assert.ok(await el('#saveDialog').isHidden());
   await el('#cancelDialog').click();await closed();
   assert.deepEqual(await read(p),other);
   await p.reload();await ready(p);await el('#undoBookingAction').tap();
   await el('#undoBookingAction').waitFor({state:'hidden'});
   assert.equal(JSON.parse((await read(p)).records.portfolio.raw).bookings.length,0);
   assert.deepEqual(issues,[]);
   console.log('PASS',width,entry,'other tab committed one fill, stale plan blocked, winner undo intact');
   return;
  }
  if(variant==='conflict'){
   const competitor=await ctx.newPage();await competitor.goto(base);await ready(competitor);
   await competitor.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();const model=await s.initialize();
    await s.save(model);s.close();
   });
   await competitor.close();
   const other=await read(p);
   await el('#saveDialog').tap();
   await el('#csvAnalysisStatus').filter({hasText:/anderen Tab/}).waitFor();
   assert.deepEqual(await read(p),other);assert.deepEqual(await transactions(p),[]);
  }
  const initial=await read(p);
  if(entry==='setup'){
   // A second submit in the same turn cannot consume the approval twice.
   await el('#editorForm').evaluate(f=>{f.requestSubmit();f.requestSubmit();});
  }else await el('#saveDialog').tap();
  await closed();
  const saved=await read(p),r=saved.records.portfolio,m=JSON.parse(r.raw);
  assert.equal(r.revision,(initial.records.portfolio?.revision??0)+1);
  const writes=await transactions(p);assert.equal(new Set(writes.map(w=>w[0])).size,1);
  assert.deepEqual(writes.map(w=>w[1]).sort(),['booking-undo','portfolio']);
  assert.deepEqual(m.bookings.map(x=>[x.type,x.quantityExact,x.amountExactEUR]),[['buy','1','10'],['buy','1','10']]);
  assert.deepEqual(m.bookings.map(x=>x.importSource.externalId).sort(),['A','B']);
  const key=split?'split':seeded;
  const reference=results.get(key);if(reference)assert.deepEqual(economic(m),reference);else results.set(key,economic(m));
  const snapshot=saved.records['booking-undo/'+r.bookingUndo.entries[0].id];
  assert.ok(snapshot);
  const fromSource=entry==='source';
  await p.goto(base+(fromSource?'?page=more#moreSources':'?page=bookings'));await ready(p);
  await p.reload();await ready(p);
  const reloaded=await read(p);assert.deepEqual(reloaded.records,saved.records);
  await p.evaluate(()=>{
   const transaction=IDBDatabase.prototype.transaction;
   IDBDatabase.prototype.transaction=function(stores,mode){
    if(mode==='readwrite')window.trace.push(['readwrite',stores]);
    return transaction.apply(this,arguments);
   };
  });
  await pick(fromSource?source:booking,b);await summary();
  assert.match(await el('#csvAnalysisStatus').innerText(),/Alles bereits importiert · 0 Änderungen/);
  assert.match(await el('[data-csv-summary]').innerText(),/0 Buchungen neu · 2 bereits vorhanden/);
  assert.ok(await el('#saveDialog').isHidden()&&await el('#saveDialog').isDisabled());
  await check(null,split?/Teilfüllungen/:/3 Kalendertage/);
  if(split)assert.equal(await el('#depotResult .chart-plot').count(),0);
  else assert.match(await el('#depotResult').innerText(),/36,00/);
  await el('#editorForm').evaluate(f=>f.requestSubmit());
  assert.ok(await el('#saveDialog').isHidden()&&await el('#saveDialog').isDisabled());
  assert.equal(await el('dialog[open]').count(),1);
  assert.deepEqual(await read(p),reloaded);assert.deepEqual(await transactions(p),[]);
  await el('#cancelDialog').click();await closed();
  assert.deepEqual(await read(p),reloaded);assert.deepEqual(await transactions(p),[]);
  if(fromSource)await at('bookings');
  await el('#undoBookingAction').tap();await el('#undoBookingAction').waitFor({state:'hidden'});
  const undone=await read(p);assert.equal(undone.records.portfolio.revision,r.revision+1);
  assert.deepEqual(JSON.parse(undone.records.portfolio.raw),JSON.parse(snapshot.raw));
  if(!seeded&&!split&&entry==='bookings'){
   const exchange={name:'exchange.csv',mimeType:'text/csv',buffer:Buffer.from(writeBookingCSV(m))};
   await pick(booking,exchange);
   await el('#csvReview').filter({hasText:'2 Buchungen mit Referenzen'}).waitFor();
   assert.deepEqual(await read(p),undone);
   await el('#saveDialog').click();await closed();
   const exchanged=await read(p);assert.deepEqual(economic(JSON.parse(exchanged.records.portfolio.raw)),economic(m));
   await pick(booking,exchange);
   await el('#csvReview').filter({hasText:'0 Änderungen'}).waitFor();
   assert.ok(await el('#saveDialog').isHidden());await el('#cancelDialog').click();
   assert.deepEqual(await read(p),exchanged);
   console.log('PASS',width,'exchange auto-recognized, restored economics and repeat without write');
   await pick(booking,bitpanda);await el('#saveDialog:enabled').click();await closed();
   const reward=await read(p),priorWrites=await transactions(p);
   await pick(booking,bitpanda);await closed();
   assert.match(await el('#bookingImportResult').innerText(),/0 Änderungen/);
   assert.deepEqual(await read(p),reward);assert.deepEqual(await transactions(p),priorWrites);
   console.log('PASS',width,'Bitpanda duplicate closes without write');
  }
  assert.deepEqual(issues,[]);
  console.log('PASS',width,entry,variant,seeded?'existing':'empty','atomic revision',r.revision,'reload, 0 new, read-only AP1, undo',undone.records.portfolio.revision);
 }catch(err){
  console.error(width,entry,seeded,issues,p.url(),(await el('dialog[open]').allInnerTexts()).join(' ').slice(0,650),await transactions(p));throw err;
 }finally{await ctx.close();}
}
try{
 for(const width of [320,390,1280]){
  for(const entry of ['manual','drop','setup','bookings','source'])if(width!==1280)await scenario(width,entry);
  if(width===390)await scenario(width,'source',false,'conflict');
  if(width!==1280)for(const entry of ['bookings','source'])await scenario(width,entry,false,'split');
  for(const entry of ['bookings','source'])await scenario(width,entry,true);
 }
}finally{await browser.close();}
