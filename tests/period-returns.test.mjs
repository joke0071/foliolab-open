import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction,previewTransferMatch,confirmTransferMatch} from '../src/transactions.js';
import {transferFixture} from './transfer-matching-fixture.mjs';
import {xirr,portfolioXirr,portfolioTwr,portfolioExternalFlows} from '../src/performance.js';
import {periodGain} from '../src/tab-summaries.js';
import {capitalReferenceSeries} from '../src/capital-flows.js';
import {drawInteractiveChart} from '../src/dashboard-ui.js';
import * as detail from '../src/position-detail-ui.js';
const day=(date,total)=>({date,total,coverage:'reconstructed'});
const start='2025-01-01',end='2026-01-01',mid='2025-06-01';
const close=(a,b)=>assert.ok(typeof a==='number'&&Math.abs(a-b)<1e-11,String(a)+' expected '+b);
const movement=rows=>({
 bookings:rows.map(([date,value],id)=>({date,id,type:value<0?'withdraw':'deposit'})),
 externalCashFlows:rows.map(([date,amountExactEUR],id)=>({date,id,amountExactEUR}))
});

test('ACT/365, exact daily netting before conversion and relative convergence at small scale',()=>{
 for(const [investment,closing] of [[100,110],['0.00000000000000001','0.000000000000000011']]){
  const flows=[{date:start,amount:-investment},{date:end,amount:closing}];
  close(xirr(flows),.1);
  close(xirr([{date:start,amount:'1000000000000000000000'},...flows,{date:start,amount:'-1000000000000000000000'}]),.1);
 }
 assert.equal(xirr([{date:start,amount:-100},{date:mid,amount:220},{date:end,amount:-110}]),null);
});
test('closing cut excludes start flows, includes end flows, ignores unpriced interior, rejects scope switches',()=>{
 const m=movement([[start,null],[end,50]]);
 const samples=[day(start,100),{date:mid,total:null,coverage:'partial'},day(end,150)];
 const result=periodGain(m,samples,'reconstructed');
 assert.equal(result.gain,0);assert.equal(result.net,50);assert.equal(result.rate,0);
 assert.equal(portfolioXirr(m,start,end,samples),0);
 assert.equal(portfolioTwr(m,start,end,samples),null);
 samples[2].total=160;
 close(portfolioXirr(m,start,end,samples),.1);
 close(portfolioXirr(m,start,end,[samples[0],day(mid,98),samples[2]]),.1);
 samples[0].components=[{positionId:'a'}];samples[2].components=[{positionId:'b'}];
 assert.equal(periodGain(m,samples,'reconstructed').gain,null);
 assert.equal(portfolioXirr(m,start,end,samples),null);
});
test('historical USD postings and internal transfers, never today’s FX or internal income',()=>{
 const m=transferFixture({currency:'USD',split:false});
 m.positions.forEach(p=>{p.fxRate=2;p.fxRateExact='2';});
 assert.deepEqual(portfolioExternalFlows(m).map(f=>f.amountExactEUR).sort(),['-90','91']);
 const plan=previewTransferMatch(m,'out',['in']);
 confirmTransferMatch(m,{...plan,reference:'Synthetic statement',confirmed:true});
 const rows=[day('2025-12-31',100),day('2026-12-31',110)];
 assert.deepEqual(portfolioExternalFlows(m),[]);
 assert.equal(periodGain(m,rows,'reconstructed').net,0);
 close(portfolioXirr(m,rows[0].date,rows[1].date,rows),.1);
 close(portfolioTwr(m,rows[0].date,rows[1].date,rows),.1);
 assert.deepEqual(portfolioExternalFlows({bookings:['transfer','reward','dividend','fee','tax','swap'].map(type=>({type}))}),[]);
});
test('141 days retain both capital steps including a day with no quote',()=>{
 const series=Array.from({length:141},(_,i)=>day(new Date(Date.parse(start)+i*864e5).toISOString().slice(0,10),100));
 const m=movement([[series[1].date,50],[series[2].date,-50]]);
 for(const rows of [series,series.filter((_,i)=>i!==1)]){
  const comparison=capitalReferenceSeries(m,rows);
  assert.equal(comparison.find(r=>r.date===series[1].date)?.total,150);
  assert.equal(comparison.at(-1).netExternalFlow,0);
  const svg=drawInteractiveChart(rows,{comparison,money:String,dateLabel:String,esc:String});
  const path=svg.match(/<path d="([^"]+)" fill="none" stroke="#708c9a"/)[1];
  assert.match(path,/^M[^L]+H9\.21 V[\d.]+ H13\.43 V[\d.]+ H595\.00$/);
 }
});
function trades({fee=0,quantity=4,unknown=false}={}){
 const m=blankModel(),provider=createProvider({name:'Test'});m.providers.push(provider);
 for(const [id,type,kind] of [['stock','securities','stock'],['cash','checking','cash']]){
  const account=createAccount({providerId:provider.id,name:id,type},m);m.accounts.push(account);
  m.positions.push(createPosition({id,name:id,kind,providerId:provider.id,accountId:account.id,quantity:id==='cash'?2000:0,price:id==='cash'?1:120},m));
 }
 const trade={positionId:'stock',cashPositionId:'cash',feeEUR:fee,taxEUR:fee};
 executeTransaction(m,unknown?{type:'deliver_in',positionId:'stock',date:start,quantity:10}:{...trade,type:'buy',date:start,quantity:10,unitPrice:100});
 executeTransaction(m,{...trade,type:'sell',date:mid,quantity,unitPrice:130});
 return m;
}
test('journal-only sale, open market value, charged entry/exit, missing FIFO and full exit',()=>{
 const m=trades(),p=m.positions[0];
 m.openingPositions.find(o=>o.positionId==='stock').realizedPnLExact='450';
 const read=m=>detail.positionResults(m.positions[0],m);
 const before=structuredClone(m);
 assert.deepEqual(read(m),{realized:'120',bookGain:'120',unitCost:'100'});
 assert.deepEqual(m,before);
 p.price=p.priceExact=null;
 assert.deepEqual(read(m),{realized:'120',bookGain:null,unitCost:'100'});
 assert.deepEqual(read(trades({fee:5})),{realized:'106',bookGain:'114',unitCost:'101'});
 assert.deepEqual(read(trades({unknown:true})),{realized:null,bookGain:null,unitCost:null});
 assert.deepEqual(read(trades({quantity:10})),{realized:'300',bookGain:null,unitCost:null});
});
test('a chart estimate cannot close a boundary or become a measured trough',()=>{
 const estimate={...day(mid,1),estimated:true};
 const samples=[day(start,100),estimate,day(end,110)];
 const gain=periodGain({},samples,'reconstructed');
 assert.deepEqual(gain.points.map(p=>p.date),[start,end]);
 close(portfolioTwr({},start,end,samples),.1);
 assert.equal(portfolioXirr({},start,mid,samples.slice(0,2)),null);
 assert.equal(portfolioTwr(movement([[mid,10]]),start,end,samples),null);
});
test('a missing historical FX posting is never filled by the display amount',()=>{
 const m=movement([[mid,99]]);
 m.bookings[0].journalEntryId='unknown';
 m.journalEntries=[{id:'unknown',date:mid,postings:[{role:'external-clearing',quantityDeltaExact:null,amountBookEURExact:'UNKNOWN'}]}];
 assert.equal(portfolioExternalFlows(m)[0].amountExactEUR,null);
 assert.equal(portfolioXirr(m,start,end,[day(start,100),day(end,199)]),null);
});
test('fees reduce the result once, net settlement and missing sold basis do not invalidate proven EUR totals',()=>{
 const model=trades({fee:5});
 // 2,000 minus 1,010 plus 510 in cash and six shares worth 720.
 const result=periodGain(model,[day('2024-12-31',2000),day(end,2220)],'reconstructed');
 assert.equal(result.net,0);assert.equal(result.gain,220);
 const m=trades({unknown:true,quantity:10});
 executeTransaction(m,{type:'buy',positionId:'stock',cashPositionId:'cash',date:'2025-07-01',quantity:2,unitPrice:100});
 assert.deepEqual(detail.positionResults(m.positions[0],m),{realized:null,bookGain:'40',unitCost:'100'});
 const net=movement([[mid,50]]);
 net.journalEntries=[{id:'net',date:mid,status:'unresolved-net-settlement'}];
 assert.equal(periodGain(net,[day(start,100),day(end,160)],'reconstructed').gain,10);
 net.journalEntries[0].status='unresolved-clearing';
 assert.equal(periodGain(net,[day(start,100),day(end,160)],'reconstructed').gain,null);
});
