import test from 'node:test';
import assert from 'node:assert/strict';
import {avaxCase} from './avax-principal-fixture.mjs';
import {backup,safeImport} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {previewAvaxPrincipal as preview,stageAvaxPrincipal as stage} from '../src/avax-principal-journal.js';
import {request,fixture} from './card25-avax-rpc-fixture.mjs';
import {acquireDelegation} from '../tools/avax-delegation.mjs';

test('P return preserves both purchase lots, excludes reward, leaves C and external flows unchanged through restore',async()=>{
 const {model,packet,selected}=avaxCase(),before=structuredClone(model);
 const args=[model,selected,packet],plan=await preview(...args);
 assert.equal(plan.date,'2022-05-08');
 assert.deepEqual(plan.lots.map(l=>[l.origin,l.costBasisExact]),[['first','51'],['next','136.000000009']]);
 const draft=await stage(...args,plan),restored=safeImport(JSON.parse(backup(draft)));
 assert.deepEqual(model,before);
 assert.deepEqual(restored.externalCashFlows,model.externalCashFlows);
 assert.equal(restored.bookings[0].amountExactEUR,null);
 assert.deepEqual(restored.positions.map(p=>p.quantityExact),['70.000000003','0','1']);
 assert.deepEqual(replayJournalQuantities(restored,{includeCosts:true}).costs.get('liquid-p').lots,plan.lots);
 delete packet.evidence.reward;
 assert.equal((await preview(restored,restored.positions[2],packet)).status,'already');
 await assert.rejects(stage(restored,selected,packet,plan));
 packet.principal.creation.blockHash=packet.evidence.snapshot.blockHash='99'.repeat(32);
 await assert.rejects(preview(restored,restored.positions[2],packet),/anderen Belegen/);
});

test('tip-only, missing, repeated, misattributed or ambiguous records never qualify',async()=>{
 const current=await acquireDelegation(request,fixture());
 const {model,selected,packet}=avaxCase();
 await assert.rejects(preview(model,selected,{...current,principal:packet.principal}),/Erstellungsblock/);
 for(const alter of [
  p=>p.evidence.snapshot.feeAtomic='1',(p,c)=>delete c.feeAtomic,(p,c)=>c.feeAtomic='1',(p,c)=>c.chainId='1'.repeat(64),
  (p,c)=>c.timestamp='1652000002',(p,c)=>c.outputs.pop(),(p,c)=>c.outputs[1]=c.outputs[0],
  (p,c)=>c.outputs[0].amountAtomic='30000000002',(p,c)=>c.outputs[0].outputIndex=3,
  (p,c)=>c.txid='12'.repeat(32),(p,c)=>c.pAddress='other',p=>delete p.principal,
  p=>p.evidence.snapshot.utxos.pop(),p=>p.evidence.reward.utxos=p.evidence.snapshot.utxos,
  (p,c,m)=>m.bookings[0].notes='',(p,c,m)=>m.bookings[1].notes=m.bookings[0].notes,
  (p,c,m)=>m.positions[0].coinId='bitcoin',(p,c,m)=>m.positions[2].wallet.address='0x'+'ff'.repeat(20),
  (p,c,m)=>m.bookings[1].quantityExact='20',(p,c,m)=>m.positions[1].quantityExact='71'
 ]){
  const {model:m,selected:s,packet:p}=avaxCase();
  alter(p,p.principal.creation,m);
  const baseline=structuredClone(m);
  await assert.rejects(preview(m,s,p),Error,String(alter));
  assert.deepEqual(m,baseline);
 }
});

test('backup refuses mismatched links, quantities, charges, valuation and lot changes',async()=>{
 const {model,selected,packet}=avaxCase(),args=[model,selected,packet];
 const plan=await preview(...args);
 await assert.rejects(stage(...args,{...plan,quantity:'1'}));
 const raw=backup(await stage(...args,plan));
 const reordered=JSON.parse(raw),last=reordered.journalEntries.at(-1);
 last.avaxPrincipal=Object.fromEntries(Object.entries(last.avaxPrincipal).reverse());
 assert.equal((safeImport(reordered)).bookings[0].quantityExact,'70.000000003');
 for(const alter of [
  e=>e.avaxPrincipal.lots[0].costBasisExact='7',e=>e.avaxPrincipal.outputs.pop(),
  e=>e.avaxPrincipal.fundingId='other',e=>e.evidenceIds.reverse(),e=>delete e.avaxPrincipal,
  e=>e.postings[0].amountBookEURExact='0',(e,m)=>m.bookings[0].feeEUR=1,
  (e,m)=>m.bookings[1].notes='other',(e,m)=>m.bookings.splice(0,1)
 ]){
  const m=JSON.parse(raw);alter(m.journalEntries.at(-1),m);
  assert.throws(()=>safeImport(m),Error,String(alter));
 }
});
