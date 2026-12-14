import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel,safeImport,backup} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {prepareBitpandaSourcePlan,previewBitpandaImport} from '../src/bitpanda-import.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {credit,csv,stake,missingFee,swapIn,independentReward} from './ap43-rd4-fixture.mjs';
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
 const single=manualPositions([usd,eur,cash]),before=structuredClone(single.positions[0]);
 const plan=review(single,rows);
 assert.equal(plan.count,2);
 assert.equal(plan.decisions.length,0);
 assert.deepEqual(balances(plan.draft),{usd:'0.125',eur:'1',cash:'150.625'});
 assert.deepEqual(plan.draft.positions.find(p=>p.id==='usd'),before);
 const only=review(manualPositions([usd,cash]),rows);
 assert.equal(only.count,1);
 assert.deepEqual(balances(only.draft),{usd:'0.125',cash:'250.625'});
 assert.equal(only.findings[0].code,'position-incompatible');
 const two=manualPositions([usd,eur,{id:'eur2'},cash]);
 const ambiguous=review(two,rows);
 assert.equal(ambiguous.count,1);
 assert.equal(report(ambiguous).open,1);
 assert.deepEqual(ambiguous.decisions[0].accounts.map(a=>a.id),['rd4-audit-eur','rd4-audit-eur2']);
 assert.equal(review(two,rows,{[trade.streamId]:'rd4-audit-usd'}).count,1);
 assert.deepEqual(balances(review(two,rows,{[trade.streamId]:'rd4-audit-eur2'}).draft),{usd:'0.125',eur:'0',eur2:'1',cash:'150.625'});
 const principal=keyFor(rows)[0].streamId;
 for(const [id,expected] of [['usd',1],['eur',2]]){
  assert.equal(previewBitpandaImport(single,[csv(rows)],{[trade.streamId]:id,[principal]:'cash'},options).ready,expected);
 }
});

test('Bitpanda keeps a malformed fiat reference visible and rejects the same principal defect',()=>{
 const plan=review(blankModel(),[fiatPlaceholder,badCrypto]);
 assert.equal(plan.count,1);
 assert.equal(plan.draft.positions[0].quantityExact,'250.625');
 assert.equal(plan.findings[0].code,'source-field-invalid');
 assert.deepEqual(report(plan),{automatic:1,existing:0,openingIncluded:0,neutral:0,open:1,causes:{'source-field-invalid':1}});
 assert.ok(inspect([fiatPlaceholder]).findings.some(f=>f.message.startsWith('Amount Asset: Zahl nicht exakt lesbar')));
 const row=keyFor([fiatPlaceholder])[0];
 const direct=previewBitpandaImport(manualPositions([{id:'cash'}]),[csv([fiatPlaceholder])],{[row.streamId]:'cash'},options);
 assert.equal(direct.ready,1);
 assert.equal(direct.simulated.positions[0].quantityExact,'250.625');
});

