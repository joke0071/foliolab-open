import test from 'node:test';
import assert from 'node:assert/strict';
import {annualAttributionFixture} from './annual-attribution-fixture.mjs';
import {annualAttribution} from '../src/annual-attribution.js';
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
