import test from 'node:test';
import assert from 'node:assert/strict';
import {annualSourceCoverageFixture} from './annual-source-coverage-fixture.mjs';
import {accountEvidenceRows,accountEvidenceSummary} from '../src/account-evidence.js';
import {fixture,csv,preview} from './p0-import-fixture.mjs';
import {importCSV} from '../src/csv-import.js';
import {blankModel,backup} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {fund,journal,proposal,newIsin} from './w07-fixture.mjs';
const now=Date.parse('2026-10-27T12:00:00Z');
const position=(id,accountId='a',providerId='p',extra={})=>({id,accountId,providerId,kind:'etf',isin:'AT0000000001',quantityExact:'1',priceExact:'100',...extra});
function model(){return {accounts:[{id:'a',providerId:'p'},{id:'b',providerId:'q'},{id:'empty',providerId:'p'}],positions:[position('x'),position('y','b','q',{archived:true})],bookings:[],openingPositions:[]};}
test('same instrument in different providers and archived accounts remains separate; reads preserve exact model',()=>{
 const m=model(),before=JSON.stringify(m),rows=accountEvidenceRows(m,now);
 assert.deepEqual(rows.map(r=>[r.accountId,r.positions,r.archived,r.openingAbsent]),[['a',1,0,1],['b',1,1,1],['empty',0,0,0]]);assert.equal(JSON.stringify(m),before);
 m.positions.push(position('wrong','a','q'));assert.equal(accountEvidenceRows(m,now)[0].positions,1);
});
test('existing quote rules retain missing and stale evidence, with no warning for deliberate manual or zero holdings',()=>{
 const m=model();m.positions.push(position('missing','a','p',{priceExact:'0'}),position('old','a','p',{quoteAsOf:'2026-01-01'}),position('zero','a','p',{quantityExact:'0',priceExact:'0'}));
 assert.equal(accountEvidenceRows(m,now)[0].quoteReview,2);assert.equal(accountEvidenceRows(m,now)[1].quoteReview,0);
});
test('setup dates belong to the confirmed position only and never follow a quote or edit',()=>{
 const m=model(),p=m.positions[0];
 Object.assign(p,{name:'Fonds A',quoteAsOf:'2026-10-26',quoteQuality:'verified-listing',updatedAt:'2026-10-27',quoteFetchedAt:'2026-10-27'});
 m.positions.push(position('other'),position('wrong','a','q'));
 m.openingPositions=[{positionId:'x',asOf:'2025-04-10',setupObservation:true},
  {positionId:'other',asOf:'2026-01-01'},{positionId:'wrong',asOf:'2025-04-10',setupObservation:true}];
 const facts=()=>accountEvidenceRows(m,now)[0].setupFacts,before=JSON.stringify(m);
 assert.deepEqual(facts(),['Fonds A · Bestandsstichtag bei Einrichtung 10.04.2025 · Kursstand 26.10.2026 · Anbieterkurs neuer als Bestandsnachweis']);
 assert.equal(JSON.stringify(m),before);
 for(const date of [null,'2026-02-30','2026-10-26junk']){
  p.quoteAsOf=date;
  assert.match(facts()[0],/10\.04\.2025 · Kursstand unbekannt$/);
 }
 p.priceStatus='Aus Bewertungstag abgeleitet';
 assert.match(facts()[0],/Kursstand unbekannt · Aus Bewertungstag abgeleitet$/);
 p.kind='cash';
 assert.doesNotMatch(facts()[0],/Kurs/);
 for(const date of [null,'2025-02-29']){
  m.openingPositions[0].asOf=date;
  assert.deepEqual(facts(),[]);
 }
});
test('partial W07 dates only the updated positions and pairs each quote once with the latest evidence',()=>{
 const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[fund,{type:'fixed',account:'B',quantity:'100'}]});
 const {view,bindings}=proposal(draft,[{coverage:'partial'},
  {image:2,quantity:'4',status:'new',fields:{isin:newIsin,name:'Neu'}}]);
 Object.assign(bindings['2-1'],{positionId:null,isin:newIsin});
 const m=prepareHoldingUpdates(draft,compareHoldingUpdates(draft,view,bindings)).draft;
 assert.equal(m.positions.at(-1).quantityExact,'0','new W07 identity has no journal lot');
 for(const p of m.positions.filter(p=>p.kind==='etf'))Object.assign(p,{quoteAsOf:'2025-03-30',quoteSource:'Test',quoteQuality:'verified-listing'});
 const before=backup(m,{includeHistory:true});
 const [depot,fixed]=accountEvidenceRows(m,Date.parse('2025-03-31T12:00Z'));
 assert.deepEqual(depot.setupFacts,[
  'Testfonds · Bestandsstichtag bei Einrichtung 01.01.2025 · Letzter bestätigter Bestand 31.03.2025 · 12 · Kursstand 30.03.2025 · Datierter Anbieterkurs',
  'Neu · Letzter bestätigter Bestand 31.03.2025 · 4 · Kursstand 30.03.2025 · Datierter Anbieterkurs']);
 assert.deepEqual(fixed.setupFacts,['Festgeld · Bestandsstichtag bei Einrichtung 01.01.2025']);
 assert.equal(backup(m,{includeHistory:true}),before);
 Object.assign(m.positions.at(-1),{priceExact:'0',price:0,quoteSource:null});
 const [partial]=accountEvidenceRows(m,Date.parse('2025-03-31T12:00Z'));
 assert.match(partial.setupFacts[1],/Kursstand unbekannt · Kein Kurs$/);
 assert.equal(partial.quoteReview,1);
});
test('a future W07 row cannot mask the last eligible observation with or without setup',()=>{
 const setup=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[fund]}).draft;
 for(let m of [setup,journal()]){
  for(const [day,quantity] of [['2025-04-29','12'],['2025-04-30','14']]){
   const {view,bindings}=proposal(m,[{quantity}],day);
   m=prepareHoldingUpdates(m,compareHoldingUpdates(m,view,bindings)).draft;
  }
  Object.assign(m.positions[0],{quoteQuality:'verified-listing',quoteAsOf:'2025-04-29'});
  const before=structuredClone(m);
  const fact=day=>accountEvidenceRows(m,+new Date(2025,3,day,23,59))[0].setupFacts[0];
  assert.match(fact(29),/Letzter bestätigter Bestand 29\.04\.2025 · 12 · Kursstand 29\.04\.2025 · Datierter Anbieterkurs$/);
  assert.match(fact(30),/Letzter bestätigter Bestand 30\.04\.2025 · 14/);
  assert.deepEqual(m,before);
 }
});
test('an open view follows a timezone change for both today and the displayed quote day',()=>{
 const original=process.env.TZ,m=model(),time=Date.parse('2025-04-29T22:01Z');
 m.openingPositions=[{positionId:'x',setupObservation:true,asOf:'2025-04-29'}];
 Object.assign(m.positions[0],{name:'Fonds',quoteQuality:'provider-timestamp',quoteAsOf:'2025-04-29T22:00Z'});
 const fact=()=>accountEvidenceRows(m,time)[0].setupFacts[0];
 try{
  process.env.TZ='Europe/Vienna';
  assert.match(fact(),/Kursstand 30\.04\.2025.*neuer/);
  process.env.TZ='UTC';
  assert.match(fact(),/Kursstand 29\.04\.2025.*Datierter Anbieterkurs$/);
  m.openingPositions[0].asOf='2025-04-30';
  assert.match(fact(),/Bestandsbestätigung unbekannt/);
 }finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;}
});
test('only a dated confirmed provider quote after the evidenced day gets a comparison',()=>{
 const m=model(),p=m.positions[0];
 Object.assign(p,{name:'Fonds',quoteQuality:'verified-listing',quoteAsOf:'2026-10-26',updatedAt:'2026-10-27'});
 m.openingPositions=[{positionId:'x',asOf:'2026-10-25'}];
 const fact=()=>accountEvidenceRows(m,+new Date(2026,9,27,12))[0].setupFacts[0];
 assert.equal(fact(),'Fonds · Bestandsbestätigung unbekannt · Kursstand 26.10.2026 · Datierter Anbieterkurs');
 p.depotStatement={accountId:'a',isin:p.isin,date:'2026-10-25'};
 assert.match(fact(),/Depotauszug 25\.10\.2026 · Kursstand 26\.10\.2026 · Anbieterkurs neuer als Bestandsnachweis$/);
 p.quoteAsOf=new Date(2026,9,25,23,59).toISOString();
 assert.doesNotMatch(fact(),/neuer/);
 p.quoteAsOf=new Date(2026,9,26,0,1).toISOString();
 assert.match(fact(),/neuer/);
 p.quoteAsOf=new Date(2026,9,27,13).toISOString();
 assert.doesNotMatch(fact(),/neuer/);
 for(const day of ['2026-10-25','2026-10-24','2026-10-28','2026-10-26junk',null]){
  p.quoteAsOf=day;
  assert.doesNotMatch(fact(),/neuer/);
 }
 p.quoteAsOf='2026-10-26';
 for(const change of [{quoteQuality:null},{priceStatus:'Aus Bewertungstag abgeleitet'},{priceStatus:'Bitte prüfen'},{priceExact:'0'}]){
  m.positions[0]={...p,...change};
  assert.doesNotMatch(fact(),/neuer/);
 }
 m.positions[0]=p;
 assert.match(accountEvidenceRows(m,now+10*864e5)[0].setupFacts[0],/Kurs älter als 7 Tage$/);
});
test('opening dates and missing trade costs remain distinct from invented historical valuations',()=>{
 const m=model();m.openingPositions=[{positionId:'x',quantityExact:'1',asOf:null},{positionId:'y',quantityExact:'1',asOf:'2026-01-01'}];
 m.bookings=[{id:'b1',positionId:'x',type:'buy',feeEUR:null,taxEUR:0},{id:'b2',positionId:'x',type:'sell',feeEUR:0,taxEUR:0},{id:'b3',positionId:'y',type:'buy',feeEUR:0,taxEUR:0,costsVerified:false}];
 const rows=accountEvidenceRows(m,now);assert.equal(rows[0].openingUndated,1);assert.equal(rows[1].openingUndated,0);assert.equal(rows[0].openingAbsent,0);assert.equal(rows[0].tradeCostsUnknown,1);assert.equal(rows[1].tradeCostsUnknown,1);assert.ok(!JSON.stringify(rows).includes('costBasis'));
});
test('source namespaces and explicit transfer assignments count evidence without matching transactions',()=>{
 const m=model();m.positions.push(position('cash','a','p',{kind:'cash'}));m.bookings=[{id:'d',positionId:'cash',type:'deposit',importSource:{version:1,accountId:'a',sourcePayload:'SECRET'}},{id:'w',positionId:'cash',type:'withdraw',transferMatch:{id:'confirmed'}},{id:'other',positionId:'x',type:'buy',importSource:{version:1,accountId:'b'}}];
 const before=JSON.stringify(m),rows=accountEvidenceRows(m,now);assert.equal(rows[0].cash,1);assert.equal(rows[0].imported,1);assert.equal(rows[0].unmatchedCashMovements,1);assert.equal(rows[1].imported,0);assert.ok(!JSON.stringify(rows).includes('SECRET'));assert.equal(JSON.stringify(m),before);
});
test('real canonical CSV imports use importSource rather than a guessed alternate field',()=>{
 const m=fixture();importCSV(m,preview(m,csv('native-identity')));const before=JSON.stringify(m),rows=accountEvidenceRows(m,now);
 assert.equal(rows.reduce((n,r)=>n+r.imported,0),1);assert.equal(rows.reduce((n,r)=>n+r.unmatchedCashMovements,0),1);assert.equal(JSON.stringify(m),before);
});
test('multiple history symptoms count a position once and do not leak raw provider errors',()=>{
 const m=model();m.positions[0].wallet={enabled:true,chain:'evm',chainId:1};m.walletHistory={sessions:[{id:'wallet-history:x',walletKey:'x',streams:[{coverage:{status:'partial'}}],issues:['archive-gap https://rpc.test/SECRET']}],pending:[{id:'wallet-history:x',walletKey:'x',updatedAt:'2026-10-26'}]};
 const rows=accountEvidenceRows(m,now);assert.equal(rows[0].historyReview,1);assert.equal(rows[1].historyReview,0);assert.ok(!JSON.stringify(rows).includes('SECRET'));
});

