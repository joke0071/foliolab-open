import test from 'node:test';
import assert from 'node:assert/strict';
import {backup,blankModel,createPosition,safeImport} from '../src/model.js';
import {openLinkedPortfolioBackup,restoreLinkedPortfolioBackup} from '../src/atomic-storage.js';
import {COMPLETE_BACKUP_KIND,createCompleteBackup,unpackCompleteBackup,parseLinkedJSON,linkedFinancialDigest} from '../src/complete-backup.js';
import {configureBackupPassword,decryptPasswordBackup,encryptWithBackupPassword} from '../src/backup-vault.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {fixture,password,plan,sharedFixture} from './w05-backup-fixture.mjs';
import {journal} from './w07-fixture.mjs';
import {recordImportBatch} from '../src/import-batch-undo.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {ethereumBridgeFixture} from './kraken-ethereum-bridge-fixture.mjs';
import {prepareKrakenEthereumBridge} from '../src/kraken-ethereum-bridge.js';
import {previewKrakenImport,confirmKrakenImport} from '../src/kraken-import.js';

globalThis.indexedDB=dbMock().indexedDB;
await configureBackupPassword(password,password);
const seal=value=>encryptWithBackupPassword(typeof value==='string'?value:JSON.stringify(value));
const open=async value=>openLinkedPortfolioBackup(await seal(value),password);
const stored=model=>JSON.parse(backup(safeImport(JSON.parse(backup(model)))));
const wrapped=(model,plan)=>stored({...model,etfPlans:new Map(plan?[[plan.accountId,plan.targets]]:[])});
function payload(portfolio,walletLinks){
 return {kind:COMPLETE_BACKUP_KIND,backupVersion:2,createdAt:new Date().toISOString(),
  portfolio,walletLinks,linkCount:walletLinks.length};
}
// Test-only authenticated inputs. Real issuance is exercised via IndexedDB.
function proven(value,tracked=false,initial=false){
 const {operation,before}=value.importUndo,{id,kind,count}=operation;
 value.importUndo.proof={version:1,id,kind,count,tracked,...(initial?{initialSetup:true}:{}),
  beforeDigest:linkedFinancialDigest(before,operation,tracked,initial),
  afterDigest:linkedFinancialDigest(value.portfolio,operation,tracked,initial)};
 return value;
}
function example(){
 const {draft,before,walletLinks}=fixture();
 return proven({...payload(wrapped(draft,plan),walletLinks),importUndo:{version:1,
  operation:{id:'synthetic',count:1,createdAt:Date.now(),kind:'import'},before:wrapped(before,plan)}});
}

test('encrypted v2 envelope preserves v3–8 and v10 without economic nesting, ETH bridge and NEAR exact',async()=>{
 const {setup,base,before,walletLinks}=fixture();
 const archived=journal();
 setArchivePresentation(archived,{bookingIds:[archived.bookings[0].id]});
 const f=ethereumBridgeFixture();
 const ethereumBridge=prepareKrakenEthereumBridge(f.m,f.group,f.proofInput);
 const options={ethereumBridge,openingConfirmed:true};
 const {baseline}=previewKrakenImport(f.m,[f.text],f.assignments,options);
 const bridge=confirmKrakenImport(f.m,[f.text],f.assignments,{...options,baseline,confirmed:true});
 const sources=[journal(),archived,bridge,{...journal(),version:6,csvSourceState:{version:1,bindings:[],links:[]}}];
 for(const source of sources){
  source.providers.push(...setup.providers);
  source.accounts.push(...setup.accounts);
  source.positions.push(...setup.positions.map(p=>({...p,quantity:0,quantityExact:'0'})));
  const {providerId,accountId}=setup.positions[0];
  const near=createPosition({providerId,accountId,name:'Synthetic',kind:'crypto',symbol:'NEAR',
   quantityExact:'1.000000000000000000000001',price:1,wallet:{enabled:true,chain:'near',address:'synthetic.test'}},source);
  source.positions.push(near);
  source.openingPositions.push({positionId:near.id,source:'observed-opening',asOf:null,
   costBasisExact:null,realizedPnLExact:null,quantityExact:near.quantityExact});
 }
 sources.push(base,before);
 for(const [index,model] of sources.entries()){
  const version=index+3;
  for(const portfolio of [stored(model),wrapped(model,version===5?null:plan)]){
   assert.equal(portfolio.etfBaseVersion??portfolio.version,version);
   const original=payload(portfolio,walletLinks);
   const restored=await open(original);
   assert.deepEqual(restored,original);
   assert.throws(()=>unpackCompleteBackup(restored));
   assert.throws(()=>safeImport(restored));
   for(const link of walletLinks)assert.ok(!backup(safeImport(restored.portfolio)).includes(link.address));
   if(version===5){
    assert.deepEqual(restored.portfolio.journalEntries[0].krakenEthereumBridge,bridge.journalEntries[0].krakenEthereumBridge);
    assert.equal(restored.portfolio.positions.at(-1).quantityExact,'1.000000000000000000000001');
   }
  }
 }
});

