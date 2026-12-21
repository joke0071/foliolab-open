import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCashTermsOverview,cashTermsAccountHint,renderMaturityDates} from '../src/cash-terms-ui.js';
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
