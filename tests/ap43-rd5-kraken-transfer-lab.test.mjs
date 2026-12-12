import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backup,safeImport,blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {captureOpenings,executeTransaction} from '../src/transactions.js';
import {planKrakenTransferLab} from '../tools/lab/kraken-transfer-plan.mjs';
import {allocationFixture,allocationOracle} from './kraken-allocation-fixture.mjs';
import {confirmKrakenImport,previewKrakenImport,confirmKrakenWithdrawal,previewKrakenWithdrawal} from '../src/kraken-import.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {mixedFunding,mixedFile,mixedOut} from './kraken-mixed-allocation-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';


const spot='spot / main',earn='earn / liquid',time='1999-02-03 11:12:13';
const window={after:'1999-02-02 23:59:59',through:'1999-02-03 23:59:59'};
const makeBinding=(id,asset,wallet,startExact,subclass='crypto')=>({positionId:id,asset,wallet,subclass,startExact});
const statuses=report=>Object.fromEntries(report.groups.map(g=>[g.reference,[g.status,g.reason]]));
const quantities=report=>Object.fromEntries(report.streams.map(s=>[s.positionId,s.quantityExact]));
function pair(refid,asset,amount,outBalance,inBalance,{from=spot,subtype='autoallocate',at=time}={}){
 const shared={refid,time:at,type:'earn',subtype,asset,fee:'0',feecurrency:asset};
 const to=from===spot?earn:spot;
 return [
  {...shared,txid:refid+'-'+asset+'-OUT',wallet:from,amount:'-'+amount,balance:outBalance},
  {...shared,txid:refid+'-'+asset+'-IN',wallet:to,amount,balance:inBalance},
 ];
}
function baseline(initial){
 const model=blankModel(),provider=createProvider({id:'synthetic-kraken',name:'Synthetic'});
 model.providers.push(provider);
 for(const wallet of [spot,earn])model.accounts.push(createAccount({id:wallet,name:wallet,providerId:provider.id,type:'crypto'},model));
 const bindings=initial.map(({id,asset,wallet,start,basis})=>{
  model.positions.push(createPosition({id,accountId:wallet,providerId:provider.id,kind:'crypto',name:asset,
   symbol:asset,currency:'EUR',quantity:start,price:'1',costBasisExact:basis},model));
  return makeBinding(id,asset,wallet,start);
 });
 captureOpenings(model);
 for(const opening of model.openingPositions)opening.asOf='1999-02-01';
 return {model,bindings,...window};
}
const scopes=asset=>[
 {id:asset+'-spot',asset,wallet:spot,start:'5'},{id:asset+'-earn',asset,wallet:earn,start:'0'},
];

test('the existing multiasset oracle gives four exact endpoints and keeps an internal credit documentary',()=>{
 const {m}=allocationFixture();
 const bindings=allocationOracle.expected.map(({asset,wallet,before},i)=>makeBinding('p'+i,asset,wallet,before));
 const rows=[...allocationOracle.rows,{txid:'SYN-RD5-FEE-CREDIT',refid:allocationOracle.rows[0].refid,
  time:allocationOracle.rows[0].time,type:'trade',subtype:'tradespot',asset:'FEE',subclass:'internal',
  wallet:spot,amount:'0.75',fee:'0',balance:'0.75',feecurrency:'FEE'}];
 const options={...window,model:m,bindings},before=JSON.stringify(m),input=krakenCSV(rows);
 const report=planKrakenTransferLab([input],options);
 assert.deepEqual(quantities(report),{'p0':'0.374999999999999999','p1':'0.145000000000000001',p2:'0.5',p3:'2.75'});
 assert.equal(report.transfers.length,2);
 assert.deepEqual(report.transfers.map(t=>t.postings.map(p=>p.quantityDeltaExact)),
  [['-0.125000000000000001','0.125000000000000001'],['-2.5','2.5']]);
 assert.equal(report.groups[0].members.length,5);
 const credit=report.groups[0].members.find(member=>member.role==='fee-credit');
 assert.equal(credit.balanceExact,'0.75');
 assert.ok(report.streams.every(stream=>stream.fifo.costBasisExact===null));
 assert.equal(report.purchases,0);
 assert.equal(report.externalCashFlowExact,'0');

 const reversed=krakenCSV([...rows].reverse());
 const duplicate=planKrakenTransferLab([reversed,input,input],options);
 assert.deepEqual(duplicate.transfers,report.transfers);
 assert.deepEqual(duplicate.streams,report.streams);
 assert.equal(duplicate.groups[0].members.length,5);
 assert.ok(duplicate.groups[0].members.every(member=>member.occurrences.length===3));
 assert.deepEqual(planKrakenTransferLab([input],options),report);
 assert.equal(JSON.stringify(m),before);
});

