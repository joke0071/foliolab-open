import {units} from "../src/decimal.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewChartView,historyPeriodSummary,historyCardSamples,filteredBookingNet,periodGain} from '../src/tab-summaries.js';

test('gain excludes deposits and uses their timing for the percentage series',()=>{
 const snapshots=[{date:'2026-01-01',total:100,coverage:'reconstructed'},{date:'2026-01-11',total:170,coverage:'reconstructed'}];
 const model={snapshots,performanceFlowTrackingSince:snapshots[0].date,bookings:[{id:'in',type:'deposit',date:'2026-01-06'}],journalEntries:[],externalCashFlows:[{id:'in',date:'2026-01-06',amountEUR:50}]};
 const {gain,rate,points}=periodGain(model,snapshots,'reconstructed');
 assert.equal(gain,20);assert.equal(rate,20/125);assert.deepEqual(points.map(p=>p.total),[0,16]);
 assert.equal(periodGain(model,snapshots,'partial').gain,null);
 assert.equal(periodGain({...model,externalCashFlows:[]},snapshots,'reconstructed').gain,null);
 assert.equal(periodGain(model,[snapshots[0]],'reconstructed').gain,null);
});
test('filtered cash metrics use exact trade amounts and count each matching income record once',()=>{
 const rows=[{id:'a',journalEntryId:'j',type:'buy',tradeExactEUR:'40.25'},{id:'b',journalEntryId:'j',type:'sell',tradeExactEUR:'50'},{id:'c',type:'deposit'}];
 const records=[{bookingIds:['a','b'],kind:'fee',amountExactEUR:'1.25'},{bookingIds:['c'],kind:'interest',amountExactEUR:'5.45'},{bookingIds:['other'],kind:'tax',amountExactEUR:null}];
 assert.deepEqual(filteredBookingNet(rows,records),{invested:units('-9.75'),income:units('4.2')});
 assert.deepEqual(filteredBookingNet([],records),{invested:0n,income:0n});
 assert.deepEqual(filteredBookingNet([{id:'other',type:'buy',tradeExactEUR:null}],records),{invested:null,income:null});
});
test('history card uses confirmed dates and separates a withdrawal from drawdown',()=>{
 const dates=['2026-01-01','2026-01-03','2026-01-04','2026-01-06','2026-01-08'];
 const shots=dates.map((date,i)=>({date,total:[500,100,120,60,800][i],coverage:[0,4].includes(i)?'partial':'reconstructed'}));
 const model={snapshots:shots,performanceFlowTrackingSince:dates[0],bookings:[{id:'out',type:'withdraw',date:dates[3]}],externalCashFlows:[{id:'out',date:dates[3],amountEUR:-60}]};
 const all=historyCardSamples(shots);
 assert.equal(all.length,5);
 const raw=historyPeriodSummary(model,all,'reconstructed');
 assert.equal(raw.change,300);assert.equal(raw.rate,0.6);assert.equal(raw.net,null);
 const trusted=all.filter(s=>s.coverage==='reconstructed');
 assert.deepEqual(trusted.map(s=>s.date),dates.slice(1,4));
 const result=periodGain(model,trusted,'reconstructed');
 assert.equal(result.gain,20);assert.equal(result.net,-60);assert.equal(result.drawdown,0);
 assert.equal(result.estimated,true);assert.equal(result.startDate,dates[1]);
 trusted[2].total=48;
 assert.ok(Math.abs(periodGain(model,trusted,'reconstructed').drawdown+0.1)<1e-12);
});
test('capital starts at zero, a lone funded point cannot produce a return',()=>{
 const shots=[0,100,103].map((total,i)=>({date:'2026-01-0'+(i+1),coverage:'reconstructed',total}));
 const model={snapshots:shots,bookings:[{id:'d',type:'deposit',date:shots[1].date}],externalCashFlows:[{id:'d',date:shots[1].date,amountEUR:100}],performanceFlowTrackingSince:shots[0].date};
 const short=periodGain(model,shots.slice(0,2),'reconstructed');
 assert.equal(short.gain,0);assert.equal(short.net,100);assert.equal(short.rate,null);
 const result=periodGain(model,shots,'reconstructed');
 assert.equal(result.startDate,shots[1].date);assert.equal(result.rate,0.03);assert.equal(result.gain,3);
});
test('a delivery needs a dated external EUR valuation to enter the net flow',()=>{
 const shots=[100,200].map((total,i)=>({total,date:'2026-01-0'+(i+1),coverage:'reconstructed'}));
 const model={snapshots:shots,performanceFlowTrackingSince:shots[0].date,bookings:[{id:'d',type:'deliver_in',date:shots[1].date}],externalCashFlows:[]};
 assert.equal(periodGain(model,shots,'reconstructed').gain,null);
 model.externalCashFlows=[{id:'d',date:shots[1].date,amountEUR:100}];
 assert.equal(periodGain(model,shots,'reconstructed').gain,0);
});

test('overview always uses its reconstructed series',()=>{
 const day=(date,total)=>({date:'2026-11-'+date,total});
 const samples=[day('01',60),day('07',70),day('27',80)];
 const view={basis:'reconstructed',samples,projection:{observations:[day('07',72),day('27',82)]}};
 assert.deepEqual(overviewChartView(view).samples,samples);
 const later={...view,projection:{observations:[day('09',74),day('29',84)]}};
 assert.deepEqual(overviewChartView(later).samples.map(row=>[row.date,row.total]),samples.map(row=>[row.date,row.total]));
 assert.equal(overviewChartView(later).basis,'reconstructed');
 assert.deepEqual(overviewChartView({...view,projection:{observations:[]}}).samples,samples);
});
