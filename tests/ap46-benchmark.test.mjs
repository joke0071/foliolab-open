import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';
import {portfolioExternalFlows,portfolioTwr} from '../src/performance.js';
import {benchmarkStartGapFixture,benchmarkPortfolio,benchmarkDates,benchmarkOracle,benchmarkCsv,benchmarkPeriodCsv,historicalBenchmark,historicalBenchmarkFixture} from './ap46-benchmark-fixture.mjs';
import {benchmarkTradingDays,parseLocalBenchmarkCSV,parseHistoricalPriceCSV} from '../src/historical-csv.js';
import {localComparisonCalendar} from '../src/security-trading-calendar.js';
import {historyPeriodSummary,localBenchmarkComparison,selectedLocalBenchmark} from '../src/tab-summaries.js';
import {backup,safeImport,createPosition,createProvider} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

test('independent AP46 oracle proves both sides of the dated 100 EUR closing contribution',()=>{
 const model=benchmarkPortfolio(), [start,,end]=benchmarkDates;
 const {days}=projectHistoricalPortfolio(model);
 assert.deepEqual(days.filter(day=>benchmarkDates.includes(day.date)).map(day=>day.totalEURExact),['100','210','231']);
 const tradingDays=days.filter(day=>benchmarkDates.includes(day.date));
 assert.ok(Math.abs((1+portfolioTwr(model,start,end,tradingDays))*100-benchmarkOracle.portfolio)<1e-10);
});

function compare(model,series){
 return localBenchmarkComparison(model,projectHistoricalPortfolio(model).days,series);
}
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,actual+' vs '+expected);

test('local CSV uses a common base, skips weekend and proves the spread sign independently',()=>{
 const model=benchmarkPortfolio(),series=parseLocalBenchmarkCSV(benchmarkCsv());
 const first=compare(model,series);
 assert.deepEqual(first.portfolio.map(p=>p.date),benchmarkDates);
 assert.equal(first.portfolio[0].total,100);assert.equal(first.reference[0].total,100);
 near(first.portfolio.at(-1).total,benchmarkOracle.portfolio);
 near(first.reference.at(-1).total,benchmarkOracle.reference);
 assert.equal(first.spread,0);
 const second=compare(model,parseLocalBenchmarkCSV(benchmarkCsv({end:120})));
 near(second.reference.at(-1).total,benchmarkOracle.lagging);
 near(second.spread,benchmarkOracle.spread);
 const rebased=localBenchmarkComparison(model,projectHistoricalPortfolio(model).days.slice(3),series);
 near(rebased.portfolio[0].total,100);near(rebased.reference[0].total,100);
 near(rebased.portfolio.at(-1).total,110);
 near(rebased.reference.at(-1).total,121/110*100);
});

// Two separate AP46 portfolios. There is no ETF scope switch in this comparison.
function mixedBenchmarkPortfolio(){
 const model=benchmarkPortfolio(),[start,middle,end]=benchmarkDates;
 for(const [id,type,kind] of [['savings','bank','cash'],['wallet','wallet','crypto']]){
  model.providers.push(createProvider({id,name:id,type}));
  const cash=kind==='cash';
  const position=createPosition({id,name:id,providerId:id,kind,currency:'EUR',quantity:0,price:1,
   ...(cash?{}:{symbol:'BTC'})},model);
  model.positions.push(position);
  executeTransaction(model,{type:cash?'deposit':'deliver_in',positionId:id,date:start,quantity:cash?'100':'1',
   opening:{boundary:'start',marketValueEUR:'100'}});
  if(!cash)model.priceHistories[id]=parseHistoricalPriceCSV(
   ['Date;Close',start+';100','2026-11-28;98','2026-11-29;95',middle+';90',end+';109'].join('\n'),position);
 }
 return model;
}

