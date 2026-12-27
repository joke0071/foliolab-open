/** Synthetic application tests. All resources are fulfilled from this checkout. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ledgerXpub} from './card26-wallet-fixture.mjs';
import {prepareHoldings} from '../src/setup-holdings.js';
import {token} from './w07-fixture.mjs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchWalletBrowser} from './w05-browser.mjs';
import {fixture,identityFixture,plan,password} from './w05-backup-fixture.mjs';
import {backup,blankModel,createPosition} from '../src/model.js';
import {readBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
import {ethereumBridgeFixture} from './kraken-ethereum-bridge-fixture.mjs';
import {prepareKrakenEthereumBridge} from '../src/kraken-ethereum-bridge.js';
import {previewKrakenImport,confirmKrakenImport} from '../src/kraken-import.js';
import {openCSVFromBookings,reconcileOriginals,selectCSVFormat} from './csv-format-browser-fixture.mjs';
import {nativeProjectionFixture} from './flatex-native-projection-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {fixture as flatex} from './flatex-net-fixture.mjs';

const origin='http://127.0.0.1:4173',errors=[],requests=[];
const browser=await launchWalletBrowser();
const raw=m=>backup(m,{includeHistory:true}),sample=fixture(),{walletLinks}=sample;
const secret='synthetic-option-only';
const file=(text,name='backup.json')=>({name,mimeType:name.endsWith('csv')?'text/csv':'application/json',buffer:Buffer.from(text)});
const click=(p,id)=>p.locator(id).click();
const nav=(p,page)=>click(p,'#mobileNav [data-page='+page+']:visible,#sidebarNav [data-page='+page+']:visible');
async function profile(mobile=false){
 const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:true,colorScheme:mobile?'dark':'light',
  viewport:mobile?{width:390,height:844}:{width:1366,height:900}});
 await ctx.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin===origin){
   if(u.pathname==='/seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local fixture</title>'});
   if(u.pathname==='/')return route.fulfill({path:resolve('index.html')});
   if(/^\/(src\/|icons\/|styles\.css|manifest\.webmanifest)/.test(u.pathname))return route.fulfill({path:resolve(u.pathname.slice(1))});
  }
  requests.push(u.origin);return route.abort();
 });
 await ctx.addInitScript(()=>{
  let drive;
  Object.defineProperty(window,'FolioDriveBackup',{get:()=>drive,set(value){
   drive=value;const init=drive.init;
   drive.init=backend=>{window.mockDrive=backend;return init(backend);};
  }});
  window.readRecords=async()=>{
   const a=await import('/src/atomic-storage.js'),db=await a.openPortfolioDB();
   try{
    const rows=db.transaction('records').objectStore('records'),keys=rows.getAllKeys(),values=rows.getAll();
    return await new Promise((ok,fail)=>{
     values.onsuccess=()=>ok(JSON.stringify(Object.fromEntries(keys.result.map((k,i)=>[k,values.result[i]])),
      (_,v)=>v instanceof Map?[...v]:v));
     values.onerror=()=>fail(values.error);
    });
   }finally{db.close();}
  };
  window.put=async(value,key='portfolio')=>{
   const a=await import('/src/atomic-storage.js'),db=await a.openPortfolioDB();
   try{await new Promise((ok,fail)=>{
    const tx=db.transaction('records','readwrite');tx.objectStore('records').put(value,key);
    tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);
   });}finally{db.close();}
  };
 });
 const p=await ctx.newPage();
 p.setDefaultTimeout(7500);
 p.on('pageerror',err=>errors.push(err.message));
 p.downloads=[];p.on('download',d=>p.downloads.push(d.suggestedFilename()));
 p.decisions=[];p.prompts=[];
 p.on('dialog',d=>{
  p.prompts.push(d.message());
  const choice=p.decisions.shift();
  return choice===false?d.dismiss():d.accept(d.type()==='prompt'?choice||password:undefined);
 });
 await p.goto(origin+'/seed');
 return p;
}
async function start(p,route='?page=more#moreData'){
 await p.goto(origin+'/'+route);
 await p.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
}
async function seed(p,m,{links=[],batch=false,vault=false,legacy=false}={}){
 await p.evaluate(async ({text,links,batch,next,plan,password,secret,vault,legacy})=>{
  const {safeImport,persist}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const model=safeImport(JSON.parse(text));
  model.settings.autoRefresh='off';model.settings.alphaVantageKey=secret;
  if(vault){
   const v=await import('/src/backup-vault.js');await v.configureBackupPassword(password,password);
  }
  if(legacy){persist(model);return;}
  const s=new PortfolioStorage();await s.initialize();await s.save(model);
  for(const link of links)await s.saveWalletLink(link,{confirmed:true,expectedRevision:s.revision});
  if(batch){
   const linked=await s.saveETFPlan(plan,{confirmed:true,expectedRevision:s.revision});
   const after=safeImport(JSON.parse(next));after.etfPlans=linked.etfPlans;after.settings=linked.settings;
   await s.save(after,{trackImportBatch:true,bookingOperation:{kind:'import',id:'batch',count:1}});
  }
  s.close();
 },{text:raw(m),links,batch,next:raw(sample.draft),plan,password,secret,vault,legacy});
}
const state=p=>p.evaluate(()=>readRecords());
const records=async p=>JSON.parse(await state(p));
async function download(p,id){
 const [d]=await Promise.all([p.waitForEvent('download'),click(p,id)]);
 return readFile(await d.path(),'utf8');
}
async function restore(p,text){
 await p.evaluate(()=>document.getElementById('toast').textContent='');
 await p.locator('#backupFile').setInputFiles(file(text));
 await p.waitForFunction(()=>!document.getElementById('backupStatus').classList.contains('lab-loading'));
 return p.locator('#toast').textContent();
}
async function panel(p){
 if(!await p.locator('#backupPasswordSetup').evaluate(e=>e.open))await click(p,'#backupPasswordSetup > summary');
 await p.locator('#exportEncryptedBackup:enabled').waitFor();
}
const decrypt=(p,text)=>p.evaluate(async({text,password})=>JSON.parse(await (await import('/src/backup-vault.js')).decryptPasswordBackup(JSON.parse(text),password)),{text,password});
const close=p=>p.context().close();
function privateFree(text){
 for(const value of [...walletLinks.map(l=>l.address),secret,'walletLinks','beforeDigest','afterDigest','etfProtected'])
  assert.ok(!text.includes(value),'private data in plaintext export');
}
async function driveRestore(p,text){
 return p.evaluate(async({text,password})=>{
  const payload=JSON.parse(await mockDrive.decryptPasswordBackup(JSON.parse(text),password));
  const result=await mockDrive.unpackCompleteBackup(payload,text,password);
  const model=mockDrive.validateData(result.data,{strict:true});
  return mockDrive.restoreData(model,result.configuration);
 },{text,password});
}
async function linkedFiles(){
 const p=await profile();
 await seed(p,sample.before,{links:walletLinks,batch:true,vault:true});
 await start(p);
 const before=await state(p),plain=await download(p,'#exportBackup'),data=JSON.parse(plain);
 privateFree(plain);assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-last-backup-at')),null);
 assert.equal(data.version,10);assert.ok(data.holdingObservations);assert.equal(data.importUndo.operation.id,'batch');
 await panel(p);
 const encrypted=await download(p,'#exportEncryptedBackup'),inner=await decrypt(p,encrypted);
 assert.equal(inner.backupVersion,2);assert.deepEqual(inner.walletLinks,walletLinks);assert.equal(inner.configuration,undefined);
 assert.ok(inner.importUndo.proof.tracked);privateFree(encrypted);
 const drive=await p.evaluate(()=>mockDrive.encryptPortfolio());
 assert.deepEqual((await decrypt(p,drive)).walletLinks,walletLinks);
 await p.locator('#fullBackupIncludeSettings').check();
 const configured=await download(p,'#exportEncryptedBackup');
 assert.equal((await decrypt(p,configured)).configuration.settings.alphaVantageKey,secret);
 await nav(p,'bookings');
 const csv=await download(p,'#exportBookingCSV');privateFree(csv);
 assert.match(csv,/"manifest"/);readBookingCSV(inspectCSVBytes(Buffer.from(csv)).document);
 assert.equal(await state(p),before);
 assert.match(await restore(p,plain),/unverbundenes Ziel/);
 assert.ok(p.prompts.at(-1).includes('manuell neu verbinden'));assert.equal(await state(p),before);
 await close(p);
 const fresh=await profile(true);await start(fresh);
 assert.match(await restore(fresh,JSON.stringify(inner)),/verschlüsselter Form/);
 fresh.decisions.push(password,false);
 await restore(fresh,encrypted);assert.equal(await state(fresh),'{}');
 fresh.decisions.push(password+'wrong');assert.match(await restore(fresh,encrypted),/Passwort/);assert.equal(await state(fresh),'{}');
 assert.match(await restore(fresh,encrypted),/wiederhergestellt|übernommen/);
 const restored=await records(fresh);
 assert.deepEqual(restored.portfolio.revision,{sequence:1,linkCount:2});
 assert.deepEqual(restored.portfolio.walletLinks.map(([,link])=>link),walletLinks);
 assert.deepEqual(restored['booking-undo/batch'].proof,inner.importUndo.proof);
 assert.equal(restored.portfolio.settings.alphaVantageKey,'');
 assert.deepEqual(JSON.parse(restored.portfolio.raw),inner.portfolio);
 await panel(fresh);
 assert.deepEqual((await decrypt(fresh,await download(fresh,'#exportEncryptedBackup'))).walletLinks,walletLinks);
 assert.match(await restore(fresh,configured),/wiederhergestellt|übernommen/);
 assert.equal((await records(fresh)).portfolio.settings.alphaVantageKey,secret);
 await fresh.evaluate(async()=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),s=new PortfolioStorage();
  await s.initialize();await s.undoBooking('batch');s.close();
 });
 const undone=(await records(fresh)).portfolio;
 assert.deepEqual(JSON.parse(undone.raw),inner.importUndo.before);assert.deepEqual(undone.walletLinks,restored.portfolio.walletLinks);
 await close(fresh);
 const d=await profile();await start(d);
 assert.ok(await driveRestore(d,drive));assert.deepEqual((await records(d)).portfolio.walletLinks,restored.portfolio.walletLinks);
 const saved=await state(d);
 await assert.rejects(driveRestore(d,drive),/Backup-Passwort/);
 assert.equal(await state(d),saved);assert.deepEqual(d.downloads,[]);await close(d);
 const unlinked=await profile();await start(unlinked);
 assert.match(await restore(unlinked,plain),/wiederhergestellt|übernommen/);
 const copy=(await records(unlinked)).portfolio;
 assert.equal(copy.schemaVersion,2);assert.equal(copy.walletLinks,undefined);
 assert.deepEqual(JSON.parse(await download(unlinked,'#exportBackup')),data);
 await close(unlinked);
 console.log('PASS schema3 v10 W07, JSON, CSV manifest, encrypted ± configuration, Drive mock, fresh restore, cancel, wrong password, exact Undo');
 return encrypted;
}
async function connectMock(p,backup=''){
 await p.addInitScript(backup=>{
  const id='syntheticFolder123';
  localStorage.setItem('foliolab-open-drive-backup-settings-v1',JSON.stringify({
   clientId:'synthetic-123.apps.googleusercontent.com',mode:'off',folderId:id
  }));
  localStorage.setItem('foliolab-open-unbacked-changes','11');
  localStorage.setItem('foliolab-open-last-backup-at','2026-01-12T10:00:00.000Z');
  const remote=window.remote={uploads:[],checks:0};
  window.google={accounts:{oauth2:{initTokenClient:opts=>({
   requestAccessToken:()=>opts.callback({access_token:'synthetic-test',expires_in:3600})
  })}}};
  const original=window.fetch;
  window.fetch=async(url,opts={})=>{
   const u=new URL(url,location.href);
   if(u.origin!=='https://www.googleapis.com')return original(url,opts);
   if(u.pathname==='/drive/v3/files/'+id){
    remote.checks++;
    if(remote.hold)await new Promise(resolve=>remote.release=resolve);
    return Response.json({id,name:'Synthetic',mimeType:'application/vnd.google-apps.folder',
     capabilities:{canAddChildren:true,canListChildren:true}});
   }
   if(u.pathname==='/drive/v3/files')return Response.json({files:backup?[{id:'syntheticBackup123',
    name:'FolioLab-2026-12-01T12-00-00-000Z.encrypted.json',capabilities:{canDownload:true}}]:[]});
   if(u.pathname==='/drive/v3/files/syntheticBackup123'&&u.searchParams.get('alt')==='media')return new Response(backup);
   if(u.pathname==='/upload/drive/v3/files'&&opts.method==='POST'){
    remote.uploads.push(await opts.body.text());
    return Response.json({id:'syntheticUploaded123'});
   }
   throw Error('Unexpected mock request');
  };
 },backup);
 await start(p);
 await click(p,'#googleDriveBackupSetup > summary');await click(p,'#driveConnect');
 await p.waitForFunction(()=>FolioDriveBackup.getStatus().ready&&!FolioDriveBackup.getStatus().connecting);
}
const backupMarks=p=>p.evaluate(()=>[localStorage.getItem('foliolab-open-unbacked-changes'),
 localStorage.getItem('foliolab-open-last-backup-at'),document.getElementById('systemHeader').dataset.backup,
 FolioDriveBackup.getStatus().lastBackupAt]);
async function rollbackCancellation(){
 const source=await profile();await seed(source,sample.setup,{vault:true});await start(source);await panel(source);
 const backup=await download(source,'#exportEncryptedBackup');await close(source);
 for(const vault of [false,true]){
  const p=await profile();await seed(p,sample.base,{vault});await connectMock(p,backup);
  const initial=await state(p),marks=await backupMarks(p);
  assert.deepEqual(marks,['11','2026-01-12T10:00:00.000Z','due','']);
  // Simulate a browser refusing to save an offered file. No filesystem or
  // download acknowledgement can be inferred from a successful anchor click.
  await p.evaluate(()=>{
   window.offers=0;
   document.addEventListener('click',e=>{
    if(e.target.matches('a[download]')){window.offers++;if(window.blockSave)e.preventDefault();}
   },true);
  });
  for(const allowOffer of [false,true]){
   await p.evaluate(block=>window.blockSave=block,allowOffer);
   await p.fill('#driveRecoveryInput',password);
   p.decisions.push(true,allowOffer,...(allowOffer?[false]:[]));
   await click(p,'#driveRestore');
   await p.waitForFunction(()=>!FolioDriveBackup.getStatus().busy);
   assert.match(p.prompts.at(-1),allowOffer?/sicher gespeichert/:/Rückfallsicherung/);
   assert.match(await p.innerText('#driveBackupStatus'),/abgebrochen/);
   assert.deepEqual(await backupMarks(p),marks);
   assert.doesNotMatch(await p.textContent('#toast'),/erfolgreich|erstellt|gespeichert/);
   assert.equal(await state(p),initial);assert.deepEqual(p.downloads,[]);
   assert.deepEqual(await p.evaluate(()=>[offers,remote.uploads.length]),[Number(allowOffer),0]);
  }
  await p.evaluate(()=>window.blockSave=false);
  await p.fill('#driveRecoveryInput',password);
  const copy=await download(p,'#driveRestore');
  await p.waitForFunction(()=>!FolioDriveBackup.getStatus().busy);
  assert.match(await p.innerText('#driveBackupStatus'),/wiederhergestellt/);
  const saved=vault?(await decrypt(p,copy)).data:JSON.parse(copy);
  assert.deepEqual(saved.positions,JSON.parse(JSON.parse(initial).portfolio.raw).positions);
  const after=await backupMarks(p);
  assert.equal(after[0],'0');assert.notEqual(after[1],marks[1]);assert.equal(p.downloads.length,1);
  await close(p);
 }
 console.log('PASS Drive plain and encrypted rollback declined before offer or after blocked download, no flags, success or file');
}
async function delayedDrive(){
 for(const automatic of [false,true]){
  const p=await profile();await seed(p,withHistory(sample.before),{vault:true});await connectMock(p);
  const options=async()=>{await click(p,'#sectionParent');await panel(p);};
  const drive=async()=>{await click(p,'#sectionParent');await click(p,'#googleDriveBackupSetup > summary');};
  await options();
  const settings=p.locator('#fullBackupIncludeSettings'),history=p.locator('#fullBackupIncludeHistory');
  await settings.check();await history.check();await drive();
  const initial=await backupMarks(p);
  await p.evaluate(()=>remote.hold=true);
  if(automatic)await p.selectOption('#driveAutoMode','start');
  else await click(p,'#driveSaveNow');
  await p.waitForFunction(()=>Boolean(remote.release));
  await options();await (automatic?history:settings).uncheck();await drive();
  await p.evaluate(()=>{remote.hold=false;remote.release();});
  await p.waitForFunction(()=>!FolioDriveBackup.getStatus().busy);
  assert.deepEqual(await p.evaluate(()=>remote.uploads.length),0);
  assert.match(await p.innerText('#driveBackupStatus'),/Auswahl geändert/);
  await p.evaluate(()=>FolioDriveBackup.checkDue());
  assert.deepEqual(await p.evaluate(()=>[remote.uploads.length,remote.checks]),[0,2]);
  assert.deepEqual(await backupMarks(p),initial);
  await click(p,'#driveSaveNow');
  await p.waitForFunction(()=>!FolioDriveBackup.getStatus().busy);
  assert.match(await p.innerText('#driveBackupStatus'),/Backup erfolgreich/);
  if(!automatic){
   await p.selectOption('#driveAutoMode','start');
   await p.waitForFunction(()=>!FolioDriveBackup.getStatus().busy);
   assert.match(await p.innerText('#driveBackupStatus'),/Automatische Sicherung erfolgreich/);
  }
  const bodies=await p.evaluate(()=>remote.uploads);
  assert.equal(bodies.length,automatic?1:2);
  for(const body of bodies){
   assert.ok(!body.includes(secret)&&!body.includes('old-key'));
   const inner=await decrypt(p,body.split('\r\n').find(line=>line.includes('foliolab-open-encrypted-v2')));
   assert.equal(inner.configuration?.settings.alphaVantageKey,automatic?secret:undefined);
   assert.equal(Boolean(inner.walletHistory),!automatic);
  }
  await close(p);
 }
 console.log('PASS Drive delayed folder, revoked settings/manual and history/automatic, no POST or retry, stable uploads decrypted');
}
async function rescue(){
 const pass='synthetic-rescue-only',original='\ufeff{"broken":"e\u0301|é\r\n\ud801|😀|\udfff\u0000SYNTHETIC-LOCAL-ACCESS';
 const credentials=async(p,confirmation=pass)=>{
  await p.fill('#rescuePassword',pass);await p.fill('#rescueConfirm',confirmation);
 };
 const check=async(p,text,source,original)=>{
  assert.ok(!text.includes('SYNTHETIC-LOCAL-ACCESS'));
  const decoded=await p.evaluate(async ({text,pass})=>{
   const {readOriginalRescue}=await import('/src/original-rescue.js');
   const {hasBackupPassword}=await import('/src/backup-vault.js');
   if(await hasBackupPassword())throw Error('Unexpected vault');
   return readOriginalRescue(text,pass);
  },{text,pass});
  assert.deepEqual(decoded,{source,original});
 };
 for(const mobile of [false,true]){
  const p=await profile(mobile),damaged={schemaVersion:1,revision:1,raw:original,settings:{alphaVantageKey:secret},deleted:false};
  await p.evaluate(async({original,mobile,damaged})=>{
   if(mobile)localStorage.setItem('foliolab-open-v1',original);
   else{localStorage.setItem('foliolab-open-storage-mode','idb-v1');await put(damaged);}
  },{original,mobile,damaged});
  await start(p,'');
  const before=await state(p);
  assert.ok(await p.isDisabled('#recoverBackup'));
  await click(p,'#downloadRaw');
  assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),mobile?'dark':'light');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'rescuePassword');
  assert.ok(await p.locator('#rescueDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1));
  for(const escape of [true,false]){
   await credentials(p);
   for(const id of ['rescuePassword','rescueConfirm']){
    await click(p,'[aria-controls="'+id+'"]');
    assert.equal(await p.getAttribute('#'+id,'type'),'text');
   }
   if(escape)await p.keyboard.press('Escape');
   else await click(p,'#rescueDialog [data-dialog-close]');
   await p.waitForFunction(()=>document.activeElement.id==='downloadRaw');
   await click(p,'#downloadRaw');
   assert.equal(await p.evaluate(()=>document.activeElement.id),'rescuePassword');
   for(const id of ['rescuePassword','rescueConfirm']){
    assert.equal(await p.inputValue('#'+id),'');
    assert.equal(await p.getAttribute('#'+id,'type'),'password');
    const eye=p.locator('[aria-controls="'+id+'"]');
    assert.equal(await eye.getAttribute('aria-pressed'),'false');
    assert.match(await eye.getAttribute('aria-label'),/anzeigen$/);
   }
  }
  await credentials(p,pass+'x');await click(p,'#rescueSubmit');assert.match(await p.innerText('#rescueStatus'),/stimmen nicht/);
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>document.activeElement.id==='downloadRaw'&&!document.getElementById('rescuePassword').value);
  assert.ok(await p.isDisabled('#recoverBackup'));assert.deepEqual(p.downloads,[]);
  await click(p,'#downloadRaw');await credentials(p);
  await p.evaluate(()=>{document.getElementById('rescueSubmit').click();document.querySelector('#rescueDialog [data-dialog-close]').click();});
  await p.waitForFunction(()=>!document.getElementById('rescuePassword').value);
  await click(p,'#downloadRaw');await credentials(p);
  const text=await download(p,'#rescueSubmit');
  await check(p,text,mobile?'damaged-local':'damaged-idb',mobile?original:damaged);
  assert.equal(p.downloads.length,1);assert.ok(await p.isDisabled('#recoverBackup'));
  assert.equal(await state(p),before);if(mobile)assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-v1')),original);
  await click(p,'#rescueSaved');assert.ok(await p.isEnabled('#recoverBackup'));
  assert.match(await restore(p,text),/Rettungsarchiv/);assert.equal(await state(p),before);
  if(!mobile){
   const next=p.waitForEvent('framenavigated');
   await p.locator('#backupFile').setInputFiles(file(raw(sample.before)));
   await next;await p.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
   assert.equal((await records(p)).portfolio.revision,2);
  }
  await close(p);
 }
 const history=await profile();await seed(history,sample.before);
 await history.evaluate(original=>put({raw:original},'journal-history-original'),original);await start(history);
 const before=await state(history);
 await click(history,'#historyRecoveryOptions > summary');await click(history,'#exportHistoryOriginal');await credentials(history);
 const text=await download(history,'#rescueSubmit');await check(history,text,'history',original);
 assert.equal(await state(history),before);await close(history);
 for(const variant of ['size','unsupported','protected']){
  const p=await profile();
  await p.evaluate(async variant=>{
   localStorage.setItem('foliolab-open-storage-mode','idb-v1');
   await put({raw:variant==='size'?'x'.repeat(4500000):variant==='unsupported'?new Blob(['synthetic']):'{',
    schemaVersion:variant==='protected'?3:1,revision:1,deleted:false});
  },variant);
  await start(p,'');const before=await state(p);
  await click(p,'#downloadRaw');await credentials(p);await click(p,'#rescueSubmit');
  await p.locator('#rescueStatus').filter({hasText:'Keine Datei'}).waitFor();
  assert.ok(await p.isDisabled('#recoverBackup'));assert.deepEqual(p.downloads,[]);assert.ok(await state(p)===before);
  await close(p);
 }
 console.log('PASS history, damaged-local/IDB rescue, abort, mismatch, confirmed recovery, unsupported/size/schema3 refusal, desktop/light + mobile/dark focus');
}
function withHistory(model,walletKey='old-key'){
 return {...model,walletHistory:{schema:1,pending:[],sessions:[{id:'session',chain:'eth',walletKey,acceptedAt:NOW,events:[event()],streams:[stream()]}]}};
}
async function legacy(){
 const f=ethereumBridgeFixture(),options={ethereumBridge:prepareKrakenEthereumBridge(f.m,f.group,f.proofInput),openingConfirmed:true};
 const {baseline}=previewKrakenImport(f.m,[f.text],f.assignments,options);
 const bridge=confirmKrakenImport(f.m,[f.text],f.assignments,{...options,baseline,confirmed:true});
 const setup=structuredClone(sample.before),{providerId,accountId}=setup.positions.at(-1);
 const near=createPosition({providerId,accountId,name:'Synthetic',kind:'crypto',symbol:'NEAR',
  quantityExact:'1.000000000000000000000001',price:1,wallet:{enabled:true,chain:'near',address:'synthetic.test'}},setup);
 setup.positions.push(near);setup.openingPositions.push({positionId:near.id,source:'observed-opening',asOf:null,
  costBasisExact:null,realizedPnLExact:null,quantityExact:near.quantityExact});
 const historical=withHistory(sample.before,JSON.stringify(['historical',JSON.stringify({owner:['0x'+'cd'.repeat(20)]})]));
 for(const [m,legacy] of [[bridge,false],[setup,true],[historical,false],[historical,true]]){
  const p=await profile();await seed(p,m,{legacy,vault:true});await start(p);
  const before=await state(p),local=await p.evaluate(()=>localStorage.getItem('foliolab-open-v1'));
  await p.evaluate(()=>{
   const stringify=JSON.stringify;window.manifests=0;
   JSON.stringify=(v,...a)=>{if(Array.isArray(v)&&v[0]==='foliolab-bookings')manifests++;return stringify(v,...a);};
  });
  const denied=async id=>{
   await p.evaluate(()=>document.getElementById('toast').textContent='');
   await click(p,id);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('Klartext-Export gestoppt'));
  };
  await denied('#exportBackup');
  if(legacy){
   await click(p,'#storageMigrationSetup > summary');await denied('#migrateToIDB');
   assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-storage-mode')),null);
  }
  await nav(p,'bookings');await denied('#exportBookingCSV');
  assert.equal(await p.evaluate(()=>window.manifests),0);assert.deepEqual(p.downloads,[]);
  assert.equal(await state(p),before);assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-v1')),local);
  await start(p);await panel(p);
  await p.locator('#fullBackupIncludeHistory').check();
  const inner=await decrypt(p,await download(p,'#exportEncryptedBackup'));
  assert.equal(inner.backupVersion,1);assert.equal(inner.configuration,undefined);
  assert.deepEqual(inner.data.bookings,m.bookings);
  if(legacy&&m===setup)assert.equal(inner.data.positions.at(-1).wallet.address,'synthetic.test');
  if(m===historical)assert.equal(inner.walletHistory.sessions[0].walletKey,m.walletHistory.sessions[0].walletKey);
  await close(p);
 }
 const p=await profile();await seed(p,withHistory(sample.before),{legacy:true,vault:true});await start(p);
 await click(p,'#storageMigrationSetup > summary');p.decisions.push(true,false);
 const plain=JSON.parse(await download(p,'#migrateToIDB'));assert.ok(plain.walletHistory);privateFree(JSON.stringify(plain));
 assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-storage-mode')),null);
 await panel(p);await p.locator('#fullBackupIncludeSettings').check();
 const next=p.waitForEvent('framenavigated'),text=await download(p,'#migrateToIDB');
 await next;await p.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
 const full=await decrypt(p,text);assert.equal(full.configuration.settings.alphaVantageKey,secret);assert.ok(full.walletHistory);
 assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-storage-mode')),'idb-v1');await close(p);
 console.log('PASS legacy bridge/NEAR + nested historical keys STOP before manifest, encrypted v1, migration abort and confirmed cutover with history');
}
async function preImport(){
 const disclose=async(p,id)=>{
  if(!await p.locator(id).evaluate(e=>e.open))await click(p,id+' > summary');
 };
 for(const [kind,id,approve] of [['shared','[data-shared=backup]','[data-shared=approve]'],
   ['native','#flatexNativeBackup','#flatexNativeAccept'],['broker','#csvBackupNow',null]]){
  const p=await profile(true),f=kind==='shared'?flatex():nativeProjectionFixture();
  const model=withHistory(f.model);
  for(const key of ['providers','accounts','positions','openingPositions'])model[key].push(...sample.setup[key]);
  await seed(p,model,{links:walletLinks});
  async function review(){
   await start(p,'?page=bookings');await openCSVFromBookings(p);
   if(kind==='shared'){
    const text=nativeFlatexCSV('account',[{4:'Zinsgutschrift',5:'SYN-INT',6:'4,25'},{4:'Kapitalertragsteuer',5:'SYN-TAX',6:'-1,17'}]);
    await reconcileOriginals(p,file(text,'synthetic-account.csv'));
    await p.selectOption('#flatexBindingAccount-0','c');await p.check('#flatexBindingConfirm-0');
    await p.selectOption('[data-shared-flatex=mode]','cash');
    await p.fill('[data-shared-flatex=date]','1999-01-01');await p.dispatchEvent('[data-shared-flatex=date]','change');
    await p.check('[data-shared-flatex=opening]');await click(p,'[data-shared=simulate]');
   }else if(kind==='native'){
    await selectCSVFormat(p,'flatex-native');await p.locator('#csvFlatexDepot').setInputFiles(file(f.text,'synthetic.csv'));
    await p.locator('#flatexNativeBindings').waitFor();await disclose(p,'#flatexNativeBindings');
    await p.selectOption('#flatexBindingAccount-0','depot');await p.check('#flatexBindingConfirm-0');
    await disclose(p,'#flatexNativeSimulation');await p.selectOption('#flatexSimulationMode','append');await click(p,'#flatexSimulationRun');
   }else{
    await selectCSVFormat(p,'flatex');
    await p.locator('#csvFile').setInputFiles(file('Buchtag;Valuta;ISIN;Bezeichnung;Nominal;Buchungsinformationen;TA-Nr.;Kurs;Depot\n20.10.2025;21.10.2025;IE00SYNTH001;ETF;2;ORDER Kauf;4711;100,25;123','depot.csv'));
    await p.selectOption('#csvBrokerAccount','depot');await p.check('#csvBrokerConfirm');
   }
   await p.locator(id+':enabled').waitFor();assert.ok(await p.isDisabled('#saveDialog'));
  }
  await review();const before=await state(p);
  p.decisions.push(false);await click(p,id);
  const status=kind==='shared'?'[data-shared=status]':kind==='native'?'#dialogError':'#csvBackupStatus';
  await p.locator(status).filter({hasText:'Sicherung abgebrochen'}).waitFor({state:'attached'});
  assert.deepEqual(p.downloads,[]);assert.ok(await p.isDisabled('#saveDialog'));assert.equal(await state(p),before);
  await review();const text=await download(p,id);privateFree(text);
  assert.equal(Boolean(JSON.parse(text).walletHistory),kind!=='broker');
  if(approve)await p.check(approve);
  assert.ok(await p.isEnabled('#saveDialog'));assert.equal(await state(p),before);
  await p.evaluate(async()=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),s=new PortfolioStorage();
   const current=await s.initialize();current.settings.showSmall=!current.settings.showSmall;await s.save(current);s.close();
  });
  const changed=await state(p);assert.notEqual(changed,before);
  await click(p,id);await p.locator(status).filter({hasText:/geändert|aktuell|neu laden/}).waitFor({state:'attached'});
  assert.equal(p.downloads.length,1);assert.ok(await p.isDisabled('#saveDialog'));assert.equal(await state(p),changed);
  await close(p);console.log('PASS '+kind+' pre-import download, history scope, cancellation and competing revision');
 }
}
async function conflict(encrypted){
 for(const variant of ['abort','competing']){
  const p=await profile();await start(p);
  // Queue a real, independent IDB commit just before the restore transaction
  // opens, or abort its successful put before tx.oncomplete.
  await p.evaluate(async ({variant,raw})=>{
   const a=await import('/src/atomic-storage.js'),m=await import('/src/model.js');
   const peer=await a.openPortfolioDB(),open=IDBDatabase.prototype.transaction,put=IDBObjectStore.prototype.put;
   if(variant==='competing'){
    IDBDatabase.prototype.transaction=function(scope,mode,...args){
     if(this.name===a.PORTFOLIO_DB&&mode==='readwrite'){
      IDBDatabase.prototype.transaction=open;
      window.competing=a.commitPortfolioRecord(peer,{expectedRevision:null,raw,settings:m.defaultSettings(),confirmedActive:true});
     }
     return open.call(this,scope,mode,...args);
    };
   }else{
    IDBObjectStore.prototype.put=function(value,key){
     const result=put.call(this,value,key);
     if(this.name==='records'&&key==='portfolio'){
      IDBObjectStore.prototype.put=put;
      result.addEventListener('success',()=>{window.aborted=true;this.transaction.abort();});
     }
     return result;
    };
   }
  },{variant,raw:raw(sample.before)});
  const msg=await restore(p,encrypted);
  if(variant==='abort'){
   assert.ok(await p.evaluate(()=>window.aborted));assert.equal(await state(p),'{}');
   assert.match(msg,/abgebrochen|abort/i);
  }else{
   assert.match(msg,/anderen Tab/);
   assert.deepEqual((await records(p)).portfolio,await p.evaluate(()=>window.competing));
  }
  assert.equal(await p.evaluate(()=>localStorage.getItem('foliolab-open-storage-mode')),null);
  assert.equal(await p.evaluate(async()=>(await import('/src/backup-vault.js')).hasBackupPassword()),false);
  await close(p);
 }
 console.log('PASS linked fresh restore real post-put abort and competing IDB commit, no vault adoption');
}
async function compatibility(){
 const p=await profile();await start(p);
 const empty=JSON.parse(await download(p,'#exportBackup'));assert.deepEqual(empty.positions,[]);assert.equal(await state(p),'{}');
 for(const depth of [129,134]){
  const m=blankModel(),extra=JSON.parse('['.repeat(depth)+'"synthetic"'+']'.repeat(depth));
  m.snapshots.push({id:'s',date:'2025-01-02',total:1,totalEURExact:'1',revisions:[{extra}]});
  const msg=await restore(p,raw(m));
  assert.match(msg,/wiederhergestellt|übersprungen/);
  assert.equal((await records(p)).portfolio.revision,depth===129?1:2);
 }
 const old=await p.evaluate(async({raw,password})=>(await import('/src/crypto-backup.js')).encryptBackup(raw,password),{raw:raw(sample.before),password});
 assert.match(await restore(p,old),/wiederhergestellt/);assert.equal((await records(p)).portfolio.revision,3);
 await close(p);
 const regular=await profile();await seed(regular,withHistory(sample.before),{vault:true});await start(regular);await panel(regular);
 const encrypted=await download(regular,'#exportEncryptedBackup');
 const inner=await decrypt(regular,encrypted);assert.equal(inner.backupVersion,1);assert.equal(inner.walletHistory,undefined);
 await regular.check('#fullBackupIncludeHistory');await regular.check('#fullBackupIncludeSettings');
 const configured=await download(regular,'#exportEncryptedBackup');
 const drive=await regular.evaluate(()=>mockDrive.encryptPortfolio());
 const payload=await decrypt(regular,drive);assert.ok(payload.walletHistory);assert.equal(payload.configuration.settings.alphaVantageKey,secret);
 await close(regular);
 const fresh=await profile();await start(fresh);
 assert.match(await restore(fresh,encrypted),/wiederhergestellt/);
 assert.match(await restore(fresh,configured),/wiederhergestellt/);
 const rec=(await records(fresh)).portfolio;
 assert.equal(rec.settings.alphaVantageKey,secret);assert.ok(JSON.parse(rec.raw).walletHistory);
 await close(fresh);
 for(const mobile of [false,true]){
  const linked=await profile(mobile);
  await seed(linked,withHistory(sample.before),{links:walletLinks,vault:true});
  await start(linked);await panel(linked);
  const initial=await state(linked),saved=JSON.parse(JSON.parse(initial).portfolio.raw);
  const label='Bestätigte Wallet-Historien einschließen';
  const option=linked.getByRole('checkbox',{name:label,exact:true});
  assert.ok(!await option.isChecked());
  await click(linked,'#exportEncryptedBackup');
  const notice=linked.locator('#toast[role=status]').filter({hasText:'„'+label+'“ aktivieren'});
  await notice.waitFor();
  assert.ok(await notice.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&el.scrollHeight<=el.clientHeight+1;
  }));
  await assert.rejects(linked.evaluate(()=>mockDrive.encryptPortfolio()),/Wallet-Historien/);
  assert.deepEqual(linked.downloads,[]);assert.equal(await state(linked),initial);
  if(mobile)await option.check();
  else{await option.focus();await linked.keyboard.press('Space');}
  assert.ok(await option.isChecked());assert.ok(!await linked.isChecked('#fullBackupIncludeSettings'));
  const text=await download(linked,'#exportEncryptedBackup');
  const verified=await decrypt(linked,text);
  assert.deepEqual(verified.portfolio.walletHistory,saved.walletHistory);
  assert.deepEqual(verified.walletLinks,walletLinks);assert.equal(verified.configuration,undefined);
  assert.equal(await state(linked),initial);
  const target=await profile(mobile);await start(target);
  assert.match(await restore(target,text),/wiederhergestellt/);
  const restored=(await records(target)).portfolio;
  assert.deepEqual(JSON.parse(restored.raw).walletHistory,saved.walletHistory);
  assert.deepEqual(restored.walletLinks.map(([,link])=>link),walletLinks);
  await close(target);await close(linked);
 }
 console.log('PASS pristine export, deep v3 129/134, legacy encryption, regular complete v1 ± history/preferences, protected history opt-in');
}
async function checkEmptyFile(p,text,portfolio){
 privateFree(text);
 assert.equal(JSON.parse(text).format,'foliolab-open-encrypted-v2');
 const inner=await decrypt(p,text);
 assert.equal(inner.backupVersion,2);
 assert.deepEqual(inner.walletLinks,[]);assert.equal(inner.linkCount,0);assert.equal(inner.walletLinksEmpty,true);
 assert.equal(inner.configuration,undefined);
 assert.deepEqual(inner.portfolio,portfolio);
 return inner;
}
async function afterReset(version){
 const etf=version===10,source=await profile();
 await seed(source,etf?sample.before:sample.setup,{links:walletLinks.slice(0,1),vault:true,batch:etf});
 await start(source);await panel(source);
 const prior=await download(source,'#exportEncryptedBackup'),positive=await decrypt(source,prior);
 assert.equal(positive.portfolio.version,version);assert.equal(positive.linkCount,1);
 assert.ok(!Object.hasOwn(positive,'walletLinksEmpty'));
 await close(source);
 const p=await profile();await start(p);
 assert.match(await restore(p,prior),/wiederhergestellt/);
 assert.deepEqual((await records(p)).portfolio.revision,{sequence:1,linkCount:1});
 await click(p,'#deleteAll');await p.locator('#toast').filter({hasText:'Migrationskopien gelöscht'}).waitFor();
 const deleted=(await records(p)).portfolio;
 assert.equal(deleted.schemaVersion,3);assert.equal(deleted.raw,null);assert.deepEqual(deleted.walletLinks,[]);
 assert.deepEqual(deleted.revision,{sequence:2,linkCount:0});
 await start(p,'?page=more');await click(p,'#addAccount');
 await p.fill('#providerName','After reset');
 if(etf){await p.selectOption('#providerType','bank');await p.fill('#accountOpeningAmount','120');}
 await click(p,'#saveDialog');await p.locator('#editDialog').waitFor({state:'hidden'});
 await start(p);await panel(p);
 const active=(await records(p)).portfolio,data=JSON.parse(active.raw);
 assert.deepEqual(active.revision,{sequence:3,linkCount:0});assert.equal(active.schemaVersion,3);
 assert.equal(data.providers[0].name,'After reset');assert.equal(data.version,etf?10:3);
 if(etf)assert.equal(data.positions[0].quantityExact,'120');
 const saved=await state(p),text=await download(p,'#exportEncryptedBackup');
 const inner=await checkEmptyFile(p,text,data);
 const drive=await p.evaluate(()=>mockDrive.encryptPortfolio());
 await checkEmptyFile(p,drive,data);assert.equal(await state(p),saved);

 const fresh=await profile();await start(fresh);
 assert.match(await restore(fresh,JSON.stringify(inner)),/verschlüsselter Form/);
 assert.equal(await state(fresh),'{}');
 assert.match(await restore(fresh,text),/wiederhergestellt/);
 const checkRecord=async(page,sequence)=>{
  const record=(await records(page)).portfolio;
  assert.equal(record.schemaVersion,3);assert.equal(record.etfProtected,etf);
  assert.deepEqual(record.walletLinks,[]);assert.deepEqual(record.revision,{sequence,linkCount:0});
  assert.deepEqual(JSON.parse(record.raw),data);
 };
 await checkRecord(fresh,1);await start(fresh);await panel(fresh);
 await checkEmptyFile(fresh,await download(fresh,'#exportEncryptedBackup'),data);

 // Both replacements must explicitly warn and allow cancellation with the links intact.
 const loss=/vorhandenen Wallet-Verbindungen auf diesem Gerät gehen verloren/;
 assert.match(await restore(fresh,prior),/wiederhergestellt/);
 const connected=await state(fresh);
 fresh.decisions.push(password,false);await restore(fresh,text);
 assert.match(fresh.prompts.at(-1),loss);assert.equal(await state(fresh),connected);
 assert.match(await restore(fresh,text),/wiederhergestellt/);
 await checkRecord(fresh,3);await close(fresh);
 const rollback=async replacement=>{
  const [d,ok]=await Promise.all([p.waitForEvent('download'),driveRestore(p,replacement)]);
  assert.ok(ok);return readFile(await d.path(),'utf8');
 };
 const emptyCopy=await rollback(prior);
 await checkEmptyFile(p,emptyCopy,data);
 const restored=await state(p);
 assert.deepEqual(JSON.parse(restored).portfolio.walletLinks.map(([,link])=>link),positive.walletLinks);
 p.decisions.push(false);await assert.rejects(driveRestore(p,drive),/abgebrochen/);
 assert.match(p.prompts.at(-1),loss);assert.equal(await state(p),restored);
 const linkedCopy=await rollback(drive);
 assert.deepEqual((await decrypt(p,linkedCopy)).walletLinks,positive.walletLinks);
 await checkRecord(p,5);await close(p);
 console.log('PASS v'+version+' fresh linked restore, confirmed delete, account, protected empty download, fresh restore, re-export, local and Drive loss warning/cancel, both encrypted rollbacks');
 return text;
}
async function protectedCases(encrypted){
 const empty=await profile();await seed(empty,blankModel(),{vault:true});
 await empty.evaluate(async()=>{
  const {portfolio}=JSON.parse(await readRecords());
  await put({...portfolio,schemaVersion:3,etfProtected:false,walletLinks:new Map(),revision:{sequence:portfolio.revision,linkCount:0}});
 });
 await start(empty);const before=await state(empty);
 const plain=await download(empty,'#exportBackup');assert.equal(JSON.parse(plain).positions.length,0);privateFree(plain);
 await panel(empty);
 await checkEmptyFile(empty,await download(empty,'#exportEncryptedBackup'),JSON.parse(JSON.parse(before).portfolio.raw));
 assert.equal(empty.downloads.length,2);assert.equal(await state(empty),before);await close(empty);
 const broken=await profile();await seed(broken,sample.before,{links:walletLinks,batch:true,vault:true});
 await broken.evaluate(async()=>{
  const undo=JSON.parse(await readRecords())['booking-undo/batch'];
  delete undo.proof;await put(undo,'booking-undo/batch');
 });
 await start(broken);const unchanged=await state(broken);
 for(const id of ['#exportBackup','#exportEncryptedBackup','#exportBookingCSV']){
  if(id==='#exportEncryptedBackup')await panel(broken);
  if(id==='#exportBookingCSV')await nav(broken,'bookings');
  await broken.evaluate(()=>document.getElementById('toast').textContent='');
  await click(broken,id);await broken.waitForFunction(()=>document.querySelector('#toast.toast-error')?.textContent);
 }
 await assert.rejects(broken.evaluate(()=>mockDrive.encryptPortfolio()));
 assert.deepEqual(broken.downloads,[]);assert.equal(await state(broken),unchanged);await close(broken);
 const p=await profile();await seed(p,sample.before,{links:walletLinks,batch:true,vault:true});await start(p);
 const initial=await state(p),marks=await backupMarks(p);
 const pending=p.waitForEvent('download');
 p.decisions.push(true,true,true,false);
 await assert.rejects(driveRestore(p,encrypted),/abgebrochen/);
 assert.match(p.prompts.at(-1),/sicher gespeichert/);
 assert.deepEqual(await backupMarks(p),marks);
 const copy=await decrypt(p,await readFile(await (await pending).path(),'utf8'));
 assert.deepEqual(copy.walletLinks,walletLinks);assert.ok(copy.importUndo.proof.tracked);
 assert.equal(await state(p),initial);await close(p);
 console.log('PASS schema3 active blank portfolio encrypted, absent Undo proof refused, protected Drive rollback downloaded and replacement cancelled');
}
// The link itself still uses the private controller. Setup, downloads, fresh
// restore, cancellation and the actual destructive Undo use the shipped UI.
// Re-encode a deterministic public test vector with the other mainnet headers.
function publicKey(version){
 const abc='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
 let n=0n;
 for(const c of ledgerXpub)n=n*58n+BigInt(abc.indexOf(c));
 const bytes=Buffer.alloc(82);
 for(let i=81;i>=0;i--){bytes[i]=Number(n&255n);n>>=8n;}
 bytes.writeUInt32BE(version);
 const sha=b=>createHash('sha256').update(b).digest();
 sha(sha(bytes.subarray(0,78))).copy(bytes,78,0,4);
 n=BigInt('0x'+bytes.toString('hex'));
 let result='';
 while(n){result=abc[Number(n%58n)]+result;n/=58n;}
 return result;
}
async function walletDialogFocus(){
 for(const [width,height,long] of [[667,320,false],[667,320,true],[320,568,true],[390,844,true],[1366,900,true]]){
  const p=await profile(width<720);
  await p.setViewportSize({width,height});
  const {setup,walletLinks:[,btc]}=fixture();
  if(long){
   setup.providers[0].name='P'.repeat(80);
   setup.accounts[0].name='K'.repeat(100);
  }
  await seed(p,setup,{links:[{...btc,address:ledgerXpub,addressType:'p2wpkh'}]});
  await start(p,'?page=more#moreSources');
  assert.equal(await p.getAttribute('html','data-theme'),width<720?'dark':'light');
  await click(p,'#walletSources > summary');
  const source=p.locator('[data-local-wallet]').filter({hasText:'BTC'});
  const before=await state(p);
  async function check(id){
   // Measure before Playwright can scroll the next control into view.
   const geometry=await p.evaluate(id=>{
    const dialog=document.querySelector('#editDialog'),fields=document.querySelector('#dialogFields');
    const elements=[document.activeElement];
    if(id==='dialogTitle')elements.push(fields.querySelector('.wallet-target'));
    const clipped=elements.filter(el=>{
     const r=el.getBoundingClientRect(),d=dialog.getBoundingClientRect();
     const f=fields.contains(el)?fields.getBoundingClientRect():d;
     return r.top<Math.max(0,d.top,f.top)||r.bottom>Math.min(innerHeight,d.bottom,f.bottom)||
      r.left<Math.max(0,d.left,f.left)||r.right>Math.min(innerWidth,d.right,f.right);
    }).map(el=>el.id||el.className);
    return {focus:document.activeElement.id,clipped};
   },id);
   assert.deepEqual(geometry,{focus:id,clipped:[]},width+'×'+height+' '+id);
  }
  await source.click();await p.locator('#localWalletAddress').waitFor();
  await check('localWalletAddress');
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>document.activeElement.matches('[data-local-wallet]'));
  await p.keyboard.press('Enter');await p.locator('#localWalletAddress').waitFor();
  await check('localWalletAddress');
  await p.fill('#localWalletAddress',publicKey(0x049d7cb2));
  await click(p,'#saveDialog');
  await p.locator('#confirmWalletLink').waitFor();
  assert.equal(await p.innerText('#saveDialog'),'Adresse ersetzen');
  await check('dialogTitle');
  assert.equal(await p.textContent('.wallet-target strong'),setup.providers[0].name+' · '+setup.accounts[0].name);
  if(height<=568){
   await p.mouse.move(width/2,height/2);
   await p.mouse.wheel(0,150);
   await p.waitForFunction(()=>document.querySelector('#editDialog').scrollTop||document.querySelector('#dialogFields').scrollTop);
  }
  await p.keyboard.press('Tab');await p.keyboard.press('Tab');
  await check('confirmWalletLink');
  await p.keyboard.press('Tab');await p.keyboard.press('Enter');
  await check('localWalletAddress');
  await click(p,'#cancelDialog');
  await p.waitForFunction(()=>document.activeElement.matches('[data-local-wallet]'));
  assert.equal(await state(p),before);
  await close(p);
  console.log('PASS BTC-HD focus, reopen, replace preview, back and cancel',width,height,long?'long':'short');
 }
}
async function localWalletUI(){
 const route='?page=more#moreSources';
 const open=async p=>{
  await start(p,route);await click(p,'#walletSources > summary');
 };
 const source=(p,symbol)=>p.locator('[data-local-wallet]').filter({hasText:symbol});
 async function layout(p){
  const problems=await p.evaluate(()=>{
   const clipped=[document.documentElement,...document.querySelectorAll('#walletSourceActions button,#editDialog[open],#editorForm,#dialogFields,.wallet-link,.wallet-link code,.wallet-link fieldset,.dialog-footer #saveDialog')]
    .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.tagName);
   const save=document.querySelector('#saveDialog').getBoundingClientRect();
   if(save.bottom>innerHeight||save.top<0||save.height<44)clipped.push('save');
   return clipped;
  });
  assert.deepEqual(problems,[]);
  assert.equal(await p.locator('#editDialog .btn.primary:visible').count(),1);
 }
 async function review(p,symbol,address){
  await source(p,symbol).click();
  await p.locator('#localWalletAddress').waitFor();
  if(!address)await click(p,'#disconnectWallet');
  else{
   await p.fill('#localWalletAddress',address);await click(p,'#saveDialog');
   if(address===ledgerXpub){
    await p.locator('#walletScripts').waitFor();
    assert.equal(await p.locator('#walletScripts input').count(),3);
    assert.equal(await p.locator('#walletScripts input:checked').count(),0);
    await layout(p);
    assert.match(await p.innerText('#walletScripts'),/bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu/);
    await p.check('#walletScripts [value=p2wpkh]');
    await click(p,'#saveDialog');
   }
  }
  await p.locator('#confirmWalletLink').waitFor();
  assert.ok((await p.innerText('.wallet-target')).includes(symbol));
  if(address)assert.ok((await p.innerText('.wallet-link')).includes(address));
  await layout(p);
 }
 async function confirm(p){
  await p.check('#confirmWalletLink');
  await p.locator('#saveDialog').evaluate(button=>{button.click();button.click();});
  await p.locator('#editDialog').waitFor({state:'hidden'});
  await p.waitForFunction(()=>!document.querySelector('.wallet-link'));
 }
 const rows=[['BTC','Bitcoin'],['ETH','Ethereum'],['XRP','XRP Ledger'],['LINK','Polygon'],['stETH','Base'],
  ['SOL','Solana'],['SOL','Solana']].map(([symbol,network],i)=>({...token,symbol,network,name:symbol,account:'Depot '+i}));
 const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows});
 draft.accounts.at(-1).name=draft.accounts.at(-2).name;
 const p=await profile(true);
 await seed(p,draft,{vault:true});await open(p);
 assert.equal(await p.getAttribute('html','data-theme'),'dark');
 assert.equal(await p.locator('[data-local-wallet]').count(),3);
 for(const symbol of ['SOL','LINK','STETH'])assert.equal(await source(p,symbol).count(),0);
 const initial=await state(p);
 await source(p,'BTC').click();
 for(const value of ['xprv'+'A'.repeat(100),'xpub'+'A'.repeat(100)]){
  await p.fill('#localWalletAddress',value);await click(p,'#saveDialog');
  await p.locator('#dialogError:not(.hidden)').waitFor();
  assert.equal(await p.locator('#confirmWalletLink').count(),0);
 }
 await p.keyboard.press('Escape');await p.locator('#editDialog').waitFor({state:'hidden'});
 assert.equal(await state(p),initial);
 const btc='1'+'B'.repeat(32),eth='0x'+'cd'.repeat(20),xrp='r'+'B'.repeat(30);
 await review(p,'BTC',btc);
 await click(p,'#saveDialog');assert.equal(await state(p),initial);
 await click(p,'#cancelDialog');await p.locator('#editDialog').waitFor({state:'hidden'});
 assert.equal(await state(p),initial);
 let sequence=JSON.parse(initial).portfolio.revision;
 const links=new Map();
 for(const [symbol,address,chain,type] of [
  ['BTC',btc,'btc'],['BTC',ledgerXpub,'btc-hd','p2wpkh'],['BTC',publicKey(0x049d7cb2),'btc-hd','p2sh-p2wpkh'],
  ['BTC',publicKey(0x04b24746),'btc-hd','p2wpkh'],['ETH',eth,'evm'],['XRP',xrp,'xrp'],
  ['XRP'],['ETH'],['BTC']
 ]){
  await review(p,symbol,address);
  await confirm(p);
  const record=(await records(p)).portfolio;
  const id=draft.positions.find(pos=>pos.symbol===symbol).id;
  if(address)links.set(id,address);else links.delete(id);
  assert.deepEqual(record.revision,{sequence:++sequence,linkCount:links.size});
  assert.equal(record.raw,JSON.parse(initial).portfolio.raw);
  assert.deepEqual(record.walletLinks.map(([id,l])=>[id,l.address]),[...links]);
  if(address){
   const link=new Map(record.walletLinks).get(id);
   assert.deepEqual([link.chain,link.chainId,link.addressType],[chain,chain==='evm'?1:undefined,type]);
   assert.ok(!(await p.innerText('#walletSourceActions')).includes(address));
  }
 }
 await nav(p,'positions');
 await click(p,'[data-action=select-positions]');
 await click(p,'[data-action=edit-position][data-id="'+draft.positions[0].id+'"]');
 assert.ok(await p.locator('#positionWalletMore').isHidden());
 await click(p,'#cancelDialog');
 await start(p);await panel(p);
 await checkEmptyFile(p,await download(p,'#exportEncryptedBackup'),JSON.parse(JSON.parse(initial).portfolio.raw));
 await close(p);
 console.log('PASS mobile dark native links, HD x/y/z, duplicate labels and unsupported tokens, invalid key, cancel, double tap, last disconnect and protected empty');
 const desktop=await profile();
 await seed(desktop,sample.before,{links:walletLinks,batch:true,vault:true});await open(desktop);
 assert.equal(await desktop.getAttribute('html','data-theme'),'light');
 const other=await desktop.context().newPage();
 other.setDefaultTimeout(7500);other.on('pageerror',e=>errors.push(e.message));
 await open(other);
 const prior=await records(desktop);
 await review(other,'ETH',undefined);
 await review(desktop,'ETH',eth);
 await confirm(desktop);
 const winner=await state(desktop);
 await other.check('#confirmWalletLink');await click(other,'#saveDialog');
 await other.locator('#dialogError:not(.hidden)').waitFor();
 assert.equal(await state(desktop),winner);
 await other.close();
 await review(desktop,'BTC');await confirm(desktop);
 const changed=await records(desktop);
 assert.equal(changed.portfolio.raw,prior.portfolio.raw);
 assert.deepEqual(changed['booking-undo/batch'],prior['booking-undo/batch']);
 await nav(desktop,'bookings');await click(desktop,'#undoBookingAction');
 await desktop.locator('#bookingUndo').waitFor({state:'hidden'});
 const undone=(await records(desktop)).portfolio;
 assert.equal(undone.raw,prior['booking-undo/batch'].raw);
 assert.deepEqual(undone.walletLinks.map(([,l])=>l.address),[eth]);
 await open(desktop);
 assert.match(await source(desktop,'ETH').innerText(),/Adresse hinterlegt/);
 await start(desktop);await click(desktop,'#deleteAll');
 await desktop.locator('#toast').filter({hasText:'Migrationskopien gelöscht'}).waitFor();
 assert.deepEqual((await records(desktop)).portfolio.walletLinks,[]);
 await start(desktop,route);
 assert.equal(await desktop.locator('[data-local-wallet]').count(),0);
 await close(desktop);
 console.log('PASS desktop light, competing tabs, W07/v10, genuine financial Undo, reload and clear');
}

async function tokenWalletUI(){
 const {base,draft,links}=identityFixture(),[eth,steth,link,sonic]=links;
 const open=async p=>{
  await start(p,'?page=more#moreSources');
  await click(p,'#walletSources > summary');
 };
 const source=(p,l)=>p.locator('[data-local-wallet][data-wallet-position="'+l.positionId+'"]');
 const focus=async(p,id)=>{
  const visible=await p.evaluate(id=>{
   const el=document.activeElement,dialog=document.querySelector('#editDialog'),fields=document.querySelector('#dialogFields');
   const r=el.getBoundingClientRect(),d=dialog.getBoundingClientRect(),f=fields.contains(el)?fields.getBoundingClientRect():d;
   return el.id===id&&r.top>=Math.max(0,d.top,f.top)&&r.bottom<=Math.min(innerHeight,d.bottom,f.bottom)&&
    r.left>=Math.max(0,d.left,f.left)&&r.right<=Math.min(innerWidth,d.right,f.right);
  },id);
  assert.ok(visible,id+' focus clipped or missing at '+JSON.stringify(p.viewportSize()));
 };
 async function review(p,l,address=l.address){
  const {portfolio}=await records(p),data=JSON.parse(portfolio.raw);
  const old=new Map(portfolio.walletLinks||[]).get(l.positionId);
  const account=data.accounts.find(a=>a.id===l.accountId),provider=data.providers.find(x=>x.id===l.providerId);
  await source(p,l).press('Enter');await p.locator('#localWalletAddress').waitFor();
  await focus(p,'localWalletAddress');
  if(address){
   await p.fill('#localWalletAddress',address);await p.press('#localWalletAddress','Enter');
  }else await click(p,'#disconnectWallet');
  await p.locator('#confirmWalletLink').waitFor();
  await focus(p,'dialogTitle');
  const text=await p.innerText('.wallet-link'),label=await p.innerText('.wallet-link .checkbox-line');
  assert.ok(text.includes(l.freeNative?'Sonic Mainnet · Chain-ID 146':'Ethereum Mainnet · Chain-ID 1'));
  const [symbol]=JSON.parse(l.instrument);
  assert.ok((await p.innerText('.wallet-target')).includes(symbol==='STETH'?'stETH':symbol));
  assert.equal(await p.textContent('.wallet-target strong'),provider.name+' · '+account.name);
  assert.deepEqual(await p.locator('.wallet-link code:visible').allTextContents(),[l.contract,old?.address,address].filter(Boolean));
  if(l.contract)assert.match(text,/ERC-20 · 18 Dezimalstellen/);
  if(address){
   assert.match(text,/ohne Online-Prüfung oder Abruf/);
   if(l.contract)assert.match(label,/Vertragsadresse.*öffentliche Adresse heute.*Position/);
   if(l.freeNative)assert.match(label,/öffentliche Adresse heute.*Position.*nicht delegiert/);
  }
  assert.ok(!await p.isChecked('#confirmWalletLink'));
  assert.deepEqual(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
   '#walletSourceActions button,#editDialog,#dialogFields,.wallet-link,.wallet-link code,.wallet-link .checkbox-line')]
   .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.tagName)),[]);
 }
 async function finish(p,l,save){
  if(save){await p.check('#confirmWalletLink');await click(p,'#saveDialog');}
  else await click(p,'#cancelDialog');
  await p.locator('#editDialog').waitFor({state:'hidden'});
  await p.waitForFunction(id=>document.activeElement?.dataset.walletPosition===id,l.positionId);
 }
 const p=await profile(true);
 await seed(p,base,{vault:true});await open(p);
 assert.equal(await p.getAttribute('html','data-theme'),'dark');
 await review(p,eth);await finish(p,eth,true);
 const prior=(await records(p)).portfolio;
 // Record a real W07 update while linked, retaining its proven predecessor.
 await p.goto(origin+'/seed');
 await p.evaluate(async text=>{
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {safeImport}=await import('/src/model.js'),s=new PortfolioStorage();
  const current=await s.initialize(),next=safeImport(JSON.parse(text));next.settings=current.settings;
  await s.save(next,{csvImport:null,bookingOperation:{kind:'import',id:'w07',count:0}});s.close();
 },raw(draft));
 await open(p);
 const active=await records(p),financial=active.portfolio.raw;
 assert.deepEqual(JSON.parse(financial).holdingObservations.map(row=>row.instrument),links.map(l=>l.instrument));
 for(const [l,width,height] of [[steth,320,568],[link,390,844],[sonic,667,320]]){
  await p.setViewportSize({width,height});
  const before=await state(p);
  await review(p,l);
  await p.keyboard.press('Tab');await p.keyboard.press('Tab');await focus(p,'confirmWalletLink');
  await click(p,'#saveDialog');assert.equal(await state(p),before);
  await finish(p,l,false);assert.equal(await state(p),before);
  await review(p,l);await finish(p,l,true);
  assert.match(await source(p,l).innerText(),/Adresse hinterlegt/);
  assert.equal((await records(p)).portfolio.raw,financial);
 }
 // Landscape replacement shows both addresses as well as the contract.
 const beforeBack=await state(p);
 await review(p,steth,'0x'+'cD'.repeat(20));
 await p.keyboard.press('Tab');await p.keyboard.press('Tab');await focus(p,'confirmWalletLink');
 await p.keyboard.press('Tab');await p.keyboard.press('Enter');await focus(p,'localWalletAddress');
 await finish(p,steth,false);assert.equal(await state(p),beforeBack);
 await p.setViewportSize({width:390,height:844});
 const linked=await records(p);
 assert.deepEqual(linked.portfolio.walletLinks.map(([,l])=>l),links);
 assert.deepEqual(linked['booking-undo/w07'],active['booking-undo/w07']);
 assert.ok(!(await p.innerText('#walletSourceActions')).includes(link.address));
 await start(p);
 const plain=await download(p,'#exportBackup');privateFree(plain);
 for(const value of [link.address,link.contract,steth.contract,'freeNative'])assert.ok(!plain.includes(value));
 assert.deepEqual(JSON.parse(plain).holdingObservations,JSON.parse(financial).holdingObservations);
 await panel(p);
 const text=await download(p,'#exportEncryptedBackup'),inner=await decrypt(p,text);
 assert.deepEqual(inner.walletLinks,links);
 const invalid=await p.evaluate(async payload=>{
  const {encryptWithBackupPassword}=await import('/src/backup-vault.js');
  const [,steth,link]=payload.walletLinks;
  steth.contract=link.contract;
  return encryptWithBackupPassword(JSON.stringify(payload));
 },inner);
 await close(p);

 const fresh=await profile();await start(fresh);
 assert.match(await restore(fresh,invalid),/Wallet-Verknüpfung/);assert.equal(await state(fresh),'{}');
 assert.match(await restore(fresh,text),/wiederhergestellt|übernommen/);
 await open(fresh);
 assert.equal(await fresh.getAttribute('html','data-theme'),'light');
 const check=async expected=>{
  const record=await records(fresh);
  assert.equal(record.portfolio.raw,financial);
  assert.deepEqual(record.portfolio.walletLinks.map(([,l])=>l),expected);
  assert.deepEqual(record['booking-undo/w07'],active['booking-undo/w07']);
 };
 await check(links);
 for(const l of links)assert.match(await source(fresh,l).innerText(),/Adresse hinterlegt/);
 await source(fresh,link).click();await fresh.fill('#localWalletAddress',link.address.toLowerCase());
 await click(fresh,'#saveDialog');await fresh.locator('#dialogError:not(.hidden)').waitFor();
 assert.match(await fresh.innerText('#dialogError'),/bereits hinterlegt/);
 await finish(fresh,link,false);await check(links);
 const next={...link,address:'0x'+'cD'.repeat(20)};
 await review(fresh,link,next.address);await finish(fresh,link,true);await check([eth,steth,next,sonic]);
 await review(fresh,steth,null);await finish(fresh,steth,true);await check([eth,next,sonic]);
 await nav(fresh,'bookings');await click(fresh,'#undoBookingAction');
 await fresh.locator('#bookingUndo').waitFor({state:'hidden'});
 const undone=(await records(fresh)).portfolio;
 assert.equal(undone.raw,prior.raw);assert.deepEqual(undone.walletLinks.map(([,l])=>l),[eth,next,sonic]);
 await close(fresh);
 console.log('PASS ETH/stETH/LINK/S, mobile dark 320/390 and landscape focus, desktop light, W07, backups, replace, disconnect and Undo');

 const negative=await profile(true);
 const rows=[['S','Sonic','Sonic Mainnet'],['S','S','Sonic'],['S','Sonic delegiert · Validator 1','Sonic'],
  ['S','Sonic','Sonic','same'],['S','Sonic','Sonic Mainnet','same'],['S','Sonic','Ethereum'],
  ['LINK','Chainlink','Polygon'],['STETH','Wrapped Staked Ether','Ethereum'],['STS','Beets Staked Sonic','Sonic'],
  ['AVAX','Avalanche','Avalanche'],['SAVAX','BENQI Liquid Staked AVAX','Avalanche']]
  .map(([symbol,name,network,account],i)=>({...token,symbol,name,network,account:account||'Test '+i}));
 const {draft:setup}=prepareHoldings(blankModel(),{date:'2025-01-02',rows});
 setup.positions[2].coinId='sonic-3';
 await seed(negative,setup);await open(negative);
 const [mainnet]=setup.positions;
 assert.deepEqual(await negative.locator('[data-wallet-position]').evaluateAll(nodes=>nodes.map(n=>n.dataset.walletPosition)),[mainnet.id]);
 const target={...sonic,positionId:mainnet.id,accountId:mainnet.accountId,providerId:mainnet.providerId,
  network:'sonic mainnet',instrument:'["S","sonic mainnet"]'};
 await review(negative,target);await finish(negative,target,true);
 assert.deepEqual((await records(negative)).portfolio.walletLinks,[[mainnet.id,target]]);
 await close(negative);
 console.log('PASS Sonic Mainnet, ticker alone, delegation, ambiguous S, other networks and unsupported tokens');
}

async function initialSetupUI(){
 const p=await profile(true);
 await p.evaluate(async password=>{
  const vault=await import('/src/backup-vault.js');
  await vault.configureBackupPassword(password,password);
 },password);
 await start(p,'');
 await click(p,'#dashboardAddAsset');await click(p,'#setupManual summary');
 await p.selectOption('#setupType','crypto');
 for(const [key,value] of Object.entries({date:'2025-04-10',name:'Test Token',symbol:'SOL',network:'Solana',quantity:'0,25'}))
  await p.fill('#setupDialog [name='+key+']',value);
 await click(p,'[data-setup=review]');await p.check('#setupDialog [name=approved]');
 await click(p,'[data-setup=sources]');await p.waitForURL(url=>url.hash==='#moreSources');
 const first=await records(p),{portfolio}=first;
 assert.equal(portfolio.revision,1);assert.equal(portfolio.schemaVersion,1);
 const [operation]=portfolio.bookingUndo.entries,key='booking-undo/'+operation.id;
 const {proof,raw:previous}=first[key];
 assert.equal(proof.tracked,false);assert.equal(proof.count,0);
 assert.deepEqual(JSON.parse(previous),JSON.parse(raw(blankModel())));
 await start(p);const plain=await download(p,'#exportBackup');privateFree(plain);
 await panel(p);
 const v1=await download(p,'#exportEncryptedBackup'),old=await decrypt(p,v1);
 assert.equal(old.backupVersion,1);privateFree(JSON.stringify(old));
 assert.deepEqual(old.data.importUndo,JSON.parse(plain).importUndo);
 assert.deepEqual(old.data.importUndo.before,JSON.parse(backup(blankModel(),{omitRetiredTotals:true})));
 assert.deepEqual(await records(p),first);
 const address='A'.repeat(32);
 await start(p,'?page=more#moreSources');
 await click(p,'#walletSources > summary');
 await p.locator('[data-local-wallet]').press('Enter');
 await p.locator('#localWalletAddress').waitFor();
 assert.equal(await p.evaluate(()=>document.activeElement.id),'localWalletAddress');
 await p.fill('#localWalletAddress',address);
 await p.press('#localWalletAddress','Enter');
 await p.locator('#confirmWalletLink').waitFor();
 const notice=await p.innerText('.wallet-link');
 assert.match(notice,/Nur verschlüsselte Backups enthalten die Verbindung\. Im Klartextexport fehlt sie\./);
 assert.match(notice,/Ältere App-Versionen können das geschützte Portfolio eventuell nicht mehr öffnen\./);
 assert.deepEqual(await records(p),first);
 await p.press('#confirmWalletLink','Space');
 await p.press('#saveDialog','Enter');
 await p.locator('#editDialog').waitFor({state:'hidden'});
 await p.waitForFunction(()=>document.activeElement.hasAttribute('data-local-wallet'));
 assert.match(await p.innerText('[data-local-wallet]'),/Adresse hinterlegt/);
 await p.reload();await start(p);
 const second=await records(p);
 assert.deepEqual(second.portfolio.revision,{sequence:2,linkCount:1});
 assert.equal(second.portfolio.raw,portfolio.raw);assert.deepEqual(second[key],first[key]);
 const projected=await download(p,'#exportBackup');
 assert.equal(projected,plain);assert.ok(!projected.includes(address));
 await panel(p);
 const encrypted=await download(p,'#exportEncryptedBackup'),inner=await decrypt(p,encrypted);
 assert.equal(inner.backupVersion,2);assert.equal(inner.linkCount,1);
 assert.equal(inner.walletLinks[0].address,address);assert.ok(!Object.hasOwn(inner,'walletLinksEmpty'));
 assert.deepEqual(inner.importUndo,{...old.data.importUndo,before:JSON.parse(previous),proof});
 assert.ok(!JSON.stringify(inner.importUndo).includes(address));
 const fresh=await profile();await start(fresh);
 assert.match(await restore(fresh,encrypted),/wiederhergestellt|übernommen/);
 await fresh.reload();await start(fresh);
 assert.deepEqual((await records(fresh))[key],first[key]);
 await start(fresh,'?page=more#moreSources');await click(fresh,'#walletSources > summary');
 assert.match(await fresh.innerText('[data-local-wallet]'),/Adresse hinterlegt/);
 await click(fresh,'[data-local-wallet]');await fresh.locator('#disconnectWallet').waitFor();
 assert.equal(await fresh.innerText('.wallet-value code'),address);
 await click(fresh,'#cancelDialog');
 for(const [page,sequence] of [[p,3],[fresh,2]]){
  await nav(page,'bookings');
  const snapshot=await state(page),count=page.prompts.length;
  page.decisions.push(false);
  await Promise.all([page.waitForEvent('dialog'),click(page,'#undoBookingAction')]);
  assert.equal(page.prompts.length,count+1);
  assert.match(page.prompts.at(-1),/Positionen.*Wallet-Verbindungen \(1\).*entfernt/);
  assert.equal(await state(page),snapshot);
  await Promise.all([page.waitForEvent('dialog'),click(page,'#undoBookingAction')]);
  await page.locator('#bookingUndo').waitFor({state:'hidden'});
  const undone=await records(page);
  assert.deepEqual(Object.keys(undone),['portfolio']);
  assert.equal(undone.portfolio.raw,previous);
  assert.deepEqual(undone.portfolio.revision,{sequence,linkCount:0});
  assert.equal(undone.portfolio.schemaVersion,3);assert.deepEqual(undone.portfolio.walletLinks,[]);
  await page.reload();await start(page);
  assert.deepEqual(await records(page),undone);
  if(page===p){
   await panel(page);
   await checkEmptyFile(page,await download(page,'#exportEncryptedBackup'),JSON.parse(previous));
  }
  await close(page);
 }
 const ordinary=await profile();await start(ordinary);
 assert.match(await restore(ordinary,v1),/wiederhergestellt|übernommen/);
 assert.equal((await records(ordinary))[key].proof,undefined);
 await start(ordinary,'?page=more#moreSources');
 const untouched=await state(ordinary);
 await click(ordinary,'#walletSources > summary');await click(ordinary,'[data-local-wallet]');
 await ordinary.fill('#localWalletAddress',address);await click(ordinary,'#saveDialog');
 await ordinary.check('#confirmWalletLink');await click(ordinary,'#saveDialog');
 await ordinary.locator('#dialogError').filter({hasText:'regulären Ablauf'}).waitFor();
 assert.equal(await state(ordinary),untouched);
 await click(ordinary,'#cancelDialog');
 await nav(ordinary,'bookings');await click(ordinary,'#undoBookingAction');
 await ordinary.locator('#bookingUndo').waitFor({state:'hidden'});
 assert.equal((await records(ordinary)).portfolio.raw,previous);
 await close(ordinary);
 console.log('PASS SOL UI setup rev1, v1 and plaintext, link rev2, v2 fresh restore, cancel, Undo rev3 / rev2, protected empty and restart');
}
try{
 await walletDialogFocus();
 await localWalletUI();
 await tokenWalletUI();
 await initialSetupUI();
 await rollbackCancellation();
 await delayedDrive();
 await afterReset(7);
 const empty=await afterReset(10);
 await conflict(empty);
 await preImport();
 const encrypted=await linkedFiles();
 await protectedCases(encrypted);
 await compatibility();
 await conflict(encrypted);
 await rescue();
 await legacy();
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log('PASS',browser.browserType().name(),browser.version(),'no external requests');
}finally{await browser.close();}
