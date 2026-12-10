import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseLocalBenchmarkCSV} from '../src/historical-csv.js';
import {projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {localBenchmarkComparison} from '../src/tab-summaries.js';
import {friday,saturday,monday,xetraSessions,weekendBenchmarkCsv,weekendPortfolio} from './ap46-weekend-flow-fixture.mjs';

const adjusted=parseLocalBenchmarkCSV(weekendBenchmarkCsv('AdjustedTotalReturn'));
const priceReturn=parseLocalBenchmarkCSV(weekendBenchmarkCsv('PriceReturn'));
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,actual+' vs '+expected);

function assertSessionComparison(result,portfolioEnd,spread){
 assert.deepEqual(result.portfolio.map(point=>point.date),xetraSessions);
 assert.deepEqual(result.reference.map(point=>point.date),xetraSessions);
 assert.equal(result.portfolio[0].total,100);
 assert.equal(result.reference[0].total,100);
 near(result.portfolio[1].total,portfolioEnd);
 near(result.reference[1].total,120);
 near(result.spread,spread);
 assert.equal(result.reason,'');
}

test('an evidenced Saturday closing opening affects TWR once and never becomes a Xetra anchor',()=>{
 const model=weekendPortfolio('proved'), {days}=projectHistoricalPortfolio(model);
 const day=days.find(row=>row.date===saturday);
 const flowBookings=model.bookings.filter(booking=>booking.date===saturday);
 assert.equal(flowBookings.length,1);
 assert.equal(flowBookings[0].opening.boundary,'end');
 assert.deepEqual(portfolioExternalFlows(model).filter(flow=>flow.date>friday),[
  {id:flowBookings[0].id,date:saturday,amountExactEUR:'50'}
 ]);
 assert.equal(day.totalEURExact,'160');
 assert.equal(day.components.find(component=>component.positionId==='cash-b').valueEURExact,'50');
 assert.equal(days.at(-1).totalEURExact,'176');
 assertSessionComparison(localBenchmarkComparison(model,days,adjusted),121,1); // 100 × 110/100 × 176/160
 const price=localBenchmarkComparison(model,days,priceReturn);
 assert.deepEqual(price.period,{start:friday,end:monday});
 assert.deepEqual(price.portfolio,[]);
 assert.deepEqual(price.reference,[]);
 assert.equal(price.spread,null);
});

test('a Saturday deposit without a portfolio valuation stays dated and blocks the spread',()=>{
 const model=weekendPortfolio('unvalued'), {days}=projectHistoricalPortfolio(model);
 assert.deepEqual(portfolioExternalFlows(model).filter(flow=>flow.date>friday).map(flow=>[flow.date,flow.amountExactEUR]),[[saturday,'50']]);
 assert.equal(days.find(day=>day.date===saturday).totalEURExact,null);
 assert.equal(days.at(-1).totalEURExact,'176');
 for(const series of [adjusted,priceReturn]){
  const result=localBenchmarkComparison(model,days,series);
  assert.match(result.reason,/^2026-11-28: Bewertung an einer Geldflussgrenze unvollständig\. Historischer Schlusskurs fehlt/);
  assert.deepEqual(result.portfolio,[]);
  assert.deepEqual(result.reference,[]);
  assert.equal(result.spread,null);
  assert.equal(result.period,undefined);
 }
});

test('a same-day internal EUR transfer has two dated legs and no external flow',()=>{
 const model=weekendPortfolio('internal'), {days}=projectHistoricalPortfolio(model);
 const legs=model.bookings.filter(booking=>booking.date===saturday);
 assert.deepEqual(legs.map(booking=>booking.type).sort(),['deposit','withdraw']);
 assert.ok(legs.every(booking=>booking.quantityExact==='10'&&booking.transferMatch?.id));
 assert.equal(legs[0].transferMatch.id,legs[1].transferMatch.id);
 assert.deepEqual(portfolioExternalFlows(model).filter(flow=>flow.date>friday),[]);
 const day=days.find(row=>row.date===saturday);
 assert.deepEqual(day.components.filter(component=>component.positionId.startsWith('cash-')).map(component=>component.valueEURExact),['10','10']);
 assert.equal(day.totalEURExact,'110');
 assertSessionComparison(localBenchmarkComparison(model,days,adjusted),126,6); // 100 × 126/100
});
