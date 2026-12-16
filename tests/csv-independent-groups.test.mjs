import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {csvIntakeMarkup,nativeImportPreview} from '../src/shared-import-ui.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {rd6Cases,rd6Documents,boundaryCash,boundaryPortfolio,sameDayOrders} from './ap43-rd6-flatex-fixture.mjs';
import {bittr,ledger,independentWalletFile,csvFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {rewards} from './ap43-rd5-kraken-diagnosis-fixture.mjs';

const plan=(model,files)=>planBookingFileSelection(model,rd6Documents(files),{accounts:{},transfers:{}});

test('an unbacked Ledger gross debit cannot strand a fee or prevent an independent BTC link',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const wallet=independentWalletFile();
 for(const files of [[bittr,wallet],[wallet,bittr]]){
  const preview=plan(model,files);
  assert.equal(JSON.stringify(model),before);
  assert.equal(preview.count,7);
  assert.equal(preview.linkedTransfers,1);
  assert.equal(preview.findings.length,2);
  assert.equal(preview.findings[1].dependsOn,preview.findings[0].id);
  assert.equal(preview.draft.positions.some(p=>p.symbol==='AVAX'),false);
  assert.ok(ledgerQuantityAudit(preview.draft).ok);
  const restored=safeImport(JSON.parse(backup(preview.draft)));
  assert.equal(plan(restored,files).count,0);
  const opening=ledger('Earlier.csv',[{'Currency Ticker':'AVAX','Operation Amount':'2.95',
   'Operation Date':'2024-12-31T00:00:00.000Z','Operation Hash':'e'.repeat(64)}]);
  const partial=plan(restored,[opening,wallet]);
  assert.equal(partial.count,1);
  assert.equal(partial.draft.positions.find(p=>p.symbol==='AVAX').quantityExact,'2.95');
  assert.equal(partial.findings.length,2);
 }
});

test('a flatex debit with no opening cash keeps both order legs pending',()=>{
 const model=blankModel();
 const result=plan(model,rd6Cases.pair);
 assert.equal(result.count,0);
 assert.equal(result.draft,model);
 assert.match(result.findings[0].reason,/Kontostand/);
});

test('a long Kraken balance gap shows the cause and dependent groups without seeding any stock',()=>{
 const rows=Array.from({length:24},(_,i)=>({...rewards[0],txid:'SYN-'+i,refid:'SYN-'+i,
  time:'1999-02-03 11:12:'+String(i).padStart(2,'0'),amount:'1',fee:'0',balance:String(i+11)}));
 const docs=rd6Documents([csvFile('Kraken.csv',krakenCSV(rows))]);
 const model=blankModel(),preview=planBookingFileSelection(model,docs,{});
 assert.equal(preview.count,0);
 assert.equal(preview.findings.length,24);
 const review=nativeImportPreview(model,preview,docs,{retained:new Set(),transfers:{}});
 assert.equal(review.open,24);
 assert.deepEqual([review.review.groups,review.review.findings,review.review.providers[0].followups],[1,24,23]);
 assert.match(review.markup,/23 × Kraken · Zuerst die offenen Vorgänger/);
 assert.match(review.markup,/1 × Kraken · Frühere Kontobewegungen/);
 assert.equal((review.markup.match(/data-import-group/g)??[]).length,24);
});

const avax=(hash,hour,type,amount)=>({
 'Operation Date':'2025-01-01T'+hour+':00:00.000Z','Currency Ticker':'AVAX','Operation Type':type,
 'Operation Amount':amount,'Operation Fees':type==='OUT'?'0.1':'0','Operation Hash':hash.repeat(64),
});

