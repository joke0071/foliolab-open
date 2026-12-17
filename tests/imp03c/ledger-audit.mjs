import {ledgerCSV} from '../ledger-live-fixture.mjs';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {bittr} from '../p0-multi-csv-fixture.mjs';
import assert from 'node:assert/strict';
import {r,run,restore,summary} from './ledger-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const evidence=(p)=>JSON.stringify(summary(p));
const evm='0x'+'1'.repeat(40);
const native=(symbol,n,label)=>({...r(symbol,'IN',n,'3',evm),'Account Name':label});
test('L1 | Confirmed ETH and AVAX networks stay separate at the same EVM address, LINK stays with ETH',()=>{
 const eth=native('ETH',1,'Ethereum 1'),avax=native('AVAX',2,'Avalanche C-Chain 1'),link=native('LINK',3,'Ethereum 1');
 const initial=run([eth,avax,link]);
 const m=restore(initial.draft);
 assert.equal(initial.count,3,evidence(initial));
 assert.equal(run([avax,link,eth],m).count,0);
 const owner=s=>m.positions.find(p=>p.symbol===s).accountId;
 assert.equal(owner('ETH'),owner('LINK'));
 const info={accounts:m.accounts.map(a=>a.name),rows:m.journalEntries.map(e=>[e.importTransfer.asset,e.importTransfer.network,e.postings[0].accountId])};
 assert.notEqual(owner('ETH'),owner('AVAX'),JSON.stringify(info));
});
for(const type of ['IN','REWARD','OUT']){
 test('L2 | Conflicting restored ADA coin ID cannot be used for '+type,()=>{
  const opening=r('ADA','IN',1),next=r('ADA',type,2,'1');
  const first=restore(run([opening]).draft);
  first.positions[0].coinId='stellar';
  const m=restore(first);
  assert.equal(m.positions[0].assetId,'asset:crypto%3Acg%3Astellar');
  assert.equal(run([opening],m).count,0);
  const added=run([next],m);
  const saved=restore(added.draft);
  assert.equal(saved.positions[0].quantityExact,'3',evidence(added));
  assert.equal(added.count,0);
 });
}
test('L3 | Bittr follow-up purchase cannot use BTC position identified as Stellar',()=>{
 const [header,row]=bittr.buffer.toString().split('\n');
 const receipt=data=>({...bittr,buffer:Buffer.from(header+'\n'+data)});
 const first=run([],blankModel(),[receipt(row)]);
 assert.equal(first.count,3,evidence(first));
 const m=restore(first.draft);
 m.positions.find(p=>p.kind==='crypto').coinId='stellar';
 const old=restore(m);
 const next=receipt(row.replace('2025-01-01','2025-01-03').replace('a'.repeat(64),'b'.repeat(64)));
 const p=run([],old,[next]),saved=restore(p.draft);
 assert.equal(saved.bookings.length,3,evidence(p));
 assert.equal(p.count,0);
 assert.deepEqual(saved.journalEntries,old.journalEntries);
 assert.deepEqual(saved.positions,old.positions);
});
test('L4 | A single stETH credit shown as stETH and STETH across two CSVs cannot be credited twice',()=>{
 const a=native('stETH',1,'Ethereum 1'), b={...a,'Currency Ticker':'STETH'};
 const duplicate=run([a],blankModel(),[{name:'same.csv',buffer:Buffer.from(ledgerCSV([a]))}]);
 assert.equal(duplicate.count,1,evidence(duplicate));
 const p=run([a],blankModel(),[{name:'same.csv',buffer:Buffer.from(ledgerCSV([b]))}]);
 const m=restore(p.draft);
 assert.ok(p.count<=1,evidence(p));
 assert.notEqual(m.positions[0]?.quantityExact,'6');
});

import {solanaOpening,failedSolanaFee} from '../p0-multi-csv-fixture.mjs';
for(const status of ['Confirmed','Failed']){
 test('L7 | '+status+' SOL FEES require matching identity and debit once',()=>{
  const opening={...solanaOpening,'Operation Amount':'3'};
  const fee={...failedSolanaFee,Status:status};
  const old=restore(run([opening]).draft);
  const result=run([fee],old);
  assert.equal(result.count,1,evidence(result));
  const saved=restore(result.draft);
  assert.equal(saved.positions[0].quantityExact,'2.999994999');
  assert.deepEqual(saved.bookings.filter(b=>b.type==='fee').map(b=>b.quantityExact),['0.000005001']);
  assert.equal(run([fee],saved).count,0);
  // Synthetic damaged backup, separate from the valid CSV control above.
  old.positions[0].coinId='stellar';
  const altered=restore(old),before=backup(altered);
  const blocked=run([fee],altered);
  assert.equal(blocked.count,0);
  assert.match(blocked.reports[0].blocked,/Zielposition/);
  assert.equal(backup(blocked.draft),before);
 });
}
