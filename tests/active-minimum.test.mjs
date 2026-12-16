import test from 'node:test';
import assert from 'node:assert/strict';
import {belowActiveMinimum,positionListScope} from '../src/position-search.js';
import {buildAssetWizardDraft} from '../src/asset-wizard-core.js';
import {blankModel,backup,safeImport,totalExactEUR} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

const day='2000-01-12',now=Date.parse(day+'T13:00:00Z');
const asset={kind:'etf',currency:'EUR',quantityExact:'0.999999999999999999',priceExact:'1',
 quoteQuality:'verified-listing',quoteSource:'Synthetic',quoteAsOf:day};
const cash={kind:'cash',currency:'EUR',priceExact:'1',quantityExact:'0.009999999999999999'};
test('active scope uses strictly less than the evidenced EUR amount and preserves the complete list',()=>{
 for(const kind of ['stock','fund','etf','crypto']){
  const p={...asset,kind};
  assert.equal(belowActiveMinimum(p,now),true);
  assert.equal(belowActiveMinimum({...p,quantityExact:'1'},now),false);
  for(const change of [{priceExact:'0'},{quantityExact:'-0.1'},{quoteAsOf:'1999-12-31'},{quoteQuality:null},
    {valuationMode:'liability'},{priceStatus:'Widerspruch'},{quoteAsOf:''},{quantityExact:null}])
   assert.equal(belowActiveMinimum({...p,...change},now),false);
 }
 assert.equal(belowActiveMinimum(cash,now),true);
 assert.equal(belowActiveMinimum({...cash,quantityExact:'0.01'},now),false);
 assert.equal(belowActiveMinimum({...cash,cashOpenFrom:'unknown'},now),false);
 const usd={...cash,currency:'USD',fxRateExact:'0.5',fxSource:'Synthetic',fxRateDate:day,quantityExact:'0.019'};
 assert.equal(belowActiveMinimum(usd,now),true);
 for(const change of [{quantityExact:'0.02'},{fxRateDate:null},{fxRateDate:'1999-12-31'},{fxRate:0.6},{fxSource:null}])
  assert.equal(belowActiveMinimum({...usd,...change},now),false);
 const positions=[asset,cash,usd,{...asset,priceExact:null}];
 assert.deepEqual(positionListScope(positions,{now}),[positions[3]]);
 assert.deepEqual(positionListScope(positions,{now,view:'all'}),positions);
});
test('manual small holding survives restore, contributes to totals and becomes active on a new posting',()=>{
 const day=new Date().toISOString().slice(0,10);
 const {draft}=buildAssetWizardDraft(blankModel(),{kind:'etf',name:'Example',symbol:'SYN',currency:'EUR',quantity:'0.25',
  date:day,mode:'opening',currentPrice:'2',providerId:'__new__',providerName:'Example Broker',providerType:'broker',
  accountId:'__new__',accountName:'Depot',accountType:'securities'});
 const m=safeImport(JSON.parse(backup(draft)));
 assert.equal(totalExactEUR(m),'0.5');
 assert.equal(positionListScope(m.positions).length,0);
 assert.equal(m.bookings.length,1);
 assert.equal(m.positions[0].quantityExact,'0.25');
 executeTransaction(m,{type:'deliver_in',positionId:m.positions[0].id,date:day,quantity:'0.25'});
 assert.equal(positionListScope(m.positions).length,1);
 assert.equal(totalExactEUR(m),'1');
});