test('Bitpanda separates placeholder graph keys and retains an actual third-asset fee edge',()=>{
 const malformed={...independentReward,Timestamp:missingFee.Timestamp,'Transaction ID':'RD4-AUDIT-INVALID-ASSET',Asset:'-'};
 const sol={...independentReward,Asset:'SOL','Product ID':'RD4-SOL',Timestamp:missingFee.Timestamp};
 for(const marker of ['', '-', 'N/A']){
  const plan=review(blankModel(),[{...missingFee,'Fee asset':marker},malformed,sol]);
  assert.equal(plan.count,0);
  assert.match(plan.reports[0].blocked,/Fee asset: Betragswährung/);
  assert.equal(plan.draft.bookings.length,0);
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

test('Bitpanda books independent credits without using them to cover a purchase across missing fiat evidence',()=>{
 const result=review(blankModel(),[unresolvedFiat,laterFiat,oneBuy,cryptoCredit]);
 assert.equal(result.count,2);
 assert.equal(report(result).causes['fee-treatment-open'],1);
 assert.equal(report(result).causes['upstream-movement'],1);
 assert.deepEqual(result.draft.positions.map(p=>[p.symbol,p.quantityExact]).sort(),[['BNB','0.5'],['EUR','95']]);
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
 const result=review(blankModel(),rows);
 assert.equal(report(result).automatic,5);
 assert.deepEqual(result.draft.positions.filter(p=>p.symbol==='ETH').map(p=>[p.quantityExact,p.costBasisExact]).sort(),
  [['0.25','25'],['0.75','75']]);
 assert.equal(result.draft.bookings.filter(b=>b.type==='transfer').length,2);
 const unknown={...exactReward,Asset:'ETH','Product ID':'RD4-ETH',Timestamp:'2017-02-09T08:38:12Z'};
 const shadow=review(result.draft,[unknown,independentReward]);
 assert.equal(report(shadow).causes['reward-destination-open'],1);
 assert.equal(report(shadow).existing,1);
 assert.equal(shadow.draft,result.draft);
 const conflict=review(blankModel(),[credit,oneBuy,{...start,'Amount Asset':'0.75'},{...end,'In/Out':'incoming'},independentReward]);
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
 const embedded=review(blankModel(),[credit,oneBuy,{...stake,'Amount Asset':'0.75'},custodyDeposit,ambiguousReward,independentReward]);
 assert.equal(embedded.count,4);
 assert.deepEqual(report(embedded).causes,{'deposit-destination-open':1,'reward-destination-open':1});
 assert.deepEqual(embedded.draft.positions.filter(p=>p.symbol==='ETH').map(p=>p.quantityExact).sort(),['0.25','0.75']);
 const saved=review(blankModel(),[credit,oneBuy,{...stake,'Amount Asset':'0.75'}]).draft;
 const isolated=review(saved,[custodyDeposit]);
 assert.equal(isolated.count,0);
 assert.equal(isolated.findings[0].code,'deposit-destination-open');
 assert.equal(isolated.draft,saved);
 const receipt=review(blankModel(),[custodyDeposit]).draft;
 const laterStake={...stake,'Amount Asset':'0.25',Timestamp:'2017-02-11T08:38:12Z'};
 const reclassified=review(receipt,[laterStake]).draft;
 assert.equal(reclassified.bookings.length,2);
 const repeat=review(reclassified,[custodyDeposit]);
 assert.equal(report(repeat).existing,0);
 assert.equal(repeat.findings[0].code,'deposit-destination-open');
 assert.equal(repeat.draft,reclassified);
 const manual=manualEarn(),manualAuthority=keyFor([custodyDeposit])[0].streamId;
 const assigned=review(manual,[custodyDeposit],{[manualAuthority]:'rd4-audit-spot'});
 assert.equal(assigned.count,0);
 assert.equal(assigned.findings[0].code,'deposit-destination-open');
 assert.equal(assigned.draft,manual);
});

test('Bitpanda keeps late evidence open and records the chronological FIFO reference without retroactive writes',()=>{
 const later=[replayLateCash,replayLateBuy,replayLateSale];
 const before=review(blankModel(),later).draft;
 const snapshot=JSON.stringify(before);
 const incremental=review(before,[earlyCash,oneBuy,independentReward]);
 assert.equal(incremental.count,1);
 assert.deepEqual(report(incremental).causes,{'chronology-open':2});
 assert.equal(incremental.findings.filter(f=>f.afterBlocked).length,1);
 assert.deepEqual(incremental.draft.positions.filter(p=>p.symbol!=='DOT').map(p=>[p.symbol,p.quantityExact,p.costBasisExact]).sort(),
  [['ETH','0.5','40'],['EUR','220.625',null]]);
 assert.equal(JSON.stringify(before),snapshot);
 const fullyOrdered=review(blankModel(),[...later,earlyCash,oneBuy]);
 assert.equal(fullyOrdered.count,5);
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

test('conflicting staking evidence cannot resolve the destination of subsequent credits',()=>{
 const reward={...independentReward,Asset:'ETH','Product ID':'RD4-ETH','Transaction ID':'RD4-CONFLICT-REWARD'};
 const alternate={...custodyDeposit,'Transaction ID':stake['Transaction ID']};
 for(const pair of [[stake,alternate],[alternate,stake],[stake,{...stake,'Amount Asset':'2'}]]){
  const rows=[...pair,custodyDeposit,reward,independentReward];
  const result=review(blankModel(),rows);
  assert.deepEqual(report(result).causes,{'source-conflict':1,'deposit-destination-open':1,'reward-destination-open':1});
  assert.equal(result.count,1);
  assert.deepEqual(result.draft.positions.map(p=>p.symbol),['DOT']);
  const restored=safeImport(JSON.parse(backup(result.draft)),{migrate:true});
  const again=review(restored,rows);
  assert.equal(again.count,0);
  assert.deepEqual(report(again).causes,report(result).causes);
  assert.deepEqual(again.draft.bookings,restored.bookings);
 }
});
