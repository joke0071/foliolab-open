import assert from 'node:assert/strict';
import test from 'node:test';
import {parseFlatexNativeCSV} from '../src/flatex-native.js';
import {prepareNativeFlatexPreview} from '../src/flatex-backfill.js';
import {confirmSharedImport,previewSharedImport,readSharedImportFiles} from '../src/shared-import.js';
import {backup,safeImport} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {distributionDetail,distributionFile,distributionOracle,distributionPortfolio,distributionReference} from './flatex-distribution-fixture.mjs';

test('only the positive Classic EUR cash distribution signature becomes a payable source',()=>{
 const [credit]=parseFlatexNativeCSV(distributionFile().text).rows;
 assert.equal(credit.kind,'cash-dividend');
 assert.deepEqual(credit.issues,[]);
 assert.equal(credit.numbers.amount,'7.45');
 assert.deepEqual(credit.dates,{bookingDate:'1999-01-02',valueDate:'1999-01-04'});
 assert.equal(credit.order,null);
 for(const values of [
  {4:'Text '+distributionDetail},{4:'ErträgnisausschüttungTest Anlage'},{4:'Erträgnisausschüttung'},
  {6:'-7,45'},{6:'0'},{6:''},{7:'USD'},{7:''}
 ])assert.equal(parseFlatexNativeCSV(distributionFile(values).text).rows[0].kind,'unclassified');
 assert.equal(parseFlatexNativeCSV(distributionFile({4:'Storno '+distributionDetail}).text).rows[0].kind,'cancellation');
 assert.equal(parseFlatexNativeCSV(nativeFlatexCSV('depot',[{7:distributionDetail}])).rows[0].kind,'unclassified');
 const nextHeader='Buchungstag;Valuta;Empfänger;Zahlungspfl.;TA.Nr.;Buchungsinformationen;Betrag;';
 const nextRow='02.01.1999;04.01.1999;SYN;SYN;'+distributionReference+';'+distributionDetail+';7,45;EUR';
 assert.equal(parseFlatexNativeCSV(nextHeader+'\n'+nextRow).rows[0].kind,'unclassified');
});

test('Classic cash distribution uses booked EUR once and preserves settled stock FIFO on restore',()=>{
 const {model,assignments}=distributionPortfolio(),file=distributionFile();
 const sources=readSharedImportFiles([file]);
 const options={mode:'cash',openingDate:'1999-01-01',openingConfirmed:true};
 const choices={flatex:{confirmed:true,assignments,options}};
 const [document]=sources.documents.map(input=>input.document);
 const direct=prepareNativeFlatexPreview(model,[document],assignments,options);
 assert.equal(direct.eligible,true);
 assert.equal(direct.prepared.cashRows[0].valueDay,'1999-01-04');
 const before=JSON.stringify(model),plan=previewSharedImport(model,sources,choices);
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(plan.events.map(event=>[event.subtype,event.legs[0].amount]),[['dividend','7.45']]);
 const imported=confirmSharedImport(model,sources,choices,plan,{confirmed:true,backupConfirmed:true});
 const restored=safeImport(JSON.parse(backup(imported)));
 for(const portfolio of [imported,restored]){
  const [stock,cash]=portfolio.positions,{lots,realizedPnLExact,costBasisExact}=replayJournalQuantities(portfolio,{includeCosts:true}).costs.get(stock.id);
  assert.deepEqual([stock.quantityExact,cash.quantityExact],[distributionOracle.units,distributionOracle.cash]);
  assert.deepEqual([lots,realizedPnLExact,costBasisExact],[distributionOracle.lots.map(lot=>({...lot,origin:model.bookings[1].id})),distributionOracle.realized,distributionOracle.costBasis]);
  assert.deepEqual(portfolio.bookings.filter(booking=>booking.positionId==='etf'),model.bookings);
  assert.deepEqual(portfolio.externalCashFlows,model.externalCashFlows);
  const event=portfolio.bookings.find(booking=>booking.type==='dividend');
  assert.deepEqual([event.type,event.quantityExact,event.date,event.importSource.externalId],
   ['dividend','7.45','1999-01-02',distributionReference]);
  assert.equal(previewSharedImport(portfolio,sources,choices).changed,false);
 }
 for(const invalid of [
  [distributionFile({6:'-7,45'})],[distributionFile({7:'USD'})],
  [file,{...distributionFile({6:'7,46'}),name:'conflicting-cash.csv'}]
 ]){
  assert.throws(()=>previewSharedImport(model,readSharedImportFiles(invalid),choices),/Flatex/);
  assert.equal(JSON.stringify(model),before);
 }
 assert.throws(()=>previewSharedImport(restored,readSharedImportFiles([distributionFile({6:'7,46'})]),choices),/Flatex/);
});
