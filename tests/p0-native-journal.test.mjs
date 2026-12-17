import {bookingOwnership,sourceDigest} from '../src/import-identity.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createAccount,createPosition,createProvider} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {replayJournalQuantities,executeTransaction} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {removeImportedAccount,undoPortfolioBooking,commitPortfolioRecord} from '../src/atomic-storage.js';
import {previewImportAccountRemoval,previewPortfolioRemoval,preparePortfolioRemoval} from '../src/portfolio-removal.js';
import {ledgerCSV,at,txid} from './ledger-live-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {fixture as flatexFixture} from './flatex-net-fixture.mjs';
import {bitpandaCSV,bitpandaHeaders} from './bitpanda-fixture.mjs';
import {spendReceiveFunding,spendReceiveSwap,earnMigrationRows,krakenCSV,krakenHeaders} from './kraken-ledger-fixture.mjs';
import {bittr,failedSolanaFee,solanaOpening} from './p0-multi-csv-fixture.mjs';

const file=(name,text)=>inspectCSVBytes(new TextEncoder().encode(text),{name});
const restore=model=>safeImport(JSON.parse(backup(model,{includeHistory:true})));
const lots=m=>replayJournalQuantities(m,{includeCosts:true}).costs;
const take=(model,...files)=>{
 const result=planBookingFileSelection(model,files);
 assert.deepEqual(result.reports.flatMap(r=>r.blocked?[r.blocked]:[]),[]);
 return result;
};
const ledger=(rows,name='ledger.csv')=>file(name,ledgerCSV(rows));
const quantity=(m,symbol)=>m.positions.find(p=>p.symbol===symbol).quantityExact;

const date=(hours)=>'2025-01-01T'+String(hours).padStart(2,'0')+':00:00.000Z';
const hash=x=>x.repeat(64);

test('Bittr batch requires a consistent mainnet Ledger incoming for its exact BTC transaction',()=>{
 const model=blankModel(),before=JSON.stringify(model),receipts=inspectCSVBytes(bittr.buffer,{name:bittr.name});
 const incoming={'Operation Amount':'0.0248','Account xpub':'synthetic-account'};
 const plan=(rows,base=model)=>planBookingFileSelection(base,[receipts,ledger(rows)],{});
 const clean=plan([incoming]);
 assert.equal(clean.count,7);
 assert.equal(clean.linkedTransfers,1);
 assert.equal(plan([{...incoming,'Operation Amount':'0.02480001'}]).linkedTransfers,0);
 assert.equal(plan([{...incoming,'Account xpub':'tpublic-custom-scope'}]).linkedTransfers,1);
 assert.equal(plan([{...incoming,'Account Name':'tb1-fixture-only'}]).linkedTransfers,1);
 const unrelated={...incoming,Status:'Failed','Operation Hash':hash('b')};
 assert.equal(plan([incoming,unrelated]).linkedTransfers,1);
 for(const [rows,reason] of [
  [[incoming,{...incoming,Status:'Failed','Operation Hash':txid.toUpperCase()}],/Statusangaben/],
  [[{...incoming,'Account xpub':'tb1-fixture-only'}],/Testnetz/],
 ]){
  const ledgerFirst=planBookingFileSelection(model,[ledger(rows)],{});
  assert.equal(ledgerFirst.draft,model);
  assert.match(ledgerFirst.findings[0].reason,reason);
  for(const base of [model,restore(clean.draft)]){
   const snapshot=JSON.stringify(base),result=plan(rows,base);
   assert.match(result.findings.map(f=>f.reason).join(' '),reason);
   assert.equal(result.draft,base);
   assert.equal(result.count,0);
   assert.equal(result.linkedTransfers,0);
   assert.deepEqual(result.transferProposals,[]);
   assert.equal(JSON.stringify(base),snapshot);
  }
 }
 const ledgerOnly=take(model,ledger([incoming])).draft;
 const later=plan([{...incoming,Status:'Failed'}],ledgerOnly);
 assert.match(later.findings[0].reason,/Statusangaben/);
 assert.equal(later.draft,ledgerOnly);
 assert.deepEqual(later.transferProposals,[]);
 const otherNetwork={...incoming,'Currency Ticker':'ETH',Status:'Failed'};
 assert.equal(plan([incoming,otherNetwork]).linkedTransfers,1);
 assert.equal(JSON.stringify(model),before);
});

test('Ledger exact incoming, outgoing, fee-only, pending and once-only reward survive restore',()=>{
 const rows=[
  {'Operation Date':date(1),'Operation Amount':'2','Operation Fees':'0.03'},
  {'Operation Date':date(2),'Operation Type':'OUT','Operation Amount':'1.1','Operation Fees':'0.1','Operation Hash':hash('b')},
  ...['FEES','DELEGATE','UNDELEGATE','WITHDRAW_UNBONDED'].map((type,i)=>({
   'Operation Date':date(i+3),'Operation Type':type,'Operation Amount':i===0?'':'0.2','Operation Fees':'0.01','Operation Hash':hash(String(i+1)),
  })),
  {'Operation Date':date(7),'Operation Type':'REWARD','Operation Amount':'0.3','Operation Fees':'0','Operation Hash':hash('d')},
  {'Operation Date':date(8),Status:'Pending','Operation Amount':'99'},
  {'Operation Date':date(9),'Currency Ticker':'Claim.example.com','Operation Amount':'0.000000001'},
  {'Operation Date':date(10),'Operation Amount':'0.000000001','Countervalue at Operation Date':'0','Countervalue at CSV Export':'0'},
 ];
 const statement=ledger(rows),result=take(blankModel(),statement);
 const m=restore(result.draft);
 assert.equal(quantity(m,'BTC'),'1.160000001');
 assert.equal(m.bookings.find(b=>b.type==='deliver_out').quantityExact,'1');
 assert.equal(m.bookings.filter(b=>b.type==='reward').length,1);
 assert.equal(m.journalEntries.flatMap(j=>j.postings).filter(p=>p.role==='income').length,1);
 assert.equal(m.positions.length,1);
 assert.equal(take(m,statement).draft,m);
});

function solanaFeePortfolio(){
 const model=take(blankModel(),ledger([solanaOpening])).draft;
 const positionId=model.positions.find(position=>position.symbol==='SOL').id;
 executeTransaction(model,{type:'buy',date:'2025-01-02',positionId,quantity:'2',unitPrice:'10'});
 executeTransaction(model,{type:'buy',date:'2025-01-02',positionId,quantity:'3',unitPrice:'20'});
 return {model,positionId};
}

test('Failed native Solana FEES debits paid lamports once and preserves the remaining FIFO basis',()=>{
 const {model,positionId}=solanaFeePortfolio();
 const fee=ledger([failedSolanaFee]),copy=ledger([{...failedSolanaFee,'Account Name':'Renamed'}],'Reexport.csv');
 const result=planBookingFileSelection(model,[fee,copy],{});
 assert.deepEqual(result.findings,[]);
 assert.equal(result.count,1);
 const imported=restore(result.draft),booking=imported.bookings.find(b=>b.type==='fee');
 assert.equal(quantity(imported,'SOL'),'4.999995');
 assert.equal(booking.quantityExact,'0.000005001');
 assert.equal(booking.amountExactEUR,null);
 assert.deepEqual(imported.journalEntries.find(e=>e.id===booking.journalEntryId).postings.map(p=>p.role),['asset-fee','unpriced-fee']);
 assert.deepEqual(lots(imported).get(positionId).lots.map(lot=>[lot.quantityExact,lot.costBasisExact]),
  [['1.999995','19.99995'],['3','60']]);
 assert.deepEqual(portfolioExternalFlows(imported),portfolioExternalFlows(model));
 const repeated=planBookingFileSelection(imported,[copy],{});
 assert.equal(repeated.draft,imported);
 assert.equal(repeated.reports[0].duplicates,1);
});

