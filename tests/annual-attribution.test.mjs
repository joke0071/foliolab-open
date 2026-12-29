import test from 'node:test';
import assert from 'node:assert/strict';
import {annualAttributionFixture} from './annual-attribution-fixture.mjs';
import {annualAttribution,annualBasisDifference} from '../src/annual-attribution.js';
import {bookedAnnualOverview} from '../src/booking-insights.js';
import {backup,safeImport} from '../src/model.js';

const year='2025';
function report(model,accountId){
 return annualAttribution(model,{year,accountId},bookedAnnualOverview(model).allRecords);
}
const totals=(result,...keys)=>keys.map(key=>typeof result[key]==='object'&&result[key]!==null?result[key].total:result[key]);

test('AP43 oracle: annual unrealized change is zero even though the unsold lot has a gain of 20',()=>{
 const {model,depot}=annualAttributionFixture(),before=JSON.stringify(model);
 const result=report(model,depot.id);
 assert.deepEqual(totals(result,'opening','accessions','sales','exits','closing','basisResidual'),['100','140','100','0','140','0']);
 assert.deepEqual(totals(result,'realized','unrealizedStart','unrealizedEnd','unrealizedChange','unrealizedContribution'),
  ['50','20','20','0','0']);
 assert.deepEqual(totals(result,'openingValue','flows','closingValue','attributed','bridgeResult','residual'),
  ['1020','0','1070','50','50','0']);
 assert.deepEqual(result.events.map(event=>[event.journalId,event.basis,event.proceeds]),
  [['year-buy','140',null],['year-sale','100','150']]);
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(report(safeImport(JSON.parse(backup(model))),depot.id),result);
});

test('partial sale, purchase costs in FIFO, sale costs in proceeds and standalone tax counted once',()=>{
 const {model,depot}=annualAttributionFixture({scenario:'costs'});
 const result=report(model,depot.id);
 assert.deepEqual(totals(result,'opening','accessions','sales','closing','realized'),['102','143','102','143','41']);
 assert.deepEqual(totals(result,'flows','income','charges','unrealizedChange','attributed','bridgeResult','residual'),
  ['0','10','4','-1','46','46','0']);
 assert.deepEqual(result.incomeEvidence.map(e=>e.journalId).sort(),['distribution','separate-tax']);
});

test('internal depot transfer moves the original basis and its embedded gain without a sale',()=>{
 const {model,depot,recipient}=annualAttributionFixture({scenario:'transfer'});
 const source=report(model,depot.id),destination=report(model,recipient.accountId);
 assert.deepEqual(totals(source,'exits','closing','realized','flows','unrealizedChange','unrealizedContribution','bridgeResult','residual'),
  ['100','0','0','-145','-20','25','25','0']);
 assert.deepEqual(totals(destination,'accessions','closing','realized','flows','unrealizedChange','unrealizedContribution','bridgeResult','residual'),
  ['100','100','0','145','60','15','15','0']);
 delete model.priceHistories[recipient.id];
 const missing=report(model,recipient.accountId);
 assert.equal(missing.closing.total,'100');assert.equal(missing.realized.total,'0');
 assert.equal(missing.flows.total,null);
 assert.match(missing.issues.join(' '),/depotübergreifenden Kapitalflusses/);
});

test('missing acquisition leaves affected FIFO and attribution open but keeps independently known results',()=>{
 const {model,depot}=annualAttributionFixture({firstBasis:false});
 const result=report(model,depot.id);
 assert.deepEqual(totals(result,'opening','accessions','sales','closing','realized','unrealizedEnd','attributed','bridgeResult','residual'),
  [null,'140',null,'140',null,'20',null,'50',null]);
 assert.match(result.issues.join(' '),/Anschaffung/);
});

