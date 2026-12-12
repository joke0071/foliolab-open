import test from 'node:test';
import assert from 'node:assert/strict';
import {auditKrakenPredecessors} from '../tools/lab/kraken-predecessor-audit.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

const spot='spot / main',earn='earn / liquid';
const start='2021-01-01T00:00:00+01:00',through='2021-01-02T23:59:59Z';
const early='2021-01-02 10:00:00',next='2021-01-02 10:00:01';
const options={start,through};
const pool=(asset,wallet=spot)=>({asset,wallet,subclass:asset==='EUR'?'fiat':'crypto'});
const opening=(asset,quantityExact,wallet=spot)=>({...pool(asset,wallet),at:start,quantityExact});
function row(id,asset,assignment){
 return {...pool(asset),txid:id+'-'+asset+'-A',refid:id,time:early,feecurrency:asset,fee:'0',...assignment};
}
function credit(id,asset,amount,balance,other={}){
 return row(id,asset,{type:'deposit',subtype:'',amount,balance,...other});
}
function pair(id,asset,quantity,out,into,{time=next,from=spot}={}){
 const to=from===spot?earn:spot;
 return [
  row(id,asset,{time,wallet:from,type:'earn',subtype:'autoallocate',amount:'-'+quantity,balance:out}),
  row(id,asset,{time,txid:id+'-'+asset+'-B',wallet:to,type:'earn',subtype:'autoallocate',amount:quantity,balance:into}),
 ];
}
const take=(rows,overrides)=>auditKrakenPredecessors([krakenCSV(rows)],{...options,...overrides});
const group=(report,id)=>report.groups.find(g=>g.reference===id);
const holdings=report=>Object.fromEntries(report.positions.map(({scope:[asset,wallet],quantityExact})=>[asset+' '+wallet,quantityExact]));

test('the cutoff excludes old rows and a native credit connects locally to a complete transfer without creating a start',()=>{
 const old=credit('SYN-OLD','BTC','9','9',{time:'2015-11-12 00:00:00'});
 const current=credit('SYN-CREDIT','BTC','1.25','3.24',{fee:'0.01'});
 const legs=pair('SYN-PAIR','BTC','0.5','2.74','0.5');
 const rows=[old,current,...legs];
 const unproved=take(rows);
 assert.equal(unproved.groups.some(g=>g.reference==='SYN-OLD'),false);
 assert.equal(group(unproved,'SYN-CREDIT').members[0].assignedRole,'spot-credit-open-counterparty');
 assert.equal(group(unproved,'SYN-CREDIT').reason,'opening-unproved');
 assert.equal(group(unproved,'SYN-PAIR').reason,'dependent-predecessor');
 assert.deepEqual(unproved.localLinks.map(({from,to,balanceExact})=>[from.reference,to.reference,balanceExact]),
  [['SYN-CREDIT','SYN-PAIR','3.24']]);
 assert.deepEqual(unproved.positions,[]);

 const proved=take(rows,{openings:[opening('BTC','2'),opening('BTC','0',earn)]});
 assert.deepEqual(holdings(proved),{'BTC spot / main':'2.74','BTC earn / liquid':'0.5'});
 assert.deepEqual(proved.quantityOrder,[group(proved,'SYN-CREDIT').id,group(proved,'SYN-PAIR').id]);
 assert.equal(proved.basis,'unproven');
 assert.equal(proved.valuation,'unproven');
 assert.equal(proved.journalBookings,0);
 assert.equal(proved.externalCashFlowExact,'0');
});

test('unavailable Spot funds are distinct from Hold observations and an independent stream advances',()=>{
 const rows=[
  credit('SYN-HOLD','EUR','20','20',{wallet:'synthetic / hold'}),
  ...pair('SYN-SPOT','EUR','7','1','7'),
  credit('SYN-SOL','SOL','0.5','0.5',{time:next}),
 ];
 const report=take(rows,{openings:[
  opening('EUR','3'),opening('EUR','0',earn),opening('EUR','0','synthetic / hold'),opening('SOL','0'),
 ]});
 assert.equal(group(report,'SYN-HOLD').reason,'deposit-role-unproved');
 assert.equal(group(report,'SYN-SPOT').reason,'spot-coverage-insufficient');
 assert.equal(group(report,'SYN-SOL').status,'quantity-proved');
 assert.deepEqual(holdings(report),{
  'EUR spot / main':'3','EUR earn / liquid':'0','EUR synthetic / hold':'0','SOL spot / main':'0.5',
 });
 assert.equal(report.journalBookings,0);
});

