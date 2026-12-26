import test from 'node:test';
import {assertDriveBackupTextSize} from '../src/backup-limits.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {blankModel,backup,safeImport,createProvider} from '../src/model.js';
import {createCompleteBackup,unpackCompleteBackup} from '../src/complete-backup.js';
import {acceptHistory,historyPreview} from '../src/wallet-history-state.js';
import {replayWalletHistory} from '../src/wallet-history-core.js';
import {event,stream,NOW} from './wallet-history-fixtures.mjs';
const source=readFileSync(new URL('../src/drive-backup.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');

function fixture({vault=false,clientId='',withGoogle=false,includeConfig=false,oauthResponse=null,popupError=false,httpStatus=200,retention=3,oldBackups=false,withBackup=false,bound=true,confirmRestore=true,media=null}={}){
 const values=new Map(),requests=[],written=[],events=[];let oauthRequests=0,backedUpCount=0;
 if(clientId)values.set('foliolab-open-drive-backup-settings-v1',JSON.stringify({clientId,retention,mode:'off',...(bound?{folderId:'folder123456789',folderName:'FolioLab Backups'}:{})}));
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v))};
 const ids=['driveBackupStatus','driveConnect','driveSaveNow','driveRefreshList','driveRestore',
  'driveAutoMode','driveClientId','driveDisconnect','driveBackupSelect','driveRecoveryInput',
  'driveFolderStatus','driveFolderSelect','driveFolderNewName','driveFolderCreate',
  'driveConnectionBadge','driveBackupOverview','driveFolderCurrentName','driveSetup','driveReady','driveTarget',
  'driveFolderOptions','driveFolderCancel','driveFolderLink','driveFolderUseLink','driveListStatus',
  'driveRestoreLocal','openDriveFolderDialog','driveRetryFolder','driveFolderLinkForm','driveFolderCreateForm'];
 const elements=Object.fromEntries(ids.map(id=>[id,{
  id,value:'',textContent:'',disabled:false,options:[],checked:false,style:{},dataset:{},
  classList:{toggle(){},add(){},remove(){}},
  setAttribute(){},addEventListener(){},
  replaceChildren(...items){this.options=[];this.value='';for(const option of items)this.add(option)},
  add(item){this.options.push(item);if(this.options.length===1)this.value=item.value},
  onclick:null,onchange:null
 }]));
 const document={getElementById:id=>elements[id]||null,addEventListener(){},visibilityState:'visible'};
 const window={addEventListener(){},dispatchEvent:e=>events.push(e),google:withGoogle?{accounts:{oauth2:{
  initTokenClient(options){return {...options,requestAccessToken(){
   oauthRequests++;if(popupError)this.error_callback?.({type:'popup_closed'});else this.callback?.(oauthResponse??{access_token:'ephemeral-test-token',expires_in:3600});
  }}}}}}:null};
 const backend={
  assertDriveBackupTextSize,
  hasPasswordVault:async()=>vault,
  async backupGuard(){const expected=JSON.stringify(this.readData());return async()=>{if(JSON.stringify(this.readData())!==expected)throw Error('SYNTHETIC snapshot changed');};},
  readData:()=>({version:3,positions:[{id:'p'}],snapshots:[],providers:[{id:'prov'}],accounts:[]}),
  readBackupConfiguration:()=>includeConfig?{settings:{alphaVantageKey:'test-private-key'},drive:{clientId,mode:'daily',retention:5}}:null,
  buildCompleteBackup:(data,configuration)=>({kind:'FolioLabCompleteBackup',backupVersion:1,data,configuration}),
  unpackCompleteBackup:payload=>({data:payload.data,configuration:payload.configuration}),
  encryptPasswordBackup:async plain=>{written.push(JSON.parse(plain));return '{"format":"foliolab-open-encrypted-v2","fake":true}'},
  decryptPasswordBackup:async()=>JSON.stringify({kind:'FolioLabCompleteBackup',backupVersion:1,data:{version:3,positions:[],snapshots:[],providers:[],accounts:[]},configuration:null}),
  validateData:data=>data,restoreData:async()=>{},adoptPasswordVault:async()=>{},
  onBackedUp:()=>{backedUpCount++;}
 };
 let uploaded=false;
 async function fetch(url,opts={}){
  requests.push({url,method:opts.method||'GET',body:opts.body});
  if(new URL(url).searchParams.get('alt')==='media')return media===null?response({format:'foliolab-open-encrypted-v2',synthetic:true}):{ok:true,text:async()=>media};
  const qs=new URL(url).searchParams,q=qs.get('q')||'';
  if(url.includes('upload/drive/v3/files')){uploaded=true;return response({id:'backup123456789'})}
  if(opts.method==='POST'&&url.includes('/drive/v3/files'))return response({id:'folder123456789',name:'FolioLab Backups'});
  if(url.includes('/drive/v3/files/folder123456789?'))return response({id:'folder123456789',name:'FolioLab Backups',mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true,canListChildren:true}});
  if(url.includes('/drive/v3/files?')&&q.includes('in parents'))return response({files:[...(withBackup?[{
    id:'syntheticBackup12345',name:'FolioLab-2026-10-24T15-00-00-000Z.encrypted.json',capabilities:{canDownload:true}}]:[]),...(uploaded?[{
    id:'backup123456789',name:'FolioLab-2026-10-24T15-00-00-000Z.encrypted.json',createdTime:'2026-10-24T15:00:00.000Z',capabilities:{canDownload:true}}]:[]),...(oldBackups?[1,2].map(n=>({id:'oldBackup'+n,name:'FolioLab-2026-10-23T15-00-00-000Z.encrypted.json',createdTime:'2026-10-23T15:00:00.000Z',capabilities:{canDownload:true}})):[])]});
  return response({files:[]});
 }
 function response(value,status=Array.isArray(httpStatus)?httpStatus.shift():httpStatus){return {ok:status>=200&&status<300,status,json:async()=>value,text:async()=>JSON.stringify(value)}}
 runInNewContext(source,{window,document,google:window.google,localStorage:storage,fetch,Option:class{
  constructor(text,value){this.text=text;this.value=value}},
  Date,Math,JSON,URL,URLSearchParams,Blob,Error,Number,setTimeout,clearTimeout,CustomEvent:class{constructor(type){this.type=type}},
  confirm:()=>confirmRestore},{filename:'drive-backup.js'});
 return {window,elements,storage,requests,written,backend,events,get oauthRequests(){return oauthRequests},get uploaded(){return uploaded},get backedUpCount(){return backedUpCount}};
}