test('UX08: wallet and savings change the full portfolio return for identical ETF holdings',()=>{
 const series=parseLocalBenchmarkCSV(benchmarkCsv({type:'AdjustedTotalReturn'}));
 const etfs=compare(benchmarkPortfolio(),series);
 const model=mixedBenchmarkPortfolio(),{days}=projectHistoricalPortfolio(model);
 const full=localBenchmarkComparison(model,days,series);
 // ETF 100/210/231 + savings 100 + wallet 100/90/109. The second ETF enters at the middle close.
 assert.deepEqual(days.filter(d=>benchmarkDates.includes(d.date)).map(d=>d.totalEURExact),['300','400','440']);
 assert.equal(etfs.spread,0); // 100 × 110/100 × 231/210 = 121
 assert.deepEqual(full.portfolio.map(p=>p.date),benchmarkDates);
 assert.deepEqual(full.reference,etfs.reference);
 near(full.portfolio[1].total,100); // 100 × (400 − 100)/300
 near(full.portfolio[2].total,110); // 100 × 440/400
 near(full.reference[2].total,121);
 near(full.spread,-11);
 assert.equal(full.reason,'');
});

test('UX08: a withdrawal without a pre-flow valuation blocks the spread despite zero net flow',()=>{
 const model=mixedBenchmarkPortfolio(),[start,middle,end]=benchmarkDates;
 executeTransaction(model,{type:'withdraw',positionId:'savings',date:end,quantity:'100'});
 const flows=portfolioExternalFlows(model).filter(f=>f.date>start).sort((a,b)=>a.date.localeCompare(b.date));
 assert.deepEqual(flows.map(f=>[f.date,f.amountExactEUR]),[[middle,'100'],[end,'-100']]);
 const {days}=projectHistoricalPortfolio(model);
 // UX05 can prove the EUR result: 300 + 100 − 100 + 40 = 340. The withdrawal has no pre-flow valuation.
 assert.deepEqual(historyPeriodSummary(model,days,'reconstructed').bridge,
  {start,end,opening:'300',net:'0',result:'40',closing:'340'});
 const result=localBenchmarkComparison(model,days,parseLocalBenchmarkCSV(benchmarkCsv({type:'AdjustedTotalReturn'})));
 assert.deepEqual(result.portfolio.map(p=>p.date),[start,middle]);
 assert.deepEqual(result.reference.map(p=>p.date),[start,middle]);
 assert.equal(result.spread,null);
 assert.match(result.reason,/2026-12-01: .*Geldflussgrenze/);
});

test('UX08: offsetting cash deposits and withdrawals still require dated valuations',()=>{
 const [,start,depositDate]=benchmarkDates,end='2026-12-02';
 const series=parseLocalBenchmarkCSV(benchmarkCsv({type:'AdjustedTotalReturn'})+
  '\n2026-12-02;133.1;Synthetic World;VWCE;XETR;IE00BK5BQT80;EUR');
 const model=mixedBenchmarkPortfolio();
 // Flat last day. The 30 November opening is already in the first close.
 for(const history of Object.values(model.priceHistories))history.points.push({...history.points.at(-1),date:end});
 function comparison(intermediate){
  const days=projectHistoricalPortfolio(model).days.filter(d=>d.date>=start);
  assert.deepEqual(days.map(d=>d.totalEURExact),['400',intermediate,'440']);
  assert.deepEqual(historyPeriodSummary(model,days,'reconstructed').bridge,
   {start,end,opening:'400',net:'0',result:'40',closing:'440'});
  return localBenchmarkComparison(model,days,series);
 }
 near(comparison('440').spread,-11); // 100 × (440/400 − 133.1/110)
 executeTransaction(model,{type:'deposit',positionId:'savings',date:depositDate,quantity:'100'});
 executeTransaction(model,{type:'withdraw',positionId:'savings',date:end,quantity:'100'});
 const result=comparison('540');
 assert.deepEqual(result.portfolio,[]);
 assert.deepEqual(result.reference,[]);
 assert.equal(result.spread,null);
 assert.match(result.reason,/2026-12-01: .*Geldflussgrenze/);
});