test('Ledger reserves simultaneous gross debits together, never by hash or CSV order',()=>{
 const opening=avax('a','08','IN','3');
 const first=avax('b','09','OUT','2'),second=avax('c','09','OUT','1.1');
 const start=plan(blankModel(),[bittr,ledger('Earlier.csv',[{},opening])]).draft;
 const prior=safeImport(JSON.parse(backup(start))),before=JSON.stringify(prior);
 assert.equal(new Set(prior.journalEntries.map(j=>j.transferGroupId).filter(Boolean)).size,1);
 for(const rows of [[first,second],[second,first]]){
  const insufficient=plan(prior,[ledger('Debits.csv',rows)]);
  assert.equal(insufficient.draft,prior);
  assert.equal(insufficient.findings.length,2);
  const enough=plan(prior,[ledger('Debits.csv',rows.map(r=>r===first?{...first,'Operation Amount':'1.9'}:r))]);
  assert.equal(enough.count,4);
  assert.equal(enough.draft.positions.find(p=>p.symbol==='AVAX').quantityExact,'0');
  assert.equal(enough.draft.bookings.filter(b=>b.type==='fee').length,2);
  assert.ok(ledgerQuantityAudit(enough.draft).ok);
  const restored=safeImport(JSON.parse(backup(enough.draft)));
  assert.deepEqual(restored.journalEntries.filter(j=>j.transferGroupId),prior.journalEntries.filter(j=>j.transferGroupId));
 }
 const sequential=plan(prior,[ledger('Later.csv',[first,avax('c','10','OUT','1.1')])]);
 assert.equal(sequential.count,2);
 assert.equal(sequential.draft.positions.find(p=>p.symbol==='AVAX').quantityExact,'1');
 assert.equal(JSON.stringify(prior),before);
});

test('a same-time or future credit cannot cover a Ledger debit, including after reload',()=>{
 for(const [credit,debit] of [['a','b'],['b','a']]){
  const opening=avax(credit,'10','IN','3'),out=avax(debit,'10','OUT','2');
  const simultaneous=plan(blankModel(),[ledger('Simultaneous.csv',[opening,out])]);
  assert.equal(simultaneous.count,0);
  assert.equal(simultaneous.findings.length,2);
  const previous=plan(blankModel(),[ledger('Opening.csv',[opening])]).draft;
  for(const time of ['09','10']){
   const earlier=plan(safeImport(JSON.parse(backup(previous))),[bittr,ledger('Earlier.csv',[{},avax(debit,time,'OUT','2')])]);
   assert.equal(earlier.count,7);
   assert.equal(earlier.linkedTransfers,1);
   assert.equal(earlier.draft.positions.find(p=>p.symbol==='AVAX').quantityExact,'3');
   assert.match(earlier.findings[0].reason,/Zeitpunkt/);
  }
 }
});

import {rd6Baseline,isin,otherIsin} from './ap43-rd6-flatex-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {bitpanda,kraken} from './p0-multi-csv-fixture.mjs';
import {sourceUnmodified} from '../src/import-identity.js';

const statement=(type,rows)=>csvFile(type+'.csv',nativeFlatexCSV(type,rows));
const movement=(id,text,amount,date='05.02.2001')=>({0:date,1:date,4:text,5:id,6:amount,9:'RD6-TEST-KONTO'});
const purchase=(ref,asset,date='06.02.2001')=>{
 const order='ORDER Kauf '+asset+' '+ref;
 return [{1:date,2:date,3:asset,4:'Testfonds '+asset,5:'6',7:order,8:'D'+ref,9:'10',12:'RD6-TEST-DEPOT'},
  movement('C'+ref,order,'-60',date)];
};
const pairFiles=orders=>[statement('depot',orders.map(o=>o[0])),statement('account',orders.map(o=>o[1]))];

test('flatex does not choose between simultaneous unfunded purchases by bank reference',()=>{
 const first=purchase('770000001',isin),second=purchase('770000002',otherIsin);
 for(const orders of [[first,second],[second,first]]){
  const start=rd6Baseline(),preview=plan(start,pairFiles(orders));
  assert.equal(preview.draft,start);
  assert.equal(preview.findings.length,2);
 }
 const start=rd6Baseline(),later=purchase('770000002',otherIsin,'07.02.2001');
 const preview=plan(start,pairFiles([later,first]));
 assert.equal(preview.count,2);
 assert.equal(preview.draft.positions.find(p=>p.kind==='cash').quantityExact,'30');
 assert.ok(preview.draft.journalEntries.some(e=>e.flatexOrderCashBookingId&&e.date==='2001-02-06'));
 assert.equal(preview.draft.positions.some(p=>p.isin===otherIsin),false);
 assert.ok(ledgerQuantityAudit(safeImport(JSON.parse(backup(preview.draft)))).ok);
});

