import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,economic} from './shared-import-fixture.mjs';
import {readSharedImportFiles,previewSharedImport,confirmSharedImport} from '../src/shared-import.js';
import {inspectCSVBytes} from "../src/csv-intake.js";
import {ap02SmallFiles,ap02LargeFiles,ap02Defects} from "./ap02-intake-fixture.mjs";
import {krakenCSV} from "./kraken-ledger-fixture.mjs";
import {ledgerCSV} from "./ledger-live-fixture.mjs";
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {backup,safeImport} from '../src/model.js';
import {csvUndoReceipt,undoCSV} from '../src/csv-batch.js';
const expected={wallet:'0.0248',p0:'100',p1:'3',p2:'0.00000083',bp0:'3.1',bp1:'99',etf:'2',cash:'78.25'};
const perms=a=>a.length?a.flatMap((v,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[v,...p])):[[]];
test('five native providers: 120 file orders, one complete draft, overlaps, restore, replay and exact undo',()=>{
 let canonical;
 for(const order of perms(['bittr','ledger','kraken','bitpanda','flatex'])){
  const f=fixture(),before=JSON.stringify(f.m),files=order.flatMap(k=>f.files.filter(file=>file.name.includes(k))),sources=readSharedImportFiles(files);
  const plan=previewSharedImport(f.m,sources,f.choices,{at:'2026-11-05T13:00:00Z'});assert.equal(JSON.stringify(f.m),before);assert.equal(plan.changed,true);
  const m=confirmSharedImport(f.m,sources,f.choices,plan,{confirmed:true,backupConfirmed:true});
  assert.deepEqual(Object.fromEntries(m.positions.map(p=>[p.id,p.quantityExact])),expected);assert.equal(m.bookings.length,6);assert.equal(m.externalCashFlows.length,1);assert.equal(m.externalCashFlows[0].amountExactEUR,'1000');
  assert.equal(m.bookings.find(b=>b.notes.startsWith('Kraken-Gebühr')).quantityExact,'0.00000017');assert.equal(m.bookings.find(b=>b.netSettlement).feeEUR,null);assert.equal(m.bookings.find(b=>b.netSettlement).taxEUR,null);
  const state=economic(m);if(canonical)assert.deepEqual(state,canonical);else canonical=state;
  const restored=safeImport(JSON.parse(backup(m,{includeHistory:true})));assert.deepEqual(economic(restored),state);
  const repeat=previewSharedImport(restored,sources,f.choices);assert.equal(repeat.changed,false);assert.throws(()=>confirmSharedImport(restored,sources,f.choices,repeat,{confirmed:true,backupConfirmed:true}),/keine neuen/);
  undoCSV(m,csvUndoReceipt(before,m));assert.equal(JSON.stringify(m),before);
 }
});
test('any blocked provider cancels the whole draft; baseline, choices, source, consent and prepared draft are bound',()=>{
 const f=fixture(),sources=readSharedImportFiles(f.files),before=JSON.stringify(f.m),p=previewSharedImport(f.m,sources,f.choices);
 for(const flags of [{},{confirmed:true},{backupConfirmed:true}])assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,flags));
 const c=structuredClone(f.choices);c.bitpanda.expectedClosing.bp0='999';assert.throws(()=>previewSharedImport(f.m,sources,c),/Bitpanda/);assert.equal(JSON.stringify(f.m),before);
 f.m.settings.showSmall=!f.m.settings.showSmall;assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,{confirmed:true,backupConfirmed:true}),/erneut/);f.m=JSON.parse(before);
 assert.throws(()=>confirmSharedImport(f.m,sources,c,p,{confirmed:true,backupConfirmed:true}),/erneut/);
 const changed=structuredClone(sources);changed.files[0].name='changed';assert.throws(()=>confirmSharedImport(f.m,changed,f.choices,p,{confirmed:true,backupConfirmed:true}),/erneut/);
 p.simulated.positions[0].quantityExact='0';assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,{confirmed:true,backupConfirmed:true}),/Entwurf/);
 assert.equal(JSON.stringify(f.m),before);
});
test('unsupported, oversized, and mixed malformed files never silently drop a source',()=>{
 const f=fixture();assert.throws(()=>readSharedImportFiles([...f.files,{name:'unknown.csv',text:'a,b\n1,2'}]),/Nicht unterstützt/);
 assert.throws(()=>readSharedImportFiles(Array(21).fill(f.files[0])),/20/);
 assert.throws(()=>readSharedImportFiles([{name:'large.csv',text:'x'.repeat(2000001)}]),/2 MB/);
});

