// Synthetic original exports. Use the actual historical planners as independent controls.
import {blankModel,backup,safeImport,createAccount,createPosition,createProvider} from '../src/model.js';
import {reviewFundedSpot,readSharedImportFiles,sharedImportSources,planBookingFileSelection} from '../src/shared-import.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {confirmKrakenImport} from '../src/kraken-import.js';
import {confirmBitpandaImport,prepareBitpandaSourcePlan} from '../src/bitpanda-import.js';
import {bitpandaCreditRow,bitpandaCreditFile,bitpandaCreditWallet,csvFile} from './p0-multi-csv-fixture.mjs';
import {buyRows} from './kraken-shared-buy-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

export const funding={...buyRows[0],txid:'SYN-PRIOR',refid:'PREV',time:'1999-01-01 12:00:00',type:'deposit',subtype:'',amount:'100',balance:'100'};
export const rows=[funding,...buyRows];
export const credit={...bitpandaCreditRow,'Fee percent':'0',Spread:'0',Fee:'0','Tax Fiat':'0','Amount Fiat':'50','Amount Asset':'50'};
export const filesFor=(ledger=rows,bp=credit)=>[csvFile('kraken.csv',krakenCSV(ledger)),bitpandaCreditFile([bp])];
export const documentsFor=files=>readSharedImportFiles(files.map(({name,buffer})=>({name,bytes:buffer}))).documents;
export const docs=documentsFor(filesFor());
export const restore=model=>safeImport(JSON.parse(backup(model,{includeHistory:true})));
export const buy=m=>m.bookings.find(b=>b.type==='buy');
export const asset=m=>m.positions.find(p=>p.symbol==='ETH');
export const bpDeposit=m=>m.bookings.find(b=>b.importSource.sourceId.startsWith('bitpanda'));
export const proof=b=>JSON.parse(b.importSource.sourcePayload);
export const consent={confirmed:true,backupConfirmed:true};
export const choices={targets:true,opening:true,krakenExternal:true,bitpandaExternal:true,pandaEnd:'50'};
export function portfolio(profile){
 if(profile==='empty')return blankModel();
 const model=bitpandaCreditWallet();
 if(profile==='prepared'){
  model.providers.push(createProvider({id:'k',name:'Kraken'}));
  for(const [symbol,type,kind] of [['EUR','checking','cash'],['ETH','exchange','crypto']]){
   model.accounts.push(createAccount({id:'account-'+symbol,providerId:'k',name:'Test '+symbol,type,currency:'EUR'},model));
   model.positions.push(createPosition({id:'position-'+symbol,providerId:'k',accountId:'account-'+symbol,kind,
    name:'Synthetic '+symbol,symbol,coinId:kind==='crypto'?'ethereum':'',currency:'EUR',price:kind==='cash'?1:0,managementSource:'transactions'},model));
  }
 }
 return model;
}
export const oldJournal=planBookingFileSelection(blankModel(),docs,{}).draft;
export function boundChoices(model,sources){
 const kr=prepareKrakenSourcePlan(sources.kraken),bp=prepareBitpandaSourcePlan(sources.bitpanda,model);
 return {
  kraken:{assignments:Object.fromEntries(kr.observations.map(r=>[r.streamId,'position-'+r.values.asset])),
   confirmed:true,openingConfirmed:true,externalReferences:[kr.groups.find(g=>g.kind==='deposit-review').id]},
  bitpanda:{assignments:{[bp.groups[0].streamId]:'synthetic-cash'},confirmed:true,openingConfirmed:true,
   netConfirmed:true,externalReferences:[bp.groups[0].id],expectedClosing:{'synthetic-cash':'50'}}
 };
}

// Reproduce the two historical provider confirmations in their original order.
// No call through the current joint review, no fabricated ownership snapshots.
export function oldShared(){
 const model=portfolio('prepared'),sources=sharedImportSources(docs);
 const {kraken,bitpanda}=boundChoices(model,sources);
 const first=confirmKrakenImport(model,sources.kraken,kraken.assignments,{...kraken,baseline:JSON.stringify(model)});
 return confirmBitpandaImport(first,sources.bitpanda,bitpanda.assignments,{...bitpanda,baseline:JSON.stringify(first)});
}

// Keep the real journal intact. Replace only one of the two persisted links.
export function conflictingLinks(saved){
 const generate=ledger=>{
  const model=blankModel();
  return reviewFundedSpot(model,documentsFor(filesFor(ledger))).simulate(model,choices).journal.draft;
 };
 const otherAmount=generate([{...funding,amount:'101',balance:'101'},{...rows[1],balance:'41'},rows[2]]);
 const otherLeg=generate([funding,rows[1],{...rows[2],txid:'SYN-OTHER-ETH'}]);
 const link=(model,kind)=>model.csvSourceState.links.find(l=>l.bookingId===model.bookings.find(b=>
  b.type===kind&&b.importSource.sourceId.startsWith('kraken')).id);
 return [
  ['amount',m=>Object.assign(link(m,'deposit'),link(otherAmount,'deposit'))],
  ['foreign ETH',m=>Object.assign(link(m,'buy'),link(otherLeg,'buy'))],
  ['removed',m=>link(m,'deposit').removed=true],
  ['manual',m=>link(m,'buy').manual=true]
 ].map(([reason,change])=>{const model=structuredClone(saved);change(model);return [reason,model];});
}
