import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareBitpandaSourcePlan,previewBitpandaImport} from '../src/bitpanda-import.js';
import {bitpandaCSV} from './bitpanda-fixture.mjs';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {captureOpenings,executeTransaction,ledgerQuantityAudit,rebuildJournalPositions,replayJournalQuantities} from '../src/transactions.js';
import {bitpandaCreditFile,bitpandaCreditRow,bitpandaCreditWallet as wallet,bitpandaDependentPurchase,kraken} from './p0-multi-csv-fixture.mjs';

const inspect=({name,buffer})=>inspectCSVBytes(buffer,{name});
const credit=inspect(bitpandaCreditFile());
const plan=(model,documents=[credit],fiatCredits={})=>planBookingFileSelection(model,documents,{fiatCredits});

function confirmed(model,documents=[credit]){
 const {id,fiatCredit:offer}=plan(model,documents).findings.find(finding=>finding.fiatCredit);
 return {[id]:{source:offer.source,positionId:offer.positionId,reference:bitpandaCreditRow['Transaction ID'],
  gross:'100,750',fee:'0.25',net:'100.50',external:true}};
}

test('confirmed Bitpanda credit posts one gross flow and one fee to the existing EUR position',()=>{
 const model=wallet(),original=JSON.stringify(model),proof=confirmed(model);
 assert.equal(plan(model).draft,model);
 const {draft,count,findings}=plan(model,[credit],proof);
 assert.equal(count,2);
 assert.equal(JSON.stringify(model),original);
 assert.deepEqual(draft.positions.map(({id,quantityExact})=>[id,quantityExact]),[['synthetic-cash','100.5']]);
 assert.deepEqual(draft.bookings.map(b=>[b.type,b.quantityExact,b.taxEUR]).sort(),[['deposit','100.75',null],['fee','0.25',null]]);
 assert.deepEqual(portfolioExternalFlows(draft).map(f=>f.amountExactEUR),['100.75']);
 assert.equal(ledgerQuantityAudit(draft).ok,true);
 assert.equal(findings.length,1);
 assert.match(findings[0].reason,/gesondert belegte EUR-Wallet-Belastung/);

 const restored=safeImport(JSON.parse(backup(draft)));
 assert.deepEqual(portfolioExternalFlows(restored),portfolioExternalFlows(draft));
 const reimport=plan(restored,[credit,inspect({...bitpandaCreditFile(),name:'Renamed-Synthetic.csv'})]);
 assert.equal(reimport.draft,restored);
 assert.equal(reimport.reports[0].duplicates,1);
 assert.match(reimport.findings[0].reason,/gesondert belegte EUR-Wallet-Belastung/);
 assert.equal(plan(restored,[inspect(bitpandaCreditFile([bitpandaDependentPurchase]))]).draft,restored);
 const changed=inspect(bitpandaCreditFile([{...bitpandaCreditRow,Fee:'0'}]));
 assert.equal(plan(restored,[changed]).draft,restored);
});

test('invalid credit evidence stays open and leaves an independent Kraken package unchanged',()=>{
 const model=wallet(),proof=confirmed(model),[id]=Object.keys(proof),krakenFile=inspect(kraken(false));
 const project=draft=>({positions:draft.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]),
  bookings:draft.bookings.map(b=>[b.id,b.quantityExact,b.amountExactEUR,b.feeEUR,b.importSource?.sourcePayload]),
  flows:portfolioExternalFlows(draft)});
 const control=project(plan(model,[krakenFile]).draft);
 for(const mismatch of [{reference:'SYN-WRONG'},{source:'different'},{positionId:'other-wallet'},
  {gross:'100.5'},{fee:'0.2'},{net:'100.75'},{external:false}]){
  const result=plan(model,[credit,krakenFile],{[id]:{...proof[id],...mismatch}});
  assert.match(result.findings.find(f=>f.fiatCredit).reason,/müssen zum Beleg passen/);
  assert.deepEqual(project(result.draft),control);
 }
 for(const row of [{...bitpandaCreditRow,'Fee asset':'USD'},{...bitpandaCreditRow,'Amount Asset':'100.25'},
  {...bitpandaCreditRow,Fiat:'USD',Asset:'USD'},{...bitpandaCreditRow,'Tax Fiat':'0.01'}]){
  const result=plan(model,[inspect(bitpandaCreditFile([row]))],proof);
  assert.equal(result.draft,model);
  assert.equal(result.findings.some(f=>f.fiatCredit),false);
 }
 assert.equal(plan(blankModel()).findings.some(f=>f.fiatCredit),false);
 const second=structuredClone(model.positions[0]);second.id='synthetic-second-eur';model.positions.push(second);
 assert.match(plan(model).findings[0].reason,/mehrdeutig/);
 const repeated=inspect(bitpandaCreditFile([bitpandaCreditRow,{...bitpandaCreditRow,Fee:'0.5'}]));
 assert.equal(plan(wallet(),[repeated]).findings.some(f=>f.fiatCredit),false);
});

