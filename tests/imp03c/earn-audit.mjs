import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {bitpandaCSV} from '../bitpanda-fixture.mjs';
import {replayJournalQuantities} from '../../src/transactions.js';
import {register} from './register.mjs';

const test=register(import.meta.url);
const restore = model => safeImport(JSON.parse(backup(model,{includeHistory:true})));
const file = rows => inspectCSVBytes(new TextEncoder().encode(bitpandaCSV(rows)),{name:'bitpanda.csv'});
const row = (id,h,type,direction,amount,fields={})=>({'Transaction ID':id,Timestamp:'2025-01-01T0'+h+':00:00.000Z',
  'Transaction Type':type,'In/Out':direction,'Amount Fiat':'50','Amount Asset':amount,Asset:'ETH','Product ID':'ETH',
  Fee:'0','Fee asset':'EUR',...fields});
const trade=[row('FUND',0,'deposit','incoming','50',{'Asset class':'Fiat',Asset:'EUR','Product ID':'EUR'}),
             row('B1',1,'buy','outgoing','5')];
const stake=row('S1',2,'transfer(stake)','outgoing','2',{omitTax:true});
const unstake=row('S2',3,'transfer(unstake)','incoming','1',{omitTax:true});
const run=(model,rows)=>planBookingFileSelection(model,[file(rows)],{});
const crypto=m=>m.positions.filter(p=>p.kind==='crypto');
for(const legacy of [false,true])test('E1 – first Earn after stored Spot, '+(legacy?'manual legacy identity':'canonical identity'),()=>{
  const base=restore(run(blankModel(),trade).draft);
  assert.equal(crypto(base).length,1);
  if(legacy){crypto(base)[0].coinId='';crypto(base)[0].name='ETH';}
  const prior=restore(base);
  const old=crypto(prior)[0];
  const before=backup(prior);
  const planned=run(prior,[stake,unstake]);
  assert.equal(backup(prior),before);
  assert.equal(planned.count,2,JSON.stringify(planned.findings));
  const result=restore(planned.draft);
  const parts=crypto(result);
  assert.equal(parts.length,2);
  assert.equal(new Set(parts.map(p=>p.accountId)).size,2);
  assert.ok(parts.some(p=>p.id===old.id));
  const costs=replayJournalQuantities(result,{includeCosts:true}).costs;
  assert.deepEqual(parts.map(p=>[p.quantityExact,costs.get(p.id).costBasisExact]).sort(),[['1','10'],['4','40']]);
  assert.equal(run(result,[...trade,stake,unstake]).count,0);
  assert.deepEqual(parts.map(p=>p.coinId),legacy?['','']:['ethereum','ethereum']);
  if(legacy)assert.deepEqual(parts.map(p=>p.assetId),[old.assetId,old.assetId]);
});
