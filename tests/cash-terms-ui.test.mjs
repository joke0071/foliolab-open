import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCashTermsOverview,cashTermsAccountHint,renderMaturityDates,
 MATURITY_REMINDER_KEY,readMaturityPreference,saveMaturityPreference,nextMaturityReminder} from '../src/cash-terms-ui.js';
import {escapeHTML} from '../src/model.js';
const account=(id,extra={})=>({id,providerId:'bank',name:id,currency:'USD',cashTerms:{version:1,status:'bound',fixedTerm:true,startDate:'2024-02-29',maturityDate:'2026-10-25',outcome:'unconfirmed'},...extra});
test('overview is absent for untouched old portfolios',()=>{
 assert.equal(renderCashTermsOverview({accounts:[{id:'old'}],positions:[]},escapeHTML),'');
});
test('overview sorts actual maturities, distinguishes unknown metadata, escapes and avoids EUR conversion',()=>{
 const m={providers:[{id:'bank',name:'<Bank>'}],accounts:[account('later',{cashTerms:{...account('x').cashTerms,maturityDate:'2027-01-01'}}),account('<first>'),account('old',{cashTerms:undefined})],positions:[{kind:'cash',accountId:'<first>',currency:'USD',quantityExact:'20',fxRate:null},{kind:'cash',accountId:'old',currency:'USD',quantityExact:'5'}]};
 const before=JSON.stringify(m),html=renderCashTermsOverview(m,escapeHTML,{asOf:'2026-10-25'});
 assert.ok(html.indexOf('data-cash-account="&lt;first&gt;"')<html.indexOf('data-cash-account="later"'));
 assert.match(html,/20 USD erfasst/);assert.doesNotMatch(html,/EUR|<Bank>|<first>/);
 assert.match(html,/1 gebunden · 2 nicht bestätigt/);assert.match(html,/Verfügbarkeit noch nicht angegeben/);
 assert.equal(JSON.stringify(m),before);
});
test('card hint marks maturity reached rather than claiming payment and handles missing new maturity',()=>{
 assert.match(cashTermsAccountHint(account('term'),escapeHTML,'2026-10-25'),/Fälligkeit erreicht/);
 const renewed=account('term');Object.assign(renewed.cashTerms,{outcome:'renewed',outcomeDate:'2026-10-25',evidence:'Beleg'});
 const html=cashTermsAccountHint(renewed,escapeHTML,'2026-10-26');assert.match(html,/Gebunden/);assert.match(html,/Wiederanlage/);assert.match(html,/Fälligkeit fehlt/);
});
test('dates keep equal deposits separate and compare calendar days across New Year and leap day',()=>{
 const fixed=(id,maturityDate)=>account(id,{name:'<Festgeld>',cashTerms:{...account(id).cashTerms,startDate:null,maturityDate}});
 const accounts=[fixed('past','2027-12-31'),fixed('one','2028-02-29'),fixed('two','2028-02-29'),fixed('today','2028-01-01')];
 const m={providers:[{id:'bank',name:'<Bank>'}],accounts,positions:accounts.map(a=>({accountId:a.id,kind:'cash',quantityExact:'1000',currency:'USD'}))};
 const before=structuredClone(m),html=renderMaturityDates(m,escapeHTML,'2028-01-01');
 assert.deepEqual([...html.matchAll(/data-maturity-account="([^"]+)"/g)].map(x=>x[1]),['today','one','two','past']);
 assert.match(html,/01\.01\.2028<\/time><small>Heute fällig/);
 assert.equal((html.match(/29\.02\.2028<\/time><small>Bevorstehend/g)||[]).length,2);
 assert.match(html,/31\.12\.2027<\/time><small>Verstrichen/);
 assert.match(html,/&lt;Festgeld&gt; \(2\)/);assert.doesNotMatch(html,/<Bank>|<Festgeld>|1000|<button/);
 assert.equal((renderMaturityDates(m,escapeHTML,'2028-02-29').match(/Heute fällig/g)||[]).length,2);
 assert.deepEqual(m,before);
});
test('only the current recorded maturity appears, with no fallback after renewal or payout',()=>{
 const renewed=account('renewed');
 Object.assign(renewed.cashTerms,{outcome:'renewed',outcomeDate:'2026-10-25',evidence:'Beleg'});
 const paid=account('paid');
 Object.assign(paid.cashTerms,{outcome:'paid-out',outcomeDate:'2026-10-25',status:'unknown',evidence:'Beleg'});
 const startOnly=account('start');delete startOnly.cashTerms.maturityDate;
 const undated=account('undated');delete undated.cashTerms.maturityDate;delete undated.cashTerms.startDate;
 const m={providers:[],accounts:[renewed,paid,startOnly,undated,{id:'flex'}]};
 const render=()=>renderMaturityDates(m,escapeHTML,'2026-11-01');
 assert.equal(render(),'');
 renewed.cashTerms.renewalMaturityDate='2027-10-25';
 assert.match(render(),/25\.10\.2027/);assert.doesNotMatch(render(),/25\.10\.2026/);
 renewed.cashTerms.renewalMaturityDate='2028-03-01';
 assert.match(render(),/01\.03\.2028/);assert.doesNotMatch(render(),/25\.10\.2027/);
 assert.equal((render().match(/<time /g)||[]).length,1);
});

const deposit=(id,maturityDate,extra={})=>account(id,{name:'Festgeld',cashTerms:{
 ...account(id).cashTerms,startDate:null,maturityDate,...extra
}});
test('local reminders use the same confirmed dates and calendar labels as the dates page',()=>{
 const m={providers:[],accounts:[
  deposit('none',null),deposit('paid','2027-12-01',{status:'unknown',outcome:'paid-out',outcomeDate:'2027-12-01',evidence:'Test'}),
  deposit('renewed','2027-12-01',{outcome:'renewed',outcomeDate:'2027-12-01',evidence:'Test'}),
  deposit('pending','2027-12-01',{outcome:'renewed',outcomeDate:'2028-01-03',renewalMaturityDate:'2028-01-04',evidence:'Test'})
 ]};
 const preference={lead:14,marks:{}};
 assert.equal(nextMaturityReminder(m,preference,'2027-12-31'),'');
 m.accounts.push(deposit('one','2028-01-01'));
 assert.equal(nextMaturityReminder(m,preference,'2027-12-17'),'');
 assert.match(nextMaturityReminder(m,preference,'2027-12-18'),/01\.01\.2028/);
 assert.match(nextMaturityReminder(m,preference,'2028-01-01'),/Heute fällig/);
 assert.match(nextMaturityReminder(m,preference,'2028-01-02'),/verstrichen/);
 m.accounts.push(deposit('today','2028-01-02'));
 assert.match(nextMaturityReminder(m,preference,'2028-01-02'),/Heute fällig/);
});
test('local decisions survive rereads by ID and due date, independent of order, balance or name',t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)
 }});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;});
 const today='2028-02-29',one=deposit('a|"',today),two=deposit('b',today);
 const m={providers:[],accounts:[one,two],positions:[one,two].map(a=>({accountId:a.id,kind:'cash',quantityExact:'1000'}))};
 const before=structuredClone(m),hint=(day=today)=>nextMaturityReminder(m,readMaturityPreference(),day);
 const act=(account,action)=>saveMaturityPreference(m,0,JSON.stringify([account.id,today]),action,today);
 assert.equal(hint(),'');
 for(const bad of ['{','{"lead":"0","marks":{}}','{"lead":999,"marks":{}}']){
  data.set(MATURITY_REMINDER_KEY,bad);assert.equal(hint(),'');
 }
 saveMaturityPreference(m,0,null,null,today);assert.match(hint(),/Heute fällig/);
 act(one,'done');assert.match(hint(),/Festgeld \(2\)/);
 act(two,'later');assert.equal(hint(),'');
 assert.deepEqual(m,before);
 assert.doesNotMatch(data.get(MATURITY_REMINDER_KEY),/1000|Festgeld/);
 m.accounts.reverse();one.name='Anderer Name';
 assert.doesNotMatch(hint('2028-03-01'),/Anderer Name/);
 assert.match(hint('2028-03-01'),/verstrichen/);
 act(two,'reset');assert.match(hint(),/Heute fällig/);
 act(two,'done');assert.equal(hint(),'');
 one.cashTerms.maturityDate='2028-03-01';
 assert.equal(hint(),'');assert.match(hint('2028-03-01'),/Anderer Name/);
 saveMaturityPreference(m,null);assert.equal(data.size,0);assert.equal(hint('2028-03-01'),'');
});