test('an already recorded similar wallet credit is protected from another posting',()=>{
 const model=wallet();
 executeTransaction(model,{type:'deposit',date:'2025-01-01',positionId:'synthetic-cash',quantity:'100.5'});
 const docs=[inspect(bitpandaCreditFile([bitpandaCreditRow]))];
 const {draft,findings}=plan(model,docs,confirmed(model,docs));
 assert.equal(draft,model);
 assert.match(findings[0].reason,/Quellenabgleich|bereits vorhanden/);
 assert.deepEqual(portfolioExternalFlows(model).map(f=>f.amountExactEUR),['100.5']);
});

test('a covered purchase uses the independently available balance and keeps its FIFO cost',()=>{
 const model=wallet();
 Object.assign(model.positions[0],{quantity:120,quantityExact:'120'});
 captureOpenings(model);
 const {draft,findings}=plan(model,[credit],confirmed(model));
 assert.deepEqual(findings,[]);
 const crypto=draft.positions.find(p=>p.symbol==='ETH');
 assert.equal(draft.positions.find(p=>p.id==='synthetic-cash').quantityExact,'120.5');
 assert.equal(crypto.quantityExact,'0.5');
 assert.equal(replayJournalQuantities(draft,{includeCosts:true}).costs.get(crypto.id).lots[0].costBasisExact,'100');
 assert.deepEqual(portfolioExternalFlows(draft).map(f=>f.amountExactEUR),['100.75']);
});

test('a confirmed EUR receipt is a separate decision, even with another open receipt or simultaneous purchase',()=>{
 const model=wallet();
 const other={...bitpandaCreditRow,'Transaction ID':'SYN-OPEN',Timestamp:'2025-01-01T00:00:00Z'};
 for(const companion of [other,{...bitpandaDependentPurchase,Timestamp:bitpandaCreditRow.Timestamp}]){
  const docs=[inspect(bitpandaCreditFile([bitpandaCreditRow,companion]))];
  const result=plan(model,docs,confirmed(model,[inspect(bitpandaCreditFile([bitpandaCreditRow]))]));
  assert.equal(result.count,2);
  const report=result.reports[0];
  assert.equal(report.operations.automatic,0);
  assert.equal(report.operations.confirmedFiatCredit,1);
  assert.equal(report.operations.open,1);
  assert.equal(report.confirmedCredits.length,1);
  assert.equal(report.confirmedCredits[0].net,'100.5');
  assert.equal(result.draft.positions[0].quantityExact,'100.5');
  assert.equal(plan(model,docs).draft,model);
 }
});

test('native fee modes alone cannot approve an external EUR receipt',()=>{
 const model=wallet(),text=bitpandaCSV([{...bitpandaCreditRow,'Amount Asset':'-'}]);
 const [row]=prepareBitpandaSourcePlan([text]).groups;
 for(const mode of ['included','additional']){
  const preview=previewBitpandaImport(model,[text],{[row.streamId]:'synthetic-cash'},
   {nativeAccounting:true,netConfirmed:true,feeModes:{[row.id]:mode}});
  assert.equal(preview.ready,0);
  assert.equal(preview.issues[0].code,'fee-treatment-open');
 }
});

