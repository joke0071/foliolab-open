import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectSonicWithdrawal} from '../src/sonic-staking-evidence.js';
import {rawQuantity} from '../src/wallet-history-days.js';

const original=JSON.parse(readFileSync(new URL('../docs/release-evidence/card25-sonic-archive.json',import.meta.url)));
const requestedAmount=2694536704583338127967708n;
const liquidAtWithdrawal=366655732712053763815540n;
const undelegated='0xd3bb4e423fbea695d16b982f9f682dc5f35152e5411646a8a5a79a6b02ba8d57';
const withdrawn='0x94ffd6b85c71b847775c89ef6496b93cee961bdc6ff827fd117f174f06f745ae';
const delegated='0x9a8f44850296624dadfd9c246d17e47171d35727a181bd090aa14bbbe00238bb';
const address=value=>'0x'+value.slice(-40);
const decimal=value=>BigInt(value).toString();
const words=hex=>hex.slice(2).match(/.{64}/g).map(value=>BigInt('0x'+value));
const locator=log=>[log.blockHash,log.transactionHash,log.logIndex];

function requestAt(evidence,anchor){
 const {block}=anchor;
 const [epoch,time,amount]=words(anchor.withdrawalRequest);
 const pinned=contract=>({atBlockHash:block.hash,contract});
 const source=pinned(evidence.sfc),constantsAddress=address(anchor.constantsAddress);
 return inspectSonicWithdrawal({chainId:decimal(evidence.chainId),contract:evidence.sfc,
  block:{number:decimal(block.number),timestamp:decimal(block.timestamp),hash:block.hash},
  source:{...source,constantsAddress,implementation:address(anchor.implementationSlot),runtimeSHA256:anchor.runtimeSHA256},
  request:{...source,owner:evidence.delegator,validatorId:evidence.validatorId,requestId:evidence.requestId,
   epoch:String(epoch),time:String(time),amountAtomic:String(amount)},
  validator:{...source,validatorId:evidence.validatorId,deactivatedTime:decimal(anchor.validatorDeactivation[0]),
   deactivatedEpoch:decimal(anchor.validatorDeactivation[1])},
  periods:{...pinned(constantsAddress),seconds:decimal(anchor.withdrawalPeriodTime),epochs:decimal(anchor.withdrawalPeriodEpochs)},
  epoch:{...source,value:decimal(anchor.currentEpoch)}});
}

function inspectRecordedLifecycle(evidence){
 const {beforeRequest,requested,beforeWithdrawal,withdrawn:after}=evidence.anchors;
 assert.ok(beforeRequest&&requested&&beforeWithdrawal&&after,'all four archive anchors are needed');
 assert.ok(BigInt(evidence.finalizedReference.number)>BigInt(after.block.number),'finalized reference must follow both receipts');
 const receipts=[evidence.receipts.request,evidence.receipts.withdrawal];
 for(const [parent,child,receipt] of [[beforeRequest,requested,receipts[0]],[beforeWithdrawal,after,receipts[1]]]){
  assert.equal(child.block.parentHash,parent.block.hash,'parent and child must be canonical neighbours');
  assert.equal(BigInt(child.block.number)-BigInt(parent.block.number),1n);
  assert.equal(receipt.blockHash,child.block.hash,'receipt must match the archived block');
  assert.equal(receipt.blockNumber,child.block.number);
  assert.equal(receipt.status,'0x1');
  assert.ok(receipt.logs.every(log=>!log.removed&&log.blockHash===receipt.blockHash&&log.blockNumber===receipt.blockNumber
   &&log.transactionHash===receipt.transactionHash&&log.transactionIndex===receipt.transactionIndex),'removed or mismatched log');
  assert.equal(new Set(receipt.logs.map(log=>log.logIndex)).size,receipt.logs.length,'duplicate receipt log');
 }
 const lifecycle=receipts.flatMap(r=>r.logs.filter(log=>log.address===evidence.sfc&&[undelegated,withdrawn].includes(log.topics[0])));
 assert.deepEqual(lifecycle.map(log=>log.topics[0]),[undelegated,withdrawn]);
 const [request,payment]=lifecycle;
 for(const log of lifecycle){
  assert.equal(address(log.topics[1]),evidence.delegator,'log belongs to a different delegator');
  assert.equal(decimal(log.topics[2]),evidence.validatorId);
  assert.equal(decimal(log.topics[3]),evidence.requestId);
 }
 assert.deepEqual(evidence.matchingLifecycleLogs.map(locator),lifecycle.map(locator),'one canonical generation within the observed interval');
 assert.ok(evidence.matchingLifecycleLogs.every(log=>log.removed===false));
 return {beforeRequest,requested,beforeWithdrawal,after,request,payment};
}

