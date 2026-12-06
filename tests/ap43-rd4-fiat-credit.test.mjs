import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel,backup,safeImport,createAccount,createPosition} from '../src/model.js';
import {BITPANDA_FIAT_CREDIT_ROLE,prepareBitpandaSourcePlan,previewBitpandaImport} from '../src/bitpanda-import.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {csv} from './ap43-rd4-fixture.mjs';
import {manualPositions} from './ap43-rd4-audit-fixture.mjs';
import {amounts,assertFiatCreditJournal,chargedCredit,creditRows,dependentBuy,nativeCredit,reference,supportedCredit}
 from './ap43-rd4-fiat-credit-fixture.mjs';

const role=BITPANDA_FIAT_CREDIT_ROLE;
const read=rows=>inspectCSVBytes(new TextEncoder().encode(csv(rows)),{name:'Labor-EUR.csv'});
const review=(model,rows,bitpandaFiatCredits={},accounts={})=>
 planBookingFileSelection(model,[read(rows)],{bitpandaFiatCredits,accounts});
const offers=plan=>plan.reports.flatMap(report=>report.fiatCreditOffers??[]);
const first=plan=>offers(plan).find(offer=>offer.terms.gross===amounts.gross&&offer.line===creditRows.indexOf(chargedCredit)+3);
const choice=(offer,patch={})=>({[offer.id]:{source:offer.source,positionId:offer.positionId,reference,role,...amounts,...patch}});
const codes=plan=>plan.findings.map(finding=>finding.code);

test('a reference-specific EUR receipt books the gross and one fee while dependent purchases stay open',()=>{
 const before=blankModel(),snapshot=JSON.stringify(before);
 const unconfirmed=review(before,creditRows),offer=first(unconfirmed);
 assert.equal(unconfirmed.count,2);
 assert.equal(unconfirmed.draft.positions.find(p=>p.currency==='EUR'&&p.kind==='cash').quantityExact,'21.125');
 assert.equal(unconfirmed.findings.filter(f=>f.code==='fee-treatment-open').length,2);
 const plan=review(before,creditRows,choice(offer,{net:'171,3750'}));
 assert.equal(JSON.stringify(before),snapshot);
 assert.equal(plan.count,4);
 assert.deepEqual(codes(plan),['fiat-credit-funding-open','fee-treatment-open']);
 assert.deepEqual(first(plan).confirmed,{version:1,role,positionId:offer.positionId,...amounts});
 assertFiatCreditJournal(plan.draft);
 assert.ok(plan.draft.bookings.every(booking=>!booking.importSource.sourcePayload.includes(reference)));
 const restored=safeImport(JSON.parse(backup(plan.draft,{includeHistory:true})));
 assertFiatCreditJournal(restored);
 const duplicate=review(restored,[...creditRows,chargedCredit]);
 assert.equal(duplicate.draft,restored);
 assert.equal(duplicate.count,0);
 assert.equal(duplicate.reports[0].operations.existing,3);
 assert.equal(review(restored,[dependentBuy]).findings[0].code,'fiat-credit-funding-open');
});

test('wrong reference, payload, amounts, or funding role cannot qualify even with independent receipts',()=>{
 const before=blankModel(),open=review(before,creditRows),offer=first(open);
 for(const patch of [{reference:'LAB-EUR-FERN'},{source:'0'.repeat(64)},{net:'171.374999999999999999'},
  {gross:'173.8124'},{fee:'2.4374'},{role:'internal'},{positionId:'foreign-wallet'}]){
  const plan=review(before,creditRows,choice(offer,patch));
  assert.equal(plan.count,2,JSON.stringify(patch));
  assert.ok(codes(plan).includes('fiat-credit-evidence-conflict'));
  assert.deepEqual(plan.draft.positions.map(position=>position.quantityExact).sort(),['0.312500000000000009','21.125']);
 }
 const changed={...chargedCredit,'Amount Asset':'0.5'};
 const moved=review(before,[changed,chargedCredit,nativeCredit],choice(offer));
 assert.equal(moved.count,1);
 assert.ok(codes(moved).includes('source-conflict'));
 const original=review(before,creditRows,choice(offer)).draft;
 const changedAfter=review(original,[changed],choice(offer));
 assert.equal(changedAfter.draft,original);
 assert.deepEqual(codes(changedAfter),['source-conflict']);
 assert.equal(review(original,[{...chargedCredit,Fee:'0','Amount Asset':'-'}]).draft,original);
});