test('uniquely linked same-second references execute in balance order, independent of row order and subtype spelling',()=>{
 const options=baseline(scopes('BTC'));
 const first=pair('SYN-FIRST','BTC','2','3','2',{subtype:'allocation'});
 const second=pair('SYN-SECOND','BTC','1','1','4',{from:earn,subtype:'deallocation'});
 const report=planKrakenTransferLab([krakenCSV([...second,...first].reverse())],options);
 assert.deepEqual(report.transfers.map(t=>t.reference),['SYN-FIRST','SYN-SECOND']);
 assert.deepEqual(quantities(report),{'BTC-spot':'4','BTC-earn':'1'});
 assert.ok(report.groups.every(group=>group.status==='projected'));
});

test('two exact same-second paths stay open, while a disconnected same-second reference can project',()=>{
 const options=baseline([...scopes('BTC'),...scopes('ETH')]);
 const rows=[
  ...pair('SYN-A','BTC','1','4','1'),
  ...pair('SYN-A-BACK','BTC','1','0','5',{from:earn}),
  ...pair('SYN-B','BTC','2','3','2'),
  ...pair('SYN-B-BACK','BTC','2','0','5',{from:earn}),
  ...pair('SYN-ETH','ETH','3','2','3'),
 ];
 for(const input of [rows,[...rows].reverse()]){
  const report=planKrakenTransferLab([krakenCSV(input)],options);
  assert.deepEqual(report.transfers.map(transfer=>transfer.reference),['SYN-ETH']);
  assert.deepEqual(quantities(report),{'BTC-earn':'0','BTC-spot':'5','ETH-earn':'3','ETH-spot':'2'});
  assert.ok(report.groups.filter(group=>group.reference!=='SYN-ETH').every(group=>group.reason==='ambiguous-order'));
 }
});

test('an incomplete or partly unbound group leaves all its pairs unapplied, with later connected and independent effects distinct',()=>{
 const options=baseline([...scopes('BTC'),...scopes('ETH'),...scopes('SOL')]);
 const legs=[
  ...pair('SYN-BATCH','BTC','2','3','2'),
  ...pair('SYN-BATCH','ETH','1','4','1'),
 ];
 const following=pair('SYN-LATER','BTC','1','2','3',{at:'1999-02-03 11:12:14'});
 const independent=pair('SYN-SOL','SOL','2','3','2');
 const sameAccount=structuredClone(options);
 sameAccount.model.positions.find(position=>position.id==='ETH-earn').accountId=spot;
 for(const [prefix,config,reason] of [
  [legs.slice(0,-1),options,'unproved-pair'],
  [legs,{...options,bindings:options.bindings.filter(binding=>binding.positionId!=='ETH-earn')},'unproved-start'],
  [legs,sameAccount,'binding-conflict'],
 ]){
  const report=planKrakenTransferLab([krakenCSV([...prefix,...following,...independent])],config);
  assert.deepEqual(statuses(report),{
   'SYN-BATCH':['held',reason],'SYN-LATER':['held','dependent-stream'],'SYN-SOL':['projected',null],
  });
  assert.equal(quantities(report)['BTC-spot'],'5');
  assert.equal(quantities(report)['BTC-earn'],'0');
  assert.deepEqual(report.transfers.map(t=>t.reference),['SYN-SOL']);
 }
});

