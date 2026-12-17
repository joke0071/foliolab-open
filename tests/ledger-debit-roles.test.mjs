import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {sourceUnmodified} from '../src/import-identity.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {xrpIn,xrpOut,xrpFailed,btcIn,btcOut,linkIn,linkOut,ethIn,gas,incoming,source,combined} from './ledger-debit-roles-fixture.mjs';

const plan=(files,base=blankModel(),choices={})=>planBookingFileSelection(base,rd6Documents(files),choices);
const restore=model=>safeImport(JSON.parse(backup(model)));
const qty=(m,symbol)=>m.positions.find(p=>p.symbol===symbol)?.quantityExact;
test('confirmed XRP gross, principal and fee are exact drops. Failed debits are never successful transfers',()=>{
 const files=[source([xrpIn,xrpOut,xrpFailed])];
 const p=plan(files),m=restore(p.draft);
 assert.equal(qty(m,'XRP'),'57.999977');
 assert.deepEqual(m.bookings.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in','70'],['deliver_out','12'],['fee','0.000023']]);
 assert.equal(plan(files,m).count,0);
 assert.ok(p.findings.some(f=>/XRP/.test(f.reason)));
 for(const bad of [{'Operation Fees':'0.0000001'},{'Operation Amount':'12.0000001'},{'Operation Amount':'0.000002'},{'Operation Hash':'bad'}]){
  const r=plan([source([xrpIn,{...xrpOut,...bad}])]);
  assert.equal(qty(r.draft,'XRP'),'70');assert.ok(r.findings.length);
 }
});
test('confirmed BTC debit survives a time-only exchange candidate without assigning destination, capital or performance',()=>{
 const files=[source([btcIn,btcOut]),incoming];
 const p=plan(files),m=restore(p.draft);
 assert.equal(p.transferProposals.length,1);
 assert.equal(p.linkedTransfers,0);
 assert.equal(qty(m,'BTC'),'1.997');
 assert.equal(m.bookings.filter(b=>b.type==='fee').length,1);
 assert.ok(m.bookings.every(b=>!b.transferGroupId&&!b.external&&b.importSource.sourceId==='ledger-live-csv-v1'));
 assert.deepEqual(m.externalCashFlows,[]);
 assert.ok(portfolioExternalFlows(m).every(f=>f.amountExactEUR===null));
 const retry=plan(files.toReversed(),m);
 assert.equal(retry.count,0);
 assert.equal(retry.transferProposals.length,1);
 const [choice]=retry.transferProposals;
 const linked=plan(files,m,{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
 assert.equal(linked.count,1);
 assert.equal(linked.linkedTransfers,1);
 assert.equal(plan(files,restore(linked.draft)).count,0);
});
test('one unique ETH gas leg belongs to an exact LINK principal. The token amount never absorbs gas',()=>{
 const rows=[linkIn,ethIn,linkOut,gas];
 for(const files of [[source(rows)],[source(rows.toReversed())],[source([linkIn,linkOut]),source([gas,ethIn])]]){
  const p=plan(files),m=restore(p.draft);
  assert.equal(qty(m,'LINK'),'16.6');assert.equal(qty(m,'ETH'),'1.998');
  assert.equal(m.bookings.filter(b=>b.type==='fee').length,1);
  assert.equal(m.bookings.find(b=>b.type==='deliver_out').quantityExact,'3.4');
  assert.ok(m.bookings.every(b=>sourceUnmodified(m,b)));
  assert.equal(plan(files,m).count,0);
  assert.equal(plan([source([gas])],m).count,0);
  assert.equal(plan([source([linkOut])],m).count,0);
 }
 for(const changed of [{'Account xpub':'other'},{'Operation Fees':'0.001'},{Status:'Failed'},{'Operation Date':ethIn['Operation Date']}]){
  const r=plan([source([linkIn,ethIn,linkOut,{...gas,...changed}])]);
  assert.equal(qty(r.draft,'LINK'),'20');assert.equal(qty(r.draft,'ETH'),'2');
  assert.ok(r.findings.length);
 }
});
test('mixed wallet rows remain balanced and repeatable with no added fiat flow',()=>{
 const files=combined(),p=plan(files),m=restore(p.draft);
 assert.deepEqual(['BTC','LINK','ETH','XRP'].map(x=>qty(m,x)),['1.997','16.6','1.998','57.999977']);
 assert.ok(ledgerQuantityAudit(m).ok);
 const before=backup(m),r=plan(files.toReversed(),m);
 assert.equal(r.count,0);assert.equal(backup(m),before);
});

import {bittr} from './p0-multi-csv-fixture.mjs';
test('a missing BTC debit can consume only already available FIFO units, never the later Bittr batch',()=>{
 const initial={...btcIn,'Operation Date':'2025-01-01T02:00:00.000Z'};
 const first={...btcOut,'Operation Date':'2025-01-02T02:00:00.000Z'};
 const receipt={...initial,'Operation Date':'2025-01-03T02:00:00.000Z','Operation Amount':'0.0248','Operation Hash':'a'.repeat(64)};
 const base=restore(plan([source([initial,receipt]),bittr]).draft);
 assert.ok(base.bookings.some(b=>b.transferGroupId));
 const before=backup(base);
 const files=[source([initial,first,receipt]),bittr];
 const p=plan(files,base);
 assert.equal(p.count,2);
 assert.equal(backup(base),before);
 assert.deepEqual(p.draft.journalEntries.slice(0,base.journalEntries.length),base.journalEntries);
 const saved=restore(p.draft),wallet=saved.positions.find(p=>p.quantityExact==='2.0218');
 assert.ok(wallet);
 assert.equal(plan(files.toReversed(),saved).count,0);
 assert.equal(plan([source([{...first,'Operation Amount':'3.01'}])],base).count,0);
 for(const guard of ['closure','manual','lot']){
  const changed=structuredClone(base);
  if(guard==='closure')changed.snapshots.push({date:'2025-01-02',byPosition:{[wallet.id]:3}});
  if(guard==='manual')changed.bookings.find(b=>b.positionId===wallet.id&&!b.transferGroupId).notes='Edited';
  if(guard==='lot')changed.positions.find(p=>p.id===wallet.id).costBasisExact='999';
  assert.equal(plan(files,changed).count,0);
 }
});
test('no second ETH charge from a partial pair, duplicate files or competing observations',()=>{
 const base=restore(plan([source([linkIn,ethIn,gas])]).draft);
 assert.equal(plan([source([linkOut,gas])],base).count,0);
 const pair=source([linkIn,ethIn,linkOut,gas]);
 const once=restore(plan([pair,pair]).draft);
 assert.deepEqual(once.bookings.filter(b=>b.type==='fee').map(b=>b.quantityExact),['0.002']);
 assert.equal(plan([source([{...gas,'Operation Fees':'0.003','Operation Amount':'0.003'},linkOut])],once).count,0);
 const uncovered=plan([source([linkIn,linkOut,gas])]);
 assert.equal(qty(uncovered.draft,'LINK'),'20');
 assert.ok(!uncovered.draft.bookings.some(b=>b.type==='fee'));
});

test('zero LINK metadata has no transfer effect and malformed native subunits cannot create a debit',()=>{
 const harmless={...linkOut,'Operation Amount':'0'};
 const zero=plan([source([linkIn,harmless])]);
 assert.equal(zero.count,1);assert.equal(qty(zero.draft,'LINK'),'20');
 assert.equal(zero.reports[0].audit.totals[0].info,1);
 const invalid=plan([source([btcIn,{...btcOut,'Operation Amount':'1.000000001'}])]);
 assert.equal(qty(invalid.draft,'BTC'),'3');
 assert.match(invalid.findings[0].reason,/Satoshis/);
});

import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {csvFile} from './p0-multi-csv-fixture.mjs';
test('time-only LINK receipt keeps the wallet debit and gas together while exchange ownership stays open',()=>{
 const file=csvFile('candidate.csv',krakenCSV([{time:'2008-03-02 03:00:00',type:'deposit',subtype:'',
  asset:'LINK',amount:'3.4',fee:'0',balance:'3.4',feecurrency:'LINK'}]));
 const files=[file,source([linkIn,ethIn,gas,linkOut])];
 const p=plan(files),saved=restore(p.draft);
 assert.equal(p.transferProposals.length,1);
 assert.equal(qty(saved,'LINK'),'16.6');
 assert.equal(qty(saved,'ETH'),'1.998');
 assert.equal(p.linkedTransfers,0);
 assert.deepEqual(saved.externalCashFlows,[]);
 const retry=plan(files.toReversed(),saved);
 assert.equal(retry.count,0);
 const [choice]=retry.transferProposals;
 const linked=plan(files,saved,{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
 assert.equal(linked.count,1);
 assert.equal(linked.linkedTransfers,1);
 assert.equal(linked.draft.bookings.filter(b=>b.type==='fee').length,1);
 assert.equal(plan(files,restore(linked.draft)).count,0);
});

test('gas ownership cannot move to another funded ETH scope and a renamed wallet remains the same source',()=>{
 const other={'Account xpub':'another-eth'};
 const wallet=[ethIn,linkIn,linkOut,gas,{...ethIn,...other,'Operation Hash':'9'.repeat(64)}];
 const saved=restore(plan([source(wallet)]).draft);
 assert.equal(plan([source([{...gas,...other}])],saved).count,0);
 const renamed=wallet.map(row=>({...row,'Account Name':'new name'}));
 assert.equal(plan([source(renamed)],saved).count,0);
 for(const delta of [{'Operation Fees':'0'},{'Operation Date':'2008-03-02T02:00:00.001Z'}]){
  const r=plan([source([{...linkOut,...delta},gas])],saved);
  assert.equal(r.count,0);
  assert.ok(r.findings.length);
 }
});

test('a zero token annotation cannot absorb a confirmed gas payment or become a transfer',()=>{
 const meta={...linkOut,'Operation Amount':'0'};
 const p=plan([source([ethIn,meta,gas])]);
 assert.equal(qty(p.draft,'ETH'),'1.998');
 assert.equal(qty(p.draft,'LINK'),undefined);
 assert.deepEqual(p.draft.bookings.map(b=>b.type).sort(),['deliver_in','fee']);
 assert.equal(plan([source([gas])],restore(p.draft)).count,0);
});

test('two authentic equal amounts retain distinct transaction hashes. One ambiguous token log needs a locator',()=>{
 const later={'Operation Hash':'9'.repeat(64)};
 const m=restore(plan([source([linkIn,ethIn,linkOut,gas,{...linkOut,...later},{...gas,...later}])]).draft);
 assert.equal(qty(m,'LINK'),'13.2');
 assert.equal(qty(m,'ETH'),'1.996');
 const conflict=plan([source([linkIn,ethIn,linkOut,linkOut,gas])]);
 assert.equal(qty(conflict.draft,'LINK'),'20');
 assert.equal(qty(conflict.draft,'ETH'),'2');
 assert.ok(conflict.findings.length);
});

test('independent LINK withdrawal and receipt preserve each balance without a guessed transfer or double inventory',()=>{
 const movement=(type,minute,amount,balance)=>({refid:'invented-'+type,time:'2008-03-02 00:'+minute+':00',
  type,subtype:'',asset:'LINK',amount,fee:'0',balance,feecurrency:'LINK'});
 const exchange=csvFile('source.csv',krakenCSV([movement('deposit','02','20','20'),movement('withdrawal','12','-20','0')]));
 const files=[exchange,source([linkIn,linkOut,ethIn,gas])];
 const p=plan(files);
 assert.equal(p.linkedTransfers,0);
 assert.equal(p.transferProposals.length,1);
 const m=restore(p.draft),before=backup(m);
 assert.deepEqual(m.positions.filter(p=>p.symbol==='LINK').map(p=>p.quantityExact).sort(),['0','16.6']);
 assert.equal(qty(m,'ETH'),'1.998');
 assert.deepEqual(m.externalCashFlows,[]);
 assert.ok(portfolioExternalFlows(m).every(f=>f.amountExactEUR===null));
 assert.ok(m.bookings.every(b=>!b.transferGroupId));
 const again=plan(files.toReversed(),m);
 assert.equal(again.count,0);assert.equal(again.draft,m);
 const [choice]=again.transferProposals;
 assert.ok(choice);
 const approved=plan(files,m,{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
 assert.equal(approved.linkedTransfers,1);
 assert.equal(approved.count,0);
 assert.equal(backup(m),before);
 const linked=restore(approved.draft);
 assert.equal(linked.bookings.filter(b=>b.transferGroupId).length,2);
 assert.equal(plan(files,linked).draft,linked);
 const twin={...linkIn,'Account xpub':'second','Operation Hash':'e'.repeat(64)};
 const ambiguous=plan([exchange,source([linkIn,twin])]);
 assert.equal(ambiguous.transferProposals[0].candidateIds.length,2);
 assert.equal(ambiguous.count,1);
});

import {linkChain,linkedExchange} from './ledger-debit-roles-fixture.mjs';
test('unresolved ETH redemption cannot displace an independently covered LINK payment and following receipts',()=>{
 for(const reverse of [false,true]){
  const rows=linkChain();
  const files=[source(reverse?rows.toReversed():rows),linkedExchange()];
  const p=plan(reverse?files.toReversed():files);
  const m=restore(p.draft);
  assert.deepEqual(m.positions.filter(x=>x.symbol==='LINK').map(x=>x.quantityExact).sort(),['0','24.1']);
  assert.equal(qty(m,'ETH'),'1.994');
  assert.equal(m.bookings.filter(b=>b.type==='fee').length,2);
  assert.equal(m.bookings.filter(b=>b.type==='swap').length,0);
  assert.equal(m.bookings.filter(b=>b.type==='deliver_out').length,6);
  assert.ok(p.findings.some(f=>f.reason.includes('ETH')));
  assert.ok(!p.findings.some(f=>f.reason.includes('LINK')));
  assert.deepEqual(m.externalCashFlows,[]);
  assert.ok(ledgerQuantityAudit(m).ok);
  assert.equal(p.linkedTransfers,0);
  const retry=plan(files.toReversed(),m);
  assert.equal(retry.count,0);
  assert.equal(retry.draft,m);
 }
});

test('ETH must cover isolated token gas in both the source chain and current journal, without later credit',()=>{
 for(const [index,change] of [
  [4,{'Operation Amount':'4.012'}], // Native gas would exceed the conservative residual.
  [5,{'Account xpub':'different'}],
  [5,{Status:'Failed'}],
  [4,{'Operation Date':'2008-03-02T04:00:00.000Z'}],
  [1,{'Operation Amount':'0.003'}], // no journal headroom even with a large native receipt
  [6,{'Operation Amount':'9'}],
  [8,{'Operation Fees':'0.005'}]
 ]){
  const rows=linkChain();
  Object.assign(rows[index],change);
  if(index===1)rows[4]['Operation Amount']='12';
  const p=plan([source(rows)]);
  assert.ok(p.findings.length);
  assert.equal(p.draft.bookings.some(b=>b.quantityExact==='2.5'&&b.type==='deliver_out'),false);
  assert.equal(p.draft.bookings.some(b=>b.type==='fee'&&b.quantityExact==='0.004'),false);
  assert.ok(ledgerQuantityAudit(p.draft).ok);
 }
});

test('a pending SOL transfer reports its exact Ledger debit and leaves both bookings unconfirmed',()=>{
 const incomingSol={...btcIn,'Currency Ticker':'SOL','Account Name':'Solana 1',
  'Account xpub':'synthetic-sol','Operation Amount':'3'};
 const outgoingSol={...btcOut,'Currency Ticker':'SOL','Account Name':'Solana 1',
  'Account xpub':'synthetic-sol','Operation Amount':'2.000005','Operation Fees':'0.000005'};
 const wallet=source([incomingSol,outgoingSol]);
 const exchange=csvFile('sol-transfer-candidate.csv',krakenCSV([{
  time:'2008-03-02 02:05:00',type:'deposit',subtype:'',asset:'SOL',amount:'2',fee:'0',balance:'2',feecurrency:'SOL'
 }]));
 const pending=plan([wallet,exchange]);
 assert.equal(pending.transferProposals.length,1);
 assert.equal(pending.linkedTransfers,0);
 assert.equal(qty(pending.draft,'SOL'),'3');
 assert.ok(pending.draft.bookings.every(b=>b.type!=='deliver_out'&&b.type!=='fee'));
 assert.ok(pending.findings.some(f=>f.line===3&&
  /Abgang über 2,000005 SOL nicht übernommen.*Zuordnung zum Gegenkonto nicht bestätigt/.test(f.reason)));
 const walletOnly=plan([wallet]);
 assert.equal(qty(walletOnly.draft,'SOL'),'0.999995');
 assert.ok(walletOnly.draft.bookings.some(b=>b.type==='deliver_out'&&b.quantityExact==='2'));
 assert.ok(!walletOnly.findings.some(f=>/Abgang über 2,000005 SOL nicht übernommen/.test(f.reason)));
});
