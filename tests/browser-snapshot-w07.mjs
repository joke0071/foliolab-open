import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {journal,proposal,date,next} from './w07-fixture.mjs';
import {compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';

// SW645 stays unmodified on disk. Pass the isolated #632 option through save
// in memory only. Expose the actual backup reader and intercept backend init.
const app=readFileSync('src/app.js','utf8')
 .replace('async function readBackupData(', 'window.host={save,readBackupData,portfolioStore};async function readBackupData(')
 .replace('trackImportBatch,importBatchReversal}={}', 'trackImportBatch,importBatchReversal,syncChange}={}')
 .replace('importUndo,trackImportBatch});','importUndo,trackImportBatch,syncChange});');
assert.match(app,/portfolioStore\.save\(replacement.*trackImportBatch,syncChange/);
const origin='https://snapshot.invalid',errors=[];
const mime={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking']});});
after(async()=>{await browser.close();assert.deepEqual(errors,[]);});
const old=journal();
function observe(m,quantity,day){
 const {view,bindings}=proposal(m,[{quantity}],day);
 return prepareHoldingUpdates(m,compareHoldingUpdates(m,view,bindings)).draft;
}
const one=observe(old,'12',date),two=observe(one,'13',next);
async function fixture(t){
 const context=await browser.newContext({offline:true,serviceWorkers:'block'});
 t.after(()=>context.close());
 const p=await context.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url()),path=u.pathname.slice(1)||'index.html';
  if(u.origin!==origin||r.method()!=='GET'||u.search||r.postData()||
    !/^(index\.html|styles\.css|manifest\.webmanifest|src\/(?:[\w-]+\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path)){
   errors.push(r.method()+' '+u.pathname);return route.abort();
  }
  const body=path==='src/app.js'?app:path==='src/drive-backup.js'?'window.FolioDriveBackup={init:async backend=>window.backend=backend}':null;
  return route.fulfill({contentType:mime[path.split('.').at(-1)],...(body?{body}:{path})});
 });
 await p.goto(origin);
 await p.waitForFunction(()=>window.backend&&window.host,{},{timeout:5000});
 await p.evaluate(async({old,one,two})=>{
  const {portfolioStore:store,readBackupData,save}=host,{db}=store;
  const {configureBackupPassword}=await import('/src/backup-vault.js');
  const {snapshotBase,readPortfolioRecord,commitPortfolioRecord,verifySnapshotRecovery}=await import('/src/atomic-storage.js');
  const {compareSnapshots,recoveryCopies,cloudObject,reviewSession}=await import('/src/snapshot-sync.js');
  const {safeImport,backup}=await import('/src/model.js');
  if(reviewSession!==null)throw Error('Unexpected session');
  const password='synthetic-w07-only',bucket='synthetic-w07',scope='gcs:'+bucket+'/foliolab-snapshot-v1.json';
  await configureBackupPassword(password,password);
  const remote={revision:'0',text:null,posts:[]};
  const advance=()=>remote.revision=String(BigInt(remote.revision)+9007199254740993n);
  const cloud=cloudObject({bucket,authorize:async()=>'synthetic',request:async(url,{method,body})=>{
   const q=new URL(url).searchParams,g=q.get('ifGenerationMatch');
   if(method==='POST')remote.posts.push(g);
   if(g!==null&&g!==remote.revision)return new Response('',{status:412});
   if(method==='POST'){remote.text=body;advance();}
   if(!remote.text)return new Response('',{status:404});
   return q.has('alt')?new Response(remote.text):Response.json({generation:remote.revision});
  }});
  const base=()=>snapshotBase(db,scope),data=async()=>(await readBackupData(true)).data;
  const local={...backend,snapshotData:data,base:(s,c)=>snapshotBase(db,s,c),
   async retain(c){
    const [copy]=await recoveryCopies(db,c);
    return verifySnapshotRecovery(copy,password);
   },
   async apply(d,syncChange){
    const imported=safeImport(d,{migrate:true});
    imported.settings={...(await store.readForBackup()).model.settings,allocationPlan:imported.settings.allocationPlan};
    return save(imported,{csvImport:null,importUndo:d.importUndo,syncChange});
   }};
  const seal=d=>local.encryptPasswordBackup(JSON.stringify({...local.buildCompleteBackup(d,null),syncBucket:bucket}));
  const open=async text=>local.unpackCompleteBackup(JSON.parse(await local.decryptPasswordBackup(JSON.parse(text),password))).data;
  const compare=()=>compareSnapshots({local,cloud,password}),copies=()=>recoveryCopies(db);
  const record=()=>readPortfolioRecord(db),manual=(m=old,importUndo)=>save(m,{csvImport:null,importUndo});
  const evidence=async()=>{
   await manual();
   for(const [i,draft] of [one,two].entries())
    await save(draft,{bookingOperation:{id:'w07-'+(i+1),kind:'import',count:0},csvImport:null});
   return data();
  };
  const publish=async d=>{remote.text=await seal(d);advance();};
  const stats=async()=>[(await record()).revision,(await data()).holdingObservations?.length??0,store.bookingUndo?.id??null,
   (await copies()).length,(await base()).accepted,remote.posts.length];
  Object.assign(window,{old,one,two,store,db,save,record,base,scope,remote,advance,local,openBackup:open,compare,copies,
   data,evidence,manual,publish,stats,backup,commitPortfolioRecord});
  await manual();
 },{old,one,two});
 return p;
}

test('take cannot erase two dated observations or active Undo via csvImport:null',async t=>{
 const p=await fixture(t);
 const result=await p.evaluate(async()=>{
  const prior=await data();
  await evidence();await publish(prior);
  const preview=await compare(),before=await stats();
  const reason=await preview.decide('take').then(()=>null,e=>e.message);
  return {before,after:await stats(),reason,conflict:preview.conflicts?.take};
 });
 assert.deepEqual(result.before.slice(1,4),[2,'w07-2',0]);
 assert.deepEqual(result.after,result.before);
 assert.match(result.reason,/Bestandsnachweise/);
 assert.match(result.reason,/Rücknahme/);
 assert.equal(result.conflict,result.reason);
});

for(const action of ['save','replace'])test(action+' cannot erase remote W07 or Undo, even with a valid generation',async t=>{
 const p=await fixture(t);
 const result=await p.evaluate(async action=>{
  await evidence();await (await compare()).decide('create');
  await manual();if(action==='replace')advance();
  const preview=await compare(),before=await stats(),text=remote.text;
  const reason=await preview.decide(action).then(()=>null,e=>e.message);
  return {before,after:await stats(),unchanged:text===remote.text,reason,upload:preview.upload,conflict:preview.conflicts?.upload};
 },action);
 assert.deepEqual(result.after,result.before);assert.ok(result.unchanged);
 assert.equal(result.upload,null);assert.match(result.reason,/Bestandsnachweise.*Rücknahme/);assert.equal(result.conflict,result.reason);
});

test('same evidence cannot hide a missing or different Undo, equal counts cannot hide a changed row',async t=>{
 const p=await fixture(t);
 const reasons=await p.evaluate(async()=>{
  const d=await evidence(),{importUndo,...plain}=d;
  await (await compare()).decide('create');
  const reject=async action=>(await compare()).decide(action).then(()=>null,e=>e.message);
  await publish(plain);
  const localUndo=await reject('take');
  await manual(two);await save(two,{bookingOperation:{id:'local-edit',kind:'edit',count:0}});
  const nonPortable=await reject('take');
  await manual(two);await publish(d);
  const remoteUndo=await reject('replace');
  const changed=structuredClone(importUndo);
  changed.before.holdingObservations[0].quantityExact='11';
  await manual(two,changed);
  const before=await reject('replace');
  await manual(two);plain.holdingObservations[0].quantityExact='11';await publish(plain);
  return [localUndo,nonPortable,remoteUndo,before,await reject('take'),await reject('replace'),remote.posts.length,(await copies()).length];
 });
 for(const r of reasons.slice(0,4))assert.match(r,/Rücknahme/);
 for(const r of reasons.slice(4,6))assert.match(r,/Bestandsnachweise/);
 assert.deepEqual(reasons.slice(6),[1,0]);
});

test('v8 take, encrypted rollback, actual restored Undo and unmodified manual restore',async t=>{
 const p=await fixture(t);
 const result=await p.evaluate(async()=>{
  const d=await evidence();await publish(d);await manual(one);
  const prior=await data(),rev=store.revision,preview=await compare();
  await preview.decide('take');
  const current=await data(),[copy]=await copies(),accepted=(await base()).accepted;
  const rollback=await openBackup(copy.text);local.validateData(rollback,{});
  await save(undefined,{undoBookingId:'w07-2'});
  const undone=await data();
  await manual(); // Explicit SW645 restore retains its separate semantics.
  return {current,undone,prior,rollback,copyRevision:copy.revision,rev,accepted,generation:preview.revision,
   afterManual:(await data()).version};
 });
 const {current,undone,prior,rollback,copyRevision,rev,accepted,generation,afterManual}=result;
 assert.equal(current.version,8);assert.equal(current.importUndo.before.version,8);
 assert.deepEqual(current.holdingObservations,two.holdingObservations);
 assert.deepEqual(undone.holdingObservations,one.holdingObservations);
 for(const k of ['bookings','journalEntries','externalCashFlows'])assert.deepEqual(current[k],prior[k]);
 assert.equal(current.positions[0].quantityExact,'10');assert.equal(afterManual,3);
 assert.equal(rollback.version,8);assert.deepEqual(rollback,prior);assert.equal(copyRevision,rev);
 assert.deepEqual(accepted,{generation,revision:rev+1});
});

test('both directions reject invalid v8 main and nested before prior to writing',async t=>{
 const p=await fixture(t);
 const reasons=await p.evaluate(async()=>{
  const d=await evidence(),build=local.buildCompleteBackup,reasons=[];
  for(const key of ['main','before']){
   const corrupt=value=>{
    const copy=structuredClone(value);
    (key==='before'?copy.importUndo.before:copy).observationBaseVersion=8;
    return copy;
   };
   await publish(d);
   local.buildCompleteBackup=(...args)=>{const envelope=build(...args);envelope.data=corrupt(envelope.data);return envelope;};
   reasons.push(await compare().then(()=>null,e=>e.message));
   local.buildCompleteBackup=build;
   const envelope=build(d,null);
   remote.text=await local.encryptPasswordBackup(JSON.stringify({...envelope,data:corrupt(d),syncBucket:'synthetic-w07'}));
   reasons.push(await compare().then(()=>null,e=>e.message));
  }
  return [reasons,await stats()];
 });
 for(const r of reasons[0])assert.match(r,/Bestandsnachweise unvollständig/);
 assert.deepEqual(reasons[1].slice(1),[2,'w07-2',0,null,0]);
});

test('force uses the displayed generation, stale local preview or HTTP 412 cannot move the basis',async t=>{
 const p=await fixture(t);
 const r=await p.evaluate(async()=>{
  await manual(one);
  const previous=await (await compare()).decide('create');
  await evidence();advance();
  const stale=await compare();
  await manual(two,(await data()).importUndo);
  const localError=await stale.decide('replace').then(()=>null,e=>e.message);
  const preview=await compare(),text=remote.text;
  advance();
  const generationError=await preview.decide('replace').then(()=>null,e=>e.message);
  const unchanged=remote.text===text&&(await base()).accepted.generation===previous;
  const fresh=await compare(),written=await fresh.decide('replace');
  const uploaded=await openBackup(remote.text);
  return {localError,generationError,unchanged,posts:remote.posts,expected:['0',preview.revision,fresh.revision],
   accepted:(await base()).accepted.generation,written,uploaded};
 });
 assert.match(r.localError,/Datenstand seit Sicherungsbeginn|anderen Tab/);
 assert.match(r.generationError,/Cloud-Stand geändert/);assert.ok(r.unchanged);
 assert.deepEqual(r.posts,r.expected);assert.equal(r.accepted,r.written);
 assert.deepEqual(r.uploaded.holdingObservations,two.holdingObservations);
 assert.deepEqual(r.uploaded.importUndo.before.holdingObservations,one.holdingObservations);
});

test('take aborts on failed retention, stale generation, changed revision or evicted rollback',async t=>{
 const p=await fixture(t);
 const results=await p.evaluate(async()=>{
  const d=await evidence();await publish(d);await manual();
  const retain=local.retain,results=[];
  for(const why of ['abort','generation','revision','evict']){
   const preview=await compare(),start=store.revision;
   local.retain=async copy=>{
    if(why==='abort'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value,key){
      if(key!=='sync-rollback')return put.apply(this,arguments);
      IDBObjectStore.prototype.put=put;this.transaction.abort();
     };
    }
    const proof=await retain(copy);
    if(why==='generation')advance();
    if(why==='revision')await manual();
    if(why==='evict')for(let n=0;n<3;n++){
     // Rotate three valid, separately encrypted copies before the final CAS.
     await retain({...copy,text:await local.encryptPasswordBackup(JSON.stringify({...local.buildCompleteBackup(await data(),null),syncBucket:'synthetic-w07'}))});
    }
    return proof;
   };
   const error=await preview.decide('take').then(()=>null,e=>e.message);
   results.push([error,(await record()).revision-start,(await data()).version,(await base()).accepted,(await copies()).length]);
  }
  return results;
 });
 const blockers=[/Rückfallsicherung fehlgeschlagen/,/Cloud-Stand geändert/,/Datenstand seit Sicherungsbeginn/,/Rückfallsicherung passt/];
 for(const [i,[error,delta,version,accepted,n]] of results.entries()){
  assert.match(error,blockers[i]);assert.equal(delta,i===2?1:0);assert.equal(version,3);assert.equal(accepted,null);
  if(i===0)assert.equal(n,0);
 }
});

