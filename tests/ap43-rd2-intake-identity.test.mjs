import assert from 'node:assert/strict';
import test from 'node:test';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {sourceDigest} from '../src/import-identity.js';
import {parseKrakenLedgerCSV} from '../src/kraken-ledger.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {assetSafety,assetSafetyRows,balance,bittrRepeat,changed,duplicate,fee,foreign,invalidFeeRef,invalidOnly,
 invalidPrincipalRef,original,originalRef,otherBranch,quantity,replacementRef,zeroFeeRef} from './ap43-rd2-identity-fixture.mjs';

const inspect=file=>inspectCSVBytes(file.buffer,{name:file.name});
const group=ref=>sourceDigest(JSON.stringify(['kraken-ref-v1',ref]));
const plan=(model,...files)=>planBookingFileSelection(model,files.map(inspect),{accounts:{},transfers:{}});
const amounts=model=>model.positions.map(p=>[p.kind==='cash'?p.currency:p.symbol,p.quantityExact]).sort();

test('BOM, single-character asset and fee survive renamed repetition and an equal ID from another provider',()=>{
 const model=blankModel(),before=JSON.stringify(model),input=inspect(original);
 assert.deepEqual(input.findings,[]);
 const first=plan(model,original,duplicate,foreign);
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(first.findings,[]);
 assert.deepEqual(amounts(first.draft),[['S',balance],['SOL','37']]);
 const bookings=first.draft.bookings;
 assert.deepEqual(bookings.filter(b=>b.importSource.sourceId==='kraken-uh03-v1').map(b=>[b.type,b.quantityExact,b.importSource.fileId]).sort(),
  [['deliver_in',quantity,group(originalRef)],['fee',fee,group(originalRef)]]);
 assert.equal(bookings.filter(b=>b.importSource.sourceId==='bitpanda-uh03-v1').length,1);
 const restored=safeImport(JSON.parse(backup(first.draft)));
 const again=plan(restored,duplicate,foreign);
 assert.equal(again.count,0);
 assert.deepEqual(again.findings,[]);
 assert.equal(JSON.stringify(again.draft),JSON.stringify(restored));
});

test('a conflicting Kraken leg blocks both asserted references and retains the independent group',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 for(const inputs of [[original,otherBranch],[otherBranch,original]]){
  const docs=inputs.map(inspect);
  const source=prepareKrakenSourcePlan(docs.map(f=>f.document),{nativeAccounting:true});
  assert.deepEqual(source.groups.filter(g=>g.issues.some(i=>i.includes('widersprüchliche Quellfelder'))).map(g=>g.id).sort(),
   [group(originalRef),group(replacementRef)].sort());
  assert.deepEqual(source.ledgerRecords.map(({file,line})=>[file,line]),docs.flatMap((f,i)=>f.sourceRows.map(r=>[i,r.line])));
  assert.deepEqual(source.ledgerRecords.filter(r=>r.status==='conflict').map(r=>r.refid).sort(),[originalRef,replacementRef].sort());
  const preview=plan(model,...inputs);
  assert.deepEqual(amounts(preview.draft),[['ETH','0.75']]);
  assert.deepEqual(preview.findings.map(f=>f.id).sort(),[group(originalRef),group(replacementRef)].sort());
 }
 assert.equal(JSON.stringify(model),before);
});

test('a stored Kraken ledger ID cannot post again under a replacement reference',()=>{
 const model=plan(blankModel(),original).draft;
 const restored=safeImport(JSON.parse(backup(model))),before=JSON.stringify(restored);
 const next=plan(restored,changed,foreign);
 assert.equal(next.count,1);
 assert.deepEqual(next.findings.map(f=>[f.id,f.line,f.files]),[[group(replacementRef),2,[changed.name]]]);
 assert.deepEqual(amounts(next.draft),[['S',balance],['SOL','37']]);
 assert.deepEqual(next.draft.bookings.filter(b=>b.importSource.sourceId==='kraken-uh03-v1'),restored.bookings);
 assert.deepEqual(next.draft.csvSourceState,restored.csvSourceState);
 assert.equal(JSON.stringify(restored),before);
});

test('ledger intake partitions repeats and documentary exclusions without inventing a booking',()=>{
 const excluded=krakenCSV([
  {txid:'SYN-RD2-CREDIT',asset:'FEE',subclass:'internal'},
  {txid:'SYN-RD2-ALLOCATION',type:'earn',subtype:'autoallocation'}
 ]);
 const docs=[inspect(original),inspect(duplicate),inspect(fileFor('excluded.csv',excluded))];
 const source=prepareKrakenSourcePlan(docs.map(f=>f.document),{nativeAccounting:true});
 assert.deepEqual(source.ledgerRecords.map(({file,line,status})=>[file,line,status]),
  [[0,2,'observed'],[1,2,'duplicate'],[2,2,'excluded'],[2,3,'excluded']]);
 assert.equal(source.ledgerRecords[0].identity,source.ledgerRecords[1].identity);
 assert.equal(source.groups.length,1);
 assert.equal(source.repeated,1);
});

function fileFor(name,text){return {name,buffer:Buffer.from(text)};}

