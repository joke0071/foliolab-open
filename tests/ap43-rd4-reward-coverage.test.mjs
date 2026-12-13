import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {checkBitpandaRewardCoverage} from '../tools/bitpanda-reward-coverage.mjs';
import {credit,purchase,stake,reward,swapOut,swapIn,csv} from './ap43-rd4-fixture.mjs';

const account='lab-account', reference='LAB-ICE-REWARD';
const from='2031-08-19T13:00:00Z', at='2031-08-19T15:00:00Z', to='2031-08-19T18:00:00Z';
const quantity='0.375000000000000001';
const rewardRow={...reward,'Transaction ID':reference,Asset:'ETH','Product ID':'RD4-ETH',
 Timestamp:at,'Amount Asset':quantity,Fee:'0','Tax Fiat':'0',omitTax:false};
const secondReward={...rewardRow,'Transaction ID':'LAB-PINE-REWARD',Timestamp:'2031-08-19T15:15:00Z','Amount Asset':'0.375'};
const otherRows=[credit,purchase,stake].map((row,i)=>({...row,Timestamp:`2031-08-18T${10+i}:00:00Z`}));
const inspect=(rows,name='synthetic.csv')=>inspectCSVBytes(new TextEncoder().encode(csv(rows)),{name});
function example(){
 const wallet=(id,role,opening,closing)=>({account,id,role,identitySource:'lab-wallet-registry',
  opening:{at:from,quantity:opening,source:'lab-opening-statement'},
  closing:{at:to,quantity:closing,source:'lab-closing-statement'}});
 return {version:1,account,csvAccountVerified:true,windows:[{
  account,asset:'ETH',from,to,walletInventoryComplete:true,movementsComplete:true,
  source:{kind:'account-wallet-records',independentOfCsv:true,reference:'lab-wallet-operations'},
  wallets:[wallet('lab-wallet-spot','spot','2.5','2.625'),wallet('lab-wallet-earn','earn','1.5','1.875000000000000001')],
  movements:[
   {id:'lab-earn-credit-1',wallet:'lab-wallet-earn',at,balanceChanged:true,delta:quantity,reference,kind:'reward',fee:'0',tax:'0'},
   {id:'lab-spot-debit',wallet:'lab-wallet-spot',at,balanceChanged:true,delta:'-0.25'},
   {id:'lab-spot-credit',wallet:'lab-wallet-spot',at:secondReward.Timestamp,balanceChanged:true,
    delta:'0.375',reference:secondReward['Transaction ID'],kind:'reward',fee:'0',tax:'0'},
  ],
 }]};
}
const documents=[inspect([...otherRows,rewardRow,secondReward])];
const check=(change=()=>{},inputs=documents,model=blankModel())=>{
 const manifest=example();
 change(manifest.windows[0],manifest);
 return checkBitpandaRewardCoverage(inputs,manifest,model);
};
const outcome=result=>result.operations.map(({status,reason,picker,softwareGap})=>[status,reason,picker,softwareGap]);

test('independent linked wallet postings and checked historical anchors expose the picker gap per distinct reward',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const manifest=example(),manifestBefore=JSON.stringify(manifest);
 const input=[...documents,inspect([rewardRow],'again.csv')];
 const report=checkBitpandaRewardCoverage(input,manifest,model);
 assert.deepEqual(outcome(report),Array(2).fill(['firm-booking','linked-wallet-reward','reward-destination-open',true]));
 assert.deepEqual(report.summary,{operations:2,sourceRows:3,older:0,invalidTime:0,firmBooking:2,quantitiesOnly:0,
  missingEvidence:0,softwareGap:2,pickerDestinationOpen:2,
  reasons:{'linked-wallet-reward':2}});
 assert.deepEqual(report.operations.map(row=>row.role),['earn','spot']);
 assert.deepEqual(report.operations[0].controls,[
  {role:'spot',observedDelta:'0.125',listedDelta:'0.125'},
  {role:'earn',observedDelta:'0.375000000000000001',listedDelta:'0.375000000000000001'},
 ]);
 assert.equal(JSON.stringify(model),before);
 assert.equal(JSON.stringify(manifest),manifestBefore);
});