test('complete Spot trade semantics preserve a documentary FEE credit and a real separate fee without projecting the trade',()=>{
 const trade={type:'trade',subtype:'tradespot'};
 const decrease=row('SYN-TRADE','EUR',{...trade,amount:'-9',balance:'1'});
 const asset=row('SYN-TRADE','ETH',{...trade,amount:'1.5',balance:'1.5'});
 const fee=row('SYN-TRADE','BTC',{...trade,amount:'0.0',fee:'0.002',balance:'0.098'});
 const internal=row('SYN-TRADE','FEE',{...trade,subclass:'internal',amount:'-1',balance:'3'});
 const known={openings:[opening('EUR','10'),opening('ETH','0'),opening('BTC','0.1')]};
 const report=take([fee,asset,decrease,internal],known);
 const tradeFacts=group(report,'SYN-TRADE');
 assert.equal(tradeFacts.sourceComplete,true);
 assert.equal(tradeFacts.reason,'trade-outside-quantity-pass');
 assert.equal(tradeFacts.creditCoverage,'observations-only');
 assert.deepEqual(new Set(tradeFacts.members.map(({assignedRole,deltaExact})=>assignedRole+':'+deltaExact)),
  new Set(['principal:-9','principal:1.5','fee-debit:-0.002','fee-credit:-1']));
 assert.deepEqual(holdings(report),{'EUR spot / main':'10','ETH spot / main':'0','BTC spot / main':'0.1'});
 assert.equal(group(take([fee,decrease,internal],known),'SYN-TRADE').reason,'trade-counterpart-unproved');
 const conflicting={...asset,balance:'2'};
 assert.equal(group(take([fee,asset,decrease,internal,conflicting],known),'SYN-TRADE').reason,'identity-unproved');
 const inline={...decrease,fee:'0.002',feecurrency:'BTC'};
 assert.equal(group(take([inline,asset,internal],known),'SYN-TRADE').reason,'fee-unproved');
});

test('a native FEE claim requires one exact same-reference debit and stays documentary',()=>{
 const trade={type:'trade',subtype:'tradespot'};
 const debit=row('SYN-CREDIT-TRADE','EUR',{...trade,amount:'-9',balance:'1',fee:'0.03',feecurrency:'FEE'});
 const incoming=row('SYN-CREDIT-TRADE','ETH',{...trade,amount:'1.5',balance:'1.5'});
 const feeCredit=row('SYN-CREDIT-TRADE','FEE',{...trade,subclass:'internal',amount:'0',fee:'0.03',balance:'1.97'});
 const known={openings:[opening('EUR','10'),opening('ETH','0')]};
 const report=take([feeCredit,debit,incoming],known);
 const facts=group(report,'SYN-CREDIT-TRADE');
 const use=facts.members.find(row=>row.assignedRole==='fee-credit');
 const charge=facts.members.find(row=>row.values.asset==='EUR');
 assert.equal(facts.sourceComplete,true);
 assert.equal(facts.reason,'trade-outside-quantity-pass');
 assert.deepEqual(facts.creditUsage,[{creditIdentity:use.identity,claimIdentity:charge.identity,creditQuantityExact:'0.03'}]);
 assert.deepEqual([charge.deltaExact,use.beforeExact,use.deltaExact,use.balanceExact],['-9','2','-0.03','1.97']);
 assert.deepEqual(holdings(report),{'EUR spot / main':'10','ETH spot / main':'0'});
 assert.equal(report.journalBookings,0);
 assert.equal(report.basis,'unproven');
 for(const [rows,reason] of [
  [[debit,incoming],'fee-unproved'],
  [[debit,incoming,feeCredit,{...feeCredit,txid:'SYN-COMPETING'}],'fee-unproved'],
  [[debit,incoming,{...feeCredit,time:next}],'reference-time-unproved'],
  [[{...debit,feecurrency:'USD'},incoming,feeCredit],'fee-unproved'],
  [[debit,incoming,{...feeCredit,fee:'0.04'}],'fee-unproved'],
  [[debit,incoming,{...feeCredit,wallet:earn}],'fee-unproved'],
  [[debit,incoming,{...feeCredit,amount:'-0.01',fee:'0.02'}],'fee-unproved'],
  [[debit,incoming,{...feeCredit,balance:'-0.03'}],'fee-unproved'],
 ]){
  const bad=group(take(rows,known),'SYN-CREDIT-TRADE');
  assert.equal(bad.sourceComplete,false);
  assert.equal(bad.reason,reason);
  assert.deepEqual(bad.creditUsage,[]);
 }
 const ownDebit=group(take([{...debit,fee:'0'},incoming,feeCredit],known),'SYN-CREDIT-TRADE');
 assert.equal(ownDebit.sourceComplete,true);
 assert.equal(ownDebit.creditUsage[0].claimIdentity,null);
});

test('multiple exact same-second paths stay open even though an unrelated credit has a proved start',()=>{
 const rows=[
  ...pair('SYN-A','BTC','1','4','1'),...pair('SYN-A-BACK','BTC','1','0','5',{from:earn}),
  ...pair('SYN-B','BTC','2','3','2'),...pair('SYN-B-BACK','BTC','2','0','5',{from:earn}),
  credit('SYN-ISOLATED','ETH','0.125','0.125',{time:next}),
 ];
 const report=take([...rows].reverse(),{openings:[opening('BTC','5'),opening('BTC','0',earn),opening('ETH','0')]});
 assert.ok(report.groups.filter(g=>g.reference!=='SYN-ISOLATED').every(g=>g.reason==='ambiguous-order'));
 assert.deepEqual(report.localLinks,[]);
 assert.deepEqual(report.quantityOrder,[group(report,'SYN-ISOLATED').id]);
});

