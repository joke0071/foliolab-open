import assert from 'node:assert/strict';
import test from 'node:test';
import * as display from '../src/history-display-estimates.js';
import {historicalWealthView} from '../src/historical-portfolio-value.js';
import {projectHistoricalPosition} from '../src/historical-position-value.js';
import {portfolioXirr,portfolioTwr} from '../src/performance.js';
import {drawdownHistory,periodGain} from '../src/tab-summaries.js';
import {drawInteractiveChart} from '../src/dashboard-ui.js';
import {capitalReferenceSeries} from '../src/capital-flows.js';
import {executeTransaction} from '../src/transactions.js';
import {blankModel,createPosition,createProvider} from '../src/model.js';

const date=i=>new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10);
const quote=(i,total)=>({date:date(i),total});
const fx=(i,rate)=>({date:date(i),currency:'USD',rate,source:'Frankfurter'});
function portfolio(last=2,currency='EUR'){
 const m=blankModel();
 m.providers.push(createProvider({id:'p',name:'Test'}));
 for(const id of ['A','B','cash']){
  const kind=id==='cash'?'cash':'etf',quantity=id==='cash'?0:1;
  m.positions.push(createPosition({id,providerId:'p',name:id,kind,currency,quantity,price:1,fxRate:1},m));
  m.openingPositions.push({positionId:id,quantityExact:String(quantity),asOf:date(0)});
 }
 const history=points=>({source:'CSV (selbst geprüft)',currency,points});
 m.priceHistories.A=history([quote(0,90),quote(last,110)]);
 m.priceHistories.B=history(Array.from({length:last+1},(_,i)=>quote(i,i===1?150:100)));
 return m;
}
const estimates=m=>display.historyDisplayEstimates(historicalWealthView(m),m);
const render=(rows,more={})=>drawInteractiveChart(rows,{money:String,esc:String,dateLabel:String,disjoint:true,...more});
test('per-position interpolation keeps a measured jump, idle holdings and all measured returns intact',()=>{
 const m=portfolio(),w=historicalWealthView(m),before=structuredClone({m,w});
 const metrics=()=>[portfolioXirr(m,date(0),date(2)),portfolioTwr(m,date(0),date(2)),drawdownHistory(periodGain(m,w.samples,w.basis))];
 const expected=metrics();
 const overlay=display.historyDisplayEstimates(w,m);
 assert.equal(overlay[0].totalEURExact,'250');
 assert.equal(w.projection.days[1].totalEURExact,null);
 assert.deepEqual(structuredClone({m,w}),before);assert.deepEqual(metrics(),expected);
 assert.equal(expected[2].worst,null);
});
test('seven absent UTC days fit, eight do not. No extending the first or last price',()=>{
 const seven=portfolio(8),eight=portfolio(9);
 assert.deepEqual(estimates(seven).map(d=>d.totalEURExact),['242.5','195','197.5','200','202.5','205','207.5']);
 assert.deepEqual(estimates(eight),[]);
 const edge=portfolio(4);
 edge.priceHistories.A.points=[quote(1,90),quote(3,110)];
 assert.deepEqual(estimates(edge).map(d=>d.date),[date(2)]);
 edge.openingPositions[0].asOf=null;
 assert.deepEqual(estimates(edge),[]);
});
test('independent anchor pairs never use another interpolated price as proof',()=>{
 const m=portfolio(4);
 m.priceHistories.B.points=[quote(0,50),quote(1,70),quote(3,90),quote(4,100)];
 const w=historicalWealthView(m),overlay=display.historyDisplayEstimates(w,m);
 assert.deepEqual(overlay.map(d=>d.totalEURExact),['165','180','195']);
 const svg=render(w.samples,{estimates:overlay});
 for(const d of [0,1,3,4])assert.ok(svg.includes(date(d)));
 assert.doesNotMatch(svg,/NaN|Infinity/);
});
test('different price source, currency or type and a split invalidate the bridge',()=>{
 for(const patch of [{source:'other'},{currency:'USD'},{priceType:'adjusted'}]){
  const m=portfolio(),w=historicalWealthView(m);
  Object.assign(w.projection.days.at(-1).components[0],patch);
  assert.deepEqual(display.historyDisplayEstimates(w,m),[]);
 }
 const m=portfolio();
 m.bookings.push({type:'split',positionId:'A',date:date(1)});
 assert.deepEqual(estimates(m),[]);
});
test('cash deposits are exact, trades change quantity by journal and never supply a closing quote',()=>{
 const m=portfolio();
 executeTransaction(m,{positionId:'cash',date:date(1),type:'deposit',quantity:100});
 assert.equal(estimates(m)[0].totalEURExact,'350');
 executeTransaction(m,{positionId:'A',cashPositionId:'cash',date:date(1),type:'buy',quantity:1,unitPrice:20});
 const w=historicalWealthView(m);
 assert.equal(w.projection.days[1].totalEURExact,null);
 assert.equal(display.historyDisplayEstimates(w,m)[0].totalEURExact,'430');
 assert.equal(portfolioTwr(m,date(0),date(2)),null);
 assert.deepEqual(capitalReferenceSeries(m,w.samples).map(d=>d.total),[190,290,290]);
});
test('shared exact local FX for funds and cash, isolated missing or contradictory rate',()=>{
 const m=portfolio(2,'USD');
 m.positions[2].quantity=10;m.positions[2].quantityExact=m.openingPositions[2].quantityExact='10';
 const a=m.priceHistories.A,b=m.priceHistories.B;
 a.fxPoints=[fx(0,'0.8'),fx(1,'0.9'),fx(2,'0.8')];
 assert.equal(projectHistoricalPosition(m,'cash',{dates:[date(1)]}).rows[0].valueEURExact,'9');
 assert.deepEqual(historicalWealthView(m).samples.map(d=>d.totalEURExact),['160','176']);
 assert.equal(estimates(m)[0].totalEURExact,'234');
 b.fxPoints=[fx(1,'0.900')];assert.equal(estimates(m)[0].totalEURExact,'234');
 b.fxPoints=[fx(1,'0.95')];assert.deepEqual(estimates(m),[]);
 const conflict=historicalWealthView(m).projection.days[1];
 assert.equal(conflict.totalEURExact,null);assert.equal(conflict.partialEURExact,null);
 assert.ok(conflict.missing.some(x=>/widersprüchlich/i.test(x.reason)));
 a.fxPoints.splice(1,1);b.fxPoints=[];assert.deepEqual(estimates(m),[]);
});
test('a matching observed total is independent, partial and mismatched scopes stay out',()=>{
 const m=portfolio(),w=historicalWealthView(m);
 const observed={date:date(1),recordedAt:date(1)+'T12:00:00Z',totalEURExact:'260',total:260,source:'current',valuationStatus:'observed',byPosition:{A:'110',B:'150',cash:'0'}};
 m.snapshots=[observed];
 assert.equal(display.historyObservations(m)[0].totalEURExact,'260');
 assert.deepEqual(display.historyDisplayEstimates(w,m),[]);
 assert.equal(historicalWealthView(m).projection.days[1].totalEURExact,null);
 for(const change of [{valuationStatus:'partial'},{byPosition:{A:'260'}},{totalEURExact:'261'}]){
  m.snapshots=[{...observed,...change}];assert.deepEqual(display.historyObservations(m),[]);
 }
});
test('empty has no curve, one day only a point, real and dashed segments never overlap',()=>{
 assert.doesNotMatch(render([]),/<svg/);
 const only=render([quote(0,100)]);
 assert.match(only,/class="series-dot"/);assert.doesNotMatch(only,/class="series-(line|area)"/);
 const m=portfolio(5);
 m.priceHistories.A.points=[quote(0,90),quote(1,90),quote(4,120),quote(5,110)];
 const w=historicalWealthView(m),html=render(w.samples,{estimates:estimates(m)});
 assert.deepEqual(html.match(/<path d="([^"]+)" fill="none" stroke="#3b8659"/)[1].match(/[ML]/g),['M','L','M','L']);
 assert.deepEqual(html.match(/<path d="([^"]+)" fill="none" stroke="#637089"/)[1].match(/[ML]/g),['M','L','L','L']);
});
test('no interpolation across a recorded split or a conflicting reference date',()=>{
 const m=portfolio();
 executeTransaction(m,{type:'split',date:date(1),positionId:'A',ratioNumerator:2,ratioDenominator:1});
 assert.deepEqual(estimates(m),[]);
 const foreign=portfolio(2,'USD');
 foreign.priceHistories.A.fxPoints=[fx(0,1),fx(1,.9),fx(2,1)];
 foreign.priceHistories.B.fxPoints=[{...fx(1,.9),referenceDate:date(0)}];
 assert.deepEqual(estimates(foreign),[]);
});
test('141 days: enabling gap prices preserves both capital steps and the measured return series',()=>{
 const m=portfolio(140);
 m.priceHistories.B.points[1].total=100; // Stable scale isolates the step geometry.
 m.priceHistories.A.points=m.priceHistories.B.points.filter((_,i)=>i!==1);
 for(const [i,type] of [[1,'deposit'],[2,'withdraw']])executeTransaction(m,{positionId:'cash',date:date(i),type,quantity:50});
 const w=historicalWealthView(m),comparison=capitalReferenceSeries(m,w.samples),overlay=estimates(m);
 assert.equal(overlay[0].totalEURExact,'250');
 const path=items=>render(w.samples,{estimates:items,comparison}).match(/<path d="([^"]+)" fill="none" stroke="#708c9a"/)[1];
 assert.equal(path(overlay),path([]));assert.match(path(overlay),/H9\.21 V[\d.]+ H13\.43 V[\d.]+ H595\.00/);
 assert.equal(periodGain(m,w.samples,w.basis).net,0);
});
