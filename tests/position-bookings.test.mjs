import test from 'node:test';
import assert from 'node:assert/strict';
import {linkedObjectBookings,positionBookingTimeline} from '../src/position-bookings.js';
import {linkedObjectBookingMarkup} from '../src/booking-history-ui.js';
import {backup,safeImport} from '../src/model.js';
import {positionDetailMarkup} from '../src/position-detail-ui.js';
import {linkedRemovalFixture} from './linked-removal-fixture.mjs';

const p={id:'f1',name:'Flatex ETF',providerId:'f',accountId:'accountA',kind:'etf',isin:'IE00BK5BQT80',
 quantity:7,quantityExact:'7',price:100,priceExact:'100',currency:'EUR',costBasisEUR:null};
const other={...p,id:'f2',accountId:'accountB',name:'Anderes Depot'};
const model={providers:[{id:'f',name:'Flatex Österreich'}],
 accounts:[{id:'accountA',providerId:'f',name:'Depot A'},{id:'accountB',providerId:'f',name:'Depot B'}],
 positions:[p,other],settings:{},bookings:[
  {id:'a',positionId:'f1',date:'2026-10-20',type:'buy',quantityExact:'10',amountExactEUR:'1000',importFingerprint:'flatex:a'},
  {id:'b',positionId:'f1',date:'2026-10-22',type:'sell',quantityExact:'3',amountExactEUR:'320',importFingerprint:'flatex:b'},
  {id:'c',positionId:'f2',date:'2026-10-23',type:'buy',quantityExact:'100',amountExactEUR:'10000'},
  {id:'d',positionId:'cash',date:'2026-10-24',type:'dividend',quantityExact:'5',amountExactEUR:'5',notes:'Dividendenzahlung Flatex ETF'}
 ]};
test('timeline isolates custody position IDs and does not infer a dividend based on a label',()=>{
 const result=positionBookingTimeline(model,'f1');
 assert.equal(result.total,2);
 assert.deepEqual(result.events.map(e=>e.id),['b','a']);
 assert.equal(result.events[0].type,'sell');
 assert.equal(result.events[0].source,'csv');
 assert.equal(result.hasMore,false);
});
test('length limiting and missing positions do not expose other accounts',()=>{
 const limited=positionBookingTimeline(model,'f1',{limit:1});
 assert.equal(limited.hasMore,true);
 assert.equal(limited.events.length,1);
 assert.equal(positionBookingTimeline(model,'absent').total,0);
 assert.throws(()=>positionBookingTimeline(model,'f1',{limit:0}),/Limit/);
});
test('accessible details show only real position bookings without imaginary profits',()=>{
 const markup=positionDetailMarkup(p,model,{
  esc:x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  money:x=>'€'+x,quant:x=>String(x),valueEUR:x=>x.quantity*x.price
 });
 assert.match(markup,/Gebuchte Vorgänge \(2\)/);
 assert.match(markup,/22\.10\.2026 · Verkauf/);
 assert.match(markup,/20\.10\.2026 · Kauf/);
 assert.doesNotMatch(markup,/2026-10-23 · Kauf/);
 assert.doesNotMatch(markup,/Dividendenzahlung Flatex ETF/);
 assert.match(markup,/kein belegter Nettogewinn/);
});
test('linked bookings use explicit journal-backed positions, including cash and archive links',()=>{
 const data=linkedRemovalFixture();
 const buy=data.journalEntries.find(e=>e.id==='asset-buy');
 buy.evidenceIds=['a'.repeat(64)];
 data.bookingPresentation={archivedIds:['asset-buy']};
 const cash=linkedObjectBookings(data,'position','cash').rows;
 const bank=linkedObjectBookings(data,'account','bank-account').rows;
 assert.deepEqual(cash,bank);
 assert.deepEqual(cash.map(({booking})=>booking.id),['other-sale','asset-sale','other-buy-2','other-buy-1','asset-buy','cash-opening']);
 const link=cash.find(({booking})=>booking.id==='asset-buy');
 assert.deepEqual(link.links,[{name:'EUR Guthaben',role:'Verrechnungsposition'}]);
 assert.deepEqual(link.entry.evidenceIds,['a'.repeat(64)]);
 assert.equal(link.archived,true);
 assert.deepEqual(linkedObjectBookings(data,'position','defi-child').rows,[]);
 assert.deepEqual(linkedObjectBookings(data,'account','empty-account').rows,[]);
});
test('ambiguous and removed positions or transactions do not supply a linked booking',()=>{
 const data=linkedRemovalFixture(),ids=()=>linkedObjectBookings(data,'position','cash').rows.map(({booking})=>booking.id);
 data.bookings.push({...data.bookings.find(b=>b.id==='asset-buy'),id:'ambiguous-owner'});
 data.journalEntries.push(structuredClone(data.journalEntries.find(e=>e.id==='asset-sale')));
 data.bookings=data.bookings.filter(b=>b.id!=='other-buy-1');
 const buy=data.bookings.find(b=>b.id==='other-buy-2');
 buy.cashPositionId='empty';
 assert.deepEqual(ids(),['other-sale','cash-opening']);
 const cash=data.positions.find(p=>p.id==='cash');
 data.positions.push({...cash,accountId:'depot'});
 assert.equal(linkedObjectBookings(data,'position','cash'),null);
 assert.deepEqual(linkedObjectBookings(data,'account','bank-account').rows,[]);
 data.positions=data.positions.filter(p=>p.id!=='cash');
 assert.equal(linkedObjectBookings(data,'position','cash'),null);
});

test('saved account booking evidence opens only its unique journal target after restore',()=>{
 const data=linkedRemovalFixture();
 data.bookingPresentation={version:1,archivedIds:['asset-buy']};data.version=4;
 const restored=safeImport(JSON.parse(backup(data))),before=JSON.stringify(restored);
 const render=()=>linkedObjectBookings(restored,'account','bank-account').rows.map(linkedObjectBookingMarkup).join('');
 const html=render();
 assert.match(html,/href="\?page=bookings#booking-detail=asset-buy"/);
 assert.match(html,/Buchung im Journal ansehen/);
 assert.match(html,/Archiviert/);
 assert.equal(JSON.stringify(restored),before);
 restored.journalEntries.push(structuredClone(restored.journalEntries.find(e=>e.id==='asset-buy')));
 assert.doesNotMatch(render(),/booking-detail=asset-buy/);
 restored.bookings=restored.bookings.filter(b=>b.id!=='asset-sale');
 assert.doesNotMatch(render(),/booking-detail=asset-sale/);
});
