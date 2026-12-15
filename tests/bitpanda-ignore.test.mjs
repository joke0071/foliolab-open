import assert from 'node:assert/strict';
import test from 'node:test';
import {sourceUnmodified} from '../src/import-identity.js';
import {parseBitpandaCSV} from '../src/bitpanda-preview.js';
import {bitpandaCSV} from './bitpanda-fixture.mjs';
import {fixture} from './bitpanda-import-fixture.mjs';
import {bitpandaCreditWallet} from './p0-multi-csv-fixture.mjs';
import {prepareBitpandaSourcePlan,previewBitpandaImport} from '../src/bitpanda-import.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {backup,safeImport} from '../src/model.js';
import {replayJournalQuantities} from '../src/transactions.js';

const trade=(id,ms,kind='buy',extra={})=>({
 'Transaction ID':id,Timestamp:new Date(Date.UTC(2001,0,1)+ms).toISOString(),
 'Transaction Type':kind,'In/Out':kind==='sell'?'incoming':'outgoing',
 Asset:'ETH','Product ID':'SYN-ETH','Amount Asset':'1','Amount Fiat':'42',
 Fee:'0','Fee asset':'EUR',...extra
});
const series=(prefix,count,start,kind,step=50)=>Array.from({length:count},(_,i)=>trade(prefix+i,start+i*step,kind));
const doc=rows=>inspectCSVBytes(new TextEncoder().encode(bitpandaCSV(rows)),{name:'synthetic.csv'});
const classify=rows=>Object.fromEntries(prepareBitpandaSourcePlan([bitpandaCSV(rows)]).groups
 .map(row=>[row.values['Transaction ID'],row.ignoreReason??null]));

test('series use separate inclusive windows by trade type, independent of source order',()=>{
 const burst=[...series('buy',25,0,'buy'),...series('sell',25,10000,'sell'),...series('eight',8,20000,'sell')];
 const rows=[...burst,trade('eth',10000,'buy',{'Amount Fiat':'37'}),
  ...series('edge',5,30000,'buy',500),...series('chain',6,40000,'sell',501),
  ...series('mixedbuy',3,50000,'buy'),...series('mixedsell',3,50000,'sell'),
  ...series('tail',5,60000,'buy',500),trade('tail-out',62501),
  ...series('overlap-sell',5,70000,'sell',500),
  trade('overlap-buy-small',70000,'buy',{'Amount Fiat':'0.04'}),
  trade('overlap-buy-edge',71000,'buy',{'Amount Fiat':'0.10'}),
  trade('overlap-buy-regular',72000,'buy',{'Amount Fiat':'38.70'})];
 const result=classify(rows);
 assert.deepEqual(result,classify(rows.slice().reverse()));
 for(const row of burst)assert.equal(result[row['Transaction ID']],'series');
 for(const i of [0,1,2,3,4]){
  assert.equal(result['edge'+i],'series');
  assert.equal(result['overlap-sell'+i],'series');
 }
 assert.deepEqual([result['overlap-buy-small'],result['overlap-buy-edge'],result['overlap-buy-regular']],
  ['small','small',null]);
 for(const id of ['eth','chain0','chain5','mixedbuy1','mixedsell1','tail-out'])assert.equal(result[id],null);
 assert.equal(result.tail4,'series');
});

test('five distinct trades across coins count once per ID, without absorbing a reward or the other direction',()=>{
 const coins=['ETH','BTC','ADA','DOT','SOL'].map((asset,i)=>trade('coin'+i,i*500,'buy',{Asset:asset,'Product ID':'SYN-'+asset}));
 const control=[...coins.slice(0,4),coins[0],trade('sale',500,'sell'),trade('stake',1000,'reward',{'In/Out':'incoming'})];
 assert.ok(Object.values(classify(control)).every(reason=>reason===null));
 const result=classify([...control,coins[4]]);
 assert.deepEqual([result.stake,result.sale],[null,null]);
 for(const row of coins)assert.equal(result[row['Transaction ID']],'series');
});