test('Drive remains voluntary and cannot upload without a configured password',async()=>{
 const t=fixture();
 await t.window.FolioDriveBackup.init(t.backend);
 assert.equal(t.elements.driveAutoMode.value,'off');
 assert.equal(t.elements.driveSaveNow.disabled,true);
 assert.equal(t.elements.driveBackupStatus.textContent,'');
 assert.equal(t.elements.driveBackupStatus.hidden,true,'Neutral setup information does not duplicate the connection badge');
 assert.equal(t.elements.driveDisconnect.hidden,true,'Disconnect is hidden until connected');
 assert.equal(t.storage.getItem('foliolab-open-drive-backup-settings-v1'),null);
});

async function selectedRestore(options={}){
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,withBackup:true,...options});
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 t.elements.driveBackupSelect.value='syntheticBackup12345';
 t.elements.driveRecoveryInput.value='SYNTHETIC_PASSWORD';
 return t;
}
test('Drive restore success commits once before password adoption and clears the password',async()=>{
 const t=await selectedRestore(),order=[];
 t.backend.restoreData=async(data,configuration)=>{order.push('commit');assert.equal(data.positions.length,0);assert.equal(configuration,null);};
 t.backend.adoptPasswordVault=async(envelope,password)=>{order.push('password');assert.equal(envelope.format,'foliolab-open-encrypted-v2');assert.equal(password,'SYNTHETIC_PASSWORD');};
 await t.elements.driveRestore.onclick();
 assert.deepEqual(order,['commit','password']);
 assert.match(t.elements.driveBackupStatus.textContent,/Drive-Backup wiederhergestellt/);
 assert.equal(t.window.FolioDriveBackup.getStatus().error,false);assert.equal(t.window.FolioDriveBackup.getStatus().busy,false);
 assert.equal(t.elements.driveRecoveryInput.value,'');assert.equal(t.requests.filter(r=>r.method!=='GET').length,0);
});
test('Drive restore success never invents a confirmed local rollback backup',async()=>{
 const t=await selectedRestore();let commits=0,adoptions=0;
 t.backend.readData=()=>({version:3,positions:[],snapshots:[],providers:[],accounts:[]});
 t.backend.restoreData=async()=>{commits++;};t.backend.adoptPasswordVault=async()=>{adoptions++;};
 await t.elements.driveRestore.onclick();
 assert.equal(commits,1);assert.equal(adoptions,1);assert.equal(t.backedUpCount,0);
 assert.equal(t.elements.driveBackupStatus.textContent,'Drive-Backup wiederhergestellt. 0 Positionen geladen.');
 assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/lokal gesichert|Backup.*erstellt/);
 assert.equal(t.requests.filter(r=>r.method!=='GET').length,0);
});
test('Drive restore cancellation and decryption failure never reach the local commit',async()=>{
 for(const kind of ['cancel','decrypt']){
  const t=await selectedRestore({confirmRestore:kind!=='cancel'});let restores=0,adoptions=0;
  t.backend.restoreData=async()=>{restores++;};t.backend.adoptPasswordVault=async()=>{adoptions++;};
  if(kind==='decrypt')t.backend.decryptPasswordBackup=async()=>{throw Error('SYNTHETIC_DECRYPT_FAILURE');};
  await t.elements.driveRestore.onclick();
  assert.equal(restores,0);assert.equal(adoptions,0);assert.equal(t.elements.driveRecoveryInput.value,'');
  assert.equal(t.window.FolioDriveBackup.getStatus().busy,false);
  assert.match(t.elements.driveBackupStatus.textContent,kind==='cancel'?/Wiederherstellung abgebrochen/:/Wiederherstellung fehlgeschlagen: SYNTHETIC_DECRYPT_FAILURE/);
  assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt/);
 }
});
test('Drive restore commit rejection never adopts a password or claims restored data',async()=>{
 const t=await selectedRestore();let adoptions=0,restores=0;
 t.backend.restoreData=async()=>{restores++;throw Error('SYNTHETIC_CAS_REJECTION');};t.backend.adoptPasswordVault=async()=>{adoptions++;};
 await t.elements.driveRestore.onclick();
 assert.equal(restores,1);assert.equal(adoptions,0);
 assert.match(t.elements.driveBackupStatus.textContent,/Wiederherstellung fehlgeschlagen: SYNTHETIC_CAS_REJECTION/);
 assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt/);
 assert.equal(t.elements.driveRecoveryInput.value,'');assert.equal(t.window.FolioDriveBackup.getStatus().error,true);
});
test('Drive restore preserves a backend-confirmed commit when settings finalization rejects',async()=>{
 const t=await selectedRestore();let restores=0,adoptions=0;
 t.backend.restoreData=async()=>{restores++;throw Object.assign(Error('SYNTHETIC_PREFERENCES_FAILURE'),{restoreCommitted:true});};
 t.backend.adoptPasswordVault=async()=>{adoptions++;};
 await t.elements.driveRestore.onclick();
 assert.equal(restores,1);assert.equal(adoptions,0);
 assert.match(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt.*Einstellungen fehlgeschlagen.*Backup-Passwort.*noch nicht übernommen/);
 assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Wiederherstellung fehlgeschlagen/);
 assert.equal(t.elements.driveRecoveryInput.value,'');assert.equal(t.window.FolioDriveBackup.getStatus().error,true);
});
test('Drive restore display failure reports the confirmed portfolio without promising password adoption',async()=>{
 const t=await selectedRestore();let restores=0,adoptions=0;
 t.backend.restoreData=async()=>{restores++;};t.backend.adoptPasswordVault=async()=>{adoptions++;};
 t.elements.restoreBackupDialog={close(){throw Error('SYNTHETIC_DIALOG_FAILURE');}};
 await t.elements.driveRestore.onclick();
 assert.equal(restores,1);assert.equal(adoptions,1);
 assert.match(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt.*Abschlussanzeige fehlgeschlagen/);
 assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Backup-Passwort übernommen/);
 assert.equal(t.elements.driveRecoveryInput.value,'');assert.equal(t.window.FolioDriveBackup.getStatus().busy,false);
 assert.equal(t.requests.filter(r=>r.method!=='GET').length,0);
});
test('Drive restore keeps a confirmed portfolio commit visible when password adoption fails',async()=>{
 const t=await selectedRestore();let committed=false,restores=0,adoptions=0;
 t.backend.restoreData=async()=>{restores++;committed=true;};
 t.backend.adoptPasswordVault=async()=>{adoptions++;throw Error('SYNTHETIC_VAULT_FAILURE');};
 await t.elements.driveRestore.onclick();
 assert.equal(committed,true);assert.equal(restores,1);assert.equal(adoptions,1);
 assert.match(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt.*Backup-Passwort.*nicht.*übernommen/);
 assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Wiederherstellung fehlgeschlagen/);
 assert.equal(t.window.FolioDriveBackup.getStatus().error,true);
 assert.equal(t.window.FolioDriveBackup.getStatus().busy,false);
 assert.equal(t.elements.driveRecoveryInput.value,'');
 assert.equal(t.requests.filter(r=>r.method!=='GET').length,0);
});
test('Drive upload encrypts only the sanitized portfolio through the shared password backend',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});
 await t.window.FolioDriveBackup.init(t.backend);
 assert.equal(t.elements.driveConnect.disabled,false);
 await t.elements.driveConnect.onclick();
 assert.equal(t.elements.driveSaveNow.disabled,false,t.elements.driveBackupStatus.textContent);
 assert.equal(t.elements.driveDisconnect.hidden,false,'Disconnect appears after connection');
 await t.elements.driveSaveNow.onclick();
 assert.equal(t.written.length,1);
 assert.equal(t.written[0].kind,'FolioLabCompleteBackup');
 assert.equal(t.written[0].configuration,null);
 assert.ok(t.requests.some(x=>x.url.includes('upload/drive/v3/files')&&x.method==='POST'));
 assert.match(t.elements.driveBackupStatus.textContent,/erfolgreich/);
});
test('Drive client ID format feedback is separate from Google sign-in',async()=>{
 const t=fixture({withGoogle:true});
 await t.window.FolioDriveBackup.init(t.backend);
 const {driveClientId:field,driveConnect,driveBackupStatus,driveConnectionBadge}=t.elements;
 assert.equal((html.match(/id="driveClientId"/g)||[]).length,1);
 assert.equal(field.value,'');
 assert.equal(field.disabled,false);
 assert.equal(driveConnect.disabled,true);
 const id='synthetic-w05.apps.googleusercontent.com';
 field.value='  '+id+'  ';
 field.onchange();
 assert.equal(field.value,id);
 assert.equal(driveConnect.disabled,false);
 assert.equal(driveBackupStatus.hidden,false);
 assert.match(driveBackupStatus.textContent,/Format der Client-ID stimmt.*Anmeldung bei Google steht noch aus/);
 assert.equal(driveConnectionBadge.textContent,'Nicht verbunden');
 assert.equal(t.oauthRequests,0);
 assert.equal(t.requests.length,0);
});
test('Drive blocks an invalid replacement before sign-in and keeps the saved client ID',async()=>{
 const clientId='synthetic-saved.apps.googleusercontent.com';
 const t=fixture({withGoogle:true,clientId,bound:false});
 const drive=t.window.FolioDriveBackup;
 await drive.init(t.backend);
 const {driveClientId:field,driveConnect,driveBackupStatus}=t.elements;
 assert.equal(field.value,clientId);
 assert.equal(driveConnect.disabled,false);
 field.value='synthetic-invalid.apps.googleusercontent.com.example';
 field.oninput();
 assert.equal(driveConnect.disabled,true);
 field.onchange();
 await drive.connect();
 assert.equal(t.oauthRequests,0);
 assert.equal(t.requests.length,0);
 assert.equal(drive.getStatus().error,true);
 assert.match(driveBackupStatus.textContent,/Ungültige Client-ID.*\.apps\.googleusercontent\.com/);
 assert.doesNotMatch(driveBackupStatus.textContent,/synthetic/);
 assert.equal(JSON.parse(t.storage.getItem('foliolab-open-drive-backup-settings-v1')).clientId,clientId);
 field.value=clientId;
 field.oninput();
 assert.equal(drive.getStatus().error,false);
 assert.equal(driveConnect.disabled,false);
});
test('Drive client ID feedback omits storage errors containing user input',async()=>{
 const t=fixture({withGoogle:true});
 await t.window.FolioDriveBackup.init(t.backend);
 t.storage.setItem=(_key,value)=>{throw Error('SYNTHETIC_QUOTA '+value);};
 const {driveClientId:field,driveConnect,driveBackupStatus}=t.elements;
 field.value='synthetic-unsaved.apps.googleusercontent.com';
 field.onchange();
 assert.match(driveBackupStatus.textContent,/nicht gespeichert/);
 assert.doesNotMatch(driveBackupStatus.textContent,/synthetic/i);
 assert.equal(field.value,'');
 assert.equal(driveConnect.disabled,true);
 assert.equal(t.oauthRequests,0);
});
test('only the user-selected OAuth client ID is stored and no access token persists',async()=>{
 const t=fixture();
 await t.window.FolioDriveBackup.init(t.backend);
 t.elements.driveClientId.value='123456789-abc.apps.googleusercontent.com';
 t.elements.driveClientId.onchange();
 const saved=JSON.parse(t.storage.getItem('foliolab-open-drive-backup-settings-v1'));
 assert.equal(saved.clientId,'123456789-abc.apps.googleusercontent.com');
 assert.equal(JSON.stringify(saved).includes('ephemeral-test-token'),false);
 assert.equal(t.elements.driveConnect.disabled,false);
});
test('public UI offers full encrypted backup without any recovery-code workflow',()=>{
 assert.equal((html.match(/id="backupPasswordSetup"/g)||[]).length,1);
 for(const id of ['backupPassword','backupPasswordConfirm','backupOldPassword','saveBackupPassword','driveRecoveryInput','fullBackupIncludeSettings']){
  assert.match(html,new RegExp('id="'+id+'"'));
 }
 for(const id of ['recoveryKeyDisplay','recoveryKeyReveal','recoveryKeyCopy','recoveryKeyConfirmed']){
  assert.doesNotMatch(html,new RegExp('id="'+id+'"'));
 }
 assert.doesNotMatch(source,/FLBK1|importRecovery|decryptLegacyLocal/);
 assert.match(source,/backend\.decryptPasswordBackup\(envelope,password\)/);
 assert.match(source,/backend\.encryptPasswordBackup\(/);
 assert.match(source,/backend\.adoptPasswordVault\(envelope,password\)/);
 assert.match(app,/configureBackupPassword\(/);
 assert.match(app,/encryptWithBackupPassword\(JSON\.stringify\(fullBackupPayload\(data,configuration\)\)\)/);
 assert.match(app,/decryptPasswordBackup\(parsed,password\)/);
 assert.doesNotMatch(source,/api\/public-config|client_secret|refresh_token|FolioLabNativeGoogleAuth/);
});

test('the optional full Drive payload includes validated history and configuration but no OAuth session token',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,includeConfig:true});
 const preview=historyPreview({replay:replayWalletHistory({events:[event()],streams:[stream()]}),issues:[]},{id:'drive-history',chain:'eth',walletKey:'public-wallet',acceptedAt:NOW});
 const m=acceptHistory(blankModel(),preview);m.providers.push(createProvider({name:'Wallet history backup',type:'wallet'}));
 t.backend.readData=()=>JSON.parse(backup(m));
 t.backend.buildCompleteBackup=(data,config)=>createCompleteBackup(data,config,m.walletHistory);
 await t.window.FolioDriveBackup.init(t.backend);
 await t.elements.driveConnect.onclick();
 await t.elements.driveSaveNow.onclick();
 assert.equal(t.written[0]?.kind,'FolioLabCompleteBackup',t.elements.driveBackupStatus.textContent);
 assert.equal(t.written[0]?.configuration.settings.alphaVantageKey,'test-private-key');
 assert.equal(t.written[0]?.configuration.drive.mode,'daily');
 assert.deepEqual(safeImport(unpackCompleteBackup(t.written[0]).data).walletHistory,m.walletHistory);
 assert.equal(t.written[0].walletHistory.pending.length,0);
 assert.ok(t.requests.some(x=>x.url.includes('upload/drive/v3/files')&&x.method==='POST'));
 assert.ok(!JSON.stringify(t.written).includes('ephemeral-test-token'));
 assert.ok(!String(t.storage.getItem('foliolab-open-drive-backup-settings-v1')).includes('ephemeral-test-token'));
});