test('direct IndexedDB CAS also protects evidence, Undo, exact rollback, prior basis and both local revisions',async t=>{
 const p=await fixture(t);
 const errors=await p.evaluate(async()=>{
  const keys=[];
  async function attempt(target,overrides={},stale=false){
   const revision=store.revision,encrypted=await local.encryptPasswordBackup(JSON.stringify({
    ...local.buildCompleteBackup(await data(),null),syncBucket:'synthetic-w07'}));
   const proof=await local.retain({text:encrypted,revision,at:new Date().toISOString()});
   if(stale)await manual();
   const before=JSON.stringify([await record(),await base(),await data()]);
   const change={scope,generation:'7',previous:null,recovery:encrypted,proof,expectedRevision:revision,...overrides};
   const error=await commitPortfolioRecord(db,{raw:backup(target),settings:target.settings,csvImport:null,
    expectedRevision:stale==='tab'?revision:store.revision,syncChange:change}).then(()=>null,e=>e.message);
   if(JSON.stringify([await record(),await base(),await data()])!==before)throw Error('CAS changed state');
   keys.push(error);
  }
  await evidence();await attempt(two);
  await manual(two);await attempt(old);
  await manual();await attempt(two,{previous:'9'});
  await attempt(two,{recovery:'missing'});
  await attempt(two,{},'tab');await attempt(two,{},'adopted');
  keys.push(await local.base(scope,{generation:'8',previous:null,expectedRevision:store.revision-1}).then(()=>null,e=>e.message));
  if((await base()).accepted)throw Error('Stale upload advanced basis');
  return keys;
 });
 const blockers=[/Rücknahme/,/Bestandsnachweise/,/Sync-Basis geändert/,/Rückfallsicherung passt/,/anderen Tab/,/Rückfallsicherung passt/,/Lokaler Stand geändert/];
 for(const [i,error] of errors.entries())assert.match(error,blockers[i]);
});

