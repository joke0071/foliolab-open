import assert from 'node:assert/strict';
import test from 'node:test';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {sourceUnmodified} from '../src/import-identity.js';
import {loadCSVValuations} from '../src/csv-valuation.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {classicOrderFiles} from './flatex-quantity-fixture.mjs';

const plan=(m,files)=>planBookingFileSelection(m,rd6Documents(files),{});
const restore=m=>safeImport(JSON.parse(backup(m)));
const interest={0:'08.05.2003',1:'08.05.2003',4:'Zinsgutschrift',5:'BANK-OLD',6:'1'};
const cashOnly=classicOrderFiles({otherCash:[interest]}).slice(1);
test('Classic executed units survive unresolved cash, fresh and after a cash-only import',async()=>{
 for(const reverse of [false,true]){
  const files=classicOrderFiles({reverse,otherCash:[interest]});
  const old=restore(plan(blankModel(),cashOnly).draft);
  assert.deepEqual(old.bookings.map(b=>b.type),['interest']);
  for(const m of [blankModel(),old]){
   const before=backup(m),result=plan(m,reverse?files.toReversed():files);
   assert.equal(backup(m),before);
   assert.equal(result.count,2-m.bookings.length);
   const saved=restore(result.draft);
   assert.deepEqual(saved.bookings.map(b=>b.type).sort(),['buy','interest']);
   const position=saved.positions.find(p=>p.isin),wallet=saved.positions.find(p=>p.kind==='cash');
   assert.equal(position.quantityExact,'2.375');
   assert.equal(wallet.quantityExact,'1');
   assert.ok(wallet.cashOpenFrom);
   assert.deepEqual(portfolioExternalFlows(saved),[]);
   assert.equal(position.costBasisExact,null);
   const replay=replayJournalQuantities(saved,{includeCosts:true});
   assert.equal(replay.ok,true);
   assert.ok(saved.bookings.every(b=>sourceUnmodified(saved,b)));
   const priced=await loadCSVValuations(saved,{enabled:false,directories:[]});
   assert.equal(priced.view.positions.find(p=>p.id===position.id).kind,'etf');
   assert.equal(priced.current,0);
   const bytes=backup(saved);
   for(const input of [files,files.toReversed(),[files[0]],[files[1]],files.concat(files)]){
    const repeat=plan(saved,input);
    assert.equal(repeat.count,0);
    assert.equal(repeat.draft,saved);
    assert.equal(backup(saved),bytes);
   }
  }
 }
});
