import {avaxDigest} from '../src/avax-principal-proof.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {avaxCase} from './avax-principal-fixture.mjs';
import {backup,safeImport} from '../src/model.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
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

test('full P return rejoins only the proven split purchase and conserves basis down to the last decimal',async()=>{
 const {model,selected,packet}=avaxCase('50.000000003');
 const baseline=JSON.stringify(model),plan=await preview(model,selected,packet);
 // Independent decimal calculation including the buy fee: 151.000000009 × 45.000000003 / 50.000000003.
 assert.deepEqual(plan.proof.residual,{origin:'next',date:'2022-04-02',quantityExact:'5',costBasisExact:'15.099999999994'});
 assert.equal(plan.lots[1].costBasisExact,'135.900000009006');
 assert.equal(plan.quantity,'70.000000003');
 const posted=await stage(model,selected,packet,plan),restored=safeImport(JSON.parse(backup(posted)));
 assert.equal(JSON.stringify(model),baseline);
 assert.deepEqual(restored.positions.map(p=>p.quantityExact),['75.000000003','0','1']);
 assert.deepEqual(restored.externalCashFlows,model.externalCashFlows);
 const costs=replayJournalQuantities(restored,{includeCosts:true}).costs.get('liquid-p');
 assert.equal(costs.costBasisExact,'202.000000009');
 assert.deepEqual(costs.lots.map(l=>[l.origin,l.quantityExact,l.costBasisExact]),[
  ['first','25','51'],['next','50.000000003','151.000000009']]);
 assert.equal((await preview(restored,restored.positions[2],packet)).status,'already');
 executeTransaction(restored,{type:'sell',positionId:'liquid-p',date:'2022-05-09',quantity:'26',unitPrice:'4'});
 const sold=replayJournalQuantities(restored,{includeCosts:true}).costs.get('liquid-p');
 assert.equal(sold.lots[0].quantityExact,'49.000000003');
 assert.equal(sold.costBasisExact,'147.9800000090012');assert.equal(sold.realizedPnLExact,'49.9800000000012');
 for(const change of [r=>r.costBasisExact='15',r=>r.origin='first',r=>r.quantityExact='4',r=>r.date='2022-04-01']){
  const copy=JSON.parse(backup(posted)),entry=copy.journalEntries.at(-1);
  change(entry.avaxPrincipal.residual);entry.evidenceIds[3]=avaxDigest(entry.avaxPrincipal);
  assert.throws(()=>safeImport(copy));
 }
});

test('an intervening sale, ambiguous day, inconsistent purchase or unknown cost cannot establish a residual',async()=>{
 for(const change of [
  m=>executeTransaction(m,{type:'sell',positionId:'liquid-p',date:'2022-04-20',quantity:'1',unitPrice:'4'}),
  m=>{m.bookings[1].quantityExact='49.000000003';},
  m=>{m.bookings[1].costsVerified=false;},
  m=>{m.bookings[1].feeEUR=0;},
  m=>{m.bookings[1].amountExactEUR='140';},
  m=>{m.bookings[1].date=m.journalEntries[1].date='2022-04-01';}
 ]){
  const {model,selected,packet}=avaxCase('50.000000003');change(model);
  const baseline=JSON.stringify(model);await assert.rejects(preview(model,selected,packet));
  assert.equal(JSON.stringify(model),baseline);
 }
});

test('one free nAVAX survives proportional rounding, sub-nAVAX evidence stays unresolved',async()=>{
 const {model,selected,packet}=avaxCase('45.000000004'),args=[model,selected,packet];
 const plan=await preview(...args);
 assert.equal(plan.proof.residual.quantityExact,'0.000000001');
 const draft=await stage(...args,plan);
 assert.equal(replayJournalQuantities(draft,{includeCosts:true}).costs.get('liquid-p').costBasisExact,'187.000000012');
 const invalid=avaxCase('45.0000000031');
 await assert.rejects(preview(invalid.model,invalid.selected,invalid.packet));
});
