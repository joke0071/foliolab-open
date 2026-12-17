import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {krakenCSV} from '../kraken-ledger-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const restore = model => safeImport(JSON.parse(backup(model,{includeHistory:true})));
const file = rows => inspectCSVBytes(new TextEncoder().encode(krakenCSV(rows)),{name:'kraken.csv'});
const run=(model,rows)=>planBookingFileSelection(model,[file(rows)],{});
for(const roundtrip of [true,false])for(const asset of ['LINK','XRP','ETH']){
  const stage=m=>roundtrip?restore(m):m;
  const suffix=roundtrip?'':' (no restore)';
  const tx = (h,wallet,type,amount,balance,subtype='') => ({
    txid:'LEDGER-'+h,refid:'REF-'+h,time:'2025-01-01 0'+h+':00:00',asset,wallet,type,subtype,
    amount,fee:'0',balance,feecurrency:asset,
  });
  const spot=[tx(1,'spot / main','deposit','1','1'),tx(2,'spot / main','withdrawal','-1','0')];
  const earn=tx(3,'earn / liquid','earn','2','2','reward');
  const summary=m=>({balances:m.positions.map(p=>[p.symbol,p.coinId,p.quantityExact,m.accounts.find(a=>a.id===p.accountId).name]),
    bookings:m.bookings.map(b=>b.type)});
  test('K1 – separate Kraken Spot and Earn on successive imports: '+asset+suffix,()=>{
    const full=run(blankModel(),[...spot,earn]);
    assert.equal(full.count,3,JSON.stringify(full.findings));
    const together=restore(full.draft);
    assert.equal(together.accounts.length,2);
    assert.equal(together.positions.length,2);
    const old=stage(run(blankModel(),spot).draft);
    assert.equal(old.positions[0].quantityExact,'0');
    const later=run(old,[earn]),saved=restore(later.draft);
    const repeat=run(saved,[...spot,earn]);
    const note=JSON.stringify({together:summary(together),later:summary(saved),blocked:later.findings,repeat:repeat.findings});
    if(later.count===0){
      assert.ok(later.decisions.length||later.findings.length,note);
      assert.deepEqual(saved.bookings,old.bookings);
      return;
    }
    assert.equal(saved.positions.length,2,note);
    assert.equal(saved.accounts.length,2,note);
    assert.equal(saved.positions.find(p=>p.id===old.positions[0].id).quantityExact,'0',note);
    assert.deepEqual(repeat.findings,[],note);
  });

  test('K2 – one Spot unit cannot stand in for an unknown Earn opening: '+asset+suffix,()=>{
    const reward=tx(3,'earn / liquid','earn','0.2','1.2','reward');
    const full=run(blankModel(),[spot[0],reward]);
    assert.equal(full.count,1,JSON.stringify(full.findings));
    const old=stage(run(blankModel(),[spot[0]]).draft);
    const later=run(old,[reward]),saved=restore(later.draft);
    const repeat=run(saved,[spot[0],reward]);
    const note=JSON.stringify({together:summary(full.draft),initialIssue:full.findings,later:summary(saved),blocked:later.findings,repeat:repeat.findings});
    assert.equal(saved.positions.find(p=>p.id===old.positions[0].id).quantityExact,'1',note);
    assert.equal(later.count,0,note);
    assert.ok(later.findings.length||later.decisions.length,note);
  });
}