test('compact Drive UI preserves all controls but hides help and advanced actions by default',()=>{
 assert.match(html,/class="advanced-apis drive-backup-panel" id="googleDriveBackupSetup"/);
 assert.match(html,/class="drive-setup-help" id="driveOAuthHelp"/);
 assert.match(html,/class="drive-management" id="driveRestoreSection"/);
 assert.match(html,/class="drive-folder-options"/);
 assert.match(html,/class="drive-status-row"/);
 assert.match(html,/class="drive-restore-actions"/);
 assert.match(html,/id="driveDisconnect" hidden/);
 assert.ok(html.includes('Jetzt sichern'));
 assert.equal((html.match(/id="driveConnectionBadge"/g)||[]).length,1);
 for(const item of ['driveClientId','driveConnect','driveDisconnect','driveAutoMode','driveSaveNow','driveBackupSelect','driveRestore','driveFolderSelect','driveRestoreLocal']){
  assert.match(html,new RegExp('id="'+item+'"'));
 }
 assert.doesNotMatch(html,/OAuth-Zustimmungsbildschirm konfigurieren\\. 2\\./,'No unstructured wall of instructions');
});

test('Drive connection offers a visible encrypted backup in manual mode, no autonomous-session promise',async()=>{const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});await t.window.FolioDriveBackup.init(t.backend);await t.elements.driveConnect.onclick();assert.equal(t.elements.driveConnectionBadge.textContent,'Bereit');assert.equal(t.written.length,0);assert.equal(t.elements.driveSaveNow.disabled,false);await t.elements.driveSaveNow.onclick();assert.equal(t.written.length,1);assert.match(html,/Bei geschlossener App erfolgt keine Sicherung/);});