test('the first open predecessor or missing start remains the primary cause after locally matching balances',()=>{
 const options=baseline([...scopes('ETH'),...scopes('BTC'),...scopes('SOL')]);
 const outside={...pair('SYN-HISTORICAL-EVENT','ETH','1','6','1')[0],
  type:'deposit',subtype:'',amount:'1',balance:'6'};
 options.bindings.find(binding=>binding.positionId==='BTC-spot').startExact='6';
 const source=[
  outside,
  ...pair('SYN-ETH-LOCAL-LINK','ETH','2','4','2',{at:'1999-02-03 11:12:14'}),
  ...pair('SYN-ETH-FAKE-RESTART','ETH','1','4','1',{at:'1999-02-03 11:12:15'}),
  ...pair('SYN-BTC-START','BTC','1','4','1'),
  ...pair('SYN-BTC-LATER','BTC','2','2','3',{at:'1999-02-03 11:12:14'}),
  ...pair('SYN-SOL','SOL','2','3','2'),
 ];
 const report=planKrakenTransferLab([krakenCSV(source)],options);
 assert.deepEqual(report.transfers.map(t=>t.reference),['SYN-SOL']);
 const root=report.primaryCauses.find(c=>c.kind==='open-predecessor');
 const opening=report.primaryCauses.find(c=>c.kind==='start-evidence');
 assert.equal(report.primaryCauses.length,2);
 assert.equal(root.reason,'outside-transfer-scope');
 assert.deepEqual(root.groups.map(g=>g.reference),['SYN-HISTORICAL-EVENT']);
 assert.deepEqual(opening.scopes,[['BTC',spot,'crypto']]);
 assert.deepEqual(Object.fromEntries(report.dependentGroups.map(group=>[group.reference,group.causes])),{
  'SYN-ETH-LOCAL-LINK':[root.id],'SYN-ETH-FAKE-RESTART':[root.id],'SYN-BTC-LATER':[opening.id],
 });
 const first=report.blockingStreams.find(stream=>stream.scope[0]==='ETH'&&stream.scope[1]===spot);
 assert.deepEqual(first.firstOpen.map(g=>g.reference),['SYN-HISTORICAL-EVENT']);
 assert.deepEqual(first.causes,[root.id]);
 assert.ok(report.groups.filter(g=>g.reference.endsWith('LOCAL-LINK')||g.reference.endsWith('FAKE-RESTART'))
  .every(g=>g.sourceStatus==='source-proved'&&g.status==='held'));
});

test('EUR and USD can share a principal group while valuations and foreign exchange stay outside it',()=>{
 const model=blankModel(),provider=createProvider({id:'synthetic-kraken',name:'Synthetic'});
 model.providers.push(provider);
 const bindings=[];
 for(const currency of ['EUR','USD'])for(const wallet of [spot,earn]){
  const id=currency+'-'+wallet,start=wallet===spot?'7':'1';
  model.accounts.push(createAccount({id,name:id,providerId:provider.id,type:'checking',currency},model));
  model.positions.push(createPosition({id,accountId:id,kind:'cash',providerId:provider.id,name:id,currency,
   quantity:start,price:'1',fxRate:'1'},model));
  bindings.push(makeBinding(id,currency,wallet,start,'fiat'));
 }
 captureOpenings(model);
 for(const opening of model.openingPositions)opening.asOf='1999-02-01';
 const before=JSON.stringify(model);
 const rows=['EUR','USD'].flatMap(currency=>pair('SYN-FIAT',currency,'2.125','4.875','3.125')
  .map(row=>({...row,subclass:'fiat'})));
 const report=planKrakenTransferLab([krakenCSV(rows)],{...window,model,bindings});
 assert.deepEqual(quantities(report),{
  'EUR-spot / main':'4.875','EUR-earn / liquid':'3.125','USD-spot / main':'4.875','USD-earn / liquid':'3.125',
 });
 assert.deepEqual(report.transfers.map(({asset,postings})=>[asset,postings.map(post=>post.quantityDeltaExact)]),[
  ['EUR',['-2.125','2.125']],['USD',['-2.125','2.125']],
 ]);
 assert.ok(report.streams.every(stream=>stream.valuation==='outside-scope'&&stream.fifo===null));
 assert.equal(report.externalCashFlowExact,'0');
 assert.equal(JSON.stringify(model),before);
});

