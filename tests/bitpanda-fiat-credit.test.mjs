import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {captureOpenings,executeTransaction,ledgerQuantityAudit,replayJournalQuantities} from '../src/transactions.js';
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