test('header state and direct reconnect reuse one ephemeral OAuth session without duplicate prompts',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});
 await t.window.FolioDriveBackup.init(t.backend);
 assert.equal(t.window.FolioDriveBackup.getStatus().connected,false);
 const pending=t.window.FolioDriveBackup.connect();
 assert.equal(t.window.FolioDriveBackup.getStatus().connecting,true);assert.equal(t.elements.driveConnect.disabled,true);assert.equal(t.elements.driveSaveNow.disabled,true);assert.equal(t.elements.driveDisconnect.disabled,true);
 await t.window.FolioDriveBackup.connect();await pending;
 assert.equal(t.oauthRequests,1);
 assert.equal(t.window.FolioDriveBackup.getStatus().connected,true);
 assert.equal(t.window.FolioDriveBackup.getStatus().lastBackupAt,'','authorization never claims an upload');
 assert.equal(t.written.length,0,'status/reconnect in manual mode never silently uploads');
 assert.equal(JSON.stringify(t.window.FolioDriveBackup.getStatus()).includes('ephemeral-test-token'),false);
 assert.ok(t.events.length>0);assert.ok(t.events.every(e=>e.type==='foliolab-drive-status'&&e.detail===undefined));
 assert.equal(String(t.storage.getItem('foliolab-open-drive-backup-settings-v1')).includes('ephemeral-test-token'),false);
});
test('reconnect immediately performs a due encrypted backup once; status reads never trigger another upload',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});
 t.storage.setItem('foliolab-open-drive-backup-settings-v1',JSON.stringify({clientId:'123456789-abc.apps.googleusercontent.com',mode:'start',retention:3,folderId:'folder123456789',folderName:'FolioLab Backups'}));
 await t.window.FolioDriveBackup.init(t.backend);
 assert.equal(t.window.FolioDriveBackup.getStatus().due,true);
 await Promise.all([t.window.FolioDriveBackup.connect(),t.window.FolioDriveBackup.connect()]);
 assert.equal(t.oauthRequests,1);assert.equal(t.written.length,1);
 const state=t.window.FolioDriveBackup.getStatus();assert.equal(state.due,false);assert.ok(state.lastBackupAt);
 for(let i=0;i<20;i++)t.window.FolioDriveBackup.getStatus();
 await t.window.FolioDriveBackup.checkDue();assert.equal(t.written.length,1);
 assert.equal(JSON.stringify(state).includes('ephemeral-test-token'),false);
});

