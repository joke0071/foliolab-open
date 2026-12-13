import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,safeImport} from '../src/model.js';
import {executeTransaction,replayJournalQuantities} from '../src/transactions.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {deletedImportFingerprint,sourceDigest} from '../src/import-identity.js';
import {previewImportBatchUndo,recordImportBatch} from '../src/import-batch-undo.js';
import {independentReward} from './ap43-rd4-fixture.mjs';
import {custodyDeposit,manualPositions} from './ap43-rd4-audit-fixture.mjs';
import {fifo,multi} from './ap43-rd10-replay-fixture.mjs';
import {portable,previewWindow,previewSelection,review} from './ap43-rd10-replay-lab.mjs';

const stored=w=>review(blankModel(),w.archived).draft;
const preview=(m,w=fifo,rows=w.statement)=>previewWindow(m,17,w,rows);
const restored=p=>safeImport(JSON.parse(p.raw));
const quantities=m=>m.positions.map(p=>[p.id,p.quantityExact]).sort();
const costs=m=>[...replayJournalQuantities(m,{includeCosts:true}).costs].sort();
const checkHeld=(m,w,rows,reason)=>{
 const before=portable(m),p=preview(m,w,rows);
 assert.deepEqual(p,{status:'held',reason});
 assert.equal(portable(m),before);
};

test('RD.10 late evidence preserves every retained posting and changes FIFO consumption of the same sale',()=>{
 const base=stored(fifo),snapshot=portable(base),positions=base.positions;
 const currentSale=base.bookings.find(b=>b.type==='sell');
 const original=review(base,fifo.statement);
 assert.equal(original.count,0);
 assert.equal(original.findings[0].code,'chronology-open');
 const plan=preview(base,fifo,[...fifo.statement].reverse());
 assert.equal(plan.status,'ready',plan.reason);
 assert.equal(plan.added,2);
 const next=restored(plan),fresh=review(blankModel(),fifo.statement).draft;
 assert.deepEqual(costs(next),costs(fresh));
 assert.deepEqual(quantities(next),quantities(fresh));
 assert.equal(positions.find(p=>p.symbol==='ETH').costBasisExact,'40');
 assert.equal(next.positions.find(p=>p.symbol==='EUR').quantityExact,'220.625');
 const eth=next.positions.find(p=>p.symbol==='ETH');
 assert.equal(eth.costBasisExact,'130');
 assert.equal(eth.realizedPnLExact,'0');
 const prior=plan.before.find(p=>p.position===eth.id),after=plan.after.find(p=>p.position===eth.id);
 assert.equal(prior.realized,'10');
 assert.notDeepEqual(prior.uses.find(([id])=>id===currentSale.journalEntryId),after.uses.find(([id])=>id===currentSale.journalEntryId));
 assert.deepEqual(after.costs.lots.map(l=>[l.date,l.quantityExact,l.costBasisExact]),[['2017-02-03','0.5','50'],['2017-02-11','1','80']]);
 for(const key of ['bookings','journalEntries','externalCashFlows']){
  for(const old of base[key])assert.equal(JSON.stringify(next[key].find(row=>row.id===old.id)),JSON.stringify(old));
 }
 assert.equal(preview(next).status,'existing');
 assert.equal(review(next,fifo.statement).count,0);
 assert.equal(portable(base),snapshot);
});

test('RD.10 transfer, swap and separate asset fee propagate old lots together and retain unknown basis',()=>{
 const base=stored(multi),p=preview(base,multi);
 assert.equal(p.status,'ready',p.reason);
 const next=restored(p),fresh=review(blankModel(),multi.statement).draft;
 assert.deepEqual(costs(next),costs(fresh));
 const btc=next.positions.find(row=>row.symbol==='BTC');
 assert.equal(btc.costBasisExact,null);
 const earn=next.positions.find(row=>next.accounts.find(a=>a.id===row.accountId).name==='Earn');
 assert.deepEqual(replayJournalQuantities(next,{includeCosts:true}).costs.get(earn.id).lots.map(l=>[l.date,l.quantityExact,l.costBasisExact]),
  [['2017-02-03','0.125','12.5']]);
 const fee=next.bookings.find(b=>b.type==='fee');
 assert.equal(fee.quantityExact,'0.0625');
 assert.deepEqual(fee,base.bookings.find(b=>b.id===fee.id));
 assert.deepEqual(next.bookings.filter(b=>!base.bookings.some(old=>old.id===b.id)).map(b=>b.type).sort(),['buy','deposit']);
 assert.equal(preview(next,multi).status,'existing');
});