test('Solana failed fee requires a native payer, exact amount and exclusive signature',()=>{
 const {model}=solanaFeePortfolio();
 const changedTime={...failedSolanaFee,'Operation Date':'2025-01-03T04:00:00.000Z'};
 const changedPayer={...failedSolanaFee,'Account xpub':'1'.repeat(31)+'4'};
 const confirmed={...failedSolanaFee,Status:'Confirmed'};
 const confirmedToken={...failedSolanaFee,Status:'Confirmed','Currency Ticker':'USDC','Operation Type':'IN','Operation Fees':''};
 for(const rows of [
  [{...failedSolanaFee,'Operation Fees':''}],
  [{...failedSolanaFee,'Operation Amount':'0.000005'}],
  [{...failedSolanaFee,'Operation Amount':'0.0000050001','Operation Fees':'0.0000050001'}],
  [{...failedSolanaFee,'Account xpub':'Synthetic wallet'}],
  [{...failedSolanaFee,'Operation Hash':hash('f')}],
  [failedSolanaFee,changedTime], [failedSolanaFee,changedPayer], [failedSolanaFee,confirmed], [failedSolanaFee,confirmedToken],
 ]){
  const plan=planBookingFileSelection(model,[ledger(rows)],{});
  assert.equal(plan.draft,model,JSON.stringify(rows));
  assert.match(plan.findings[0]?.reason??'',/nicht eindeutig belegt|widersprüchliche Solana-Belege/);
 }
 const imported=restore(take(model,ledger([failedSolanaFee])).draft);
 for(const changed of [changedTime,changedPayer,confirmed,confirmedToken]){
  const plan=planBookingFileSelection(imported,[ledger([changed])],{});
  assert.equal(plan.draft,imported);
  assert.match(plan.findings[0]?.reason??'',/Beleg wurde geändert|widersprüchliche Solana-Belege/);
 }
 const legacy=restore(take(model,ledger([confirmed])).draft);
 assert.equal(planBookingFileSelection(legacy,[ledger([failedSolanaFee])],{}).draft,legacy);
 const noBalance=blankModel();
 const unfunded=planBookingFileSelection(noBalance,[ledger([failedSolanaFee])],{});
 assert.equal(unfunded.draft,noBalance);
 assert.equal(unfunded.count,0);
});

test('Solana fee cannot debit a Ledger position edited to represent another asset or account',()=>{
 const {model,positionId}=solanaFeePortfolio();
 const providerId=model.positions.find(p=>p.id===positionId).providerId;
 const account=createAccount({id:'other-ledger',providerId,name:'Anderes Konto',type:'wallet'},model);
 model.accounts.push(account);
 for(const changes of [{symbol:'BTC',coinId:'bitcoin'},{accountId:account.id}]){
  const edited=structuredClone(model);
  Object.assign(edited.positions.find(p=>p.id===positionId),changes);
  const plan=planBookingFileSelection(edited,[ledger([failedSolanaFee])],{});
  assert.equal(plan.draft,edited);
  assert.match(plan.findings[0]?.reason??'',/gebundene SOL-Konto und die Zielposition/);
 }
});

for(const [base,token] of [['ETH','stETH'],['AVAX','sAVAX']]){
 test('Ledger liquid staking couples '+base+' and '+token+' at the same hash and timestamp',()=>{
  const rows=[
   {'Operation Date':date(1),'Currency Ticker':base,'Operation Amount':'4'},
   {'Operation Date':date(2),'Currency Ticker':base,'Operation Type':'OUT','Operation Amount':'2.01','Operation Fees':'0.01','Operation Hash':hash('b')},
   {'Operation Date':date(2),'Currency Ticker':token,'Account xpub':'owned-staking-position','Operation Amount':'1.9','Operation Fees':'0','Operation Hash':hash('b')},
  ];
  const statement=ledger(rows),m=restore(take(blankModel(),statement).draft);
  assert.equal(quantity(m,base),'1.99');
  assert.equal(quantity(m,token.toUpperCase()),'1.9');
  assert.equal(m.bookings.filter(b=>b.type==='swap').length,1);
  assert.equal(portfolioExternalFlows(m).length,1);
  assert.equal(take(m,statement).count,0);
 });
}
test('Bittr fingerprints each buy, matches exact batch output and moves both FIFO bases on late arrival',()=>{
 const statement=file('bittr.csv','Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp\n'+
  ['500,9,0.0125,0.0001,0.0124','300,5,0.0125,0.0001,0.0124'].map((fields,i)=>
   'EUR,'+fields+','+txid+',2025-01-01 12:0'+i+':00Z').join('\n'));
 const receipt=ledger([{'Operation Amount':'0.0248'}]);
 for(const files of [[statement,receipt],[receipt,statement]]){
  const together=restore(take(blankModel(),...files).draft);
  const later=restore(take(restore(take(blankModel(),files[0]).draft),files[1]).draft);
  for(const m of [together,later]){
   const received=m.bookings.find(b=>b.type==='deliver_in');
   assert.ok(received.transferGroupId);
   assert.equal(m.bookings.filter(b=>b.transferGroupId===received.transferGroupId).length,3);
   assert.deepEqual(lots(m).get(received.positionId).lots.map(lot=>[lot.quantityExact,lot.costBasisExact]),[['0.0124','500'],['0.0124','300']]);
   assert.deepEqual(portfolioExternalFlows(m).map(flow=>flow.amountExactEUR).sort(),['300','500']);
   assert.equal(take(m,...files).count,0);
  }
  assert.equal(later.bookings.find(b=>b.type==='deliver_in').transferGroupId,together.bookings.find(b=>b.type==='deliver_in').transferGroupId);
 }
});

// Synthetic independent receipts. The BTC sent to Ledger is already net of mining fees.
function bittr2x2({reverse=false,copy=false,short=false}={}){
 const receipts=[
  ['110,1,0.0111,0.0001,0.011',hash('a'),7],
  ['240,2,0.0122,0.0002,0.012',hash('a'),8],
  ['390,3,0.0133,0.0003,0.013',hash('b'),10],
  ['560,4,0.0144,0.0004,0.014',hash('b'),11]
 ];
 const incoming=[
  {'Operation Hash':hash('a'),'Operation Date':date(9),'Operation Amount':short?'0.02299999':'0.023'},
  {'Operation Hash':hash('b'),'Operation Date':date(12),'Operation Amount':'0.027'}
 ];
 if(copy)receipts.push(receipts[0]);
 if(reverse){receipts.reverse();incoming.reverse();}
 const statement=file('bittr.csv','Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp\n'+
  receipts.map(([fields,id,h])=>'EUR,'+fields+','+id+','+date(h).replace('T',' ').replace('.000Z','Z')).join('\n'));
 return [statement,ledger(incoming)];
}

function bittrProjection(m){
 const byType=type=>m.bookings.filter(b=>b.type===type);
 const purchases=byType('buy').sort((a,b)=>a.quantityExact.localeCompare(b.quantityExact));
 const incoming=byType('deliver_in');
 const wallet=incoming[0].positionId;
 const replay=replayJournalQuantities(m,{includeCosts:true});
 assert.equal(replay.ok,true);
 return {
  receipts:purchases.map(b=>b.importSource.fileId),
  flows:portfolioExternalFlows(m).map(f=>f.amountExactEUR).sort(),
  balances:m.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]).sort(),
  groups:m.bookings.filter(b=>b.transferGroupId).map(b=>[b.transferGroupId,b.type,b.quantityExact]).sort(),
  lots:replay.costs.get(wallet).lots.map(l=>[l.origin,l.quantityExact,l.costBasisExact])
 };
}

