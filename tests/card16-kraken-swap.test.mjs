import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {ledgerQuantityAudit,replayJournalQuantities} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {sourceDigest} from '../src/import-identity.js';
import {csvUndoReceipt,undoCSV} from '../src/csv-batch.js';
import {swapOpeningRows,swapFeeRows,swapBalances,swapCSV} from './card16-kraken-swap-fixture.mjs';

const file=rows=>inspectCSVBytes(new TextEncoder().encode(swapCSV(rows)),{name:'SYN-C16-Kraken.csv'});
const restore=model=>safeImport(JSON.parse(backup(model,{includeHistory:true})));
const plan=(model,rows)=>planBookingFileSelection(model,[file(rows)],{});
const opening=()=>restore(plan(blankModel(),swapOpeningRows).draft);
const balances=model=>Object.fromEntries(model.positions.map(p=>[p.symbol,p.quantityExact]));

test('Card 16 native spend/receive swap reconciles independent balances with exactly one withheld receive fee',()=>{
 const base=opening(),snapshot=JSON.stringify(base);
 assert.deepEqual(balances(base),swapBalances.before);
 const source=prepareKrakenSourcePlan([swapCSV(swapFeeRows)],{nativeAccounting:true});
 const group=source.groups[0];
 assert.equal(group.kind,'exchange');assert.deepEqual(group.issues,[]);
 assert.deepEqual(group.rows.map(r=>[r.values.txid,r.values.wallet,r.values.type,r.beforeExact,r.balanceExact]),[
  ['SYN-C16-DEBIT','spot / main','spend',swapBalances.before.BTC,swapBalances.after.BTC],
  ['SYN-C16-CREDIT','spot / main','receive',swapBalances.before.SOL,swapBalances.after.SOL],
 ]);
 assert.deepEqual(group.movements.map(m=>[m.asset,m.amountExact,m.feeExact,m.deltaExact]),[
  ['BTC','-0.12345678','0','-0.12345678'],['SOL',swapBalances.gross,swapBalances.fee,swapBalances.net],
 ]);
 const preview=plan(base,swapFeeRows);
 assert.equal(JSON.stringify(base),snapshot);assert.equal(preview.count,1);assert.deepEqual(preview.findings,[]);
 const model=restore(preview.draft),swaps=model.bookings.filter(b=>b.type==='swap');
 assert.equal(swaps.length,1);const [swap]=swaps;
 assert.equal(swap.quantityExact,swapBalances.debit);assert.equal(swap.targetQuantityExact,swapBalances.net);
 assert.equal(swap.external,false);assert.equal(swap.cashPositionId,null);assert.equal(swap.costsVerified,false);
 assert.equal(model.bookings.filter(b=>b.type==='fee').length,0);
 assert.deepEqual(balances(model),swapBalances.after);assert.equal(ledgerQuantityAudit(model).ok,true);
 assert.ok(model.positions.every(p=>p.kind==='crypto'&&p.costBasisExact===null));
 assert.deepEqual(portfolioExternalFlows(model),portfolioExternalFlows(base));
 const journal=model.journalEntries.find(j=>j.id===swap.journalEntryId);
 assert.equal(journal.source,'kraken-uh03-v1');assert.equal(journal.evidenceIds.length,2);
 assert.deepEqual(journal.postings.map(p=>p.quantityDeltaExact),['-0.12345678',swapBalances.net]);
 const origin=JSON.parse(swap.importSource.sourcePayload),bindings=new Map(origin.bindings);
 assert.equal(origin.group,group.id);
 assert.deepEqual(journal.evidenceIds,group.rows.map(row=>sourceDigest(JSON.stringify([
  'kraken-uh03-v1',model.positions.find(p=>p.id===bindings.get(row.streamId)).accountId,row.identity,
 ]))).sort());
 assert.equal(origin.payload,sourceDigest(JSON.stringify([group.payloadDigest,
  group.rows.map(r=>[r.identity,bindings.get(r.streamId)]).sort((a,b)=>a[0].localeCompare(b[0])),false])));
 const costs=replayJournalQuantities(model,{includeCosts:true}).costs;
 const target=model.positions.find(p=>p.symbol==='SOL'),debit=model.positions.find(p=>p.symbol==='BTC');
 assert.deepEqual(costs.get(debit.id).lots.map(l=>[l.quantityExact,l.costBasisExact]),[[swapBalances.after.BTC,null]]);
 assert.deepEqual(costs.get(target.id).lots.map(l=>[l.quantityExact,l.costBasisExact]),[
  [swapBalances.before.SOL,null],[swapBalances.net,null],
 ]);
 for(const rows of [swapFeeRows,[...swapFeeRows].reverse()]){
  const repeated=plan(model,rows);assert.equal(repeated.count,0);assert.equal(repeated.draft,model);
 }
 const duplicated=planBookingFileSelection(base,[file(swapFeeRows),file([...swapFeeRows].reverse())],{});
 assert.equal(duplicated.count,1);assert.deepEqual(balances(duplicated.draft),swapBalances.after);
 const undo=csvUndoReceipt(snapshot,preview.draft);undoCSV(preview.draft,undo);
 assert.equal(JSON.stringify(preview.draft),snapshot);
});

test('Card 16 unresolved fee, role, chronology, precision and source conflicts keep the whole swap open',()=>{
 const base=opening(),snapshot=JSON.stringify(base);
 const cases=[
  [swapFeeRows[0]],
  [swapFeeRows[0],{...swapFeeRows[1],fee:''}],
  [swapFeeRows[0],{...swapFeeRows[1],balance:'8.753074086'}],
  [swapFeeRows[0],{...swapFeeRows[1],feecurrency:'BTC'}],
  [swapFeeRows[0],{...swapFeeRows[1],type:'spend'}],
  [swapFeeRows[0],{...swapFeeRows[1],time:'1997-03-05 10:00:01'}],
  [swapFeeRows[0],{...swapFeeRows[1],fee:'0.0000123450000000001'}],
  [...swapFeeRows,{...swapFeeRows[1],fee:'0.000012346'}],
 ];
 for(const rows of cases){
  const result=plan(base,rows);assert.equal(result.draft,base);assert.equal(result.count,0);
  assert.ok(result.findings.length>0);assert.equal(JSON.stringify(base),snapshot);
 }
});