test('required Kraken denominations hold their references without assigning them or affecting independent rows',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const only=plan(model,invalidOnly);
 assert.equal(only.count,0);
 assert.equal(only.draft,model);
 assert.deepEqual(only.findings,[{id:group(invalidPrincipalRef),files:[invalidOnly.name],line:2,
  reason:'asset: Betragswährung nicht bestimmbar. feecurrency: Betragswährung nicht bestimmbar.'}]);
 for(const [file,rows] of [[assetSafety,assetSafetyRows],[fileFor('reordered.csv',krakenCSV([...assetSafetyRows].reverse())),[...assetSafetyRows].reverse()]]){
  const source=inspect(file),parsed=parseKrakenLedgerCSV(file.buffer.toString());
  assert.deepEqual(source.document.rows.map(r=>r.issues),parsed.rows.map(r=>r.issues));
  const preview=plan(model,file);
  for(const [ref,marker] of [[invalidPrincipalRef,'.'],[invalidFeeRef,'?']]){
   const line=rows.findIndex(r=>r.refid===ref&&r.feecurrency===marker)+2;
   const finding=preview.findings.find(f=>f.id===group(ref));
   assert.deepEqual([finding.files,finding.line],[[file.name],line]);
   assert.match(finding.reason,/feecurrency: Betragswährung nicht bestimmbar/);
  }
  assert.equal(preview.findings.length,2);
  assert.equal(preview.decisions.length,0);
  assert.equal(preview.count,3);
  assert.deepEqual(amounts(preview.draft),[['ETH','0.75'],['S',balance]]);
  assert.deepEqual(preview.draft.bookings.map(b=>[b.type,b.quantityExact,b.importSource.fileId]).sort(),[
   ['deliver_in','0.75',group(zeroFeeRef)],['deliver_in',quantity,group(originalRef)],['fee',fee,group(originalRef)],
  ].sort());
  assert.equal(preview.draft.csvSourceState.links.length,2);
  const restored=safeImport(JSON.parse(backup(preview.draft))),restoredBefore=JSON.stringify(restored);
  const repeat=plan(restored,fileFor('renamed.csv',file.buffer));
  assert.equal(repeat.count,0);
  assert.equal(repeat.draft,restored);
  assert.equal(repeat.findings.length,2);
  assert.equal(JSON.stringify(restored),restoredBefore);
 }
 assert.equal(JSON.stringify(model),before);
});

test('a zero fee permits an absent denomination and a positive fee requires a valid code',()=>{
 for(const marker of ['','.','-','?','N/A','—']){
  const file=fee=>fileFor('fee.csv',krakenCSV([{...assetSafetyRows[3],fee,feecurrency:marker,balance:quantity}]));
  const zero=plan(blankModel(),file('0'));
  assert.deepEqual(zero.findings,[]);
  assert.deepEqual(amounts(zero.draft),[['S',quantity]]);
  const positive=plan(blankModel(),file(fee));
  assert.equal(positive.count,0);
  assert.deepEqual(positive.findings.map(f=>[f.line,f.reason]),[[2,'feecurrency: Betragswährung nicht bestimmbar.']]);
 }
 const unknown=plan(blankModel(),fileFor('unknown-fee.csv',krakenCSV([{...assetSafetyRows[3],fee:'',feecurrency:''}])));
 assert.equal(unknown.count,0);
 assert.match(unknown.findings[0].reason,/fee: Wert unbekannt/);
});

test('a malformed required fee asset on an excluded Kraken leg still holds its own reference',()=>{
 const [,,,valid,independent]=assetSafetyRows;
 const badFee={...valid,txid:'SYN-RD2-INVALID-CREDIT-FEE',type:'trade',subtype:'tradespot',subclass:'internal',asset:'FEE',
  amount:'0',fee:'0.25',balance:'0',feecurrency:'?'};
 const file=fileFor('documentary-leg.csv',krakenCSV([valid,badFee,independent]));
 const source=prepareKrakenSourcePlan([inspect(file).document],{nativeAccounting:true});
 assert.equal(source.ledgerRecords[1].status,'excluded');
 const preview=plan(blankModel(),file);
 assert.equal(preview.count,1);
 assert.deepEqual(amounts(preview.draft),[['ETH','0.75']]);
 assert.deepEqual(preview.findings,[{id:group(originalRef),files:[file.name],line:3,reason:'feecurrency: Betragswährung nicht bestimmbar.'}]);
});

test('Bittr intake accounts for both logical records with one exact normalized receipt',()=>{
 const input=bittrRepeat;
 const doc=inspect(input);
 const [receipt]=doc.document.receipts;
 assert.deepEqual(doc.sourceRows.map(r=>r.line),[2,4]);
 assert.deepEqual(doc.document.receiptRecords,[{line:2,id:receipt.id,status:'observed'},{line:4,id:receipt.id,status:'duplicate'}]);
 assert.deepEqual(doc.findings,[{line:4,message:'Identische Wiederholung eines Bittr-Kaufbelegs.'}]);
 assert.deepEqual([receipt.grossBTC,receipt.miningFeeBTC,receipt.netBTC,receipt.fiatEUR,receipt.serviceFeeEUR],
  ['0.00247019','0.00000408','0.00246611','59.23','0.82']);
 const preview=plan(blankModel(),input);
 assert.deepEqual(amounts(preview.draft),[['BTC','0'],['EUR','0']]);
 assert.deepEqual(preview.draft.bookings.map(b=>[b.type,b.quantityExact,b.amountExactEUR]).sort(),
  [['buy','0.00246611','59.23'],['deliver_out','0.00246611',null],['deposit','59.23','59.23']]);
 assert.equal(new Set(preview.draft.bookings.map(b=>b.importSource.fileId)).size,1);
});

test('Kraken journal membership backs up the guard for a portfolio without AP03 links',()=>{
 const originalDraft=plan(blankModel(),original).draft;
 const old={...originalDraft,version:3};
 delete old.csvSourceState;
 const restored=safeImport(JSON.parse(backup(old)));
 const next=plan(restored,changed);
 assert.equal(next.count,0);
 assert.deepEqual(next.findings.map(f=>[f.id,f.line]),[[group(replacementRef),2]]);
 assert.equal(next.draft,restored);
});
