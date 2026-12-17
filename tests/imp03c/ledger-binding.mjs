import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {r,run,restore,summary} from './ledger-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
for(const code of ['MATIC','ADA']){
 test('L5 | A conflicting restored Ledger binding must not spend account A for an unfunded B debit of '+code,()=>{
   const initial=run([r(code,'IN',1,'5','A'),r(code,'IN',2,'1','B')]);
   const m=restore(initial.draft);
   const [a,b]=m.positions;
   assert.deepEqual(m.positions.map(p=>p.quantityExact),['5','1']);
   assert.notEqual(a.accountId,b.accountId);
   const debit=r(code,'OUT',3,'4','B');
   const control=run([debit],m);
   assert.equal(control.count,0);
   assert.match(control.findings[0].reason,/übersteigt den Bestand/);
   // Deliberately corrupt only B's two CSV mappings, preserving all journal entries, balances and IDs.
   const saved=JSON.parse(backup(m));
   const bRows=saved.csvSourceState.bindings.filter(bind=>bind.accountId===b.accountId);
   assert.equal(bRows.length,2);
   for(const bind of bRows){
     bind.accountId=a.accountId;
     if(bind.positionId)bind.positionId=a.id;
   }
   let altered;
   try{altered=safeImport(saved)}catch(error){assert.match(error.message,/Bindung|Quellenbindungen|Ledger/i);return;}
   const result=run([debit],altered);
   const after=restore(result.draft);
   assert.deepEqual(after.positions.map(p=>p.quantityExact),['5','1'],JSON.stringify(summary(result)));
   assert.equal(result.count,0);
 });
}
