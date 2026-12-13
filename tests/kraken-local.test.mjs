import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {capture,ledgerFixture} from './kraken-local-fixture.mjs';
import {prepareLedgerFile} from '../tools/kraken-ledgers.mjs';
import {parseKrakenLedgerCSV} from '../src/kraken-ledger.js';
import {krakenLedgerResponse} from './kraken-ledger-fixture.mjs';
import {fixture,sameAssetSource} from './kraken-import-fixture.mjs';
import {previewKrakenImport,confirmKrakenImport} from '../src/kraken-import.js';
import {backup,safeImport} from '../src/model.js';

const page=(items,next)=>JSON.stringify(krakenLedgerResponse(items,{count:null,cursor:next?{next}:null}));
test('local capture signs the exact fixed end and follows every opaque cursor even across short pages',async()=>{
 const sent=[],cursor='next+/=&%';
 const result=await capture(async(headers,body)=>{
  const params=new URLSearchParams(body),nonce=params.get('nonce');
  assert.equal(nonce,String(1800000000000+sent.length));
  assert.equal(params.get('end'),'1799999999');
  assert.equal(params.get('with_cursor'),'true');
  assert.equal(params.get('cursor'),[null,cursor,'last'][sent.length]);
  const expected=createHmac('sha512','offline-only').update('/0/private/Ledgers')
   .update(createHash('sha256').update(nonce+body).digest()).digest('base64');
  assert.equal(headers['API-Sign'],expected);
  sent.push(body);
  return [page(Array.from({length:50},(_,i)=>['test-'+i,{}]),cursor),page([['short',{}]],'last'),page([['last-item',{}]])][sent.length-1];
 });
 assert.equal(result.areas.length,52);
 assert.equal(sent.length,3);
 assert.ok(!JSON.stringify(result).includes(cursor));
 assert.doesNotMatch(JSON.stringify(result),/offline-only|syntheticOnly|API-Sign/);
});

test('no partial output on loop, changed ID, invalid nonce, rate limit, mixed mode or malformed reply',async()=>{
 for(const last of [page([['a',{}]],'again'),page([['a',{amount:'3'}]]),page([['x',{time:1800000001}]]),
  '{"error":["EAPI:Invalid nonce"]}','{"error":["EAPI:Rate limit exceeded"]}',
  '{"error":[],"result":{"ledger":{},"count":0}}','{"error":[],"error":[]}', 'not-json']){
  let calls=0;
  await assert.rejects(capture(async()=>++calls===1?page([['a',{}]],'again'):last));
  assert.equal(calls,2);
 }
 const result=await capture(async(_,body)=>page([['a',{}]],body.includes('cursor=')?null:'again'));
 assert.equal(result.areas.length,1);
});

test('CSV and API bind the same ledger legs both ways through ordinary approval and restore',async()=>{
 const csv=sameAssetSource(),{text,areas,prepared}=await ledgerFixture(csv);
 assert.throws(()=>prepareLedgerFile(text,areas),/Wallet/);
 for(const changed of [csv.replace('-100','-101'),csv.replace('12:00:00','12:00:01'),csv.replace('SYNTHETIC-GROUP','different'),
  csv.replace('0.01','0.02'),csv.replace('2.99','2.98')]){
  assert.notEqual(changed,csv);
  assert.throws(()=>prepareLedgerFile(text,areas,changed),/widerspricht/);
 }
 for(const [initial,again] of [[csv,prepared],[prepared,csv]]){
  const {m,assignments}=fixture(csv),before=backup(m);
  const opts={openingConfirmed:true};
  const plan=previewKrakenImport(m,[initial],assignments,opts);
  assert.equal(plan.ready,1);
  assert.throws(()=>confirmKrakenImport(m,[initial],assignments,{...opts,baseline:plan.baseline}));
  assert.equal(backup(m),before);
  const saved=confirmKrakenImport(m,[initial],assignments,{...opts,baseline:plan.baseline,confirmed:true});
  const restored=safeImport(JSON.parse(backup(saved)));
  const re=previewKrakenImport(restored,[again],assignments);
  assert.equal(re.ready,0);assert.equal(re.duplicates,1);
  assert.equal(previewKrakenImport(restored,[again.replace('-100','-101')],assignments).ready,0);
 }
});