test('cancelled OAuth popup exposes an error and never claims authorization or upload',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,popupError:true});
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 const state=t.window.FolioDriveBackup.getStatus();assert.equal(state.connected,false);assert.equal(state.connecting,false);assert.equal(state.error,true);assert.match(state.message,/Anmeldefenster geschlossen/);assert.equal(t.written.length,0);
});
test('UX03-692-DRIVE: cancelled reconnect and expired folder access give one actionable notice without a write',async()=>{
 for(const phase of ['cancel','list','bind','saved']){
  const t=fixture({clientId:'synthetic.apps.googleusercontent.com',withGoogle:true,popupError:phase==='cancel',httpStatus:phase==='bind'?[200,401]:401,bound:phase==='saved'});
  const events={},drive=t.window.FolioDriveBackup,{driveConnect,driveBackupStatus,openDriveFolderDialog,driveFolderLink,driveFolderLinkForm}=t.elements;
  t.window.addEventListener=(name,fn)=>{events[name]=fn;};
  t.window.navigator={onLine:true};
  const prefs=t.storage.getItem('foliolab-open-drive-backup-settings-v1');
  await drive.init(t.backend);
  await driveConnect.onclick();
  if(phase==='list'||phase==='bind')await openDriveFolderDialog.onclick();
  if(phase==='bind'){
   driveFolderLink.value='syntheticFolder123';
   await driveFolderLinkForm.onsubmit({preventDefault(){}});
  }
  const notice=()=>{
   assert.equal(driveBackupStatus.hidden,false);
   assert.match(driveBackupStatus.textContent,phase==='cancel'?/Anmeldefenster geschlossen/:/Google-Anmeldung abgelaufen/);
   assert.match(driveBackupStatus.textContent,/Neue Drive-Sicherungen sind nicht möglich/);
   assert.equal(driveBackupStatus.textContent.match(/erneut verbinden/g)?.length,1);
   assert.equal(driveConnect.disabled,false);
  };
  notice();
  if(phase!=='cancel'){
   t.window.navigator.onLine=false;events.offline();
   assert.match(driveBackupStatus.textContent,/Offline.*online gehen und erneut verbinden/);
   assert.equal(driveConnect.disabled,true);
   t.window.navigator.onLine=true;await events.online();notice();
  }
  assert.equal(t.oauthRequests,1);
  assert.deepEqual(t.requests.map(r=>r.method),phase==='cancel'?[]:phase==='bind'?['GET','GET']:['GET']);
  assert.equal(t.storage.getItem('foliolab-open-drive-backup-settings-v1'),prefs);
  assert.equal(drive.getStatus().connected,false);
  assert.equal(drive.getStatus().lastBackupAt,'');
 }
});
for(const listStatus of [401,200]){
 test(`UX03-692-DRIVE: confirmed automatic upload followed by list HTTP ${listStatus}`,async()=>{
  const t=fixture({vault:true,clientId:'synthetic.apps.googleusercontent.com',withGoogle:true,httpStatus:[200,200,200,200,listStatus,200,200]});
  const drive=t.window.FolioDriveBackup,{driveConnect,driveAutoMode,driveBackupStatus,driveReady,driveSetup}=t.elements;
  await drive.init(t.backend);
  await driveConnect.onclick();
  driveAutoMode.value='start';
  await driveAutoMode.onchange();
  const {lastBackupAt}=drive.getStatus();
  assert.ok(lastBackupAt);
  assert.equal(t.backedUpCount,1);
  assert.deepEqual(t.requests.map(r=>r.method),['GET','GET','GET','POST','GET']);
  assert.match(t.requests[3].url,/upload\/drive\/v3\/files/);
  assert.match(new URL(t.requests[4].url).searchParams.get('q'),/in parents/);
  assert.equal(driveBackupStatus.hidden,false);
  assert.match(driveBackupStatus.textContent,/^Automatische Sicherung erfolgreich/);
  assert.equal(t.oauthRequests,1);
  if(listStatus===401){
   assert.equal(driveReady.hidden,true);
   assert.equal(driveSetup.hidden,false);
   assert.equal(driveConnect.disabled,false);
   assert.match(driveBackupStatus.textContent,/Google-Anmeldung abgelaufen.*Neue Drive-Sicherungen sind nicht möglich.*erneut verbinden/);
   await driveConnect.onclick();
   assert.equal(t.oauthRequests,2);
   assert.deepEqual(t.requests.slice(5).map(r=>r.method),['GET','GET']);
  }
  assert.equal(driveReady.hidden,false);
  assert.doesNotMatch(driveBackupStatus.textContent,/abgelaufen|erneut verbinden/);
  assert.equal(drive.getStatus().lastBackupAt,lastBackupAt);
  assert.equal(t.backedUpCount,1);
 });
}
test('invalid OAuth expiry cannot be presented as an hour of valid authorization',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,oauthResponse:{access_token:'ephemeral-test-token',expires_in:0}});
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 const state=t.window.FolioDriveBackup.getStatus();assert.equal(state.connected,false);assert.equal(state.error,true);assert.equal(state.lastBackupAt,'');assert.equal(t.written.length,0);assert.equal(t.requests.length,0);
});

