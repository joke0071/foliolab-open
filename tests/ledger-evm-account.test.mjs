import test from 'node:test';
import assert from 'node:assert/strict';
import {backup} from '../src/model.js';
import {sourceDigest} from '../src/import-identity.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {r,run,restore} from './imp03c/ledger-fixture.mjs';
import {ledger} from './p0-multi-csv-fixture.mjs';
import {xrpFailed,xrpIn} from './ledger-debit-roles-fixture.mjs';

const address='0x'+'1'.repeat(40);
const symbols=['ETH','LINK','stETH','AVAX','sAVAX','S'];
const credit=(asset,i)=>({...r(asset,'IN',i,String(i),address),'Account Name':asset==='S'?'Sonic':'Shared address'});
const rows=symbols.map((asset,i)=>credit(asset,i+1));
const position=(model,asset)=>model.positions.find(p=>p.symbol===asset.toUpperCase());
const digest=x=>sourceDigest(JSON.stringify(x));
const ref=digest(address),source='ledger-live-csv-v1';

function check(m){
 assert.equal(m.accounts.length,3);
 assert.equal(m.positions.length,6);
 assert.equal(m.bookings.length,6);
 const ids=symbols.map(a=>position(m,a).accountId);
 assert.equal(new Set(ids).size,3);
 assert.deepEqual(ids,[ids[0],ids[0],ids[0],ids[3],ids[3],ids[5]]);
 const replay=replayJournalQuantities(m,{includeCosts:true});
 assert.equal(replay.ok,true);
 for(const [i,asset] of symbols.entries()){
  const p=position(m,asset);
  assert.equal(p.id,'csv-pos-'+digest([source,ref,p.symbol]));
  assert.equal(p.quantityExact,String(i+1));
  assert.deepEqual(replay.costs.get(p.id).lots.map(l=>l.quantityExact),[String(i+1)]);
  assert.deepEqual(m.bookings.filter(b=>b.positionId===p.id).map(b=>b.importSource.accountId),[p.accountId]);
 }
 assert.equal(position(m,'S').coinId,'');
}

test('L1-A/B: one EVM address, three destinations and six separate lots across order, splits and restore',()=>{
 for(const order of [rows,[...rows].reverse()]){
  const together=run(order);
  assert.equal(together.count,6);
  check(restore(together.draft));
  let model;
  for(const row of order){
   const plan=run([row],model);
   assert.equal(plan.count,1);
   model=restore(plan.draft);
  }
  check(model);
  for(const asset of symbols)assert.equal(position(model,asset).accountId,position(together.draft,asset).accountId);
  const repeat=run([...order].reverse(),model);
  assert.equal(repeat.count,0);
  assert.deepEqual(repeat.findings,[]);
  assert.equal(backup(repeat.draft),backup(model));
 }
});

test('L1-B: ETH cannot cover AVAX or stETH, even after restore',()=>{
 const m=restore(run([rows[0]]).draft),before=backup(m);
 for(const asset of ['AVAX','stETH']){
  const p=run([r(asset,'OUT',7,'1',address)],m);
  assert.equal(p.count,0);
  assert.match(p.findings[0].reason,/Bestand/);
  assert.equal(backup(p.draft),before);
 }
});

test('L1-B: preserve a legacy address binding, hold a conflicting destination without splitting it',()=>{
 const m=run([rows[0]]).draft;
 const old=position(m,'ETH').accountId;
 const binding=m.csvSourceState.bindings.find(b=>b.accountId===old&&!b.positionId);
 binding.key=digest([source,ref]);
 const prior=restore(m),result=restore(run([rows[1],rows[3]],prior).draft);
 assert.equal(position(result,'LINK').accountId,old);
 assert.notEqual(position(result,'AVAX').accountId,old);
 assert.deepEqual(result.bookings.find(b=>b.id===prior.bookings[0].id),prior.bookings[0]);
 const target=result.csvSourceState.bindings.find(b=>!b.positionId&&b.accountId!==old);
 target.accountId=old;
 const mixed=restore(result),before=backup(mixed);
 const p=run([credit('AVAX',7)],mixed);
 assert.equal(p.count,0);
 assert.match(p.findings[0].reason,/Zuordnung/);
 assert.equal(backup(p.draft),before);
});