test('a settlement balance first observed on January 1 leaves flows open without hiding FIFO purchases',async()=>{
 const {model,depot,asset}=annualAttributionFixture();
 const {createAccount,createPosition}=await import('../src/model.js');
 const {executeTransaction}=await import('../src/transactions.js');
 const account=createAccount({providerId:depot.providerId,name:'Second settlement',type:'checking'},model);
 model.accounts.push(account);
 const cash=createPosition({providerId:depot.providerId,accountId:account.id,name:'Observed cash',kind:'cash',currency:'EUR',quantity:100,price:1},model);
 model.positions.push(cash);
 executeTransaction(model,{id:'last-buy',type:'buy',date:'2025-12-31',positionId:asset.id,cashPositionId:cash.id,
  quantity:1,unitPrice:30,feeEUR:1});
 model.openingPositions.find(o=>o.positionId===cash.id).asOf='2025-01-01';
 const before=JSON.stringify(model),r=report(model,depot.id);
 assert.deepEqual(totals(r,'opening','accessions','sales','closing','basisResidual'),['100','171','100','171','0']);
 assert.equal(r.positionReports[0].accessions,r.accessions.total);
 assert.deepEqual(totals(r,'openingValue','flows','bridgeResult','residual'),[null,null,null,null]);
 assert.match(r.issues.join(' '),/Eröffnung im Jahr.*Observed cash/);
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(report(safeImport(JSON.parse(backup(model))),depot.id),r);
});

test('an in-year security observation still leaves FIFO additions open',async()=>{
 const {model,depot}=annualAttributionFixture();
 const {createPosition}=await import('../src/model.js');
 const {captureOpenings}=await import('../src/transactions.js');
 const holding=createPosition({providerId:depot.providerId,accountId:depot.id,name:'Observed ETF',kind:'etf',currency:'EUR',quantity:2,price:1},model);
 model.positions.push(holding);
 captureOpenings(model);
 model.openingPositions.find(o=>o.positionId===holding.id).asOf='2025-01-01';
 const r=report(model,depot.id);
 assert.deepEqual(r.accessions,{total:null,known:'140'});
 assert.deepEqual(totals(r,'flows','basisResidual'),[null,null]);
 assert.equal(r.positionReports.find(p=>p.positionId===holding.id).accessions,null);
});

test('historical USD price without dated EUR exchange rate keeps valuations open, not FIFO',()=>{
 const {model,depot}=annualAttributionFixture({currency:'USD'});
 const result=report(model,depot.id);
 assert.deepEqual(totals(result,'realized','closing','unrealizedChange','bridgeResult','residual'),['50','140',null,null,null]);
 assert.match(result.issues.join(' '),/Historischer EUR-Wechselkurs fehlt/);
});

test('independent valuation reconciliation reports an exact open amount for foreign cash FX',async()=>{
 const {model,depot}=annualAttributionFixture();
 const {createPosition}=await import('../src/model.js');
 const {parseHistoricalPriceCSV}=await import('../src/historical-csv.js');
 const {executeTransaction}=await import('../src/transactions.js');
 const p=createPosition({providerId:depot.providerId,accountId:depot.id,name:'USD Cash',kind:'cash',currency:'USD',quantity:0,price:1},model);
 model.positions.push(p);
 executeTransaction(model,{type:'deposit',positionId:p.id,quantity:100,fxRate:'0.8',date:'2024-12-27'});
 const history=parseHistoricalPriceCSV('Date,Close\n2024-12-31,1\n2025-12-31,1',p);
 history.fxPoints=[{date:'2024-12-31',rate:'0.8'},{date:'2025-12-31',rate:'0.9'}].map(point=>({...point,currency:'USD',source:'Frankfurter'}));
 model.priceHistories[p.id]=history;
 const result=report(model,depot.id);
 assert.deepEqual(totals(result,'attributed','bridgeResult','residual'),['50','60','10']);
 assert.match(result.issues.join(' '),/Kursänderungen von Fremdwährungsguthaben/);
});