test('Drive401 expires the session and gives one reconnect instruction without a false backup',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,httpStatus:401});
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 const state=t.window.FolioDriveBackup.getStatus();assert.equal(state.connected,false);assert.equal(state.error,true);assert.equal(state.lastBackupAt,'');assert.equal((state.message.match(/erneut verbinden/g)||[]).length,1);assert.equal(t.written.length,0);
});

test('missing backup guard fails closed before encryption or upload',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});delete t.backend.backupGuard;
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.written.length,0);assert.equal(t.uploaded,false);assert.equal(t.backedUpCount,0);
});
test('stale canonical snapshot stops Drive upload and never marks it backed up',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true});t.backend.backupGuard=async()=>{throw Error('SYNTHETIC stale canonical revision');};
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.uploaded,false);assert.equal(t.written.length,0);assert.equal(t.backedUpCount,0);assert.equal(t.window.FolioDriveBackup.getStatus().lastBackupAt,'');
});
test('snapshot change during encryption stops before any upload',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true}),encrypt=t.backend.encryptPasswordBackup;
 t.backend.encryptPasswordBackup=async text=>{const result=await encrypt(text);t.backend.readData=()=>({positions:[{id:'new'}],snapshots:[],providers:[{id:'p'}],accounts:[]});return result;};
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.uploaded,false);assert.equal(t.backedUpCount,0);assert.equal(t.window.FolioDriveBackup.getStatus().lastBackupAt,'');
});
test('snapshot changed during confirmed upload keeps older backups and newer unbacked changes',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,retention:1,oldBackups:true});
 t.backend.backupGuard=async()=>async()=>{if(t.uploaded)throw Error('SYNTHETIC local revision changed in flight');};
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.uploaded,true);assert.ok(t.window.FolioDriveBackup.getStatus().lastBackupAt);assert.equal(t.backedUpCount,0);assert.equal(t.requests.filter(r=>r.method==='DELETE').length,0);assert.match(t.elements.driveBackupStatus.textContent,/Neuere lokale Änderungen.*Ältere Drive-Sicherungen bleiben erhalten/);
});

test('unbound connections never create a default folder or start scheduled backups',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,bound:false});
 const key='foliolab-open-drive-backup-settings-v1';
 t.storage.setItem(key,JSON.stringify({...JSON.parse(t.storage.getItem(key)),mode:'start'}));
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 await t.window.FolioDriveBackup.checkDue();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.window.FolioDriveBackup.getStatus().ready,false);
 assert.equal(t.elements.driveSaveNow.disabled,true);
 assert.equal(t.requests.length,0);
});

test('fresh snapshot preserves the confirmed backup and all other Drive files',async()=>{
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,retention:1,oldBackups:true});
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.uploaded,true);assert.equal(t.backedUpCount,1);assert.equal(t.requests.filter(r=>r.method==='DELETE').length,0);assert.equal(t.window.FolioDriveBackup.getStatus().error,false);assert.ok(t.window.FolioDriveBackup.getStatus().lastBackupAt);
});


test('acknowledged upload is not automatically repeated when local acknowledgement storage fails',async()=>{
 const id='123456789-abc.apps.googleusercontent.com',t=fixture({vault:true,clientId:id,withGoogle:true});
 t.storage.setItem('foliolab-open-drive-backup-settings-v1',JSON.stringify({clientId:id,mode:'start',retention:3,folderId:'folder123456789',folderName:'FolioLab Backups'}));await t.window.FolioDriveBackup.init(t.backend);
 t.storage.setItem=()=>{throw Error('SYNTHETIC local acknowledgement quota');};await t.window.FolioDriveBackup.connect();
 assert.ok(t.window.FolioDriveBackup.getStatus().lastBackupAt);assert.match(t.elements.driveBackupStatus.textContent,/Backup hochgeladen.*Abschlussprüfung fehlgeschlagen/);assert.equal(t.backedUpCount,0);
 await t.window.FolioDriveBackup.checkDue();await t.window.FolioDriveBackup.checkDue();assert.equal(t.requests.filter(r=>r.url.includes('upload/drive/v3/files')).length,1);
});

test('export preflight rejection never uploads, prunes or acknowledges a Drive backup',async()=>{
 const {preflightBackup}=await import('../src/backup-limits.js');
 const t=fixture({vault:true,clientId:'123456789-abc.apps.googleusercontent.com',withGoogle:true,oldBackups:true});
 t.backend.encryptPasswordBackup=async()=>preflightBackup('😀'.repeat(3000000),'v2',400);
 await t.window.FolioDriveBackup.init(t.backend);await t.window.FolioDriveBackup.connect();
 const previous=JSON.parse(t.storage.getItem('foliolab-open-drive-backup-settings-v1')).lastBackupAt;
 await t.window.FolioDriveBackup.saveNow();
 assert.equal(t.uploaded,false);assert.equal(t.backedUpCount,0);
 assert.equal(t.requests.filter(r=>['POST','DELETE'].includes(r.method)).length,0);
 assert.equal(JSON.parse(t.storage.getItem('foliolab-open-drive-backup-settings-v1')).lastBackupAt,previous);
 assert.match(t.elements.driveBackupStatus.textContent,/Backup fehlgeschlagen:.*sichere Wiederherstellung.*unverändert/);
});