test('confirmation follows the exact EUR position and earlier saved activity stays protected',()=>{
 const before=manualPositions([{id:'cash'}]);
 const firstPosition=before.positions[0],other='lab-fiat-other',account='lab-fiat-other-account';
 before.accounts.push(createAccount({id:account,providerId:firstPosition.providerId,name:'Zweites EUR-Wallet',type:'checking',currency:'EUR'},before));
 before.positions.push(createPosition({id:other,accountId:account,providerId:firstPosition.providerId,
  name:'EUR II',symbol:'EUR',kind:'cash',currency:'EUR',price:1},before));
 const undecided=review(before,[chargedCredit]);
 assert.equal(undecided.count,0);
 assert.equal(offers(undecided).length,0);
 const stream=undecided.decisions[0].key;
 const selected={[stream]:firstPosition.accountId},offer=offers(review(before,[chargedCredit],{},selected))[0];
 const wrong=review(before,[chargedCredit],choice(offer),{[stream]:account});
 assert.equal(wrong.draft,before);
 assert.deepEqual(codes(wrong),['fiat-credit-evidence-conflict']);
 const accepted=review(before,[chargedCredit],choice(offer),selected);
 assert.deepEqual(accepted.draft.positions.map(position=>[position.id,position.quantityExact]),
  [[firstPosition.id,amounts.net],[other,'0']]);
 const prior=review(blankModel(),[supportedCredit]).draft;
 const retroOffer=offers(review(prior,[chargedCredit]))[0];
 const retro=review(prior,[chargedCredit],choice(retroOffer));
 assert.equal(retro.draft,prior);
 assert.deepEqual(codes(retro),['chronology-open']);
});

test('the net receipt does not infer a missing tax value or settle a positive tax',()=>{
 const before=blankModel();
 const unknown={...chargedCredit,'Tax Fiat':'-'};
 const offer=offers(review(before,[unknown]))[0];
 const proved=review(before,[unknown],choice(offer));
 assert.equal(proved.count,2);
 assert.equal(proved.draft.positions[0].quantityExact,amounts.net);
 assert.deepEqual(proved.draft.bookings.map(booking=>booking.taxEUR),[null,null]);
 const taxed=review(before,[{...chargedCredit,'Amount Asset':'-','Tax Fiat':'0.125'}]);
 assert.equal(taxed.draft,before);
 assert.deepEqual(codes(taxed),['tax-reconciliation-open']);
 assert.equal(offers(taxed).length,0);
});

test('no fee-mode shortcut and no purchasing capacity from gross or from a shared timestamp',()=>{
 const before=blankModel();
 const original=review(before,[supportedCredit]).draft;
 const [row]=prepareBitpandaSourcePlan([csv([chargedCredit])]).groups;
 const positionId=original.positions[0].id;
 const forced=previewBitpandaImport(original,[csv([chargedCredit])],{[row.streamId]:positionId},
  {nativeAccounting:true,netConfirmed:true,feeModes:{[row.id]:'additional'}});
 assert.equal(forced.ready,0);
 assert.equal(forced.issues[0].code,'fee-treatment-open');
 for(const buy of [{...dependentBuy,'Amount Fiat':'172'}, {...dependentBuy,Timestamp:chargedCredit.Timestamp,Fee:'0','Fee asset':'-'}]){
  const rows=[buy,chargedCredit],offer=offers(review(before,rows))[0];
  const plan=review(before,rows,choice(offer));
  assert.equal(plan.count,2);
  assert.equal(plan.draft.positions[0].quantityExact,amounts.net);
  assert.equal(plan.draft.bookings.some(booking=>booking.type==='buy'),false);
 }
 const ordinary={...dependentBuy,'Amount Fiat':'12.5',Fee:'0','Fee asset':'-',Timestamp:'2018-04-11T11:00:00Z'};
 const sale={...ordinary,'Transaction ID':'LAB-ETH-ELM','Transaction Type':'sell','In/Out':'incoming',
  'Amount Asset':'0.125','Amount Fiat':'3',Timestamp:'2018-04-11T11:30:00Z'};
 const cash={...supportedCredit,Timestamp:'2018-04-10T12:00:00Z'};
 const rows=[cash,ordinary,sale,chargedCredit],base=review(before,rows),offer=offers(base)[0];
 const plan=review(before,rows,choice(offer));
 for(const booking of base.draft.bookings){
  const next=plan.draft.bookings.find(item=>item.id===booking.id);
  assert.deepEqual([next.type,next.quantityExact,next.amountExactEUR,next.feeEUR,next.taxEUR],
   [booking.type,booking.quantityExact,booking.amountExactEUR,booking.feeEUR,booking.taxEUR]);
 }
 const asset=plan.draft.positions.find(position=>position.symbol==='ETH');
 assert.deepEqual(replayJournalQuantities(plan.draft,{includeCosts:true}).costs.get(asset.id).lots
  .map(lot=>[lot.date,lot.quantityExact,lot.costBasisExact]),[['2018-04-11','0.75','10.714285714285714286']]);
});
