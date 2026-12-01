import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';

function fixture(){
 const m=blankModel();
 m.providers.push(createProvider({id:'perf-provider',name:'Synthetic PERF01',type:'broker'}));
 m.positions.push(createPosition({id:'cash',providerId:'perf-provider',name:'Cash',kind:'cash',currency:'EUR',quantity:1000,price:1},m));
 m.positions.push(createPosition({id:'etf',providerId:'perf-provider',name:'ETF',kind:'etf',quantity:0,price:100},m));
 executeTransaction(m,{positionId:'etf',cashPositionId:'cash',date:'2023-01-02',type:'buy',quantity:6,unitPrice:100,feeEUR:1});
 m.openingPositions.find(p=>p.positionId==='cash').asOf='2023-01-01';
 m.priceHistories.etf={currency:'EUR',source:'CSV (selbst geprüft)',points:[{date:'2023-01-02',total:100},{date:'2023-01-03',total:110}]};
 return m;
}
const snapshot=(id,date,total)=>({id,date,total,totalEURExact:String(total),note:'Synthetic',revisions:[{date:'2023-01-01',total:900}]});


test('PERF01 displaced aggregate values do not extend or alter the measured series',()=>{
 const model=fixture(),control=projectHistoricalPortfolio(model);
 model.snapshots=[snapshot('different','2023-01-02',9999),snapshot('late','2023-01-04',999)];
 const before=JSON.stringify(model),result=projectHistoricalPortfolio(model);
 assert.deepEqual(result,control);
 assert.deepEqual(result.days.map(day=>day.totalEURExact),[null,'999','1059']);
 assert.equal(JSON.stringify(model),before);
});

test('PERF01 missing proof remains unknown with populated former totals',()=>{
 const model=fixture();
 model.openingPositions.find(p=>p.positionId==='cash').asOf=null;
 model.snapshots=[snapshot('old','2023-01-02',1000)];
 const before=JSON.stringify(model),result=projectHistoricalPortfolio(model);
 assert.ok(result.days.every(day=>day.totalEURExact===null));
 assert.equal(result.days.find(day=>day.date==='2023-01-02').partialEURExact,'600');
 assert.equal(JSON.stringify(model),before);
});
