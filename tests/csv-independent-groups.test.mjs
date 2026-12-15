import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeImportPreview} from '../src/shared-import-ui.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {rd6Cases,rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {bittr,ledger,independentWalletFile,csvFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {rewards} from './ap43-rd5-kraken-diagnosis-fixture.mjs';

const plan=(model,files)=>planBookingFileSelection(model,rd6Documents(files),{accounts:{},transfers:{}});

test('an unbacked Ledger gross debit cannot strand a fee or prevent an independent BTC link',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const wallet=independentWalletFile();
 for(const files of [[bittr,wallet],[wallet,bittr]]){
  const preview=plan(model,files);
  assert.equal(JSON.stringify(model),before);
  assert.equal(preview.count,7);
  assert.equal(preview.linkedTransfers,1);
  assert.equal(preview.findings.length,2);
  assert.equal(preview.draft.positions.some(p=>p.symbol==='AVAX'),false);
  assert.ok(ledgerQuantityAudit(preview.draft).ok);
  const restored=safeImport(JSON.parse(backup(preview.draft)));
  assert.equal(plan(restored,files).count,0);
  const opening=ledger('Earlier.csv',[{'Currency Ticker':'AVAX','Operation Amount':'2.95',
   'Operation Date':'2024-12-31T00:00:00.000Z','Operation Hash':'e'.repeat(64)}]);
  const partial=plan(restored,[opening,wallet]);
  assert.equal(partial.count,1);
  assert.equal(partial.draft.positions.find(p=>p.symbol==='AVAX').quantityExact,'2.95');
  assert.equal(partial.findings.length,2);
 }
});

test('a flatex debit with no opening cash keeps both order legs pending',()=>{
 const model=blankModel();
 const result=plan(model,rd6Cases.pair);
 assert.equal(result.count,0);
 assert.equal(result.draft,model);
 assert.match(result.findings[0].reason,/Kontostand/);
});

test('a long Kraken balance gap shows the cause and dependent groups without seeding any stock',()=>{
 const rows=Array.from({length:24},(_,i)=>({...rewards[0],txid:'SYN-'+i,refid:'SYN-'+i,
  time:'1999-02-03 11:12:'+String(i).padStart(2,'0'),amount:'1',fee:'0',balance:String(i+11)}));
 const docs=rd6Documents([csvFile('Kraken.csv',krakenCSV(rows))]);
 const model=blankModel(),preview=planBookingFileSelection(model,docs,{});
 assert.equal(preview.count,0);
 assert.equal(preview.findings.length,24);
 const review=nativeImportPreview(model,preview,docs,{retained:new Set(),transfers:{}});
 assert.equal(review.open,24);
 assert.match(review.markup,/23 × Kraken · Zuerst die offenen Vorgänger/);
 assert.match(review.markup,/1 × Kraken · Frühere Kontobewegungen/);
 assert.equal((review.markup.match(/data-import-group/g)??[]).length,24);
});