test('unlinked quantity windows and same-time postings never select a destination',()=>{
 const cases=[
  [w=>delete w.movements[0].reference,'operation-reference-missing'],
  [w=>{delete w.movements[0].reference;delete w.movements[2].reference;},'operation-reference-missing'],
  [w=>{w.movementsComplete=false;w.movements=[];},'wallet-history-incomplete'],
  [w=>{w.movements[0].kind='unspecified';},'reward-role-unproven'],
  [w=>{delete w.movements[0].fee;},'fee-or-tax-open'],
  [w=>{delete w.movements[0].tax;},'fee-or-tax-open'],
  [w=>{delete w.wallets[1].opening;},'historical-wallet-balance-missing'],
  [w=>{w.wallets[1].closing.at='2031-08-20T18:00:00Z';},'historical-wallet-balance-missing'],
  [w=>{w.walletInventoryComplete=false;},'competing-wallets-unproven'],
 ];
 for(const [change,reason] of cases){
  const [row]=check(change).operations;
  assert.deepEqual([row.status,row.reason,row.role,row.softwareGap],['quantities-only',reason,undefined,false]);
 }
 const withoutOpenings=w=>{delete w.wallets[0].opening;delete w.wallets[1].opening;};
 const report=check(withoutOpenings);
 assert.equal(report.summary.quantitiesOnly,2);
 assert.deepEqual(report.operations[0].controls,[]);
 assert.equal(report.operations[0].linkedMovementQuantity,quantity);
 const noLink=check(w=>{withoutOpenings(w);w.movements=[];});
 assert.equal(noLink.summary.missingEvidence,2);
});

test('only booked wallet movements qualify and a restaked reward stays in its proved wallet',()=>{
 const pending=check(w=>{w.movements[0].balanceChanged=false;});
 assert.equal(pending.operations[0].reason,'wallet-movement-not-proven-booked');
 assert.equal(pending.operations[0].linkedMovementQuantity,undefined);
 assert.equal(pending.summary.softwareGap,0);
 const sentinel=check(w=>{w.wallets[1].closing.quantity='-1';});
 assert.equal(sentinel.operations[0].reason,'historical-wallet-balance-missing');
 assert.equal(sentinel.operations[0].linkedMovementQuantity,quantity);
 const notification=check(w=>{
  for(const wallet of w.wallets){
   wallet.identitySource='lab-historical-notification';
   delete wallet.closing;
  }
  w.movements=[];
 });
 assert.equal(notification.summary.missingEvidence,2);
 const restaked=check(w=>{
  w.movements[1].delta=quantity;
  w.wallets[0].closing.quantity='3.250000000000000001';
 });
 assert.deepEqual(restaked.operations.map(row=>row.role),['earn','spot']);
});

test('copies, product-only and foreign wallets, overlapping windows and exact contradictions fail closed',()=>{
 const cases=[
  [w=>{w.source.kind='standard-csv';},'independent-wallet-source-missing'],
  [w=>{w.source.independentOfCsv=false;},'independent-wallet-source-missing'],
  [w=>{w.wallets[1].id='RD4-ETH';delete w.wallets[1].identitySource;},'wallet-identity-unproven'],
  [w=>{w.wallets[1].account='somebody-else';},'wallet-identity-unproven'],
  [(w,m)=>m.windows.push(structuredClone(w)),'overlapping-wallet-windows'],
  [w=>{w.wallets[1].closing.quantity='1.875';},'wallet-balances-disagree'],
  [w=>{w.movements[0].at='2031-08-19T15:00:01Z';},'wallet-operation-conflict'],
  [w=>{w.movements[0].reference=secondReward['Transaction ID'];w.movements[2].reference=reference;
   w.movements[2].at=at;},'wallet-operation-conflict'],
  [w=>{w.movements[1].reference=reference;},'wallet-operation-conflict'],
  [w=>{w.movements[1].id=w.movements[0].id;},'invalid-or-duplicate-wallet-movement'],
  [w=>{w.movements[0].at=from;},'invalid-or-duplicate-wallet-movement'],
 ];
 for(const [change,reason] of cases){
  const [row]=check(change).operations;
  assert.deepEqual([row.status,row.reason,row.softwareGap],['missing-evidence',reason,false]);
 }
 const revised={...rewardRow,'Amount Asset':'0.5'};
 assert.equal(check(()=>{},[...documents,inspect([revised],'revision.csv')]).operations
  .find(row=>row.occurrences.length===2).reason,'source-row-conflict-or-invalid');
});

