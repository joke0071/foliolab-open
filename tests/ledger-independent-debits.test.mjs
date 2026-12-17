import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {sourceDigest,sourceUnmodified} from '../src/import-identity.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {csvFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {source,opening,out,wallet,receipt,exchange,tokenRows} from './ledger-debit-roles-fixture.mjs';

const plan=(files,model=blankModel(),options={})=>planBookingFileSelection(model,rd6Documents(files),options);
const restore=m=>safeImport(JSON.parse(backup(m)));
const qty=(m,symbol)=>m.positions.find(p=>p.symbol===symbol)?.quantityExact;
function audit(m){
 assert.ok(ledgerQuantityAudit(m).ok);
 assert.ok(m.bookings.every(b=>sourceUnmodified(m,b)&&!b.external));
 assert.deepEqual(m.externalCashFlows,[]);
 assert.ok(portfolioExternalFlows(m).every(f=>f.amountExactEUR===null));
}
test('confirmed SOL outflow survives a hashless deposit proposal, including later delivery and explicit pairing',()=>{
 for(const files of [[wallet,exchange],[exchange,wallet],[source([out,opening]),exchange]]){
  const p=plan(files);
  const saved=restore(p.draft);audit(saved);
  assert.equal(qty(saved,'SOL'),'6.99999');
  assert.deepEqual(saved.bookings.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in','9'],['deliver_out','2'],['fee','0.00001']]);
  assert.ok(saved.bookings.every(b=>!b.transferGroupId&&b.importSource.sourceId==='ledger-live-csv-v1'));
  assert.equal(p.transferProposals.length,1);
  assert.equal(p.linkedTransfers,0);
  const before=backup(saved);
  for(const input of [files.toReversed(),[exchange]]){
   const repeat=plan(input,saved);
   assert.equal(repeat.count,0);
   const [choice]=repeat.transferProposals;
   const linked=plan(input,saved,{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
   assert.equal(linked.count,1);assert.equal(linked.linkedTransfers,1);
   const m=restore(linked.draft);audit(m);
   assert.deepEqual(m.positions.map(p=>p.quantityExact).sort(),['2','6.99999']);
   assert.equal(m.bookings.filter(b=>b.transferGroupId).length,2);
   assert.equal(m.bookings.filter(b=>b.type==='fee').length,1);
   assert.equal(plan(files,m).count,0);
  }
  assert.equal(backup(saved),before);
 }
});

test('SOL: ambiguous destination stays unlinked, malformed or uncovered source never proves a debit',()=>{
 const ambiguous=csvFile('two.csv',krakenCSV([receipt,{...receipt,refid:'other',balance:'4',time:'2025-01-02 01:11:00'}]));
 const p=plan([wallet,ambiguous]);
 assert.equal(p.transferProposals[0].candidateIds.length,2);
 assert.equal(p.linkedTransfers,0);assert.equal(qty(p.draft,'SOL'),'6.99999');
 assert.equal(p.draft.bookings.length,3);
 for(const patch of [{'Operation Fees':''},{'Operation Amount':'2.0000100001'},{'Operation Amount':'10'},
  {'Operation Hash':'z'.repeat(62)},{'Account xpub':'not-a-public-key'},{Status:'Failed'}]){
  const bad=plan([source([opening,{...out,...patch}])]);
  assert.equal(qty(bad.draft,'SOL'),'9');
  assert.equal(bad.draft.bookings.length,1);
 }
});

test('token payment uses the entire token quantity, one matching ETH fee and one atomic identity',()=>{
 for(const symbol of ['UNI','POL','QNT','ENJ','GRT','MATIC']){
  const rows=tokenRows(symbol),[fund,eth,send,fee]=rows;
  for(const files of [[source(rows)],[source(rows.toReversed())],[source([fund,send]),source([fee,eth])]]){
   const p=plan(files),m=restore(p.draft);audit(m);
   assert.equal(qty(m,symbol),'0',symbol);assert.equal(qty(m,'ETH'),'1.998');
   const payment=m.bookings.find(b=>b.type==='deliver_out');
   assert.equal(payment.quantityExact,'20');
   assert.equal(m.bookings.filter(b=>b.type==='fee').length,1);
   assert.equal(payment.importSource.fileId,m.bookings.find(b=>b.type==='fee').importSource.fileId);
   assert.equal(m.journalEntries.find(e=>e.id===payment.journalEntryId).importTransfer.network,'ethereum');
   for(const input of [files.toReversed(),[source([fee])],[source([send])],[source(rows),source(rows)]])
    assert.equal(plan(input,m).count,0);
  }
 }
});

test('no implicit gas, duplicate owner, ambiguous token transfer or foreign wallet',()=>{
 const [fund,eth,send,fee]=tokenRows();
 for(const candidate of [
  [send],[send,{...fee,'Account xpub':'0x'+'b'.repeat(40)}],
  [send,{...fee,'Operation Fees':''}],[send,{...fee,'Operation Amount':'3'}],
  [send,{...fee,'Operation Date':fund['Operation Date']}],[send,{...fee,Status:'Failed'}],
  [{...send,'Operation Fees':'0.001'},fee],[send,fee,{...send,'Currency Ticker':'POL'}],
  [send,fee,{...send,'Currency Ticker':'UNPROVEN'}],[send,fee,{...fee,'Operation Fees':'0.003'}],
  [{...send,'Operation Amount':'21'},fee],
  [send,fee].map(r=>({...r,'Operation Hash':'wrong'}))
 ]){
  const p=plan([source([fund,eth,...candidate])]);
  assert.ok(p.findings.length);
  assert.equal(qty(p.draft,'UNI'),'20');assert.equal(qty(p.draft,'ETH'),'2');
 }
 const pair=restore(plan([source(tokenRows())]).draft);
 assert.equal(plan([source([{...fee,'Account xpub':'0x'+'b'.repeat(40)},{...eth,'Account xpub':'0x'+'b'.repeat(40),'Operation Hash':'f'.repeat(64)}])],pair).draft.bookings.filter(b=>b.type==='fee').length,1);
});

test('later joint evidence can only add the token to the exact, independently booked ETH fee',()=>{
 const [fund,eth,send,fee]=tokenRows();
 const before=restore(plan([source([fund,eth,fee])]).draft),snapshot=backup(before);
 assert.equal(plan([source([send])],before).count,0);
 const next=plan([source([send,fee])],before);
 assert.equal(next.count,1);
 const after=restore(next.draft);audit(after);
 assert.equal(backup(before),snapshot);
 assert.equal(qty(after,'UNI'),'0');assert.equal(qty(after,'ETH'),'1.998');
 assert.equal(after.bookings.filter(b=>b.type==='fee').length,1);
 assert.deepEqual(after.bookings.find(b=>b.type==='fee'),before.bookings.find(b=>b.type==='fee'));
 assert.equal(plan([source(tokenRows())],after).count,0);
 const changed={...fee,'Operation Fees':'0.005','Operation Amount':'0.005'};
 assert.equal(plan([source([send,changed])],before).count,0);
 const edited=structuredClone(before);
 edited.bookings.find(b=>b.type==='fee').notes='manual change';
 assert.equal(plan([source([send,fee])],edited).count,0);
});

test('old SOL batch: same-day later receipts cannot fund an omitted debit and every saved fee stays reserved',()=>{
 const late={...opening,'Operation Date':'2025-01-02T03:00:00.000Z','Operation Hash':'1'.repeat(63)+'8','Operation Amount':'7'};
 const stake={...late,'Operation Type':'DELEGATE','Operation Fees':'0.00002','Operation Hash':'1'.repeat(63)+'9','Operation Date':'2025-01-02T04:00:00.000Z'};
 const old=restore(plan([source([opening,late,stake])]).draft);
 const before=backup(old),original=structuredClone(old.journalEntries);
 const files=[exchange,source([stake,late,out,opening])];
 const plan2=plan(files,old);
 assert.equal(plan2.count,2);assert.equal(backup(old),before);
 const next=restore(plan2.draft);audit(next);
 assert.equal(qty(next,'SOL'),'13.99997');
 assert.deepEqual(next.journalEntries.slice(0,original.length),original);
 assert.equal(plan(files.toReversed(),next).count,0);
 for(const amount of ['9.1','8.99999']){
  const bad=plan([source([{...out,'Operation Amount':amount}])],old);
  assert.equal(bad.count,0);
 }
 for(const mutation of ['valuation','snapshot','edit']){
  const changed=structuredClone(old);
  if(mutation==='valuation')changed.positions[0].costBasisExact='10';
  if(mutation==='snapshot')changed.snapshots.push({date:'2025-01-02',byPosition:{[old.positions[0].id]:9}});
  if(mutation==='edit')changed.bookings.find(b=>b.type==='fee').notes='edited';
  assert.equal(plan([source([out])],changed).count,0);
 }
});

import {krakenExportBalances} from '../src/kraken-group-review.js';
import {nativeImportPreview} from '../src/shared-import-ui.js';
import {holdingQuantityFormatter,quantityEvidenceLabel} from '../src/csv-holdings.js';

test('export observations and journal quantities remain separate across Spot/Earn, a missing predecessor and a real zero',()=>{
 const rows=[receipt,{...receipt,time:'2025-01-03 02:00:00',refid:'later',amount:'1',balance:'8'},
  {...receipt,wallet:'earn / liquid',refid:'earn',type:'earn',subtype:'reward',amount:'1',balance:'1'},
  {...receipt,asset:'FEE',subclass:'internal',type:'trade',feecurrency:'FEE',refid:'credit'}];
 for(const entries of [rows,rows.toReversed()]){
  const files=[csvFile('review.csv',krakenCSV(entries))],model=blankModel();
  const p=plan(files,model),before=backup(p.draft);
  const positions=new Map(p.draft.positions.map(a=>[a.id,a]));
  const balances=krakenExportBalances(p.bookingGroups,positions);
  assert.equal(balances.length,2);
  const spot=balances.find(x=>x.wallet==='spot');
  assert.equal(spot.balance,'8');assert.equal(spot.unresolved,true);
  assert.equal(spot.journal,'2');
  assert.equal(balances.find(x=>x.wallet==='earn / liquid').balance,'1');
  const {markup}=nativeImportPreview(model,p,rd6Documents(files),{retained:new Set(),transfers:{}});
  assert.match(markup,/data-kraken-balances/);assert.match(markup,/UTC · 8 · Journal 2 · Buchungen offen/);
  assert.equal(backup(p.draft),before);
  assert.equal(quantityEvidenceLabel(positions.values().next().value),'Journalmenge');
  const restored=restore(p.draft),label=holdingQuantityFormatter(restored);
  const position=restored.positions.find(a=>a.quantityExact==='2'&&a.symbol==='SOL');
  assert.equal(label(position),'Journalmenge · 2 SOL');
  assert.equal(label({...position,wallet:{enabled:true}}),'2 SOL');
  assert.equal(label({...position,inventoryOpen:true}),'Teilmenge im Journal · 2 SOL');
  assert.equal(label({...position,id:'unrelated'}),'2 SOL');
 }
 const review=entries=>krakenExportBalances(plan([csvFile('review.csv',krakenCSV(entries))]).bookingGroups,new Map())[0];
 assert.equal(review([receipt,{...receipt,refid:'second',balance:'4'}]).balance,null);
 assert.equal(review([receipt,{...receipt,refid:'second',time:'bad'}]).balance,null);
 const zero=review([receipt,{...receipt,refid:'end',time:'2025-01-03 01:10:00',type:'withdrawal',amount:'-2',balance:'0'}]);
 assert.equal(zero.balance,'0');assert.equal(zero.journal,null);
});

test('Kraken first: existing hashless credit is neither removed nor assigned without user confirmation',()=>{
 const prior=restore(plan([exchange]).draft),before=backup(prior);
 const next=plan([wallet],prior);
 assert.equal(next.count,3);assert.equal(next.linkedTransfers,0);
 assert.equal(backup(prior),before);
 const draft=restore(next.draft);audit(draft);
 assert.deepEqual(draft.bookings.find(b=>b.id===prior.bookings[0].id),prior.bookings[0]);
 assert.deepEqual(draft.positions.map(p=>p.quantityExact).sort(),['2','6.99999']);
 const files=[wallet,exchange],repeat=plan(files,draft);
 assert.equal(repeat.count,0);
 const [offer]=repeat.transferProposals;
 const linked=plan(files,draft,{transfers:{[offer.outgoingIds[0]]:offer.candidateIds[0]}});
 assert.equal(linked.linkedTransfers,1);assert.equal(linked.count,0);
 const final=restore(linked.draft);audit(final);
 assert.equal(final.bookings.length,4);assert.equal(final.bookings.filter(b=>b.transferGroupId).length,2);
 assert.equal(plan(files,final).count,0);
});

test('a saved gas payment cannot be reassigned to another token, fee position or network',()=>{
 const [fund,eth,send,fee]=tokenRows();
 const [otherFund,,otherSend]=tokenRows('POL');
 otherFund['Operation Hash']='2'.repeat(64);
 const old=restore(plan([source([fund,otherFund,eth,fee])]).draft);
 const wrong=structuredClone(old);
 wrong.positions.find(p=>p.symbol==='ETH').coinId='another-chain';
 assert.equal(plan([source([send,fee])],wrong).count,0);
 const paired=restore(plan([source([send,fee])],old).draft);
 const swapped=plan([source([otherSend,fee])],paired);
 assert.equal(swapped.count,0);assert.ok(swapped.findings.length);
 assert.equal(qty(swapped.draft,'POL'),'20');
 assert.equal(swapped.draft.bookings.filter(b=>b.type==='fee').length,1);
 const extraReceipt={...otherFund,'Operation Hash':send['Operation Hash'],'Operation Date':send['Operation Date']};
 const contested=plan([source([fund,eth,send,fee,extraReceipt])]);
 assert.equal(qty(contested.draft,'UNI'),'20');assert.equal(qty(contested.draft,'ETH'),'2');
 assert.ok(contested.findings.length);
});

test('distinct SOL staking fees and outgoing gross stay separate even on reverse import',()=>{
 const fee={...opening,'Operation Type':'DELEGATE','Operation Fees':'0.00001','Operation Amount':'2',
  'Operation Hash':'1'.repeat(63)+'9','Operation Date':'2025-01-01T05:00:00.000Z'};
 const rows=[opening,fee,out],files=[source(rows),exchange];
 const saved=restore(plan(files).draft);audit(saved);
 assert.equal(qty(saved,'SOL'),'6.99998');
 const fees=saved.bookings.filter(b=>b.type==='fee');
 assert.equal(fees.length,2);assert.notEqual(fees[0].importSource.fileId,fees[1].importSource.fileId);
 assert.equal(plan([exchange,source(rows.toReversed())],saved).count,0);
 const conflict=plan([source([opening,out,{...out,'Operation Fees':'0.00002'}])]);
 assert.equal(conflict.count,1);assert.ok(conflict.findings.length);
 assert.equal(qty(conflict.draft,'SOL'),'9');
});

test('a shared EVM address does not assign AVAX or unidentified S to Ethereum or activate a price source',()=>{
 const row=(symbol,n,label)=>({...tokenRows()[1],'Currency Ticker':symbol,'Account Name':label,'Operation Hash':n.repeat(64)});
 const rows=[row('ETH','1','One'),row('AVAX','2','Two'),row('S','3','Three'),row('sAVAX','4','Two')];
 for(const series of [rows,rows.toReversed()]){
  const model=restore(plan([source(series)]).draft);
  const asset=s=>model.positions.find(p=>p.symbol===s);
  assert.equal(model.accounts.length,3);
  assert.equal(asset('AVAX').accountId,asset('SAVAX').accountId);
  assert.equal(new Set(['ETH','AVAX','S'].map(s=>asset(s).accountId)).size,3);
  assert.ok(!asset('S').coinId&&!asset('S').wallet?.enabled);
  assert.equal(plan([source(rows.map(r=>({...r,'Account Name':'Renamed'})))],model).count,0);
  const unknown={...rows[2],'Operation Date':'2008-03-03T01:00:00.000Z','Operation Type':'OUT',
    'Operation Hash':'5'.repeat(64),'Operation Amount':'1','Operation Fees':'0.1'};
  const hold=plan([source([unknown])],model);
  assert.equal(hold.count,0);assert.match(hold.findings[0].reason,/Gebührenwährung/);
 }
});

test('existing unpartitioned Ledger bindings still identify the original position across restore',()=>{
 const row={...tokenRows()[1],'Currency Ticker':'AVAX'};
 const files=[source([row])],saved=restore(plan(files).draft);
 const digest=value=>sourceDigest(JSON.stringify(value));
 const previous=digest(['ledger-live-csv-v1',digest(row['Account xpub'])]);
 saved.csvSourceState.bindings.find(b=>!b.positionId).key=previous;
 const legacy=restore(saved),before=backup(legacy);
 const next={...row,'Operation Date':'2008-03-03T01:00:00.000Z','Operation Type':'OUT',
  'Operation Hash':'6'.repeat(64),'Operation Amount':'1','Operation Fees':'0.1'};
 const proposal=plan([source([row,next])],legacy);
 assert.equal(proposal.count,2);
 const m=restore(proposal.draft);
 assert.equal(m.accounts.length,1);
 assert.ok(m.bookings.every(b=>b.positionId===legacy.positions[0].id&&b.accountId===legacy.accounts[0].id));
 assert.equal(backup(legacy),before);
 assert.equal(plan([source([next,row])],m).count,0);
});