test('only a complete first setup can drop current links on Undo, even with consistent digests',async()=>{
 const {setup,walletLinks,base,before}=fixture();
 const original=proven({...payload(stored(setup),walletLinks),importUndo:{version:1,
  operation:{kind:'import',count:0,id:'initial',createdAt:Date.now()},before:stored(blankModel())}},false,true);
 assert.deepEqual(await open(original),original);
 // An ordinary, internally consistent proof cannot authorize dropping links.
 await assert.rejects(open(proven(structuredClone(original))));
 for(const change of [
  v=>v.importUndo.before.providers=v.portfolio.providers,
  v=>v.importUndo.before.snapshots=[{date:'2025-01-01',total:1}],
  v=>v.importUndo.before.note=walletLinks[0].address,
  v=>v.importUndo.operation.immediate=true,
  v=>delete v.portfolio.openingPositions[1].setupObservation,
  v=>v.portfolio=stored(base),
  v=>v.portfolio=stored(before),
  v=>v.walletLinks[0].accountId='other',
  v=>v.portfolio.positions[0].notes+=' · '+walletLinks[0].address
 ]){
  const bad=structuredClone(original);change(bad);
  await assert.rejects(open(proven(bad,false,true)));
 }
});

test('the zero-booking W07 operation may add dated observations to its pre-state',async()=>{
 const {before,base,walletLinks}=fixture();
 const original={...payload(wrapped(before,plan),walletLinks),importUndo:{version:1,
  operation:{id:'observed',count:0,createdAt:Date.now(),kind:'import'},before:wrapped(base,plan)}};
 assert.deepEqual(await open(proven(original)),original);
 original.importUndo.operation.count=1;
 await assert.rejects(open(original));
});

test('linked Undo replays the new receipt, including blocked imports, without rewriting earlier batches',async()=>{
 const operation={id:'tracked',count:1,kind:'import',createdAt:Date.now()};
 for(const blocked of [undefined,'shared','unsupported']){
  const {before,draft,walletLinks}=fixture();
  const old={id:'older',at:operation.createdAt-10,count:0,blocked:'unsupported'};
  before.version=6;
  before.csvSourceState={version:1,bindings:[],links:[],batches:[old]};
  if(blocked==='shared')draft.bookings.at(-1).notes='synthetic change';
  if(blocked==='unsupported')delete draft.bookings[0].importSource;
  const after=recordImportBatch(before,safeImport(stored(draft)),{id:operation.id,createdAt:operation.createdAt-1});
  const value={...payload(wrapped(after,plan),walletLinks),importUndo:{version:1,operation,before:wrapped(before,plan)}};
  proven(value,true);
  assert.equal(value.portfolio.csvSourceState.batches[1].blocked,blocked);
  assert.deepEqual(await open(value),value);
  for(const alter of [
   p=>p.portfolio.csvSourceState.batches[0].count++,
   p=>p.portfolio.csvSourceState.batches[1].at=operation.createdAt+1,
   p=>p.portfolio.csvSourceState.batches[1]={id:operation.id,at:operation.createdAt-1,count:1,
    blocked:blocked==='shared'?'unsupported':'shared'},
   p=>delete p.importUndo.operation.count,
   p=>p.importUndo.operation.bookingId='unknown',
  ]){
   const bad=structuredClone(value);
   alter(bad);
   proven(bad,true); // the canonical receipt must still agree independently
   await assert.rejects(open(bad),/mehrdeutig/);
  }
 }
});

test('a receipt alone cannot justify a no-op, and an untracked import cannot undo an identical state',async()=>{
 const value=example();
 value.portfolio=structuredClone(value.importUndo.before);
 value.importUndo.operation.count=0;
 proven(value);
 await assert.rejects(open(value),/mehrdeutig/);
 const model=safeImport(value.portfolio);
 const after=recordImportBatch(model,structuredClone(model),value.importUndo.operation);
 value.portfolio=stored(after);
 proven(value,true);
 await assert.rejects(open(value),/mehrdeutig/);
});

