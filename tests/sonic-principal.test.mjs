import test from 'node:test';
import assert from 'node:assert/strict';
import {backup,safeImport} from '../src/model.js';
import {portfolioExternalFlows,portfolioXirr} from '../src/performance.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {previewSpecialChainHistory} from '../src/special-chain-history.js';
import {previewSonicPrincipal,stageSonicPrincipal} from '../src/sonic-principal-journal.js';
import {principalPacket,principalPortfolio,quantity} from './sonic-principal-fixture.mjs';

const selected = model=>model.positions.find(p=>p.id==='stake-watch');
const roundtrip = model=>safeImport(JSON.parse(backup(model)));
async function plan(model,packet) {
  const result = await previewSpecialChainHistory(selected(model),packet);
  assert.equal(result.status,'matched');
  return previewSonicPrincipal(model,selected(model),packet,result);
}

test('Sonic principal transfers the full original lot and keeps unknown EUR and external cashflow separate',async()=>{
  const packet = principalPacket(), model = principalPortfolio(packet), before = structuredClone(model);
  const preview = await plan(model,packet);
  assert.equal(preview.status,'ready');
  assert.deepEqual(model,before);
  const draft = stageSonicPrincipal(model,preview);
  assert.deepEqual(model,before);
  assert.deepEqual(draft.externalCashFlows,before.externalCashFlows);
  assert.deepEqual(draft.snapshots,before.snapshots);
  assert.deepEqual(portfolioExternalFlows(draft),portfolioExternalFlows(before));
  const valuation=[{date:'2026-01-01',coverage:'reconstructed',total:'92'},
    {date:'2026-01-02',coverage:'reconstructed',total:'93'}];
  const irr=model=>portfolioXirr(model,valuation[0].date,valuation[1].date,valuation);
  assert.notEqual(irr(before),null);
  assert.equal(irr(draft),irr(before));
  const restored = roundtrip(draft);
  assert.deepEqual(restored.bookings[0],draft.bookings[0]);
  assert.deepEqual(restored.journalEntries.at(-1),draft.journalEntries.at(-1));
  assert.equal(restored.bookings[0].amountExactEUR,null);
  assert.ok(restored.journalEntries.at(-1).postings.every(entry=>entry.amountBookEURExact==='UNKNOWN'));
  assert.equal(restored.positions.find(p=>p.id==='stake-ledger').quantityExact,'0');
  assert.equal(restored.positions.find(p=>p.id==='free-ledger').quantityExact,'46.000000000000000004');
  assert.deepEqual(replayJournalQuantities(restored,{includeCosts:true}).costs.get('free-ledger').lots[0],
    {origin:'original-buy',date:'2025-12-29',quantityExact:quantity,costBasisExact:'36.000000000000000009'});
  assert.equal((await plan(restored,packet)).status,'already');
  executeTransaction(restored,{type:'sell',date:'2026-01-02',positionId:'free-ledger',quantity,unitPrice:'4'});
  assert.equal(replayJournalQuantities(restored,{includeCosts:true}).costs.get('free-ledger').lots[0].origin,'other-buy');

  const damaged = JSON.parse(backup(draft));
  damaged.journalEntries.at(-1).sonicPrincipal.originId='other-buy';
  assert.throws(()=>safeImport(damaged),/Lot-Verknüpfung/);
});

test('ambiguous funding, missing traces, altered split, missing original lot or bindings leave the portfolio untouched',async()=>{
  for(const alter of [
    (_,packet)=>{delete packet.principal.funding.before;},
    (_,packet)=>{packet.principal.funding.valueCalls[0].value='0x1';},
    (_,packet)=>{packet.principal.funding.receipt.logs[0].removed=true;},
    (model)=>{model.bookings.find(b=>b.id==='funding-transfer').notes='another source';},
    (model)=>{model.positions.find(p=>p.id==='stake-watch').representedByPositionId=null;},
    (model)=>{model.bookings.find(b=>b.id==='original-buy').type='reward';}
  ]){
    const packet=principalPacket(),model=principalPortfolio(packet);
    alter(model,packet);
    const before=structuredClone(model);
    await assert.rejects(plan(model,packet));
    assert.deepEqual(model,before);
  }
  const packet=principalPacket(),model=principalPortfolio(packet);
  packet.evidence=(await import('./card25-synthetic-sonic.mjs')).syntheticSonicWithdrawal();
  await assert.rejects(plan(model,packet),/Wiederdelegation/);
});
