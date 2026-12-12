import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeImportPreview} from '../src/shared-import-ui.js';
import {readingPurchases,readingLedger,readingIncoming,readingOutgoing,readingTxid} from './bittr-ledger-reading-fixture.mjs';

const files=(rows)=>[readingPurchases,readingLedger(rows)].map(f=>inspectCSVBytes(f.buffer,{name:f.name}));
const hints=plan=>plan.reports.flatMap(report=>report.bitcoinReadingHints??[]);
const options={retained:new Set(),transfers:{}};

test('blocked fee retains exact documentary batch relationships without an import draft',()=>{
 const model=blankModel(),before=JSON.stringify(model),documents=files();
 const plan=planBookingFileSelection(model,documents,{});
 assert.equal(plan.draft,model);
 assert.equal(plan.count,0);
 assert.equal(plan.linkedTransfers,0);
 assert.deepEqual(plan.transferProposals,[]);
 assert.match(plan.findings[0].reason,/Gebühr oder Nullgebühr/);
 const [hint]=hints(plan);
 assert.equal(hint.txid,readingTxid);
 assert.equal(hint.netSats,'582812');
 assert.equal(hint.ledgerId,documents[1].document.operations[0].observationId);
 assert.equal(hint.ledgerScopeId,documents[1].document.operations[0].scopeId);
 assert.deepEqual(hint.purchases.map(p=>[p.fiatEUR,p.serviceFeeEUR,p.grossSats,p.miningFeeSats,p.netSats]).sort(),[
  ['164.79','1.26','464522','651','463871'],['48.23','0.64','118976','35','118941'],
 ]);
 assert.deepEqual(hint.purchases.map(p=>p.id).sort(),documents[0].document.receipts.map(p=>p.id).sort());
 const markup=nativeImportPreview(model,plan,documents,options).markup;
 for(const text of [readingTxid,'582812','463871','118941','651','35','164.79','48.23'])assert.ok(markup.includes(text),text);
 assert.match(markup,/Lesender Belegabgleich/);
 assert.deepEqual(hints(planBookingFileSelection(model,[...documents].reverse(),{})),[hint]);
 assert.deepEqual(hints(planBookingFileSelection(model,[...documents,...documents],{})),[hint]);
 const dirtyCopy=files([readingIncoming,readingIncoming])[1];
 assert.deepEqual(hints(planBookingFileSelection(model,[dirtyCopy,...documents],{})),[]);
 assert.deepEqual(hints(planBookingFileSelection(model,[...documents,dirtyCopy],{})),[]);
 assert.equal(JSON.stringify(model),before);
 const clean=planBookingFileSelection(model,files([readingIncoming]),{});
 assert.equal(clean.count,7);
 assert.equal(clean.linkedTransfers,1);
 assert.deepEqual(clean.draft.bookings.filter(b=>b.type==='buy').map(b=>[b.quantityExact,b.amountExactEUR]).sort(),[
  ['0.00118941','48.23'],['0.00463871','164.79'],
 ]);
 const unreadable=planBookingFileSelection(model,files([readingIncoming,{...readingOutgoing,'Operation Fees':'unreadable'}]),{});
 assert.deepEqual(hints(unreadable),[hint]);
 assert.equal(unreadable.draft,model);
 assert.equal(unreadable.count,0);
 const restored=safeImport(JSON.parse(backup(clean.draft,{includeHistory:true})));
 const snapshot=JSON.stringify(restored),repeated=planBookingFileSelection(restored,documents,{});
 assert.deepEqual(hints(repeated),[hint]);
 assert.equal(repeated.draft,restored);
 assert.equal(repeated.count,0);
 assert.equal(JSON.stringify(restored),snapshot);
 const malformed=files();
 malformed[0]=inspectCSVBytes(new TextEncoder().encode(readingPurchases.buffer.toString().replace('164.79','invalid')),{name:'Invalid-Bittr.csv'});
 assert.deepEqual(hints(planBookingFileSelection(model,[...documents,malformed[0]],{})),[]);
});

test('reading hint rejects ambiguous, dirty, non-mainnet or inexact incoming evidence',()=>{
 for(const rows of [
  [{...readingIncoming,'Operation Amount':'0.00582813'}],
  [{...readingIncoming,'Operation Hash':'c'.repeat(64)}],
  [readingIncoming,{...readingIncoming,Status:'Failed'}],
  [{...readingIncoming,'Account xpub':'tb1-fixture-only'}],
  [{...readingIncoming,'Operation Fees':'unreadable'}],
  [{...readingIncoming,'Operation Amount':'0.005828120000000001'}],
  [{...readingIncoming,'Account xpub':''}],
  [readingIncoming,readingIncoming],
  [readingIncoming,{...readingIncoming,'Account xpub':'other-scope'}],
  [{...readingIncoming,'Operation Date':'2024-07-17T08:31:00.000Z'}],
 ]){
  const model=blankModel(),before=JSON.stringify(model);
  const plan=planBookingFileSelection(model,files([...rows,readingOutgoing]),{});
  assert.deepEqual(hints(plan),[]);
  assert.equal(plan.draft,model);
  assert.equal(JSON.stringify(model),before);
 }
});
