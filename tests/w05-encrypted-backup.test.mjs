import test from 'node:test';
import assert from 'node:assert/strict';
import {backup,blankModel,createPosition,safeImport} from '../src/model.js';
import {openLinkedPortfolioBackup,restoreLinkedPortfolioBackup} from '../src/atomic-storage.js';
import {COMPLETE_BACKUP_KIND,createCompleteBackup,unpackCompleteBackup,parseLinkedJSON} from '../src/complete-backup.js';
import {configureBackupPassword,decryptPasswordBackup,encryptWithBackupPassword} from '../src/backup-vault.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {fixture,password,plan} from './w05-backup-fixture.mjs';
import {journal} from './w07-fixture.mjs';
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
function example(){
 const {draft,before,walletLinks}=fixture();
 return {...payload(wrapped(draft,plan),walletLinks),importUndo:{version:1,
  operation:{id:'synthetic',createdAt:Date.now(),kind:'import'},before:wrapped(before,plan)}};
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

test('the zero-booking W07 operation may add dated observations to its pre-state',async()=>{
 const {before,base,walletLinks}=fixture();
 const original={...payload(wrapped(before,plan),walletLinks),importUndo:{version:1,
  operation:{id:'observed',count:0,createdAt:Date.now(),kind:'import'},before:wrapped(base,plan)}};
 assert.deepEqual(await open(original),original);
 original.importUndo.operation.count=1;
 await assert.rejects(open(original));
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