test('CSV periods belong to the confirmed source view only, without filling gaps or inferring coverage from bookings',()=>{
 const m=annualSourceCoverageFixture(),[link]=m.csvSourceState.links;
 const facts=()=>accountEvidenceRows(m,now).map(row=>row.csvFacts);
 const first='Beim Import bestätigter CSV-Exportzeitraum · 15.12.2024 bis 30.09.2025';
 const later='Beim Import bestätigter CSV-Exportzeitraum · 01.11.2025 bis 05.11.2025';
 assert.deepEqual(facts(),[[first],[]],'two records from one export give one period');
 m.csvSourceState.links.push(
  {...link,day:'2025-11-02',coverage:{from:'2025-11-01',to:'2025-11-05'}},
  {...link,view:'c'.repeat(64),complete:false},
  {...link,view:'d'.repeat(64),coverage:undefined},
  {...link,view:'e'.repeat(64),coverage:{from:'2025-02-29',to:'2025-09-30'}});
 const before=JSON.stringify(m);
 assert.deepEqual(facts(),[[first,later],[]],'one source keeps separate periods without a number');
 assert.equal(JSON.stringify(m),before);
 delete m.csvSourceState;
 assert.deepEqual(facts(),[[],[]]);
});

test('account-local source numbers distinguish equal periods and ignore import order and shared ID prefixes',()=>{
 const m=annualSourceCoverageFixture(),[link]=m.csvSourceState.links;
 const one={...link,view:'a'.repeat(64)},two={...link,view:'a'.repeat(63)+'b'};
 const later={...one,day:'2025-11-02',coverage:{from:'2025-11-01',to:'2025-11-05'}};
 const other={...two,accountId:m.accounts[1].id,positionId:null};
 m.csvSourceState.links=[two,later,other,one];
 const first='Beim Import bestätigter CSV-Exportzeitraum · 15.12.2024 bis 30.09.2025';
 const expected=[[first+' · Quelle 1',
  'Beim Import bestätigter CSV-Exportzeitraum · 01.11.2025 bis 05.11.2025 · Quelle 1',
  first+' · Quelle 2'],[first]];
 const facts=()=>accountEvidenceRows(m,now).map(row=>row.csvFacts);
 assert.deepEqual(facts(),expected);
 m.csvSourceState.links.reverse();
 assert.deepEqual(facts(),expected);
});

