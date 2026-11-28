import test from 'node:test';
import assert from 'node:assert/strict';
import {externalBookingTotals,periodGain} from '../src/tab-summaries.js';

test('gain excludes deposits and uses their timing for the percentage series',()=>{
 const snapshots=[{date:'2026-01-01',total:100,valuationStatus:'manual'},{date:'2026-01-11',total:170,valuationStatus:'manual'}];
 const model={snapshots,performanceFlowTrackingSince:snapshots[0].date,bookings:[],journalEntries:[],externalCashFlows:[{id:'in',date:'2026-01-06',amountEUR:50}]};
 const {gain,rate,points}=periodGain(model,snapshots,'observed');
 assert.equal(gain,20);assert.equal(rate,20/125);assert.deepEqual(points.map(p=>p.total),[0,16]);
 assert.equal(periodGain(model,snapshots,'partial').gain,null);
 assert.equal(periodGain({...model,performanceFlowTrackingSince:null},snapshots,'observed').gain,null);
 assert.equal(periodGain(model,[snapshots[0]],'observed').gain,null);
});
test('booking totals exclude matched transfers and preserve unknown external amounts',()=>{
 const rows=[{id:'d',type:'deposit'},{id:'t',type:'withdraw',transferMatch:{}},{id:'w',type:'withdraw'}];
 assert.deepEqual(externalBookingTotals(rows,[{id:'d',amountEUR:50},{id:'w',amountEUR:-10}]),{deposit:50,withdraw:10});
 assert.deepEqual(externalBookingTotals(rows,[{id:'d',amountEUR:0}]),{deposit:0,withdraw:null});
});
