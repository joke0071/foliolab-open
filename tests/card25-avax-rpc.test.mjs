import test from 'node:test';
import assert from 'node:assert/strict';
import {acquireDelegation} from '../tools/avax-delegation.mjs';
import {previewSpecialChainHistory} from '../src/special-chain-history.js';

import {request,fixture,wire} from './card25-avax-rpc-fixture.mjs';
const {txID,cAddress}=request;
const preview=packet=>previewSpecialChainHistory({wallet:{enabled:true,chain:'evm',chainId:43114,decimals:18,address:cAddress}},packet);

test('stable tip: checksummed platform responses produce an idempotent local packet without guessing a reward',async()=>{
 const packet=await acquireDelegation(request,fixture());
 assert.deepEqual(await acquireDelegation(request,fixture()),packet);
 const result=await preview(JSON.parse(JSON.stringify(packet)));
 assert.equal(result.delegation.current,true);
 assert.equal(result.delegation.principalAtomic,'9007229254740994');
 assert.equal(result.delegation.reward,null);
 assert.equal(packet.evidence.stake.blockHeight,undefined);
 assert.equal(packet.evidence.snapshot.utxos.length,2);
 packet.evidence.snapshot.heightAfter='100101';
 assert.equal((await preview(packet)).status,'open');
});
test('wrong IDs, moving tip, partial or spent outputs, bad encoding and incomplete responses never make a packet',async()=>{
 for(const change of [
  r=>r[0].status='Processing',r=>r[1].tx=wire('0x1234'),r=>r[1].encoding='json',
  r=>r[3].block+='00',r=>r[4].block.height++,r=>r[5].timestamp='2020-01-01T00:00:00Z',
  r=>r[6].utxos.pop(),r=>r[6].utxos[0]=r[6].utxos[1],r=>r[6].utxos[0]+='ff',
  r=>{r[6].utxos=[];r[6].numFetched='0';},r=>{r[6].utxos.shift();r[6].numFetched='2';},
  r=>{r[6].utxos=Array(1024).fill(r[6].utxos[0]);r[6].numFetched='1024';},r=>r[7].height='100101'
 ])await assert.rejects(acquireDelegation(request,fixture(change)),Error,String(change));
 await assert.rejects(acquireDelegation(request,async()=>new Response('',{status:403})),/rpc-unavailable/);
 await assert.rejects(acquireDelegation(request,async()=>Response.json({id:2,jsonrpc:'2.0',result:{}})),/rpc-response/);
 await assert.rejects(acquireDelegation(request,async()=>new Response('{"id":1,"id":1}')),/ambiguous/);
 let called=false;
 await assert.rejects(acquireDelegation({...request,txID:txID.slice(0,-1)+'X'},()=>{called=true;}),/invalid-cb58/);
 assert.equal(called,false);
});

test('opt-in reward by original TX, empty is unknown and conflicting observations fail closed',async()=>{
 const read=change=>acquireDelegation({...request,includeReward:true},fixture(r=>{
  r.splice(7,0,{encoding:'hex',numFetched:1,utxos:[r[6].utxos[2]]});
  change(r);
 }));
 const observed=(await preview(await read(()=>{}))).delegation;
 assert.equal(observed.reward.amountAtomic,'17');
 assert.equal(observed.principalAtomic,'9007229254740994');
 const spent=await read(r=>{r[6].utxos.pop();r[6].numFetched='2';});
 assert.deepEqual((await preview(spent)).delegation,observed);
 const empty=await read(r=>{r[7].utxos=[];r[7].numFetched='0';});
 assert.equal((await preview(empty)).delegation.reward,null);
 await assert.rejects(read(r=>r[7].numFetched='0'),/reward-response/);
 await assert.rejects(read(r=>r[7].utxos[0]=r[6].utxos[0]),/reward-conflict/);
 await assert.rejects(read(r=>r[7].utxos[0]=wire(r[7].utxos[0].slice(0,-8).replace('0000000000000011','0000000000000012'))),/reward-conflict/);
 await assert.rejects(read(r=>r[7].utxos[0]+='ff'),/checksum/);
});
