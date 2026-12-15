import test from 'node:test';
import assert from 'node:assert/strict';
import {units} from '../src/decimal.js';
import {backup,safeImport} from '../src/model.js';
import {portfolioExternalFlows,portfolioXirr} from '../src/performance.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {previewSpecialChainHistory} from '../src/special-chain-history.js';
import {previewSonicPrincipal,stageSonicPrincipal,savedSonicPrincipalBookings} from '../src/sonic-principal-journal.js';
import {principalPacket,principalPortfolio,pairedBuys,splitBuys,quantity,partialPacket,pendingPacket,nextPayment,rangedPayment} from './sonic-principal-fixture.mjs';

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

test('unpriced split funding, same-day, unknown-cost and ambiguous Sonic funding remain open',async()=>{
  for (const scenario of ['partial','same-day','unknown-cost','split-sale']) {
    const packet=principalPacket(),buys=structuredClone(pairedBuys);
    if(scenario==='partial'){
      buys[1].quantity='8.000000000000000003';
      buys[2].quantity='33.000000000000000001';
    }
    if(scenario==='same-day')buys[0].date=buys[1].date;
    if(scenario==='split-sale'){
      // The first lot regains its purchase quantity after half of the split holding is sold.
      buys.splice(1,0,{type:'split',date:buys[0].date,ratioNumerator:'2',ratioDenominator:'1'},
        {type:'sell',date:buys[0].date,quantity:'5',unitPrice:'2'});
    }
    const model=principalPortfolio(packet,buys);
    if(scenario==='partial')model.bookings.find(b=>b.id==='original-buy').costsVerified=false;
    if(scenario==='unknown-cost')model.bookings.find(b=>b.id==='earlier-buy').costsVerified=false;
    const before=structuredClone(model);
    await assert.rejects(plan(model,scenario==='partial'?partialPacket():packet),/Lot/);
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

test('full and partial unbonding stay separate from liquid funds and rewards even at maturity',async()=>{
  for(const packet of [pendingPacket(),pendingPacket(partialPacket())]){
    const model=principalPortfolio(packet,pairedBuys),before=structuredClone(model);
    const result=await previewSpecialChainHistory(selected(model),packet);
    assert.equal(result.status,'matched');
    assert.equal(result.pending,'mature-pending');
    assert.equal(result.payment,null);
    assert.equal(result.balances.free,'34000000000000000001');
    assert.equal(result.balances.rewards,'250000000000000000');
    assert.equal(BigInt(result.balances.active)+BigInt(result.balances.pending),12000000000000000003n);
    assert.throws(()=>previewSonicPrincipal(model,selected(model),packet,result),/Auszahlung/);
    assert.deepEqual(model,before);
  }
});

test('partial payout splits the second FIFO lot without changing total basis, provenance or external flows',async()=>{
  const packet=partialPacket(),model=principalPortfolio(packet,pairedBuys);
  const preview=await plan(model,packet);
  assert.deepEqual(preview.lots.map(l=>[l.quantityExact,l.costBasisExact]),[['5','11'],['3','9']]);
  const restored=roundtrip(stageSonicPrincipal(model,preview));
  const costs=replayJournalQuantities(restored,{includeCosts:true}).costs;
  assert.deepEqual(costs.get('free-ledger').lots.slice(0,2),preview.lots);
  assert.deepEqual(costs.get('stake-ledger').lots,[{origin:'original-buy',date:'2025-12-29',
    quantityExact:'4.000000000000000003',costBasisExact:'12.000000000000000009'}]);
  assert.deepEqual(restored.externalCashFlows,model.externalCashFlows);
  assert.equal((await plan(restored,packet)).status,'already');
  for(const key of ['fundingLots','lots']){
    const damaged=JSON.parse(backup(restored));
    damaged.journalEntries.at(-1).sonicPrincipal[key][1].costBasisExact='10';
    assert.throws(()=>safeImport(damaged),/Sonic-Principal/);
  }
});

test('pending snapshot requires a unique request, matching amount and independently balanced own gas',async()=>{
  const packet=pendingPacket(),e=packet.evidence;
  const model=principalPortfolio(packet);
  const read=()=>previewSpecialChainHistory(selected(model),packet);
  e.receipts.request.from=e.delegator;
  assert.equal((await read()).status,'open');
  for(const a of [e.anchors.requested,e.anchors.pending])a.delegatorBalance='0x'+(BigInt(a.delegatorBalance)-1n).toString(16);
  e.anchors.pending.currentEpoch=e.anchors.requested.currentEpoch;
  delete e.anchors.pending.pendingRewards;
  const result=await read();
  assert.equal(result.pending,'waiting');
  assert.equal(result.balances.active,'0');
  assert.equal(result.balances.rewards,null);
  assert.deepEqual(result.receiptFees,[{quantityBaseUnits:'1',payer:'owner'}]);
  for(const change of [
    e=>{e.requestId='99';},
    e=>{e.anchors.pending.withdrawalRequest=e.anchors.beforeRequest.withdrawalRequest;},
    e=>{e.matchingLifecycleLogs.push(e.matchingLifecycleLogs[0]);},
    e=>{e.receipts.withdrawal=principalPacket().evidence.receipts.withdrawal;},
    e=>{e.receipts.request.logs=[];},
    e=>{delete e.anchors.pending;},
    e=>{e.anchors.pending.stakeAtValidator=e.anchors.beforeRequest.stakeAtValidator;}
  ]){
    const copy=structuredClone(packet);
    change(copy.evidence);
    assert.notEqual((await previewSpecialChainHistory(selected(model),copy)).status,'matched');
  }
});

test('partial payment cannot substitute another request, recipient, fee, funding or unknown basis',async()=>{
  for(const change of [
    e=>{e.receipts.withdrawal.logs[0].topics[3]=e.receipts.withdrawal.logs[0].topics[2];},
    e=>{e.withdrawalTraceValueCallsTouchingDelegator[0].to=e.sfc;},
    e=>{e.receipts.withdrawal.logs.push(e.receipts.withdrawal.logs[0]);},
    e=>{delete e.receipts.withdrawal;},
    e=>{e.receipts.withdrawal.from=e.delegator;},
    e=>{e.anchors.withdrawn.stakeAtValidator=e.anchors.beforeRequest.stakeAtValidator;},
    (_,p)=>{delete p.principal.funding;},
    (_,p)=>{p.principal.funding.receipt.logs[0].data=p.evidence.receipts.request.logs[0].data;},
    (_,p,m)=>{m.bookings.find(b=>b.id==='original-buy').costsVerified=false;}
  ]){
    const packet=partialPacket(),model=principalPortfolio(packet,pairedBuys);
    change(packet.evidence,packet,model);
    const before=structuredClone(model);
    const result=await previewSpecialChainHistory(selected(model),packet);
    if(result.status==='matched')assert.throws(()=>previewSonicPrincipal(model,selected(model),packet,result));
    assert.deepEqual(model,before);
  }
});

test('a partial first lot preserves proportional fees and the exact remainder down to one wei',async()=>{
  for(const buys of [undefined,pairedBuys]){
    const packet=partialPacket(2n*10n**18n),model=principalPortfolio(packet,buys);
    const restored=roundtrip(stageSonicPrincipal(model,await plan(model,packet)));
    const costs=replayJournalQuantities(restored,{includeCosts:true}).costs;
    const [paid]=costs.get('free-ledger').lots, [rest]=costs.get('stake-ledger').lots;
    assert.equal(paid.origin,rest.origin);
    assert.equal(paid.quantityExact,'2');
    assert.equal(paid.costBasisExact,buys?'4.4':'6');
    assert.equal(rest.quantityExact,buys?'3':'10.000000000000000003');
    assert.equal(rest.costBasisExact,buys?'6.6':'30.000000000000000009');
    assert.equal((await plan(restored,packet)).status,'already');
  }
});

test('a net payment with a penalty is visible separately and does not release a principal transfer',async()=>{
  const packet=partialPacket(),model=principalPortfolio(packet,pairedBuys),before=structuredClone(model);
  const e=packet.evidence,net=7n*10n**18n;
  const abi=value=>value.toString(16).padStart(64,'0');
  e.receipts.withdrawal.logs[0].data='0x'+abi(net)+abi(10n**18n);
  e.withdrawalTraceValueCallsTouchingDelegator[0].value='0x'+net.toString(16);
  e.anchors.withdrawn.delegatorBalance='0x'+(BigInt(e.anchors.beforeWithdrawal.delegatorBalance)+net).toString(16);
  const result=await previewSpecialChainHistory(selected(model),packet);
  assert.equal(result.payment.paidBaseUnits,String(net));
  assert.equal(result.payment.penaltyBaseUnits,String(10n**18n));
  assert.throws(()=>previewSonicPrincipal(model,selected(model),packet,result),/Abzug/);
  assert.deepEqual(model,before);
});

test('Sonic restore rejects invented valuation, charges and inconsistent funding on full and partial returns',async()=>{
  for(const [packet,buys] of [[principalPacket(),undefined],[principalPacket(),pairedBuys],[partialPacket(),pairedBuys]]){
    const model=principalPortfolio(packet,buys);
    const saved=backup(stageSonicPrincipal(model,await plan(model,packet)));
    for(const change of [
      b=>{b.feeEUR=1;}, b=>{b.taxEUR=1;}, b=>{b.costsVerified=true;},
      b=>{b.fxRateDate=b.date;}, b=>{b.fxSource='synthetic';},
      (_,f)=>{f.targetQuantityExact='1';}, (_,f)=>{f.feeEUR=1;}, (_,f)=>{f.taxEUR=1;},
      (_,f)=>{f.accountId='another-account';},
      (_,f,m)=>{m.positions.find(p=>p.id==='free-ledger').currency='USD';}
    ]){
      const altered=JSON.parse(saved);
      change(altered.bookings[0],altered.bookings.find(b=>b.id==='funding-transfer'),altered);
      assert.throws(()=>safeImport(altered),/Sonic-Principal/,String(change));
    }
    assert.equal((await plan(safeImport(JSON.parse(saved)),packet)).status,'already');
  }
});

test('Sonic preview cannot use a different native asset or a charged or inconsistent delegation',async()=>{
  for(const change of [
    (watch)=>{watch.coinId='ethereum';},
    (_,funding)=>{funding.feeEUR=1;}, (_,funding)=>{funding.taxEUR=1;},
    (_,funding)=>{funding.targetQuantityExact='1';}, (_,funding)=>{funding.accountId='another-account';}
  ]){
    const packet=partialPacket(),model=principalPortfolio(packet,pairedBuys);
    change(model.positions.find(p=>p.id==='free-watch'),model.bookings.find(b=>b.id==='funding-transfer'));
    const before=structuredClone(model);
    await assert.rejects(plan(model,packet),/Wallet|Delegation/);
    assert.deepEqual(model,before);
  }
});

test('only an identical Sonic transfer is already booked, reused evidence stays open',async()=>{
  const packet=partialPacket(),base=principalPortfolio(packet,pairedBuys);
  const saved=roundtrip(stageSonicPrincipal(base,await plan(base,packet)));
  const before=backup(saved);
  for(const key of ['request','withdrawal']){
    const other=structuredClone(packet);
    const receipt=other.evidence.receipts[key];
    const log=other.evidence.matchingLifecycleLogs.find(l=>l.transactionHash===receipt.transactionHash);
    log.transactionHash=receipt.transactionHash=receipt.logs[0].transactionHash='0x'+'ed'.repeat(32);
    await assert.rejects(plan(saved,other),/Beleg/);
  }
  await assert.rejects(plan(saved,partialPacket(7n*10n**18n)),/Beleg/);
  // The same payment and opaque hashes cannot stand for a larger delegation.
  const larger=structuredClone(packet),{funding}=larger.principal;
  const increment=value=>'0x'+(BigInt(value)+1n).toString(16).padStart(value.length-2,'0');
  for(const anchor of Object.values(larger.evidence.anchors)) anchor.stakeAtValidator=increment(anchor.stakeAtValidator);
  funding.before.delegatorBalance=increment(funding.before.delegatorBalance);
  funding.receipt.logs[0].data=increment(funding.receipt.logs[0].data);
  funding.valueCalls[0].value=increment(funding.valueCalls[0].value);
  await assert.rejects(plan(saved,larger),/Beleg/);
  assert.equal(backup(saved),before);
  base.bookings.find(b=>b.id==='other-buy').notes=packet.evidence.receipts.withdrawal.transactionHash;
  await assert.rejects(plan(base,packet),/Beleg/);
});

test('three complete purchases support full settlement and linked partial settlements through restore',async()=>{
  const buys=structuredClone(pairedBuys);
  buys[0].quantity='4';
  buys.unshift({id:'third-buy',date:'2025-12-27',quantity:'1',unitPrice:'7'});
  const first=partialPacket(2n*10n**18n),second=nextPayment(first,2n*10n**18n);
  const third=nextPayment(second,8000000000000000003n,2);
  const base=principalPortfolio(first,buys);
  const settle=async(m,p)=>roundtrip(stageSonicPrincipal(m,await plan(m,p)));
  const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
  const full=await settle(base,principalPacket());
  assert.equal(full.journalEntries.at(-1).sonicPrincipal.lots.length,3);
  await assert.rejects(plan(base,second));
  const one=await settle(base,first);
  assert.equal(costs(one).get('stake-ledger').lots[0].costBasisExact,'6.75');
  await assert.rejects(plan(one,third));
  const two=await settle(one,second);
  assert.equal(two.journalEntries.at(-1).sonicPrincipal.lots[0].costBasisExact,'4.5');
  assert.equal(costs(two).get('stake-ledger').lots[0].costBasisExact,'2.25');
  const all=await settle(two,third);
  for(const state of [one,two,all]){
    const totals=m=>[...costs(m).values()].flatMap(p=>p.lots).reduce((map,lot)=>{
      const old=map.get(lot.origin)??[0n,0n];
      map.set(lot.origin,[old[0]+units(lot.quantityExact),old[1]+units(lot.costBasisExact)]);
      return map;
    },new Map());
    assert.deepEqual(totals(state),totals(base));
  }
  assert.equal(costs(all).get('stake-ledger').lots.length,0);
  assert.equal(costs(all).get('free-ledger').costBasisExact,costs(full).get('free-ledger').costBasisExact);
  assert.deepEqual(all.externalCashFlows,base.externalCashFlows);
  for(const p of [first,second,third])assert.equal((await plan(all,p)).status,'already');
  for(const change of [
    e=>{e.receipts.withdrawal.gasUsed=undefined;},
    e=>{e.requestId='9';for(const r of Object.values(e.receipts))r.logs[0].topics[3]=first.evidence.receipts.request.logs[0].topics[3];},
    e=>{e.anchors.beforeRequest.block.hash=e.anchors.requested.block.parentHash='0x'+'aa'.repeat(32);}
  ]){
    const bad=structuredClone(second);change(bad.evidence);
    const result=await previewSpecialChainHistory(selected(one),bad);
    if(result.status==='matched')assert.throws(()=>previewSonicPrincipal(one,selected(one),bad,result));
  }
  const legacy=JSON.parse(backup(one));
  delete legacy.journalEntries.at(-1).sonicPrincipal.chain;
  await assert.rejects(plan(safeImport(legacy),second),/Belegkette/);
  for(const change of [p=>{p.lots[0].costBasisExact='0';},p=>{p.chain.previousId=null;},p=>{p.chain.requestId='9';}]){
    const bad=JSON.parse(backup(all));change(bad.journalEntries.at(-2).sonicPrincipal);
    assert.throws(()=>safeImport(bad),/Sonic-Principal/);
  }
});

test('only a contiguous independent receipt and archive range bridges distinct Sonic repayments',async()=>{
  const first=partialPacket(),next=rangedPayment(first,2n*10n**18n);
  const base=principalPortfolio(first,pairedBuys);
  const one=roundtrip(stageSonicPrincipal(base,await plan(base,first))),before=backup(one);
  const two=roundtrip(stageSonicPrincipal(one,await plan(one,next)));
  assert.equal((await plan(two,next)).status,'already');
  const reordered=structuredClone(next);
  const {archive,blocks}=reordered.principal.range;
  reordered.principal.range={archive,blocks};
  assert.equal((await plan(two,reordered)).status,'already');
  assert.equal(two.positions.find(p=>p.id==='stake-ledger').quantityExact,'2.000000000000000003');
  for(const change of [
    r=>{r.archive[0].receipts[0].transactionHash=r.blocks[0].transactions[0]=first.evidence.receipts.withdrawal.transactionHash;},
    r=>r.blocks.shift(), r=>r.archive.pop(), r=>r.blocks.reverse(),
    r=>{r.blocks[0].parentHash=r.blocks[1].hash;},
    r=>{r.archive[0].owner=r.archive[0].receipts[0].from;},
    r=>{r.archive[0].validatorId='2';}, r=>{r.archive[0].stakeAtValidator=r.archive[0].blockHash;},
    r=>{r.archive[0].delegatorBalance='0x0';}, r=>{r.archive[0].receipts=[];},
    r=>{r.archive[0].receipts[0].logs.push(first.evidence.receipts.request.logs[0]);},
    r=>{r.archive[0].receipts[0].from=r.archive[0].owner;},
    r=>{delete r.archive[0].receipts[0].effectiveGasPrice;},
    r=>{r.archive[1].receipts[0].transactionHash=r.blocks[1].transactions[0]=r.blocks[0].transactions[0];},
    r=>{r.blocks[0].gasUsed='0x0';}, r=>{r.archive[0].receipts[0].transactionIndex='0x1';},
    r=>{r.archive[0].receipts[0].blockHash=r.archive[1].blockHash;}
  ]){
    const bad=structuredClone(next);change(bad.principal.range);
    await assert.rejects(plan(one,bad));
    await assert.rejects(plan(two,bad));
    const altered=JSON.parse(backup(two));
    change(altered.journalEntries.at(-1).sonicPrincipal.chain.range);
    assert.throws(()=>safeImport(altered),/Sonic-Principal/);
  }
  for(const range of [undefined,null,[],{complete:true,events:[]}]){
    const bad=structuredClone(next);bad.principal.range=range;
    await assert.rejects(plan(one,bad),/Block|Lücke/);
  }
  assert.equal(backup(one),before);
});

test('split Sonic purchase rejoins only on proven full return and retains FIFO on restore and sale',async()=>{
 const packet=principalPacket(),model=principalPortfolio(packet,splitBuys),before=structuredClone(model);
 const preview=await plan(model,packet);
 assert.deepEqual(preview.residual,{origin:'original-buy',date:'2025-12-29',quantityExact:'1',costBasisExact:'3'});
 const restored=roundtrip(stageSonicPrincipal(model,preview));
 assert.deepEqual(model,before);
 assert.deepEqual(restored.externalCashFlows,model.externalCashFlows);
 assert.equal((await plan(restored,packet)).status,'already');
 const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
 assert.deepEqual(costs(restored).get('stake-ledger').lots,[]);
 const free=costs(restored).get('free-ledger').lots;
 assert.equal(free.length,3);
 assert.deepEqual(free[1],{...preview.residual,quantityExact:'8.000000000000000003',costBasisExact:'24.000000000000000009'});
 for(const change of [p=>delete p.residual,p=>p.residual.quantityExact='2',p=>p.residual.costBasisExact='4',
  p=>p.residual.origin='earlier-buy',p=>p.residual.date='2025-12-28']){
  const damaged=JSON.parse(backup(restored));
  change(damaged.journalEntries.at(-1).sonicPrincipal);
  assert.throws(()=>safeImport(damaged),/Sonic-Principal/);
 }
 executeTransaction(restored,{type:'sell',date:'2026-01-03',positionId:'free-ledger',quantity:'6',unitPrice:'4'});
 assert.equal(costs(roundtrip(restored)).get('free-ledger').realizedPnLExact,'10');
});

test('a single split purchase preserves fees, tax and rounding while unverifiable purchases stay blocked',async()=>{
 const packet=principalPacket(),buys=[{...splitBuys[1],quantity:'46.000000000000000004',feeEUR:'1',taxEUR:'2'}];
 const source=principalPortfolio(packet,buys),preview=await plan(source,packet);
 const result=roundtrip(stageSonicPrincipal(source,preview));
 const lots=replayJournalQuantities(result,{includeCosts:true}).costs.get('free-ledger').lots;
 assert.deepEqual(lots,[{origin:'original-buy',date:buys[0].date,quantityExact:buys[0].quantity,costBasisExact:'141.000000000000000012'}]);
 assert.equal(units(preview.residual.costBasisExact)+units(preview.lots[0].costBasisExact),units(lots[0].costBasisExact));
 for(const alter of [{feeEUR:0},{taxEUR:0},{costsVerified:false},{amountExactEUR:'2'},{importSource:'unverified'}]){
  const model=structuredClone(source);
  Object.assign(model.bookings.find(b=>b.id==='original-buy'),alter);
  const before=structuredClone(model);
  await assert.rejects(plan(model,packet));
  assert.deepEqual(model,before);
 }
 const ambiguous=structuredClone(splitBuys);
 ambiguous[2].date=ambiguous[1].date;
 await assert.rejects(plan(principalPortfolio(packet,ambiguous),packet),/Lot/);
});

test('split funding returns across FIFO boundaries without adding the free fragment twice',async()=>{
 const first=partialPacket(2n*10n**18n),second=nextPayment(first,6n*10n**18n);
 const last=nextPayment(second,4000000000000000003n,2);
 const source=principalPortfolio(first,splitBuys);
 const settle=async(m,p)=>roundtrip(stageSonicPrincipal(m,await plan(m,p)));
 const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
 const liquid=m=>costs(m).get('free-ledger').lots;
 const one=await settle(source,first);
 assert.deepEqual(liquid(one).map(l=>l.quantityExact),['2','1','33.000000000000000001']);
 await assert.rejects(plan(one,last));
 const two=await settle(one,second);
 assert.deepEqual(liquid(two).map(l=>l.quantityExact),['5','4','33.000000000000000001']);
 const all=await settle(two,last);
 const full=await settle(source,principalPacket());
 assert.deepEqual(liquid(all),liquid(full));
 const movements=[];
 replayJournalQuantities(all,{costPeriod:{start:'2025-12-31',end:'2026-12-31',dates:[],
  positionIds:new Set(['free-ledger']),record:(entry,post,fields)=>{
   if(entry.sonicPrincipal)movements.push(fields.basis);
  }}});
 assert.deepEqual(movements,[units('4.4'),units('15.6'),units('12.000000000000000009')]);
 assert.deepEqual(costs(all).get('stake-ledger').lots,[]);
 for(const m of [one,two,all]){
  const total=state=>[...costs(state).values()].flatMap(pos=>pos.lots).reduce((map,l)=>{
   const prev=map.get(l.origin)??[0n,0n];
   map.set(l.origin,[prev[0]+units(l.quantityExact),prev[1]+units(l.costBasisExact)]);
   return map;
  },new Map());
  assert.deepEqual(total(m),total(source));
  assert.deepEqual(m.externalCashFlows,source.externalCashFlows);
 }
 for(const p of [first,second,last])assert.equal((await plan(all,p)).status,'already');
 for(const change of [p=>delete p.residual,p=>delete p.chain,p=>p.residual.costBasisExact='4',
   p=>p.residual.quantityExact='2',p=>p.chain.previousId=null,p=>p.chain.requestId='9']){
  const bad=JSON.parse(backup(all));
  change(bad.journalEntries.at(-2).sonicPrincipal);
  assert.throws(()=>safeImport(bad),/Sonic-Principal/);
 }
 for(const m of [all,full])executeTransaction(m,{type:'sell',positionId:'free-ledger',quantity:'6',unitPrice:'4',date:'2026-01-03'});
 assert.deepEqual(costs(roundtrip(all)).get('free-ledger'),costs(roundtrip(full)).get('free-ledger'));
});

test('one wei then final payout on one split purchase conserves exact fees and rejects altered checkpoints',async()=>{
 const packet=partialPacket(1n),end=nextPayment(packet,12000000000000000002n);
 const buys=[{...splitBuys[1],quantity:'46.000000000000000004',feeEUR:'1',taxEUR:'2'}];
 const base=principalPortfolio(packet,buys);
 const one=roundtrip(stageSonicPrincipal(base,await plan(base,packet)));
 const lots=(model,key)=>replayJournalQuantities(model,{includeCosts:true}).costs.get(key+'-ledger').lots;
 assert.equal(lots(one,'free')[0].quantityExact,'34.000000000000000002');
 assert.equal(lots(one,'stake')[0].quantityExact,'12.000000000000000002');
 assert.equal(units(lots(one,'free')[0].costBasisExact)+units(lots(one,'stake')[0].costBasisExact),units('141.000000000000000012'));
 const before=backup(one);
 for(const change of [p=>{p.chain.start.free=String(BigInt(p.chain.start.free)+1n);p.chain.end.free=String(BigInt(p.chain.end.free)+1n);},
   p=>p.residual.costBasisExact='3',p=>p.lots[0].costBasisExact='1']){
  const damaged=JSON.parse(before);
  change(damaged.journalEntries.at(-1).sonicPrincipal);
  assert.throws(()=>safeImport(damaged),/Sonic-Principal/);
 }
 assert.throws(()=>executeTransaction(one,{type:'transfer',date:one.bookings[0].date,positionId:'stake-ledger',
  targetPositionId:'free-ledger',quantity:'1',unitPrice:'0'}),/Sonic-Principal/);
 assert.equal(backup(one),before);
 const all=roundtrip(stageSonicPrincipal(one,await plan(one,end)));
 assert.deepEqual(lots(all,'free'),[{origin:'original-buy',date:buys[0].date,quantityExact:buys[0].quantity,costBasisExact:'141.000000000000000012'}]);
 assert.deepEqual(lots(all,'stake'),[]);
});

test('7,900 S pending vs 3,000 S paid: exact FIFO split, residual and independent reward',async()=>{
 const scale=10n**18n,total=7900n*scale;
 const buys=[{...pairedBuys[0],quantity:'1000'},{...pairedBuys[1],quantity:'6900'},pairedBuys[2]];
 const pending=pendingPacket(principalPacket(total)),model=principalPortfolio(pending,buys,'7900');
 const open=await previewSpecialChainHistory(selected(model),pending);
 assert.equal(open.balances.pending,total.toString());
 assert.equal(open.balances.active,'0');
 assert.equal(open.payment,null);
 assert.throws(()=>previewSonicPrincipal(model,selected(model),pending,open),/Auszahlung/);
 const paid=partialPacket(3000n*scale,total),proposal=await plan(model,paid);
 const saved=roundtrip(stageSonicPrincipal(model,proposal));
 assert.deepEqual(saved.externalCashFlows,model.externalCashFlows);
 // First purchase 1,000 × 2 + 1 fee. Second purchase 6,900 × 3.
 const lots=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
 const pairs=entries=>entries.map(l=>[l.quantityExact,l.costBasisExact]);
 assert.deepEqual(pairs(lots(saved).get('free-ledger').lots.slice(0,2)),[['1000','2001'],['2000','6000']]);
 assert.deepEqual(pairs(lots(saved).get('stake-ledger').lots),[['4900','14700']]);
 assert.equal((await plan(saved,paid)).status,'already');
 executeTransaction(saved,{id:'synthetic-reward',date:'2026-01-02',type:'reward',positionId:'free-ledger',quantity:'0.25',unitPrice:'2'});
 const restored=roundtrip(saved);
 assert.equal(restored.bookings.filter(b=>b.type==='reward').length,1);
 assert.deepEqual(pairs(lots(restored).get('free-ledger').lots.slice(-1)),[['0.25',null]]);
 assert.deepEqual(pairs(lots(restored).get('stake-ledger').lots),[['4900','14700']]);
});

test('funding transfer and partial payout conserve fractional purchase price and fee through restore',async()=>{
 const scale=10n**18n,packet=partialPacket(3000n*scale,7900n*scale);
 const buys=[{...pairedBuys[0],quantity:'1000'},
  {...pairedBuys[1],quantity:'6900',unitPrice:'3.000000000000000001',feeEUR:'0.03'},pairedBuys[2]];
 const funded=roundtrip(principalPortfolio(packet,buys,'7900'));
 const lots=(m,key)=>replayJournalQuantities(m,{includeCosts:true}).costs.get(key+'-ledger').lots
  .map(l=>[l.origin,l.quantityExact,l.costBasisExact]);
 // Independent decimal reference (80 significant digits, round half up once at 18 places):
 // C = 6900 * 3.000000000000000001 + 0.03, returned = C * 2000 / 6900, retained = C - returned.
 const first=[buys[0].id,'1000','2001'];
 const liquidLot=[buys[2].id,'34.000000000000000001','170.000000000000000005'];
 assert.deepEqual(lots(funded,'free'),[liquidLot]);
 assert.deepEqual(lots(funded,'stake'),[first,[buys[1].id,'6900','20700.0300000000000069']]);
 const restored=roundtrip(stageSonicPrincipal(funded,await plan(funded,packet)));
 assert.deepEqual(lots(restored,'free'),[first,[buys[1].id,'2000','6000.008695652173915043'],liquidLot]);
 assert.deepEqual(lots(restored,'stake'),[[buys[1].id,'4900','14700.021304347826091857']]);
 assert.deepEqual(restored.externalCashFlows,funded.externalCashFlows);
 assert.equal((await plan(restored,packet)).status,'already');
});