for(const [base,token] of [['ETH','stETH'],['AVAX','sAVAX']]){
 test('L1-B: '+base+' liquid staking retains both evidence owners after restore',()=>{
  const pair=[r(base,'OUT',7,'1',address),r(token,'IN',7,'0.9',address)];
  const initial=restore(run([credit(base,2),...pair]).draft);
  assert.equal(initial.bookings.filter(b=>b.type==='swap').length,1);
  assert.equal(position(initial,base).accountId,position(initial,token).accountId);
  const repeat=run([...pair].reverse(),initial);
  assert.equal(repeat.count,0);
  assert.deepEqual(repeat.findings,[]);
  const one=run([pair[1]],initial);
  assert.equal(one.count,0);
  assert.match(one.findings[0].reason,/Liquid Staking/);
 });
}

test('L1-C: four distinct failed XRP FEES each require independent debit evidence',()=>{
 const model=restore(run([xrpIn]).draft),before=backup(model);
 const fees=['a','b','c','d'].map(h=>({...xrpFailed,'Operation Type':'FEES','Operation Hash':h.repeat(64)}));
 const p=run(fees,model);
 assert.equal(p.count,0);
 assert.equal(p.findings.length,4);
 assert.equal(new Set(p.findings.map(f=>f.line)).size,4);
 for(const item of p.findings)assert.match(item.reason,/XRP fehlgeschlagen.*Netzwerkgebühr separat belegen/);
 assert.equal(backup(p.draft),before);
});

const labelled=['ETH','LINK','stETH','WETH','MATIC','POL','AVAX','sAVAX','S'].map((asset,i)=>({
 ...credit(asset,i+1),'Account Name':i<6?'Ethereum 1':i<8?'Avalanche C-Chain 1':'Sonic 1'
}));
const [eth,link,,weth,matic,pol,avax]=labelled;
const rename=(row,name)=>({...row,'Account Name':name});
const files=(a,b,model)=>run([],model,[ledger('A.csv',a),ledger('B.csv',b)]);

function projection(m){
 const replay=replayJournalQuantities(m,{includeCosts:true});
 assert.equal(replay.ok,true);
 assert.deepEqual([m.accounts.length,m.positions.length,m.bookings.length],[3,9,9]);
 return labelled.map((row,i)=>{
  const p=position(m,row['Currency Ticker']),network=i<6?'ethereum':i<8?'avalanche':'sonic';
  assert.equal(p.accountId,'csv-a-'+digest([source,ref,'network',network]));
  assert.equal(p.id,'csv-pos-'+digest([source,ref,p.symbol]));
  const lots=replay.costs.get(p.id).lots;
  assert.deepEqual(lots.map(l=>l.quantityExact),[String(i+1)]);
  return [p.id,p.accountId,p.quantityExact,lots];
 });
}

test('L1b-A: exact EVM labels partition destinations without giving unknown tokens transfer or price identities',()=>{
 const m=restore(run(labelled).draft);
 projection(m);
 for(const asset of ['WETH','MATIC','POL','S']){
  assert.equal(position(m,asset).coinId,'');
  assert.equal(m.journalEntries.find(e=>e.importTransfer?.asset===asset).importTransfer.network,null);
 }
});

test('L1b-B: native or tokens first across files and restored imports keep identical targets and FIFO',()=>{
 const expected=projection(run(labelled).draft);
 const tokens=[weth,matic,pol],native=labelled.filter(row=>!tokens.includes(row));
 for(const [a,b] of [[tokens,native],[native,tokens]]){
  const first=restore(run(a).draft);
  for(const plan of [files(a,b),run(b,first)]){
   assert.deepEqual(plan.findings,[]);
   const m=restore(plan.draft);
   assert.deepEqual(projection(m),expected);
   const repeat=files(b,a,m);
   assert.equal(repeat.count,0);
   assert.deepEqual(repeat.findings,[]);
   assert.equal(backup(repeat.draft),backup(m));
  }
 }
});

function held(plan,before){
 assert.equal(plan.count,0);
 assert.match(plan.findings[0].reason,/Zuordnung/);
 assert.equal(backup(plan.draft),before);
}

