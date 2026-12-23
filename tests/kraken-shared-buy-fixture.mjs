import {blankModel,backup,safeImport} from '../src/model.js';
import {draftSharedImportIdentity,readSharedImportFiles,planBookingFileSelection} from '../src/shared-import.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

export const buyRows=[
 {txid:'SYN-EUR',asset:'EUR',subclass:'fiat',amount:'-60',fee:'0',balance:'40',feeusd:'0.00',feecurrency:'EUR'},
 {txid:'SYN-ETH',asset:'ETH',amount:'3',fee:'0.00',balance:'3',feeusd:'0',feecurrency:'ETH'}
];
export const buyFile=rows=>({name:'buy.csv',text:krakenCSV(rows)});
export function krakenBuyFixture(){
 const files=[buyFile(buyRows)],{documents,kraken}=readSharedImportFiles(files);
 // A separate, already posted receipt supplies 100 EUR. Bind the empty ETH
 // position without claiming any of the new purchase's ledger IDs.
 const prior=buyFile([{...buyRows[0],txid:'SYN-PRIOR',refid:'PREV',time:'1999-01-01 12:00:00',
  type:'deposit',subtype:'',amount:'100',balance:'100'}]);
 const m=planBookingFileSelection(blankModel(),readSharedImportFiles([prior]).documents,{}).draft;
 const {proposed,sourceState}=draftSharedImportIdentity(m,documents);
 m.accounts.push(...proposed.accounts);m.positions.push(...proposed.positions);
 m.csvSourceState.bindings=sourceState.bindings;
 const assignments=Object.fromEntries(prepareKrakenSourcePlan(kraken).observations.map(row=>
  [row.streamId,m.positions.find(p=>p.symbol===row.values.asset).id]));
 return {m:safeImport(JSON.parse(backup(m))),assignments,files};
}