test('public Sonic archive separates an open request, maturity, paid principal and native balance',()=>{
 const {beforeRequest,requested,beforeWithdrawal,after,request,payment}=inspectRecordedLifecycle(original);
 const states=Object.values(original.anchors).map(anchor=>requestAt(original,anchor));
 assert.deepEqual(states.map(s=>s.status),['no-current-request','waiting','mature-pending','no-current-request']);
 assert.ok(states.every(s=>s.paymentEvidence==='not-assessed'));
 assert.equal(states[1].requestAmountAtomic,String(requestedAmount));
 assert.equal(states[2].requestAmountAtomic,String(requestedAmount));
 assert.deepEqual(states[2].maturity,{base:'earlier-validator-deactivation',releaseTime:'1793813805',releaseEpoch:'100701',
  timeSatisfied:true,epochSatisfied:true});
 assert.equal(BigInt(beforeRequest.delegatorBalance),78423438817600596643473n);
 assert.equal(BigInt(beforeRequest.stakeAtValidator),requestedAmount);
 assert.equal(BigInt(requested.delegatorBalance),BigInt(beforeRequest.delegatorBalance));
 assert.equal(BigInt(requested.stakeAtValidator),0n);
 assert.deepEqual(words(request.data),[requestedAmount]);
 assert.deepEqual(words(payment.data),[requestedAmount,0n]);
 assert.deepEqual([BigInt(beforeWithdrawal.delegatorBalance),BigInt(after.delegatorBalance)],
  [liquidAtWithdrawal,liquidAtWithdrawal]);
 assert.equal(rawQuantity(String(requestedAmount),original.decimals),'2694536.704583338127967708');
 assert.equal(rawQuantity(String(liquidAtWithdrawal),original.decimals),'366655.73271205376381554');

 const {withdrawal}=original.receipts;
 const legs=original.withdrawalTraceValueCallsTouchingDelegator;
 assert.equal(new Set(legs.map(leg=>leg.traceAddress.join('.'))).size,5);
 assert.ok(legs.every(leg=>leg.callType==='call'));
 const [incoming,...restaked]=legs;
 assert.deepEqual([incoming.from,incoming.to,BigInt(incoming.value)],[original.sfc,original.delegator,requestedAmount]);
 const destinations=[[15,1000000000000000000000000n],[18,694536704583338127967708n],
  [16,500000000000000000000000n],[17,500000000000000000000000n]];
 const stakeLogs=withdrawal.logs.filter(log=>log.address===original.sfc&&log.topics[0]===delegated);
 assert.equal(stakeLogs.length,destinations.length);
 assert.equal(restaked.length,destinations.length);
 for(const [i,[validator,amount]] of destinations.entries()){
  const leg=restaked[i],log=stakeLogs[i];
  assert.deepEqual([leg.from,leg.to,BigInt(leg.value),BigInt('0x'+leg.input.slice(10))],
   [original.delegator,original.sfc,amount,BigInt(validator)]);
  assert.deepEqual([address(log.topics[1]),BigInt(log.topics[2]),...words(log.data)],[original.delegator,BigInt(validator),amount]);
  assert.equal(BigInt(after.destinationStakes[validator])-BigInt(beforeWithdrawal.destinationStakes[validator]),amount);
 }
 const transferredOut=restaked.reduce((sum,leg)=>sum+BigInt(leg.value),0n);
 assert.equal(BigInt(beforeWithdrawal.delegatorBalance)+BigInt(incoming.value)-transferredOut,BigInt(after.delegatorBalance));
 assert.deepEqual(Object.values(original.receipts).map(receipt=>[
  BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice),receipt.payerIsProtocolContract]),
  [[21691838175000000n,false],[36001599480000000n,false]]);
});

test('synthetic corruptions of the transcript cannot qualify the historical lifecycle',()=>{
 for(const [change,error] of [
  [copy=>{copy.receipts.withdrawal.logs.push(copy.receipts.withdrawal.logs[0]);},/duplicate receipt log/],
  [copy=>{copy.anchors.withdrawn.block.hash='0x'+'a'.repeat(64);},/receipt must match/],
  [copy=>{copy.receipts.withdrawal.logs[0].removed=true;},/removed or mismatched log/],
  [copy=>{copy.receipts.withdrawal.logs[0].topics[1]='0x'+'a'.repeat(64);},/different delegator/],
  [copy=>{delete copy.anchors.beforeWithdrawal;},/four archive anchors/],
  [copy=>{copy.matchingLifecycleLogs.pop();},/one canonical generation/],
 ]){
  const copy=structuredClone(original);
  change(copy);
  assert.throws(()=>inspectRecordedLifecycle(copy),error);
 }
});
