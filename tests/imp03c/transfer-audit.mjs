import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {ledgerCSV} from '../ledger-live-fixture.mjs';
import {krakenCSV,krakenHeaders} from '../kraken-ledger-fixture.mjs';
import {sourceUnmodified} from '../../src/import-identity.js';
import {replayJournalQuantities} from '../../src/transactions.js';
import {register} from './register.mjs';

const test=register(import.meta.url);
const hash = 'f'.repeat(64);
const file = (name,text) => inspectCSVBytes(new TextEncoder().encode(text),{name});
const restore = model => safeImport(JSON.parse(backup(model,{includeHistory:true})));
const event = (refid,hour,type,asset,amount,balance,extra={}) => ({
  refid,time:'2025-01-01 0'+hour+':00:00',type,subtype:'',asset,amount,balance,
  subclass:asset==='EUR'?'fiat':'crypto',fee:'0',feecurrency:asset,...extra,
});
const kraken = (useHash=true) => file('kraken.csv',krakenCSV([
  event('fund',1,'deposit','EUR','100','100'),
  event('trade',2,'trade','EUR','-60','40'),
  event('trade',2,'trade','ETH','3','3'),
  event('withdraw',3,'withdrawal','ETH','-2','0.99',{fee:'0.01',txhash:useHash?hash:''}),
],useHash?[...krakenHeaders,'txhash']:krakenHeaders));
const wallet = () => file('ledger.csv',ledgerCSV([{
  'Operation Date':'2025-01-01T04:00:00.000Z','Currency Ticker':'ETH','Operation Amount':'2','Operation Hash':hash,
}]));
const run = (model,files,review={}) => planBookingFileSelection(model,files,review);
const crypto = model => model.positions.filter(p=>p.kind==='crypto');
const evidence = model => crypto(model).map(p=>[p.symbol,p.coinId,p.quantityExact,replayJournalQuantities(model,{includeCosts:true}).costs.get(p.id)?.costBasisExact]);
const ids = model => crypto(model).map(p=>p.assetId);
const first = (side,useHash) => {
  const clean=restore(run(blankModel(),[side==='wallet'?wallet():kraken(useHash)]).draft);
  assert.equal(crypto(clean).length,1);
  assert.ok(clean.bookings.some(b=>['deliver_in','deliver_out'].includes(b.type)));
  return clean;
};

test('T0 – ETH hash match, separate accounts and FIFO, replay is idempotent',()=>{
  const plan=run(blankModel(),[kraken(),wallet()]);
  const model=restore(plan.draft);
  assert.equal(plan.linkedTransfers,1);
  assert.equal(new Set(crypto(model).map(p=>p.id)).size,2);
  assert.equal(new Set(crypto(model).map(p=>p.accountId)).size,2);
  assert.deepEqual(evidence(model).map(r=>r.slice(-2)).sort(),[['0.99','19.8'],['2','40']]);
  assert.equal(run(model,[wallet(),kraken()]).count,0);
});
test('T1 – both newly imported ETH positions must have one canonical identity after restore',()=>{
  const model=restore(run(blankModel(),[kraken(),wallet()]).draft);
  assert.deepEqual(ids(model),Array(2).fill('asset:crypto%3Acg%3Aethereum'));
});
for(const side of ['kraken','wallet'])for(const useHash of [true,false]){
  test('T2 – conflicting saved ETH identity on '+side+', '+(useHash?'exact hash':'time-only choice'),()=>{
    const initial=first(side,useHash);
    // Simulate an existing user position whose symbol still matches, but explicit identity does not.
    crypto(initial)[0].coinId='ethereum-classic';
    const old=restore(initial);
    assert.ok(old.bookings.every(b=>sourceUnmodified(old,b)));
    assert.equal(crypto(old)[0].coinId,'ethereum-classic');
    const files=[side==='wallet'?kraken(useHash):wallet()];
    const before=backup(old);
    const planned=run(old,files);
    const option=planned.transferProposals[0];
    const accepted=option?.candidateIds.length
      ?run(old,files,{transfers:{[option.outgoingIds[0]]:option.candidateIds[0]}})
      :planned;
    assert.equal(backup(old),before);
    const final=restore(accepted.draft);
    assert.equal(accepted.linkedTransfers,0,JSON.stringify({transferProposals:planned.transferProposals.length,positions:evidence(final)}));
    assert.equal(planned.transferProposals.length,0);
    assert.ok(!final.bookings.some(b=>b.transferMatch));
    assert.ok(!final.journalEntries.some(e=>e.transferGroupId));
    assert.ok(!evidence(final).some(r=>r[2]==='2'&&r[3]==='40'));
    assert.equal(run(final,files).linkedTransfers,0);
  });
}

for(const useHash of [true,false]){
 test('T3 – restored '+(useHash?'automatic':'confirmed')+' link retains its exact FIFO lots and evidence',()=>{
  const files=[kraken(useHash),wallet()];
  const clean=blankModel(),draft=run(clean,files);
  const choice=draft.transferProposals[0];
  const linked=useHash?draft:run(clean,files,{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
  assert.equal(linked.linkedTransfers,1);
  const old=restore(linked.draft);
  const snapshot=m=>{
   const {costs,ok}=replayJournalQuantities(m,{includeCosts:true});
   assert.equal(ok,true);
   return crypto(m).map(p=>[p.id,p.quantityExact,costs.get(p.id).lots]);
  };
  const prior=snapshot(old);
  assert.deepEqual(evidence(old).map(r=>r.slice(-2)).sort(),[['0.99','19.8'],['2','40']]);
  assert.ok(old.bookings.every(b=>sourceUnmodified(old,b)));
  const repeated=run(old,files.toReversed());
  assert.equal(repeated.count,0);
  assert.deepEqual(snapshot(restore(repeated.draft)),prior);
  assert.deepEqual(repeated.draft.journalEntries,old.journalEntries);
  assert.deepEqual(repeated.draft.bookings,old.bookings);
 });
}