test('six-file shared receipt alone cannot bind historical price or quantity',async()=>{
 const {before,draft,walletLinks,price,quantity}=sharedFixture();
 const operation={id:'six',count:6,kind:'import',createdAt:Date.now()};
 const replay=prior=>JSON.parse(backup(recordImportBatch(safeImport(prior),safeImport(draft),operation),{includeHistory:true}));
 const portfolio=replay(before);
 const receipt=portfolio.csvSourceState.batches;
 assert.deepEqual(receipt,[{id:'six',at:operation.createdAt,count:6,blocked:'shared'}]);
 const value=proven({...payload(portfolio,walletLinks),importUndo:{version:1,operation,before}},true);
 assert.deepEqual(await open(value),value);
 for(const changed of [price,quantity]){
  assert.deepEqual(replay(changed).csvSourceState.batches,receipt);
  await assert.rejects(open({...value,importUndo:{...value.importUndo,before:changed}}),/mehrdeutig/);
 }
 const {proof}=value.importUndo;
 const reordered=Object.fromEntries(Object.entries(before).reverse());
 assert.equal(linkedFinancialDigest(reordered,operation,true),proof.beforeDigest);
 for(const change of [
  p=>delete p.importUndo.proof,p=>p.importUndo.proof.version++,
  p=>p.importUndo.proof.extra=1,p=>p.importUndo.proof.tracked=false,
  p=>p.importUndo.proof.afterDigest=p.importUndo.proof.beforeDigest,
  p=>p.importUndo.operation.count=p.importUndo.proof.count=888,
  p=>p.importUndo.operation.createdAt++,p=>p.portfolio.csvSourceState.batches.pop(),
  p=>p.portfolio.positions[0].notes='changed',p=>p.importUndo.before.positions[0].notes='changed'
 ]){
  const bad=structuredClone(value);
  change(bad);
  await assert.rejects(open(bad),/mehrdeutig|Konsistenznachweis/);
 }
 const missing=structuredClone(value);
 missing.portfolio.csvSourceState.batches.pop();
 await assert.rejects(open(proven(missing,true)),/mehrdeutig/);
 const untracked=example();
 untracked.importUndo.operation.count=888;
 await assert.rejects(open(proven(untracked)),/mehrdeutig/);
});

test('legacy complete v1 and both encrypted formats remain readable, deep regular v3 revisions preserved',async()=>{
 for(const depth of [129,134]){
  const m=blankModel();
  const extra=JSON.parse('['.repeat(depth)+'"synthetic"'+']'.repeat(depth));
  m.snapshots.push({id:'s',date:'2025-01-02',total:1,totalEURExact:'1',revisions:[{extra}]});
  const data=stored(m),complete=createCompleteBackup(data);
  const old=await encryptBackup(JSON.stringify(data),password);
  const v2=await seal(complete);
  const plain=JSON.parse(await decryptBackup(JSON.parse(old),password));
  const recovered=unpackCompleteBackup(JSON.parse(await decryptPasswordBackup(JSON.parse(v2),password))).data;
  for(const value of [data,plain,recovered])assert.deepEqual(safeImport(value).snapshots[0].revisions[0].extra,extra);
  assert.throws(()=>unpackCompleteBackup({...complete,backupVersion:2}));
  await assert.rejects(openLinkedPortfolioBackup(v2,password));
  const {setup,walletLinks}=fixture();
  const withRevision=stored({...setup,snapshots:m.snapshots});
  assert.deepEqual((await open(payload(withRevision,walletLinks))).portfolio,withRevision);
 }
});

test('duplicates including escaped names and rounded numbers fail closed before use',async()=>{
 const original=example(),text=JSON.stringify(original);
 assert.deepEqual(await open(original),original);
 const envelope=await seal(original);
 await assert.rejects(openLinkedPortfolioBackup(envelope.replace('{','{"data":"ignored",'),password),/mehrdeutig/);
 for(const raw of [
  text.replace('{','{"walletLinks":[],'),
  text.replace('"positionId":','"position\\u0049d":"other","positionId":'),
  text.replace('"address":','"\\u0061ddress":"other","address":'),
  text.replace('"before":','"before":{},"before":'),
  text.replace('"chainId":1','"chainId":1.00000000000000001'),
  text.replace('"backupVersion":2','"backupVersion":2.00000000000000001')
 ]){
  assert.notEqual(raw,text);
  await assert.rejects(open(raw),/mehrdeutig/);
 }
 const large=JSON.stringify({blob:'A'.repeat(2000000),escaped:'"\\":{["',nested:[{a:1},{a:2}]});
 assert.deepEqual(parseLinkedJSON(large),JSON.parse(large));
});

