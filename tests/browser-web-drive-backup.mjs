// Browser gate with exact public SW496 bytes, real IndexedDB and synthetic Google transport.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname} from 'node:path';
import {chromium,firefox} from 'playwright';
import {decryptPasswordBackup} from '../src/backup-vault.js';

const baseCommit='dffc8dde3d47c56641e9bdb1426ba05cded57ec3';
const currentVersion=Number((await readFile('sw.js','utf8')).match(/^const CACHE='foliolab-open-v(\d+)';$/m)[1]);
assert.ok(currentVersion>496,'the current worker must supersede published SW496');
const oldFiles=new Map(['index.html','sw.js','styles.css','src/app.js','src/drive-backup.js','src/header-status.js','src/market-diagnostics.js']
 .map(file=>[file,execFileSync('git',['show',baseCommit+':'+file])]));
let oldShell=true,originUp=true;
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
const server=createServer(async (req,res)=>{
 if(!originUp){req.socket.destroy();return;}
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^(index\.html|sw\.js|styles\.css|manifest\.webmanifest|(?:src|icons)\/[\w./-]+)$/.test(file)||file.includes('..'))throw Error('not a shell asset');
  const bytes=(oldShell&&oldFiles.get(file))||await readFile(file);
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'text/plain','Cache-Control':file==='sw.js'?'no-store':'public, max-age=3600'});
  res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const engine=process.env.FOLIO_BROWSER==='firefox'?firefox:chromium;