test('BITTR-2X2-A: four receipts fund two exact BTC batches and retain four independent FIFO lots',()=>{
 const files=bittr2x2(),p=take(blankModel(),...files);
 assert.equal(p.count,14);
 assert.equal(p.linkedTransfers,2);
 const m=restore(p.draft),projection=bittrProjection(m);
 assert.equal(new Set(projection.receipts).size,4);
 assert.deepEqual(projection.receipts,files[0].document.receipts.map(r=>r.id));
 assert.deepEqual(projection.flows,['110','240','390','560']);
 const expected=[['0.011','110'],['0.012','240'],['0.013','390'],['0.014','560']];
 const buys=[];
 for(const [i,id] of projection.receipts.entries()){
  const [net,cost]=expected[i];
  const receipt=m.bookings.filter(b=>b.importSource.fileId===id);
  assert.deepEqual(receipt.map(b=>[b.type,b.quantityExact]).sort(),[['buy',net],['deliver_out',net],['deposit',cost]]);
  buys.push(receipt.find(b=>b.type==='buy').id);
 }
 assert.deepEqual(projection.lots,expected.map((lot,i)=>[buys[i],...lot]));
 const incoming=m.bookings.filter(b=>b.type==='deliver_in');
 assert.equal(incoming.length,2);
 assert.equal(new Set(incoming.map(b=>b.positionId)).size,1);
 assert.equal(new Set(incoming.map(b=>b.transferGroupId)).size,2);
 for(const [tx,total,legs] of [[hash('a'),'0.023',['0.011','0.012']],[hash('b'),'0.027',['0.013','0.014']]]){
  const group=incoming.find(b=>b.quantityExact===total)?.transferGroupId;
  assert.ok(group);
  const members=m.bookings.filter(b=>b.transferGroupId===group);
  assert.equal(members.length,3);
  assert.deepEqual(members.filter(b=>b.type==='deliver_out').map(b=>b.quantityExact).sort(),legs);
  for(const b of members){
   const transfer=m.journalEntries.find(e=>e.id===b.journalEntryId).importTransfer;
   assert.deepEqual([transfer.asset,transfer.network,transfer.hash],['BTC','bitcoin',tx]);
  }
 }
 const wallet=m.positions.find(p=>p.id===incoming[0].positionId);
 assert.deepEqual([wallet.quantityExact,wallet.costBasisExact],['0.05','1300']);
 assert.deepEqual(m.positions.filter(p=>p!==wallet).map(p=>[p.symbol,p.quantityExact]).sort(),[['BTC','0'],['EUR','0']]);
});

test('BITTR-2X2-B: reversed rows, both file orders and split arrivals survive restore and no-op reimport',()=>{
 const expected=bittrProjection(restore(take(blankModel(),...bittr2x2()).draft));
 for(const reverse of [false,true]){
  const [statement,wallet]=bittr2x2({reverse});
  for(const files of [[statement,wallet],[wallet,statement]]){
   const together=take(blankModel(),...files);
   const first=restore(take(blankModel(),files[0]).draft);
   const later=take(first,files[1]);
   for(const plan of [together,later]){
    assert.equal(plan.linkedTransfers,2);
    const saved=restore(plan.draft),before=backup(saved,{includeHistory:true});
    assert.deepEqual(bittrProjection(saved),expected);
    const repeat=take(saved,files[1],files[0]);
    assert.equal(repeat.count,0);
    assert.equal(repeat.linkedTransfers,0);
    assert.deepEqual(repeat.findings,[]);
    assert.equal(repeat.draft,saved);
    assert.equal(backup(saved,{includeHistory:true}),before);
   }
  }
 }
});

test('BITTR-2X2-C: skip a repeated receipt and isolate a one-satoshi mismatch to its own hash',()=>{
 const original=bittrProjection(restore(take(blankModel(),...bittr2x2()).draft));
 const copy=take(blankModel(),...bittr2x2({copy:true}));
 assert.equal(copy.reports.find(r=>r.provider==='Bittr / Ledger Live').repeated,1);
 assert.equal(copy.count,14);
 assert.deepEqual(bittrProjection(restore(copy.draft)),original);
 const p=take(blankModel(),...bittr2x2({short:true}));
 assert.equal(p.linkedTransfers,1);
 const m=restore(p.draft),projection=bittrProjection(m);
 assert.deepEqual(projection.receipts,original.receipts);
 assert.deepEqual(projection.groups,original.groups.filter(([,type,q])=>
  type==='deliver_in'?q==='0.027':['0.013','0.014'].includes(q)));
 assert.deepEqual(projection.lots.map(([,q,c])=>[q,c]),[['0.02299999',null],['0.013','390'],['0.014','560']]);
});

const kraken=(rows,withHash=false)=>file('kraken.csv',krakenCSV(rows,withHash?[...krakenHeaders,'txhash']:krakenHeaders));
const event=(refid,time,fields)=>({refid,time:'2025-01-01 '+time+':00:00',subtype:'',fee:'0',...fields});

test('Kraken swap cannot reverse the explicit spend/receive roles even with matching balances',()=>{
 const model=restore(take(blankModel(),kraken([spendReceiveFunding])).draft),before=JSON.stringify(model);
 const valid=take(model,kraken(spendReceiveSwap));
 assert.equal(valid.draft.bookings.filter(b=>b.type==='swap').length,1);
 assert.equal(quantity(valid.draft,'BTC'),'0.08');
 assert.equal(quantity(valid.draft,'ETH'),'3');
 for(const wrongTypes of [['receive','receive'],['spend','spend'],['receive','spend']]){
  const input=kraken(spendReceiveSwap.map((row,i)=>({...row,type:wrongTypes[i]})));
  for(const base of [model,restore(valid.draft)]){
   const snapshot=JSON.stringify(base),plan=planBookingFileSelection(base,[input],{});
   assert.equal(plan.count,0);
   assert.equal(plan.draft,base);
   assert.match(plan.findings.map(f=>f.reason).join(' '),/spend\/receive.*Vorzeichen/);
   assert.deepEqual(plan.transferProposals,[]);
   assert.equal(JSON.stringify(base),snapshot);
  }
 }
 assert.equal(JSON.stringify(model),before);
 assert.equal(take(restore(valid.draft),kraken(spendReceiveSwap)).count,0);
});

test('regular Kraken import holds Earn migration and allows an independent ledger credit',()=>{
 const base=restore(take(blankModel(),kraken([
  {...earnMigrationRows[0],txid:'SYN-BTC-FUNDING',refid:'funding',time:'2025-01-02 01:00:00',
   type:'deposit',subtype:'',amount:'3',balance:'3'},
 ])).draft);
 const migration=kraken(earnMigrationRows);
 const pending=planBookingFileSelection(base,[migration],{});
 assert.equal(pending.draft,base);
 assert.equal(pending.count,0);
 assert.match(pending.findings[0].reason,/Kraken Earn-Migration bleibt offen/);
 const unrelated=kraken([event('independent','03',{txid:'SYN-OTHER-ASSET',type:'deposit',
  time:'2025-01-02 03:00:00',asset:'EUR',subclass:'fiat',feecurrency:'EUR',amount:'7',balance:'7'})]);
 const partial=planBookingFileSelection(base,[migration,unrelated],{});
 assert.equal(partial.count,1);
 assert.equal(quantity(partial.draft,'BTC'),'3');
 assert.equal(partial.draft.positions.filter(p=>p.symbol==='BTC').length,1);
 assert.match(partial.findings[0].reason,/Kraken Earn-Migration bleibt offen/);
});
const trade=(hashValue=null)=>kraken([
 event('fund','01',{type:'deposit',asset:'EUR',subclass:'fiat',amount:'100',balance:'100',feecurrency:'EUR'}),
 event('trade','02',{type:'trade',asset:'EUR',subclass:'fiat',amount:'-60',balance:'40',feecurrency:'EUR'}),
 event('trade','02',{type:'trade',asset:'ETH',amount:'3',balance:'3',feecurrency:'ETH'}),
 event('withdraw','03',{type:'withdrawal',asset:'ETH',amount:'-2',fee:'0.01',balance:'0.99',feecurrency:'ETH',txhash:hashValue}),
],Boolean(hashValue));
const receiveETH=(hours=4,hashValue=hash('f'),extra={})=>ledger([{
 'Operation Date':date(hours),'Currency Ticker':'ETH','Operation Amount':'2','Operation Hash':hashValue,...extra,
}]);

