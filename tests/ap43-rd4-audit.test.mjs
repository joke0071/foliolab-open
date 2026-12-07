import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel,safeImport,backup} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {confirmBitpandaImport,prepareBitpandaSourcePlan,previewBitpandaImport} from '../src/bitpanda-import.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {corroboratedFunding,credit,csv,stake,missingFee,swapIn,independentReward} from './ap43-rd4-fixture.mjs';
import {badCrypto,bnbSale,bnbStake,cryptoCredit,custodyDeposit,earlyCash,exactReward,fiatPlaceholder,firstReward,lateBuy,laterFiat,
 manualEarn,manualPositions,nativeTransfer,oneBuy,replayLateBuy,replayLateCash,replayLateSale,unresolvedFiat} from './ap43-rd4-audit-fixture.mjs';

const inspect=rows=>inspectCSVBytes(new TextEncoder().encode(csv(rows)),{name:'Audit-Labor.csv'});
const review=(model,rows,accounts={})=>planBookingFileSelection(model,[inspect(rows)],{accounts,transfers:{}});
const report=plan=>plan.reports.find(r=>r.provider==='Bitpanda').operations;
const balances=model=>Object.fromEntries(model.positions.map(p=>[p.id,p.quantityExact]));
const keyFor=rows=>prepareBitpandaSourcePlan([csv(rows)]).groups;
const options={netConfirmed:true,nativeAccounting:true};

test('Bitpanda filters incompatible holdings before qualifying an EUR account choice',()=>{
 const usd={id:'usd',currency:'USD',quantity:'0.125'};
 const eur={id:'eur'},cash={id:'cash'};
 const rows=[credit,oneBuy],trade=keyFor(rows)[1];
 const fund=model=>corroboratedFunding(csv([credit]),'250.625',model);
 const single=fund(manualPositions([usd,eur,cash])),before=structuredClone(single.positions[0]);
 const plan=review(single,rows);
 assert.equal(plan.count,1);
 assert.equal(plan.decisions.length,0);
 assert.deepEqual(balances(plan.draft),{usd:'0.125',eur:'1',cash:'150.625'});
 assert.deepEqual(plan.draft.positions.find(p=>p.id==='usd'),before);
 const only=review(fund(manualPositions([usd,cash])),rows);
 assert.equal(only.count,0);
 assert.deepEqual(balances(only.draft),{usd:'0.125',cash:'250.625'});
 assert.equal(only.findings[0].code,'position-incompatible');
 const two=fund(manualPositions([usd,eur,{id:'eur2'},cash]));
 const ambiguous=review(two,rows);
 assert.equal(ambiguous.count,0);
 assert.equal(report(ambiguous).open,1);
 assert.deepEqual(ambiguous.decisions[0].accounts.map(a=>a.id),['rd4-audit-eur','rd4-audit-eur2']);
 assert.equal(review(two,rows,{[trade.streamId]:'rd4-audit-usd'}).count,0);
 assert.deepEqual(balances(review(two,rows,{[trade.streamId]:'rd4-audit-eur2'}).draft),{usd:'0.125',eur:'0',eur2:'1',cash:'150.625'});
 const principal=keyFor(rows)[0].streamId;
 for(const [id,expected] of [['usd',0],['eur',1]]){
  assert.equal(previewBitpandaImport(single,[csv(rows)],{[trade.streamId]:id,[principal]:'cash'},options).ready,expected);
 }
});

test('Bitpanda shows a qualified source amount despite a malformed optional fiat reference',()=>{
 const model=blankModel(),plan=review(model,[fiatPlaceholder,badCrypto]);
 assert.equal(plan.count,0);
 assert.equal(plan.draft,model);
 assert.deepEqual(plan.findings.map(f=>f.code),['deposit-funding-open','source-field-invalid']);
 assert.equal(plan.findings[0].depositObservation.amount,'250.625');
 assert.ok(inspect([fiatPlaceholder]).findings.some(f=>f.message.startsWith('Amount Asset: Zahl nicht exakt lesbar')));
 const confirmed=corroboratedFunding(csv([fiatPlaceholder]),'250.625');
 assert.equal(confirmed.positions[0].quantityExact,'250.625');
 assert.equal(report(review(confirmed,[fiatPlaceholder])).existing,1);
});