const browser=await engine.launch({headless:true,executablePath:process.env.FOLIO_BROWSER_BIN,args:engine===chromium?['--no-sandbox']:[]});
const key='foliolab-open-drive-backup-settings-v1';
const clientId='synthetic-web-client.apps.googleusercontent.com';
const password='Synthetic restore password 497';
const folderA='syntheticSharedFolder001',folderB='syntheticCreatedFolder002';
const pageErrors=[];
const confirm=async(page,selector,expected,accept)=>{
 const clicked=page.locator(selector).click();
 const dialog=await page.waitForEvent('dialog');
 assert.match(dialog.message(),expected);
 await (accept?dialog.accept():dialog.dismiss());
 await clicked;
};
async function makePage(){
 const context=await browser.newContext({viewport:{width:390,height:800},acceptDownloads:true});
 await context.route('https://**/*',route=>route.abort());
 await context.addInitScript(({folderA,folderB})=>{
  const remote=window.syntheticDrive={account:'writer',permission:'write',list:'ready',calls:[],oauth:[],uploads:[],creates:0,revoked:0,hold:false};
  window.google={accounts:{oauth2:{
   initTokenClient(options){remote.oauth.push({scope:options.scope,incremental:options.include_granted_scopes});
    return {requestAccessToken(){
     if(remote.account==='cancel'){options.error_callback({type:'popup_closed'});return;}
     options.callback({access_token:'synthetic-'+remote.account,expires_in:3600,scope:options.scope});
    }};
   },
   revoke(){remote.revoked++;}
  }}};
  const nativeFetch=window.fetch.bind(window);
  const name='FolioLab-2026-12-01T12-00-00-000Z.encrypted.json';
  const backup={id:'syntheticBackup001',name,createdTime:'2026-12-01T12:00:00Z',capabilities:{canDownload:true}};
  const readableFolder={id:folderA,name:'Gemeinsame synthetische Ablage',driveId:'syntheticTeamDrive001'};
  const newFolder={id:folderB,name:'Neues Testziel'};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  window.fetch=async(input,options={})=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href);
   if(url.origin!=='https://www.googleapis.com')return nativeFetch(input,options);
   const method=options.method||'GET',q=url.searchParams.get('q')||'';
   const account=options.headers.Authorization.replace('Bearer synthetic-','');
   remote.calls.push({method,path:url.pathname,q,params:Object.fromEntries(url.searchParams),account});
   if(url.pathname==='/upload/drive/v3/files'&&method==='POST'){
    remote.uploads.push(await options.body.text());
    return reply({id:'syntheticNewBackup002'});
   }
   if(url.pathname==='/drive/v3/files'&&method==='POST'){
    const data=JSON.parse(options.body);
    if(data.name!==newFolder.name||data.parents.join()!=='root'||data.mimeType!=='application/vnd.google-apps.folder')
     throw Error('Unerwartete synthetische Ordnererstellung');
    remote.creates++;return reply({id:folderB});
   }
   if(q.includes('mimeType'))return reply({files:account==='writer'?[readableFolder]:[]});
   if(q.includes('in parents')){
    if(remote.list==='network')throw TypeError('Synthetischer Netzwerkfehler');
    if(remote.list==='denied')return reply({},403);
    if(remote.list==='quota')return reply({},429);
    if(remote.list==='incomplete')return reply({files:[],incompleteSearch:true});
    if(remote.list==='empty'||q.includes(folderB))return reply({files:[]});
    if(!url.searchParams.has('pageToken'))return reply({files:[backup],nextPageToken:'synthetic-next'});
    return reply({files:[{...backup,id:'syntheticRestricted002',capabilities:{canDownload:false}}]});
   }
   if(url.searchParams.get('alt')==='media')return new Response(remote.backup);
   const id=url.pathname.split('/').at(-1);
   if(remote.hold&&id===folderA)await new Promise(resolve=>{remote.release=resolve;});
   if(account!=='writer'||remote.permission==='missing'||![folderA,folderB].includes(id))return reply({},404);
   const folder=id===folderA?readableFolder:newFolder;
   return reply({...folder,mimeType:'application/vnd.google-apps.folder',trashed:false,
    capabilities:{canAddChildren:remote.permission!=='read',canListChildren:true}});
  };
 },{folderA,folderB});
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>pageErrors.push(error.message));
 return {context,page};
}
const app=page=>page.goto(base+'/?page=more#googleDriveBackupSetup');
const ready=page=>page.waitForFunction(()=>window.FolioDriveBackup&&document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const state=(page,badge)=>page.waitForFunction(expected=>document.querySelector('#driveConnectionBadge')?.textContent===expected&&!window.FolioDriveBackup.getStatus().busy&&!window.FolioDriveBackup.getStatus().connecting,badge);
const shown=(page,selector,part)=>page.waitForFunction(({selector,part})=>document.querySelector(selector)?.textContent.includes(part),{selector,part});
const prefs=page=>page.evaluate(key=>localStorage.getItem(key),key);
const trace=page=>page.evaluate(()=>window.syntheticDrive.calls);
const change=(page,setting,value)=>page.evaluate(({setting,value})=>{window.syntheticDrive[setting]=value;},{setting,value});
async function checkLayout(page){
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:800});
  assert.ok(await page.locator('#googleDriveBackupSetup').evaluate(panel=>
   document.documentElement.scrollWidth<=innerWidth+1&&[...panel.querySelectorAll('button,input,select')].every(control=>
    !control.getClientRects().length||control.getBoundingClientRect().right<=innerWidth+1)),width+' CSS-px');
 }
 await page.setViewportSize({width:390,height:800});
}
const record=page=>page.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{return await readPortfolioRecord(db);}finally{db.close();}
});
const cache=async(page,version)=>page.waitForFunction(async n=>Boolean(navigator.serviceWorker.controller)&&(await caches.keys()).includes('foliolab-open-v'+n),version);
try{
 const a=await makePage(),p=a.page;
 await app(p);await ready(p);await cache(p,496);
 const oldPrefs={clientId,mode:'off',retention:1,cleanupPending:true,lastBackupAt:'2026-12-06T12:00:00Z',folderId:folderA,folderName:'Gespeicherter Ordnername'};
 const bytes=await p.evaluate(async ({key,oldPrefs,password})=>{
  const {blankModel,createProvider}=await import('/src/model.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const {configureBackupPassword,encryptWithBackupPassword}=await import('/src/backup-vault.js');
  const {createCompleteBackup}=await import('/src/complete-backup.js');
  const model=blankModel();model.settings.autoRefresh='off';
  model.providers.push(createProvider({id:'synthetic-provider',name:'SYNTHETIC Ziel vor Wiederherstellung'}));
  const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  localStorage.setItem(key,JSON.stringify(oldPrefs));
  await configureBackupPassword(password,password);
  model.providers[0].name='SYNTHETIC Wiederhergestellt';
  return encryptWithBackupPassword(JSON.stringify(createCompleteBackup(model)));
 },{key,oldPrefs,password});
 const before=await record(p);
 oldShell=false;
 await p.evaluate(()=>{void navigator.serviceWorker.getRegistration().then(registration=>registration.update());});
 await cache(p,currentVersion);await p.locator('#driveRestoreLocal').waitFor();await ready(p);
 assert.deepEqual(await record(p),before);
 assert.deepEqual(JSON.parse(await prefs(p)),oldPrefs);
 assert.equal(await p.evaluate(async()=>(await caches.keys()).includes('foliolab-open-v496')),false);
 assert.equal(await p.locator('#driveClientId').inputValue(),clientId);
 assert.equal((await trace(p)).length,0);
 console.log('PASS SW496 → SW'+currentVersion+': echter Service Worker, unveränderter IndexedDB-Datensatz und exakte Drive-Einstellungen');

 await change(p,'backup',bytes);
 await p.locator('#driveConnect').click();await state(p,'Bereit');
 await checkLayout(p);
 assert.match(await p.locator('#driveFolderCurrentName').innerText(),/Gemeinsame synthetische Ablage/);
 assert.equal(await p.locator('#driveBackupSelect').inputValue(),'syntheticBackup001');
 await shown(p,'#driveListStatus','nicht zum Download freigegeben');
 assert.deepEqual((await trace(p)).filter(call=>call.q.includes('in parents')).map(call=>[call.params.corpora,call.params.driveId,call.params.pageToken]),[
  ['drive','syntheticTeamDrive001',undefined],['drive','syntheticTeamDrive001','synthetic-next']
 ]);
 assert.ok((await trace(p)).every(call=>call.method==='GET'));
 assert.deepEqual(JSON.parse(await prefs(p)),oldPrefs);
 await change(p,'list','empty');await p.locator('#driveRefreshList').click();await state(p,'Bereit');
 await shown(p,'#driveBackupSelect','Keine sichtbaren Drive-Sicherungen');
 await change(p,'list','incomplete');await p.locator('#driveRefreshList').click();await state(p,'Bereit');
 await shown(p,'#driveListStatus','keine vollständige Liste');
 await change(p,'list','network');await p.locator('#driveRefreshList').click();await state(p,'Bereit');
 await shown(p,'#driveListStatus','Netzwerkfehler');
 assert.equal(await p.locator('#driveBackupSelect').inputValue(),'');
 await change(p,'list','denied');await p.locator('#driveRefreshList').click();await state(p,'Verbunden');
 await shown(p,'#driveBackupStatus','HTTP 403');
 assert.deepEqual(JSON.parse(await prefs(p)),oldPrefs);
 await change(p,'list','quota');await p.locator('#driveRetryFolder').click();await state(p,'Bereit');
 await shown(p,'#driveListStatus','HTTP 429');
 assert.deepEqual(JSON.parse(await prefs(p)),oldPrefs);
 await change(p,'list','ready');await p.locator('#driveRefreshList').click();await state(p,'Bereit');
 await a.context.setOffline(true);await shown(p,'#driveBackupStatus','offline');
 assert.equal(await p.locator('#driveSaveNow').isDisabled(),true);
 assert.equal(await p.locator('#driveRefreshList').isDisabled(),true);
 // Firefox's network emulation aborts reload before the SW sees it.
 // Block the actual loopback origin instead when checking its cached restart.
 if(engine===firefox){
  await a.context.setOffline(false);
  originUp=false;await assert.rejects(fetch(base));
 }
 assert.ok((await p.reload()).fromServiceWorker());await ready(p);await state(p,'Nicht verbunden');
 assert.equal(await p.locator('#driveRestoreLocal').isVisible(),true);
 assert.deepEqual(await record(p),before);
 originUp=true;await a.context.setOffline(false);
 await change(p,'backup',bytes);
 await p.locator('#driveConnect').click();await state(p,'Bereit');
 console.log('PASS Liste: automatisch, paginiert, leer, unvollständig, Netzwerkfehler, 403/429, Wiederholung und Offline-Neustart');

 await p.locator('#driveRecoveryInput').fill('Synthetic wrong password');
 await p.locator('#driveRestore').click();
 await shown(p,'#driveBackupStatus','fehlgeschlagen');await state(p,'Bereit');
 assert.deepEqual(await record(p),before);
 await p.locator('#driveRecoveryInput').fill(password);
 await confirm(p,'#driveRestore',/Backup-Vorschau.*Positionen.*Buchungen/s,false);await state(p,'Bereit');
 assert.deepEqual(await record(p),before);
 await p.locator('#driveRecoveryInput').fill(password);
 const rollback=p.waitForEvent('download');
 await confirm(p,'#driveRestore',/Lokales Portfolio durch dieses Backup ersetzen/,true);
 const rollbackBytes=await readFile(await(await rollback).path(),'utf8');
 const rollbackPayload=JSON.parse(await decryptPasswordBackup(JSON.parse(rollbackBytes),password));
 assert.equal(rollbackPayload.data.providers[0].name,'SYNTHETIC Ziel vor Wiederherstellung');
 await shown(p,'#driveBackupStatus','wiederhergestellt');await state(p,'Bereit');
 const restored=await record(p);
 assert.equal(restored.revision,before.revision+1);
 assert.equal(JSON.parse(restored.raw).providers[0].name,'SYNTHETIC Wiederhergestellt');
 assert.ok((await trace(p)).every(call=>call.method==='GET'));
 await p.locator('#driveSaveNow').click();await shown(p,'#driveBackupStatus','Backup erfolgreich');await state(p,'Bereit');
 await p.locator('#driveAutoMode').selectOption('start');await shown(p,'#driveBackupStatus','Automatische Sicherung erfolgreich');await state(p,'Bereit');
 assert.deepEqual((await trace(p)).filter(call=>call.method!=='GET').map(call=>call.path),['/upload/drive/v3/files','/upload/drive/v3/files']);
 const uploads=await p.evaluate(()=>window.syntheticDrive.uploads);
 assert.ok(uploads.every(body=>body.includes('encrypted-v2')&&body.includes(folderA)&&!body.includes('SYNTHETIC Wiederhergestellt')));
 await p.locator('#driveDisconnect').click();await state(p,'Nicht verbunden');
 const chooserPromise=p.waitForEvent('filechooser');
 await p.locator('#driveRestoreLocal').click();
 const chooser=await chooserPromise;
 let dialogs=0;
 const localDialog=async dialog=>{
  dialogs++;
  if(dialog.type()==='prompt')await dialog.accept(password);
  else await dialog.dismiss();
 };
 p.on('dialog',localDialog);
 await chooser.setFiles({name:'synthetic-older-archive.json',mimeType:'application/json',buffer:Buffer.from(bytes)});
 await p.waitForFunction(()=>!document.getElementById('backupStatus').classList.contains('lab-loading'));
 p.off('dialog',localDialog);
 assert.equal(dialogs,2);
 assert.deepEqual(await record(p),restored);
 assert.equal((await trace(p)).filter(call=>call.method!=='GET').length,2);
 console.log('PASS Restore und Backup: Passwort, Vorschau, Abbruch, Commit, Rückfallsicherung, Dateipicker, manuelle und automatische verschlüsselte Uploads im Mock');

 const b=await makePage(),q=b.page;
 await app(q);await ready(q);await cache(q,currentVersion);await state(q,'Nicht verbunden');
 assert.equal(await q.locator('#driveClientId').isVisible(),true);
 assert.equal(await q.locator('#driveConnect').textContent(),'Mit Google Drive verbinden');
 assert.equal(await q.locator('#driveReady').isVisible(),false);
 await q.locator('#driveClientId').fill(clientId);await q.locator('#driveClientId').blur();
 await change(q,'account','cancel');await q.locator('#driveConnect').click();await shown(q,'#driveBackupStatus','geschlossen');
 assert.equal((await trace(q)).length,0);
 await change(q,'account','reader');await q.locator('#driveConnect').click();await state(q,'Verbunden');
 await q.locator('#openDriveFolderDialog').click();
 await shown(q,'#driveFolderStatus','keine Ordner sichtbar');
 await checkLayout(q);
 await q.locator('#driveFolderLink').fill('https://drive.google.com/drive/u/0/folders/'+folderA+'?usp=sharing');
 await q.locator('#driveFolderUseLink').click();await shown(q,'#driveFolderStatus','HTTP 404');
 assert.equal(JSON.parse(await prefs(q)).folderId,'');
 await q.locator('#driveFolderCancel').click();await q.locator('#driveDisconnect').click();
 await change(q,'account','writer');await q.locator('#driveConnect').click();await state(q,'Verbunden');
 await q.locator('#openDriveFolderDialog').click();
 await change(q,'permission','read');await q.locator('#driveFolderSelect').selectOption(folderA);
 await shown(q,'#driveFolderStatus','Berechtigung, Dateien hinzuzufügen');
 assert.equal(JSON.parse(await prefs(q)).folderId,'');
 await change(q,'permission','write');await q.locator('#driveFolderSelect').selectOption(folderA);
 await state(q,'Bereit');
 const bound=await prefs(q);
 assert.equal(JSON.parse(bound).folderId,folderA);
 assert.equal(await q.locator('#driveBackupSelect').inputValue(),'syntheticBackup001');
 assert.equal((await trace(q)).filter(call=>call.method==='POST').length,0);
 await q.locator('#openDriveFolderDialog').click();
 await change(q,'hold',true);
 const pending=q.locator('#driveFolderSelect').selectOption(folderA);
 await q.waitForFunction(()=>typeof window.syntheticDrive.release==='function');
 await q.locator('#driveFolderCancel').click();
 await q.evaluate(()=>{window.syntheticDrive.hold=false;window.syntheticDrive.release();});
 await pending;await state(q,'Bereit');
 assert.equal(await prefs(q),bound);
 await q.locator('#openDriveFolderDialog').click();
 await q.locator('#driveFolderNewName').fill('Neues Testziel');
 await confirm(q,'#driveFolderCreate',/Meine Ablage.*oberste Ebene/,false);
 assert.equal(await prefs(q),bound);
 await confirm(q,'#driveFolderCreate',/Meine Ablage.*oberste Ebene/,true);await state(q,'Bereit');
 assert.deepEqual((await trace(q)).filter(call=>call.method!=='GET').map(call=>call.path),['/drive/v3/files']);
 assert.equal(JSON.parse(await prefs(q)).folderId,folderB);
 await shown(q,'#driveBackupSelect','Keine sichtbaren Drive-Sicherungen');
 await q.locator('#driveDisconnect').click();await state(q,'Nicht verbunden');
 await q.reload();await ready(q);await state(q,'Nicht verbunden');
 assert.equal((await trace(q)).length,0);
 assert.equal(JSON.parse(await prefs(q)).folderId,folderB);
 const createdPrefs=await prefs(q);
 await change(q,'account','reader');await q.locator('#driveConnect').click();await state(q,'Verbunden');
 await shown(q,'#driveBackupStatus','HTTP 404');
 assert.equal(await prefs(q),createdPrefs);
 assert.ok((await trace(q)).every(call=>call.method==='GET'));
 const auth=await p.evaluate(()=>window.syntheticDrive.oauth);
 assert.ok(auth.length>0&&auth.every(a=>a.scope==='https://www.googleapis.com/auth/drive.file'&&a.incremental===false));
 assert.deepEqual(pageErrors,[]);
 console.log('PASS Zustände: zwei synthetische Konten, OAuth-Abbruch, 404, Nur-Lesezugriff, direkte Übernahme, Abbruch während Prüfung, bestätigte Anlage unter Meine Ablage, Trennen/Neustart');
 await b.context.close();await a.context.close();
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
