import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPlainBackup,PLAIN_BACKUP_NOTICE} from '../src/plain-backup.js';
import {backup,blankModel,createPosition,safeImport} from '../src/model.js';
import {linkedFinancialDigest} from '../src/complete-backup.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {readBookingCSV,writeBookingCSV} from '../src/booking-csv.js';
import {fixture as shared} from './shared-import-fixture.mjs';
import {fixture,plan} from './w05-backup-fixture.mjs';
import {portableWalletHistory} from '../src/wallet-history-state.js';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
import {ethereumBridgeFixture} from './kraken-ethereum-bridge-fixture.mjs';
import {prepareKrakenEthereumBridge} from '../src/kraken-ethereum-bridge.js';
import {previewKrakenImport,confirmKrakenImport} from '../src/kraken-import.js';

const raw=m=>backup(m,{includeHistory:true});
const csv=text=>readBookingCSV(inspectCSVBytes(Buffer.from(text)).document);
function sample(){
 const {before,draft,walletLinks}=fixture();
 const wrap=m=>raw({...m,etfPlans:new Map([['',plan.targets]])});
 const operation={id:'synthetic',kind:'import',count:1,createdAt:Date.now()};
 const digest=m=>linkedFinancialDigest(JSON.parse(wrap(m)),operation,false);
 const proof={version:1,id:operation.id,kind:'import',count:1,tracked:false,beforeDigest:digest(before),afterDigest:digest(draft)};
 return {raw:wrap(draft),walletLinks,settings:{alphaVantageKey:'synthetic-option'},importUndo:{raw:wrap(before),operation,proof}};
}
function denied(input,pattern){
 const original=structuredClone(input);
 for(const format of ['json','migration','booking-csv']){
  let result;
  assert.throws(()=>{result=projectPlainBackup(input,format);},pattern);
  assert.equal(result,undefined);
 }
 assert.deepEqual(input,original);
}

test('schema 3 projection preserves v10, W07 openings, journal and Undo without proof or connections',()=>{
 const input=sample(),original=structuredClone(input);
 const {snapshots,...current}=JSON.parse(input.raw),{snapshots:old,...before}=JSON.parse(input.importUndo.raw);
 const data=projectPlainBackup(input);
 assert.deepEqual(data,{...current,importUndo:{version:1,operation:input.importUndo.operation,before}});
 assert.equal(data.version,10);
 assert.deepEqual(data.etfPlan,plan);
 assert.deepEqual(data.positions.map(p=>p.quantityExact),current.positions.map(p=>p.quantityExact));
 const text=projectPlainBackup(input,'booking-csv'),copy=csv(text);
 assert.equal(text,writeBookingCSV(safeImport(current)));
 for(const key of ['bookings','journalEntries','openingPositions','holdingObservations','positions']){
  assert.deepEqual(JSON.parse(raw(copy))[key],current[key]);
 }
 for(const secret of ['synthetic-option','walletLinks','beforeDigest',...input.walletLinks.map(l=>l.address)]){
  assert.ok(!text.includes(secret)&&!JSON.stringify(data).includes(secret));
 }
 assert.match(PLAIN_BACKUP_NOTICE,/manuell/);
 data.importUndo.operation.id='changed';
 assert.deepEqual(input,original);
});

test('W07 count zero binds observations, scans pending metadata before using the portable proof',()=>{
 const {base,before,walletLinks}=fixture();
 const operation={id:'w07',kind:'import',count:0,createdAt:Date.now()};
 const checkpoint={id:'cursor',chain:'eth',walletKey:'old-key',provider:'synthetic',filter:'all',updatedAt:NOW};
 const pack=m=>raw({...m,walletHistory:{schema:1,sessions:[],pending:[checkpoint]}});
 const digest=text=>{
  const data=JSON.parse(text);
  data.walletHistory=portableWalletHistory(data.walletHistory);
  return linkedFinancialDigest(data,operation,false);
 };
 const proof={version:1,id:'w07',kind:'import',count:0,tracked:false,beforeDigest:digest(pack(base)),afterDigest:digest(pack(before))};
 const input={raw:pack(before),walletLinks,importUndo:{raw:pack(base),operation,proof}};
 const data=projectPlainBackup(input);
 assert.deepEqual(data.holdingObservations,before.holdingObservations);
 assert.equal(data.importUndo.before.holdingObservations,undefined);
 assert.equal(data.importUndo.operation.count,0);
 assert.equal(data.walletHistory,undefined);
 // The portable digest alone cannot detect a damaged local checkpoint.
 for(const old of [false,true]){
  const copy=structuredClone(input),side=old?copy.importUndo:copy;
  side.raw=side.raw.replace('old-key','0x'+'cd'.repeat(20));
  denied(copy,{code:'PLAIN_WALLET_EVIDENCE'});
  const damaged=JSON.parse(side.raw);damaged.walletHistory.pending[0].status='invalid';
  side.raw=JSON.stringify(damaged);
  assert.equal(digest(side.raw),old?proof.beforeDigest:proof.afterDigest);
  denied(copy,error=>error.code!=='PLAIN_WALLET_EVIDENCE');
 }
 input.importUndo.raw=input.importUndo.raw.replace('old-key',walletLinks[0].address);
 denied(input,/Klartext-Export/);
});