test('RD.10 transitively protected Earn booking leaves its entire window untouched and DOT independently bookable',()=>{
 const m=stored(multi),earn=m.positions.find(row=>m.accounts.find(a=>a.id===row.accountId).name==='Earn');
 executeTransaction(m,{type:'deliver_in',positionId:earn.id,date:'2017-02-20',quantity:'0.5'});
 const w={...multi,statement:[...multi.statement,independentReward],balances:[...multi.balances,['Spot','DOT','0','0.187500000000000001']]};
 const snapshot=portable(m),p=previewSelection(m,17,w,[w.statement]);
 assert.deepEqual(p.parts.map(r=>[r.status,r.reason]),[['held','protected-manual-or-linked-booking'],['ready',undefined]]);
 const next=restored(p);
 assert.equal(p.added,1);
 assert.equal(next.positions.find(row=>row.symbol==='DOT').quantityExact,'0.187500000000000001');
 for(const key of ['positions','bookings','journalEntries'])for(const old of safeImport(JSON.parse(snapshot))[key])
  assert.deepEqual(next[key].find(row=>row.id===old.id),old);
 assert.equal(portable(m),snapshot);
});

test('RD.10 holds conflicting, incomplete and unordered sources and never borrows later coverage',()=>{
 const m=stored(fifo),[cash,buy]=fifo.statement;
 checkHeld(m,fifo,[...fifo.statement,{...buy,'Amount Fiat':'101'}],'source-conflict');
 checkHeld(m,fifo,fifo.statement.slice(1),'incomplete-or-changed-statement');
 checkHeld(m,{...fifo,from:cash.Timestamp},fifo.statement,'interval-unproven');
 checkHeld(m,{...fifo,balances:fifo.balances.slice(1)},fifo.statement,'opening-or-closing-unproven');
 for(const [time,code] of [[cash.Timestamp,'simultaneous-order-unproven'],['2017-02-01T12:00:00Z','balance-uncovered']]){
  const w={...fifo,statement:[cash,{...buy,Timestamp:time},...fifo.archived]};
  checkHeld(m,w,w.statement,code);
 }
 const paired={...multi,statement:multi.statement.slice(0,-1)};
 checkHeld(stored(multi),paired,paired.statement,'missing-swap-leg');
 const foreign=structuredClone(m);
 foreign.bookings[0].notes='Geänderte manuelle Anmerkung';
 checkHeld(foreign,fifo,fifo.statement,'stored-source-or-binding-changed');
});

test('RD.10 preserves portable provenance, foreign manual data and enforces tombstones through encrypted restore',async()=>{
 const foreign=manualPositions([{id:'foreign',currency:'USD',quantity:'0.25'}]);
 foreign.providers[0].name='Unabhängiger Anbieter';
 Object.assign(foreign.positions[0],{fxRate:0.8125,fxRateExact:'0.8125',fxRateDate:'2017-01-31',fxSource:'Synthetic dated FX'});
 const m=review(foreign,fifo.archived).draft;
 recordImportBatch(foreign,m,{id:'synthetic-archived',createdAt:1});
 const unrelated=review(blankModel(),[independentReward]).draft.bookings[0];
 m.csvSourceState.bindings.push({key:sourceDigest('synthetic-foreign-stream'),
  positionId:foreign.positions[0].id,accountId:foreign.accounts[0].id});
 m.csvSourceState.deleted=[deletedImportFingerprint(unrelated.importSource)];
 const old=portable(m),p=preview(safeImport(JSON.parse(old)));
 assert.equal(p.status,'ready',p.reason);
 const encrypted=await encryptBackup(p.raw,'rein-synthetischer-Test');
 const next=safeImport(JSON.parse(await decryptBackup(JSON.parse(encrypted),'rein-synthetischer-Test')));
 assert.equal(next.version,m.version);
 assert.deepEqual(next.csvSourceState,m.csvSourceState);
 assert.equal(next.positions.find(row=>row.id==='foreign').fxRateExact,'0.8125');
 assert.deepEqual(next.positions.find(row=>row.id==='foreign'),safeImport(JSON.parse(old)).positions.find(row=>row.id==='foreign'));
 assert.equal(preview(next).status,'existing');
 assert.equal(review(next,[independentReward]).count,0);
 const changed=restored(p),backfill=changed.bookings.find(b=>!m.bookings.some(old=>old.id===b.id));
 const deleted=safeImport(JSON.parse(old));deleted.csvSourceState.deleted.push(deletedImportFingerprint(backfill.importSource));
 checkHeld(deleted,fifo,fifo.statement,'deleted-source');
 const tracked=recordImportBatch(m,changed,{id:'synthetic-backfill',createdAt:2});
 const reversal=previewImportBatchUndo(tracked,'synthetic-backfill');
 assert.equal(Boolean(reversal.draft),false);
 assert.match(reversal.reason,/spätere Buchung.*FIFO-Lots/);
});

