import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';
import {portfolioTwr} from '../src/performance.js';
import {benchmarkPortfolio,benchmarkDates,benchmarkOracle,benchmarkCsv} from './ap46-benchmark-fixture.mjs';
import {parseLocalBenchmarkCSV,parseHistoricalPriceCSV} from '../src/historical-csv.js';
import {localBenchmarkComparison,selectedLocalBenchmark} from '../src/tab-summaries.js';
import {backup,safeImport,createPosition} from '../src/model.js';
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

test('missing reference or FX, unknown flow boundary, and Price Return never fabricate a spread',()=>{
 const model=benchmarkPortfolio();
 for(const [data,reason] of [[{gap:true},/2026-11-30.*Schlusswert/],
   [{currency:'USD',mic:'XNYS',fx:false},/2026-11-30.*Wechselkursbeleg/],
   [{type:'PriceReturn'},/Price-Return/]]){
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