import {fixture as positionFixture} from './restore-position-fixture.mjs';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup,isPasswordBackup} from '../src/backup-vault.js';
import {defaultSettings,totalExactEUR} from '../src/model.js';
import {COMPLETE_BACKUP_KIND} from '../src/complete-backup.js';
import {assertLocalBackupFileSize} from '../src/backup-limits.js';
import {createContext,runInContext} from 'node:vm';

import {PortfolioStorage,MODE_KEY,MODE_VALUE} from '../src/browser-portfolio-storage.js';

// A transaction takes a copy and publishes it only on completion. Production
// storage performs the serialization, CAS, validation and fresh-open readback.
function simulatedDisk(initial){
 let records=new Map([['portfolio',{schemaVersion:1,revision:7,raw:backup(initial,{includeHistory:true}),settings:initial.settings,deleted:false,updatedAt:'2026-01-01'}]]);
 const db={close(){},objectStoreNames:{contains:()=>true},transaction(){
  const pending=structuredClone(records);let aborted=false,requests=0;
  const tx={abort(){aborted=true;},objectStore:()=>({
   get(key){requests++;const request={result:structuredClone(pending.get(key))};queueMicrotask(()=>{
    if(aborted)return;
    request.onsuccess?.();requests--;
    if(aborted){tx.onabort();return;}
    if(requests===0){records=pending;tx.oncomplete();}
   });return request;},
   put(value,key){pending.set(key,structuredClone(value));},
   delete(key){pending.delete(key);}
  })};return tx;
 }};
 const factory={open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}};
 const storage={getItem:key=>key===MODE_KEY?MODE_VALUE:null};
 async function open(){const store=new PortfolioStorage(storage);const model=await store.initialize();return {store,model};}
 return {factory,open,read:()=>structuredClone(records.get('portfolio'))};
}
// Exercise the registered file listener and the selected Drive button with the
// same encrypted bytes. Only transport, DOM, vault storage and disk are simulated.
async function restoreSetup(bytes,route,fault){
 const initial=positionFixture();
 const disk=simulatedDisk(initial),savedFactory=globalThis.indexedDB;
 globalThis.indexedDB=disk.factory;
 try{
 const {store}=await disk.open(),before=disk.read();
 let fileHandler;
 const notices=[],t=await selectedRestore({media:bytes});
 const ctx=createContext({model:initial,loadFailure:null,saving:false,otherTabChangedPortfolio:false,
  isPasswordBackup,decryptPasswordBackup,assertLocalBackupFileSize,COMPLETE_BACKUP_KIND,
  unpackCompleteBackup,safeImport,defaultSettings,prompt:()=>'SYNTHETIC_PASSWORD',confirm:()=>true,
  openModal:dialog=>dialog.showModal(),closeModal:dialog=>dialog.close(),
  $:id=>id==='backupFile'?{addEventListener(type,fn){fileHandler=fn;}}:{classList:{contains:()=>false},showModal(){},close(){}},
  decideImportedConfiguration:()=>null,notify:msg=>notices.push(msg),setLoading(){},renderBackupStatus(){},
  hasBackupPassword:async()=>false,downloadBackup(){},backupDone(){},unresolvedListings:()=>[],
  syncPortfolioState(){},render(){},localStorage:{setItem(){}},backupCounter:()=>0,page:'more',
  window:{},refreshBackupPasswordStatus(){},async adoptBackupPassword(){if(fault==='vault')throw Error('SYNTHETIC_VAULT_FAILURE');},
  portfolioStore:{
   async save(model){
    if(fault==='conflict'){
     const newer=positionFixture();newer.positions[0].name='Newer tab';
     const other=await disk.open();await other.store.save(newer);
    }
    await store.save(model);
   },
   async reload(){return store.reload();}
  }
 });
 const section=(a,b)=>{const start=app.indexOf(a),end=app.indexOf(b,start);assert.ok(start>=0&&end>start);return app.slice(start,end);};
 runInContext(section('const restoreReadbackHint=', 'let headerStatus='),ctx);
 runInContext(section('async function save(','function notify('),ctx);
 runInContext(section("$('backupFile').addEventListener('change'",'  // Drive only receives'),ctx);
 Object.assign(t.backend,{validateData:safeImport,unpackCompleteBackup,decryptPasswordBackup,
  restoreData:runInContext('({'+section('      async restoreData(data,configuration=null){','      onBackedUp()')+'}).restoreData',ctx),
  adoptPasswordVault:ctx.adoptBackupPassword});
 if(route==='file')await fileHandler({target:{files:[new Blob([bytes])],value:'selected'}});
 else await t.elements.driveRestore.onclick();
 return {record:disk.read(),before,model:ctx.model,reopened:(await disk.open()).model,notice:route==='file'?notices.at(-1):t.elements.driveBackupStatus.textContent};
 }finally{globalThis.indexedDB=savedFactory;}
}
test('file and Drive restore identical encrypted position bytes through commit and reopen',async t=>{
 const previous=globalThis.indexedDB;
 globalThis.indexedDB=dbMock().indexedDB;
 try{
  await configureBackupPassword('SYNTHETIC_PASSWORD','SYNTHETIC_PASSWORD');
  const payload=createCompleteBackup(positionFixture());
  Object.assign(payload.data.positions[0],{price:123.45,priceExact:'123.45'});
  for(const scenario of ['valid','unknown','legacy','legacy-v2','quantity','fx','vault','conflict']){
   const candidate=structuredClone(payload),p=candidate.data.positions[0];
   if(scenario==='quantity')p.quantityExact=[3];
   if(scenario==='fx')Object.assign(p,{currency:'USD',fxRate:[1.2],fxRateExact:[1.2]});
   if(scenario==='legacy'){candidate.data.version=1;delete candidate.data.accounts;delete p.accountId;p.quantityExact='2,0';p.priceExact=123.45;}
   if(scenario==='legacy-v2'){candidate.data.version=2;delete p.quantityExact;p.price='123,45';delete p.priceExact;}
   if(scenario==='unknown')Object.assign(p,{quantity:17,quantityExact:'17.000000000000000005',currency:'USD',fxRate:null,fxRateExact:'UNKNOWN'});
   const bytes=await encryptWithBackupPassword(JSON.stringify(candidate));
   for(const route of ['file','drive'])await t.test(route+' '+scenario,async()=>{
    const h=await restoreSetup(bytes,route,scenario);
    if(scenario==='quantity'||scenario==='fx'){
     assert.equal(h.record.revision,7);assert.deepEqual(h.record,h.before);assert.equal(totalExactEUR(h.model),'200');assert.match(h.notice,/Menge|Positionsmenge|Wechselkurs/i);assert.equal(totalExactEUR(h.reopened),'200');return;
    }
    assert.equal(h.record.revision,8);
    if(scenario==='conflict'){
     assert.equal(h.reopened.positions[0].name,'Newer tab');assert.equal(h.model.positions[0].name,'Newer tab');assert.match(h.notice,/anderen Tab/);return;
    }
    for(const m of [h.model,h.reopened]){
     const p=m.positions[0];assert.deepEqual([p.quantity,p.quantityExact,p.price,p.priceExact],scenario==='unknown'?[17,'17.000000000000000005',123.45,'123.45']:[2,'2',123.45,'123.45']);
     assert.deepEqual([p.currency,p.fxRateExact,totalExactEUR(m)],scenario==='unknown'?['USD','UNKNOWN',null]:['EUR','1','246.9']);
    }
    if(scenario==='vault')assert.match(h.notice,route==='file'?/Finanzdaten wiederhergestellt.*Passwort.*nicht erneut importieren/i:/Portfolio wiederhergestellt.*Passwort.*nicht erneut importieren/i);
    else assert.match(h.notice,/wiederhergestellt/i);
   });
  }
 }finally{globalThis.indexedDB=previous;}
});


