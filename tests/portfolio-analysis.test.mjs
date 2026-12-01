import test from 'node:test';
import assert from 'node:assert/strict';
import {instrumentAllocation,instrumentValueLabel,formatAllocationShare} from '../src/allocation-ui.js';
import {periodGain,historyPeriodSummary,drawdownHistory,filteredBookingNet} from '../src/tab-summaries.js';
import {bookedAnnualOverview,incomePeriods} from '../src/booking-insights.js';
import {annualFixture} from './annual-overview-fixture.mjs';
import {backup,safeImport} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

const position=(id,price,extra={})=>({id,accountId:id,name:'Gleicher Name',kind:'etf',symbol:'SAME',
 quantity:1,price,currency:'EUR',...extra});
const rows=(values)=>values.map((total,i)=>({total,date:'2026-03-'+String(i+1).padStart(2,'0'),coverage:'reconstructed'}));
const empty={bookings:[],journalEntries:[]};
test('Gewichte über Depots und Listings, gleichnamige Instrumente und Fremdwährungsbewertung',()=>{
 const a=position('a',30,{isin:'IE00BK5BQT80'}),b=position('b',40,{isin:a.isin,currency:'USD',fxRate:.5,archived:true});
 const cash=position('c',1,{kind:'cash',quantity:50});
 const m=[a,b,cash],before=JSON.stringify(m);
 const result=instrumentAllocation(m);
 const group=result.rows.find(r=>r.key.startsWith('security:'));
 assert.deepEqual([group.value,group.percent,group.identity,group.members.length],['50',50,a.isin,2]);
 assert.equal(JSON.stringify(m),before);
 const unknown=position('d',3);
 const distinct=instrumentAllocation([a,{...a,id:'e',isin:'IE00B4L5Y983'},unknown,{...unknown,id:'f'},...['x','y'].map(id=>position(id,5,{isin:'IE00BK5BQT81'}))]);
 assert.equal(distinct.rows.length,6);
 assert.deepEqual(instrumentAllocation([]).rows,[]);
 assert.equal(instrumentAllocation([cash]).rows[0].percent,100);
});
test('UNKNOWN, sehr kleine Anlagen, Schulden und doppelt abgebildete Werte',()=>{
 const tiny=position('t',0.000001),big=position('b',100);
 const debts=position('debt',50,{valuationMode:'liability'});
 const excluded=position('dup',500,{valuationMode:'excluded'});
 const actual=instrumentAllocation([big,tiny,debts,excluded]);
 assert.equal(instrumentValueLabel(actual.rows[1].value,String),'< 0,01 €');
 assert.equal(actual.liabilities,'-50');assert.equal(actual.rows.length,2);
 assert.equal(formatAllocationShare(actual.rows[1].percent),'< 0,1 %');
 for(const missing of [position('fx',10,{currency:'USD',fxRateExact:'UNKNOWN',fxRate:null}),position('price',0)]){
  const report=instrumentAllocation([big,missing]);
  assert.equal(report.missing,1);assert.ok(report.rows.every(r=>r.percent===null));assert.equal(report.rows.at(-1).value,null);
 }
});
test('Tokenidentität benötigt dasselbe Netzwerk und denselben Contract',()=>{
 const token=(id,chainId,contract)=>position(id,2,{kind:'crypto',wallet:{enabled:true,chain:'erc20',chainId,contract}});
 const a='0x'+'a'.repeat(40),b='0x'+'b'.repeat(40);
 const mixed=[token('1',1,a),token('2',1,a),token('3',8453,a),token('4',1,b),position('5',5,{kind:'stock'})];
 assert.deepEqual(instrumentAllocation(mixed).rows.map(r=>r.members.length).sort(),[1,1,1,2]);
});
test('Drawdown, beobachtete Erholung, laufende Dauer und kleine echte Rückgänge',()=>{
 const samples=rows([100,120,90,120,115]);
 const gain=periodGain(empty,samples,'reconstructed'),risk=drawdownHistory(gain);
 assert.deepEqual(risk.worst,{peak:samples[1].date,trough:samples[2].date,drop:-.25});
 assert.equal(risk.recovered,samples[3].date);assert.equal(risk.recoveryDays,2);assert.equal(risk.underwaterDays,1);
 assert.equal(risk.points[3].total,0);assert.ok(risk.current<0);
 const shallow=drawdownHistory(periodGain(empty,rows([100,99.999999999]),'reconstructed'));
 assert.ok(shallow.current<0);assert.equal(shallow.recovered,null);
 samples[3].breakBefore=true;const gaps=drawdownHistory(periodGain(empty,samples,'reconstructed'));
 assert.equal(gaps.recoveryDays,null);assert.equal(gaps.underwaterDays,null);
 assert.equal(drawdownHistory(historyPeriodSummary(empty,rows([10,9]),'model')),null);
 assert.equal(drawdownHistory(periodGain(empty,rows([0,0]),'reconstructed')),null);
});
test('Außenflüsse, interner Transfer, Dietz und periodengenaue Ergebnisüberleitung',()=>{
 const samples=rows([100,150,90,110]);
 const model={bookings:[{id:'d',type:'deposit',date:samples[1].date},{id:'w',type:'withdraw',date:samples[2].date},{id:'t',type:'transfer',date:samples[3].date}],
  externalCashFlows:[{id:'d',amountEUR:50},{id:'w',amountEUR:-60}]};
 const gain=periodGain(model,samples,'reconstructed');
 assert.equal(gain.estimated,true);
 assert.deepEqual(gain.bridge,{start:samples[0].date,end:samples[3].date,opening:'100',net:'-10',result:'20',closing:'110'});
 assert.ok(drawdownHistory(gain).points.every(p=>p.total===0));
 const raw=historyPeriodSummary({...model,externalCashFlows:[]},samples,'reconstructed');
 assert.equal(raw.bridge,undefined);assert.equal(drawdownHistory(raw),null);
});
test('Erträge vor und nach Restore: Zins/Dividende separat von Steuern, Teilverkauf, Gebühren und Rewardlücke',()=>{
 const {model,etf,cash}=annualFixture();
 const year={year:'2026'};
 const before=bookedAnnualOverview(model,year);
 assert.deepEqual(incomePeriods(before.records,true),[{period:'2026-01',known:'30',total:'30',missing:0}]);
 executeTransaction(model,{id:'stake',positionId:etf.id,type:'reward',date:'2026-02-01',quantity:1,unitPrice:25});
 const report=bookedAnnualOverview(model,year), reward=report.records.find(r=>r.kind==='reward');
 assert.equal(reward.amountExactEUR,null);assert.equal(report.netExactEUR,before.netExactEUR);assert.equal(report.unavailable,before.unavailable+1);
 assert.deepEqual(incomePeriods(report.records,false),[{period:'2026',known:'30',total:null,missing:1}]);
 assert.equal(filteredBookingNet(model.bookings.filter(b=>b.id==='stake'),report.records).income,null);
 assert.deepEqual(incomePeriods(bookedAnnualOverview(model,{...year,accountId:cash.id}).records,true),incomePeriods(before.records,true));
 const restored=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(bookedAnnualOverview(restored,year),report);
 assert.deepEqual(instrumentAllocation(restored.positions).rows.map(r=>r.value),instrumentAllocation(model.positions).rows.map(r=>r.value));
 assert.deepEqual(incomePeriods([],false),[]);
});
test('10.000 Ertragsbelege einschließlich Bruchteilen vor Anzeigenbegrenzung',()=>{
 const records=Array.from({length:10000},()=>({date:'2026-04-04',kind:'dividend',amountExactEUR:'0.001'}));
 assert.deepEqual(incomePeriods(records,true),[{period:'2026-04',known:'10',total:'10',missing:0}]);
});
