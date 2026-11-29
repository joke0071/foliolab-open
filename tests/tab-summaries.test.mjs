import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingActivity,externalBookingTotals,periodGain} from '../src/tab-summaries.js';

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

test('booking activity counts days across months, excluding future entries',()=>{
 const rows=['2027-01-03','2026-12-28','2026-12-28','2026-12-27','2027-01-02'].map(date=>({date}));
 const activity=bookingActivity(rows,'2027-01-02');
 assert.equal(activity.daily,true);
 assert.deepEqual(activity.bins.map(bin=>bin.count),[2,0,0,0,0,1,0]);
 assert.equal(activity.total,3);
});
test('quiet weeks show four Monday-based buckets across the DST change',()=>{
 const rows=['2026-10-04','2026-10-05','2026-10-25'].map(date=>({date}));
 const activity=bookingActivity(rows,'2026-11-01');
 assert.equal(activity.daily,false);
 assert.deepEqual(activity.bins.map(bin=>bin.label),['05.10.','12.10.','19.10.','26.10.']);
 assert.deepEqual(activity.bins.map(bin=>bin.count),[1,0,1,0]);
 assert.equal(bookingActivity(rows,'2026-12-01').total,0);
});