test('direct CAS rejects an encrypted target as rollback and accepts the encrypted local before-image',async t=>{
 const p=await fixture(t);
 const result=await p.evaluate(async()=>{
  const {blankModel}=await import('/src/model.js');
  const target=blankModel(),prior=await data(),start=await record(),revision=start.revision;
  const counts=d=>[d.positions.length,d.bookings.length,d.journalEntries.length];
  async function attempt(d){
   const recovery=await local.encryptPasswordBackup(JSON.stringify({...local.buildCompleteBackup(d,null),syncBucket:'synthetic-w07'}));
   const proof=await local.retain({text:recovery,revision,at:new Date().toISOString()});
   const syncChange={scope,generation:'7',previous:null,recovery,proof,expectedRevision:revision};
   const error=await commitPortfolioRecord(db,{expectedRevision:revision,raw:backup(target),settings:target.settings,
    csvImport:null,syncChange}).then(()=>null,e=>e.message);
   const now=await record(),[copy]=await copies(),restored=await openBackup(copy.text);
   return {error,revision:now.revision,unchanged:now.raw===start.raw,portfolio:counts(JSON.parse(now.raw)),
    rollback:counts(restored),exact:JSON.stringify(restored)===JSON.stringify(prior),basis:(await base()).accepted};
  }
  const bad=await attempt(JSON.parse(backup(target,{includeHistory:true,omitRetiredTotals:true})));
  return {revision,bad,good:bad.error?await attempt(prior):null};
 });
 const {revision,bad,good}=result;
 assert.deepEqual([bad.revision,bad.unchanged,bad.portfolio,bad.rollback,bad.basis],[revision,true,[1,2,2],[0,0,0],null]);
 assert.match(bad.error,/Rückfallsicherung/);
 assert.deepEqual([good.error,good.revision,good.portfolio,good.rollback,good.exact],[null,revision+1,[0,0,0],[1,2,2],true]);
 assert.deepEqual(good.basis,{generation:'7',revision:revision+1});
});