test('RD.10 v2 opening without dated lot inventory stays protected after encrypted restore',async()=>{
 const old=manualPositions([{id:'cash',quantity:'12.5'},{id:'spot',quantity:'0.2'}]);
 const legacy={version:2,providers:old.providers,accounts:old.accounts,positions:old.positions,bookings:[],snapshots:[]};
 const encrypted=await encryptBackup(JSON.stringify(legacy),'synthetischer-Altbestand');
 const model=safeImport(JSON.parse(await decryptBackup(JSON.parse(encrypted),'synthetischer-Altbestand')));
 assert.equal(model.journalEntries.length,0);
 assert.deepEqual(model.openingPositions.map(o=>[o.quantityExact,o.asOf]),[['12.5',null],['0.2',null]]);
 checkHeld(model,fifo,fifo.statement,'archived-source-mismatch');
});

test('RD.10 retains the existing sequence when an earlier same-day event would require renumbering',()=>{
 const [cash,buy]=fifo.statement;
 const earlier={...cash,Timestamp:'2017-02-10T07:00:00Z'};
 const w={...fifo,statement:[earlier,{...buy,Timestamp:'2017-02-10T07:30:00Z'},...fifo.archived]};
 checkHeld(stored(w),w,w.statement,'stored-order-needs-resequencing');
});

test('RD.10 requires counterpart evidence for late native transfers and a finite debtor scope for a positive fee',()=>{
 const receipt={...custodyDeposit,Timestamp:'2017-02-04T08:38:12Z'};
 const w={...fifo,statement:[...fifo.statement,receipt],balances:[fifo.balances[0],['Spot','ETH','0','2']]};
 checkHeld(stored(fifo),w,w.statement,'external-transfer-boundary');
 const undocumented={...independentReward,Fee:'0.01','Fee asset':'-'};
 const fees={...fifo,statement:[...fifo.statement,undocumented]};
 assert.deepEqual(previewSelection(stored(fifo),17,fees,[fees.statement]),
  {revision:17,added:0,parts:[{status:'held',reason:'fee-debit-scope-unproven'}]});
 const disputed={...fifo.statement[1],Fee:'0.01','Fee asset':'-'};
 const bounded={...fifo,statement:[fifo.statement[0],disputed,...fifo.archived,independentReward],
  balances:[...fifo.balances,['Spot','DOT','0','0.187500000000000001']],
  feeDebtors:{[disputed['Transaction ID']]:['EUR','ETH']}};
 const base=stored(fifo),before=portable(base);
 const reason='Fee asset: Betragswährung nicht bestimmbar.';
 const together=previewSelection(base,17,bounded,[bounded.statement]);
 assert.deepEqual(together,{revision:17,added:0,parts:[{status:'held',reason},{status:'held',reason}]});
 const partial=previewSelection(base,17,bounded,[bounded.statement.slice(0,-1),[independentReward]]);
 assert.deepEqual(partial.parts.map(p=>[p.status,p.reason]),[['held',reason],['ready',undefined]]);
 assert.equal(partial.added,1);
 const next=restored(partial);
 assert.equal(next.positions.find(p=>p.symbol==='DOT').quantityExact,'0.187500000000000001');
 for(const key of ['positions','bookings','journalEntries'])for(const old of safeImport(JSON.parse(before))[key])
  assert.deepEqual(next[key].find(row=>row.id===old.id),old);
 assert.equal(portable(base),before);
});
