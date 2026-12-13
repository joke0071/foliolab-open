import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {reconcileAvalancheAtomicTransfer} from '../src/avalanche-atomic-evidence.js';
import {atomicDecimal,units} from '../src/decimal.js';
import {reconcileWalletHistory,replayWalletHistory} from '../src/wallet-history-core.js';
import {historyDays} from '../src/wallet-history-days.js';
import {acceptHistory,emptyWalletHistory} from '../src/wallet-history-state.js';
import {C,P,AVAX,atomicCase,END_BALANCES,independentStreams} from './card25-avalanche-atomic-fixture.mjs';

function freeze(value){
 if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}
 return value;
}

for(const direction of ['C-to-P','P-to-C'])test(direction+' uses both outpoint facts and matches independent native end balances',async()=>{
 const sample=freeze(atomicCase(direction)),result=await reconcileAvalancheAtomicTransfer(sample);
 assert.equal(result.status,'matched');
 const forward=direction==='C-to-P';
 const from=forward?C:P,to=forward?P:C,txid=(forward?'11':'22').repeat(32);
 assert.deepEqual(result.transfer,{
  key:JSON.stringify(['avax-atomic-v1','1',from,txid,forward?0:3,AVAX]),direction,sourceChainId:from,destinationChainId:to,
  transactionId:txid,outputIndex:forward?0:3,assetId:AVAX,amountAtomic:forward?'9007199254740993':'18446744073709551601',
  importTxid:'33'.repeat(32),exportFeeAtomic:forward?'7':'2',importFeeAtomic:forward?'3':'5'
 });
 const principal=result.events.filter(event=>event.type==='internal_transfer');
 assert.equal(principal.length,2);
 assert.equal(principal.reduce((total,event)=>{
  const raw=event.quantityBaseUnits,sign=raw.startsWith('-')?-1n:1n;
  return total+sign*units(atomicDecimal(raw.replace(/^-/,''),event.decimals));
 },0n),0n);
 const fees=result.events.filter(event=>event.type==='fee').map(({quantityBaseUnits,chainId})=>[chainId,quantityBaseUnits]);
 assert.deepEqual(fees,forward?[[P,'-3'],[C,'-7000000000']]:[[P,'-2'],[C,'-5000000000']]);

 const duplicate=structuredClone(sample);
 for(const observation of sample.observations){
  duplicate.observations.push({...structuredClone(observation),source:'z repeated observation'});
 }
 duplicate.observations.reverse();
 const repeat=await reconcileAvalancheAtomicTransfer(duplicate);
 assert.deepEqual(repeat,result);
 const {streams,ending}=independentStreams(direction);
 const replay=replayWalletHistory({streams,events:[...result.events,...repeat.events]});
 assert.equal(replay.events.length,4);
 assert.deepEqual(reconcileWalletHistory(replay,ending).map(item=>item.differenceBaseUnits),['0','0']);
 const last=historyDays({streams,events:replay.events}).filter(row=>row.date==='2026-01-02');
 assert.deepEqual(Object.fromEntries(last.map(row=>[row.chainId,row.quantityBaseUnits])),END_BALANCES[direction]);
});

test('equal value and fee on an independently observed other outpoint cannot fabricate an import',async()=>{
 const sample=atomicCase();
 sample.observations[1].importedInputs[0].transactionId='66'.repeat(32);
 const result=await reconcileAvalancheAtomicTransfer(freeze(sample));
 assert.deepEqual(result,{status:'outpoint-mismatch',transfer:null,events:[]});
 const {streams,ending}=independentStreams('C-to-P');
 const partialStreams=streams.map(stream=>({...stream,coverage:{...stream.coverage,status:'partial'}}));
 const replay=replayWalletHistory({streams:partialStreams,events:result.events});
 assert.deepEqual(replay.balances.map(row=>[row.quantityBaseUnits,row.knownDeltaBaseUnits]),[[null,'0'],[null,'0']]);
 assert.deepEqual(reconcileWalletHistory(replay,ending).map(row=>row.status),['unknown','unknown']);
});