test('Kraken ledger alone preserves spend/receive, third-asset fee, FEE credit, and net reward',()=>{
 const input=kraken([
  event('fund','01',{type:'deposit',asset:'EUR',subclass:'fiat',amount:'100',balance:'100',feecurrency:'EUR'}),
  event('btc','01',{type:'deposit',asset:'BTC',amount:'0.1',balance:'0.1',feecurrency:'BTC'}),
  event('exchange','02',{type:'spend',asset:'EUR',subclass:'fiat',amount:'-60',balance:'40',feecurrency:'EUR'}),
  event('exchange','02',{type:'receive',asset:'ETH',amount:'3',fee:'0.01',balance:'2.99',feecurrency:'ETH'}),
  event('exchange','02',{type:'trade',asset:'BTC',amount:'0',fee:'0.00000001',balance:'0.09999999',feecurrency:'BTC'}),
  event('exchange','02',{type:'trade',asset:'FEE',subclass:'internal',amount:'100',balance:'100',feecurrency:'FEE'}),
  event('allocation','03',{type:'earn',subtype:'autoallocation',asset:'ETH',amount:'-2',balance:'0.99',feecurrency:'ETH'}),
  event('reward','04',{type:'earn',subtype:'reward',asset:'ETH',amount:'0.2',fee:'0.01',balance:'3.18',feecurrency:'ETH'}),
 ]);
 const m=restore(take(blankModel(),input).draft);
 assert.equal(quantity(m,'ETH'),'3.18');
 assert.equal(quantity(m,'BTC'),'0.09999999');
 assert.equal(m.bookings.find(b=>b.type==='reward').quantityExact,'0.19');
 assert.equal(m.bookings.find(b=>b.type==='buy').quantityExact,'2.99');
 assert.equal(m.positions.some(p=>p.symbol==='FEE'),false);
 assert.equal(m.bookings.filter(b=>b.type==='fee').length,1);
});

for(const mode of ['hash','quantity']){
 test('Kraken to Ledger '+mode+' match is order independent after restore',()=>{
  const kr=trade(mode==='hash'?hash('f'):null),ll=receiveETH();
  for(const [first,second] of [[kr,ll],[ll,kr],[null,kr]]){
   const base=first?restore(take(blankModel(),first).draft):blankModel(),files=first?[second]:[second,ll];
   let outcome=planBookingFileSelection(base,files,{});
   if(mode==='quantity'){
    assert.equal(outcome.linkedTransfers,0);
    const [proposal]=outcome.transferProposals;
    assert.equal(proposal.candidateIds.length,1);
    outcome=planBookingFileSelection(base,files,{transfers:{[proposal.outgoingIds[0]]:proposal.candidateIds[0]}});
   }
   const m=restore(outcome.draft),incoming=m.bookings.find(b=>b.type==='deliver_in'&&b.quantityExact==='2');
   assert.ok(incoming.transferGroupId);
   assert.equal(lots(m).get(incoming.positionId).costBasisExact,'40');
   assert.equal(m.bookings.find(b=>b.type==='deliver_out').quantityExact,'2');
   assert.equal(portfolioExternalFlows(m).some(flow=>flow.id===incoming.id),false);
  }
 });
}
test('Exact quantities, per-source time windows and competing candidates leave open proposals',()=>{
 const kr=trade(),first=receiveETH(),second=receiveETH(5,hash('e'),{'Account xpub':'another-owned-key'});
 const outcome=take(blankModel(),kr,first,second);
 assert.equal(outcome.transferProposals.length,1);
 assert.equal(outcome.draft.bookings.some(b=>b.transferGroupId),false);
 const wrong=receiveETH(4,hash('e'),{'Operation Amount':'2.000000000001'});
 assert.equal(take(blankModel(),kr,wrong).linkedTransfers,0);
 assert.equal(take(blankModel(),kr,receiveETH(10)).linkedTransfers,0);
 assert.equal(take(blankModel(),trade(hash('e')),first).linkedTransfers,0);
});

const panda=(rows,extra={})=>file('bitpanda.csv',bitpandaCSV(rows,extra));
const bp=(id,h,fields)=>({'Transaction ID':id,Timestamp:date(h),'Amount Fiat':'50','Amount Asset':'2',Asset:'ETH',
 'Product ID':'ETH','Transaction Type':'reward','In/Out':'incoming',Fee:'0','Fee asset':'EUR',...fields});
