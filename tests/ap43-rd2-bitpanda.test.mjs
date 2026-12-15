import test from 'node:test';
import assert from 'node:assert/strict';
import {bitpandaCSV,bitpandaHeaders} from './bitpanda-fixture.mjs';
import {backup,blankModel,safeImport} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {parseBitpandaCSV} from '../src/bitpanda-preview.js';
import {confirmBitpandaImport,previewBitpandaImport} from '../src/bitpanda-import.js';

import {planBookingFileSelection} from '../src/shared-import.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {changedFunding,complete,conflictingLegacy,fee,funding,rd2CSV,transfer} from './ap43-rd2-fixture.mjs';

const inspect=text=>inspectCSVBytes(new TextEncoder().encode(text),{name:'RD2-Labor.csv'});
const plan=(model,text)=>planBookingFileSelection(model,[inspect(text)],{accounts:{},transfers:{}});

test('RD.2 keeps every source record and distinguishes missing reference currency from a positive fee',()=>{
 const text=rd2CSV([transfer,fee,funding]),file=inspect(text);
 assert.equal(file.kind,'bitpanda');
 assert.equal(file.headerLine,4);
 const rows=file.document.rows;
 assert.deepEqual(rows.map(row=>row.line),[5,6,7]);
 assert.deepEqual(file.sourceRows.map(row=>row.line),[5,6,7]);
 assert.deepEqual(rows.map(row=>row.fieldFindings),parseBitpandaCSV(text).rows.map(row=>row.fieldFindings));
 const expected=[
  [5,'optional-reference-currency-missing','Asset market price',9,'Asset market price currency',10],
  [6,'positive-fee-currency-missing','Fee',13,'Fee asset',14],
 ];
 const locations=findings=>findings.map(({line,code,amountField,amountColumn,currencyField,currencyColumn})=>
  [line,code,amountField,amountColumn,currencyField,currencyColumn]);
 assert.deepEqual(locations(rows.flatMap(row=>row.fieldFindings)),expected);
 assert.deepEqual(locations(file.findings.filter(f=>f.code)),expected);
 for(const [line,,amount,amountColumn,currency,currencyColumn] of expected){
  const record=file.sourceRows.find(row=>row.line===line),row=rows.find(row=>row.line===line);
  assert.equal(record.cells[amountColumn-1],row.values[amount]);
  assert.equal(record.cells[currencyColumn-1],row.values[currency]);
 }
 assert.equal(rows[0].numbers['Asset market price'],'0');
 assert.equal(rows[0].values['Asset market price currency'],'');
 assert.equal(rows[1].numbers.Fee,'0.0625');
 assert.equal(rows[1].values['Fee asset'],'');
 assert.deepEqual(rows[2].issues,[]);
 assert.deepEqual(rows[2].fieldFindings,[]);
 const withCurrency=inspect(rd2CSV([{...transfer,'Asset market price currency':'CHF'},
  {...fee,Fee:'0','Fee asset':''},funding]));
 assert.ok(withCurrency.document.rows.every(row=>row.fieldFindings.length===0));
 assert.equal(withCurrency.findings.some(f=>/Betragswährung/.test(f.message)),false);
});

test('Only a zero transfer reference can omit currency, keeping independent funding',()=>{
 const partial=plan(blankModel(),rd2CSV([transfer,funding]));
 assert.equal(partial.count,1);
 assert.equal(partial.draft.bookings[0].quantityExact,'169.625');
 assert.match(partial.findings[0].reason,/Gegenbereich/);
 assert.equal(plan(partial.draft,rd2CSV([transfer,funding])).count,0);
 for(const [row,currency] of [[{...transfer,'Asset market price':'1'},'Asset market price currency'],[fee,'Fee asset']]){
  const model=blankModel(),before=JSON.stringify(model),text=rd2CSV([row,funding]);
  const held=plan(model,text);
  assert.equal(held.count,0);
  assert.equal(held.draft,model);
  assert.equal(held.reports[0].blocked,currency+': Betragswährung nicht bestimmbar.');
  assert.equal(JSON.stringify(model),before);
  const direct=previewBitpandaImport(model,[rd2CSV([row])],{},{netConfirmed:true,nativeAccounting:true});
  assert.equal(direct.ready,0);
  assert.equal(direct.groups[0].status,'blocked');
  assert.equal(direct.issues[0].message,currency+': Währung/Asset zur Quellzahl ungeklärt.');
  assert.equal(JSON.stringify(direct.simulated),before);
  assert.throws(()=>confirmBitpandaImport(model,[rd2CSV([row])],{},{
   baseline:direct.baseline,confirmed:true,netConfirmed:true,nativeAccounting:true,
  }),/Ungeklärte Vorgänge/);
 }
 const completeReference=plan(blankModel(),rd2CSV([{...transfer,'Asset market price currency':'CHF'},funding]));
 assert.equal(completeReference.count,1);
 assert.equal(completeReference.findings.length,1);
 assert.equal(completeReference.draft.bookings[0].type,'deposit');
});