test('reject copies before normalization, including keys, escaped JSON, metadata, history and Undo',()=>{
 const input=sample(),evm=input.walletLinks[0].address.toUpperCase(),hd=input.walletLinks[1].address;
 const encoded=JSON.stringify(JSON.stringify({note:evm}).replace('0X','\\u0030X'));
 for(const change of [
  m=>m.positions[0].notes='copy '+evm,m=>m.providers[0].name=evm,m=>m.accounts[0].name=hd,
  m=>m.positions[0].notes=encoded,m=>m.settings.lastAccountId=evm,
  m=>m.walletHistory={schema:1,pending:[],sessions:[{walletKey:hd}]},
  m=>m[evm]=1,m=>m[encoded]=1,m=>m.bookings[0].notes=JSON.stringify({walletLinks:[]}),
  m=>m.settings.etfProtected=false,m=>m.providers[0].address='synthetic',
  m=>m.importUndo={before:{importUndo:{operation:{bookingId:hd}}}}
 ]){
  for(const old of [true,false]){
   const modified=structuredClone(input),target=old?modified.importUndo:modified;
   const data=JSON.parse(target.raw);
   change(data);
   target.raw=JSON.stringify(data);
   denied(modified,/Klartext-Export/);
  }
 }
 for(const change of [m=>m.settings.lastAccountId=evm,m=>m.importUndo.operation.bookingId=encoded,
  m=>m.importUndo.operation[evm]=true,m=>m.settings.cycle=m.settings]){
  const modified=structuredClone(input);
  change(modified);
  denied(modified,/Klartext-Export/);
 }
});

test('no file or CSV release for absent or mismatched proof, duplicate JSON or normalization loss',()=>{
 for(const change of [
  m=>delete m.importUndo.proof,m=>m.importUndo.proof.tracked=true,m=>m.importUndo.operation.createdAt--,
  m=>m.raw=m.raw.replace('{','{"version":3,'),m=>m.importUndo.raw=m.importUndo.raw.replace('{','{"version":3,'),
  m=>m.importUndo.raw=m.raw,m=>m.walletLinks[0].positionId='unknown'
 ]){
  const input=sample();
  change(input);
  denied(input);
 }
 const {before}=fixture(),data=JSON.parse(raw(before));
 data.positions[0].name+=' ';
 denied({raw:JSON.stringify(data)},/Klartext-Export/);
 let checked=false;
 assert.throws(()=>writeBookingCSV(before,{checkProjection({records,payload}){
  assert.equal(payload.dataVersion,8);
  assert.ok(records.every(row=>row[0]!=='manifest'));
  checked=true;
  throw Error('stop-before-manifest');
 }}),/stop-before-manifest/);
 assert.ok(checked);
});

test('only validated wallet evidence can offer encrypted backup, even with a later integrity failure',()=>{
 const privacy={code:'PLAIN_WALLET_EVIDENCE'},hard=error=>error.code!==privacy.code;
 const original=raw(shared().m),bad=JSON.parse(original),btc=bad.positions.find(p=>p.id==='wallet');
 assert.equal(btc.quantityExact,'0.0248');btc.quantity=888;
 const damaged=JSON.stringify(bad),operation={id:'old',kind:'import',createdAt:Date.now(),count:1};
 denied({raw:original},privacy);
 denied({raw:raw(blankModel()),importUndo:{raw:original,operation}},privacy);
 const cycle={};cycle.value=cycle;
 for(const input of [
  {raw:damaged},{raw:original,legacyRaw:damaged},{raw:original,importUndo:{raw:damaged,operation}},
  {raw:original,settings:cycle},{raw:original,settings:{walletKey:'["invalid"'}},
  {raw:original,settings:{walletKey:'{"owner":1,"owner":2}'}},
  {raw:original,importUndo:{raw:original,operation:{...operation,createdAt:Date.now()+60000}}},
  {raw:original,importUndo:{raw:original,operation:{...operation,count:-1}}}
 ])denied(input,hard);
 const input=sample();
 input.settings.walletKey='0x'+'cd'.repeat(20);
 denied(input,privacy);
 for(const change of [
  m=>m.settings.copy=m.walletLinks[0].address,m=>m.importUndo.proof.tracked=true,
  m=>delete m.importUndo.proof,m=>m.importUndo.raw=m.importUndo.raw.replace('{','{"version":3,'),
  m=>m.importUndo.raw=raw(fixture().before)
 ]){
  const altered=structuredClone(input);change(altered);denied(altered,hard);
 }
});

