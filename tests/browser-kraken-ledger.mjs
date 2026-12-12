import {openCSVFromBookings,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import {waitForAppServiceWorker} from './browser-gate-deadline.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {nativeTradeLedger,nativeTradeTime,comparisonLedger,krakenTradesCSV,krakenCSV,krakenHeaders,krakenLedgerResponse,krakenTradesResponse} from './kraken-ledger-fixture.mjs';
import {ledgerModel} from './ledger-live-fixture.mjs';
const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',proxy=base.startsWith('https:')&&process.env.HTTPS_PROXY;
const report={base,scope:'Synthetic Kraken read-only CSV and recorded API previews',engines:[]};
mkdirSync('artifacts/gates/kraken-ledger',{recursive:true});
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:Boolean(proxy)});
 await ctx.addInitScript({content:readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')});
 const p=await ctx.newPage(),errors=[],external=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=()=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return {record:await readPortfolioRecord(db),prefs:Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)])};}finally{db.close();}});
 const open=async()=>{await p.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();await openCSVFromBookings(p);await selectCSVFormat(p,'preview');};
 const close=async(key='cancel')=>{if(key==='Escape')await p.keyboard.press('Escape');else await p.locator('#cancelDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});assert.equal(await p.evaluate(()=>document.activeElement.id),'detailedCSVReview');};
 const file=text=>({name:'synthetic-kraken.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
 const jsonFile=value=>({name:'synthetic-ledgers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
 const preview=()=>p.waitForFunction(()=>document.getElementById('csvReviewStatus')?.textContent.includes('Kraken Ledger:'));
 try{
  await p.goto(base);await ready();
  // Finish the first worker claim before seed/re-navigation. Otherwise a late
  // controller handoff can reload the second document during its baseline read.
  await waitForAppServiceWorker(p);await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  const seed=ledgerModel();seed.settings.autoRefresh=false;
  await p.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},seed);
  await p.goto(base);await ready();await waitForAppServiceWorker(p);const before=await read();
  ctx.on('request',r=>{const u=new URL(r.url());if(u.origin!==new URL(base).origin&&u.protocol!=='blob:')external.push(r.url());});
  await open();await p.locator('#csvFile').setInputFiles(file(krakenCSV([{wallet:'<img src=x onerror=alert(1)>',amount:'0.000000000000000001',feecurrency:'USD',fee:'2.5'},{asset:'EUR',amount:'-500',feecurrency:'EUR'},{type:'future',subtype:'unproved'}])));await preview();
  assert.ok(await p.locator('#saveDialog').isDisabled());assert.equal(await p.locator('#csvMap-date').count(),0);assert.equal(await p.locator('#csvReview .performance-details').count(),3);
  await p.locator('#csvReview .performance-details').first().locator('summary').first().click();
  const review=await p.locator('#csvReview').innerText();assert.match(review,/2,5 USD|2.5 USD/);assert.match(review,/3 Zeile\(n\) dieser Gruppe/);assert.match(review,/0.000000000000000001/);assert.equal(await p.locator('#csvReview img').count(),0);
  for(const width of [320,390,430,768,1440]){
   await p.setViewportSize({width,height:900});await p.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.ok(await p.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   for(const id of ['cancelDialog','saveDialog'])assert.ok((await p.locator('#'+id).boundingBox()).height>=44);
   const target=await p.locator('#csvKrakenEconomic > details > summary').boundingBox();
   assert.ok(target.width>=44&&target.height>=44,`${engine} at ${width}px: Kraken disclosure ${target.width} × ${target.height}`);
   assert.deepEqual(await p.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(x=>({id:x.id,targets:x.nodes.map(n=>n.target)}))),[]);
   await p.screenshot({path:'artifacts/gates/kraken-ledger/'+engine+'-'+width+'.png'});
  }
  await p.setViewportSize({width:390,height:900});assert.deepEqual(await read(),before);
  await p.locator('#editorForm').evaluate(f=>f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await p.locator('#dialogError:not(.hidden)').waitFor();assert.match(await p.locator('#dialogError').innerText(),/Kraken Ledger bleibt/);assert.ok(await p.locator('#saveDialog').isDisabled());assert.deepEqual(await read(),before);await close('Escape');
  await open();assert.equal(await p.locator('#csvReview .performance-details').count(),0);await p.locator('#csvFile').setInputFiles(file(krakenCSV(Array.from({length:75},()=>({})))));await preview();assert.equal(await p.locator('#csvReview .performance-details').count(),50);await p.locator('#krakenShowMore').click();assert.equal(await p.locator('#csvReview .performance-details').count(),75);assert.equal(await p.locator('#krakenShowMore').count(),0);assert.ok(await p.locator('#csvReview .performance-details').nth(50).locator('summary').first().evaluate(e=>e===document.activeElement));
  await selectCSVFormat(p,'flatex');await p.waitForFunction(()=>document.getElementById('csvReview')?.textContent.includes('native Kraken-Vorschau'));assert.ok(await p.locator('#saveDialog').isDisabled());assert.equal(await p.locator('#csvMap-feeEUR').count(),0);
  await selectCSVFormat(p,'kraken');await preview();await p.locator('#csvFile').setInputFiles([file(krakenCSV()),{name:'synthetic-generic.csv',mimeType:'text/csv',buffer:Buffer.from('date,type,quantity\n1999-01-01,buy,1')}]);await p.locator('#csvAnalysisStatus').filter({hasText:'2 von 2 Dateien erkannt'}).waitFor();assert.equal(await p.locator('#csvAnalysisResults [data-csv-profile=kraken][data-csv-rows="1"]').count(),1);assert.equal(await p.locator('#csvAnalysisResults [data-csv-profile=generic][data-csv-rows="1"]').count(),1);assert.ok(await p.locator('#saveDialog').isDisabled());assert.deepEqual(await read(),before);
  await p.locator('#csvFile').setInputFiles(file(krakenCSV([{}],krakenHeaders.filter(h=>h!=='feecurrency'))));await p.waitForFunction(()=>document.getElementById('csvReview')?.textContent.includes('16-Spalten'));assert.ok(await p.locator('#saveDialog').isDisabled());await close();assert.deepEqual(await read(),before);
  await open();
  await selectCSVFormat(p,'kraken-api');
  const apiPreview=()=>p.locator('#csvReviewStatus').filter({hasText:'Kraken Ledger API:'}).waitFor({state:'attached'});
  const entries=[['L-SYNTHETIC-1',{refid:'<img src=x onerror=alert(1)>',type:'withdrawal',amount:'-12',fee:'0.15'}]];
  const first=krakenLedgerResponse(entries,{count:null,cursor:{next:'cursor1'}});
  const final=krakenLedgerResponse(entries,{count:null});
  const pages=[{cursor:null,response:first},{cursor:'cursor1',response:final}];
  await p.locator('#csvFile').setInputFiles(jsonFile(first));await apiPreview();
  assert.match(await p.locator('#csvReview').innerText(),/Eine Folgeseite fehlt/);
  await p.locator('#csvFile').setInputFiles(jsonFile(pages));await apiPreview();
  await p.locator('#csvReview .performance-details').first().locator('summary').first().click();
  const apiReview=await p.locator('#csvReview').innerText();
  assert.match(apiReview,/Cursor-Kette endet/);
  assert.match(apiReview,/Saldoänderung \(Menge abzüglich Gebühr\): -12\.15 ZUSD · EUR-Gegenwert unbekannt/);
  assert.match(apiReview,/Identische txid-Wiederholung/);
  assert.equal(await p.locator('#csvReview img,#csvKrakenEconomic,#csvMap-feeEUR').count(),0);
  assert.ok(await p.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.deepEqual(await p.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(x=>x.id)),[]);
  assert.ok(await p.locator('#saveDialog').isDisabled());
  await p.locator('#editorForm').evaluate(f=>f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await p.locator('#dialogError:not(.hidden)').waitFor();assert.match(await p.locator('#dialogError').innerText(),/Kraken-API-Antworten bleiben/);
  assert.deepEqual(await read(),before);
  await p.locator('#csvFile').setInputFiles(jsonFile({error:['EGeneral:Invalid arguments']}));
  await p.locator('#csvReview').filter({hasText:'enthält API-Fehlermeldungen'}).waitFor();
  assert.equal(await p.locator('#csvKrakenDocument').count(),0);
  const comparison=p.locator('#csvKrakenTrades');
  const tradesFile=p.locator('#krakenApiTradesFile');
  const tradesPages=[
   {cursor:null,response:krakenTradesResponse([['T-FILL',{}],['T-NO-IDS',{ledgers:undefined}]],{count:0,cursor:{next:'trades-next'}})},
   {cursor:'trades-next',response:krakenTradesResponse([
    ['T-FILL',{}],['T-MISSING',{ledgers:['L-MISSING']}],['T-CONFLICT',{ledgers:['L-DIFFERENT-PARENT']}]
   ],{count:0})}
  ];
  const tradeLedger=krakenLedgerResponse([
   ...comparisonLedger,['L-DIFFERENT-PARENT',{refid:'T-UNRELATED',type:'trade'}]
  ]);
  await p.locator('#csvFile').setInputFiles(jsonFile(tradeLedger));await apiPreview();
  await tradesFile.setInputFiles(jsonFile(krakenTradesResponse([])));
  await comparison.getByText('Die geladenen TradesHistory-Seiten enthalten keine Fills.').waitFor();
  await tradesFile.setInputFiles(jsonFile(tradesPages));
  await comparison.getByText('T-FILL · XXBTZUSD · Exakt zugeordnet',{exact:true}).click();
  for(const status of ['Exakt zugeordnet','Nicht zuordenbar','Unvollständig','Widersprüchlich'])
   assert.equal(await comparison.locator('summary').filter({hasText:status}).count(),1);
  const matched=await comparison.locator('details[open]').innerText();
  assert.match(matched,/0\.00001 XXBT · L-BASE/);
  assert.match(matched,/Gebühr laut TradesHistory 0\.30010 ZUSD/);
  assert.match(matched,/2 Vorkommen dieser Fill-ID/);
  await p.locator('#csvKrakenDocument details').first().locator('summary').first().click();
  assert.match(await p.locator('#csvKrakenDocument details[open]').first().innerText(),/TradesHistory-Abgleich · Exakt zugeordnet/);
  assert.ok(await p.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.deepEqual(await p.evaluate(async()=>(await axe.run('#editDialog',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(x=>x.id)),[]);
  assert.deepEqual(await read(),before);
  assert.ok(await p.locator('#saveDialog').isDisabled());
  await tradesFile.setInputFiles(file(krakenTradesCSV([{}, {txid:'T-UNKNOWN',ledgers:''}])));
  await comparison.getByRole('heading',{name:'Trades-CSV-Abgleich'}).waitFor();
  await comparison.getByText('T-FILL · BTC/USD · Exakt zugeordnet',{exact:true}).click();
  assert.match(await comparison.locator('details[open]').innerText(),/Gebühr laut Trades-CSV 0\.30010 ZUSD/);
  await comparison.getByText('T-UNKNOWN · BTC/USD · Nicht zuordenbar',{exact:true}).waitFor();
  assert.ok(await p.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);
  await p.locator('#csvFile').setInputFiles(file(krakenCSV(nativeTradeLedger)));
  await tradesFile.setInputFiles(file(krakenTradesCSV([{time:nativeTradeTime}])));
  await comparison.getByText('T-FILL · BTC/USD · Exakt zugeordnet',{exact:true}).click();
  assert.match(await comparison.locator('details[open]').innerText(),/0\.00001 BTC · L-BASE/);
  assert.equal(await p.locator('#csvKrakenEconomic').count(),0);
  assert.ok(await p.locator('#saveDialog').isDisabled());
  await p.locator('#editorForm').evaluate(f=>f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await p.locator('#dialogError').filter({hasText:'CSV-Abgleich bleibt eine lokale Vorschau'}).waitFor();
  assert.deepEqual(await read(),before);
  const [nativeBase,nativeQuote]=nativeTradeLedger;
  const eurQuote={...nativeQuote,asset:'EUR',feecurrency:'EUR'};
  await p.locator('#csvFile').setInputFiles(file(krakenCSV([nativeBase,eurQuote])));
  await tradesFile.setInputFiles(file(krakenTradesCSV([{time:nativeTradeTime,pair:'BTC/EUR'}])));
  await comparison.getByText('T-FILL · BTC/EUR · Exakt zugeordnet',{exact:true}).click();
  assert.match(await comparison.locator('details[open]').innerText(),/Gebühr laut Trades-CSV 0\.30010 EUR/);
  await p.locator('#csvFile').setInputFiles(file(krakenCSV([nativeBase,{...eurQuote,wallet:'earn / liquid'}])));
  await comparison.getByText('T-FILL · BTC/EUR · Nicht zuordenbar',{exact:true}).waitFor();
  assert.ok(await p.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);

  const ethEuroLedger=krakenLedgerResponse([
   ['L-BASE',{...comparisonLedger[0][1],asset:'XETH',amount:'-0.02',fee:'0'}],
   ['L-QUOTE',{...comparisonLedger[1][1],asset:'ZEUR',amount:'600.2',fee:'0.3001'}]
  ]);
  await p.locator('#csvFile').setInputFiles(jsonFile(ethEuroLedger));
  await tradesFile.setInputFiles(jsonFile(krakenTradesResponse([['T-FILL',{pair:'XETHZEUR',type:'sell'}]])));
  await comparison.getByText('T-FILL · XETHZEUR · Exakt zugeordnet',{exact:true}).click();
  assert.match(await comparison.locator('details[open]').innerText(),/0\.3001 ZEUR · L-QUOTE/);
  assert.ok(await p.locator('#saveDialog').isDisabled());
  assert.deepEqual(await read(),before);
  await selectCSVFormat(p,'kraken');
  assert.equal(await p.locator('#csvFile').evaluate(e=>e.files.length),0);
  assert.equal(await tradesFile.evaluate(e=>e.files.length),0);
  await p.locator('#csvFile').setInputFiles(file(krakenCSV()));await preview();await close();
  assert.deepEqual(await read(),before);

  await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));await ctx.setOffline(true);await p.reload();await ready();
  await open();await p.locator('#csvFile').setInputFiles(file(krakenCSV()));await preview();assert.ok(await p.locator('#saveDialog').isDisabled());await close();
  await open();await selectCSVFormat(p,'kraken-api');await p.locator('#csvFile').setInputFiles(jsonFile(pages));await apiPreview();
  assert.match(await p.locator('#csvReview').innerText(),/2 Ledgerzeilen/);
  await p.locator('#csvFile').setInputFiles(jsonFile(tradeLedger));
  await tradesFile.setInputFiles(jsonFile(tradesPages));
  await comparison.getByText('T-FILL · XXBTZUSD · Exakt zugeordnet',{exact:true}).waitFor();
  assert.ok(await p.locator('#saveDialog').isDisabled());await close();
  assert.deepEqual(await read(),before);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  report.engines.push({engine,result:'PASS',checks:['native auto/explicit recognition','schema/mixed/mode quarantine','all legs and exact declared fees','hostile source escaping','50/100 paging and focus','5 widths/Axe/44px','forced submit/Escape/cancel/reopen','API JSON cursor/repeat/fee/error/save guard','TradesHistory empty/paginated/exact/no links/incomplete/conflicting, original fees and replay','actual offline reload','exact IDB/revision/settings zero mutation','no external preview requests']});
  console.log(engine+': KRAKEN LEDGER CSV and API preview with TradesHistory, cursor/fees, submit guards, offline and exact zero writes PASS');
 }finally{await ctx.close();await browser.close();}
}
writeFileSync('artifacts/gates/kraken-ledger/report.json',JSON.stringify(report,null,2));