test('Regular review retains receipt observations without creating positions, lots or capital flows',()=>{
 const model=blankModel(),baseline=JSON.stringify(model);
 const rows=[credit,custodyDeposit,independentReward];
 const expected=[['deposit-funding-open',credit['Transaction ID'],'250.625','EUR'],
  ['deposit-destination-open',custodyDeposit['Transaction ID'],'0.5','ETH']];
 const observations=plan=>plan.findings.map(({code,depositObservation:{reference,amount,asset}})=>[code,reference,amount,asset]);
 for(const selected of [rows,[...rows].reverse(),[...rows,...rows]]){
  const plan=review(model,selected);
  assert.deepEqual(observations(plan),expected);
  assert.equal(plan.count,1);
  assert.equal(plan.draft.bookings.length,1);
  assert.equal(plan.draft.journalEntries.length,1);
  assert.deepEqual(plan.draft.positions.map(p=>[p.symbol,p.quantityExact]),[['DOT','0.187500000000000001']]);
  assert.deepEqual(plan.draft.externalCashFlows,[]);
  assert.deepEqual(portfolioExternalFlows(plan.draft),[]);
  const repeat=review(safeImport(JSON.parse(backup(plan.draft))),[...rows].reverse());
  assert.equal(repeat.count,0);
  assert.deepEqual(observations(repeat),expected);
 }
 assert.equal(JSON.stringify(model),baseline);
});

test('Legacy detail requires explicit external role, target and exact closing controls for the same receipts',()=>{
 const model=manualPositions([{id:'cash'},{id:'spot'},{id:'earn'}]);
 const rows=[credit,custodyDeposit],inputs=[csv(rows)],source=keyFor(rows);
 const assignments={[source[0].streamId]:'cash',[source[1].streamId]:'earn'};
 const externalReferences=source.map(row=>row.id);
 const approval={baseline:JSON.stringify(model),confirmed:true,openingConfirmed:true,netConfirmed:true,
  expectedClosing:{cash:'250.625',earn:'0.5'},externalReferences};
 for(const changes of [{externalReferences:[]},{expectedClosing:{cash:'250.625'}},
  {expectedClosing:{cash:'250.626',earn:'0.5'}},{nativeAccounting:true}]){
  assert.throws(()=>confirmBitpandaImport(model,inputs,assignments,{...approval,...changes}),/Ungeklärte Vorgänge/);
 }
 const noTarget={...assignments,[source[1].streamId]:undefined};
 assert.throws(()=>confirmBitpandaImport(model,inputs,noTarget,approval),/Ungeklärte Vorgänge/);
 assert.equal(JSON.stringify(model),approval.baseline);
 const booked=confirmBitpandaImport(model,inputs,assignments,approval);
 assert.deepEqual(balances(booked),{cash:'250.625',spot:'0',earn:'0.5'});
 const flows=portfolioExternalFlows(booked);
 assert.equal(flows.length,2);
 assert.equal(flows.find(f=>f.id===booked.bookings.find(b=>b.type==='deposit').id).amountExactEUR,'250.625');
 assert.equal(flows.find(f=>f.id===booked.bookings.find(b=>b.type==='deliver_in').id).amountExactEUR,null);
 const restored=safeImport(JSON.parse(backup(booked)));
 const duplicate=review(restored,[...rows].reverse());
 assert.equal(duplicate.draft,restored);
 assert.equal(report(duplicate).existing,2);
 assert.deepEqual(duplicate.findings,[]);

 // An unchanged older automatic receipt retains its booking without acquiring evidence.
 const old=structuredClone(restored);
 const incoming=old.bookings.find(b=>b.type==='deliver_in');
 incoming.importSource.sourcePayload=JSON.stringify({...JSON.parse(incoming.importSource.sourcePayload),external:false});
 const open=review(old,rows);
 assert.equal(open.draft,old);
 assert.equal(report(open).existing,1);
 assert.deepEqual(open.findings.map(f=>f.code),['deposit-destination-open']);
});

