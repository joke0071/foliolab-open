import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {previewSpecialChainHistory} from '../src/special-chain-history.js';
import {delegationCase} from './card25-avax-delegation-fixture.mjs';
import {C_OWNER,C,AVAX} from './card25-avalanche-atomic-fixture.mjs';

const position={wallet:{enabled:true,chain:'evm',chainId:43114,decimals:18,address:'0x'+C_OWNER}};
const preview=evidence=>previewSpecialChainHistory(position,{version:1,kind:'avalanche',evidence});
test('P-chain: all original stake outputs identified by index, reward distinct, no mutation or double count',async()=>{
 const e=delegationCase(),before=structuredClone(e);
 const result=await preview(e);
 assert.equal(result.status,'matched');
 const d=result.delegation;
 assert.equal(d.txid,e.stake.txid);
 assert.deepEqual(d.outputs.map(o=>[o.outputIndex,o.amountAtomic]),[[1,'30000000001'],[2,'9007199254740993']]);
 assert.equal(d.principalAtomic,'9007229254740994');
 assert.equal(d.reward.amountAtomic,'17');
 assert.equal(d.reward.outputIndex,3);
 assert.equal(new Set([...d.outputs,d.reward].map(o=>o.key)).size,3);
 assert.deepEqual(await preview(e),result);
 assert.deepEqual(e,before);
 e.snapshot.utxos.reverse();
 assert.deepEqual(await preview(e),result);
 delete e.reward;
 assert.equal((await preview(e)).delegation.reward,null);
});
test('P-chain: no partial sum, guessed principal, ambiguous reward or stale result survives a broken proof',async()=>{
 for(const change of [
  e=>{delete e.stake;},e=>{delete e.snapshot;},e=>{e.snapshot.utxos=[];},e=>e.snapshot.utxos.pop(),
  e=>e.snapshot.utxos.push(e.snapshot.utxos[0]),e=>{e.snapshot.utxos[1]=e.snapshot.utxos[0];},
  e=>{e.snapshot.utxos[0]=e.reward.utxos[0];}, e=>{e.stake.signedHex+='00';},
  e=>{e.stake.txid='77'.repeat(32);}, e=>{e.snapshot.sourceChainId=C;},
  e=>{e.snapshot.timestamp='1799999999';},e=>{e.snapshot.finality='pending';},
  e=>{e.reward.method='platform.getUTXOs';},e=>{e.reward.chainId=C;},
  e=>{e.snapshot.utxos[0]=e.snapshot.utxos[0].replace('0020000000000001','0020000000000002');},
  e=>{e.snapshot.utxos[0]=e.snapshot.utxos[0].replace('00000002'+AVAX,'00000001'+AVAX);},
  e=>{e.snapshot.utxos[0]=e.snapshot.utxos[0].replace(AVAX,'ff'.repeat(32));},
  e=>{e.snapshot.utxos[0]=e.snapshot.utxos[0].replace(e.stake.txid,'01'.repeat(32));},
  e=>{e.snapshot.utxos[0]=e.snapshot.utxos[0].slice(0,-2)+'ff';},
  e=>{e.reward.utxos=e.snapshot.utxos;},e=>{e.reward.utxos=[e.snapshot.utxos[1]];},
  e=>{e.reward.txid='33'.repeat(32);},e=>{e.scope.cOwnerId='00'.repeat(20);}
 ]){
  const e=delegationCase();change(e);
  const before=structuredClone(e),r=await preview(e);
  assert.notEqual(r.status,'matched',String(change));
  assert.equal(r.delegation,undefined);
  assert.deepEqual(e,before);
 }
});

test('rehashed invalid stake bytes cannot move the base output offset, asset, owner or weight',async()=>{
 for(const alter of [
  h=>h.replace('0000001a','00000019'),
  h=>h.replace('0000001a00000001','0000001a00000005'),
  h=>h.replace(AVAX,'44'.repeat(32)),
  h=>h.replace('00'.repeat(32)+'00000001'+AVAX,'00'.repeat(32)+'00000002'+AVAX),
  h=>h.replace((9007229254740994n).toString(16),(9007229254740993n).toString(16)),
  h=>h.replaceAll('aa'.repeat(20),'ee'.repeat(20)),
  h=>h.slice(0,-2),h=>h+'00'
 ]){
  const e=delegationCase(),old=e.stake.txid;
  e.stake.signedHex=alter(e.stake.signedHex);
  const id=createHash('sha256').update(Buffer.from(e.stake.signedHex.slice(2),'hex')).digest('hex');
  assert.notEqual(old,id);
  const changed=JSON.parse(JSON.stringify(e).replaceAll(old,id));
  assert.equal((await preview(changed)).status,'open',String(alter));
 }
});

test('historical AddDelegatorTx has no subnet field and binds its own principal and reward',async()=>{
 const e=delegationCase(true);
 const d=(await preview(e)).delegation;
 assert.equal(d.principalAtomic,'70000000003');
 assert.equal(d.reward.outputIndex,3);
 e.reward=delegationCase().reward;
 assert.equal((await preview(e)).status,'open');
});
