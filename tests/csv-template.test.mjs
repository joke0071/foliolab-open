import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {safeImport,backup} from '../src/model.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
const original=JSON.parse(readFileSync(new URL('./legacy-mapped-portfolio.json',import.meta.url)));
test('mapped legacy portfolio retains bindings and source fingerprints across restore',()=>{
 const restored=safeImport(original);
 assert.deepEqual(restored.csvTemplates,original.csvTemplates);
 assert.deepEqual(restored.bookings.map(b=>b.importFingerprint),original.bookings.map(b=>b.importFingerprint));
 assert.equal(restored.positions.find(p=>p.id==='cash-bank-a').quantityExact,'115.25');
 assert.equal(ledgerQuantityAudit(restored).ok,true);
 const next=safeImport(JSON.parse(backup(restored)));
 assert.deepEqual(next.csvTemplates,restored.csvTemplates);
 assert.deepEqual(next.journalEntries,restored.journalEntries);
 assert.deepEqual(next.bookings,restored.bookings);
});
test('restore rejects invalid or conflicting historical mapper bindings',()=>{
 const entry=original.csvTemplates[0];
 for(const patch of [{accountId:'missing'},{version:2},{name:'=1+1'},{extra:'script'},
  {sourceColumn:'X'.repeat(121)},{numberFormat:'mixed'},{headers:[...entry.headers,'méta','MÉTA']},
  {headers:[...entry.headers,'@SUM']},{mapping:{...entry.mapping,feeEUR:'Menge'}}]){
  assert.throws(()=>safeImport({...original,csvTemplates:[{...entry,...patch}]}));
 }
 assert.throws(()=>safeImport({...original,csvTemplates:[entry,{...entry,name:'Zweitkonto',accountId:'bank-b'}]}));
});