test('a bad running balance or reused ledger ID cannot create an opening or replay a prior movement',()=>{
 const options=baseline(scopes('BTC'));
 const legs=pair('SYN-DUP','BTC','2','3','2');
 const wrong=[legs[0],{...legs[1],balance:'3'}];
 const broken=planKrakenTransferLab([krakenCSV(wrong)],options);
 assert.deepEqual(statuses(broken),{'SYN-DUP':['held','balance-gap']});
 assert.deepEqual(broken.transfers,[]);
 const duplicated=planKrakenTransferLab([krakenCSV(legs),krakenCSV(wrong)],options);
 assert.deepEqual(statuses(duplicated),{'SYN-DUP':['held','source-fields']});
 assert.equal(duplicated.conflictingIdentities,1);
 // A native ID already found in a prior journal is protected even with a changed reference.
 const receipt=planKrakenTransferLab([krakenCSV(legs)]);
 const prior=executeTransaction(options.model,{id:'SYN-OLDER',type:'transfer',date:'1999-02-02',
  positionId:'BTC-spot',targetPositionId:'BTC-earn',quantity:'1',unitPrice:'0'});
 options.model.journalEntries.find(j=>j.id===prior.journalEntryId).evidenceIds=[receipt.groups[0].members[0].identity];
 options.bindings.find(binding=>binding.positionId==='BTC-spot').startExact='4';
 options.bindings.find(binding=>binding.positionId==='BTC-earn').startExact='1';
 const reused=planKrakenTransferLab([krakenCSV(legs.map(row=>({...row,refid:'SYN-CHANGED'})))],options);
 assert.deepEqual(statuses(reused),{'SYN-CHANGED':['held','overlapping-journal']});
 assert.deepEqual(reused.transfers,[]);
});

test('FIFO retains original lot identity, dates, known basis, exact residuals and an unknown opening',()=>{
 const options=baseline([
  {id:'ETH-spot',asset:'ETH',wallet:spot,start:'2',basis:'20'},
  {id:'ETH-earn',asset:'ETH',wallet:earn,start:'1'},
 ]);
 executeTransaction(options.model,{id:'SYN-OLDER-BUY',type:'buy',date:'1999-02-02',
  positionId:'ETH-spot',quantity:'3',unitPrice:'20',feeEUR:'0',taxEUR:'0'});
 options.bindings[0].startExact='5';
 const prior=JSON.stringify(options.model);
 const report=planKrakenTransferLab([krakenCSV(pair('SYN-FIFO','ETH','3.000000000000000001','1.999999999999999999','4.000000000000000001'))],options);
 const cost=Object.fromEntries(report.streams.map(s=>[s.positionId,s.fifo]));
 assert.deepEqual(cost['ETH-spot'].lots,[
  {origin:'SYN-OLDER-BUY',date:'1999-02-02',quantityExact:'1.999999999999999999',costBasisExact:'39.99999999999999998'},
 ]);
 assert.deepEqual(cost['ETH-earn'].lots,[
  {origin:'ETH-earn',date:'1999-02-01',quantityExact:'1',costBasisExact:null},
  {origin:'ETH-spot',date:'1999-02-01',quantityExact:'2',costBasisExact:'20'},
  {origin:'SYN-OLDER-BUY',date:'1999-02-02',quantityExact:'1.000000000000000001',costBasisExact:'20.00000000000000002'},
 ]);
 assert.equal(cost['ETH-earn'].costBasisExact,null);
 assert.equal(report.purchases,0);
 assert.equal(report.externalCashFlowExact,'0');
 assert.equal(JSON.stringify(options.model),prior);
});