test('firm evidence and product status stay separate, with a Vienna boundary and out-of-scope operations',()=>{
 const referenceOnly=check(()=>{},[inspect([rewardRow,secondReward])]);
 assert.deepEqual(outcome(referenceOnly),Array(2).fill(['firm-booking','linked-wallet-reward','proposed-target-unverified',false]));
 const prior=planBookingFileSelection(blankModel(),[inspect([rewardRow])],{accounts:{},transfers:{}}).draft;
 const again=check(()=>{},documents,prior);
 assert.equal(again.operations[0].picker,'existing-target-unverified');
 assert.equal(again.operations[0].existingPickerFinding,'reward-destination-open');
 assert.equal(again.summary.pickerDestinationOpen,2);
 assert.equal(again.summary.softwareGap,1);
 const cutoffRows=[
  {...rewardRow,'Transaction ID':'LAB-BEFORE',Timestamp:'2020-12-31T22:59:59.999Z'},
  {...rewardRow,'Transaction ID':'LAB-FROM',Timestamp:'2021-01-01T00:00:00+01:00'},
  {...rewardRow,'Transaction ID':'LAB-INVALID',Timestamp:'2021-01-01T00:00:00'},
  {...rewardRow,'Transaction ID':'LAB-TRANSFER','Transaction Type':'deposit'},
  {...purchase,'Transaction ID':'LAB-TRADE-RECEIPT',Timestamp:at},
 ];
 const counts=check(()=>{},[inspect(cutoffRows)]).summary;
 assert.deepEqual([counts.operations,counts.older,counts.invalidTime,counts.missingEvidence],[2,1,1,2]);
 const feeRow={...rewardRow,Fee:'0.125','Fee asset':'ETH'};
 assert.equal(check(()=>{},[inspect([...otherRows,feeRow])]).operations[0].reason,'fee-or-tax-open');
 const positionless={...rewardRow,Timestamp:'2031-08-19T15:00:00+00:00',Fee:'-',omitTax:true};
 assert.equal(check(()=>{},[inspect([...otherRows,positionless])]).summary.firmBooking,1);
});

test('a swap sharing the reward reference or overlapping controls cannot establish a wallet target',()=>{
 const swap=[swapOut,swapIn].map(row=>({...row,'Transaction ID':reference,Timestamp:at}));
 for(const rows of [[rewardRow,...swap],[...swap,rewardRow]]){
  const result=check(()=>{},[inspect(rows)]);
  assert.equal(result.summary.firmBooking,0);
  assert.equal(result.operations[0].reason,'source-row-conflict-or-invalid');
 }
 const withLaterWindow=start=>check((w,m)=>{
  const later=structuredClone(w);
  later.from=start;
  later.to='2031-08-19T19:00:00Z';
  later.movements=[];
  for(const wallet of later.wallets){
   wallet.opening.at=later.from;
   wallet.closing={...wallet.opening,at:later.to};
  }
  m.windows.push(later);
 });
 const partial=withLaterWindow('2031-08-19T17:00:00Z');
 assert.equal(withLaterWindow(to).summary.firmBooking,2);
 assert.equal(partial.summary.firmBooking,0);
 assert.equal(partial.operations[0].reason,'overlapping-wallet-windows');
});

test('a file currency hold is not a reward destination gap',()=>{
 const bad={...purchase,'Asset market price currency':'-'};
 const result=check(()=>{},[inspect([bad,stake,rewardRow])]);
 assert.equal(result.pickerPackageBlocked,true);
 assert.equal(result.summary.firmBooking,1);
 assert.equal(result.operations[0].picker,'not-compared');
 assert.equal(result.summary.softwareGap,0);
});

test('the offline CLI uses the standard CSV entry point and emits aggregate counts by default',()=>{
 const dir=mkdtempSync(join(tmpdir(),'foliolab-rd4-wallet-'));
 try{
  const manifest=join(dir,'evidence.json'),original=join(dir,'original.csv'),model=join(dir,'hand-off.json');
  writeFileSync(manifest,JSON.stringify(example()));
  writeFileSync(original,csv([...otherRows,rewardRow,secondReward]));
  writeFileSync(model,JSON.stringify(blankModel()));
  const inputs=[manifest,original,model],before=inputs.map(path=>readFileSync(path));
  const cli='tools/bitpanda-reward-coverage.mjs';
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,...args,manifest,original],{encoding:'utf8'}));
  const aggregate=run();
  assert.equal(aggregate.summary.softwareGap,2);
  assert.equal(aggregate.operations,undefined);
  for(const value of [account,reference,quantity,original,'lab-wallet-earn'])assert.ok(!JSON.stringify(aggregate).includes(value));
  assert.deepEqual(run('--details','--model',model).operations.map(row=>row.picker),
   ['reward-destination-open','reward-destination-open']);
  assert.deepEqual(inputs.map(path=>readFileSync(path)),before);
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
});