test('only EUR cryptocurrency buys and sells use the inclusive amount rule',()=>{
 const rows=[
  trade('cent',0,'buy',{'Amount Fiat':'0.01'}),trade('edge',0,'sell',{'Amount Fiat':'0.10'}),
  trade('above',0,'buy',{'Amount Fiat':'0.100000000000000001'}),
  trade('usd',0,'buy',{'Amount Fiat':'0.01',Fiat:'USD'}),
  trade('fiat',0,'buy',{'Amount Fiat':'0.01','Asset class':'Fiat'}),
  ...['reward','transfer','deposit','withdrawal','swap'].map(type=>trade(type,0,type,{'Amount Fiat':'0.01'}))
 ];
 assert.deepEqual(Object.entries(classify(rows)).filter(([,reason])=>reason),[['cent','small'],['edge','small']]);
});

test('the picker archives ignored rows, imports the independent ETH trade and reward, and preserves short reimports',()=>{
 const model=bitpandaCreditWallet();
 model.positions[0].quantity=100;model.positions[0].quantityExact='100';
 const ignored=series('series',8,1000,'sell');
 const regular=trade('eth',1000,'buy',{'Amount Fiat':'37'});
 const reward=trade('reward',5000,'reward',{'In/Out':'incoming','Amount Fiat':'0.01','Amount Asset':'0.02'});
 const plan=rows=>planBookingFileSelection(model,[doc(rows)],{});
 const {draft,count,findings}=plan([...ignored,regular,reward]);
 assert.equal(count,2);
 assert.equal(findings.filter(f=>f.ignored).length,8);
 assert.equal(draft.positions.find(p=>p.kind==='cash').quantityExact,'63');
 const eth=draft.positions.find(p=>p.symbol==='ETH');
 assert.equal(eth.quantityExact,'1.02');
 assert.equal(replayJournalQuantities(draft,{includeCosts:true}).costs.get(eth.id).lots[0].costBasisExact,'37');
 const restored=safeImport(JSON.parse(backup(draft)));
 assert.deepEqual(restored.csvSourceState.bitpandaIgnored.map(r=>r.values['Transaction ID']).sort(),ignored.map(r=>r['Transaction ID']).sort());
 for(const rows of [[ignored[0]],[...ignored,regular,reward]]){
  const again=planBookingFileSelection(restored,[doc(rows)],{});
  assert.equal(again.draft,restored);
  assert.equal(again.count,0);
 }
 const changed=planBookingFileSelection(restored,[doc([{...ignored[0],'Amount Asset':'2'}])],{});
 assert.match(changed.findings[0].reason,/widersprüchliche/);
 assert.equal(changed.draft,restored);
});

test('mixed burst and dust retain each source field while leaving ordinary buys and rewards identical',()=>{
 const model=bitpandaCreditWallet();
 model.positions[0].quantity=100;model.positions[0].quantityExact='100';
 const burst=['ETH','BTC','DOT','ADA','SOL'].map((Asset,i)=>trade('asset'+i,i*500,'sell',{Asset,'Product ID':'SYN-'+Asset}));
 const ignored=[...burst,trade('dust',750,'buy',{'Amount Fiat':'0.10'})];
 const ordinary=[trade('normal',250),trade('reward',800,'reward',{'In/Out':'incoming','Amount Fiat':'0.02','Amount Asset':'0.07'})];
 const replay=rows=>safeImport(JSON.parse(backup(planBookingFileSelection(model,[doc(rows)],{}).draft)));
 const control=replay(ordinary),mixed=replay([...ignored,...ordinary].reverse());
 const archived=mixed.csvSourceState.bitpandaIgnored;
 assert.equal(archived.length,6);
 for(const {values} of parseBitpandaCSV(bitpandaCSV(ignored)).rows){
  const entry=archived.find(r=>r.values['Transaction ID']===values['Transaction ID']);
  assert.deepEqual(entry.values,values);
  assert.equal(entry.reason,values['Transaction ID']==='dust'?'small':'series');
 }
 assert.equal(control.bookings.length,2);
 // Independent imports have different recording times and posting UUIDs.
 // Verify both ownership snapshots against their own journals before comparing economics.
 const economics=m=>{
  assert.ok(m.bookings.every(b=>sourceUnmodified(m,b)));
  return {
   bookings:m.bookings.map(({importSource:{ownedSnapshot,...source},...booking})=>({...booking,source})),
   journal:m.journalEntries.map(({recordedAt,postings,...entry})=>({...entry,postings:postings.map(({id,...p})=>p)}))
  };
 };
 assert.deepEqual(economics(mixed),economics(control));
 const costs=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
 assert.deepEqual(costs(mixed),costs(control));
});