test('Bitpanda variable preamble, swaps, staking and withdrawal network fee use exact native amounts',()=>{
 const file=panda([
  bp('FUND',0,{'Transaction Type':'deposit','Asset class':'Fiat',Asset:'EUR','Product ID':'EUR','Amount Asset':'50'}),
  bp('B1',1,{'Transaction Type':'buy','In/Out':'outgoing','Amount Asset':'5'}),
  bp('S1',2,{'Transaction Type':'transfer(stake)','In/Out':'outgoing',omitTax:true}),
  bp('S2',3,{'Transaction Type':'transfer(unstake)',omitTax:true}),
  bp('SWAP',4,{'Transaction Type':'swap','In/Out':'outgoing','Amount Asset':'1'}),
  bp('SWAP',4,{'Transaction Type':'swap',Asset:'BTC','Product ID':'BTC','Amount Asset':'0.001'}),
  bp('C123',5,{'Transaction Type':'withdrawal','In/Out':'outgoing','Amount Asset':'2',Fee:'0.00000001','Fee asset':'ETH',txhash:hash('c')}),
 ],{preamble:Array.from({length:9},(_,i)=>'metadata '+i),headers:[...bitpandaHeaders.slice(0,-1),'txhash','Tax Fiat']});
 assert.equal(file.headerLine,10);
 const receiver=receiveETH(6,hash('c'));
 for(const m of [take(blankModel(),file,receiver).draft,take(restore(take(blankModel(),receiver).draft),file).draft]){
  const m2=restore(m);
  assert.equal(m2.positions.find(p=>p.symbol==='ETH'&&p.accountId===m2.bookings.find(b=>b.type==='buy').accountId).quantityExact,'1.99999999');
  assert.equal(quantity(m2,'BTC'),'0.001');
  assert.equal(m2.bookings.filter(b=>b.type==='transfer').length,2);
  assert.equal(m2.bookings.filter(b=>b.type==='sell'||b.type==='buy').length,1);
  const swap=m2.bookings.filter(b=>b.notes.startsWith('Bitpanda-Swap'));
  assert.deepEqual(swap.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in','0.001'],['deliver_out','1']]);
  assert.equal(new Set(swap.map(b=>b.importSource.fileId)).size,1);
  assert.equal(m2.bookings.find(b=>b.type==='fee').quantityExact,'0.00000001');
  assert.equal(m2.bookings.filter(b=>b.transferGroupId).length,2);
  assert.equal(take(m2,file,receiver).count,0);
 }
});

const order='ORDER Kauf IE00SYNTH001 001234567 Ausf hrung';
const depot=(rows)=>file('depot.csv',nativeFlatexCSV('depot',rows));
const account=(rows)=>file('account.csv',nativeFlatexCSV('account',rows));
test('Flatex 9-digit order reconciliation, exact open difference and no duplicated settlement in both sequences',()=>{
 const d=depot([{5:'2',7:order,9:'10'}]),c=account([{4:order,6:'-21,75000001'}]);
 for(const files of [[d,c],[c,d]]){
  const model=flatexFixture().model,together=take(model,...files).draft;
  const separate=take(restore(take(model,files[0]).draft),files[1]).draft;
  for(const m of [restore(together),restore(separate)]){
   assert.equal(m.positions.find(p=>p.id==='cash').quantityExact,'78.24999999');
   assert.equal(m.positions.find(p=>p.id==='etf').costBasisExact,null);
   const trade=m.bookings.find(b=>b.type==='buy');
   assert.deepEqual([trade.feeEUR,trade.taxEUR,trade.costsVerified],[null,null,false]);
   assert.deepEqual(m.journalEntries.find(e=>e.type==='buy').postings.map(p=>[p.role,p.amountBookEURExact]),
    [['asset','20'],['clearing','-21.75000001'],['clearing','1.75000001']]);
   assert.equal(m.journalEntries.find(e=>e.type==='buy').evidenceIds.length,2);
   assert.deepEqual(portfolioExternalFlows(m),[]);
   assert.equal(take(m,...files).count,0);
  }
 }
});
for(const [debit,basis] of [['-20','20'],['-21,75',null]])
test('Flatex neutral lots, split and migration preserve basis and cash distributions with debit '+debit,()=>{
 const d=depot([{5:'2',7:order,9:'10'}]),c=account([{4:order,6:debit}]);
 const initial=take(flatexFixture().model,d,c).draft;
 const other='IE00SYNTH002';
 const changes=depot([
  ...['Thesaurierung','Ertr gnisaussch ttung','Lagerstellenwechsel'].flatMap((description,i)=>['-2','2'].map((nominal,j)=>
   ({1:'03.01.1999',2:'03.01.1999',5:nominal,7:description,8:'N'+i+j}))),
  {1:'04.01.1999',2:'04.01.1999',5:'-2',7:'Split im Verh ltnis 1:3',8:'S1'},
  {1:'04.01.1999',2:'04.01.1999',5:'6',7:'Split im Verh ltnis 1:3',8:'S2'},
  {1:'05.01.1999',2:'05.01.1999',5:'-6',7:'Fusion 1:0',8:'M1'},
  {1:'05.01.1999',2:'05.01.1999',3:other,5:'6',7:'Fusion 1:1',8:'M2'},
 ]);
 const income=account([{0:'05.01.1999',1:'05.01.1999',4:'Ertr gnisaussch ttung IE00SYNTH001',5:'I1',6:'1,25'}]);
 const m=restore(take(initial,changes,income).draft);
 assert.equal(m.positions.find(p=>p.isin===other).costBasisExact,basis);
 assert.equal(m.positions.find(p=>p.isin===other).quantityExact,'6');
 assert.equal(m.bookings.filter(b=>b.type==='split'||b.type==='merger').length,2);
 assert.equal(m.bookings.filter(b=>b.type==='dividend').length,1);
 assert.deepEqual(portfolioExternalFlows(m),[]);
 assert.equal(take(m,changes,income).count,0);
});

function memoryDB(){
 globalThis.IDBKeyRange??={bound:(lower,upper)=>({lower,upper})};
 let records=new Map();
 const writes=[];
 return {writes,record:()=>structuredClone(records.get('portfolio')),transaction(){
  const next=new Map(records);
  let pending=0,aborted=false;
  const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort());},objectStore(){return {
   count(){return {result:next.size};},
   get(key){
    const request={};pending++;
    queueMicrotask(()=>{
     if(aborted)return;
     request.result=structuredClone(next.get(key));request.onsuccess();
     if(--pending===0&&!aborted){records=next;tx.oncomplete();}
    });
    return request;
   },
   put(value,key){writes.push([key,structuredClone(value)]);next.set(key,structuredClone(value));},
   delete(key){
    if(typeof key==='string')next.delete(key);
    else for(const id of next.keys())if(id>=key.lower&&id<=key.upper)next.delete(id);
   },
  };}};
  return tx;
 }};
}
test('Account deletion D removes the isolated import, preserving an unrelated later booking and immediate undo',async()=>{
 const statement=ledger([{}]),imported=take(blankModel(),statement).draft,accountId=imported.accounts[0].id;
 imported.providers.push(createProvider({id:'manual',name:'Independent'}));
 imported.accounts.push(createAccount({id:'other',providerId:'manual',name:'Other',type:'checking'},imported));
 imported.positions.push(createPosition({id:'eur',providerId:'manual',accountId:'other',name:'EUR',kind:'cash',price:1},imported));
 executeTransaction(imported,{type:'deposit',id:'later',date:'2025-01-09',positionId:'eur',quantity:'15'});
 const db=memoryDB();
 const before=await commitPortfolioRecord(db,{expectedRevision:null,raw:backup(imported),settings:imported.settings});
 const after=await removeImportedAccount(db,{expectedRevision:before.revision,accountId,operationId:'isolated'});
 assert.equal(after.revision,before.revision+1);
 assert.equal(db.writes.length,3);
 assert.deepEqual(await removeImportedAccount(db,{expectedRevision:before.revision,accountId,operationId:'isolated'}),after);
 await assert.rejects(removeImportedAccount(db,{expectedRevision:before.revision,accountId:'other',operationId:'isolated'}),/anderen Tab/);
 assert.equal(db.writes.length,3);
 const m=safeImport(JSON.parse(after.raw)),old=safeImport(JSON.parse(before.raw));
 assert.deepEqual(m.positions,old.positions.filter(p=>p.id==='eur'));
 assert.deepEqual(m.bookings,old.bookings.filter(b=>b.id==='later'));
 assert.deepEqual(m.csvSourceState.links,[]);
 assert.deepEqual(m.csvSourceState.bindings,[]);
 assert.equal(m.csvSourceState.deleted.length,1);
 assert.equal(planBookingFileSelection(m,[statement],{}).count,0);
 const restored=await undoPortfolioBooking(db,{expectedRevision:after.revision,operationId:'isolated'});
 assert.equal(restored.raw,before.raw);
 assert.equal(restored.revision,after.revision+1);
});
test('Account deletion D detaches a transferred lot and preserves the consuming sale and exact remainder',async()=>{
 const linked=restore(take(blankModel(),trade(hash('f')),receiveETH()).draft);
 const incoming=linked.bookings.find(b=>b.transferGroupId&&b.type==='deliver_in');
 const outgoing=linked.bookings.find(b=>b.transferGroupId&&b.type==='deliver_out');
 executeTransaction(linked,{id:'dependent-sale',type:'sell',positionId:incoming.positionId,date:'2025-01-03',quantity:'0.5',unitPrice:'30'});
 const preview=previewImportAccountRemoval(linked,outgoing.accountId);
 assert.equal(preview.incoming,1);
 assert.equal(preview.unknownSales,1);
 const db=memoryDB();
 const before=await commitPortfolioRecord(db,{expectedRevision:null,raw:backup(linked),settings:linked.settings});
 const after=await removeImportedAccount(db,{expectedRevision:before.revision,accountId:outgoing.accountId,operationId:'linked'});
 const detached=safeImport(JSON.parse(after.raw)),position=detached.positions.find(p=>p.id===incoming.positionId);
 assert.equal(position.quantityExact,'1.5');
 assert.equal(position.realizedPnLExact,null);
 assert.equal(lots(detached).get(position.id).lots[0].costBasisExact,null);
 assert.equal(detached.bookings.find(b=>b.id===incoming.id).transferGroupId,undefined);
 assert.equal(detached.bookings.find(b=>b.id==='dependent-sale').quantityExact,'0.5');
 assert.equal((await undoPortfolioBooking(db,{expectedRevision:after.revision,operationId:'linked'})).raw,before.raw);
});

test('Single purchase deletion replays a signed exact shortfall and a later buy covers it',()=>{
 const original=restore(take(blankModel(),trade()).draft),buy=original.bookings.find(b=>b.type==='buy');
 const outgoing=original.bookings.find(b=>b.type==='deliver_out');
 const withoutTransfer=preparePortfolioRemoval(original,{kind:'booking',ids:[outgoing.id]});
 executeTransaction(withoutTransfer,{type:'sell',id:'sale',date:'2025-01-04',positionId:buy.positionId,quantity:'1.5',unitPrice:'30'});
 const effect=previewPortfolioRemoval(withoutTransfer,{kind:'booking',ids:[buy.id]});
 assert.equal(effect.unknownSales,1);
 const m=restore(effect.draft),p=m.positions.find(p=>p.id===buy.positionId);
 assert.equal(p.quantityExact,'-1.51');
 assert.equal(p.realizedPnLExact,null);
 assert.equal(p.costBasisExact,null);
 assert.equal(m.positions.find(p=>p.currency==='EUR'&&p.kind==='cash').quantityExact,'100');
 assert.equal(planBookingFileSelection(m,[trade()],{}).draft,m);
 executeTransaction(m,{type:'buy',id:'cover',date:'2025-01-05',positionId:p.id,quantity:'2',unitPrice:'20'});
 assert.equal(m.positions.find(p=>p.id===buy.positionId).quantityExact,'0.49');
 assert.equal(lots(m).get(p.id).lots[0].costBasisExact,'9.8');
});

