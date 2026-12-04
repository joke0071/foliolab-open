import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport,totalExactEUR} from '../src/model.js';
import {executeTransaction,ledgerQuantityAudit,replayJournalQuantities} from '../src/transactions.js';

const date='2026-10-23';
const tx=(m,p,type,extra={})=>executeTransaction(m,{type,positionId:p.id,date,quantity:0,unitPrice:100,...extra});

function fixture({sourceQuantity='3',sourceBasis='300',sourcePrice=100,currency='EUR',cashAmount='2000',fxRate=1}={}){
 const m=blankModel(),broker=createProvider({name:'Independent reference',type:'broker'});m.providers.push(broker);
 const ac=createAccount({providerId:broker.id,name:'Main',type:'securities'},m);
 const ac2=createAccount({providerId:broker.id,name:'Other',type:'securities'},m);
 const cashAcc=createAccount({providerId:broker.id,name:'Settlement',type:'checking',currency},m);
 m.accounts.push(ac,ac2,cashAcc);
 const source=createPosition({providerId:broker.id,accountId:ac.id,name:'World ETF',kind:'etf',
  isin:'IE00BK5BQT80',quantity:sourceQuantity,price:sourcePrice,currency,fxRate,
  costBasisExact:sourceBasis},m);
 const target=createPosition({providerId:broker.id,accountId:ac2.id,name:'World ETF',kind:'etf',
  isin:'IE00BK5BQT80',quantity:0,price:sourcePrice,currency,fxRate},m);
 const swapTarget=createPosition({providerId:broker.id,accountId:ac2.id,name:'Token B',kind:'crypto',
  symbol:'TOKB',quantity:0,price:25,currency:'EUR'},m);
 const cash=createPosition({providerId:broker.id,accountId:cashAcc.id,name:'Cash',kind:'cash',
  quantity:cashAmount,price:1,currency,fxRate},m);
 m.positions.push(source,target,swapTarget,cash);
 return {m,source,target,swapTarget,cash};
}

test('Three identical lots: selling two realizes exactly zero profit and leaves exactly one lot',()=>{
 const {m,source,cash}=fixture();
 tx(m,source,'sell',{quantity:2,unitPrice:100,cashPositionId:cash.id});
 assert.equal(source.quantityExact,'1');
 assert.equal(source.costBasisExact,'100');
 assert.equal(source.realizedPnLExact,'0');
 assert.equal(cash.quantityExact,'2200');
 assert.equal(m.externalCashFlows.length,0);
 assert.equal(ledgerQuantityAudit(m).ok,true);
 assert.equal(safeImport(JSON.parse(backup(m))).positions[0].costBasisExact,'100');
});