test('Bitpanda separates placeholder graph keys and retains an actual third-asset fee edge',()=>{
 const malformed={...independentReward,Timestamp:missingFee.Timestamp,'Transaction ID':'RD4-AUDIT-INVALID-ASSET',Asset:'-'};
 const sol={...independentReward,Asset:'SOL','Product ID':'RD4-SOL',Timestamp:missingFee.Timestamp};
 for(const marker of ['', '-', 'N/A']){
  const plan=review(blankModel(),[{...missingFee,'Fee asset':marker},malformed,sol]);
  assert.equal(plan.count,1);
  assert.equal(report(plan).causes['fee-asset-missing'],1);
  assert.equal(report(plan).causes['source-field-invalid'],1);
  assert.ok(plan.findings.every(f=>!f.dependsOn));
 }
 const sold={...bnbSale,Asset:'SOL','Product ID':'RD4-SOL',Timestamp:'2017-02-08T08:38:12Z','Amount Asset':'0.1'};
 const third=review(blankModel(),[{...missingFee,'Fee asset':'SOL'},malformed,sol,sold]);
 assert.equal(third.count,1);
 assert.equal(report(third).causes['third-asset-fee'],1);
 assert.equal(report(third).causes['upstream-movement'],1);
 assert.equal(third.findings.find(f=>f.code==='upstream-movement').dependsOn,third.findings.find(f=>f.code==='third-asset-fee').id);
});

test('Bitpanda reuses explicitly assigned existing Earn positions after rename and restore',()=>{
 const model=manualEarn(),row=keyFor([stake])[0],baseline=JSON.stringify(model);
 const explicit={[row.streamId]:'rd4-audit-spot',[row.earnStreamId]:'rd4-audit-earn'};
 for(const name of ['Earn','Umbenannter Bestand']){
  model.accounts.find(a=>a.id===explicit[row.earnStreamId]).name=name;
  const pending=review(model,[stake]);
  assert.equal(pending.count,0);
  assert.equal(pending.decisions[0].role,'spot');
  const next=review(model,[stake],{[row.streamId]:explicit[row.streamId]});
  assert.equal(next.count,0);
  assert.equal(next.decisions[0].role,'earn');
  const plan=review(model,[stake],explicit);
  assert.equal(plan.count,1);
  assert.deepEqual(balances(plan.draft),{spot:'0.5',earn:'1.75'});
  assert.equal(plan.draft.accounts.length,2);
  const restored=safeImport(JSON.parse(backup(plan.draft,{includeHistory:true})));
  restored.accounts.find(a=>a.id===explicit[row.earnStreamId]).name='Späterer Name';
  const lots=replayJournalQuantities(restored,{includeCosts:true}).costs;
  assert.deepEqual(lots.get('earn').lots.map(l=>[l.date,l.quantityExact,l.costBasisExact]),
   [['2017-02-01','1.5','150'],['2017-02-02','0.25','25']]);
  assert.equal(lots.get('spot').costBasisExact,'50');
  const again=review(restored,[stake]);
  assert.equal(again.draft,restored);
  assert.equal(report(again).existing,1);
 }
 assert.equal(JSON.stringify(model),baseline);
});

test('Bitpanda counts a covered opening separately and keeps uncertain earlier ranges open',()=>{
 for(const [day,ends] of [['03',['end','end']],['03',['end','start']],['03',['unknown','unknown']],['05',['end','end']]]){
  const date='2017-02-'+day,covered=day==='03'&&ends.every(term=>term==='end');
  const model=manualPositions([
   {id:'cash',openingDate:date,boundary:ends[0],quantity:'150'},
   {id:'spot',openingDate:date,boundary:ends[1],quantity:'1'},
  ]);
  const result=review(model,[oneBuy,lateBuy]);
  assert.equal(report(result).openingIncluded,covered?1:0);
  assert.equal(result.count,covered?1:0);
  assert.deepEqual(balances(result.draft),covered?{cash:'50',spot:'2'}:{cash:'150',spot:'1'});
  assert.equal(result.findings.length,covered?0:2);
  if(!covered)assert.deepEqual(result.findings.map(f=>f.code),['overlap-open','upstream-movement']);
 }
});