test('Position deletion and either single transfer side keep the opposite movement',()=>{
 const input=restore(take(blankModel(),trade(hash('f')),receiveETH()).draft);
 const from=input.bookings.find(b=>b.transferGroupId&&b.type==='deliver_out');
 const to=input.bookings.find(b=>b.transferGroupId&&b.type==='deliver_in');
 for(const [request,survivor] of [
  [{kind:'position',ids:[from.positionId]},to],
  [{kind:'booking',ids:[from.id]},to],
  [{kind:'booking',ids:[to.id]},from],
 ]){
  const m=restore(preparePortfolioRemoval(input,request)),b=m.bookings.find(b=>b.id===survivor.id);
  assert.equal(b.quantityExact,'2');
  assert.equal(b.transferGroupId,undefined);
  assert.equal(lots(m).get(to.positionId).costBasisExact,null);
  assert.ok(replayJournalQuantities(m).ok);
 }
});

test('Kraken USD purchase uses only ledger evidence and retains unknown EUR values',()=>{
 const input=kraken([
  event('fund','01',{type:'deposit',asset:'USD',subclass:'fiat',amount:'100',balance:'100',feecurrency:'USD'}),
  event('trade','02',{type:'trade',asset:'USD',subclass:'fiat',amount:'-60',balance:'39',fee:'1',feecurrency:'USD'}),
  event('trade','02',{type:'trade',asset:'ETH',amount:'3',balance:'3',feecurrency:'ETH'}),
 ]);
 const m=restore(take(blankModel(),input).draft);
 assert.equal(m.positions.find(p=>p.currency==='USD').quantityExact,'39');
 assert.equal(quantity(m,'ETH'),'3');
 assert.equal(m.bookings.find(b=>b.type==='buy').amountExactEUR,null);
 assert.equal(m.bookings.find(b=>b.type==='buy').fxRate,null);
 assert.equal(portfolioExternalFlows(m)[0].amountExactEUR,null);
 assert.equal(take(m,input).count,0);
});

test('Ledger to exchange fallback has a directed 24 hour window',()=>{
 const outgoing=ledger([
  {'Operation Date':date(1),'Currency Ticker':'ETH','Operation Amount':'3'},
  {'Operation Date':date(2),'Currency Ticker':'ETH','Operation Type':'OUT','Operation Amount':'2.01',
   'Operation Fees':'0.01','Operation Hash':hash('e')},
 ]);
 const incoming=time=>kraken([event('receive','15',{time,type:'deposit',asset:'ETH',amount:'2',balance:'2',feecurrency:'ETH'})]);
 const edge=take(blankModel(),outgoing,incoming('2025-01-02 02:00:00'));
 assert.equal(edge.linkedTransfers,0);assert.equal(edge.transferProposals[0].candidateIds.length,1);
 assert.equal(take(blankModel(),outgoing,incoming('2025-01-02 02:00:01')).linkedTransfers,0);
 assert.equal(take(blankModel(),outgoing,incoming('2025-01-01 01:59:59')).linkedTransfers,0);
});

test('A later candidate cannot overwrite a previously stored hashless transfer',()=>{
 const source=trade(),first=receiveETH(),second=receiveETH(5,hash('e'),{'Account xpub':'other-owner'});
 const original=take(blankModel(),source,first),proposal=original.transferProposals[0];
 assert.equal(original.linkedTransfers,0);
 const explicit=planBookingFileSelection(blankModel(),[source,first],{transfers:{[proposal.outgoingIds[0]]:proposal.candidateIds[0]}});
 const legacy=restore(explicit.draft);
 // Older releases stored the identical member digest under the automatic group prefix.
 for(const b of legacy.bookings.filter(b=>b.transferGroupId)){
  const entry=legacy.journalEntries.find(e=>e.id===b.journalEntryId);
  b.transferGroupId=entry.transferGroupId=b.transferGroupId.replace('csv-transfer-confirmed-','csv-transfer-');
  b.importSource.ownedSnapshot=bookingOwnership(legacy,b);
 }
 const members=m=>m.bookings.filter(b=>b.transferGroupId).map(b=>[b.id,b.transferGroupId]).sort();
 const later=take(restore(legacy),second);
 assert.equal(members(legacy).length,2);
 assert.deepEqual(members(later.draft),members(legacy));
 assert.equal(lots(later.draft).get(legacy.bookings.find(b=>b.type==='deliver_in'&&b.transferGroupId).positionId).costBasisExact,'40');
});

test('Account deletion rejects a stale CAS, then the current revision detaches the new dependency',async()=>{
 const source=trade(),target=receiveETH();
 const initial=take(blankModel(),target).draft,accountId=initial.accounts[0].id;
 assert.equal(previewImportAccountRemoval(initial,accountId).incoming,0);
 const db=memoryDB();
 const before=await commitPortfolioRecord(db,{expectedRevision:null,raw:backup(initial),settings:initial.settings});
 const after=take(restore(initial),source).draft;
 const current=await commitPortfolioRecord(db,{expectedRevision:before.revision,raw:backup(after),settings:after.settings});
 await assert.rejects(removeImportedAccount(db,{expectedRevision:before.revision,accountId}),/anderen Tab/);
 assert.deepEqual(db.record(),current);
 assert.equal(db.writes.length,2);
 const removed=await removeImportedAccount(db,{expectedRevision:current.revision,accountId,operationId:'fresh'});
 assert.equal(safeImport(JSON.parse(removed.raw)).bookings.find(b=>b.type==='deliver_out').transferGroupId,undefined);
});

test('Flatex single sale keeps the shortfall from gross open after late settlement',()=>{
 const order='ORDER Verkauf IE00SYNTH001 001234568';
 const d=depot([{1:'03.01.1999',2:'03.01.1999',5:'-1',7:order,8:'SALE',9:'12'}]);
 const c=account([{0:'03.01.1999',1:'03.01.1999',4:order,5:'CASH-SALE',6:'11,24999999'}]);
 const holding=take(flatexFixture().model,depot([{5:'2',7:'ORDER Kauf IE00SYNTH001 001234567',9:'10'}]),
  account([{4:'ORDER Kauf IE00SYNTH001 001234567',6:'-20'}])).draft;
 for(const [first,last] of [[d,c],[c,d]]){
  const m=restore(take(restore(take(holding,first).draft),last).draft);
  const sale=m.bookings.find(b=>b.type==='sell');
  assert.deepEqual([sale.feeEUR,sale.taxEUR,sale.costsVerified],[null,null,false]);
  assert.deepEqual(m.journalEntries.find(j=>j.id===sale.journalEntryId).postings.map(p=>[p.role,p.amountBookEURExact]),
   [['asset','-12'],['clearing','11.24999999'],['clearing','0.75000001']]);
  assert.equal(m.positions.find(p=>p.id==='etf').realizedPnLExact,null);
  assert.equal(m.positions.find(p=>p.id==='cash').quantityExact,'91.24999999');
 }
});

test('All six native profiles give the same journal quantities and source bindings in all 720 file orders',()=>{
 const depotFile=depot([{5:'2',7:order,9:'10'}]),accountFile=account([
  {0:'01.01.1999',1:'01.01.1999',4:'Einzahlung Girokonto',5:'FUNDING',6:'100'},
  {4:order,6:'-21,75'},
 ]);
 const ledgerFile=ledger([{'Operation Amount':'0.0124'},{
  'Operation Date':date(4),'Currency Ticker':'ETH','Operation Amount':'2','Operation Hash':hash('f'),
 }]);
 const bittr=file('bittr.csv','Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp\n'+
  'EUR,500,9,0.0125,0.0001,0.0124,'+txid+',2025-01-01 11:00:00Z');
 const bitpanda=panda([bp('REWARD',1,{'Amount Asset':'0.125'})]);
 const inputs=[depotFile,accountFile,trade(hash('f')),ledgerFile,bittr,bitpanda];
 const model=blankModel();
 const econ=m=>({
  positions:m.positions.map(p=>[p.id,p.quantityExact,p.costBasisExact]).sort(),
  bindings:m.csvSourceState.bindings.map(b=>[b.key,b.accountId,b.positionId]).sort(),
  transfers:m.bookings.filter(b=>b.transferGroupId).map(b=>[b.id,b.transferGroupId]).sort(),
  flows:portfolioExternalFlows(m).map(flow=>flow.amountExactEUR).sort(),
 });
 const expected=econ(take(model,...inputs).draft);
 assert.ok(expected.positions.some(([,quantity,basis])=>quantity==='0.0124'&&basis==='500'));
 assert.ok(expected.positions.some(([,quantity,basis])=>quantity==='2'&&basis==='40'));
 assert.ok(expected.positions.some(([,quantity,basis])=>quantity==='2'&&basis===null));
 assert.deepEqual(expected.flows,['100','100','500']);
 function *permutations(rest,head=[]){
  if(!rest.length){yield head;return;}
  for(const [index,item] of rest.entries())yield* permutations(rest.filter((_,i)=>i!==index),[...head,item]);
 }
 let count=0;
 for(const permutation of permutations(inputs)){
  assert.deepEqual(econ(take(model,...permutation).draft),expected);
  count++;
 }
 assert.equal(count,720);
});