test('flatex reserves unsupported cash outflows, never spends uncertain credits and retains independent interest',()=>{
 const [execution,settlement]=purchase('770000003',isin);
 for(const text of ['Thesaurierung','Unbekannter Umsatz']){
  for(const [amount,books,cash] of [['-31',1,'92'],['-29',3,'32'],['0',3,'32'],['18',3,'32']]){
   const rows=[movement('U',text,amount),settlement,movement('I','Zinsgutschrift','2','08.02.2001')];
   const docs=[statement('depot',[execution]),statement('account',rows)];
   const start=rd6Baseline(),before=backup(start);
   const result=plan(start,docs);
   assert.equal(result.count,books,text+' '+amount+' '+JSON.stringify(result.findings));
   assert.equal(result.draft.positions.find(p=>p.kind==='cash').quantityExact,cash);
   const wallet=result.draft.positions.find(p=>p.kind==='cash');
   assert.equal(wallet.cashOpenFrom,amount==='0'?undefined:'2001-02-05');
   assert.equal(result.reports.some(r=>r.cashReview?.length),amount!=='0');
   assert.equal(result.draft.externalCashFlows.length,start.externalCashFlows.length);
   assert.ok(result.draft.bookings.every(b=>b.importSource.externalId!=='U'&&sourceUnmodified(result.draft,b)));
   assert.equal(backup(start),before);
   const restored=safeImport(JSON.parse(backup(result.draft)));
   assert.equal(plan(restored,[statement('account',rows.reverse()),docs[0]]).count,0);
   assert.ok(ledgerQuantityAudit(restored).ok);
  }
  const files=[statement('depot',[execution]),statement('account',[movement('U',text,'100'),settlement,
   movement('I','Zinsgutschrift','2','08.02.2001')])];
  const result=plan(blankModel(),files);
  assert.deepEqual(result.draft.bookings.map(b=>b.type),['interest']);
  assert.equal(result.draft.positions[0].quantityExact,'2');
 }
});

test('new Bitpanda positions preserve existing journal sequence, transfer proofs and ownership after restore',()=>{
 const start=plan(blankModel(),[bittr,ledger('BTC.csv',[{}])]).draft;
 const before=backup(start);
 const result=plan(start,[bitpanda,kraken()]);
 assert.equal(result.count,5);
 const restored=safeImport(JSON.parse(backup(result.draft)));
 assert.deepEqual(restored.journalEntries.slice(0,start.journalEntries.length),start.journalEntries);
 assert.ok(restored.bookings.every(b=>sourceUnmodified(restored,b)));
 assert.equal(new Set(restored.journalEntries.map(j=>j.sequence)).size,restored.journalEntries.length);
 assert.equal(backup(start),before);
 assert.equal(plan(restored,[kraken(),bitpanda]).draft,restored);
});

test('duplicate counters include overlapping identical source documents while conflicts remain open',()=>{
 for(const [input,count,duplicates] of [[bitpanda,1,1],[bittr,6,2],[ledger('BTC.csv',[{}]),1,1],[kraken(),4,4]]){
  const start=blankModel(),documents=rd6Documents([input,input]);
  const preview=planBookingFileSelection(start,documents,{});
  const ui=nativeImportPreview(start,preview,documents,{retained:new Set(),transfers:{}});
  assert.equal(preview.count,count,input.name);
  assert.equal(ui.duplicates,duplicates,input.name);
  assert.equal(ui.open,0);
 }
 const btc=ledger('BTC.csv',[{}]),changed=ledger('Correction.csv',[{'Operation Amount':'0.123'}]);
 const start=blankModel(),documents=rd6Documents([btc,changed]);
 const preview=planBookingFileSelection(start,documents,{});
 const ui=nativeImportPreview(start,preview,documents,{retained:new Set(),transfers:{}});
 assert.equal(preview.draft,start);
 assert.equal(ui.duplicates,0);
 assert.ok(ui.open>0);
});