test('Bitpanda preserves a proven credit on a credit-only gap but guards subsequent consumption',()=>{
 const rows=[firstReward,exactReward,bnbSale,independentReward];
 const result=review(blankModel(),rows);
 assert.equal(result.count,2);
 assert.deepEqual(result.draft.positions.map(p=>[p.symbol,p.quantityExact]).sort(),[['BNB','0.5'],['DOT','0.187500000000000001']]);
 assert.equal(report(result).causes['source-field-invalid'],1);
 assert.equal(report(result).causes['upstream-movement'],1);
 const next=review(result.draft,rows);
 assert.equal(next.count,0);
 assert.equal(report(next).existing,2);
 // A debit gap still holds stock consumption. The independently evidenced
 // credit changes the partial journal by its own exact amount.
 const debitGap={...bnbSale,'Amount Asset':'N/A',Timestamp:firstReward.Timestamp,'Transaction ID':'RD4-AUDIT-DEBIT'};
 const held=review(blankModel(),[debitGap,exactReward,bnbSale,independentReward]);
 assert.equal(held.count,2);
 assert.equal(report(held).causes['upstream-movement'],1);
});

test('Bitpanda keeps receipt amounts visible while holding dependent consumption and booking an independent reward',()=>{
 const result=review(blankModel(),[unresolvedFiat,laterFiat,oneBuy,cryptoCredit,independentReward]);
 assert.equal(result.count,1);
 assert.equal(report(result).causes['fee-treatment-open'],1);
 assert.equal(report(result).causes['upstream-movement'],1);
 assert.deepEqual(result.draft.positions.map(p=>[p.symbol,p.quantityExact]),[['DOT','0.187500000000000001']]);
 assert.equal(report(result).causes['deposit-funding-open'],1);
 assert.equal(report(result).causes['deposit-destination-open'],1);
 assert.equal(result.draft.bookings.some(b=>b.type==='buy'),false);
 const unfunded=review(blankModel(),[nativeTransfer,bnbSale,independentReward]);
 assert.equal(unfunded.count,1);
 assert.equal(report(unfunded).causes['upstream-movement'],1);
 assert.deepEqual(unfunded.draft.positions.map(p=>[p.symbol,p.quantityExact]),[['DOT','0.187500000000000001']]);
});

test('Bitpanda recognizes the consistent Earn export perspective and leaves a split reward target open',()=>{
 const start={...stake,'In/Out':'incoming'};
 const end={...stake,'Transaction ID':'RD4-AUDIT-UNSTAKE','Transaction Type':'transfer(unstake)','In/Out':'outgoing',
  'Amount Asset':'0.5',Timestamp:'2017-02-08T08:38:12Z'};
 const rows=[credit,oneBuy,{...start,'Amount Asset':'0.75'},end,end,independentReward];
 const result=review(corroboratedFunding(),rows);
 assert.equal(report(result).automatic,4);
 assert.deepEqual(result.draft.positions.filter(p=>p.symbol==='ETH').map(p=>[p.quantityExact,p.costBasisExact]).sort(),
  [['0.25','25'],['0.75','75']]);
 assert.equal(result.draft.bookings.filter(b=>b.type==='transfer').length,2);
 const unknown={...exactReward,Asset:'ETH','Product ID':'RD4-ETH',Timestamp:'2017-02-09T08:38:12Z'};
 const shadow=review(result.draft,[unknown,independentReward]);
 assert.equal(report(shadow).causes['reward-destination-open'],1);
 assert.equal(report(shadow).existing,1);
 assert.equal(shadow.draft,result.draft);
 const conflict=review(corroboratedFunding(),[credit,oneBuy,{...start,'Amount Asset':'0.75'},{...end,'In/Out':'incoming'},independentReward]);
 assert.equal(report(conflict).causes['staking-direction-conflict'],2);
});

test('Bitpanda distinguishes proven neutral movement and typed reconciliation limits',()=>{
 const neutral={...stake,'Amount Asset':'0',omitTax:false,'Tax Fiat':'0'};
 const zero=review(blankModel(),[neutral]);
 assert.equal(zero.count,0);
 assert.equal(report(zero).neutral,1);
 assert.deepEqual(zero.findings,[]);
 assert.equal(report(review(blankModel(),[{...neutral,Fee:'-'}])).neutral,0);
 for(const [row,code] of [
  [{...oneBuy,Fiat:'USD'},'non-eur-trade'],
  [{...bnbStake,Fee:'0.002','Fee asset':'BNB'},'fee-treatment-open'],
  [swapIn,'missing-swap-leg'],
 ])assert.equal(review(blankModel(),[row]).findings[0].code,code);
});

