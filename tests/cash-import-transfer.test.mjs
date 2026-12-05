import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createAccount,createPosition,createProvider,safeImport,backup} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {cashMoveDraft} from '../src/cash-transfer.js';

const credit=(reference,amount)=>inspectCSVBytes(new TextEncoder().encode(nativeFlatexCSV('account',[
 {4:'Einzahlung Girokonto',5:reference,6:amount}
])),{name:'Kontoumsaetze.csv'});
function setup(){
 const seed=planBookingFileSelection(blankModel(),[credit('SEED','1')],{}).draft;
 const toId=seed.positions[0].id;
 const bank=createProvider({name:'Testbank',type:'bank'});seed.providers.push(bank);
 const account=createAccount({name:'Tagesgeld',providerId:bank.id,type:'savings',currency:'EUR'},seed);seed.accounts.push(account);
 const cash=createPosition({name:'Tagesgeld',providerId:bank.id,accountId:account.id,kind:'cash',currency:'EUR',price:1,quantity:500},seed);
 seed.positions.push(cash);
 return {model:seed,args:{fromId:cash.id,toId,date:'1999-01-02',quantity:'100'}};
}
for(const importFirst of [true,false])test('SEPA confirmation and restore, bank statement first: '+importFirst,()=>{
 let {model,args}=setup();
 const document=credit('BANKREF','100'),initialFlows=model.externalCashFlows.length;
 if(importFirst){
  model=planBookingFileSelection(model,[document],{}).draft;
  const incoming=model.bookings.find(b=>b.quantityExact==='100');
  model=cashMoveDraft(model,{...args,incomingId:incoming.id});
 }else{
  model=cashMoveDraft(model,args);
  const review=planBookingFileSelection(model,[document],{});
  assert.equal(review.draft,model);
  const [{bankKey,bankOptions}]=review.findings;
  assert.equal(bankOptions.length,1);
  const match=planBookingFileSelection(model,[document],{transfers:{[bankKey]:bankOptions[0].id}});
  assert.equal(match.evidenceUpdates,1,JSON.stringify(match.findings));
  model=match.draft;
 }
 const restored=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(restored.positions.map(p=>p.quantityExact),['101','400']);
 assert.equal(restored.externalCashFlows.length,initialFlows);
 const repeated=planBookingFileSelection(restored,[document],{});
 assert.equal(repeated.draft,restored);
 assert.equal(repeated.count,0);
 assert.deepEqual(repeated.findings,[]);
});