test('AP05 FIFO sells the EUR 10 lot first and reproduces its disposition from native booking CSV',async()=>{
 const {writeBookingCSV,readBookingCSV,previewBookingCSV}=await import('../src/booking-csv.js');
 const {readSharedImportFiles}=await import('../src/shared-import.js');
 const {m,source,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 tx(m,source,'buy',{quantity:1,unitPrice:10,date:'2026-10-21',cashPositionId:cash.id});
 const second=tx(m,source,'buy',{quantity:1,unitPrice:30,date:'2026-10-22',cashPositionId:cash.id});
 tx(m,source,'sell',{quantity:1,unitPrice:25,date:'2026-10-23',cashPositionId:cash.id});
 const verify=model=>replayJournalQuantities(model,{includeTimeline:true,includeCosts:true}).costs.get(source.id);
 const basis=verify(m);
 assert.deepEqual(basis,{costBasisExact:'30',realizedPnLExact:'15',
  lots:[{origin:second.id,date:'2026-10-22',quantityExact:'1',costBasisExact:'30'}]});
 assert.deepEqual([source.costBasisExact,source.realizedPnLExact],['30','15']);
 const oldBackup=JSON.parse(backup(m));
 const oldPosition=oldBackup.positions.find(p=>p.id===source.id);
 Object.assign(oldPosition,{costBasisExact:'20',costBasisEUR:20,realizedPnLExact:'5',realizedPnLEUR:5});
 const migrated=safeImport(oldBackup);
 assert.deepEqual(verify(migrated),basis);
 assert.deepEqual([migrated.positions.find(p=>p.id===source.id).costBasisExact,
  migrated.positions.find(p=>p.id===source.id).realizedPnLExact],['30','15']);
 const text=writeBookingCSV(m);
 const [file]=readSharedImportFiles([{name:'fifo.csv',text}]).documents;
 const restored=readBookingCSV(file.document);
 assert.deepEqual(verify(restored),basis);
 assert.equal(writeBookingCSV(restored),text);
 assert.equal(previewBookingCSV(restored,file.document).draft,null);
});

test('AP05 FIFO preserves lot dates during transfers and basis during a split',()=>{
 const {m,source,target,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 const first=tx(m,source,'buy',{quantity:1,unitPrice:10,date:'2026-10-21',cashPositionId:cash.id});
 const second=tx(m,source,'buy',{quantity:1,unitPrice:30,date:'2026-10-22',cashPositionId:cash.id});
 tx(m,source,'split',{quantity:1,ratioNumerator:2,ratioDenominator:1,date:'2026-10-23'});
 tx(m,source,'transfer',{quantity:3,targetPositionId:target.id,date:'2026-10-24'});
 const {costs}=replayJournalQuantities(m,{includeCosts:true});
 assert.deepEqual(costs.get(source.id).lots,[{origin:second.id,date:'2026-10-22',quantityExact:'1',costBasisExact:'15'}]);
 assert.deepEqual(costs.get(target.id).lots,[
  {origin:first.id,date:'2026-10-21',quantityExact:'2',costBasisExact:'10'},
  {origin:second.id,date:'2026-10-22',quantityExact:'1',costBasisExact:'15'},
 ]);
 assert.deepEqual([source.costBasisExact,target.costBasisExact],['15','25']);
});

test('AP05 missing intraday purchase order leaves a partial realization unknown and preserves quantities',()=>{
 for(const [sold,basis,profit] of [[1,null,null],[2,'0','10']]){
  const {m,source,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
  for(const unitPrice of [10,30]){
   const booking=tx(m,source,'buy',{quantity:1,unitPrice,date:'2026-10-21',cashPositionId:cash.id});
   m.journalEntries.find(entry=>entry.id===booking.journalEntryId).source='csv';
  }
  tx(m,source,'sell',{quantity:sold,unitPrice:25,date:'2026-10-22',cashPositionId:cash.id});
  assert.equal(source.quantityExact,String(2-sold));
  assert.equal(source.costBasisExact,basis);
  assert.equal(source.realizedPnLExact,profit);
  assert.equal(ledgerQuantityAudit(m).ok,true);
 }
});

test('AP05 the CSV batch commits the same FIFO outcome and an exact repeat writes nothing',async()=>{
 const {parseCSV,inferMapping,previewCSV,importCSV}=await import('../src/csv-import.js');
 const {m,source,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 const header='date,type,position,quantity,unitPrice,fee,tax,cashPosition,id';
 const rows=[
  `2026-10-23,sell,${source.id},1,25,0,0,${cash.id},SYN-SELL`,
  `2026-10-21,buy,${source.id},1,10,0,0,${cash.id},SYN-BUY-1`,
  `2026-10-22,buy,${source.id},1,30,0,0,${cash.id},SYN-BUY-2`,
 ];
 for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
  const draft=structuredClone(m),data=parseCSV([header,...order.map(i=>rows[i])].join('\n')),mapping=inferMapping(data.headers);
  const plan=previewCSV(draft,data,mapping);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.ready,3);
  assert.deepEqual(importCSV(draft,plan),{imported:3,duplicates:0});
  const position=draft.positions.find(p=>p.id===source.id);
  assert.deepEqual([position.quantityExact,position.costBasisExact,position.realizedPnLExact],['1','30','15']);
  assert.equal(draft.positions.find(p=>p.id===cash.id).quantityExact,'1985');
  const restored=safeImport(JSON.parse(backup(draft)));
  const verify=model=>replayJournalQuantities(model,{includeCosts:true}).costs.get(source.id);
  assert.deepEqual(verify(restored),verify(draft));
  const before=JSON.stringify(restored),repeated=previewCSV(restored,data,mapping);
  assert.deepEqual(importCSV(restored,repeated),{imported:0,duplicates:3});
  assert.equal(JSON.stringify(restored),before);
 }
});

test('AP05 edits and removes an earlier trade through the shared journal and can restore the exact prior model',async()=>{
 const {prepareBookingChange,prepareBookingUndo}=await import('../src/booking-management.js');
 const {m,source,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 const oldest=tx(m,source,'buy',{quantity:1,unitPrice:10,date:'2026-10-21',cashPositionId:cash.id});
 const newer=tx(m,source,'buy',{quantity:1,unitPrice:30,date:'2026-10-22',cashPositionId:cash.id});
 tx(m,source,'sell',{quantity:1,unitPrice:25,date:'2026-10-23',cashPositionId:cash.id});
 const baseline=JSON.stringify(m),options={expectedModel:baseline,confirmed:true};
 const values=model=>[model.positions.find(p=>p.id===source.id),model.positions.find(p=>p.id===cash.id)]
  .map(p=>[p.quantityExact,p.costBasisExact,p.realizedPnLExact]);
 const baseRequest={ids:[oldest.id],reason:'Synthetischer Beleg'};
 const edit=prepareBookingChange(m,{...baseRequest,action:'edit',changes:{quantity:'2',date:'2026-10-21'}},options);
 assert.deepEqual(values(edit.candidate),[['2','40','15'],['1975',null,null]]);
 const removal=prepareBookingChange(m,{...baseRequest,action:'remove'},options);
 assert.deepEqual(values(removal.candidate),[['0','0','-5'],['1995',null,null]]);
 assert.equal(JSON.stringify(prepareBookingUndo(removal.candidate,removal.receipt)),baseline);
 assert.equal(JSON.stringify(m),baseline);
 const shortfall=prepareBookingChange(removal.candidate,{...baseRequest,ids:[newer.id],action:'remove'},
  {expectedModel:JSON.stringify(removal.candidate),confirmed:true});
 assert.deepEqual(values(shortfall.candidate),[['-1',null,null],['2025',null,null]]);
});

test('AP05 moving a manual trade to another depot and date replays both positions and settlement accounts',async()=>{
 const {m,source,target,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 const settlement=createPosition({id:'second-settlement',providerId:cash.providerId,accountId:cash.accountId,
  name:'Other EUR',kind:'cash',quantity:'50',currency:'EUR',price:1},m);
 m.positions.push(settlement);
 const buy=tx(m,source,'buy',{quantity:1,unitPrice:10,date:'2026-10-21',cashPositionId:cash.id});
 const before=JSON.stringify(m);
 const {prepareBookingChange,prepareBookingUndo}=await import('../src/booking-management.js');
 const result=prepareBookingChange(m,{ids:[buy.id],action:'edit',reason:'Corrected settlement proof',changes:{
  date:'2026-10-22',positionId:target.id,cashPositionId:settlement.id,
 }},{expectedModel:before,confirmed:true});
 const positions=Object.fromEntries(result.candidate.positions.map(p=>[p.id,[p.quantityExact,p.costBasisExact]]));
 assert.deepEqual(positions[source.id],['0',null]);
 assert.deepEqual(positions[target.id],['1','10']);
 assert.equal(positions[cash.id][0],'2000');
 assert.equal(positions[settlement.id][0],'40');
 assert.equal(result.candidate.bookings.find(b=>b.id===buy.id).accountId,target.accountId);
 assert.equal(result.candidate.journalEntries.find(e=>e.id===buy.journalEntryId).date,'2026-10-22');
 assert.equal(JSON.stringify(prepareBookingUndo(result.candidate,result.receipt)),before);
});

test('AP06 applies an edited trade type and price to the same journal and settlement',async()=>{
 const {m,source,cash}=fixture({sourceQuantity:'0',sourceBasis:null});
 tx(m,source,'buy',{quantity:3,unitPrice:10,date:'2026-10-21',cashPositionId:cash.id});
 const booking=tx(m,source,'buy',{quantity:1,unitPrice:12,date:'2026-10-22',cashPositionId:cash.id});
 const before=JSON.stringify(m);
 const {bookingEditRequest,prepareBookingChange}=await import('../src/booking-management.js');
 const request=bookingEditRequest(booking,{type:'sell',unitPrice:'15.25',reason:'Synthetische Korrektur'});
 const {candidate}=prepareBookingChange(m,request,{expectedModel:before,confirmed:true});
 const position=candidate.positions.find(p=>p.id===source.id);
 const corrected=candidate.bookings.find(b=>b.id===booking.id);
 assert.deepEqual([position.quantityExact,position.costBasisExact,position.realizedPnLExact],['2','20','5.25']);
 assert.equal(candidate.positions.find(p=>p.id===cash.id).quantityExact,'1985.25');
 assert.deepEqual([corrected.type,corrected.unitPrice,corrected.journalEntryId],['sell',15.25,booking.journalEntryId]);
 assert.equal(ledgerQuantityAudit(candidate).ok,true);
 assert.equal(JSON.stringify(m),before);
});

test('Reference cost-basis allocation: transfer 2/3 moves exactly EUR 200 of EUR 300',()=>{
 const {m,source,target}=fixture();
 const start=totalExactEUR(m);
 tx(m,source,'transfer',{quantity:'2',targetPositionId:target.id});
 assert.equal(source.quantityExact,'1');
 assert.equal(target.quantityExact,'2');
 assert.equal(source.costBasisExact,'100');
 assert.equal(target.costBasisExact,'200');
 assert.equal(safeImport(JSON.parse(backup(m))).positions.find(p=>p.id===target.id).costBasisExact,'200');
 assert.equal(totalExactEUR(m),start);
 assert.equal(m.externalCashFlows.length,0);
 assert.equal(ledgerQuantityAudit(m).ok,true);
});

test('Token swap 2/3 of 3 tokens transfers exactly 200 basis into 7 output tokens',()=>{
 const {m,source,swapTarget}=fixture();
 tx(m,source,'swap',{quantity:'2',targetPositionId:swapTarget.id,targetQuantity:'7'});
 assert.equal(source.quantityExact,'1');
 assert.equal(swapTarget.quantityExact,'7');
 assert.equal(source.costBasisExact,'100');
 assert.equal(swapTarget.costBasisExact,'200');
 assert.equal(source.realizedPnLExact,null);
 assert.equal(m.externalCashFlows.length,0);
 assert.equal(ledgerQuantityAudit(m).ok,true);
});

test('A merger preserves carried costs through a later sale from the formerly empty position',()=>{
 const {m,source,swapTarget,cash}=fixture();
 tx(m,source,'merger',{quantity:'3',targetPositionId:swapTarget.id,targetQuantity:'12'});
 assert.equal(source.costBasisExact,'0');
 assert.equal(swapTarget.costBasisExact,'300');
 assert.equal(swapTarget.realizedPnLExact,null);
 tx(m,swapTarget,'sell',{quantity:'6',unitPrice:'30',cashPositionId:cash.id});
 assert.equal(swapTarget.costBasisExact,'150');
 assert.equal(swapTarget.realizedPnLExact,'30');
 assert.equal(cash.quantityExact,'2180');
 assert.equal(m.externalCashFlows.length,0);
 assert.equal(ledgerQuantityAudit(m).ok,true);
});

test('An unknown source or a nonempty target with unknown costs keeps the combined basis unknown',()=>{
 for(const kind of ['transfer','swap','merger']){
  const {m,source,target,swapTarget}=fixture({sourceBasis:null});
  const received=kind==='transfer'?target:swapTarget;
  tx(m,source,kind,{quantity:'2',targetPositionId:received.id,targetQuantity:'7'});
  assert.equal(received.costBasisExact,null,kind+' unknown source');

  const known=fixture();
  const withHoldings=kind==='transfer'?known.target:known.swapTarget;
  tx(known.m,withHoldings,'deliver_in',{quantity:'1'});
  tx(known.m,known.source,kind,{quantity:'2',targetPositionId:withHoldings.id,targetQuantity:'7'});
  assert.equal(withHoldings.costBasisExact,null,kind+' unknown existing lots');
 }
});

test('3-for-2 split and 2-for-3 reverse split roundtrip exact shares and price',()=>{
 const {m,source}=fixture({sourceQuantity:'8',sourceBasis:'700',sourcePrice:90});
 const original=totalExactEUR(m);
 tx(m,source,'split',{ratioNumerator:3,ratioDenominator:2});
 assert.equal(source.quantityExact,'12');
 assert.equal(source.priceExact,'60');
 assert.equal(source.costBasisExact,'700');
 tx(m,source,'split',{ratioNumerator:2,ratioDenominator:3});
 assert.equal(source.quantityExact,'8');
 assert.equal(source.priceExact,'90');
 assert.equal(source.costBasisExact,'700');
 assert.equal(totalExactEUR(m),original);
 assert.equal(ledgerQuantityAudit(m).ok,true);
});

test('Reverse split 1-for-3 calculates exact 4 shares from 12',()=>{
 const {m,source}=fixture({sourceQuantity:'12',sourceBasis:'1200',sourcePrice:50});
 tx(m,source,'split',{ratioNumerator:1,ratioDenominator:3});
 assert.equal(source.quantityExact,'4');
 assert.equal(source.priceExact,'150');
 assert.equal(source.costBasisExact,'1200');
});

test('Monetary cash account cannot undergo a share split and failed edit is atomic',()=>{
 const {m,cash}=fixture();
 const previous=JSON.stringify(m);
 assert.throws(()=>tx(m,cash,'split',{ratioNumerator:2,ratioDenominator:1}),/Geldkonto|Aktiensplit|Split/);
 assert.equal(JSON.stringify(m),previous);
});

test('Repeated sales preserve an exact 1-wei historical profit even if its UI number rounds',()=>{
 const {m,source}=fixture({sourceQuantity:'2',sourceBasis:'200'});
 source.realizedPnLExact='100000000000000.000000000000000001';
 source.realizedPnLEUR=100000000000000;
 tx(m,source,'sell',{quantity:1,unitPrice:100});
 assert.equal(source.realizedPnLExact,'100000000000000.000000000000000001');
 tx(m,source,'sell',{quantity:1,unitPrice:100});
 assert.equal(source.realizedPnLExact,'100000000000000.000000000000000001');
 assert.equal(ledgerQuantityAudit(m).ok,true);
});

test('USD cash settlement with fees uses exact historical FX and never invents external flows',()=>{
 const {m,source,cash}=fixture({sourceQuantity:'3',sourceBasis:'240',sourcePrice:100,currency:'USD',cashAmount:'2000',fxRate:0.8});
 tx(m,source,'buy',{quantity:'1',unitPrice:'100',fxRate:'0.8',feeEUR:'1.6',cashPositionId:cash.id});
 assert.equal(source.quantityExact,'4');
 assert.equal(source.costBasisExact,'321.6');
 assert.equal(cash.quantityExact,'1898');
 assert.deepEqual(m.journalEntries[0].postings.map(x=>x.amountBookEURExact),['80','-81.6','1.6']);
 assert.equal(m.externalCashFlows.length,0);
 assert.equal(ledgerQuantityAudit(m).ok,true);
});