test('an incomplete or changed receipt cannot release the missing fee as purchasing power',()=>{
 const model=wallet(),docs=[inspect(bitpandaCreditFile([bitpandaCreditRow]))];
 Object.assign(model.positions[0],{quantity:0.25,quantityExact:'0.25'});
 captureOpenings(model);
 const stored=safeImport(JSON.parse(backup(plan(model,docs,confirmed(model,docs)).draft)));
 const buy=amount=>inspect(bitpandaCreditFile([{...bitpandaDependentPurchase,'Amount Fiat':amount}]));
 assert.equal(plan(stored,[buy('0.25')]).count,1);
 assert.equal(plan(stored,[buy('0.26')]).findings[0].code,'fiat-credit-funding-open');
 for(const remove of [true,false]){
  const changed=structuredClone(stored),fee=changed.bookings.find(b=>b.type==='fee');
  if(remove){
   changed.bookings=changed.bookings.filter(b=>b!==fee);
   changed.journalEntries=changed.journalEntries.filter(j=>j.id!==fee.journalEntryId);
  }else{
   fee.notes='Synthetic manual change';
  }
  rebuildJournalPositions(changed,['synthetic-cash']);
  assert.equal(changed.positions[0].quantityExact,remove?'101':'100.75');
  const result=plan(changed,[buy(remove?'0.26':'0.2')]);
  assert.equal(result.findings[0].code,'fiat-credit-funding-open');
  assert.equal(result.count,0);
  assert.equal(result.draft,changed);
  assert.equal(plan(changed,docs).count,0);
 }
});

test('a receipt cannot settle positive tax or rewrite earlier or simultaneous wallet history',()=>{
 const model=wallet(),one=row=>[inspect(bitpandaCreditFile([row]))];
 const tax=plan(model,one({...bitpandaCreditRow,'Tax Fiat':'0.01'}));
 assert.equal(tax.findings[0].code,'tax-reconciliation-open');
 assert.equal(tax.draft,model);
 const docs=one(bitpandaCreditRow);
 for(const Timestamp of [bitpandaCreditRow.Timestamp,bitpandaDependentPurchase.Timestamp]){
  const prior=plan(model,one({...bitpandaCreditRow,Timestamp,'Transaction ID':'SYN-PRIOR','Amount Fiat':'5','Amount Asset':'5',Fee:'0','Tax Fiat':'0'})).draft;
  assert.equal(prior.positions[0].quantityExact,'5');
  const retro=plan(prior,docs,confirmed(prior,docs));
  assert.equal(retro.draft,prior);
  assert.equal(retro.findings[0].code,'chronology-open');
 }
});

test('the same source needs a fresh credit confirmation after a wallet change',()=>{
 const model=wallet(),docs=[inspect(bitpandaCreditFile([bitpandaCreditRow]))];
 const proof=confirmed(model,docs);
 model.accounts.push({...model.accounts[0],id:'second-account',name:'Second EUR'});
 model.positions.push({...model.positions[0],id:'second-cash',accountId:'second-account'});
 const open=plan(model,docs,proof);
 assert.equal(open.draft,model);
 assert.equal(open.decisions.length,1);
 const select=id=>planBookingFileSelection(model,docs,{fiatCredits:proof,accounts:{[open.decisions[0].key]:id}});
 const changed=select('second-account');
 assert.equal(changed.draft,model);
 assert.equal(changed.findings[0].code,'fiat-credit-evidence-conflict');
 assert.deepEqual(select(model.accounts[0].id).draft.positions.map(p=>p.quantityExact),['100.5','0']);
});

test('two distinct confirmations remain individually removable and reselect as existing after restore',()=>{
 const model=wallet(),other={...bitpandaCreditRow,'Transaction ID':'SYN-SECOND',Timestamp:bitpandaDependentPurchase.Timestamp};
 const docs=[inspect(bitpandaCreditFile([bitpandaCreditRow,other]))];
 const choices=Object.fromEntries(plan(model,docs).findings.map(({id,fiatCredit:c})=>
  [id,{...c,external:true,reference:c.line===4?bitpandaCreditRow['Transaction ID']:other['Transaction ID']}]));
 const both=plan(model,docs,choices);
 assert.equal(both.count,4);
 assert.equal(both.reports[0].operations.confirmedFiatCredit,2);
 assert.equal(both.draft.positions[0].quantityExact,'201');
 const restored=safeImport(JSON.parse(backup(both.draft)));
 const repeat=plan(restored,docs);
 assert.equal(repeat.draft,restored);
 assert.equal(repeat.reports[0].operations.existing,2);
 assert.equal(repeat.reports[0].confirmedCredits,undefined);
 for(const [id,choice] of Object.entries(choices)){
  const single=plan(model,docs,{[id]:choice});
  assert.equal(single.count,2);
  assert.deepEqual(single.reports[0].confirmedCredits.map(c=>c.id),[id]);
 }
});
