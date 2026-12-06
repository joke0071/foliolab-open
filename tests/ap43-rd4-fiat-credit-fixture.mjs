import assert from 'node:assert/strict';
import {credit,csv,purchase,independentReward} from './ap43-rd4-fixture.mjs';
import {portfolioExternalFlows} from '../src/performance.js';
import {replayJournalQuantities} from '../src/transactions.js';

export const reference='LAB-EUR-ORCHID';
export const amounts={gross:'173.8125',fee:'2.4375',net:'171.375'};
export const chargedCredit={...credit,'Transaction ID':reference,Timestamp:'2018-04-11T12:02:00Z',
 'Amount Fiat':amounts.gross,'Amount Asset':'0.25',Fee:amounts.fee,'Fee asset':'EUR'};
export const similarlyCharged={...chargedCredit,'Transaction ID':'LAB-EUR-FERN',Timestamp:'2018-04-15T12:02:00Z'};
export const supportedCredit={...credit,'Transaction ID':'LAB-EUR-MOSS',Timestamp:'2018-04-12T07:00:00Z','Amount Fiat':'21.125'};
export const nativeCredit={...independentReward,'Transaction ID':'LAB-DOT-PINE',Timestamp:'2018-04-12T15:00:00Z','Amount Asset':'0.312500000000000009'};
export const dependentBuy={...purchase,'Transaction ID':'LAB-ETH-ASH',Timestamp:'2018-04-13T17:15:00Z',
 'Amount Fiat':'165.25','Amount Asset':'0.875',Fee:'0.125'};
export const creditRows=[dependentBuy,similarlyCharged,nativeCredit,chargedCredit,supportedCredit];
export const creditCSV=csv(creditRows);

export function assertFiatCreditJournal(model){
 const cash=model.positions.find(position=>position.kind==='cash'&&position.currency==='EUR');
 const sourceGroup=model.bookings.find(booking=>booking.type==='fee').importSource.fileId;
 const members=model.bookings.filter(booking=>booking.importSource?.fileId===sourceGroup);
 assert.deepEqual(members.map(booking=>[booking.type,booking.quantityExact,booking.amountExactEUR,booking.external]).sort(),
  [['deposit',amounts.gross,amounts.gross,true],['fee',amounts.fee,amounts.fee,false]]);
 const entries=members.map(booking=>model.journalEntries.find(entry=>entry.id===booking.journalEntryId));
 const postings=entry=>entry.postings.map(posting=>[posting.role,posting.quantityDeltaExact,posting.amountBookEURExact]);
 assert.deepEqual(postings(entries.find(entry=>entry.type==='deposit')),
  [['cash',amounts.gross,amounts.gross],['external-clearing',null,'-'+amounts.gross]]);
 assert.deepEqual(postings(entries.find(entry=>entry.type==='fee')),
  [['cash','-'+amounts.fee,'-'+amounts.fee],['fee',null,amounts.fee]]);
 assert.equal(model.externalCashFlows.filter(flow=>members.some(booking=>flow.id===booking.id)).length,1);
 assert.equal(portfolioExternalFlows(model).filter(flow=>flow.id===members.find(booking=>booking.type==='deposit').id)[0].amountExactEUR,amounts.gross);
 assert.equal(cash.quantityExact,'192.5');
 assert.equal(model.bookings.some(booking=>booking.type==='buy'),false);
 const native=model.positions.find(position=>position.symbol==='DOT');
 const {costs,ok}=replayJournalQuantities(model,{includeCosts:true});
 assert.equal(ok,true);
 assert.deepEqual(costs.get(native.id).lots.map(lot=>[lot.quantityExact,lot.costBasisExact]),
  [['0.312500000000000009',null]]);
 assert.equal(model.bookings.find(booking=>booking.positionId===native.id).amountExactEUR,null);
}
