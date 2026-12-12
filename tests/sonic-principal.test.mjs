import test from 'node:test';
import assert from 'node:assert/strict';
import {backup,safeImport} from '../src/model.js';
import {portfolioExternalFlows,portfolioXirr} from '../src/performance.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {previewSpecialChainHistory} from '../src/special-chain-history.js';
import {previewSonicPrincipal,stageSonicPrincipal,savedSonicPrincipalBookings} from '../src/sonic-principal-journal.js';
import {principalPacket,principalPortfolio,pairedBuys,quantity} from './sonic-principal-fixture.mjs';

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

test('two whole Sonic purchase lots survive booking, backup and ordered FIFO sale with individual basis',async()=>{
  const packet=principalPacket(),model=principalPortfolio(packet,pairedBuys);
  const preview=await plan(model,packet);
  const expected=[
    {origin:'earlier-buy',date:'2025-12-28',quantityExact:'5',costBasisExact:'11'},
    {origin:'original-buy',date:'2025-12-29',quantityExact:'7.000000000000000003',costBasisExact:'21.000000000000000009'}
  ];
  assert.deepEqual(preview.lots,expected);
  const restored=roundtrip(stageSonicPrincipal(model,preview));
  assert.deepEqual(restored.journalEntries.at(-1).sonicPrincipal,{fundingId:'funding-transfer',lots:expected});
  assert.equal(restored.bookings[0].amountExactEUR,null);
  assert.equal(restored.bookings.length,model.bookings.length+1);
  assert.deepEqual(restored.externalCashFlows,model.externalCashFlows);
  assert.deepEqual(portfolioExternalFlows(restored),portfolioExternalFlows(model));
  const valuation=[{date:'2026-01-01',coverage:'reconstructed',total:'92'},
    {date:'2026-01-02',coverage:'reconstructed',total:'93'}];
  const irr=m=>portfolioXirr(m,valuation[0].date,valuation[1].date,valuation);
  assert.notEqual(irr(model),null);
  assert.equal(irr(restored),irr(model));
  const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
  assert.deepEqual(costs(restored).get('stake-ledger').lots,[]);
  assert.deepEqual(costs(restored).get('free-ledger').lots,[...expected,...costs(model).get('free-ledger').lots]);
  assert.equal((await plan(restored,packet)).status,'already');
  for (const change of [
    lots=>lots.reverse(),
    lots=>{lots[0].origin=lots[1].origin;},
    lots=>{lots[0].quantityExact='4';},
    lots=>{lots[0].costBasisExact='10';},
    lots=>{lots[0].date='2025-12-27';}
  ]) {
    const damaged=JSON.parse(backup(restored));
    change(damaged.journalEntries.at(-1).sonicPrincipal.lots);
    assert.throws(()=>safeImport(damaged),/Sonic-Principal/);
  }
  executeTransaction(restored,{type:'sell',date:'2026-01-03',positionId:'free-ledger',quantity:'5',unitPrice:'4'});
  const afterSale=costs(restored).get('free-ledger');
  assert.equal(afterSale.realizedPnLExact,'9');
  assert.deepEqual(afterSale.lots[0],expected[1]);
});

test('partial, same-day, unknown-cost and three-lot Sonic funding remain open',async()=>{
  for (const scenario of ['partial','same-day','unknown-cost','three-lots','split-sale']) {
    const packet=principalPacket(),buys=structuredClone(pairedBuys);
    if(scenario==='partial'){
      buys[1].quantity='8.000000000000000003';
      buys[2].quantity='33.000000000000000001';
    }
    if(scenario==='same-day')buys[0].date=buys[1].date;
    if(scenario==='three-lots'){
      buys[0].quantity='4';
      buys.unshift({id:'third-buy',date:'2025-12-27',quantity:'1',unitPrice:'7'});
    }
    if(scenario==='split-sale'){
      // The first lot regains its purchase quantity after half of the split holding is sold.
      buys.splice(1,0,{type:'split',date:buys[0].date,ratioNumerator:'2',ratioDenominator:'1'},
        {type:'sell',date:buys[0].date,quantity:'5',unitPrice:'2'});
    }
    const model=principalPortfolio(packet,buys);
    if(scenario==='unknown-cost')model.bookings.find(b=>b.id==='earlier-buy').costsVerified=false;
    const before=structuredClone(model);
    await assert.rejects(plan(model,packet),/Lot/);
    assert.deepEqual(model,before);
  }
});


test('saved Sonic links use only explicit representation and unique corroborating journal entries',async()=>{
  const packet=principalPacket(),base=principalPortfolio(packet);
  const committed=roundtrip(stageSonicPrincipal(base,await plan(base,packet)));
  const before=backup(committed);
  const links=savedSonicPrincipalBookings(committed,selected(committed));
  assert.equal(links.name,'Delegiertes Sonic');
  assert.equal(links.rows.length,1);
  assert.equal(links.rows[0].booking.id,committed.bookings[0].id);
  const archived=structuredClone(committed);
  archived.bookingPresentation={archivedIds:[committed.bookings[0].id]};
  assert.equal(savedSonicPrincipalBookings(archived,selected(archived)).rows[0].archived,true);
  assert.equal(backup(committed),before);
  assert.equal(savedSonicPrincipalBookings(base,selected(base)).rows.length,0);
  assert.equal(savedSonicPrincipalBookings(committed,committed.positions.find(p=>p.id==='free-watch')).rows.length,1);
  for(const change of [
    (model,watch)=>{watch.representedByPositionId=null;},
    (model,watch)=>{watch.valuationMode='included';},
    (model,watch)=>{watch.wallet.chain='btc';},
    (model,watch)=>{model.positions.find(p=>p.id===watch.representedByPositionId).accountId='other-account';},
    model=>{model.positions.push(structuredClone(model.positions.find(p=>p.id==='stake-ledger')));}
  ]){
    const model=structuredClone(committed),watch=selected(model);
    change(model,watch);
    assert.equal(savedSonicPrincipalBookings(model,watch),null);
  }
  for(const change of [
    model=>{model.journalEntries.at(-1).postings[0].accountId='other-account';},
    model=>{model.bookings.push(structuredClone(model.bookings[0]));},
    model=>{model.journalEntries.push(structuredClone(model.journalEntries.at(-1)));},
    model=>{model.journalEntries.at(-1).source='manual';},
    model=>{model.journalEntries.pop();}
  ]){
    const model=structuredClone(committed);
    change(model);
    assert.equal(savedSonicPrincipalBookings(model,selected(model)).rows.length,0);
  }
});