test('position reconciliation keeps separate IDs, full cost evidence and partial unknowns after restore',async()=>{
 const {model,depot,asset}=annualAttributionFixture({scenario:'costs'});
 const {createPosition}=await import('../src/model.js');
 const {executeTransaction}=await import('../src/transactions.js');
 const other=createPosition({name:asset.name,providerId:asset.providerId,accountId:depot.id,kind:asset.kind,
  isin:asset.isin,currency:'EUR',quantity:0,price:1},model);
 model.positions.push(other);
 executeTransaction(model,{id:'unpriced',type:'deliver_in',positionId:other.id,quantity:2,unitPrice:100,date:'2024-12-30'});
 const before=JSON.stringify(model),result=report(model,depot.id);
 assert.equal(result.opening.total,null);
 assert.equal(result.positionReports.length,2);
 const r=result.positionReports.find(p=>p.positionId===asset.id);
 assert.deepEqual([r.opening,r.accessions,r.sales,r.exits,r.closing,r.realized,r.residual],['102','143','102','0','143','41','0']);
 assert.deepEqual(r.movements.map(e=>[e.journalId,e.quantity,e.basis,e.proceeds]),[['year-buy','1','143',null],['year-sale','-1','102','143']]);
 assert.deepEqual(r.movements.flatMap(e=>e.charges.map(c=>[c.role,c.amount])),[['fee','3'],['fee','5'],['tax','2']]);
 const unknown=result.positionReports.find(p=>p.positionId===other.id);
 assert.equal(unknown.opening,null);assert.equal(unknown.residual,null);
 assert.equal(annualBasisDifference('0',unknown.closing),'FIFO-Basis offen');
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(report(safeImport(JSON.parse(backup(model))),depot.id),result);
});

test('split changes units only, a correction never manufactures a balanced position',async()=>{
 const {model,depot,asset}=annualAttributionFixture();
 const {executeTransaction}=await import('../src/transactions.js');
 executeTransaction(model,{id:'double',type:'split',positionId:asset.id,date:'2025-04-01',ratioNumerator:2,ratioDenominator:1,quantity:0});
 const [split]=report(model,depot.id).positionReports;
 assert.deepEqual([split.openingQuantity,split.closingQuantity,split.closing,split.residual],['1','2','140','0']);
 assert.equal(split.movements.at(-1).kind,'split');
 executeTransaction(model,{id:'uncertain',type:'correction',positionId:asset.id,date:'2025-05-01',targetQuantity:'3'});
 const [changed]=report(model,depot.id).positionReports;
 assert.equal(changed.movements.at(-1).kind,'revision');
 assert.deepEqual([changed.closingQuantity,changed.closing,changed.residual,changed.realized],['3',null,null,null]);
});

test('report minus FIFO stays exact without guessing missing or ambiguous reference amounts',()=>{
 assert.equal(annualBasisDifference('','140'),'');
 assert.equal(annualBasisDifference('139,999999999999999999','140'),'-0,000000000000000001 EUR');
 assert.equal(annualBasisDifference('9007199254740993.01','9007199254740993'),'0,01 EUR');
 for(const invalid of ['1.234,50','1e3','-1','0.0000000000000000001'])assert.match(annualBasisDifference(invalid,'140'),/Bitte/);
});

test('historic foreign trade shows only the unique dated booking and its EUR posting',async()=>{
 const {model,depot,asset,cash}=annualAttributionFixture({currency:'USD'});
 const {executeTransaction}=await import('../src/transactions.js');
 executeTransaction(model,{id:'usd-deal',date:'2025-09-08',type:'buy',positionId:asset.id,cashPositionId:cash.id,
  quantity:1,unitPrice:100,feeEUR:3,taxEUR:0,fxRate:'0.9',fxRateDate:'2025-09-08',fxSource:'Synthetic'});
 model.positions.find(p=>p.id===asset.id).fxRate=7;
 const latest=()=>report(model,depot.id).positionReports[0].movements.at(-1);
 assert.deepEqual(latest().fx,{rate:'0.9',date:'2025-09-08',source:'Synthetic'});
 assert.equal(latest().bookEUR,'90');
 assert.equal(latest().basis,'93');
 model.bookings.push({...model.bookings.find(b=>b.id==='usd-deal'),id:'second',fxRate:8});
 assert.equal(latest().fx,undefined);
 assert.equal(latest().basis,null);
});
