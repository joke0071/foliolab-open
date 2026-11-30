import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport} from '../src/model.js';
import {parseCSV,inferMapping,previewCSV,importCSV} from '../src/csv-import.js';
import {fixture,csv,preview} from './p0-import-fixture.mjs';
import {csvAssetIdentity,krakenAssetCode,planCSVSourceIdentities,sourceDigest} from '../src/import-identity.js';
import {createHash} from 'node:crypto';
test('Source/account/external ID isolates accounts and preserves distinct IDs',()=>{
 const m=fixture();for(const p of [csv(),csv('tx-1','100','B'),csv('tx-2')])assert.equal(importCSV(m,preview(m,p)).imported,1);
 assert.equal(m.bookings.length,3);assert.notEqual(m.bookings[0].importSource.externalId,m.bookings[2].importSource.externalId);
});
test('Changed payload for an existing source ID conflicts, never inserts or overwrites',()=>{
 const m=fixture();importCSV(m,preview(m,csv()));const before=JSON.stringify(m),p=preview(m,csv('tx-1','101'));
 assert.equal(p.issues.length,1);assert.match(p.issues[0].message,/Quellkonflikt/);assert.throws(()=>importCSV(m,p));assert.equal(JSON.stringify(m),before);
});
test('Manual corrections to an imported booking are protected even on an identical reimport',()=>{
 const m=fixture();importCSV(m,preview(m,csv()));m.bookings[0].notes='Manually verified';
 const p=preview(m,csv());assert.match(p.issues[0].message,/Manuell/);assert.throws(()=>importCSV(m,p));assert.equal(m.bookings[0].notes,'Manually verified');
});
test('Provenance survives validated backup and repeat import; malformed account scope is rejected',()=>{
 const m=fixture();importCSV(m,preview(m,csv()));const restored=safeImport(JSON.parse(backup(m)));
 assert.deepEqual(restored.bookings[0].importSource,m.bookings[0].importSource);
 const again=preview(restored,csv());assert.equal(again.issues.length,0);assert.equal(again.duplicates,1);
 const bad=JSON.parse(backup(m));bad.bookings[0].importSource.accountId='wrong';assert.throws(()=>safeImport(bad),/Importherkunft/);
});
test('Legacy backups do not gain invented provenance',()=>{
 const m=fixture();importCSV(m,preview(m,csv()));delete m.bookings[0].importSource;
 const restored=safeImport(JSON.parse(backup(m)));assert.equal(restored.bookings[0].importSource,undefined);
});

test('AP03 distinguishes execution identity, order group, canonical payload and stable occurrences',()=>{
 const H=input=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
 const scope=H(['scope','synthetic']);
 const row={scope,namespace:'executions',nativeId:'00001',group:'SYN-ORDER',day:'2025-02-10',view:H('first'),
  economic:['buy','2','13.5'],payload:['buy','2','13.5','EUR'],accountId:'a',positionId:'p'};
 const plan=planCSVSourceIdentities([row,{...row,line:811,view:H('second')},{...row,nativeId:'00002'}]);
 assert.deepEqual(plan.rows.map(r=>r.status),['new','duplicate','new']);
 assert.equal(plan.links[0].key,H(['csv-id',1,scope,'executions','00001',null]));
 assert.equal(plan.links[0].payloadDigest,sourceDigest(JSON.stringify(row.payload)));
 assert.equal(planCSVSourceIdentities([{...row,payload:['sell','2','13.5','EUR']}],plan.links).rows[0].status,'source-conflict');
 assert.equal(planCSVSourceIdentities([row],[{...plan.links[0],manual:true,bookingId:'old'}]).rows[0].bookingId,'old');

 const proof={from:'2021-01-01',to:'2025-12-31',complete:true};
 const fill={...row,nativeId:null,coverage:proof};
 const views=[[fill,fill],[fill,fill,fill].map(r=>({...r,view:H('extended'),coverage:{...proof,to:'2026-12-31'}}))];
 for(const [first,second] of [views,[...views].reverse()]){
  const initial=planCSVSourceIdentities(first),next=planCSVSourceIdentities(second,initial.links);
  assert.equal(next.links.length,first.length===2?1:0);
  assert.deepEqual([...initial.links,...next.links].map(link=>link.slot),[1,2,3]);
  assert.deepEqual([...initial.links,...next.links].map(link=>link.key),[1,2,3].map(i=>H(['csv-slot',1,H(['csv-econ',1,scope,fill.economic]),i])));
 }
 const incomplete=planCSVSourceIdentities([fill,{...fill,coverage:null,view:H('fragment')}]);
 assert.deepEqual(incomplete.rows.map(r=>r.status),['overlap-open','overlap-open']);assert.equal(incomplete.links.length,0);
});

test('AP03 security and crypto keys use documented strong fields and profile-specific aliases',()=>{
 const isin='IE00SYNTH001',catalog=[{wkn:'SYN001',isin},{wkn:'SYN002',isin:'IE00SYNTH002'}];
 assert.deepEqual(csvAssetIdentity({kind:'etf',isin,wkn:'SYN002'},catalog),['isin',isin]);
 assert.deepEqual(csvAssetIdentity({kind:'etf',wkn:'SYN001'},catalog),['isin',isin]);
 assert.deepEqual(csvAssetIdentity({kind:'etf',symbol:'ABC',mic:'XETR',currency:'EUR'}),['listing','ABC','XETR','EUR']);
 assert.equal(csvAssetIdentity({kind:'etf',symbol:'ABC',currency:'EUR'}),null);
 assert.deepEqual(['XBT','XXBT','ZEUR','XOTHER'].map(krakenAssetCode),['BTC','BTC','EUR','XOTHER']);
 assert.notDeepEqual(csvAssetIdentity({kind:'crypto',provider:'bitpanda',product:'0001',symbol:'SAME'}),
  csvAssetIdentity({kind:'crypto',provider:'bitpanda',product:'0002',symbol:'SAME'}));
 assert.notDeepEqual(csvAssetIdentity({kind:'crypto',chain:'evm:1',contract:'0x123'}),csvAssetIdentity({kind:'crypto',chain:'evm:10',contract:'0x123'}));
});