test('missing reference or FX and unknown flow boundaries never fabricate a spread',()=>{
 const model=benchmarkPortfolio();
 for(const [data,reason] of [[{gap:true},/2026-11-30.*Schlusswert/],
   [{currency:'USD',mic:'XNYS',fx:false},/2026-11-30.*Wechselkursbeleg/]]){
  const result=compare(model,parseLocalBenchmarkCSV(benchmarkCsv(data)));
  assert.match(result.reason,reason);assert.equal(result.spread,null);
 }
 const series=parseLocalBenchmarkCSV(benchmarkCsv());
 const flowGap=compare(benchmarkPortfolio({unvaluedFlow:true}),series);
 assert.match(flowGap.reason,/2026-11-30.*Geldfluss/);assert.equal(flowGap.spread,null);
 delete model.priceHistories.existing.points[1];
 model.priceHistories.existing.points=model.priceHistories.existing.points.filter(Boolean);
 const marketGap=compare(model,series);
 assert.match(marketGap.reason,/2026-11-30.*Schlusskurs/);assert.equal(marketGap.spread,null);
});

test('strict listing and dated FX from CSV stay separate from raw position prices and survive restore',()=>{
 const model=benchmarkPortfolio();
 const raw=JSON.stringify(model.priceHistories);
 const fxCsv=benchmarkCsv({currency:'USD',mic:'XNYS',symbol:'ALT',isin:'US0000000001'});
 const usd=parseLocalBenchmarkCSV(fxCsv);
 assert.equal(selectedLocalBenchmark([usd],null),null);
 assert.throws(()=>parseLocalBenchmarkCSV(fxCsv.replace('2026-11-30\n','2026-12-01\n')),/Wechselkursbeleg/);
 assert.throws(()=>parseLocalBenchmarkCSV(fxCsv.replace('ALT','OTHER')),/Listing/);
 assert.equal(usd.points[1].referenceDate,'2026-11-30');
 const changedRate=parseLocalBenchmarkCSV(fxCsv.replace('0.9;2026-12-01','0.8;2026-12-01'));
 near(compare(model,changedRate).reference.at(-1).total,121*.8/(100*.9)*100);
 const vwce=parseLocalBenchmarkCSV(benchmarkCsv());
 assert.equal(selectedLocalBenchmark([vwce,{...vwce,name:'Second VWCE'}],null),null);
 assert.equal(selectedLocalBenchmark([{...vwce,mic:'XFRA'}],null),null);
 model.localBenchmarks=[usd,vwce];
 assert.equal(selectedLocalBenchmark(model.localBenchmarks,null),vwce);
 const restored=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(restored.localBenchmarks,model.localBenchmarks);
 assert.equal(JSON.stringify(restored.priceHistories),raw);
 assert.throws(()=>parseHistoricalPriceCSV(benchmarkCsv({type:'AdjustedClose'}),model.positions[0]),/Bereinigte Kurse/);
});

test('journal split and reinvested distribution are included exactly once',()=>{
 const model=benchmarkPortfolio();
 const [start,boundary,end]=benchmarkDates;
 const cash=createPosition({id:'reinvest-cash',providerId:'benchmark-broker',name:'Cash',kind:'cash',currency:'EUR',quantity:0,price:1},model);
 model.positions.push(cash);
 executeTransaction(model,{type:'split',positionId:'existing',date:boundary,ratioNumerator:2,ratioDenominator:1});
 executeTransaction(model,{type:'dividend',positionId:cash.id,date:end,quantity:'11'});
 executeTransaction(model,{type:'buy',positionId:'existing',cashPositionId:cash.id,date:end,quantity:'0.2',unitPrice:'55'});
 model.openingPositions.find(row=>row.positionId===cash.id).asOf=start;
 model.priceHistories.existing=parseHistoricalPriceCSV('Date;Close\n'+start+';100\n'+boundary+';55\n'+end+';55',model.positions[0]);
 const result=compare(model,parseLocalBenchmarkCSV(benchmarkCsv()));
 assert.deepEqual(projectHistoricalPortfolio(model,{dates:benchmarkDates}).days.map(day=>day.totalEURExact),['100','210','231']);
 near(result.portfolio.at(-1).total,benchmarkOracle.portfolio);
 assert.equal(result.spread,0);
});

