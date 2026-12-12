import {annualOverviewMarkup} from '../src/booking-insights-ui.js';
import test from 'node:test';import assert from 'node:assert/strict';import {annualFixture} from './annual-overview-fixture.mjs';import {bookedAnnualOverview} from '../src/booking-insights.js';import {safeImport,backup} from '../src/model.js';import {executeTransaction} from '../src/transactions.js';
test('journal trade charges and separate costs counted once, not from both booking and posting',()=>{const {model}=annualFixture(),before=JSON.stringify(model),r=bookedAnnualOverview(model);assert.deepEqual(r.totals,{dividend:'20',interest:'10',fee:'9',tax:'6'});assert.equal(r.netExactEUR,'15');assert.equal(r.unavailable,0);assert.equal(r.records.length,7);assert.equal(JSON.stringify(model),before);});
test('year boundary/account filters isolate custody charges and cash income',()=>{const {model,custody,cash}=annualFixture();assert.deepEqual(bookedAnnualOverview(model).years,['2026','2025']);assert.equal(bookedAnnualOverview(model,{year:'2025',accountId:custody.id}).netExactEUR,'-7');assert.equal(bookedAnnualOverview(model,{year:'2026',accountId:cash.id}).netExactEUR,'23');assert.equal(bookedAnnualOverview(model,{year:'2026'}).netExactEUR,'22');assert.equal(bookedAnnualOverview(model,{year:'2024'}).records.length,0);});
test('multiple views of the identical journal do not duplicate a posted income',()=>{const {model}=annualFixture();model.bookings.push({...model.bookings.find(b=>b.id==='div'),id:'second-view'});const r=bookedAnnualOverview(model);assert.equal(r.totals.dividend,'20');assert.equal(r.records.find(r=>r.kind==='dividend').bookingIds.length,2);});
test('separate fee with same date and amount is not deduplicated on guesses',()=>{const {model,money}=annualFixture();executeTransaction(model,{id:'independent-fee',type:'fee',positionId:money.id,date:'2026-01-04',quantity:1});assert.equal(bookedAnnualOverview(model,{year:'2026'}).totals.fee,'5');});
test('unknown historical costs/EUR amounts remain explicit gaps, not zero',()=>{const {model,etf,money}=annualFixture();executeTransaction(model,{id:'unknown',type:'buy',date:'2026-01-05',positionId:etf.id,cashPositionId:money.id,quantity:1,unitPrice:100});const b=model.bookings.find(b=>b.id==='unknown');b.feeEUR=null;b.taxEUR=null;b.costsVerified=false;model.bookings.push({id:'legacy-income',type:'interest',date:'2026-01-01',positionId:money.id,quantity:2,amountEUR:null});const r=bookedAnnualOverview(model);assert.equal(r.unavailable,3);assert.equal(r.totals.interest,'10');assert.equal(r.records.filter(x=>x.amountExactEUR===null).length,3);});
test('unknown account is visible separately and never assigned to another provider',()=>{const {model}=annualFixture();const b=model.bookings.find(b=>b.id==='income');b.accountId='unproven';const r=bookedAnnualOverview(model,{accountId:'__unknown'});assert.equal(r.records.length,1);assert.equal(r.records[0].kind,'interest');});
test('journal date is shown with discrepancy; legacy amounts keep clear origin',()=>{const {model,money}=annualFixture();model.bookings.find(b=>b.id==='div').date='2025-12-30';model.bookings.push({id:'old-fee',type:'fee',date:'2024-12-31',positionId:money.id,amountExactEUR:'0.123456789123456789',quantity:1,notes:'Legacy'});const r=bookedAnnualOverview(model);assert.match(r.records.find(r=>r.kind==='dividend').note,/weicht/);assert.equal(bookedAnnualOverview(model,{year:'2024'}).totals.fee,'0.123456789123456789');assert.equal(r.records.find(r=>r.id==='booking:old-fee:fee').source,'booking');});
test('portable restore reproduces report and no settings/keys are read into report output',()=>{const {model}=annualFixture();model.settings.eodhdKey='SYNTHETIC_REPORT_SECRET';const expected=bookedAnnualOverview(model);assert.ok(!JSON.stringify(expected).includes('SYNTHETIC_REPORT_SECRET'));const restored=safeImport(JSON.parse(backup(model)));assert.deepEqual(bookedAnnualOverview(restored),expected);});
test('foreign-currency income uses historical EUR posting, never today\'s FX or price',async()=>{const {createAccount,createPosition}=await import('../src/model.js');const {model}=annualFixture();const providerId=model.providers[0].id,a=createAccount({providerId,name:'USD Savings',type:'savings',currency:'USD'},model);model.accounts.push(a);const p=createPosition({providerId,accountId:a.id,name:'USD Cash',kind:'cash',currency:'USD',quantity:0,price:1},model);model.positions.push(p);executeTransaction(model,{id:'usd-income',type:'interest',date:'2026-01-05',positionId:p.id,quantity:10,fxRate:'0.9'});p.fxRate=3;p.fxRateExact='3';p.price=10;p.priceExact='10';assert.equal(bookedAnnualOverview(model,{accountId:a.id}).totals.interest,'9');});
test('historical journal account survives a position move and missing legacy booking-account field',()=>{const {model,cash,custody,etf}=annualFixture();model.positions.find(p=>p.id===etf.id).accountId=cash.id;delete model.bookings.find(b=>b.id==='trade').accountId;assert.equal(bookedAnnualOverview(model,{year:'2025',accountId:custody.id}).netExactEUR,'-7');assert.equal(bookedAnnualOverview(model,{year:'2025',accountId:cash.id}).netExactEUR,'0');});


test('open EUR fees link only a unique, current journal booking',()=>{
 const {model,etf,money}=annualFixture();
 executeTransaction(model,{id:'unknown-fee',type:'buy',date:'2026-01-05',positionId:etf.id,cashPositionId:money.id,quantity:1,unitPrice:100});
 const booking=model.bookings.find(b=>b.id==='unknown-fee');
 booking.feeEUR=null;
 const before=JSON.stringify(model),markup=annualOverviewMarkup(model);
 const link=/href="\?page=bookings#booking-detail=unknown-fee"/;
 assert.match(markup,link);
 assert.doesNotMatch(markup,/#booking-detail=trade/);
 assert.equal(JSON.stringify(model),before);

 const stale=structuredClone(model);
 stale.bookings.find(b=>b.id===booking.id).date='2026-01-06';
 const ambiguous=structuredClone(model);
 ambiguous.bookings.push({...booking,id:'duplicate-journal-view'});
 const missing=structuredClone(model);
 missing.journalEntries=missing.journalEntries.filter(entry=>entry.id!==booking.journalEntryId);
 for(const [candidate,reason] of [
  [stale,/Buchungsreferenz stimmt mit dem aktuellen Journalbeleg nicht überein/],
  [ambiguous,/keiner Buchung eindeutig zugeordnet/],
  [missing,/Der Journalbeleg fehlt/],
 ]){
  const html=annualOverviewMarkup(candidate);
  assert.doesNotMatch(html,/data-linked-detail/);
  assert.match(html,reason);
 }
});