test('API-only explicit bindings keep missing USD data blank and never infer a wallet',async()=>{
 const {text,areas}=await ledgerFixture(sameAssetSource());
 const mapping=areas.map(a=>({...a,wallet:'spot / main',subclass:a.id==='SYN-EUR'?'fiat':'crypto'}));
 const textCSV=prepareLedgerFile(text,mapping);
 const rows=parseKrakenLedgerCSV(textCSV).rows;
 assert.deepEqual(rows.map(r=>r.values.asset),['EUR','ETH','ETH']);
 assert.ok(rows.every(r=>r.values.amountusd===''&&r.values.wallet==='spot / main'));
 const {m,assignments}=fixture(textCSV);
 assert.equal(previewKrakenImport(m,[textCSV],assignments,{openingConfirmed:true}).ready,1);
 assert.throws(()=>prepareLedgerFile(text,mapping.slice(1)));
 assert.throws(()=>prepareLedgerFile(text.replace('-100','-120'),mapping));
});

test('same-second collapse, partial reference groups and contradictory CSV duplicates stay closed',async()=>{
 const csv=sameAssetSource(),{text,areas}=await ledgerFixture(csv);
 const [,first]=csv.split('\n');
 const append=row=>prepareLedgerFile(text,areas,csv+'\n'+row);
 assert.equal(parseKrakenLedgerCSV(append(first)).rows.length,3);
 assert.throws(()=>append(first.replace('SYN-EUR','EXTRA')),/zusätzliche/);
 assert.throws(()=>append(first.replace('-100','-110')),/CSV-ID/);
 const mixed=await capture(async()=>page([['a',{time:100.1}],['b',{time:100.2}]]));
 assert.throws(()=>prepareLedgerFile(mixed.text,mixed.areas.map(a=>({...a,wallet:'spot / main',subclass:'fiat'}))),/Untersekunden/);
});

test('read-only CLI refuses non-terminal capture and never prints caller or provider secrets',async()=>{
 const {spawnSync}=await import('node:child_process');
 const result=spawnSync(process.execPath,['tools/kraken-ledgers.mjs','capture'],{input:'syntheticOnly\noffline-only\n',encoding:'utf8'});
 assert.equal(result.status,1);assert.match(result.stderr,/Terminal/);
 assert.doesNotMatch(result.stdout+result.stderr,/syntheticOnly|offline-only/);
 await assert.rejects(capture(async()=>page([['a',{refid:'syntheticOnly'}]])),/vertrauliche/);
});

test('offline preparation checks the full capture digest and publishes a private CSV without overwrite',async()=>{
 const {spawnSync}=await import('node:child_process');
 const {mkdtemp,writeFile,stat,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join,basename}=await import('node:path');
 const home=await mkdtemp(join(tmpdir(),'folio-synthetic-'));
 try{
  const dir=await mkdtemp(join(home,'foliolab-ledgers-'));
  const csv=sameAssetSource(),{text,areas,prepared}=await ledgerFixture(csv);
  const {createHash}=await import('node:crypto');
  await writeFile(join(dir,'areas.json'),JSON.stringify({capture:createHash('sha256').update(text).digest('hex'),areas}));
  await writeFile(join(dir,'source.csv'),csv);
  const run=()=>spawnSync(process.execPath,['tools/kraken-ledgers.mjs','prepare',basename(dir),join(dir,'source.csv')],
   {encoding:'utf8',env:{...process.env,HOME:home}});
  await writeFile(join(dir,'ledgers.json'),text+' ');
  assert.equal(run().status,1);
  await writeFile(join(dir,'ledgers.json'),text);
  const ok=run();
  assert.equal(ok.status,0,ok.stderr);
  const out=join(dir,'kraken-local.csv');
  assert.equal((await stat(out)).mode&0o077,0);
  assert.equal(run().status,1);
  assert.equal(await readFile(out,'utf8'),prepared);
 }finally{await rm(home,{recursive:true,force:true});}
});