test('authenticated v2 requires the empty tag exactly for [] and numeric zero',async()=>{
 const positive=example(),empty={...positive,walletLinks:[],linkCount:0,walletLinksEmpty:true};
 assert.deepEqual(await open(empty),empty);
 assert.deepEqual(await open(positive),positive);
 assert.throws(()=>unpackCompleteBackup(empty));
 assert.throws(()=>safeImport(empty));
 let transactions=0;
 const db={transaction(){transactions++;throw Error('Unexpected transaction');}};
 const unmarked=structuredClone(empty);delete unmarked.walletLinksEmpty;
 for(const value of [
  unmarked,{...empty,walletLinks:undefined},{...empty,walletLinks:null},{...empty,walletLinks:{}},
  ...[undefined,null,'0',false,1,-1].map(linkCount=>({...empty,linkCount})),
  ...[false,'true',1,null].map(walletLinksEmpty=>({...empty,walletLinksEmpty})),
  ...[false,true,null].map(walletLinksEmpty=>({...positive,walletLinksEmpty})),
  {...positive,linkCount:0,walletLinksEmpty:true},{...empty,portfolio:null},{...empty,backupVersion:1},
  {...empty,importUndo:{...empty.importUndo,proof:undefined}},
  {...empty,importUndo:{...empty.importUndo,proof:{...empty.importUndo.proof,beforeDigest:'wrong'}}}
 ]){
  await assert.rejects(restoreLinkedPortfolioBackup(db,{text:await seal(value),password,expectedRevision:1,confirmedRestore:true}));
  assert.equal(transactions,0);
 }
});

test('authenticated malformed evidence is rejected before any transaction',async()=>{
 const valid=example();
 let writes=0;
 const db={transaction(){writes++;throw Error('Unexpected transaction');}};
 for(const mutate of [
  p=>p.backupVersion=1,p=>p.linkCount=3,p=>p.walletLinks=[],p=>p.walletLinks[0].extra=true,
  p=>p.walletLinks[0].address=' x',p=>p.walletLinks[0].providerId='unknown',
  p=>p.walletLinks[0].accountId='unknown',p=>p.walletLinks[1].addressType=null,
  p=>p.walletLinks[1]=p.walletLinks[0],p=>p.walletLinks[1].address='xprv'+'A'.repeat(100),
  p=>p.portfolio.version=9,p=>p.portfolio.etfBaseVersion=10,p=>p.portfolio.observationBaseVersion=9,
  p=>delete p.portfolio.positions[1].id,p=>p.portfolio.positions[2].id=p.portfolio.positions[1].id,
  p=>p.portfolio.providers.push(p.portfolio.providers[0]),p=>p.portfolio.accounts.push(p.portfolio.accounts[0]),
  p=>p.portfolio.positions.push({...p.portfolio.positions[1],id:'ambiguous'}),
  p=>p.portfolio.holdingObservations.push(p.portfolio.holdingObservations[1]),
  p=>p.portfolio.holdingObservations[1].accountId='wrong',p=>p.portfolio.holdingObservations[1].quantityExact='3',
  p=>p.portfolio.openingPositions.push(p.portfolio.openingPositions[1]),p=>p.portfolio.positions[1].notes=p.walletLinks[0].address,
  p=>p.portfolio.positions[1].notes+=' · '+p.walletLinks[0].address.toUpperCase(),
  p=>p.importUndo.operation.bookingId=p.walletLinks[1].address,
  p=>p.portfolio.walletLinks=p.walletLinks,p=>p.portfolio.importUndo=p.importUndo,
  p=>p.importUndo.operation.kind='delete',p=>p.importUndo.operation.id='',
  p=>p.importUndo.operation.walletLinks=p.walletLinks,p=>p.importUndo.before.importUndo={},
  p=>p.importUndo.before.positions[1].accountId='wrong',p=>p.importUndo.before.etfPlan=null,
  p=>delete p.importUndo.before.openingPositions[1].setupObservation,
  p=>p.importUndo.before.holdingObservations.pop(),p=>p.importUndo.before.holdingObservations[1].positionId='other',
  p=>p.importUndo.before.positions[1].walletLinks=p.walletLinks,
  p=>p.importUndo.before.openingPositions[1].asOf='2025-01-01'
 ]){
  const copy=structuredClone(valid);
  mutate(copy);
  await assert.rejects(restoreLinkedPortfolioBackup(db,{text:await seal(copy),password,expectedRevision:1,confirmedRestore:true}));
  assert.equal(writes,0,String(mutate));
 }
});