test('legacy decimal price and localized FX survive actual file and Drive restore',async t=>{
 const previous=globalThis.indexedDB;
 globalThis.indexedDB=dbMock().indexedDB;
 try{
  await configureBackupPassword('SYNTHETIC_PASSWORD','SYNTHETIC_PASSWORD');
  for(const scenario of ['precise-price','localized-fx','localized-fx-discrepancy']){
   const data=positionFixture(2),p=data.positions[0];
   if(scenario==='precise-price'){p.price='123.450000000000000005';delete p.priceExact;}
   else Object.assign(p,{currency:'USD',fxRate:'0,9',fxRateExact:scenario==='localized-fx'?'0,9':'0,8'});
   const payload=createCompleteBackup(positionFixture());payload.data=data;
   const bytes=await encryptWithBackupPassword(JSON.stringify(payload));
   for(const route of ['file','drive'])await t.test(route+' '+scenario,async()=>{
    const h=await restoreSetup(bytes,route);
    assert.equal(h.record.revision,8,h.notice);
    for(const m of [h.model,h.reopened,JSON.parse(h.record.raw)]){
     const restored=m.positions[0];
     if(scenario==='precise-price'){
      assert.equal(restored.priceExact,'123.450000000000000005');
      assert.equal(totalExactEUR(m),'246.90000000000000001');
     }else{
      assert.equal(restored.fxRate,0.9);
      assert.equal(restored.fxRateExact,scenario==='localized-fx'?'0.9':'0.8');
      assert.equal(totalExactEUR(m),scenario==='localized-fx'?'180':null);
     }
    }
    assert.match(h.notice,/wiederhergestellt/i);
   });
  }
 }finally{globalThis.indexedDB=previous;}
});

test('existing device vault survives restore display failure without a false password takeover claim',async()=>{
 const previous=globalThis.indexedDB,mock=dbMock();globalThis.indexedDB=mock.indexedDB;
 try{
  await configureBackupPassword('SYNTHETIC_REMOTE_PASSWORD','SYNTHETIC_REMOTE_PASSWORD');
  const envelope=JSON.parse(await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(positionFixture()))));
  mock.map.clear();
  await configureBackupPassword('SYNTHETIC_DEVICE_PASSWORD','SYNTHETIC_DEVICE_PASSWORD');
  const before=mock.map.get('active'),t=await selectedRestore();let commits=0;
  t.backend.restoreData=async()=>{commits++;};
  // Production's app adapter intentionally ignores adoptBackupPassword(false).
  t.backend.adoptPasswordVault=async()=>{
   const {adoptBackupPassword}=await import('../src/backup-vault.js');
   assert.equal(await adoptBackupPassword(envelope,'SYNTHETIC_REMOTE_PASSWORD'),false);
  };
  t.elements.restoreBackupDialog={close(){throw Error('SYNTHETIC_DISPLAY_FAILURE');}};
  await t.elements.driveRestore.onclick();
  assert.equal(commits,1);assert.equal(mock.map.get('active'),before);
  const after=JSON.parse(await encryptWithBackupPassword('SYNTHETIC_DEVICE_PAYLOAD'));
  assert.equal(await decryptPasswordBackup(after,'SYNTHETIC_DEVICE_PASSWORD'),'SYNTHETIC_DEVICE_PAYLOAD');
  await assert.rejects(decryptPasswordBackup(after,'SYNTHETIC_REMOTE_PASSWORD'),/Passwort/);
  assert.match(t.elements.driveBackupStatus.textContent,/Portfolio wiederhergestellt.*Abschlussanzeige fehlgeschlagen.*nicht erneut importieren/);
  assert.doesNotMatch(t.elements.driveBackupStatus.textContent,/Backup-Passwort übernommen/);
 }finally{globalThis.indexedDB=previous;}
});