test('status retains mixed dates, unknown holdings and unpriced positions without a portfolio freshness claim',()=>{
 const m=model();
 Object.assign(m.positions[0],{name:'PRIVATE',quoteSource:'PRIVATE',quoteAsOf:'2026-10-26',quoteQuality:'verified-listing'});
 Object.assign(m.positions[1],{quoteAsOf:'2026-10-25',quoteQuality:'verified-listing'});
 m.positions.push(position('missing','a','p',{priceExact:'0',quoteAsOf:'2026-10-27'}));
 m.openingPositions=[{positionId:'x',setupObservation:true,asOf:'2025-01-01'}];
 const before=structuredClone(m),summary=accountEvidenceSummary(accountEvidenceRows(m,now));
 assert.equal(summary.holdings,'01.01.2025 · 2 unbekannt');
 assert.equal(summary.quotes,'Unterschiedliche Zeitpunkte · 1 ohne Kurs · Anbieterkurs neuer als Bestandsnachweis · ⚠ Prüfung nötig');
 assert.doesNotMatch(JSON.stringify(summary),/PRIVATE|aktuell|27\.10\.2026/i);
 assert.deepEqual(m,before);
});

test('status keeps separate confirmed export periods and only reports evidenced history findings',()=>{
 const m=annualSourceCoverageFixture(),[link]=m.csvSourceState.links;
 const history=()=>accountEvidenceSummary(accountEvidenceRows(m,now)).history;
 assert.match(history(),/CSV-Exportzeitraum · 15\.12\.2024 bis 30\.09\.2025/);
 m.csvSourceState.links.push({...link,coverage:{from:'2025-11-01',to:'2025-11-05'}});
 assert.equal(history(),'2 bestätigte CSV-Exportzeiträume');
 m.walletHistory={pending:[{walletKey:m.positions[0].id,provider:'PRIVATE'}]};
 assert.equal(history(),'2 bestätigte CSV-Exportzeiträume · ⚠ Prüfung nötig');
});

test('a fixed deposit alone does not need a quote or a blanket warning',()=>{
 const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[{type:'fixed',account:'B',quantity:'100'}]});
 const summary=accountEvidenceSummary(accountEvidenceRows(draft,now));
 assert.equal(summary.holdings,'01.01.2025');
 assert.equal(summary.quotes,'Nicht relevant');
 assert.doesNotMatch(JSON.stringify(summary),/Prüfung nötig|aktuell/i);
});

test('a future quote keeps the existing date review alongside its date in the status',()=>{
 const m=model();
 m.positions=[{...m.positions[0],name:'Fonds',quoteQuality:'verified-listing',quoteAsOf:'2027-01-24'}];
 m.openingPositions=[{positionId:'x',asOf:'2025-01-01',setupObservation:true}];
 const before=structuredClone(m),rows=accountEvidenceRows(m,Date.parse('2026-12-25T12:00Z'));
 assert.match(rows[0].setupFacts[0],/01\.01\.2025 · Kursstand 24\.01\.2027 · Kursdatum prüfen$/);
 assert.equal(accountEvidenceSummary(rows).quotes,'24.01.2027 · Kursdatum prüfen');
 assert.deepEqual(m,before);
});