// The dialog exists only in this offline route. Each case gets fresh browser storage.
const keep='Lokalen Stand behalten',take='Cloud-Stand übernehmen';
async function review(t,setup,connected=true){
 const p=await fixture(t);
 await p.route(origin+'/tests/snapshot-review.js',r=>r.fulfill({path:'tests/snapshot-review.js',contentType:'text/javascript'}));
 if(setup)await p.evaluate(setup,journal({settled:true}));
 await p.evaluate(async connected=>{
  const {showSnapshotReview}=await import('/tests/snapshot-review.js');
  const {reviewSession}=await import('/src/snapshot-sync.js');
  window.state=async()=>JSON.stringify([await record(),await base(),await copies(),remote,localStorage,sessionStorage]);
  window.beforeReview=await state();
  window.decisions=[];
  window.writes=[];
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(stores,mode){
   if(mode==='readwrite')writes.push(this.name);
   return transaction.apply(this,arguments);
  };
  const preview=connected?await compare():reviewSession;
  if(preview){
   const decide=preview.decide;
   preview.decide=action=>{decisions.push(action);return decide(action);};
  }
  if(!showSnapshotReview(preview)||showSnapshotReview(preview))throw Error('Expected one modal');
 },connected);
 const dialog=p.getByRole('dialog',{name:'Stände vergleichen'});
 const button=name=>dialog.getByRole('button',{name,exact:true});
 const unchanged=async()=>assert.deepEqual(await p.evaluate(async()=>[beforeReview===await state(),writes,decisions]),[true,[],[]]);
 await unchanged();
 async function capture(size,colorScheme){
  const viewport=size==='mobile'?{width:360,height:740}:{width:1280,height:800};
  await p.setViewportSize(viewport);
  await p.emulateMedia({colorScheme,reducedMotion:'reduce'});
  await p.waitForFunction(theme=>document.documentElement.dataset.theme===theme,colorScheme);
  assert.ok(await dialog.evaluate(d=>[d,d.querySelector('.dialog-body')].every(e=>
   e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight)));
  await p.screenshot({path:'artifacts/snapshot-review/'+size+'-'+colorScheme+'.png'});
 }
 return {p,dialog,button,unchanged,capture};
}