test('flatex cash is never replayed over a closing or ambiguous opening',()=>{
 for(const boundary of ['start','end','unknown']){
  const prior=boundaryPortfolio(boundary),before=backup(prior);
  const result=plan(prior,[boundaryCash]);
  assert.equal(backup(prior),before);
  assert.equal(result.count,boundary==='start'?1:0,JSON.stringify(result.findings));
  assert.equal(result.draft.positions[0].quantityExact,boundary==='start'?'200':'100');
  if(boundary!=='start'){
   assert.equal(result.draft,prior);
   assert.match(result.findings[0].reason,boundary==='end'?/Eröffnungsbestand enthalten/:/Überlappung/);
  }
  assert.equal(plan(safeImport(JSON.parse(backup(result.draft))),[boundaryCash]).count,0);
 }
});

test('a uniquely covered flatex sale follows its only possible purchase regardless of TA identifiers',()=>{
 for(const saleFirst of [false,true])for(const reverse of [false,true]){
  const files=sameDayOrders(saleFirst,reverse),preview=plan(blankModel(),files);
  assert.equal(preview.count,5,JSON.stringify(preview.findings));
  const restored=safeImport(JSON.parse(backup(preview.draft)));
  const asset=restored.positions.find(p=>p.isin===isin);
  assert.deepEqual([asset.quantityExact,asset.costBasisExact,asset.realizedPnLExact],['1',null,null]);
  assert.equal(restored.positions.find(p=>p.kind==='cash').quantityExact,'93');
  assert.equal(plan(restored,files).draft,restored);
  const ambiguous=plan(blankModel(),sameDayOrders(saleFirst,reverse,true));
  assert.equal(ambiguous.count,7);
  const other=safeImport(JSON.parse(backup(ambiguous.draft)));
  const stock=other.positions.find(p=>p.isin===isin);
  assert.deepEqual([stock.quantityExact,stock.costBasisExact,stock.realizedPnLExact],['3',null,null]);
  assert.equal(other.positions.find(p=>p.kind==='cash').quantityExact,'63');
  assert.equal(plan(other,files).count,0);
 }
});

import {deferredPair,depot,flatexCash} from './p0-multi-csv-fixture.mjs';
test('a later saved wallet receipt cannot release a pending Kraken transfer, fee or sale on reverse reimport',()=>{
 for(const out of [true,false]){
  const files=[...deferredPair(out),bitpanda,depot,flatexCash,bittr];
  const before=blankModel(),expected=plan(before,files);
  assert.equal(expected.transferProposals.length,1);
  assert.equal(expected.count,out?12:13,JSON.stringify(expected.reports));
  const projection=m=>m.bookings.map(b=>[b.id,b.type,b.quantityExact,b.amountExactEUR,b.importSource.sourceId]);
  const reversed=plan(before,[...files].reverse());
  assert.deepEqual(projection(reversed.draft),projection(expected.draft));
  assert.deepEqual(expected.draft.bookings.filter(b=>b.importSource.sourceId==='kraken-uh03-v1').map(b=>b.type).sort(),out?[]:['buy','deposit']);
  const saved=safeImport(JSON.parse(backup(expected.draft))),original=backup(saved);
  assert.ok(saved.bookings.every(b=>sourceUnmodified(saved,b)));
  for(const docs of [files,[...files].reverse()]){
   const again=plan(saved,docs);
   assert.equal(again.count,0,JSON.stringify(again.reports));
   assert.equal(again.evidenceUpdates,0);
   assert.equal(again.draft,saved);
   assert.ok(again.findings.some(f=>f.reason.includes('Transfer-Gegenbeleg')));
   assert.equal(backup(saved),original);
  }
  const fresh=ledger('New.csv',[avax('2','10','IN','9')]);
  assert.equal(plan(saved,[...files,fresh]).count,1);
 }
});