test('a later independent Spot control checks quantities backwards while Earn and basis stay unproved',()=>{
 const current=credit('SYN-CREDIT','BTC','1.25','3.24',{fee:'0.01'});
 const legs=pair('SYN-PAIR','BTC','0.5','2.74','0.5');
 const check={...pool('BTC'),at:'2021-01-02T12:00:00Z',quantityExact:'2.74'};
 const report=take([current,...legs],{checkpoints:[check,{...check,quantityExact:'2.75'},{...check,asset:'SOL'}]});
 assert.deepEqual(report.checks.map(c=>[c.status,c.coverage,c.impliedBeforeFirstExact]),[
  ['source-path-matches','quantity-only','2'],['path-open','quantity-only',undefined],
  ['snapshot-only','quantity-only',undefined],
 ]);
 assert.deepEqual(report.positions,[]);
 assert.deepEqual(report.quantityOrder,[]);
 assert.equal(report.basis,'unproven');
 assert.equal(group(report,'SYN-CREDIT').reason,'opening-unproved');
 assert.equal(group(report,'SYN-PAIR').reason,'dependent-predecessor');
 assert.throws(()=>take(legs,{checkpoints:[{...check,wallet:earn}]}),/Spot-Bestand/);
});

test('a missing Spot leg interrupts local links, forward coverage and reverse evidence',()=>{
 const first=credit('SYN-IN','BTC','3','3');
 const [,orphan]=pair('SYN-GAP','BTC','1','2','1');
 const later=credit('SYN-LATER','BTC','1','4',{time:'2021-01-02 10:00:02'});
 const report=take([later,orphan,first],{openings:[opening('BTC','0'),opening('BTC','0',earn)],
  checkpoints:[{...pool('BTC'),at:through,quantityExact:'4'}]});
 assert.equal(group(report,'SYN-LATER').reason,'dependent-predecessor');
 assert.deepEqual(holdings(report),{'BTC spot / main':'3','BTC earn / liquid':'0'});
 assert.deepEqual(report.localLinks,[]);
 assert.equal(report.checks[0].status,'path-open');
});

test('third-asset deposit fees, incomplete quantities and missing checkpoint scope stay unresolved',()=>{
 const invalid=credit('SYN-THIRD','BTC','2','2',{fee:'0.2',feecurrency:'USD'});
 const partial=credit('SYN-PARTIAL','ETH','','1');
 const report=take([invalid,partial],{openings:[opening('BTC','0'),opening('ETH','0')]});
 assert.equal(group(report,'SYN-THIRD').reason,'fee-unproved');
 assert.equal(group(report,'SYN-PARTIAL').sourceComplete,false);
 assert.deepEqual(report.quantityOrder,[]);
 assert.throws(()=>take([partial],{checkpoints:[{wallet:spot,at:through,quantityExact:'1'}]}),/Spot-Bestand/);
});

test('ambiguous same-second round trips cannot prove an earlier Spot quantity',()=>{
 const rows=['1','2'].flatMap(q=>[
  ...pair('SYN-OUT-'+q,'BTC',q,String(5-Number(q)),q),
  ...pair('SYN-BACK-'+q,'BTC',q,'0','5',{from:earn}),
 ]);
 const check={...pool('BTC'),at:through,quantityExact:'5'};
 for(const input of [rows,[...rows].reverse()]){
  const report=take(input,{checkpoints:[check]});
  assert.equal(report.checks[0].status,'path-open');
  assert.deepEqual(report.positions,[]);
 }
});

test('overlapping files count a native fee once and a changed ledger reference interrupts both directions',()=>{
 const first=credit('SYN-NET','BTC','1','0.999999999999999999',{fee:'0.000000000000000001'});
 const legs=pair('SYN-NEXT','BTC','0.5','0.499999999999999999','0.5');
 const inputs=[krakenCSV([first,...legs]),krakenCSV([...legs,first].reverse())];
 const config={...options,openings:[opening('BTC','0'),opening('BTC','0',earn)],
  checkpoints:[{...pool('BTC'),at:through,quantityExact:'0.499999999999999999'}]};
 const before=structuredClone(config);
 const report=auditKrakenPredecessors(inputs,config);
 assert.deepEqual(holdings(report),{'BTC spot / main':'0.499999999999999999','BTC earn / liquid':'0.5'});
 assert.equal(report.checks[0].impliedBeforeFirstExact,'0');
 assert.equal(group(report,'SYN-NET').members[0].occurrences.length,2);
 const conflict=auditKrakenPredecessors([...inputs,krakenCSV([{...first,refid:'SYN-OTHER'}])],config);
 for(const ref of ['SYN-NET','SYN-OTHER'])assert.equal(group(conflict,ref).reason,'identity-unproved');
 assert.equal(group(conflict,'SYN-NEXT').reason,'dependent-predecessor');
 assert.equal(conflict.checks[0].status,'path-open');
 assert.deepEqual(conflict.quantityOrder,[]);
 assert.deepEqual(config,before);
});
