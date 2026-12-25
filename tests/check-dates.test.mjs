import test from 'node:test';
import assert from 'node:assert/strict';
import {escapeHTML,purgeLocalAppData} from '../src/model.js';
import {CHECK_DATES_KEY,readCheckDates,saveCheckDateLocked,renderCheckDates,
 HOLDINGS_REMINDER_KEY,MATURITY_REMINDER_KEY} from '../src/cash-terms-ui.js';

// Normal UI actions start with the displayed row. Pass a prior snapshot to simulate a stale tab.
function saveCheckDate(action,change,today){
 const previous=readCheckDates(today).find(row=>row.key===change.key);
 return saveCheckDateLocked(action,{previous,...change},today);
}

function local(t){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const data=new Map([[HOLDINGS_REMINDER_KEY,'2027-12-01'],[MATURITY_REMINDER_KEY,'{"lead":7,"marks":{}}']]);
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  get length(){return data.size;},key:i=>[...data.keys()][i],
  getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)
 }});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
 return data;
}

test('explicit calendar days only, later across New Year, leap day, catch-up, no recurrence',t=>{
 const data=local(t),before=new Map(data);
 const due=day=>readCheckDates(day).filter(row=>row.due&&!row.mark).map(row=>row.key);
 assert.deepEqual(due('2027-12-30'),[]);assert.deepEqual(data,before);
 const a={key:'a',kind:'savings',date:'2027-12-31'},b={key:'b',kind:'interest',date:'2028-01-01'},
  c={key:'c',kind:'staking',date:'2028-02-29'};
 for(const row of [c,b,a])assert.ok(saveCheckDate('add',row));
 assert.deepEqual(due('2027-12-30'),[]);
 assert.deepEqual(due('2027-12-31'),['a']);
 assert.equal(saveCheckDate('done',c,'2027-12-31'),false);
 saveCheckDate('later',a,'2027-12-31');assert.deepEqual(due('2027-12-31'),[]);
 assert.deepEqual(due('2028-01-01'),['a','b']);
 for(const row of [a,b])saveCheckDate('done',row,'2028-01-01');
 assert.deepEqual(due('2028-02-28'),[]);
 assert.deepEqual(due('2028-02-29'),['c']);
 assert.deepEqual(due('2028-03-31'),['c']);
 assert.match(renderCheckDates(readCheckDates('2028-03-31'),escapeHTML,'2028-03-31'),/Prüfung offen/);
 saveCheckDate('done',c,'2028-03-31');assert.deepEqual(due('2029-03-31'),[]);
 for(const row of [a,b,c])assert.ok(saveCheckDate('remove',row));
 assert.deepEqual(data,before);
});

test('same kind and date stay independent after changing, skipping, removing and stale actions',t=>{
 const data=local(t),today='2028-02-29',a={key:'a',kind:'staking',date:today},b={...a,key:'b'};
 for(const row of [a,b])assert.ok(saveCheckDate('add',row,today));
 assert.equal(saveCheckDate('add',a,today),false);
 assert.match(renderCheckDates(readCheckDates(today),escapeHTML,today),/Staking-Freigabe \(2\)/);
 const [initialA,initialB]=readCheckDates(today);
 saveCheckDate('done',a,today);saveCheckDate('later',b,today);
 assert.equal(saveCheckDate('later',{...a,previous:initialA},today),false);
 assert.equal(saveCheckDate('done',{...b,previous:initialB},today),false);
 assert.equal(saveCheckDateLocked('reset',a,today),false);
 saveCheckDate('edit',a,today);
 assert.deepEqual(readCheckDates(today).map(r=>r.mark),['done',today]);
 const previous=readCheckDates(today).find(row=>row.key===a.key);
 saveCheckDate('edit',{...a,date:'2028-03-01'},today);
 assert.equal(saveCheckDate('edit',{...a,previous},today),false);
 assert.equal(saveCheckDate('remove',{key:'a',previous},today),false);
 assert.deepEqual(readCheckDates(today).map(r=>[r.key,r.due,r.mark]),[['a',false,null],['b',true,today]]);
 saveCheckDate('remove',a,today);assert.equal(saveCheckDate('reset',a,today),false);
 assert.equal(readCheckDates(today).length,1);
 purgeLocalAppData();assert.ok(!data.has(CHECK_DATES_KEY));
});

test('bad input, unreadable preferences and duplicate keys neither enable nor silently replace reminders',t=>{
 const data=local(t),valid={key:'a',kind:'interest',date:'2028-02-29',mark:null};
 for(const bad of [{kind:'__proto__'},{kind:'other'},{date:'2027-02-29'},{date:''},{date:'2028-03-01T00:00Z'},{key:'<script>'}]){
  assert.equal(saveCheckDate('add',{...valid,...bad}),false);
  assert.ok(!data.has(CHECK_DATES_KEY));
 }
 for(const raw of ['{','null','{}',JSON.stringify([valid,valid]),JSON.stringify([{...valid,mark:'bad'}])]){
  data.set(CHECK_DATES_KEY,raw);
  assert.deepEqual(readCheckDates('2028-02-29'),[]);
  assert.throws(()=>saveCheckDate('add',valid));
  assert.equal(data.get(CHECK_DATES_KEY),raw);
 }
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('Blocked');}});
 assert.deepEqual(readCheckDates(),[]);
});
