import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel,backup,safeImport} from '../src/model.js';
import {previewImportBatchUndo,recordImportBatch} from '../src/import-batch-undo.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {preparePortfolioRemoval} from '../src/portfolio-removal.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {FX_UNKNOWN} from '../src/fx-state.js';
import {fxFunding,fxConversion} from './kraken-fiat-exchange-fixture.mjs';
import {mixedFile,mixedFunding,mixedOut,mixedBack,expectedOut,expectedBack,byWallet} from './kraken-mixed-allocation-fixture.mjs';

const plan=(model,...files)=>planBookingFileSelection(model,files.map(({name,buffer})=>inspectCSVBytes(buffer,{name})),{accounts:{},transfers:{}});
const initial=()=>plan(blankModel(),mixedFile(mixedFunding)).draft;

test('regular planner books four native legs atomically in either direction and either order',()=>{
 const model=initial(),start=JSON.stringify(model);
 for(const files of [[mixedFile(mixedOut.slice(0,2),'A.csv'),mixedFile(mixedOut.slice(2),'B.csv')],
  [mixedFile(mixedOut.slice(2).reverse(),'A.csv'),mixedFile(mixedOut.slice(0,2).reverse(),'B.csv')]]){
  const first=plan(model,...files);
  assert.deepEqual(first.findings,[]);
  assert.deepEqual(byWallet(first.draft),expectedOut);
  assert.equal(first.count,2);
  assert.equal(JSON.stringify(model),start);
  const entries=first.draft.journalEntries.filter(j=>j.krakenMixedAllocation);
  assert.equal(entries.length,2);
  assert.deepEqual(entries[0].krakenMixedAllocation,entries[1].krakenMixedAllocation);
  assert.equal(entries[0].krakenMixedAllocation.ledgerIds.length,4);
  assert.deepEqual(entries[0].postings.map(p=>p.amountBookEURExact),[FX_UNKNOWN,FX_UNKNOWN]);
  assert.equal(first.draft.bookings.find(b=>b.id===entries[0].id).fxRate,null);
  assert.deepEqual(portfolioExternalFlows(first.draft),portfolioExternalFlows(model));
  assert.equal(ledgerQuantityAudit(first.draft).ok,true);
  const bIds=new Set(entries.map(e=>e.id));
  assert.equal(first.draft.csvSourceState.links.filter(link=>bIds.has(link.bookingId)).length,4);
  const restored=safeImport(JSON.parse(backup(first.draft)));
  const repeat=plan(restored,mixedFile([...mixedOut].reverse(),'Renamed.csv'),mixedFile());
  assert.equal(repeat.draft,restored);
  assert.deepEqual(repeat.findings,[]);
  assert.equal(repeat.reports[0].duplicates,1);
  const next=plan(restored,mixedFile([...mixedBack].reverse()));
  assert.deepEqual(next.findings,[]);
  assert.deepEqual(byWallet(next.draft),expectedBack);
  assert.deepEqual(portfolioExternalFlows(next.draft),portfolioExternalFlows(model));
 }
});

test('USD plus EUR moves both native principals while each account stays in its own currency',()=>{
 const inEuro=rows=>rows.map(row=>row.asset==='ETH'?{...row,asset:'EUR',subclass:'fiat',feecurrency:'EUR'}:row);
 const model=plan(blankModel(),mixedFile(inEuro(mixedFunding))).draft;
 const result=plan(model,mixedFile(inEuro(mixedOut)));
 assert.deepEqual(result.findings,[]);
 assert.deepEqual(result.draft.positions.filter(p=>p.currency==='EUR').map(p=>p.quantityExact).sort(),['1.975','2.575']);
 assert.deepEqual(result.draft.positions.filter(p=>p.currency==='USD').map(p=>p.quantityExact).sort(),['47.65','55.5']);
 assert.deepEqual(portfolioExternalFlows(result.draft),portfolioExternalFlows(model));
 assert.equal(result.draft.journalEntries.find(j=>j.krakenMixedAllocation&&j.nativeCurrency==='USD').postings[0].amountBookEURExact,FX_UNKNOWN);
});

test('fail closed for incomplete or inconsistent legs, source conflicts and dependent exact-looking balances',()=>{
 const model=initial();
 for(const rows of [mixedOut.slice(0,3),mixedOut.slice(0,2),[...mixedOut,{...mixedOut[0],txid:'SYN-ADDITIONAL-LEG'}],
  mixedOut.map((row,i)=>i===2?{...row,fee:'0.01'}:row),mixedOut.map((row,i)=>i===1?{...row,balance:'47.651'}:row),
  mixedOut.map((row,i)=>i===2?{...row,refid:'SYN-OTHER-REF'}:row),[...mixedOut,{...mixedOut[3],balance:'1.976'}]]){
  const result=plan(model,mixedFile(rows));
  assert.equal(result.draft,model);
  assert.ok(result.findings.length);
 }
 const later=mixedOut.map(row=>({...row,refid:'SYN-LATER-REF',txid:row.txid+'-LATER',time:'2025-08-13 12:00:00'}));
 const blocked=plan(model,mixedFile([...mixedOut.slice(0,2),...later]));
 assert.equal(blocked.draft,model);
 assert.match(blocked.findings.map(f=>f.reason).join(' '),/Quellvorgänger/);
 const saved=plan(model,mixedFile()).draft;
 const reused=mixedBack.map((row,i)=>i===0?{...row,txid:mixedOut[0].txid}:row);
 assert.match(plan(saved,mixedFile(reused)).findings[0].reason,/Ledger-ID.*bereits/);
 const malformed=JSON.parse(backup(saved));
 const own=malformed.bookings.find(b=>b.type==='transfer'&&b.reconciliationStatus==='recorded');
 malformed.bookings=malformed.bookings.filter(b=>b.id!==own.id);
 assert.throws(()=>safeImport(malformed),/gemischte Kraken/i);
});