test('An inline transfer choice is replayable and stays bound if more receipts arrive',()=>{
 const first=receiveETH(),second=receiveETH(5,hash('e'),{'Account xpub':'another-owned-key'});
 const files=[trade(),first,second];
 const m=blankModel(),pending=planBookingFileSelection(m,files,{});
 assert.equal(pending.transferProposals.length,1);
 assert.equal(pending.draft.bookings.some(b=>['deliver_in','deliver_out'].includes(b.type)),false);
 const proposal=pending.transferProposals[0];
 const resolved=planBookingFileSelection(m,files,{transfers:{[proposal.outgoingIds[0]]:proposal.candidateIds[0]}});
 assert.equal(resolved.transferProposals.length,0);
 const saved=restore(resolved.draft);
 const links=saved.bookings.filter(b=>b.transferGroupId).map(b=>[b.id,b.transferGroupId]);
 const third=receiveETH(6,hash('d'),{'Account xpub':'a-third-owned-key'});
 const updated=restore(planBookingFileSelection(saved,[third],{}).draft);
 assert.deepEqual(updated.bookings.filter(b=>b.transferGroupId).map(b=>[b.id,b.transferGroupId]),links);
});

test('Removing a split or a merger restores the original lots and books a later sale with missing basis',()=>{
 const make=()=>{
  const model=blankModel(),provider=createProvider({name:'Eigenes Depot',type:'broker'});
  model.providers.push(provider);
  const account=createAccount({providerId:provider.id,name:'Depot',type:'securities'},model);
  model.accounts.push(account);
  for(const id of ['original','target'])model.positions.push(createPosition({
   id,providerId:provider.id,accountId:account.id,name:id,kind:'stock',price:'12',
  },model));
  executeTransaction(model,{id:'buy-before-conversion',positionId:'original',type:'buy',date:'2025-01-01',quantity:'2',unitPrice:'10'});
  return model;
 };
 for(const type of ['split','merger']){
  const model=make(),positionId=type==='split'?'original':'target';
  const action=type==='split'?{quantity:'1',ratioNumerator:'3',ratioDenominator:'1'}:
   {quantity:'2',targetPositionId:'target',targetQuantity:'6'};
  executeTransaction(model,{id:'conversion',type,date:'2025-01-02',positionId:'original',...action});
  executeTransaction(model,{id:'sale-after-conversion',type:'sell',date:'2025-01-03',positionId,quantity:'4',unitPrice:'15'});
  const effect=previewPortfolioRemoval(restore(model),{kind:'booking',ids:['conversion']});
  assert.equal(effect.unknownSales,1);
  const current=restore(effect.draft);
  assert.equal(current.positions.find(p=>p.id===positionId).quantityExact,type==='split'?'-2':'-4');
  assert.equal(current.positions.find(p=>p.id===positionId).realizedPnLExact,null);
  assert.equal(current.bookings.find(b=>b.id==='sale-after-conversion').amountExactEUR,'60');
  if(type==='merger')assert.equal(lots(current).get('original').lots[0].costBasisExact,'20');
 }
});

test('Detaching an older transferred lot preserves its FIFO order relative to local purchases',()=>{
 const incomingDate='2025-01-03T01:00:00Z';
 const initial=restore(take(blankModel(),ledger([{
  'Operation Date':'2025-01-02T00:00:00Z','Currency Ticker':'ETH','Operation Amount':'1',
  'Operation Type':'REWARD','Operation Hash':hash('a'),
 }])).draft);
 const targetPosition=initial.positions.find(p=>p.symbol==='ETH');
 executeTransaction(initial,{type:'buy',id:'local-buy',positionId:targetPosition.id,date:'2025-01-02',quantity:'1',unitPrice:'30'});
 const source=trade(hash('f')),into=receiveETH(4,hash('f'),{'Operation Date':incomingDate});
 const model=restore(take(initial,source,into).draft);
 const withdrawal=model.bookings.find(b=>b.transferGroupId&&b.type==='deliver_out');
 const received=model.bookings.find(b=>b.transferGroupId&&b.type==='deliver_in');
 assert.equal(received.positionId,targetPosition.id);
 executeTransaction(model,{type:'sell',id:'later',positionId:targetPosition.id,date:'2025-01-04',quantity:'0.5',unitPrice:'40'});
 const result=restore(preparePortfolioRemoval(model,{kind:'account',ids:[withdrawal.accountId]}));
 const currentLots=lots(result).get(targetPosition.id);
 assert.deepEqual(currentLots.lots.map(lot=>[lot.date,lot.quantityExact,lot.costBasisExact]),
  [['2025-01-01','1.5',null],['2025-01-02','1','30'],['2025-01-02','1',null]]);
 assert.equal(currentLots.realizedPnLExact,null);
});

test('Deleting a historical joint transfer gives the surviving movement its own identity',()=>{
 const m=blankModel(),provider=createProvider({name:'Eigenes Portfolio',type:'wallet'});
 m.providers.push(provider);
 for(const id of ['from','to']){
  const account=createAccount({id:'account-'+id,providerId:provider.id,name:id,type:'wallet'},m);
  m.accounts.push(account);
  m.positions.push(createPosition({id,name:id,providerId:provider.id,accountId:account.id,kind:'crypto',symbol:'ETH',coinId:'ethereum'},m));
 }
 executeTransaction(m,{id:'opening',positionId:'from',type:'buy',date:'2025-01-01',quantity:'2',unitPrice:'10'});
 executeTransaction(m,{id:'joint',positionId:'from',targetPositionId:'to',type:'transfer',date:'2025-01-02',quantity:'1'});
 const plan=previewPortfolioRemoval(m,{kind:'booking',ids:['joint']});
 const result=restore(plan.draft);
 assert.equal(plan.incoming,1);
 assert.ok(!result.bookings.some(b=>b.id==='joint'));
 assert.equal(result.positions.find(p=>p.id==='from').quantityExact,'2');
 const remaining=result.bookings.find(b=>b.positionId==='to');
 assert.equal(remaining.type,'deliver_in');
 assert.equal(remaining.quantityExact,'1');
 assert.equal(lots(result).get('to').lots[0].costBasisExact,null);
});