for(const blocked of ['take','save','replace'])test('review blocks '+blocked+' and cancel is read-only',async t=>{
 const local=blocked==='take';
 const {p,dialog,button,unchanged,capture}=await review(t,local?async()=>{
  await (await compare()).decide('create');await evidence();
 }:blocked==='save'?async()=>{
  await evidence();await (await compare()).decide('create');await manual();
 }:async()=>{
  await evidence();await (await compare()).decide('create');await manual();advance();
 });
 const disabled=button(local?take:keep);
 assert.ok(await disabled.isDisabled());
 assert.ok(await button(local?keep:take).isEnabled());
 const reason=await disabled.evaluate(b=>document.getElementById(b.getAttribute('aria-describedby')).textContent);
 assert.match(reason,local?/lokalen Stands.*Bestandsnachweise.*Rücknahme/:/Cloud-Stands.*Bestandsnachweise.*Rücknahme/);
 await disabled.dispatchEvent('click');
 if(local)await capture('mobile','light');
 if(blocked==='replace')await capture('desktop','dark');
 if(blocked==='save')await p.keyboard.press('Escape');
 else await button('Abbrechen').click();
 await dialog.waitFor({state:'detached'});
 await unchanged();
});

for(const action of ['save','replace','take'])test('review offers both directions and accepts only one '+action,async t=>{
 const {p,dialog,button,capture}=await review(t,action==='replace'?async other=>{
  await (await compare()).decide('create');await manual(other);advance();
 }:async other=>{
  await (await compare()).decide('create');await manual(other);
 });
 assert.ok(await button(keep).isEnabled()&&await button(take).isEnabled());
 const text=await dialog.innerText();
 assert.match(text,/2 Positionen.*1 Position\b/s);
 assert.ok(text.includes(await p.evaluate(()=>remote.revision)));
 if(action==='replace'){
  assert.match(text,/Beide Stände/);
  await capture('mobile','dark');await capture('desktop','light');
 }
 await button(action==='take'?take:keep).evaluate(b=>{
  b.click();b.dispatchEvent(new MouseEvent('click'));
 });
 const result=await dialog.getByRole('status').filter({hasText:/übernommen|gespeichert/}).innerText({timeout:5000});
 assert.match(result,action==='take'?/übernommen/:/gespeichert/);
 assert.deepEqual(await p.evaluate(async()=>[decisions,remote.posts.length,(await copies()).length,(await data()).positions.length]),
  action==='take'?[[action],1,1,1]:[[action],2,0,2]);
});

