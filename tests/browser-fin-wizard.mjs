// SETUP_BINARY=/usr/bin/chromium node tests/browser-fin-wizard.mjs
// Offline FIN-E2E01. Only the image transport is synthetic. No storage seed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchScreenshotBrowser,navigateOffline,csvOrigin as origin,selectLocalCSV} from './screenshot-browser.mjs';
import {decryptPasswordBackup} from '../src/backup-vault.js';
import service from '../src/screenshot-preview/service.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {portfolioExternalFlows,portfolioTwr,portfolioXirr} from '../src/performance.js';
import {amount,csv,isin} from './w07-fixture.mjs';
import {undoFromBookings} from './csv-format-browser-fixture.mjs';

assert.equal(service,null);
const password='synthetic-wizard-backup';
const {cases}=JSON.parse(await readFile('tests/fixtures/screenshot-v1.json'));
const fixture=id=>structuredClone(cases.find(c=>c.id===id).response);
const picture={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(cases[0].request.png,'base64')};
const history={name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv())};
const browser=await launchScreenshotBrowser();

async function journey(width){
 const mobile=width===390,errors=[];
 async function fresh(synthetic){
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:mobile,isMobile:mobile&&browser.browserType().name()!=='firefox',
   locale:'de-AT',serviceWorkers:'block'});
  await context.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname.slice(1)||'index.html';
   if(u.origin===origin&&req.method()==='GET'&&!req.postData()&&!u.search){
    if(synthetic&&path==='src/screenshot-preview/service.js')
     return route.fulfill({contentType:'text/javascript',path:'tests/screenshot-synthetic.mjs'});
    if(/^(index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
     return route.fulfill({path});
   }
   errors.push(req.method()+' '+u.pathname);return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  await navigateOffline(page,origin+'/');await ready(page);
  return page;
 }
 const ready=page=>page.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
 let p=await fresh(true);
 const el=s=>p.locator(s),action=k=>el('#setupDialog [data-setup='+k+']');
 const press=b=>mobile?b.tap():b.click();
 const nav=key=>press(el('#mobileNav [data-page='+key+']:visible,#sidebarNav [data-page='+key+']:visible'));
 const closed=()=>el('#editDialog').waitFor({state:'hidden'});
 const read=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
  try{
   const r=await readPortfolioRecord(db);
   return r?{revision:r.revision,data:JSON.parse(r.raw)}:null;
  }finally{db.close();}
 });
 const choose=async(button,file)=>{
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),press(button)]);
  if(file===history)return selectLocalCSV(p,picker,file);
  await picker.setFiles(file);
 };
 async function images(answers,count){
  const before=await read();
  await press(el('#dashboardAddAsset'));
  const btn=name=>el('[data-screenshot-selection]').getByRole('button',{name,exact:true});
  await p.evaluate(answers=>{window.probe={answers,calls:[],replies:0};},answers);
  await choose(btn('Bilder auswählen'),answers.map(()=>picture));
  const send=btn('Mit OpenAI auslesen');
  await send.waitFor();assert.equal(await p.evaluate(()=>probe.calls.length),0);
  await press(send);
  await el('#setupComparison input').nth(count-1).waitFor();
  assert.equal(await p.evaluate(()=>probe.calls.length),answers.length);
  assert.equal(await el('#setupComparison input:checked').count(),count);
  await press(action('review'));
  const review=await el('#setupDialog').innerText();
  assert.ok(review.includes('Stand '+answers[0].rows[0].date));
  if(before)assert.match(review,/Datenversion 8/);
  await el('#setupDialog [name=approved]').check();
  assert.deepEqual(await read(),before);
  await press(action('depot'));await closed();
  const saved=await read();
  assert.equal(saved.revision,(before?.revision??0)+1);
  return saved.data;
 }
 async function importCSV(){
  const before=await read();
  await press(el('#dashboardAddAsset'));
  await choose(action('csv'),history);
  await el('#csvReviewHeading').waitFor();
  assert.match(await el('[data-csv-summary]').innerText(),/Flatex AT · 1 Buchung neu · 0 bereits vorhanden · 0 offene Prüfgruppen/);
  assert.deepEqual(await read(),before);
  await press(el('#saveDialog:enabled'));await closed();
  const saved=await read();assert.equal(saved.revision,before.revision+1);
  return saved.data;
 }
 async function display(etf,cash=20,tokens=2){
  // The incomplete case deliberately lacks a Ledger price.
  const value=etf*50+cash+(mobile?0:tokens*25);
  assert.equal(await el('#dashboardValueLabel').innerText(),mobile?'Bekannte Teilsumme':'Gesamtvermögen');
  assert.equal((await el('#totalValue').innerText()).replace(/\s/g,''),value+',00€');
  if(mobile)assert.match(await el('#totalHint').innerText(),/1 Position ohne Kurs/);
 }
 async function portable(expected,prior){
  await nav('more');await press(el('#sectionNav [data-section=moreData]'));
  await press(el('#backupPasswordSetup > summary'));
  for(const id of ['#backupPassword','#backupPasswordConfirm'])await el(id).fill(password);
  await press(el('#saveBackupPassword'));
  const [download]=await Promise.all([p.waitForEvent('download'),press(el('#exportEncryptedBackup'))]);
  const buffer=await readFile(await download.path()),envelope=JSON.parse(buffer);
  assert.equal(envelope.format,'foliolab-open-encrypted-v2');
  assert.doesNotMatch(buffer.toString(),/holdingObservations|Testfonds|synthetic-wizard-backup/);
  const backup=JSON.parse(await decryptPasswordBackup(envelope,password));
  assert.equal(backup.kind,'FolioLabCompleteBackup');
  // Portable data omits the empty legacy totals and includes the last undo.
  const {importUndo,...data}=backup.data;
  assert.equal(importUndo.operation.kind,'import');
  assert.equal(importUndo.operation.count,0);
  assert.deepEqual({snapshots:[],...data},expected);
  assert.equal(data.version,8);
  assert.deepEqual({snapshots:[],...importUndo.before},prior);
  await p.context().close();
  p=await fresh(false);
  assert.equal(await read(),null);
  await press(el('#dashboardRestore'));
  const prompts=[];
  const respond=d=>{prompts.push(d.type());return d.type()==='prompt'?d.accept(password):d.accept();};
  p.on('dialog',respond);
  await choose(action('local'),{name:download.suggestedFilename(),mimeType:'application/json',buffer});
  await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('wiederhergestellt'));
  p.off('dialog',respond);assert.deepEqual(prompts,['prompt','confirm']);
  assert.deepEqual((await read()).data,expected);
  await navigateOffline(p);await ready(p);
  assert.deepEqual((await read()).data,expected);
 }
 try{
  assert.equal(await read(),null);
  const a=fixture('mixed'),b=fixture('partial');
  a.rows=[a.rows[0],a.rows[4]];
  b.rows=[{...b.rows[1],currency:'EUR',quantity:amount('2'),price:mobile?null:amount('25')}];
  const opening=await images([a,b],3);
  assert.equal(opening.version,7);
  assert.deepEqual(opening.providers.map(x=>x.name),['Flatex','Klarna','Ledger']);
  assert.deepEqual(opening.accounts.map(x=>x.name),['Depot A','Flex A','Wallet A']);
  assert.deepEqual(opening.openingPositions.map(o=>[o.asOf,o.quantityExact,o.setupObservation]),
   ['10','20','2'].map(q=>['2025-01-31',q,true]));
  for(const key of ['bookings','journalEntries','externalCashFlows'])assert.deepEqual(opening[key],[]);
  await display(10);
  // One ordinary depot booking strictly AFTER setup. No retroactive reconstruction.
  await importCSV();
  await undoFromBookings(p);
  await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
  assert.deepEqual((await read()).data,opening);
  await nav('dashboard');
  const baseline=await importCSV();
  const {setupBaseVersion,...rest}=baseline;
  const [fund,cash,token]=baseline.positions;
  assert.deepEqual([baseline.version,setupBaseVersion,baseline.holdingObservations],[7,6,undefined]);
  assert.deepEqual(baseline.positions.map(x=>x.quantityExact),['12','20','2']);
  assert.deepEqual(baseline.bookings.map(b=>[b.type,b.date,b.positionId,b.quantityExact,b.amountExactEUR,
   b.importSource.externalId,b.reconciliationStatus]),[['buy','2025-02-10',fund.id,'2','5','W07-C','unresolved-clearing']]);
  assert.equal(baseline.journalEntries.length,1);
  assert.deepEqual(baseline.externalCashFlows,[]);
  const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
  const fifo=costs(baseline),observations=[];
  assert.deepEqual(fifo.get(fund.id).lots.map(l=>[l.date,l.quantityExact]),[['2025-01-31','10'],['2025-02-10','2']]);
  assert.equal(fifo.get(fund.id).costBasisExact,null);
  assert.deepEqual(portfolioExternalFlows(baseline),[]);
  await nav('dashboard');await display(12);
  let saved,prior;
  for(const [asOf,qty] of [['2025-02-28','13'],['2025-03-31','14'],['2025-04-30','15']]){
   const answer=fixture('newBalance'),answers=[answer],last=qty==='15';
   const expectRow=(pos,instrument,quantityExact)=>observations.push({asOf,instrument,quantityExact,
    providerId:pos.providerId,accountId:pos.accountId,positionId:pos.id});
   Object.assign(answer.rows[0],{date:asOf,quantity:amount(qty)});
   expectRow(fund,isin,qty);
   if(last){
    answer.rows.push({...a.rows[1],date:asOf,quantity:amount('21')});
    answers.push({...b,rows:[{...b.rows[0],date:asOf,quantity:amount('3')}]});
    expectRow(cash,'flex','21');expectRow(token,'["TEST","ethereum"]','3');
   }
   prior=saved;saved=await images(answers,last?3:1);
   assert.deepEqual(saved,{...rest,version:8,observationBaseVersion:6,holdingObservations:observations});
   assert.deepEqual(costs(saved),fifo);
   assert.deepEqual(portfolioExternalFlows(saved),[]);
   for(const metric of [portfolioTwr,portfolioXirr])assert.equal(metric(saved,'2025-01-31',asOf),null);
   await display(Number(qty),last?21:20,last?3:2);
  }
  await portable(saved,prior);await display(15,21,3);
  const before=await read();
  await press(el('#dashboardAddAsset'));
  await el('[data-screenshot-selection]').filter({hasText:'Manuelle Eingabe, CSV und Wiederherstellung bleiben verfügbar'}).waitFor();
  assert.equal(await el('[data-screenshot-selection] input[type=file]').count(),0);
  await choose(action('csv'),history);
  await el('[data-csv-summary]').filter({hasText:'0 Buchungen neu'}).waitFor();
  assert.match(await el('[data-csv-summary]').innerText(),/0 Buchungen neu · 1 bereits vorhanden/);
  assert.ok(await el('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);
  await press(el('#cancelDialog'));await closed();assert.deepEqual(await read(),before);
  await undoFromBookings(p);
  await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
  assert.deepEqual((await read()).data,prior);
  assert.deepEqual(errors,[]);
  console.log('PASS FIN wizard',browser.version(),width,mobile?'partial 771':'total 846',
   'setup, CSV + undo, 3 dates, FIFO + flows unchanged, v8, encrypted v2 fresh restore, reload, duplicate + undo');
 }catch(e){
  console.error(width,errors,(await el('dialog[open],#toast').allInnerTexts()).join(' ').slice(0,1200));throw e;
 }finally{await p.context().close();}
}
try{for(const width of [390,1280])await journey(width);}finally{await browser.close();}