test('L1b-C: incompatible scopes hold even equal observation IDs before the first posting',()=>{
 for(const other of [weth,credit('WETH',8)]){
  const wrong=rename(other,'Avalanche C-Chain 1');
  for(const [a,b] of [[weth,wrong],[wrong,weth]]){
   const plan=files([a,link],[b]);
   assert.equal(plan.count,1);
   assert.deepEqual(plan.draft.positions.map(p=>p.symbol),['LINK']);
   assert.match(plan.findings[0].reason,/Zuordnung/);
  }
 }
 const m=restore(run([eth,weth]).draft),before=backup(m);
 held(run([rename(eth,'Sonic 1')],m),before);
 held(run([rename(credit('WETH',8),'Avalanche C-Chain 1')],m),before);
});

test('L1b-C: an unscoped EVM token cannot use a foreign restored binding',()=>{
 const a=rename(matic,'Unknown'),b={...a,'Account xpub':'0x'+'2'.repeat(40),'Operation Hash':'a'.repeat(64)};
 for(const swap of [false,true]){
  const model=run([a,b]).draft;
  const [left,right]=model.positions;
  for(const binding of model.csvSourceState.bindings){
   if(!swap&&binding.accountId!==right.accountId)continue;
   const foreign=binding.accountId===right.accountId?left:right;
   binding.accountId=foreign.accountId;
   if(binding.positionId)binding.positionId=foreign.id;
  }
  const m=restore(model);
  held(run([{...b,'Operation Hash':'b'.repeat(64)}],m),backup(m));
 }
});

test('L1b-D: keep a compatible historical account, never silently reunite a split holding',()=>{
 const legacy=run([eth,weth]).draft;
 const account=legacy.accounts[0].id;
 legacy.csvSourceState.bindings.find(b=>!b.positionId).key=digest([source,ref]);
 const prior=restore(legacy),next=run([pol,avax],prior);
 assert.equal(next.count,2);
 assert.equal(position(next.draft,'POL').accountId,account);
 assert.notEqual(position(next.draft,'AVAX').accountId,account);
 for(const b of prior.bookings)assert.deepEqual(next.draft.bookings.find(x=>x.id===b.id),b);
 const split=restore(run([eth,rename(weth,'Unknown')]).draft);
 assert.equal(split.accounts.length,2);
 held(run([rename(credit('WETH',8),'Ethereum 1')],split),backup(split));
});

test('L1b-E: similar labels and non-EVM identities cannot grant a network or an alias',()=>{
 for(const name of ['Ethereum 10','avalanche C-Chain 1','My Sonic 1','Unknown']){
  const p=run([rename(weth,name)]);
  assert.equal(p.count,1);
  assert.equal(p.draft.accounts[0].id,'csv-a-'+digest([source,ref]));
  assert.equal(p.draft.positions[0].symbol,'WETH');
  assert.equal(p.draft.journalEntries[0].importTransfer.network,null);
 }
 const invalid=address.slice(0,-1);
 const p=run([{...weth,'Account xpub':invalid}]);
 assert.equal(p.draft.accounts[0].id,'csv-a-'+digest([source,digest(invalid)]));
});

test('L1b-D: two different networks cannot both claim the same legacy token account',()=>{
 const prior=restore(run([rename(weth,'Unknown'),rename(matic,'Unknown')]).draft);
 const before=backup(prior);
 const later=[rename(credit('WETH',7),'Ethereum 1'),rename(credit('MATIC',8),'Sonic 1')];
 for(const order of [later,[...later].reverse()])held(run(order,prior),before);
 const linked=run([later[0],eth],prior);
 assert.equal(linked.count,2);
 assert.equal(position(linked.draft,'ETH').accountId,prior.accounts[0].id);
});

test('L1b-E: a renamed export can reuse its exact existing scope without assigning one to a new token',()=>{
 const prior=restore(run([eth,weth]).draft);
 const result=run([rename(credit('WETH',7),'Renamed')],prior);
 assert.equal(result.count,1);
 assert.equal(position(result.draft,'WETH').id,position(prior,'WETH').id);
 assert.equal(result.draft.accounts.length,1);
 const other=run([rename(pol,'Renamed')],prior);
 assert.equal(other.count,1);
 assert.equal(position(other.draft,'POL').accountId,'csv-a-'+digest([source,ref]));
});