test('review without account cannot decide',async t=>{
 const {dialog,button,unchanged}=await review(t,null,false);
 assert.match(await dialog.innerText(),/Kein Cloud-Konto/);
 assert.equal(await button(keep).count()+await button(take).count(),0);
 await button('Abbrechen').click();await unchanged();
});

test('review distinguishes first upload from a missing shared basis',async t=>{
 const empty=await review(t);
 assert.ok(await empty.button(keep).isEnabled()&&await empty.button(take).isDisabled());
 await empty.button(keep).click();
 await empty.dialog.getByText(/Cloud gespeichert/).waitFor({timeout:5000});
 assert.deepEqual(await empty.p.evaluate(()=>decisions),['create']);
 const unlinked=await review(t,async()=>publish(await data()));
 assert.ok(await unlinked.button(keep).isDisabled()&&await unlinked.button(take).isEnabled());
 await unlinked.button('Abbrechen').click();await unlinked.unchanged();
});

for(const stale of ['local','cloud'])test('review rejects stale '+stale+' without retry',async t=>{
 const {p,dialog,button}=await review(t,async()=>{await (await compare()).decide('create');});
 await p.evaluate(async stale=>{
  if(stale==='cloud')advance();else await manual();
  window.changed=await state();
 },stale);
 await button(stale==='cloud'?take:keep).click();
 const status=await dialog.getByRole('status').filter({hasText:/neu vergleichen/i}).innerText({timeout:5000});
 assert.match(status,stale==='cloud'?/Cloud-Stand geändert/:/Lokaler Datenstand/);
 assert.equal(await button(keep).count()+await button(take).count(),0);
 await p.keyboard.press('Escape');
 await dialog.waitFor({state:'detached'});
 assert.deepEqual(await p.evaluate(async()=>[changed===await state(),decisions]),[true,[stale==='cloud'?'take':'save']]);
});

test('review can block both directions with distinct reasons',async t=>{
 const {button,dialog,unchanged}=await review(t,async()=>{
  await evidence();await (await compare()).decide('create');await manual(one);
  await save(one,{bookingOperation:{id:'local-edit',kind:'edit',count:0}});
 });
 assert.ok(await button(keep).isDisabled()&&await button(take).isDisabled());
 assert.match(await dialog.locator('#snapshotLocal').innerText(),/Cloud-Stands.*Bestandsnachweise.*Rücknahme/);
 const local=await dialog.locator('#snapshotCloud').innerText();
 assert.match(local,/lokalen Stands.*Rücknahme/);assert.doesNotMatch(local,/Bestandsnachweise/);
 await button('Abbrechen').click();await unchanged();
});

test('review sends the displayed generation only once on simulated 412',async t=>{
 const {p,dialog,button}=await review(t,async other=>{
  await (await compare()).decide('create');await manual(other);advance();
 });
 const expected=await p.evaluate(async()=>{
  const displayed=remote.revision;advance();
  return [[...remote.posts,displayed],remote.text,await base(),await record()];
 });
 await button(keep).click();
 await dialog.getByRole('status').filter({hasText:/Cloud-Stand geändert/}).waitFor({timeout:5000});
 assert.deepEqual(await p.evaluate(async()=>[remote.posts,remote.text,await base(),await record()]),expected);
 assert.equal(await button(keep).count()+await button(take).count(),0);
});
