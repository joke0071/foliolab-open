import assert from 'node:assert/strict';
import test from 'node:test';
import {assertFlatexSettlementOwnershipTransition} from '../src/import-identity.js';
import {backup,createAccount,createPosition,safeImport} from '../src/model.js';
import {confirmSharedImport,previewSharedImport} from '../src/shared-import.js';
import {cash,debits,incoming,netInputs,oldDuplicate,pair,peer,portfolio,regular,settlement} from './flatex-settlement-ownership-fixture.mjs';

const restore=model=>safeImport(JSON.parse(backup(model,{includeHistory:true})));
const confirm=(model,inputs,preview)=>confirmSharedImport(model,inputs.sources,inputs.choices,preview,
 {confirmed:true,backupConfirmed:true});
const preview=(model,inputs)=>previewSharedImport(model,inputs.sources,inputs.choices);

function explicit(model){
 const inputs=netInputs(model);
 return confirm(model,inputs,preview(model,inputs));
}

function assertDuplicate(model,files,review){
 const outcome=regular(model,files,review);
 assert.equal(outcome.draft,model);
 assert.equal(outcome.count,0);
 assert.equal(outcome.evidenceUpdates,0);
 assert.equal(outcome.reports[0].duplicates,files.length);
 assert.deepEqual(outcome.findings,[]);
}

test('explicit EUR-pair owns both original legs after restore and file or account renames',()=>{
 const net=explicit(portfolio());
 const old=restore(net);
 assert.equal(old.csvSourceState,undefined,'legacy net proof has no separate ownership registry');
 assert.deepEqual(old.bookings,net.bookings);
 assert.deepEqual(old.journalEntries,net.journalEntries);
 assert.deepEqual(debits(old),['-19']);
 assert.equal(cash(old),'51');
 const [before]=old.bookings;
 assert.deepEqual([before.feeEUR,before.taxEUR,before.costsVerified],[null,null,false]);
 const stable=backup(old,{includeHistory:true});
 assertDuplicate(old,pair);
 assertDuplicate(old,[pair[0]]);
 assertDuplicate(old,[pair[1]]);
 assertDuplicate(old,[...pair].reverse().map(file=>({...file,name:'renamed-'+file.name})));
 assert.equal(backup(old,{includeHistory:true}),stable);
 old.accounts.find(a=>a.id==='c').name='Renamed cash account';
 old.providers[0].name='Renamed broker';
 assertDuplicate(old,[pair[1]]);
 // Exact bank ownership still identifies the previous debit when the local
 // account has another EUR position and the picker cannot assign a new row.
 old.positions.push(createPosition({id:'second-cash',providerId:'p',accountId:'c',name:'Second cash position',
  kind:'cash',currency:'EUR',quantity:1,price:1},old));
 assertDuplicate(restore(old),[pair[1]]);
});

test('standard import reserves standalone legs and blocks explicit overlap instead of replacing lots',()=>{
 const base=portfolio(), inputs=netInputs(base), prepared=preview(base,inputs);
 for(const files of [[pair[1]],[pair[0]],[...pair].reverse()]){
  const classic=restore(regular(base,files).draft);
  const [source]=classic.bookings;
  const current=netInputs(classic);
  assert.throws(()=>preview(classic,current),/Bereits vorhandenes Stück-\/Cashbein/);
  assert.throws(()=>confirm(classic,inputs,prepared),/Vorschau, Backup und Zustimmung/);
  assert.equal(classic.bookings[0].id,source.id);
  assert.deepEqual(debits(classic),files.includes(pair[1])?['-19']:[]);
 }
 // A standalone, previously unclaimed leg remains importable, then gets
 // paired by the existing Classic journal plan. Do not seed a second trade.
 for(const leg of pair){
  const oneLeg=restore(regular(base,[leg]).draft);
  const next=regular(oneLeg,pair);
  assert.equal(next.count,1);
  assert.deepEqual(debits(next.draft),['-19']);
  assert.equal(next.draft.bookings.filter(b=>b.type==='buy').length,1);
  assertDuplicate(next.draft,[...pair].reverse());
 }
});