test('RD.2 leaves complete settlements exact through FIFO and protects a disputed legacy identity',()=>{
 const booked=plan(blankModel(),complete);
 assert.equal(booked.count,3);
 assert.deepEqual(booked.findings,[]);
 const crypto=booked.draft.positions.find(p=>p.symbol==='ETH');
 const cash=booked.draft.positions.find(p=>p.kind==='cash');
 assert.equal(crypto.quantityExact,'3.25');
 assert.equal(crypto.costBasisExact,'83.2');
 assert.equal(cash.quantityExact,'100.875');
 const result=replayJournalQuantities(booked.draft,{includeCosts:true}).costs.get(crypto.id);
 assert.deepEqual(result.lots.map(lot=>[lot.quantityExact,lot.costBasisExact]),[['3.25','83.2']]);
 const conflict=plan(booked.draft,conflictingLegacy);
 assert.equal(conflict.count,0);
 assert.equal(conflict.draft,booked.draft);
 assert.match(conflict.findings[0].reason,/Dieselbe Bitpanda-ID enthält widersprüchliche Quellfelder/);
 assert.deepEqual(inspect(conflictingLegacy).document.rows.map(row=>row.line),[5,6]);
 const changed=plan(booked.draft,rd2CSV([changedFunding]));
 assert.equal(changed.count,0);
 assert.equal(changed.draft,booked.draft);
 assert.match(changed.findings[0].reason,/Vorhandener Bitpanda-Vorgang.*geändert/);
 const repeat=plan(booked.draft,complete);
 assert.equal(repeat.count,0);
 assert.equal(repeat.reports[0].duplicates,3);
 assert.deepEqual(repeat.findings,[]);
 assert.equal(repeat.draft,booked.draft);
});

test('reordered headers locate both missing fields on one row without guessing a rate or rounding the fee',()=>{
 const headers=[...bitpandaHeaders].reverse();
 const disputed={...transfer,'Asset market price':'0.000','Asset market price currency':'-',
  Fee:'0.000000000000000001','Fee asset':'-'};
 const text=bitpandaCSV([disputed,funding],{headers});
 const file=inspect(text);
 assert.deepEqual(file.findings.filter(f=>f.code).map(f=>[f.line,f.amountColumn,f.currencyColumn,f.amountExact]),
  [[4,10,9,'0'],[4,6,5,'0.000000000000000001']]);
 assert.equal(plan(blankModel(),text).count,0);
 const priced=inspect(rd2CSV([{...transfer,'Asset market price':'1'}]));
 assert.deepEqual(priced.document.rows[0].fieldFindings,[]);
 assert.ok(priced.findings.some(f=>/Betragswährung/.test(f.message)));
});

test('held files leave previously archived Bitpanda series, dust and reward evidence intact',()=>{
 const trade={...fee,'Transaction Type':'buy',Fee:'0','Fee asset':'EUR','Amount Fiat':'1'};
 const series=Array.from({length:25},(_,i)=>({...trade,'Transaction ID':'SYN-BCI-'+i}));
 const dust={...trade,'Transaction ID':'SYN-DUST',Timestamp:'2018-06-15T16:00:00Z','Amount Fiat':'0.01'};
 const reward={...dust,'Transaction ID':'SYN-REWARD','Transaction Type':'reward','In/Out':'incoming','Amount Asset':'0.02'};
 const first=plan(blankModel(),rd2CSV([...series,dust,reward]));
 assert.equal(first.count,1);
 assert.equal(first.findings.filter(f=>f.ignored).length,26);
 const restored=safeImport(JSON.parse(backup(first.draft))),before=JSON.stringify(restored);
 assert.equal(restored.csvSourceState.bitpandaIgnored.length,26);
 assert.equal(restored.positions.find(p=>p.symbol==='ETH').quantityExact,'0.02');
 for(const problem of [transfer,fee]){
  const held=plan(restored,rd2CSV([problem,series[0],dust,reward]));
  assert.equal(held.draft,restored);
  assert.equal(held.count,0);
  assert.equal(JSON.stringify(restored),before);
 }
});