test('a late missing trading day shortens the jointly proved window without bridging it',()=>{
 const model=benchmarkPortfolio(), later='2026-12-02';
 for(const history of Object.values(model.priceHistories))history.points.push({date:later,total:120});
 const csv=benchmarkCsv().split('\n');
 const last=csv.pop().replace('2026-12-01',later);
 const shortened=compare(model,parseLocalBenchmarkCSV([...csv,last].join('\n')));
 assert.deepEqual(shortened.portfolio.map(p=>p.date),benchmarkDates.slice(0,2));
 assert.match(shortened.reason,/2026-12-01.*Schlusswert/);
 assert.equal(shortened.spread,0);
});

test('the result dates describe the overlap and report a reference that starts late or ends early',()=>{
 const model=benchmarkPortfolio();
 const [head,start,middle,end]=benchmarkCsv().split('\n');
 const late=compare(model,parseLocalBenchmarkCSV([head,middle,end].join('\n')));
 assert.deepEqual(late.reference.map(point=>point.date),benchmarkDates.slice(1));
 assert.match(late.reason,/beginnt am 2026-11-30/);
 const early=compare(model,parseLocalBenchmarkCSV([head,start,middle].join('\n')));
 assert.deepEqual(early.reference.map(point=>point.date),benchmarkDates.slice(0,2));
 assert.match(early.reason,/Nach 2026-11-30 endet die lokale Referenzreihe/);
});

test('skip a known foreign-market holiday while the benchmark exchange is open',()=>{
 const model=benchmarkPortfolio(),date='2026-11-26';
 // Thanksgiving is closed on XNYS and open on XETR. Source identity remains distinct.
 model.positions[0].mic='XNYS';
 model.positions[0].exchange='New York';
 const opening=model.journalEntries.find(row=>row.opening&&row.date===benchmarkDates[0]);
 opening.date='2026-11-25';
 model.bookings.find(row=>row.journalEntryId===opening.id).date=opening.date;
 for(const baseline of model.openingPositions)baseline.asOf=opening.date;
 model.priceHistories.existing.points.unshift({date:opening.date,total:100});
 const [head,first,...tail]=benchmarkCsv().split('\n');
 const series=parseLocalBenchmarkCSV([head,first.replace(benchmarkDates[0],opening.date),first.replace(benchmarkDates[0],date),first,...tail].join('\n'));
 const result=compare(model,series);
 assert.deepEqual(result.portfolio.map(p=>p.date),[opening.date,...benchmarkDates]);
 assert.equal(result.spread,0);

 const gap=compare(model,{...series,points:series.points.filter(point=>point.date!==date)});
 assert.match(gap.reason,/2026-11-26.*Schlusswert/);
 assert.deepEqual(gap.portfolio,[]);
 assert.equal(gap.spread,null);
});