test('a distinct equal-amount settlement remains eligible alongside a reordered partial replay',()=>{
 const net=restore(explicit(portfolio()));
 const before=structuredClone(net.bookings[0]), journal=structuredClone(net.journalEntries[0]);
 const outcome=regular(net,[...peer,pair[1]].reverse());
 assert.equal(outcome.count,2);
 assert.equal(outcome.reports[0].duplicates,1);
 assert.deepEqual(outcome.findings,[]);
 assert.deepEqual(outcome.draft.bookings.find(b=>b.id===before.id),before);
 assert.deepEqual(outcome.draft.journalEntries.find(j=>j.id===journal.id),journal);
 assert.deepEqual(outcome.draft.positions.find(p=>p.id==='etf'),net.positions.find(p=>p.id==='etf'));
 assert.deepEqual(debits(outcome.draft),['-19','-19']);
 assert.equal(cash(outcome.draft),'32');
 assert.equal(outcome.draft.bookings.find(b=>b.type==='withdraw').importSource.externalId,'SYN-PEER-SETTLEMENT');
 assertDuplicate(restore(outcome.draft),[...peer,...pair].reverse());
});

test('changed payloads and conflicting local bindings remain visible, while the trio still holds',()=>{
 const net=restore(explicit(portfolio()));
 for(const changed of [settlement({6:'-19,01'}),settlement({4:'ORDER Kauf IE00SYNTH001 001234569'}),
  settlement({0:'07.01.1999',1:'08.01.1999',4:'Depotgebühr'})]){
  const plan=regular(net,[changed]);
  assert.equal(plan.count,0);
  assert.equal(plan.draft,net);
  assert.ok(plan.findings.some(f=>/Altbeleg wurde geändert|Quellenkonflikte/.test(f.reason)));
 }
 // A new, explicitly chosen local account cannot acquire the same bank leg.
 const extra=createAccount({id:'other',providerId:'p',name:'Other EUR',type:'checking',currency:'EUR'},net);
 net.accounts.push(extra);
 net.positions.push(createPosition({id:'other-eur',providerId:'p',accountId:extra.id,name:'Other cash',
  kind:'cash',currency:'EUR',quantity:70,price:1},net));
 const sourceBinding=regular(portfolio(),[pair[1]]).draft.csvSourceState.bindings.find(b=>b.accountId==='c'&&!b.positionId);
 const options={accounts:{[sourceBinding.key]:extra.id}};
 const rebound=regular(net,[pair[1]],options);
 assert.equal(rebound.draft,net);
 assert.ok(rebound.findings.some(f=>/Kontozuordnung.*anderweitig belegt/.test(f.reason)));

 for(const model of [portfolio(),restore(explicit(portfolio()))]){
  const blocked=regular(model,[...pair,incoming,...peer]);
  assert.equal(blocked.draft,model);
  assert.equal(blocked.count,0);
  assert.ok(blocked.findings.some(f=>/Flatex-Gutschrift mit Kaufreferenz/.test(f.reason)));
 }
});

test('transition guard rejects new ownership conflicts and keeps old portable records readable',()=>{
 const net=restore(explicit(portfolio())), duplicate=restore(oldDuplicate(net));
 assert.deepEqual(debits(duplicate),['-19','-19']);
 assert.equal(cash(duplicate),'32');
 assert.throws(()=>assertFlatexSettlementOwnershipTransition(net,duplicate),/Flatex-Quellkonflikt/);
 const staleClassic=regular(portfolio(),[pair[1]]).draft;
 assert.throws(()=>assertFlatexSettlementOwnershipTransition(net,staleClassic),/Flatex-Quellkonflikt/);
 assert.throws(()=>assertFlatexSettlementOwnershipTransition(staleClassic,net),/Flatex-Quellkonflikt/);
 assert.doesNotThrow(()=>assertFlatexSettlementOwnershipTransition(duplicate,restore(duplicate)));
 const plan=regular(duplicate,[pair[1],...peer]);
 assert.equal(plan.count,2);
 assert.ok(plan.findings.some(f=>/Flatex-Quellkonflikt/.test(f.reason)));
 assert.doesNotThrow(()=>assertFlatexSettlementOwnershipTransition(duplicate,plan.draft));
 assert.throws(()=>preview(duplicate,netInputs(duplicate)),/Bereits vorhandenes Stück-\/Cashbein/);
});
