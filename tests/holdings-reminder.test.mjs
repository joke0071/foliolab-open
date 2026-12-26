import test from 'node:test';
import assert from 'node:assert/strict';
import * as dates from '../src/cash-terms-ui.js';
import {blankModel,backup} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {fund,proposal} from './w07-fixture.mjs';

function local(t){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)
 }});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;});
 return data;
}

test('monthly opt-in uses the newest confirmed day, including partial W07, never a quote or last array element',t=>{
 local(t);
 const {draft}=prepareHoldings(blankModel(),{date:'2023-12-31',rows:[fund,{type:'fixed',account:'B',quantity:'100'}]});
 dates.saveHoldingsReminder('on','2024-01-30');
 const read=(m,day)=>dates.holdingsReminder(m,day);
 assert.equal(read(draft,'2024-01-30').next,'2024-01-31');
 const apply=(m,index,day)=>{
  const {view,bindings}=proposal(m,[{index,quantity:'12',coverage:'partial'}],day);
  const comparison=compareHoldingUpdates(m,view,bindings);
  comparison.rows[0].selected=true; // Explicitly confirm even an unchanged quantity.
  return prepareHoldingUpdates(m,comparison).draft;
 };
 const m=apply(apply(draft,0,'2024-01-31'),1,'2024-01-15');
 m.positions[0].updatedAt='2024-02-28T15:00:00Z';
 m.positions[0].quoteAsOf='2024-02-28';
 const before=backup(m,{includeHistory:true});
 assert.equal(read(m,'2024-02-28').due,false);
 assert.equal(read(m,'2024-02-29').next,'2024-02-29');
 assert.equal(read(m,'2024-02-29').due,true);
 assert.equal(read(m,'2024-12-15').due,true);
 dates.saveHoldingsReminder('skip','2024-12-15');
 assert.equal(read(m,'2025-01-14').due,false);
 assert.equal(read(m,'2025-01-15').due,true);
 const newer=apply(m,0,'2024-12-31');
 assert.equal(read(newer,'2025-01-15').next,'2025-01-31');
 assert.equal(backup(m,{includeHistory:true}),before);
});

test('unknown history starts at opt-in, with no manufactured confirmation, empty portfolios stay quiet',t=>{
 const data=local(t);
 const m={positions:[{updatedAt:'2024-01-01'}],openingPositions:[{asOf:'2024-01-01'}],
  snapshots:[{date:'2024-02-01'}],journalEntries:[{date:'2024-03-01'}]};
 const read=()=>dates.holdingsReminder(m,'2025-02-28');
 assert.equal(read().enabled,false);
 assert.equal(data.size,0);
 for(const bad of ['true','2024-02-30','2025-03-01','{}']){
  data.set(dates.HOLDINGS_REMINDER_KEY,bad);assert.equal(read().enabled,false);
 }
 dates.saveHoldingsReminder('on','2025-01-31');
 assert.equal(read().latest,null);
 assert.equal(read().next,'2025-02-28');
 assert.equal(read().due,true);
 assert.equal(dates.holdingsReminder(blankModel(),'2025-02-28').due,false);
 m.positions[0].depotStatement={date:'2025-02-20'};
 assert.equal(read().next,'2025-03-20');
 dates.saveHoldingsReminder('off');
 dates.saveHoldingsReminder('skip','2025-02-28'); // another tab's obsolete button
 assert.equal(read().enabled,false);
 assert.equal(data.size,0);
});

test('invalid skip or inaccessible storage cannot enable a hint or mutate a portfolio',t=>{
 const data=local(t),m=prepareHoldings(blankModel(),{date:'2023-12-31',rows:[fund]}).draft;
 const before=structuredClone(m);
 dates.saveHoldingsReminder('on','2024-01-31');
 data.set(dates.HOLDINGS_SKIP_KEY,'2024-02-31');
 assert.equal(dates.holdingsReminder(m,'2024-03-01').enabled,false);
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('Blocked');}});
 assert.deepEqual(dates.holdingsReminder(m,'2024-03-01'),{enabled:false,due:false});
 assert.deepEqual(m,before);
});