test('fees, foreign fiat, token migrations and separately identified FEE rows remain distinct',()=>{
 const fee=pair('SYN-FEE-TRANSFER','BTC','2','3','2');
 fee[0].fee='0.1';
 fee[0].balance='2.9';
 const unresolvedFee=pair('SYN-THIRD-FEE','BTC','2','3','2');
 unresolvedFee[0].fee='0.1';
 unresolvedFee[0].feecurrency='USD';
 const usd=pair('SYN-USD','USD','1','3','1').map(row=>({...row,subclass:'fiat'}));
 const migration=pair('SYN-MIGRATION','MATIC','1','0','1').map((row,i)=>({...row,subtype:'migration',asset:i?'POL':'MATIC'}));
 const credit={...fee[1],txid:'SYN-INTERNAL-CREDIT',refid:'SYN-CREDIT',type:'trade',subtype:'tradespot',
  asset:'FEE',subclass:'internal',amount:'0.75',fee:'0',balance:'0.75',feecurrency:'FEE'};
 const report=planKrakenTransferLab([krakenCSV([...fee,...unresolvedFee,...usd,...migration,credit])]);
 assert.deepEqual(statuses(report),{
  'SYN-FEE-TRANSFER':['held','fee-outside-contract'],'SYN-THIRD-FEE':['held','fee-unresolved'],
  'SYN-USD':['source-proved',null],
  'SYN-MIGRATION':['held','outside-transfer-scope'],'SYN-CREDIT':['documented','credit-only'],
 });
 assert.deepEqual(report.transfers,[]);
});

test('a trade predecessor with a declared native fee reports its scope and an independent opening gap separately',()=>{
 const options=baseline([...scopes('ETH'),...scopes('BTC'),...scopes('SOL')]);
 options.bindings.find(binding=>binding.positionId==='BTC-spot').startExact='6';
 const trade={refid:'SYN-TRADE',time,type:'trade',subtype:'tradespot',wallet:spot};
 const input=krakenCSV([
  {...trade,txid:'SYN-TRADE-DEBIT',asset:'BTC',feecurrency:'BTC',amount:'-1',fee:'0.1',balance:'4.9'},
  {...trade,txid:'SYN-TRADE-CREDIT',asset:'ETH',feecurrency:'ETH',amount:'1',fee:'0',balance:'6'},
  {...trade,txid:'SYN-TRADE-FEE-CREDIT',asset:'FEE',subclass:'internal',feecurrency:'FEE',amount:'1',fee:'0',balance:'4'},
  ...pair('SYN-TRADE-FOLLOWER','BTC','1','3.9','1',{at:'1999-02-03 11:12:14'}),
  ...pair('SYN-OTHER','SOL','1','4','1'),
 ]);
 const report=planKrakenTransferLab([input],options);
 const predecessor=report.groups.find(group=>group.reference==='SYN-TRADE');
 assert.equal(predecessor.reason,'outside-transfer-scope');
 assert.equal(predecessor.feeEvidence,'declared');
 assert.equal(predecessor.creditCoverage,'observations-only');
 assert.equal(predecessor.members.find(row=>row.role==='fee-credit').beforeExact,'3');
 assert.deepEqual(report.primaryCauses.map(cause=>cause.reason),['outside-transfer-scope']);
 assert.deepEqual(report.startEvidence.map(gap=>[gap.scope,gap.reason,gap.observations.map(row=>row.observedBeforeExact)]),
  [[['BTC',spot,'crypto'],'independent-start-unproved',['6']]]);
 assert.deepEqual(report.dependentGroups.map(({reference,causes})=>[reference,causes]),
  [['SYN-TRADE-FOLLOWER',predecessor.primaryCauses]]);
 assert.deepEqual(report.transfers.map(transfer=>transfer.reference),['SYN-OTHER']);
});