test('VWCE comparison distinguishes Xetra EUR prices from fund NAV and conflicting observations',()=>{
 const model=benchmarkPortfolio();
 const csv=benchmarkCsv({type:'AdjustedTotalReturn'});
 const vwce=parseLocalBenchmarkCSV(csv);
 assert.equal(selectedLocalBenchmark([vwce],null),vwce);
 assert.equal(compare(model,vwce).spread,0);
 for(const bad of [
  csv.replace('AdjustedTotalReturn','NAV'),
  csv.replace(';110;',';$110;'),
  csv.replace('2026-11-30;','2026-11-30T23:30:00-05:00;')
 ])assert.throws(()=>parseLocalBenchmarkCSV(bad),/NAV|Handelswährung|Handelsdatum/);
 for(const wrongIdentity of [
  {...vwce,isin:''},{...vwce,isin:'IE0000000001'},
  {...vwce,currency:'USD'},{...vwce,mic:'XETRA',currency:'USD'}
 ]){
  assert.equal(selectedLocalBenchmark([wrongIdentity],null),null);
  assert.match(compare(model,wrongIdentity).reason,/IE00BK5BQT80.*EUR/);
  assert.equal(compare(model,wrongIdentity).spread,null);
 }
 assert.throws(()=>parseLocalBenchmarkCSV(benchmarkCsv({currency:'USD'})),/IE00BK5BQT80.*EUR/);
 assert.throws(()=>parseLocalBenchmarkCSV(benchmarkCsv({mic:'XETRA',currency:'USD'})),/IE00BK5BQT80.*EUR/);
});

test('reject benchmark values below usable numeric precision instead of displaying a non-finite index',()=>{
 const tiny='0.'+'0'.repeat(399)+'1';
 assert.throws(()=>parseLocalBenchmarkCSV(benchmarkCsv({end:tiny})),/Kurs muss/);
 assert.throws(()=>parseLocalBenchmarkCSV(benchmarkCsv({end:'0.00000000000000001'})),/Referenzkurs ungültig/);
});

test('the six-year VWCE series uses the full jointly evidenced interval and dates its first historical gap',()=>{
 const {model,dates,csv,csvWithGap}=historicalBenchmarkFixture();
 const {first,last,start,end,lastBeforeGap,gap,full,partial}=historicalBenchmark;
 assert.ok(Date.parse(last)-Date.parse(first)>1826*864e5);
 const series=parseLocalBenchmarkCSV(csv);
 assert.deepEqual(series.points.map(point=>point.date),dates);
 assert.equal(series.points[0].date,first);
 assert.equal(series.points.at(-1).date,last);
 assert.deepEqual([...benchmarkTradingDays(series,first,last)],dates);
 for(const [input,stop,oracle] of [[series,end,full],[parseLocalBenchmarkCSV(csvWithGap),lastBeforeGap,partial]]){
  const result=compare(model,input);
  assert.deepEqual(result.portfolio.map(p=>p.date),dates.filter(date=>date>=start&&date<=stop));
  assert.deepEqual(result.reference.map(p=>p.date),result.portfolio.map(p=>p.date));
  assert.equal(result.portfolio[0].total,100);
  assert.equal(result.reference[0].total,100);
  near(result.portfolio.at(-1).total,oracle.portfolio);
  near(result.reference.at(-1).total,oracle.reference);
  near(result.spread,oracle.spread);
  if(stop===end)assert.equal(result.reason,'');
  else assert.equal(result.reason,gap+': Schlusswert der Referenz fehlt.');
 }
 model.localBenchmarks=[series];
 assert.deepEqual(safeImport(JSON.parse(backup(model))).localBenchmarks,[series]);
});

test('VWCE enforces its listing and calendar bounds, historical closures and the benchmark row limit',()=>{
 const {csv}=historicalBenchmarkFixture();
 const [header,first,second]=csv.split('\n');
 for(const closed of ['2019-10-03','2020-06-01','2020-12-31','2021-05-24']){
  assert.throws(()=>parseLocalBenchmarkCSV([header,first,second.replace(historicalBenchmark.start,closed)].join('\n')),
   /außerhalb der Handelszeiten/);
 }
 const series=parseLocalBenchmarkCSV(csv);
 assert.ok(series.points.some(point=>point.date==='2020-12-30'));
 assert.throws(()=>parseLocalBenchmarkCSV(csv.replace(historicalBenchmark.first,'2019-07-23')),/25\.07\.2019 bis 31\.12\.2028/);
 assert.throws(()=>benchmarkTradingDays(series,'2028-12-29','2029-01-02'),/25\.07\.2019 bis 31\.12\.2028/);
 assert.throws(()=>parseLocalBenchmarkCSV(csv.replaceAll(';VWCE;',';ALT;').replaceAll(';IE00BK5BQT80;',';IE0000000001;')),
  /2021–2028, höchstens fünf Jahre/);
 assert.throws(()=>parseLocalBenchmarkCSV([header,...Array(2501).fill(first)].join('\n')),/höchstens 2500 Kurszeilen/);
});