test('history identities survive migration and CSV, regular JSON omits optional history, deep v3 remains readable',()=>{
 const m=blankModel();
 m.walletHistory={schema:1,pending:[],sessions:[{id:'session',chain:'eth',walletKey:'old-key',acceptedAt:NOW,
  events:[event()],streams:[stream()]}]};
 const input={raw:raw(m)},original=JSON.parse(input.raw);
 assert.equal(projectPlainBackup(input).walletHistory,undefined);
 assert.deepEqual(projectPlainBackup(input,'migration').walletHistory,original.walletHistory);
 assert.deepEqual(csv(projectPlainBackup(input,'booking-csv')).walletHistory,original.walletHistory);
 m.walletHistory.sessions[0].walletKey='0x'+'ab'.repeat(20);
 denied({raw:raw(m)},/Klartext-Export/);
 m.walletHistory.sessions[0].walletKey=JSON.stringify(['historical','old-key']);
 assert.equal(projectPlainBackup({raw:raw(m)},'migration').walletHistory.sessions[0].walletKey,m.walletHistory.sessions[0].walletKey);
 for(const address of ['1'+'B'.repeat(30),'0x'+'cD'.repeat(20)]){
  const key=JSON.stringify(address.startsWith('0x')?['evm',1,address,'']:['btc',null,address,'']);
  denied({raw:input.raw,settings:{[key]:true}},/Klartext-Export/);
  const nested=JSON.stringify(['historical',JSON.stringify({owner:[address]})]);
  for(const field of ['walletKey','walletId','accountId']){
   const session=m.walletHistory.sessions[0];
   session.walletKey=field==='walletKey'?nested:'old-key';
   session.events=[event(field==='walletKey'?{}:{[field]:nested})];
   session.streams=[stream(field==='accountId'?{accountId:nested}:{})];
   denied({raw:raw(m)},/Klartext-Export/);
  }
 }
 for(const depth of [129,134]){
  const extra=JSON.parse('['.repeat(depth)+'"synthetic"'+']'.repeat(depth));
  const deep=blankModel();
  deep.snapshots.push({id:'s',date:'2025-01-02',total:1,totalEURExact:'1',revisions:[{extra}]});
  const text=raw(deep);
  assert.equal(projectPlainBackup({raw:text}).version,3);
  assert.deepEqual(safeImport(JSON.parse(text)).snapshots[0].revisions[0].extra,extra);
  denied({raw:text.replace('"synthetic"','{"walletLinks":[]}')},/Klartext-Export/);
 }
});

test('legacy Ethereum bridge and 24-place NEAR fail closed, including in an otherwise clean Undo',()=>{
 const f=ethereumBridgeFixture();
 const options={ethereumBridge:prepareKrakenEthereumBridge(f.m,f.group,f.proofInput),openingConfirmed:true};
 const {baseline}=previewKrakenImport(f.m,[f.text],f.assignments,options);
 const bridge=confirmKrakenImport(f.m,[f.text],f.assignments,{...options,baseline,confirmed:true});
 assert.ok(bridge.journalEntries[0].krakenEthereumBridge);
 const {setup}=fixture(),{providerId,accountId}=setup.positions[0];
 const near=createPosition({providerId,accountId,name:'Synthetic',kind:'crypto',symbol:'NEAR',
  quantityExact:'1.000000000000000000000001',price:1,wallet:{enabled:true,chain:'near',address:'synthetic.test'}},setup);
 setup.positions.push(near);
 setup.openingPositions.push({positionId:near.id,source:'observed-opening',asOf:null,
  costBasisExact:null,realizedPnLExact:null,quantityExact:near.quantityExact});
 for(const model of [setup,bridge]){
  const text=raw(model);
  assert.deepEqual(JSON.parse(raw(safeImport(JSON.parse(text)))),JSON.parse(text));
  denied({raw:text},/Klartext-Export/);
  denied({raw:raw(blankModel()),importUndo:{raw:text,operation:{id:'old',kind:'import',createdAt:Date.now()}}},/Klartext-Export/);
  assert.equal(raw(model),text);
 }
});