test('Vienna year boundary includes its UTC second, excludes old rows and requires a separately dated opening',()=>{
 const start='2021-01-01T00:00:00+01:00',through='2021-01-02 23:59:59';
 const original=baseline([...scopes('BTC'),...scopes('ETH')]);
 for(const opening of original.model.openingPositions)opening.asOf='2021-01-01';
 const bindings=original.bindings.map(binding=>({...binding,openingAt:start}));
 const old=pair('SYN-OLD','BTC','2','3','2',{at:'2020-12-31 22:59:59'});
 const boundary=pair('SYN-START','BTC','2','3','2',{at:'2020-12-31 23:00:00'});
 const straddling=pair('SYN-STRADDLE','ETH','1','4','1',{at:'2020-12-31 23:00:00'});
 straddling[0].time=old[0].time;
 const input=krakenCSV([...old,...boundary,...straddling]);
 const source=planKrakenTransferLab([input],{start});
 assert.equal(source.startUTC,'2020-12-31T23:00:00.000Z');
 assert.equal(source.sourceRows,3);
 assert.deepEqual(statuses(source),{
  'SYN-START':['source-proved',null],'SYN-STRADDLE':['held','reference-crosses-start'],
 });
 const options={model:original.model,bindings,start,through};
 const before=JSON.stringify(options.model);
 const report=planKrakenTransferLab([input],options);
 assert.deepEqual(report.transfers.map(t=>t.reference),['SYN-START']);
 assert.deepEqual(quantities(report),{'BTC-spot':'3','BTC-earn':'2','ETH-spot':'5','ETH-earn':'0'});
 assert.equal(report.streams.find(s=>s.positionId==='BTC-earn').fifo.costBasisExact,null);
 assert.equal(report.purchases,0);
 assert.equal(report.externalCashFlowExact,'0');
 assert.equal(JSON.stringify(options.model),before);
 delete bindings[0].openingAt;
 const missing=planKrakenTransferLab([input],options);
 assert.equal(statuses(missing)['SYN-START'][1],'unproved-start');
 assert.deepEqual(missing.transfers,[]);
 assert.throws(()=>planKrakenTransferLab([input],{start:'2021-01-01T00:00:00'}),/Zeitzone/);
});