test('a previously accepted VWCE close on Whit Monday 2021 preserves the saved portfolio and reports an invalid comparison',()=>{
 const {model,csv}=historicalBenchmarkFixture();
 const series=parseLocalBenchmarkCSV(csv);
 const existing=series.points.filter(point=>point.date>='2021-05-21'&&point.date<='2021-05-25');
 existing.splice(1,0,{date:'2021-05-24',total:110});
 model.localBenchmarks=[{...series,points:existing}];
 const restored=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(restored.localBenchmarks,model.localBenchmarks);
 assert.deepEqual({...restored.priceHistories},model.priceHistories);
 const result=compare(restored,restored.localBenchmarks[0]);
 assert.match(result.reason,/2021-05-24.*handelsfreien Tag/);
 assert.deepEqual(result.portfolio,[]);
 assert.equal(result.spread,null);
});

test('a portfolio market with unknown older sessions retains its gaps and keeps later known closures',()=>{
 const calendar=localComparisonCalendar({mic:'XNYS'},'2019-07-25','2026-11-30');
 assert.equal(calendar.first,'2021-01-01');
 assert.equal(calendar.sessions.has('2026-11-26'),false);
 const {model,csv}=historicalBenchmarkFixture();
 const position=model.positions[0];
 position.mic='XNYS';
 const history=model.priceHistories[position.id];
 history.points=history.points.filter(point=>point.date!=='2019-09-02');
 const result=compare(model,parseLocalBenchmarkCSV(csv));
 assert.match(result.reason,/2019-09-02.*Historischer Schlusskurs fehlt/);
 assert.equal(result.portfolio.at(-1).date,'2019-08-30');
});

test('VWCE Price Return reports only its proven common period and names unavailable endpoints',()=>{
 const model=benchmarkPortfolio();
 const cases=[
  ['offset',{start:'2026-11-30',end:'2026-12-01'},/beginnt am 2026-11-30/],
  ['disjoint',undefined,/keine gemeinsamen Kurstage/],
  ['single',undefined,/zweiter gemeinsamer/],
  ['gap',undefined,/2026-11-30.*Schlusswert der Referenz fehlt/]
 ];
 for(const [name,period,reason] of cases){
  const result=compare(model,parseLocalBenchmarkCSV(benchmarkPeriodCsv(name,'PriceReturn')));
  assert.deepEqual(result.period,period,name);
  assert.match(result.reason,reason);
  assert.deepEqual(result.portfolio,[]);
  assert.deepEqual(result.reference,[]);
  assert.equal(result.spread,null);
 }
});

test('VWCE uses both common endpoints and recomputes them when a backup replaces the period',()=>{
 const model=benchmarkPortfolio();
 const rows=name=>['PriceReturn','AdjustedTotalReturn'].map(type=>parseLocalBenchmarkCSV(benchmarkPeriodCsv(name,type)));
 model.localBenchmarks=rows('offset');
 const before=compare(model,model.localBenchmarks[1]);
 assert.deepEqual(before.portfolio.map(point=>point.date),['2026-11-30','2026-12-01']);
 near(before.portfolio[0].total,100);
 near(before.portfolio[1].total,110);
 assert.deepEqual(before.reference.map(point=>point.date),before.portfolio.map(point=>point.date));
 near(before.reference[0].total,100);
 near(before.reference[1].total,230/200*100);
 near(before.spread,-5); // (231 / 210 - 230 / 200) × 100
 const restored=safeImport(JSON.parse(backup({...model,localBenchmarks:rows('restored')})));
 const after=compare(restored,restored.localBenchmarks[1]);
 assert.deepEqual(compare(restored,restored.localBenchmarks[0]).period,{start:'2026-11-27',end:'2026-11-30'});
 assert.deepEqual(after.portfolio.map(point=>point.date),['2026-11-27','2026-11-30']);
 assert.deepEqual(after.reference.map(point=>point.date),after.portfolio.map(point=>point.date));
 near(after.portfolio[0].total,100);
 near(after.reference[0].total,100);
 near(after.portfolio[1].total,110);
 near(after.reference[1].total,104);
 near(after.spread,6); // (110 / 100 - 156 / 150) × 100
});