test('ignored EUR flows stay out of the regular end balance check',()=>{
 const ordinary=trade('regular',10000,'buy',{'Amount Fiat':'37','Amount Asset':'3'});
 const csv=bitpandaCSV([ordinary,trade('cent',0,'buy',{'Amount Fiat':'0.01'})]);
 const {m,assignments,options}=fixture(bitpandaCSV([ordinary]));
 const preview=closing=>previewBitpandaImport(m,[csv],assignments,{...options,expectedClosing:{bp0:'3',bp1:closing}});
 assert.equal(preview('163').issues.length,0);
 assert.match(preview('162.99').issues[0].message,/Endbestand/);
});

test('a later series does not change an already booked trade',()=>{
 const model=bitpandaCreditWallet();
 const deposit=trade('cash',0,'deposit',{'In/Out':'incoming','Asset class':'Fiat',Asset:'EUR',
  'Amount Fiat':'100','Amount Asset':'100','Product ID':'-'});
 const buys=series('series',5,1000,'buy');
 const stored=planBookingFileSelection(model,[doc([deposit,buys[0]])],{}).draft;
 assert.equal(stored.bookings.length,2);
 const result=planBookingFileSelection(stored,[doc(buys)],{});
 assert.equal(result.count,0);
 assert.deepEqual(result.draft.bookings,stored.bookings);
 assert.deepEqual(result.draft.journalEntries,stored.journalEntries);
 assert.deepEqual(result.draft.positions,stored.positions);
 assert.equal(result.draft.csvSourceState.bitpandaIgnored.length,4);
 assert.match(result.findings.find(f=>/Vorhandene Buchung/.test(f.reason)).reason,/Ausgeklammert/);
});

test('an excluded trade cannot mask a changed source behind a booked reward or purchase after restore',()=>{
 const model=bitpandaCreditWallet();
 const deposit=trade('fund',0,'deposit',{'In/Out':'incoming','Asset class':'Fiat',Asset:'EUR',
  'Amount Fiat':'100','Amount Asset':'100','Product ID':'-'});
 const purchase=trade('ordinary',1000);
 const reward=trade('earned',8000,'reward',{'In/Out':'incoming','Amount Asset':'0.02','Amount Fiat':'0.01'});
 const original=planBookingFileSelection(model,[doc([deposit,purchase,reward])],{}).draft;
 assert.equal(original.bookings.length,3);
 const restored=safeImport(JSON.parse(backup(original))),before=structuredClone(restored);
 for(const rows of [
  [trade('earned',8000,'buy',{'Amount Fiat':'0.01'})],
  [{...purchase,'Amount Fiat':'0.10'}],
  [{...purchase,'Amount Asset':'2'},...series('other',4,1000,'buy')]
 ]){
  const result=planBookingFileSelection(restored,[doc(rows)],{});
  assert.equal(result.count,0);
  assert.ok(result.findings.some(f=>!f.ignored&&/widersprüchlich/.test(f.reason)),JSON.stringify(result.findings));
  assert.deepEqual(result.draft.bookings,before.bookings);
  assert.deepEqual(result.draft.journalEntries,before.journalEntries);
  assert.equal(JSON.stringify(restored),JSON.stringify(before));
 }
});