test('local CLI defaults to counts, leaves inputs byte-identical, and emits detailed source evidence only on request',()=>{
 const dir=mkdtempSync(join(tmpdir(),'kraken-lab-test-'));
 try{
  const file=join(dir,'ledger.csv'),input=krakenCSV(pair('SYN-PRIVATE-SENTINEL','BTC','2','3','2'));
  writeFileSync(file,input);
  const script=new URL('../tools/lab/kraken-transfer-audit.mjs',import.meta.url);
  const run=(...args)=>spawnSync(process.execPath,[script.pathname,...args,file],{encoding:'utf8'});
  const brief=run(),detail=run('--details');
  assert.equal(brief.status,0);
  assert.equal(detail.status,0);
  assert.equal(brief.stdout.includes('SYN-PRIVATE-SENTINEL'),false);
  assert.equal(JSON.parse(brief.stdout).sourcePairs,1);
  assert.equal(JSON.parse(brief.stdout).projectedTransfers,0);
  assert.equal(JSON.parse(detail.stdout).groups[0].reference,'SYN-PRIVATE-SENTINEL');
  assert.equal(JSON.parse(run('--start','2021-01-01T00:00:00+01:00').stdout).sourceRows,0);
  const {model,bindings}=baseline(scopes('BTC'));
  const portfolio=join(dir,'baseline.json'),manifest=join(dir,'window.json');
  const portfolioText=backup(model,{includeHistory:true}),manifestText=JSON.stringify({...window,bindings});
  writeFileSync(portfolio,portfolioText);
  writeFileSync(manifest,manifestText);
  const replay=run('--window',manifest,'--portfolio',portfolio);
  assert.equal(replay.status,0,replay.stderr);
  assert.equal(JSON.parse(replay.stdout).projectedTransfers,1);
  assert.equal(replay.stdout.includes('SYN-PRIVATE-SENTINEL'),false);
  assert.equal(readFileSync(file,'utf8'),input);
  assert.equal(readFileSync(portfolio,'utf8'),portfolioText);
  assert.equal(readFileSync(manifest,'utf8'),manifestText);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('same-second reversal takes the older Earn lot first after either backup format',()=>{
 const options=baseline([
  {id:'BTC-spot',asset:'BTC',wallet:spot,start:'5',basis:'50'},
  {id:'BTC-earn',asset:'BTC',wallet:earn,start:'1',basis:'3'},
 ]);
 options.model.openingPositions.find(o=>o.positionId==='BTC-earn').asOf='1999-01-31';
 const out=pair('SYN-OUT','BTC','2','3','3'),back=pair('SYN-BACK','BTC','1','2','4',{from:earn});
 for(const includeHistory of [false,true]){
  const model=safeImport(JSON.parse(backup(options.model,{includeHistory}))),before=JSON.stringify(model);
  for(const files of [[out,back],[back,out]]){
   const result=planKrakenTransferLab(files.map(rows=>krakenCSV(rows)),{...options,model});
   assert.deepEqual(result.transfers.map(t=>t.reference),['SYN-OUT','SYN-BACK']);
   const fifo=Object.fromEntries(result.streams.map(s=>[s.positionId,s.fifo]));
   assert.equal(fifo['BTC-spot'].costBasisExact,'33');
   assert.equal(fifo['BTC-earn'].costBasisExact,'20');
   assert.deepEqual(fifo['BTC-earn'].lots.map(l=>[l.origin,l.quantityExact]),[['BTC-spot','2']]);
   assert.equal(JSON.stringify(model),before);
  }
 }
});

test('a regular Kraken deposit blocks reassignment via provider link or account evidence after restore',()=>{
 const {name,buffer}=mixedFile(mixedFunding);
 const draft=planBookingFileSelection(blankModel(),[inspectCSVBytes(buffer,{name})],{accounts:{},transfers:{}}).draft;
 for(const opening of draft.openingPositions)opening.asOf='2025-08-12';
 const bindings=mixedFunding.map(row=>makeBinding(draft.positions.find(p=>p.quantityExact===row.amount).id,
  row.asset,row.wallet,row.amount,row.subclass));
 const options={after:'2025-08-13 09:59:59',through:'2025-08-13 10:00:00',bindings};
 for(const includeHistory of [false,true]){
  const model=safeImport(JSON.parse(backup(draft,{includeHistory})));
  const before=JSON.stringify(model);
  assert.equal(planKrakenTransferLab([krakenCSV(mixedOut)],{...options,model}).transfers.length,2);
  // A documentary credit has no portfolio position of its own, but shares the provider.
  const credit={...mixedOut[2],asset:'FEE',subclass:'internal',type:'trade',subtype:'tradespot',
   feecurrency:'FEE',amount:'1',balance:'1',txid:mixedFunding[2].txid};
  const reused=planKrakenTransferLab([krakenCSV([...mixedOut,credit])],{...options,model});
  assert.deepEqual(statuses(reused),{'SYN-MIX-out':['held','overlapping-journal']});
  for(const index of [2,3]){
   const rows=mixedOut.map((row,i)=>i===2?{...row,txid:mixedFunding[index].txid}:row);
   const blocked=planKrakenTransferLab([krakenCSV(rows)],{...options,model});
   assert.deepEqual(statuses(blocked),{'SYN-MIX-out':['held','overlapping-journal']});
   assert.deepEqual(blocked.transfers,[]);
   if(index===2){
    const legacy=structuredClone(model);
    legacy.version=3;
    delete legacy.csvSourceState;
    const restored=safeImport(JSON.parse(backup(legacy)));
    assert.deepEqual(statuses(planKrakenTransferLab([krakenCSV(rows)],{...options,model:restored})),
     {'SYN-MIX-out':['held','overlapping-journal']});
   }
  }
  assert.equal(JSON.stringify(model),before);
 }
});

test('a withdrawn Kraken reference remains closed after compact and full restore',()=>{
 const {m,assignments,text,group}=allocationFixture();
 const config={openingConfirmed:true,confirmed:true,selectedGroups:[group]};
 const preview=previewKrakenImport(m,[text],assignments,config);
 const posted=confirmKrakenImport(m,[text],assignments,{...config,baseline:preview.baseline});
 const inverse=previewKrakenWithdrawal(posted,[text],assignments,config);
 const removed=confirmKrakenWithdrawal(posted,[text],assignments,{...config,baseline:inverse.baseline,at:'1999-02-04T00:00:00.000Z'});
 const bindings=allocationOracle.expected.map(({asset,wallet,before},i)=>makeBinding('p'+i,asset,wallet,before));
 for(const includeHistory of [false,true]){
  const model=safeImport(JSON.parse(backup(removed,{includeHistory}))),before=JSON.stringify(model);
  const result=planKrakenTransferLab([text],{model,bindings,...window});
  assert.deepEqual(statuses(result),{'SYN-ALLOCATION-BATCH':['held','overlapping-journal']});
  assert.deepEqual(result.transfers,[]);
  assert.equal(JSON.stringify(model),before);
 }
});
