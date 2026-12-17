import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createProvider,createAccount,createPosition} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {fxFunding,fxConversion} from './kraken-fiat-exchange-fixture.mjs';

const restore=m=>safeImport(JSON.parse(backup(m,{includeHistory:true})));
function plan(m,...rows){
 const before=JSON.stringify(m);
 const file=inspectCSVBytes(new TextEncoder().encode(krakenCSV(rows)),{name:'Kraken.csv'});
 const p=planBookingFileSelection(m,[file],{});
 assert.equal(JSON.stringify(m),before);
 return p;
}
const credit=(asset,i=1,extra={})=>({txid:'SYN-'+i,refid:'REF-'+i,time:'2025-01-01 0'+i+':00:00',
 asset,feecurrency:asset,type:'deposit',subtype:'',wallet:'spot / main',amount:'1',balance:'1',fee:'0',...extra});
const reward=asset=>credit(asset,2,{wallet:'earn / liquid',type:'earn',subtype:'reward',amount:'2',balance:'2'});
function held(m,row){
 const p=plan(m,row);
 assert.equal(p.count,0);
 assert.ok(p.findings.length||p.decisions.length);
 assert.equal(backup(p.draft),backup(m));
}

for(const asset of ['ETH','LINK','XRP'])test('K1/K2 '+asset+' retains two independent nonempty FIFO streams in both orders',()=>{
 const spot=credit(asset),earn=reward(asset);
 for(const rows of [[spot,earn],[earn,spot]]){
  const initial=restore(plan(blankModel(),rows[0]).draft);
  if(rows[0]===spot)held(initial,{...earn,balance:'3'});
  const next=plan(initial,rows[1]);
  assert.equal(next.count,1);
  const m=restore(next.draft);
  assert.equal(new Set(m.positions.map(p=>p.accountId)).size,2);
  assert.equal(new Set(m.bookings.map(b=>b.positionId)).size,2);
  const replay=replayJournalQuantities(m,{includeCosts:true});
  assert.equal(replay.ok,true);
  for(const b of m.bookings){
   assert.deepEqual(replay.costs.get(b.positionId).lots.map(l=>l.quantityExact),[b.type==='deliver_in'?spot.amount:earn.amount]);
  }
  const repeat=plan(m,earn,spot);
  assert.equal(repeat.count,0);
  assert.deepEqual(repeat.findings,[]);
  assert.equal(backup(repeat.draft),backup(m));
 }
});

test('Kraken ETH price identity cannot select a manual position',()=>{
 const m=blankModel(),providerId='owner',accountId='account';
 m.providers.push(createProvider({id:providerId,name:'Kraken'}));
 m.accounts.push(createAccount({id:accountId,providerId,name:'own',type:'exchange'},m));
 m.positions.push(createPosition({id:'manual',providerId,accountId,name:'ETH',kind:'crypto',symbol:'ETH',coinId:'ethereum',quantity:'0'},m));
 const result=restore(plan(m,credit('ETH')).draft);
 assert.equal(result.positions.length,2);
 assert.notEqual(result.bookings[0].positionId,'manual');
 const repeat=plan(result,credit('ETH'));
 assert.equal(repeat.count,0);
 assert.deepEqual(repeat.findings,[]);
});

test('Kraken history without shared keys still reserves Spot. Conflicting wallet keys stay open',()=>{
 const spot=credit('ETH'),earn=reward('ETH');
 const m=restore(plan(blankModel(),spot).draft);
 const old=structuredClone(m);
 old.csvSourceState={version:1,bindings:[],links:[]};
 const next=restore(plan(restore(old),earn).draft);
 assert.equal(next.accounts.length,2);
 const earnKey=plan(blankModel(),earn).draft.csvSourceState.bindings.find(b=>!b.positionId).key;
 m.csvSourceState.bindings.push({key:earnKey,accountId:m.accounts[0].id,positionId:null});
 const mixed=restore(m);
 held(mixed,earn);
 held(mixed,credit('ETH',3,{balance:'2'}));
});

test('Kraken stable_coin is its own stream. EUR.HOLD is not an EUR balance and FEE remains evidence',()=>{
 const stable=credit('USDT',1,{subclass:'stable_coin'});
 const m=restore(plan(blankModel(),stable).draft);
 assert.equal(m.positions[0].quantityExact,'1');
 held(m,credit('USDT',2,{subclass:'crypto',balance:'2'}));
 const next=plan(m,credit('USDT',2,{subclass:'stable_coin',balance:'2'}));
 assert.equal(next.count,1);
 assert.equal(next.draft.positions.length,1);
 held(m,credit('FEE',3,{subclass:'internal'}));
 const funded=restore(plan(blankModel(),...fxFunding).draft);
 held(funded,credit('EUR.HOLD',3,{subclass:'fiat'}));
 const fx=restore(plan(funded,...fxConversion).draft);
 assert.equal(fx.bookings.length,2);
 assert.deepEqual(fx.positions.map(p=>p.currency).sort(),['EUR','USD']);
 assert.equal(plan(fx,...fxConversion).count,0);
});