test('AP02 reads every original profile as bytes and retains source fields and physical lines',()=>{
 const files=ap02SmallFiles();
 const expected=files.map(({name,kind,rows})=>({name,kind,rows}));
 const forward=readSharedImportFiles(files),reverse=readSharedImportFiles([...files].reverse());
 assert.deepEqual(forward.files,expected);
 assert.deepEqual(forward.documents,[...reverse.documents].reverse());
 const [depot,konto,panda,,,,generic,native,report]=forward.documents;
 assert.equal(depot.document.encoding,'windows-1252');assert.equal(depot.document.type,'depot');
 assert.equal(depot.document.rows[0].values.transactionReference,'0003');
 assert.equal(depot.document.rows[0].values.depot,'000-SYN');
 assert.equal(depot.document.rows[0].values.description,'Synthetischer Ölpreis €\r\nzweite Zeile');
 assert.equal(depot.document.rows[0].values.unit,'Stk.');
 assert.equal(depot.document.rows[0].values.priceCurrency,'');
 assert.equal(depot.sourceRows[0].cells.at(-1),'Originalwert');
 assert.equal(konto.document.type,'account');assert.equal(konto.document.rows[0].values.amountCurrency,'');
 assert.match(konto.findings[0].message,/Währung unbekannt/);
 assert.equal(panda.document.preambleRecords,5);assert.equal(panda.headerLine,7);
 assert.deepEqual(panda.document.rows.map(r=>r.line),[8,9,10,11]);
 assert.equal(panda.document.rows[0].values['Transaction ID'],'00021');
 assert.deepEqual(panda.document.rows.map(r=>r.numbers['Tax Fiat']),['0',null,null,null]);
 assert.equal(generic.document.rows[0].Notiz,'Größe, Zeile\n"zwei"');
 assert.deepEqual(generic.document.lines,[3]);assert.equal(generic.document.rows[0].ID,'0005');
 assert.equal(native.document.rows[0].id,'0006');assert.equal(report.kind,'flatex-report');
});

test('AP02 handles 10,000 data rows including 6,000 from one provider and keeps file limits',()=>{
 const files=ap02LargeFiles(),analysis=readSharedImportFiles(files);
 assert.deepEqual(analysis.files.map(f=>f.rows),[3000,3000,2500,1500]);
 assert.equal(analysis.documents[1].sourceRows.at(-1).line,3001);
 assert.equal(analysis.documents[2].sourceRows.at(-1).line,2506);
 assert.deepEqual(readSharedImportFiles([...files].reverse()).files.reverse(),analysis.files);
 const both=readSharedImportFiles(files.slice(0,2));
 assert.equal(both.kraken.reduce((sum,doc)=>sum+doc.rows.length,0),6000);
 const text='Date;Type;Quantity\n'+'1999-01-01;buy;01\n'.repeat(5000);
 assert.equal(inspectCSVBytes(new TextEncoder().encode(text)).rows,5000);
 assert.match(inspectCSVBytes(new TextEncoder().encode(text+'1999-01-01;buy;02\n')).findings[0].message,/5.000/);
});

test('AP02 reports syntax, conflicting required fields, missing currency and ambiguous profiles at their source',()=>{
 const inspect=text=>inspectCSVBytes(new TextEncoder().encode(text));
 const [kraken,conflict,currency]=ap02Defects().map(f=>inspectCSVBytes(f.bytes));
 assert.equal(kraken.kind,'kraken');assert.match(kraken.findings[0].message,/Kraken.*Spalten/);
 assert.equal(conflict.findings[0].line,2);assert.match(conflict.findings[0].message,/Widersprüchliche Pflichtspalten/);
 assert.deepEqual(currency.findings,[{line:2,message:'Betragswährung nicht bestimmbar.'}]);
 const kr=krakenCSV().split('\n'),leg=ledgerCSV().split('\n');
 assert.match(inspect(kr[0]+','+leg[0]+'\n'+kr[1]+','+leg[1]).findings[0].message,/mehrdeutig/);
 const quoted=ap02SmallFiles()[2];
 const duplicate=new TextDecoder().decode(quoted.bytes).replace('Extra,','Fee asset,');
 assert.match(inspect(duplicate).findings[0].message,/Bitpanda.*doppelte Pflichtspalte/);
 const bad=inspect(kr[0]+'\n"nicht geschlossen');
 assert.equal(bad.kind,'kraken');assert.equal(bad.findings[0].line,2);assert.match(bad.findings[0].message,/Anführungszeichen/);
});

test('Flatex Beta depot and account stay distinct from malformed native exports',()=>{
 const inspect=text=>inspectCSVBytes(Buffer.from(text));
 const depot=inspect('Buchtag;Valuta;ISIN;Bezeichnung;Nominal;Buchungsinformationen;TA-Nr.;Kurs;Depot\n02.01.1999;04.01.1999;IE00SYNTH001;ETF;2;ORDER Kauf;0003;3,25;SYN-DEPOT');
 const account=inspect('Buchungstag;Valuta;Zahlungspfl.;Buchungsinformationen;TA.Nr.;Betrag\n02.01.1999;04.01.1999;SYN-PAYER;ORDER Kauf;0003;-6,50');
 for(const file of [depot,account]){
  assert.equal(file.kind,'flatex-beta');
  assert.equal(file.rows,1);
 }
 const native=nativeFlatexCSV();
 assert.equal(inspect(native).kind,'flatex');
 const malformed=inspect(native.replace('Nominal;;','Nominal;Stück;').replace('Kurs;;','Kurs;Kurswährung;'));
 assert.equal(malformed.kind,'flatex');
 assert.equal(malformed.failed,true);
});
