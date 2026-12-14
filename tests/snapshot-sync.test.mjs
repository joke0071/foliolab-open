import assert from 'node:assert/strict';
import test from 'node:test';
import {cloudObject,compareSnapshots,reviewSession} from '../src/snapshot-sync.js';
import {BACKUP_V2} from '../src/backup-vault.js';

const revision='18446744073709551614',bucket='test-snapshot';
const encoded=n=>btoa('x'.repeat(n));
const text=JSON.stringify({format:BACKUP_V2,keyId:encoded(16),
 wrap:{salt:encoded(16),iv:encoded(12),data:encoded(48)},iv:encoded(12),data:encoded(32),
 createdAt:'2026-01-01T00:00:00.000Z'});
function transport(reply){
 return cloudObject({bucket,authorize:async()=>'synthetic',request:async(url,options)=>{
  assert.equal(new URL(url).origin,'https://storage.googleapis.com');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.cache,'no-store');
  assert.equal(options.headers.Authorization,'Bearer synthetic');
  assert.ok(!url.includes('synthetic'));
  return reply(new URL(url),options);
 }});
}
test('production has no session and rejects provider or revision injection',async()=>{
 assert.equal(reviewSession,null);
 assert.throws(()=>cloudObject({bucket:'localhost/evil'}));
 const api=transport(()=>assert.fail());
 for(const value of [null,0,1,'','01','0&other','-1'])await assert.rejects(api.write(value,text),/Revision/);
 await assert.rejects(api.write('0','{}'),/Verschlüsselte/);
});
test('media and replace retain opaque generation above Number.MAX_SAFE_INTEGER',async()=>{
 const calls=[];
 const api=transport((url,{method,body})=>{
  calls.push(method);
  if(url.searchParams.get('fields'))return Response.json({generation:revision});
  assert.equal(url.searchParams.get('ifGenerationMatch'),revision);
  if(method==='GET')return new Response(text);
  assert.equal(body,text);
  assert.equal(url.pathname,'/upload/storage/v1/b/test-snapshot/o');
  return new Response('',{status:412});
 });
 assert.deepEqual(await api.read(),{revision,text});
 await assert.rejects(api.write(revision,text),/erneut entscheiden/);
 assert.deepEqual(calls,['GET','GET','GET','POST']);
});
test('revocation, stale generation and unknown commit stop without automatic replay',async()=>{
 for(const status of [401,403,412,500,'offline']){
  let calls=0;
  const api=transport(()=>{
   calls++;
   if(status==='offline')throw Error('network');
   return new Response('',{status});
  });
  await assert.rejects(api.write('0',text));
  assert.equal(calls,1);
  await assert.rejects(api.read());
  assert.equal(calls,2);
 }
});
function setup(){
 const trace=[];
 const local={
  base:async()=>({revision:1,accepted:{generation:revision,revision:1}}),
  backupGuard:async()=>async()=>trace.push('guard'),
  snapshotData:async()=>({positions:[]}),buildCompleteBackup:data=>({data}),
  encryptPasswordBackup:async()=>text,decryptPasswordBackup:async()=>JSON.stringify({syncBucket:bucket,data:{positions:[]}}),
  unpackCompleteBackup:x=>x,validateData:x=>x,retain:async()=>trace.push('durable'),apply:async()=>trace.push('apply')
 };
 const cloud={bucket,read:async()=>({revision,text}),current:async()=>revision,write:async()=>revision};
 return {cloud,local,trace};
}
test('only the explicitly selected generation can be applied, after a committed local copy',async()=>{
 const state=setup(),preview=await compareSnapshots(state);
 await preview.decide('take');
 assert.deepEqual(state.trace,['guard','guard','durable','guard','apply']);
 await assert.rejects(preview.decide('take'),/erneut vergleichen/);
});
test('quota, delayed cloud change and local tab change leave the target untouched',async()=>{
 for(const reason of ['quota','cloud','tab']){
  const state=setup();
  state.local.retain=async()=>{
   if(reason==='quota')throw Error('quota');
   if(reason==='cloud')state.cloud.current=async()=>'9';
   if(reason==='tab')state.trace.push('changed');
  };
  state.local.backupGuard=async()=>async()=>{if(state.trace.includes('changed'))throw Error('tab');};
  const preview=await compareSnapshots(state);
  await assert.rejects(preview.decide('take'),/quota|Cloud-Stand geändert|tab/);
  assert.ok(!state.trace.includes('apply'));
 }
});
test('wrong authenticated namespace, mismatched readback, stale choice and configuration rejected',async()=>{
 for(const raw of [{syncBucket:'other'},{syncBucket:bucket,configuration:{}}]){
  const state=setup();
  state.local.decryptPasswordBackup=async()=>JSON.stringify(raw);
  await assert.rejects(compareSnapshots(state),/Speicher|Geräteeinstellungen/);
 }
 const state=setup();
 await assert.rejects((await compareSnapshots(state)).decide('create'),/Auswahl/);
 const preview=await compareSnapshots(state);
 state.cloud.read=async()=>({revision,text:'changed'});
 await assert.rejects(preview.decide('save'),/erneut entscheiden/);
});

test('only a shared generation permits normal upload, only two changed sides permit force',async()=>{
 for(const [accepted,expected] of [
  [null,null],[{generation:revision,revision:1},'save'],
  [{generation:'7',revision:1},null],[{generation:'7',revision:2},'replace']
 ]){
  const state=setup();
  state.local.base=async()=>({revision:1,accepted});
  const preview=await compareSnapshots(state);
  assert.equal(preview.upload,expected);
  await assert.rejects(preview.decide(expected==='save'?'replace':'save'),/Auswahl/);
 }
 const state=setup();
 state.cloud.read=async()=>({revision:'0',text:null});
 await assert.rejects(compareSnapshots(state),/Bekannter Cloud-Stand fehlt/);
});

test('timeout after POST reconciles the attempted encrypted bytes once, never another writer',async()=>{
 for(const outcome of ['committed','other','bom','missing']){
  const state=setup(),accepted=[];
  let sent=0,bytes;
  state.local.base=async(scope,change)=>{
   if(change)accepted.push(change.generation);
   return {revision:1,accepted:null};
  };
  state.cloud=transport((url,{method,body})=>{
   if(method==='POST'){
    assert.equal(url.searchParams.get('ifGenerationMatch'),'0');
    sent++;
    bytes=outcome==='committed'?body:outcome==='other'?body+' ':outcome==='bom'?'\uFEFF'+body:null;
    throw Error('timeout');
   }
   if(!bytes)return new Response('',{status:404});
   return url.searchParams.has('alt')?new Response(bytes):Response.json({generation:revision});
  });
  const preview=await compareSnapshots(state);
  if(outcome==='committed')assert.equal(await preview.decide('create'),revision);
  else await assert.rejects(preview.decide('create'),/erneut entscheiden/);
  assert.equal(sent,1);
  assert.deepEqual(accepted,outcome==='committed'?[revision]:[]);
 }
});

test('snapshot upload rejects exposed fields before authorization, including inherited vault metadata',async()=>{
 let calls=0;
 const api=cloudObject({bucket,authorize:async()=>{calls++;throw Error('unexpected authorization');}});
 const clean=JSON.parse(text);
 for(const changed of [{...clean,extra:'synthetic'},{...clean,keyId:'synthetic'},
  {...clean,wrap:{...clean.wrap,extra:'synthetic'}},{format:BACKUP_V2,data:'synthetic'}]){
  await assert.rejects(api.write('0',JSON.stringify(changed)),/Verschlüsselte/);
 }
 assert.equal(calls,0);
});
