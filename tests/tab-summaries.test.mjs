import {units} from "../src/decimal.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewChartView,historyPeriodSummary,historyCardSamples,bookingTradeSummary,bookingActivity,externalBookingTotals,periodGain} from '../src/tab-summaries.js';

test('gain excludes deposits and uses their timing for the percentage series',()=>{
 const snapshots=[{date:'2026-01-01',total:100,valuationStatus:'manual'},{date:'2026-01-11',total:170,valuationStatus:'manual'}];
 const model={snapshots,performanceFlowTrackingSince:snapshots[0].date,bookings:[],journalEntries:[],externalCashFlows:[{id:'in',date:'2026-01-06',amountEUR:50}]};
 const {gain,rate,points}=periodGain(model,snapshots,'observed');
 assert.equal(gain,20);assert.equal(rate,20/125);assert.deepEqual(points.map(p=>p.total),[0,16]);
 assert.equal(periodGain(model,snapshots,'partial').gain,null);
 assert.equal(periodGain({...model,performanceFlowTrackingSince:null},snapshots,'observed').gain,null);
 assert.equal(periodGain(model,[snapshots[0]],'observed').gain,null);
});
test('booking totals exclude matched transfers and preserve unknown external amounts',()=>{
 const rows=[{id:'d',type:'deposit'},{id:'t',type:'withdraw',transferMatch:{}},{id:'w',type:'withdraw'}];
 assert.deepEqual(externalBookingTotals(rows,[{id:'d',amountEUR:50},{id:'w',amountEUR:-10}]),{deposit:50,withdraw:10});
 assert.deepEqual(externalBookingTotals(rows,[{id:'d',amountEUR:0}]),{deposit:0,withdraw:null});
});

test('selected month includes all matches, empty weeks and leap day',()=>{
 const rows=['2024-02-01','2024-02-01','2024-02-29'].map(date=>({date}));
 const activity=bookingActivity(rows,'2024-02');
 assert.deepEqual(activity.bins.map(bin=>bin.count),[2,0,0,0,1]);
 assert.equal(activity.bins.at(-1).end,'2024-02-29');
 assert.equal(activity.total,3);
 assert.deepEqual(bookingActivity([],'2026-02').bins.map(b=>b.count),[0,0,0,0]);
 assert.deepEqual(bookingActivity([]),{bins:[],total:0});
});
test('all dates span month and year boundaries without discarding older matches',()=>{
 const activity=bookingActivity(['2027-01-01','2015-12-31','2027-01-01'].map(date=>({date})));
 assert.ok(activity.bins.length<=6);
 assert.equal(activity.bins[0].start,'2015-12-01');
 assert.equal(activity.bins.at(-1).end,'2027-01-31');
 assert.equal(activity.bins[0].count,1);
 assert.equal(activity.bins.at(-1).count,2);
 assert.equal(activity.bins.reduce((n,b)=>n+b.count,0),activity.total);
});

test('filtered monthly net uses exact signed trades and distinguishes unknown from zero',()=>{
 const rows=[['buy','0.3','01'],['sell','0.2','01'],['sell','2','02'],['sell',null,'03'],['deposit','100','02']].map(([type,tradeExactEUR,month])=>({type,tradeExactEUR,date:'2026-'+month+'-12'}));
 const result=bookingTradeSummary([...rows,{...rows[0],removed:true},{...rows[1],transferMatch:{}}]);
 assert.equal(result.count,4);
 assert.equal(result.totals.buy-result.totals.sell,units('-1.9'));
 assert.equal(result.months.get('2026-01').net,units('0.1'));
 assert.equal(result.months.get('2026-02').net,units('-2'));
 assert.equal(result.months.get('2026-03').unknown,1);
 assert.equal(result.unknown.sell,1);
});

test('history card uses confirmed dates and separates a withdrawal from drawdown',()=>{
 const dates=['2026-01-01','2026-01-03','2026-01-04','2026-01-06','2026-01-08'];
 const shots=dates.map((date,i)=>({date,total:[500,100,120,60,800][i],valuationStatus:[0,4].includes(i)?'partial':'manual'}));
 const model={snapshots:shots,performanceFlowTrackingSince:dates[0],bookings:[],externalCashFlows:[{id:'out',date:dates[3],amountEUR:-60}]};
 const all=historyCardSamples(shots);
 assert.equal(all.length,5);
 const raw=historyPeriodSummary(model,all,'observed');
 assert.equal(raw.change,300);assert.equal(raw.rate,0.6);assert.equal(raw.net,null);
 const trusted=all.filter(s=>s.valuationStatus==='manual');
 assert.deepEqual(trusted.map(s=>s.date),dates.slice(1,4));
 const result=periodGain(model,trusted,'observed');
 assert.equal(result.gain,20);assert.equal(result.net,-60);assert.equal(result.drawdown,0);
 assert.equal(result.estimated,true);assert.equal(result.startDate,dates[1]);
 trusted[2].total=48;
 assert.ok(Math.abs(periodGain(model,trusted,'observed').drawdown+0.1)<1e-12);
});
test('capital starts at zero, a lone funded point cannot produce a return',()=>{
 const shots=[0,100,103].map((total,i)=>({date:'2026-01-0'+(i+1),valuationStatus:'manual',total}));
 const model={snapshots:shots,bookings:[],externalCashFlows:[{id:'d',date:shots[1].date,amountEUR:100}],performanceFlowTrackingSince:shots[0].date};
 const short=periodGain(model,shots.slice(0,2),'observed');
 assert.equal(short.gain,0);assert.equal(short.net,100);assert.equal(short.rate,null);
 const result=periodGain(model,shots,'observed');
 assert.equal(result.startDate,shots[1].date);assert.equal(result.rate,0.03);assert.equal(result.gain,3);
});
test('a delivery needs a dated external EUR valuation to enter the net flow',()=>{
 const shots=[100,200].map((total,i)=>({total,date:'2026-01-0'+(i+1),valuationStatus:'observed'}));
 const model={snapshots:shots,performanceFlowTrackingSince:shots[0].date,bookings:[{id:'d',type:'deliver_in',date:shots[1].date}],externalCashFlows:[]};
 assert.equal(periodGain(model,shots,'observed').gain,null);
 model.externalCashFlows=[{id:'d',date:shots[1].date,amountEUR:100}];
 assert.equal(periodGain(model,shots,'observed').gain,0);
});

test('overview starts at the first saved valuation in a single evidence series',()=>{
 const day=(date,total)=>({date:'2026-11-'+date,total});
 const samples=[day('01',60),day('07',70),day('27',80)];
 const view={basis:'reconstructed',samples,projection:{observations:[day('07',72),day('27',82)]}};
 assert.deepEqual(overviewChartView(view).samples,samples.slice(1));
 const later={...view,projection:{observations:[day('09',74),day('29',84)]}};
 assert.deepEqual(overviewChartView(later).samples.map(row=>[row.date,row.total]),[['2026-11-09',74],['2026-11-29',84]]);
 assert.equal(overviewChartView(later).basis,'observed');
 assert.deepEqual(overviewChartView({...view,projection:{observations:[]}}).samples,samples);
});