test('a late transfer can be confirmed across independent later receipts, never over protected closures',()=>{
 for(const out of [false,true]){
  const [wallet,exchange]=deferredPair(out);
  const later=csvFile(wallet.name,wallet.buffer.toString().replace('2025-01-01T08','2025-01-02T08'));
  const files=[exchange,later];
  const initial=plan(blankModel(),files),saved=safeImport(JSON.parse(backup(initial.draft)));
  const before=backup(saved),retry=plan(saved,files);
  assert.equal(retry.draft,saved);
  assert.equal(retry.transferProposals.length,1);
  const [choice]=retry.transferProposals;
  const approve=m=>planBookingFileSelection(m,rd6Documents(files),{transfers:{[choice.outgoingIds[0]]:choice.candidateIds[0]}});
  const result=approve(saved);
  assert.equal(result.count,out?4:3);
  assert.equal(result.linkedTransfers,1);
  assert.deepEqual(result.draft.journalEntries.slice(0,saved.journalEntries.length),saved.journalEntries);
  const restored=safeImport(JSON.parse(backup(result.draft)));
  assert.ok(restored.bookings.every(b=>sourceUnmodified(restored,b)));
  assert.equal(plan(restored,files).draft,restored);
  assert.deepEqual(restored.positions.map(p=>p.quantityExact).sort(),out?['1','1.49','12']:['0.99','2.5','40']);
  assert.equal(backup(saved),before);
  const id=saved.bookings.find(b=>b.type==='deliver_in').positionId;
  for(const guard of ['snapshot','lot','edited']){
   const protectedModel=structuredClone(saved);
   if(guard==='snapshot')protectedModel.snapshots.push({date:'2025-01-02',byPosition:{[id]:1}});
   if(guard==='lot')protectedModel.positions.find(p=>p.id===id).costBasisExact='1';
   if(guard==='edited')protectedModel.bookings.find(b=>b.positionId===id).notes='Manuelle Änderung';
   const old=structuredClone(protectedModel);
   const held=approve(protectedModel);
   assert.equal(held.count,0,guard+JSON.stringify(held.reports));
   assert.deepEqual(protectedModel,old);
  }
 }
});

test('only an explicit flatex tax debit proves a charge on accumulation, never a refund or bare fund event',()=>{
 const input=statement('account',[movement('A','Einzahlung Testkonto','20'),
  movement('B','KESt auf Thesaurierung '+isin,'-1','06.02.2001'),
  movement('C','Thesaurierung '+isin,'-2','06.02.2001'),
  movement('D','KESt auf Thesaurierung '+isin,'1','06.02.2001')]);
 const result=plan(blankModel(),[input]);
 assert.deepEqual(result.draft.bookings.map(b=>b.type),['tax','deposit']);
 assert.equal(result.draft.positions[0].quantityExact,'19');
 assert.equal(result.draft.externalCashFlows.length,1);
 assert.equal(result.findings.length,2);
 assert.equal(plan(safeImport(JSON.parse(backup(result.draft))),[input]).count,0);
});