test('Ledger: one native fee owner across debit roles, files, restore and conflicting reimports',()=>{
 const opening={'Operation Date':date(1),'Operation Amount':'3'};
 const out={'Operation Date':date(2),'Operation Type':'OUT','Operation Hash':hash('b'),'Operation Amount':'1.1','Operation Fees':'0.1'};
 const fee={...out,'Operation Type':'FEES','Operation Amount':'0.1'};
 const base=restore(take(blankModel(),ledger([opening])).draft);
 const review=(m,rows)=>planBookingFileSelection(m,[ledger(rows)],{});
 for(const type of ['OUT','DELEGATE','UNDELEGATE','WITHDRAW_UNBONDED']){
  const owner={...out,'Operation Type':type};
  for(const other of [fee,{...fee,'Operation Fees':''},{...fee,'Operation Amount':''}]){
   const files=[ledger([other,other],'a.csv'),ledger([owner],'b.csv')];
   const saved=restore(take(base,...files).draft);
   assert.equal(quantity(saved,'BTC'),type==='OUT'?'1.9':'2.9');
   assert.equal(saved.bookings.filter(b=>b.type==='fee').length,1);
   assert.equal(take(saved,...files.reverse()).draft,saved);
   assert.equal(take(saved,ledger([owner])).draft,saved);
   for(const change of [fee,{...fee,'Operation Date':date(3)},{...fee,'Operation Hash':hash('B')}]){
    assert.equal(review(saved,[change]).draft,saved);
   }
  }
  for(const conflict of [{'Operation Amount':'0.2'},{'Operation Fees':'0.2'},{'Operation Date':date(3)},{Status:'Failed'}]){
   const result=review(base,[owner,{...fee,...conflict}]);
   assert.equal(result.draft,base);
   assert.match(result.findings[0].reason,/Gebührenbeleg/);
  }
 }
 const only=restore(take(base,ledger([fee])).draft);
 assert.equal(review(only,[out]).draft,only);
 assert.equal(review(base,[{...fee,'Operation Fees':''}]).draft,base);
 const mixed=review(base,[out,{...fee,'Operation Amount':'0.2'},
  {...opening,'Operation Date':date(3),'Operation Hash':hash('c'),'Operation Type':'REWARD'}]);
 assert.deepEqual(mixed.draft.bookings.map(b=>b.type).sort(),['deliver_in','reward']);
 assert.equal(mixed.findings.length,1);
});

test('Ledger fee ownership respects legacy IDs, removed accounts, binding, denomination and liquid swap atomicity',()=>{
 const input={'Operation Date':date(1),'Operation Amount':'3'};
 const out={'Operation Date':date(2),'Operation Type':'OUT','Operation Hash':hash('b'),'Operation Amount':'1.1','Operation Fees':'0.1'};
 const fee={...out,'Operation Type':'FEES','Operation Amount':'0.1'};
 const base=restore(take(blankModel(),ledger([input])).draft);
 const review=(m,rows)=>planBookingFileSelection(m,[ledger(rows)],{});
 const saved=restore(take(base,ledger([out])).draft);
 const removed=restore(preparePortfolioRemoval(saved,{kind:'account',ids:[saved.positions[0].accountId]}));
 assert.match(review(removed,[fee]).findings[0].reason,/Gelöschter Gebührenbeleg/);
 const {scopeId,timestamp,type,txid}=ledger([out]).document.operations[0];
 const oldId=sourceDigest(JSON.stringify([scopeId,timestamp,type,txid]));
 for(const b of saved.bookings.filter(b=>b.type!=='deliver_in')){
  const s=b.importSource;
  s.externalId=s.externalId.replace(s.fileId,oldId);
  s.fileId=oldId;
 }
 const legacy=restore(saved);
 assert.equal(take(legacy,ledger([fee,out])).draft,legacy);
 assert.match(review(legacy,[fee]).findings[0].reason,/anderen Operation/);
 for(const row of [out,fee]){
  const changed=review(legacy,[{...row,'Operation Date':date(4),'Operation Hash':hash('B')}]);
  assert.equal(changed.draft,legacy);
  assert.match(changed.findings[0].reason,/gespeicherten Abgang/);
 }
 const edited=structuredClone(base);
 Object.assign(edited.positions[0],{symbol:'ETH',coinId:'ethereum'});
 assert.match(review(edited,[out]).findings[0].reason,/gebundene BTC-Konto/);
 for(const [rows,reason] of [
  [[out,{...fee,'Account xpub':'different-owner'}],/Konto/],
  [[{...fee,'Operation Fees':'0.000000001','Operation Amount':'0.000000001'}],/Netzwerkeinheit/],
  [[{...out,'Currency Ticker':'LINK'}],/Gebührenwährung/],
  [[{...out,'Currency Ticker':'ETH'},{...fee,'Currency Ticker':'ETH','Operation Fees':'0.2'},
    {...input,'Currency Ticker':'stETH','Operation Date':date(2),'Operation Hash':hash('b')}],/widerspricht/],
 ]){
  const result=review(base,rows);
  assert.equal(result.draft,base);
  assert.match(result.findings[0].reason,reason);
 }
});

for(const type of ['OUT','FEES']){
 test('Ledger partial preview keeps independent income when '+type+' lacks a fee',()=>{
  const model=blankModel();
  const input=ledger([
   {'Operation Date':date(1),'Operation Type':type,'Operation Amount':'0.1','Operation Fees':'','Operation Hash':hash('b')},
   {'Operation Date':date(2),'Operation Type':'REWARD','Operation Amount':'0.3','Operation Fees':'0','Operation Hash':hash('c')},
  ]);
  const partial=planBookingFileSelection(model,[input],{});
  assert.deepEqual(partial.draft.bookings.map(b=>b.type),['reward']);
  assert.equal(quantity(partial.draft,'BTC'),'0.3');
  assert.equal(partial.findings.length,1);
  assert.match(partial.findings[0].reason,/Gebühr oder Nullgebühr nicht belegt/);
  assert.equal(planBookingFileSelection(restore(partial.draft),[input],{}).count,0);
  const strict=planBookingFileSelection(model,[input]);
  assert.equal(strict.draft,model);
  assert.match(strict.reports[0].blocked,/Gebühr oder Nullgebühr nicht belegt/);
 });
}

for(const [base,token] of [['ETH','stETH'],['AVAX','sAVAX'],['stETH','ETH'],['sAVAX','AVAX']]){
 test('Ledger liquid staking owns both legs across split reimports: '+base+' to '+token,()=>{
  const opening={'Operation Date':date(1),'Currency Ticker':base,'Operation Amount':'4'};
  const out={'Operation Date':date(2),'Currency Ticker':base,'Operation Type':'OUT','Operation Amount':'2','Operation Fees':'0','Operation Hash':hash('b')};
  const into={...out,'Operation Type':'IN','Currency Ticker':token,'Account xpub':'synthetic-target','Operation Amount':'1.9'};
  const start=restore(take(blankModel(),ledger([opening])).draft);
  const review=(model,rows)=>planBookingFileSelection(model,[ledger(rows)],{});
  const pair=restore(take(start,ledger([into],'a.csv'),ledger([out],'b.csv')).draft);
  assert.equal(quantity(pair,base.toUpperCase()),'2');
  assert.equal(quantity(pair,token.toUpperCase()),'1.9');
  assert.equal(take(pair,ledger([out,into])).draft,pair);
  const held=(model,rows)=>{
   const plan=review(model,rows);
   assert.equal(plan.count,0);
   assert.equal(plan.draft,model);
   assert.match(plan.findings[0].reason,/Liquid Staking/);
  };
  held(pair,[into]);
  const old=structuredClone(pair),swap=old.bookings.find(b=>b.type==='swap');
  const entry=old.journalEntries.find(j=>j.id===swap.journalEntryId);
  assert.equal(entry.evidenceIds.length,3);
  entry.evidenceIds.pop();
  swap.importSource.ownedSnapshot=bookingOwnership(old,swap);
  const legacy=restore(old);
  held(legacy,[into]);
  assert.equal(take(legacy,ledger([into,out])).draft,legacy);
  const removed=restore(preparePortfolioRemoval(pair,{kind:'booking',ids:[swap.id]}));
  held(removed,[into]);
  held(removed,[{...into,'Operation Date':date(5)}]);
  held(pair,[{...into,'Operation Date':date(3),'Operation Hash':hash('B')}]);
  held(pair,[{...into,'Operation Amount':'3'}]);
  const received=restore(take(start,ledger([into])).draft);
  held(received,[out,into]);
  held(start,[out,{...into,'Operation Date':date(3)}]);
  held(start,[out,{...into,Status:'Failed'}]);
  held(start,[out,{...into,'Operation Fees':'0.2'}]);
  held(start,[out,into,{...into,'Account xpub':'other-target'}]);
  const mixed=review(start,[out,into,{...into,'Operation Amount':'2'},
   {...opening,'Operation Date':date(4),'Operation Hash':hash('c'),'Operation Type':'REWARD'}]);
  assert.equal(mixed.count,1);
  assert.equal(mixed.draft.bookings[0].type,'reward');
  assert.equal(mixed.findings.length,1);
 });
}