test('a disputed mixed group blocks dependent rows while an independent same-second stream can book',()=>{
 const model=initial();
 const [usd,earn]=mixedOut;
 const disjoint={...usd,txid:'SYN-DISJOINT-DEPOSIT',refid:'SYN-DISJOINT-DEPOSIT',type:'deposit',subtype:'',
  asset:'SOL',subclass:'crypto',amount:'0.85',balance:'0.85',feecurrency:'SOL'};
 const dependent={...earn,txid:'SYN-DEPENDENT-REWARD',refid:'SYN-DEPENDENT-REWARD',time:'2025-08-13 11:00:00',
  subtype:'reward',amount:'0.05',balance:'12.45'};
 const result=plan(model,mixedFile([usd,earn,disjoint,dependent]));
 assert.equal(result.count,1);
 assert.equal(result.draft.positions.find(p=>p.symbol==='SOL').quantityExact,'0.85');
 assert.match(result.findings.map(f=>f.reason).join(' '),/Quellvorgänger/);
 const omitted={...mixedOut[2],refid:'SYN-UNPROJECTED-COMPANION',txid:'SYN-UNPROJECTED-COMPANION',time:'2025-08-13 09:30:00'};
 const later=plan(model,mixedFile([omitted,...mixedOut]));
 assert.equal(later.draft,model);
 assert.match(later.findings[0].reason,/Quellvorgänger/);
});

test('selective Undo preserves source predecessors and removes the complete latest allocation',()=>{
 const empty=blankModel(),funded=recordImportBatch(empty,plan(empty,mixedFile(mixedFunding)).draft,{id:'synthetic-mix-start',createdAt:1});
 const first=recordImportBatch(funded,plan(funded,mixedFile()).draft,{id:'synthetic-mix-one',createdAt:2});
 const last=recordImportBatch(first,plan(first,mixedFile(mixedBack)).draft,{id:'synthetic-mix-two',createdAt:3});
 const restored=safeImport(JSON.parse(backup(last)));
 assert.match(previewImportBatchUndo(restored,'synthetic-mix-start').reason,/Quellbelege/);
 assert.match(previewImportBatchUndo(restored,'synthetic-mix-one').reason,/Quellbelege/);
 const transfer=restored.bookings.find(b=>b.type==='transfer');
 assert.throws(()=>preparePortfolioRemoval(restored,{kind:'booking',ids:[transfer.id]}),/Quellvorgänger bleiben verbunden/);
 assert.throws(()=>preparePortfolioRemoval(restored,{kind:'position',ids:[transfer.targetPositionId]}),/Quellvorgänger bleiben verbunden/);
 const undo=previewImportBatchUndo(restored,'synthetic-mix-two').draft;
 assert.deepEqual(byWallet(undo),expectedOut);
 assert.deepEqual(byWallet(plan(undo,mixedFile(mixedBack)).draft),expectedBack);
 assert.deepEqual(portfolioExternalFlows(undo),portfolioExternalFlows(funded));
});

test('an earlier ledger booking on a retained source path stays protected beyond the direct predecessor',()=>{
 const empty=blankModel(),row=mixedFunding[0];
 const earlyRows=[{...row,amount:'80',balance:'80'},...mixedFunding.slice(1)];
 const early=recordImportBatch(empty,plan(empty,mixedFile(earlyRows)).draft,{id:'synthetic-mix-early',createdAt:1});
 const supplement={...row,refid:'SYN-START-SUPPLEMENT',txid:'SYN-START-SUPPLEMENT',time:'2025-08-13 09:15:00',amount:'10.75'};
 const covered=plan(early,mixedFile([supplement])).draft;
 const allocation=plan(covered,mixedFile()).draft;
 assert.equal(allocation.bookings.length,7);
 assert.match(previewImportBatchUndo(allocation,'synthetic-mix-early').reason,/abhängig|verwendet|Quellbelege/i);
 const older=allocation.bookings.find(b=>b.quantityExact==='80');
 assert.throws(()=>preparePortfolioRemoval(allocation,{kind:'booking',ids:[older.id]}),/Quellvorgänger bleiben verbunden/);
});

test('a restored FEE ID reused as a Spot/Earn leg keeps the specific binding reason',()=>{
 const opening={...mixedFunding[0],time:fxFunding[0].time,amount:'9.55',balance:'9.55'};
 const funded=plan(blankModel(),mixedFile([...fxFunding,opening,...mixedFunding.slice(1)])).draft;
 const exchange=fxConversion.map(row=>row.asset==='USD'?{...row,balance:'90.75'}:row);
 const combined=plan(funded,mixedFile([...exchange,...mixedOut]));
 assert.deepEqual(combined.findings,[]);
 const restored=safeImport(JSON.parse(backup(combined.draft))),before=JSON.stringify(restored);
 const conflict=mixedBack.map((row,i)=>i===0?{...row,txid:fxConversion[2].txid}:row);
 const held=plan(restored,mixedFile(conflict));
 assert.match(held.findings[0].reason,/bereits als FEE-Beleg oder Spot\/Earn-Bein gebunden/);
 assert.equal(held.draft,restored);assert.equal(JSON.stringify(restored),before);
});
