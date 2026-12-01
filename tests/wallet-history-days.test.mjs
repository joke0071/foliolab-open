import test from 'node:test';import assert from 'node:assert/strict';
import {historyDays,rawQuantity} from '../src/wallet-history-days.js';
import {historyEventId} from '../src/wallet-history-core.js';
import {event,stream} from './wallet-history-fixtures.mjs';
test('WH05 day checkpoints retain exact amounts, unknown coverage and UTC boundary',()=>{
 const events=[event({timestamp:'2026-10-23T23:59:59.000Z',quantityBaseUnits:'2'}),event({txid:'two',timestamp:'2026-10-24T00:00:00.000Z',blockHeight:'11',blockHash:'block-11'})];
 const s=stream({throughBlock:'11',coverage:{...stream().coverage,toBlock:'11',tipHash:'block-11'}}),session={events,streams:[s]},before=JSON.stringify(session);
 const rows=historyDays(session);assert.deepEqual(rows.map(r=>r.quantityBaseUnits),['2','3']);assert.deepEqual(rows.map(r=>r.date),['2026-10-23','2026-10-24']);assert.equal(JSON.stringify(session),before);
 assert.equal(historyDays({...session,streams:[{...s,opening:null}]}).every(r=>r.quantityBaseUnits===null),true);
 assert.equal(historyDays(session,{limit:1}).length,1);assert.equal(rawQuantity('7',24),'0.000000000000000000000007');assert.equal(rawQuantity(null,18),'Unbekannt');
});
test('WH07 unchanged quantities between fully covered events are proven, never price-interpolated',()=>{
 const session={events:[event({timestamp:'2026-10-22T00:00:00.000Z',quantityBaseUnits:'2'}),event({txid:'last',timestamp:'2026-10-24T00:00:00.000Z',blockHeight:'11',blockHash:'block-11'})],streams:[stream({throughBlock:'11',coverage:{...stream().coverage,toBlock:'11',tipHash:'block-11'}})]};
 assert.deepEqual(historyDays(session).map(r=>[r.date,r.quantityBaseUnits]),[['2026-10-22','2'],['2026-10-23','2'],['2026-10-24','3']]);
});
test('UTC Bitcoin replay counts a fee once, including duplicate events and a net debit',()=>{
 const asset={network:'bitcoin',chainId:'mainnet',assetId:'BTC',contract:null,decimals:8};
 const start=event({...asset,timestamp:'2026-10-23T23:59:59.000Z',txid:'synthetic-opening',
  locator:{kind:'vout',index:'0',subindex:'0'},quantityBaseUnits:'100000000'});
 const movement={...asset,timestamp:'2026-10-24T00:00:00.000Z',txid:'synthetic-spend',blockHeight:'11',blockHash:'block-11'};
 const debit=event({...movement,locator:{kind:'vout',index:'1',subindex:'0'},type:'outgoing',quantityBaseUnits:'-20000000'});
 const fee=event({...movement,locator:{kind:'fee',index:'0',subindex:'0'},type:'fee',quantityBaseUnits:'-100000'});
 const netDebit={...debit,quantityBaseUnits:'-20100000'};
 const includedFee={...fee,includedInEventId:historyEventId(netDebit)};
 const balanceStream=stream({...asset,throughBlock:'11',coverage:{...stream().coverage,toBlock:'11',tipHash:'block-11'}});
 const expected=[['2026-10-23','100000000'],['2026-10-24','79900000']];
 for(const events of [[start,debit,fee],[fee,debit,start,debit,fee],[start,netDebit,includedFee]]){
  const rows=historyDays({events,streams:[balanceStream]});
  assert.deepEqual(rows.map(({date,quantityBaseUnits})=>[date,quantityBaseUnits]),expected);
 }
});