test('review counts source groups once and keeps documentary, format and duplicate units separate',()=>{
 const model=blankModel();
 const documents=[{name:'a.csv',kind:'bitpanda',rows:7,findings:[{line:2,message:'Formatfrage'}]},
  {name:'b.csv',kind:'flatex',rows:3,findings:[]}];
 const preview={draft:model,count:0,linkedTransfers:0,evidenceUpdates:0,decisions:[],bookingGroups:[],transferProposals:[],
  reports:[{provider:'Bitpanda',files:['a.csv'],duplicates:1,repeated:1},{provider:'Flatex AT',files:['b.csv']}],
  findings:[
   {files:['a.csv'],id:'one',reason:'Beleg fehlt',line:2},{files:['a.csv'],id:'two',reason:'Beleg fehlt',line:3},
   {files:['a.csv'],id:'three',dependsOn:'one',reason:'Vorgänger offen',line:4},
   {files:['a.csv'],id:'four',ignored:true,reason:'Ausgeschlossene Position',line:5},
   {files:['b.csv'],reviewGroup:'order',reason:'Beleg fehlt',line:2},{files:['b.csv'],reviewGroup:'order',reason:'Saldo offen',line:3},
   {files:['b.csv'],reason:'Stückneutrale Depotumbuchung.'},
  ]};
 const result=nativeImportPreview(model,preview,documents,{retained:new Set(),transfers:{}});
 assert.deepEqual([result.review.groups,result.review.findings,result.review.info,result.review.formats,result.duplicates],[3,5,2,1,2]);
 assert.deepEqual(result.review.providers.map(p=>[p.provider,p.groups,p.findings,p.followups]),[['Bitpanda',2,3,1],['Flatex AT',1,2,0]]);
 assert.match(result.markup,/3 offene Prüfgruppen/);
 for(const item of preview.findings)assert.ok(result.markup.includes(item.reason));
});

test('format details retain distinct reasons after the first eight examples',()=>{
 const findings=Array.from({length:12},(_,i)=>({message:i===11?'Andere Währung <prüfen>':'Hinweis',line:i+2}));
 const markup=csvIntakeMarkup([{name:'sample.csv',kind:'ledger',rows:12,findings}]);
 assert.match(markup,/12 Formatbefunde/);
 assert.match(markup,/3 × Hinweis · Beispielzeilen 10, 11, 12/);
 assert.match(markup,/1 × Andere Währung &lt;prüfen&gt; · Beispielzeilen 13/);
});

import {valueEUR} from '../src/model.js';
test('Kraken held fiat legs flag only the affected settled wallet, including an earlier partial import',()=>{
 for(const coin of ['EUR','USD']){
  const cash={asset:coin,subclass:'fiat',subtype:'',fee:'0',feecurrency:coin};
  const deposit={...cash,type:'deposit',refid:'cash',time:'2005-01-02 02:00:00',amount:'23',balance:'23'};
  const debit={...cash,type:'withdrawal',refid:'minus',time:'2005-01-03 01:00:00',amount:'-12',balance:'8'};
  const other=coin==='EUR'?'USD':'EUR';
  const independent={...deposit,refid:'other',asset:other,feecurrency:other};
  const files=[csvFile('K.csv',krakenCSV([deposit,debit,independent]))];
  const empty=blankModel();
  const prior=plan(empty,[csvFile('K.csv',krakenCSV([deposit]))]).draft;
  assert.equal(prior.positions[0].cashOpenFrom,undefined);
  for(const base of [empty,prior]){
   const before=backup(base),result=plan(base,files);
   assert.equal(backup(base),before);
   const saved=safeImport(JSON.parse(backup(result.draft)));
   const p=saved.positions.find(p=>p.currency===coin);
   assert.equal(p.quantityExact,'23');
   assert.equal(p.cashOpenFrom,'2005-01-03');
   assert.equal(valueEUR(p),null);
   assert.equal(saved.positions.find(p=>p.currency===other).cashOpenFrom,undefined);
   assert.equal(saved.bookings.length,2);
   const {markup}=nativeImportPreview(base,result,rd6Documents(files),{retained:new Set(),transfers:{}});
   assert.ok(markup.includes('Kraken · '+coin+'-Kontostand offen'));
   const bytes=backup(saved);
   assert.equal(plan(saved,files).count,0);
   assert.equal(backup(saved),bytes);
  }
  const alone=[csvFile('K.csv',krakenCSV([deposit,debit]))];
  const preview=plan(prior,alone);
  assert.equal(preview.draft,prior);
  assert.equal(preview.evidenceUpdates,0);
  assert.equal(preview.reports[0].cashReview.length,1);
  assert.equal(prior.positions[0].cashOpenFrom,undefined);
 }
});
