import test from 'node:test';import assert from 'node:assert/strict';
import {transferDialogChoices} from '../src/transfer-matching-ui.js';
import {transferFixture} from './transfer-matching-fixture.mjs';
import {confirmedCashTransferGroups} from '../src/position-bookings.js';
import {previewTransferMatch,confirmTransferMatch,executeTransaction} from '../src/transactions.js';
test('incoming booking narrows outgoing candidates without amount proof or model mutation',()=>{
 const m=transferFixture(),before=JSON.stringify(m),r=transferDialogChoices(m,'','in');assert.deepEqual(r.outgoing.map(b=>b.id),['out']);assert.equal(r.out,null);assert.deepEqual(r.incoming,[]);
 const selected=transferDialogChoices(m,'out','in');assert.deepEqual(selected.incoming.map(b=>b.id),['in2','in']);assert.equal(JSON.stringify(m),before);
 m.bookings.find(b=>b.id==='in').quantityExact='999';assert.equal(transferDialogChoices(m,'','in').outgoing.length,1,'amount is no evidence for UI pairing');assert.equal(previewTransferMatch(m,'out',['in','in2']).ready,false,'existing financial proof stays authoritative');
});
test('incoming contexts exclude foreign currencies, same accounts, distant days and missing identities',()=>{
 for(const mutate of [m=>m.positions[1].currency='USD',m=>m.positions[1].accountId=m.positions[0].accountId,m=>m.bookings.find(b=>b.id==='in').date='2026-01-09',m=>m.positions[1].wallet={enabled:true}]){const m=transferFixture();mutate(m);assert.equal(transferDialogChoices(m,'','in').outgoing.length,0);}
 assert.equal(transferDialogChoices(transferFixture(),'','missing').outgoing.length,0);assert.equal(transferDialogChoices(transferFixture(),'','out').outgoing.length,0);
});

function confirmedSplit(){
 const model=transferFixture();
 executeTransaction(model,{id:'unrelated',type:'deposit',positionId:model.positions[1].id,date:'2026-01-02',quantity:'60'});
 const {id}=confirmTransferMatch(model,{...previewTransferMatch(model,'out',['in','in2']),confirmed:true,reference:'Synthetic split'});
 return {model,id};
}
test('confirmed cash legs require the complete reciprocal match and their own journal IDs',()=>{
 const {model,id}=confirmedSplit(),before=JSON.stringify(model);
 const groups=confirmedCashTransferGroups(model,[model.bookings.find(b=>b.id==='in2')]);
 assert.deepEqual(groups.get(id).legs.map(l=>[l.booking.id,l.account.name]),[['out','Konto 0'],['in','Konto 1'],['in2','Konto 2']]);
 assert.equal(confirmedCashTransferGroups(model,[model.bookings.find(b=>b.id==='unrelated')]).size,0);
 assert.equal(JSON.stringify(model),before);
});
test('absent legs and conflicting identities yield distinct reasons and no partial links',()=>{
 for(const [reason,mutate] of [
  [/fehlt/,m=>m.bookings=m.bookings.filter(b=>b.id!=='in2')],
  [/fehlt/,m=>m.journalEntries=m.journalEntries.filter(e=>e.id!=='in')],
  [/nicht eindeutig/,m=>m.bookings.push({...m.bookings.find(b=>b.id==='in')})],
  [/nicht eindeutig/,m=>m.journalEntries.push({...m.journalEntries.find(e=>e.id==='in2')})],
  [/nicht eindeutig/,m=>m.bookings.find(b=>b.id==='unrelated').journalEntryId='in'],
  [/nicht eindeutig/,m=>m.bookings.find(b=>b.id==='in').transferMatch.reference='conflict'],
  [/nicht eindeutig/,m=>m.positions.push({...m.positions[1]})],
  [/nicht eindeutig/,m=>m.accounts.push({...m.accounts[1]})],
  [/nicht eindeutig/,m=>m.journalEntries.find(e=>e.id==='in').postings[0].accountId=m.accounts[0].id],
  [/nicht eindeutig/,m=>m.bookings.find(b=>b.id==='in2').quantityExact='60'],
 ]){
  const {model,id}=confirmedSplit();mutate(model);
  const result=confirmedCashTransferGroups(model,model.bookings).get(id);
  assert.match(result.issue,reason);assert.equal(result.legs,undefined);
 }
});
