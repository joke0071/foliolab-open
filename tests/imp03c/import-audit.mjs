import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {nativeImportPreview} from '../../src/shared-import-ui.js';
import {replayJournalQuantities} from '../../src/transactions.js';
import {ledger,kraken,ethIn,csvFile,bitpanda,bittr,ledgerFull} from '../p0-multi-csv-fixture.mjs';
import {credit,purchase,stake,csv} from '../ap43-rd4-fixture.mjs';
import {linkIn,ethIn as gasIn,linkOut,gas,source,xrpIn,xrpOut} from '../ledger-debit-roles-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const docs = files => files.map(({name,buffer})=>inspectCSVBytes(buffer,{name}));
const restore = model => safeImport(JSON.parse(backup(model,{includeHistory:true})));
const run = (files,model=blankModel(),review={}) => {
  const prior=JSON.stringify(model);
  const plan=planBookingFileSelection(model,docs(files),review);
  assert.equal(JSON.stringify(model),prior,'preview mutated source');
  return plan;
};
const role = (m,p)=>m.accounts.find(a=>a.id===p.accountId).name;
const origin = (m,p)=>m.providers.find(a=>a.id===p.providerId).name;
const bySymbol=(m,t)=>m.positions.filter(p=>p.symbol===t);
const linkedWallet=ledger('ETH.csv',[ethIn]);
const earning=csvFile('stake.csv',csv([credit,purchase,stake]));
const roundtrip = files=>{
  const plan=run(files);
  assert.ok(plan.count>0);
  assert.deepEqual(plan.findings,[]);
  const m=restore(plan.draft);
  assert.deepEqual(m.positions.map(p=>[p.id,p.assetId]),restore(m).positions.map(p=>[p.id,p.assetId]));
  const replay=run([...files].reverse(),m);
  assert.equal(replay.count,0);
  assert.equal(replay.draft,m);
  return m;
};
function separate(m,expected){
  const eth=bySymbol(m,'ETH');
  const {costs,ok}=replayJournalQuantities(m,{includeCosts:true});
  assert.equal(ok,true);
  assert.equal(new Set(eth.map(p=>p.accountId)).size,expected.length);
  assert.equal(new Set(eth.map(p=>p.id)).size,expected.length);
  assert.deepEqual(eth.map(p=>[origin(m,p),role(m,p),p.quantityExact,costs.get(p.id).costBasisExact]).sort(),expected.sort());
  const keys=eth.map(p=>[origin(m,p),role(m,p),p.assetId]);
  assert.ok(eth[0].assetId&&new Set(eth.map(p=>p.assetId)).size===1,JSON.stringify(keys));
}
test('I1 | One asset, three providers, hash transfer, independent FIFO and reward',()=>{
  const m=roundtrip([bitpanda,linkedWallet,kraken()]);
  separate(m,[['Bitpanda','Spot','0.125',null],['Kraken','Spot','0.99','19.8'],['Ledger Live','Synthetic wallet','2','40']]);
});
test('I2 | Bitpanda Spot and Earn plus Kraken and Ledger Live',()=>{
  const m=roundtrip([earning,kraken(),linkedWallet]);
  const cash=m.positions.filter(p=>p.kind==='cash');
  assert.equal(new Set(cash.map(p=>p.accountId)).size,2);
  assert.deepEqual(cash.map(p=>[p.currency,p.quantityExact,p.coinId||null]).sort(),[['EUR','150',null],['EUR','40',null]]);
  separate(m,[['Bitpanda','Spot','2.5','62.890625'],['Bitpanda','Earn','1.5','37.734375'],
    ['Kraken','Spot','0.99','19.8'],['Ledger Live','Synthetic wallet','2','40']]);
});
test('I3 | Bittr cash stays fiat, BTC stays separately booked',()=>{
  const m=roundtrip([bittr,ledgerFull]);
  const [cash]=m.positions.filter(p=>p.kind==='cash');
  assert.ok(cash);
  assert.deepEqual([origin(m,cash),cash.currency,cash.assetId,!!cash.coinId,cash.quantityExact],['Bittr','EUR','asset:fiat%3Aeur',false,'0']);
  const btc=bySymbol(m,'BTC');
  assert.equal(new Set(btc.map(p=>p.assetId)).size,1);
  assert.equal(new Set(btc.map(p=>p.accountId)).size,2);
  assert.deepEqual(btc.map(p=>p.quantityExact).sort(),['0','0.0251']);
});
test('I4 | Token principal and gas in two files, no replay of a single leg',()=>{
  const m=roundtrip([source([gasIn,gas]),source([linkIn,linkOut])]);
  assert.deepEqual(m.positions.map(p=>[p.symbol,p.quantityExact]).sort(),[['ETH','1.998'],['LINK','16.6']]);
  assert.equal(new Set(m.positions.map(p=>p.assetId)).size,2);
  assert.deepEqual(m.bookings.filter(b=>b.type==='fee').map(b=>[b.positionId,b.quantityExact]),[[bySymbol(m,'ETH')[0].id,'0.002']]);
  for(const leg of [gas,linkOut])assert.equal(run([source([leg])],m).count,0);
});
test('I5 | Legacy XRP without coin ID keeps original identity on restore and can replay prior receipts',()=>{
  const initial=restore(run([source([xrpIn])]).draft);
  assert.equal(initial.positions.length,1);
  initial.positions[0].coinId='';
  const m=restore(initial);
  assert.ok(!m.positions[0].coinId);
  const repeat=run([source([xrpIn])],m);
  assert.equal(repeat.count,0);
  assert.equal(repeat.draft,m);
  assert.ok(!restore(repeat.draft).positions[0].coinId);
});
test('I6 | Ambiguous transfer can be selected in preview, unknown choice cannot link',()=>{
  const files=[kraken(false),linkedWallet];
  const m=blankModel(),plan=run(files,m);
  assert.equal(plan.linkedTransfers,0);
  assert.equal(plan.transferProposals.length,1);
  const [{outgoingIds:[out],candidateIds:[into]}]=plan.transferProposals;
  assert.ok(out&&into);
  const preview=nativeImportPreview(m,plan,docs(files),{retained:new Set(),transfers:{}});
  const html=typeof preview==='string'?preview:preview.markup;
  assert.ok(html.includes('data-import-transfer="'+out+'"'));
  assert.ok(html.includes('value="'+into+'"'));
  assert.equal(run(files,m,{transfers:{[out]:'unrelated-id'}}).linkedTransfers,0);
  const accepted=run(files,m,{transfers:{[out]:into}});
  assert.equal(accepted.linkedTransfers,1);
  assert.equal(run(files,restore(accepted.draft)).count,0);
});
test('I7 | Explicitly incompatible XRP identity cannot fund a debit and its fee',()=>{
  const initial=restore(run([source([xrpIn])]).draft);
  initial.positions[0].coinId='stellar';
  const m=restore(initial);
  assert.equal(m.positions[0].coinId,'stellar');
  const plan=run([source([xrpIn,xrpOut])],m);
  assert.equal(plan.count,0);
  assert.equal(plan.draft.positions[0].quantityExact,'70');
});