test('later reference start preserves the dated portfolio gap and proven partial comparison',()=>{
 const {model,csv}=benchmarkStartGapFixture();
 const before=JSON.stringify(model);
 const result=compare(model,parseLocalBenchmarkCSV(csv));
 assert.deepEqual(result.portfolio.map(point=>point.date),['2026-12-01','2026-12-02']);
 near(result.portfolio.at(-1).total,110);
 near(result.reference.at(-1).total,120);
 near(result.spread,-10);
 assert.match(result.reason,/beginnt am 2026-11-30/);
 assert.match(result.reason,/2026-11-30:.*Historischer Schlusskurs fehlt/);
 assert.equal(JSON.stringify(model),before);
});

test('VWCE paired local import checks every Xetra session and keeps only the primary series',()=>{
 const {csv,dates}=historicalBenchmarkFixture();
 const [head,...rows]=csv.replaceAll('Synthetic historical VWCE','Independent fixture').split('\n');
 const control=[head,...rows.reverse()].join('\n').replace(';180;',';180,00;');
 const series=parseLocalBenchmarkCSV(csv,{control});
 assert.equal(series.points.length,1533);
 assert.deepEqual(series.points.map(p=>p.date),dates);
 assert.deepEqual(series,parseLocalBenchmarkCSV(csv));
 assert.deepEqual(safeImport(JSON.parse(backup({...benchmarkPortfolio(),localBenchmarks:[series]}))).localBenchmarks,[series]);
});

test('VWCE paired import refuses common gaps, different boundaries, rounded collisions and mismatched listing or basis',()=>{
 const {csv,csvWithGap}=historicalBenchmarkFixture();
 const other=s=>s.replaceAll('Synthetic historical VWCE','Second source');
 const paired=(a,b)=>parseLocalBenchmarkCSV(a,{control:b});
 const truncate=s=>s.split('\n').slice(0,-1).join('\n');
 for(const [a,b,reason] of [
  [csv,csv,/Quellennamen/],[csv,'',/CSV/],
  [csv,other(csvWithGap),/2020-06-02/],[csvWithGap,other(csvWithGap),/2020-06-02/],
  [csv,other(truncate(csv)),/2025-08-01/],[truncate(csv),other(csv),/2025-08-01/],
  [csv,other(csv).replace(';80;',';80.001;'),/2019-07-25/],
  [csv,other(csv).replace(';80;',';80.000000000000000001;'),/2019-07-25/],
  [csv,other(csv).replace(';80;',';8 0;'),/2019-07-25/],
  [csv,other(csv).replace('AdjustedTotalReturn','TotalReturn'),/AdjustedTotalReturn/],
  [csv,other(csv).replaceAll('IE00BK5BQT80','IE00BK5BQT81'),/ISIN/],
  [csv,other(csv).replaceAll('XETR','XFRA'),/VWCE|Zeitraum/],
  [csv,other(csv).replaceAll(';EUR',';USD'),/EUR/],
  [csv,other(csv)+'\n'+other(csv).split('\n')[1],/doppelt/],
  [benchmarkCsv({type:'AdjustedTotalReturn'}),benchmarkCsv({name:'Second',type:'AdjustedTotalReturn'}),/2019-07-25/]
 ])assert.throws(()=>paired(a,b),reason);
 assert.equal(parseLocalBenchmarkCSV(csvWithGap).points.length,1532);
});
