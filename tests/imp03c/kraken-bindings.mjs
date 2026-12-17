import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection,draftSharedImportIdentity} from '../../src/shared-import.js';
import {krakenCSV} from '../kraken-ledger-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const restore = model => safeImport(JSON.parse(backup(model,{includeHistory:true})));
const file = rows => inspectCSVBytes(new TextEncoder().encode(krakenCSV(rows)),{name:'kraken.csv'});
const run=(model,rows)=>planBookingFileSelection(model,[file(rows)],{});
for(const asset of ['LINK','ETH']){
  const tx = (h,type,amount,balance,extra={}) => ({
    txid:'LEDGER-'+h,refid:'REF-'+h,time:'2025-01-01 0'+h+':00:00',asset,wallet:'spot / main',type,subtype:'',
    amount,fee:'0',balance,feecurrency:asset,...extra,
  });
  const first=tx(1,'deposit','3','3');
  const next=tx(2,'withdrawal','-2','0.9',{fee:'0.1'});
  test('K3 – stale Kraken '+asset+' binding with conflicting CoinGecko ID cannot fund withdrawal and fee',()=>{
    const initial=restore(run(blankModel(),[first]).draft);
    assert.equal(initial.positions.length,1);
    initial.positions[0].coinId='bitcoin';
    const old=restore(initial);
    const replay=run(old,[first]);
    assert.equal(replay.count,0);
    const identity=draftSharedImportIdentity(old,[file([next])]);
    const plan=run(old,[next]),saved=restore(plan.draft);
    const note=JSON.stringify({
      status:identity.rows.map(row=>row.status),
      balances:saved.positions.map(p=>[p.symbol,p.coinId,p.quantityExact,p.assetId]),
      booked:saved.bookings.map(b=>[b.type,b.quantityExact]),
      warnings:plan.findings,
    });
    assert.equal(plan.count,0,note);
    assert.equal(saved.positions[0].quantityExact,'3');
  });
}