test('Bitpanda holds a crypto receipt with multiple plausible custody destinations',()=>{
 const ambiguousReward={...custodyDeposit,'Transaction ID':'RD4-AUDIT-REWARD-WALLET','Transaction Type':'reward'};
 const embedded=review(corroboratedFunding(),[credit,oneBuy,{...stake,'Amount Asset':'0.75'},custodyDeposit,ambiguousReward,independentReward]);
 assert.equal(embedded.count,3);
 assert.deepEqual(report(embedded).causes,{'deposit-destination-open':1,'reward-destination-open':1});
 assert.deepEqual(embedded.draft.positions.filter(p=>p.symbol==='ETH').map(p=>p.quantityExact).sort(),['0.25','0.75']);
 const saved=review(corroboratedFunding(),[credit,oneBuy,{...stake,'Amount Asset':'0.75'}]).draft;
 const isolated=review(saved,[custodyDeposit]);
 assert.equal(isolated.count,0);
 assert.equal(isolated.findings[0].code,'deposit-destination-open');
 assert.equal(isolated.draft,saved);
 const receipt=review(blankModel(),[custodyDeposit]);
 assert.equal(receipt.count,0);
 assert.equal(receipt.findings[0].code,'deposit-destination-open');
 const manual=manualEarn(),manualAuthority=keyFor([custodyDeposit])[0].streamId;
 const assigned=review(manual,[custodyDeposit],{[manualAuthority]:'rd4-audit-spot'});
 assert.equal(assigned.count,0);
 assert.equal(assigned.findings[0].code,'deposit-destination-open');
 assert.equal(assigned.draft,manual);
});

test('Bitpanda keeps late evidence open and records the chronological FIFO reference without retroactive writes',()=>{
 const later=[replayLateCash,replayLateBuy,replayLateSale];
 const before=review(corroboratedFunding(csv([replayLateCash])),later).draft;
 const snapshot=JSON.stringify(before);
 const incremental=review(before,[earlyCash,oneBuy,independentReward]);
 assert.equal(incremental.count,1);
 assert.deepEqual(report(incremental).causes,{'deposit-funding-open':1,'chronology-open':1});
 assert.equal(incremental.findings.filter(f=>f.afterBlocked).length,1);
 assert.deepEqual(incremental.draft.positions.filter(p=>p.symbol!=='DOT').map(p=>[p.symbol,p.quantityExact,p.costBasisExact]).sort(),
  [['ETH','0.5','40'],['EUR','220.625',null]]);
 assert.equal(JSON.stringify(before),snapshot);
 const early=review(corroboratedFunding(csv([earlyCash]),'100'),[earlyCash,oneBuy]).draft;
 const fullyOrdered=review(corroboratedFunding(csv([replayLateCash]),'250.625',early),later);
 assert.equal(fullyOrdered.count,2);
 assert.equal(fullyOrdered.draft.bookings.length,5);
 const eth=fullyOrdered.draft.positions.find(p=>p.symbol==='ETH');
 const fifo=replayJournalQuantities(fullyOrdered.draft,{includeCosts:true}).costs.get(eth.id);
 assert.deepEqual(fifo.lots.map(l=>[l.date,l.quantityExact,l.costBasisExact]),
  [['2017-02-03','0.5','50'],['2017-02-11','1','80']]);
 assert.equal(fifo.realizedPnLExact,'0');
 assert.equal(eth.costBasisExact,'130');
 assert.equal(fullyOrdered.draft.positions.find(p=>p.symbol==='EUR').quantityExact,'220.625');
 for(const stored of before.bookings){
  const replayed=fullyOrdered.draft.bookings.find(b=>b.id===stored.id);
  assert.equal(replayed.importSource.sourcePayload,stored.importSource.sourcePayload);
 }
 const manual=structuredClone(before),cash=manual.positions.find(p=>p.symbol==='EUR');
 executeTransaction(manual,{type:'deposit',id:'rd4-audit-manual',positionId:cash.id,date:'2017-02-13',quantity:'51'});
 const protectedBooking=manual.bookings.find(b=>b.id==='rd4-audit-manual');
 const blocked=review(manual,[earlyCash]);
 assert.equal(blocked.count,0);
 assert.equal(blocked.draft,manual);
 assert.deepEqual(blocked.draft.bookings.find(b=>b.id==='rd4-audit-manual'),protectedBooking);
});