const negatives=[
 ['missing import',sample=>sample.observations.pop(),'missing-counterpart'],
 ['missing export',sample=>sample.observations.shift(),'missing-counterpart'],
 ['wrong direction with equal amount',sample=>{
  const incoming=sample.observations[1];
  Object.assign(incoming,{chainId:C,counterpartyChainId:P,wallet:{...incoming.wallet,decimals:18,amountBaseUnits:'9007199254740990000000000'}});
 },'direction-mismatch'],
 ['competing imports',sample=>sample.observations.push({...sample.observations[1],txid:'77'.repeat(32),
  fee:{...sample.observations[1].fee,txid:'77'.repeat(32)}}),'conflicting-observations'],
 ['conflicting same-transaction fee',sample=>sample.observations.push({...sample.observations[1],
  fee:{...sample.observations[1].fee,amountAtomic:'4'}}),'conflicting-observations'],
 ['missing anchor',sample=>delete sample.anchors[P],'unmatched-anchor'],
 ['replacement hash at same height',sample=>sample.anchors[P].blockHash='66'.repeat(32),'unmatched-anchor'],
 ['old hash at another height',sample=>sample.anchors[P].blockHeight='20','unmatched-anchor'],
 ['unexecuted block',sample=>sample.anchors[P].finality='accepted','unmatched-anchor'],
 ['import before export',sample=>sample.anchors[P].timestamp='2026-01-01T00:00:00.000Z','unmatched-anchor'],
 ['unfinalized import',sample=>sample.observations[1].finality='confirmed','invalid-evidence'],
 ['outpoint index',sample=>sample.observations[1].importedInputs[0].outputIndex=1,'outpoint-mismatch'],
 ['noncanonical index',sample=>sample.observations[1].importedInputs[0].outputIndex=-0,'invalid-import-input'],
 ['another asset',sample=>sample.observations[1].importedInputs[0].assetId='33'.repeat(32),'asset-mismatch'],
 ['another C owner',sample=>sample.observations[0].wallet.ownerId='55'.repeat(20),'owner-mismatch'],
 ['another P owner in shared memory',sample=>sample.observations[0].exportedUTXOs[0]=
  sample.observations[0].exportedUTXOs[0].slice(0,-40)+'66'.repeat(20),'owner-mismatch'],
 ['P base output index offset omitted',sample=>{
  Object.assign(sample,atomicCase('P-to-C'));
  sample.observations[0].baseOutputCount=0;
 },'invalid-export-output'],
 ['unsigned amount beyond uint64',sample=>sample.observations[1].importedInputs[0].amountAtomic='18446744073709551616','invalid-import-input'],
 ['rounded imported nAVAX',sample=>sample.observations[1].importedInputs[0].amountAtomic='9007199254740992','atomic-amount-mismatch'],
 ['unsafe Number amount',sample=>sample.observations[1].importedInputs[0].amountAtomic=9007199254740992,'invalid-import-input'],
 ['one wei precision difference',sample=>sample.observations[0].wallet.amountBaseUnits='9007199254741000000000001','precision-mismatch'],
 ['mislabelled scale',sample=>sample.observations[0].wallet.decimals=9,'precision-mismatch'],
 ['missing fee receipt',sample=>delete sample.observations[0].fee,'unproven-fee'],
 ['unrelated fee receipt',sample=>sample.observations[0].fee.txid='77'.repeat(32),'unproven-fee'],
 ['fee paid by someone else',sample=>sample.observations[0].fee.ownerId='77'.repeat(20),'owner-mismatch'],
 ['fee not reconciled to observed debit',sample=>sample.observations[0].fee.amountAtomic='1','wallet-effect-mismatch'],
 ['unsupported aggregate import',sample=>sample.observations[1].importedInputs.push(sample.observations[1].importedInputs[0]),'invalid-import-input'],
 ['unsupported aggregate export',sample=>sample.observations[0].exportedUTXOs.push(sample.observations[0].exportedUTXOs[0]),'invalid-export-output']
];
for(const [label,damage,status] of negatives)test(label+' leaves no effects',async()=>{
 const sample=atomicCase();damage(sample);
 const result=await reconcileAvalancheAtomicTransfer(freeze(sample));
 assert.deepEqual(result,{status,transfer:null,events:[]});
 if(status==='conflicting-observations'){
  assert.deepEqual(await reconcileAvalancheAtomicTransfer({...sample,observations:[...sample.observations].reverse()}),result);
 }
});

test('explicitly evidenced zero fee has no fee effect',async()=>{
 const sample=atomicCase();
 const leg=sample.observations[1];
 leg.fee.amountAtomic='0';leg.wallet.amountBaseUnits='9007199254740993';
 const result=await reconcileAvalancheAtomicTransfer(sample);
 assert.equal(result.status,'matched');
 assert.equal(result.transfer.importFeeAtomic,'0');
 assert.equal(result.events.length,3);
});

test('source-only evidence never changes an existing portfolio, wallet history or journal',async()=>{
 const model=freeze({positions:[{id:'synthetic-position',quantity:'2'}],transactions:[],walletHistory:emptyWalletHistory()});
 const before=JSON.stringify(model),sample=atomicCase();
 const result=await reconcileAvalancheAtomicTransfer({...sample,model});
 assert.equal(result.status,'matched');
 assert.throws(()=>acceptHistory(model,{chain:'avax',events:result.events,streams:[]}),/Historie ist ungültig/);
 const missing=await reconcileAvalancheAtomicTransfer({...sample,model,observations:sample.observations.slice(0,1)});
 assert.deepEqual(missing.events,[]);
 assert.equal(JSON.stringify(model),before);
 for(const file of ['app.js','wallet-scan-update.js','wallet-history-state.js','model.js','transactions.js']){
  assert.doesNotMatch(readFileSync(new URL('../src/'+file,import.meta.url),'utf8'),/avalanche-atomic-evidence\.js/);
 }
});

for(const direction of ['C-to-P','P-to-C'])test(direction+' requires both isolated native balance proofs when supplied',async()=>{
 const sample=atomicCase(direction);
 const check=balances=>reconcileAvalancheAtomicTransfer({...sample,balances});
 const proof=independentStreams(direction);
 assert.equal((await check(proof)).balancesMatched,true);
 assert.equal((await check({streams:proof.streams,ending:[...proof.ending].reverse()})).balancesMatched,true);
 for(const change of [
  b=>b.ending[0].decimals=8, b=>b.streams[1].decimals=8, b=>delete b.ending[1].quantityBaseUnits,
  b=>b.ending.pop(), b=>b.ending[1]=b.ending[0], b=>b.streams[1]=b.streams[0],
  b=>b.ending[0].blockHash='ab'.repeat(32), b=>b.ending[0].source='',
  b=>b.ending[0].quantityBaseUnits=String(BigInt(b.ending[0].quantityBaseUnits)+1n),
  b=>b.streams[1].opening.beforeBlock='1', b=>b.streams[1].coverage.status='partial',
  b=>b.streams[0].opening.quantityBaseUnits='-1', b=>b.ending[1].accountId='ef'.repeat(20)
 ]){
  const altered=structuredClone(proof);change(altered);
  assert.deepEqual(await check(altered),{status:'balance-conflict',transfer:null,events:[]});
 }
});
