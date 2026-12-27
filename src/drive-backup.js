/* Optional encrypted Google Drive backup with user-owned OAuth (drive.file).
 * Session credentials and device keys never enter a backup.
 */
(()=>{
'use strict';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const PREF_KEY='foliolab-open-drive-backup-settings-v1';
const FOLDER_MIME='application/vnd.google-apps.folder';
const BACKUP_LABEL='foliolab-open-v3';
const BACKUP_NAME=/^FolioLab-\d{4}-\d{2}-\d{2}T[\d-]+Z\.encrypted\.json$/;
const RECONNECT='Neue Drive-Sicherungen sind nicht möglich. Bitte erneut verbinden.';
const EXPIRED='Google-Anmeldung abgelaufen. '+RECONNECT;
const EXPIRED_OFFLINE='Google-Anmeldung abgelaufen. Offline sind keine neuen Drive-Sicherungen möglich. Bitte online gehen und erneut verbinden.';
const MODES=['off','start','daily','weekly','monthly'];
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{10,160}$/.test(id);
const validClientId=id=>/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id);
const get=id=>document.getElementById(id);
const DEFAULT={mode:'off',clientId:'',retention:3,lastBackupAt:'',folderId:'',folderName:'',cleanupPending:false};
let prefs={...DEFAULT},accessToken='',tokenExpires=0,tokenTimer,scriptPromise;
let backend,busy=false,connecting=false,vaultConfigured=false,initialAutoDone=false;
let checkedFolder=null,listedBackups=null,choice=null,creating=false;
let statusMessage='',statusError=false;
// Connection notices and list refreshes do not change the last backup outcome.
const FAILED_BACKUP='Letzter Sicherungsversuch fehlgeschlagen.';
let lastBackupFailed=false,autoPausedForChoice=false;
const offline=()=>window.navigator?.onLine===false;
const hasToken=()=>Boolean(accessToken)&&Date.now()<tokenExpires;
const canConnect=()=>!busy&&!connecting&&!offline()&&Boolean(prefs.clientId)&&get('driveClientId').value.trim()===prefs.clientId;
const canSave=()=>hasToken()&&Boolean(checkedFolder)&&vaultConfigured&&!busy&&!connecting&&!offline()&&!choice;
const asDate=value=>Number.isFinite(Date.parse(value||''))?new Date(value):null;
const day=value=>value.toLocaleDateString('sv-SE');

function getStatus(){
 return {configured:Boolean(prefs.clientId),connected:hasToken(),ready:hasToken()&&Boolean(checkedFolder),canSave:canSave(),
  connecting,busy,due:due(),vaultConfigured,lastBackupAt:asDate(prefs.lastBackupAt)?prefs.lastBackupAt:'',
  offline:offline(),message:statusMessage,error:statusError,lastBackupFailed};
}
function status(message='',error=false){
 if(!message&&lastBackupFailed){message=FAILED_BACKUP;error=true;}
 statusMessage=message;statusError=error;
 const el=get('driveBackupStatus');
 el.textContent=message;el.hidden=!message;el.classList.toggle('backup-error',error);
 updateUi();
}
function loadPrefs(){
 try{
  const raw=JSON.parse(localStorage.getItem(PREF_KEY)||'{}');
  prefs={...DEFAULT,
   mode:MODES.includes(raw.mode)?raw.mode:'off',
   clientId:typeof raw.clientId==='string'&&validClientId(raw.clientId.trim())?raw.clientId.trim():'',
   retention:Number.isInteger(raw.retention)&&raw.retention>=1&&raw.retention<=30?raw.retention:3,
   lastBackupAt:typeof raw.lastBackupAt==='string'?raw.lastBackupAt:'',
   folderId:validId(raw.folderId)?raw.folderId:'',
   folderName:typeof raw.folderName==='string'?raw.folderName:'',
   cleanupPending:raw.cleanupPending===true
  };
 }catch{prefs={...DEFAULT};}
}
function savePrefs(next=prefs){localStorage.setItem(PREF_KEY,JSON.stringify(next));prefs=next;}
function updateUi(){
 const connected=hasToken(),ready=connected&&Boolean(checkedFolder),blocked=busy||connecting||offline();
 const badge=get('driveConnectionBadge');
 badge.textContent=ready?'Bereit':connected?'Verbunden':'Nicht verbunden';
 badge.dataset.connected=String(connected);
 const overview=get('driveBackupOverview'),last=asDate(prefs.lastBackupAt);
 overview.hidden=!ready;overview.textContent=last?'Letzte Sicherung: '+last.toLocaleString('de-AT'):'Noch keine Sicherung von diesem Gerät';
 get('driveSetup').hidden=connected;
 get('driveTarget').hidden=!connected;
 get('driveReady').hidden=!ready;
 get('driveConnect').disabled=!canConnect();
 get('driveClientId').disabled=busy||connecting;
 const disconnect=get('driveDisconnect');
 disconnect.hidden=!connected;disconnect.disabled=busy||connecting;
 const name=get('driveFolderCurrentName');
 name.textContent=ready?checkedFolder.name:prefs.folderId?(prefs.folderName||'Gespeicherter Ordner')+' (ungeprüft)':'Noch keiner gewählt';
 const choose=get('openDriveFolderDialog');
 choose.textContent=ready?'Ordner ändern':'Ordner wählen';
 choose.disabled=!connected||blocked||Boolean(choice);
 choose.setAttribute('aria-expanded',String(Boolean(choice)));
 get('driveRetryFolder').hidden=ready||!prefs.folderId||Boolean(choice);
 get('driveRetryFolder').disabled=blocked;
 get('driveFolderOptions').hidden=!connected||!choice;
 for(const id of ['driveFolderSelect','driveFolderLink','driveFolderUseLink','driveFolderNewName','driveFolderCreate'])get(id).disabled=!choice||blocked;
 get('driveFolderCancel').disabled=creating;
 get('driveSaveNow').disabled=!canSave();
 get('driveAutoMode').disabled=!ready||blocked||Boolean(choice);
 get('driveRefreshList').disabled=!ready||blocked||Boolean(choice);
 const canRestore=ready&&!blocked&&!choice&&listedBackups?.length>0;
 get('driveBackupSelect').disabled=!canRestore;
 get('driveRecoveryInput').disabled=!canRestore;
 get('driveRestore').disabled=!canRestore||!get('driveBackupSelect').value;
 window.dispatchEvent?.(new CustomEvent('foliolab-drive-status'));
}
function due(){
 if(prefs.mode==='off')return false;
 if(prefs.mode==='start')return !initialAutoDone;
 const last=asDate(prefs.lastBackupAt);if(!last)return true;
 if(prefs.mode==='daily')return day(last)!==day(new Date());
 if(prefs.mode==='weekly')return Date.now()-last.getTime()>=7*86400000;
 return Date.now()-last.getTime()>=30*86400000;
}
function connectionHint(){
 if(offline())return 'Google Drive ist offline. Für neue Drive-Sicherungen bitte die Internetverbindung prüfen.';
 if(!hasToken())return prefs.clientId&&due()?'Für die fällige Sicherung erneut mit Drive verbinden.':'';
 if(!checkedFolder)return 'Wähle einen Backup-Ordner.';
 if(!vaultConfigured)return 'Richte unter „Backup-Verschlüsselung“ ein Backup-Passwort ein.';
 return '';
}
// Keep the reason visible when connectivity changes without starting a sign-in.
function showExpiry(){
 const isOffline=offline();
 status(isOffline?EXPIRED_OFFLINE:EXPIRED,!isOffline);
}
function networkNotice(){
 if(!hasToken()&&(statusMessage.endsWith(EXPIRED)||statusMessage===EXPIRED_OFFLINE)){
  showExpiry();
 }else if(offline()&&lastBackupFailed){
  status(FAILED_BACKUP+' '+connectionHint(),true);
 }else status(connectionHint());
}
function clearSession(){
 clearTimeout(tokenTimer);accessToken='';tokenExpires=0;checkedFolder=null;choice=null;
 get('driveRecoveryInput').value='';
 renderList(null,'Sicherungen werden nach der Verbindung geladen.');
}
async function loadGoogle(){
 if(window.google?.accounts?.oauth2)return;
 if(scriptPromise)return scriptPromise;
 scriptPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://accounts.google.com/gsi/client';script.async=true;
  script.onload=()=>window.google?.accounts?.oauth2?resolve():reject(Error('Google-Anmeldung wurde nicht geladen.'));
  script.onerror=()=>{script.remove();reject(Error('Google-Anmeldung blockiert oder offline.'));};
  document.head.appendChild(script);
 }).catch(error=>{scriptPromise=null;throw error});
 return scriptPromise;
}
function disconnect(){
 if(busy||connecting)return;
 const token=accessToken;
 try{savePrefs({...prefs,mode:'off'});}
 catch(error){status('Automatische Sicherung konnte nicht deaktiviert werden: '+error.message,true);return;}
 clearSession();
 get('driveAutoMode').value=prefs.mode;
 if(token){
  try{window.google?.accounts?.oauth2?.revoke?.(token,()=>{});}catch{}
 }
 status('Drive getrennt.');
 get('driveConnect').focus?.();
}
async function connect(){
 if(!backend||hasToken()||!canConnect())return;
 connecting=true;status('Google-Kontofreigabe wird angefragt …');
 try{
  await loadGoogle();
  const response=await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('Anmeldung nicht abgeschlossen. Bitte erneut verbinden.')),90000);
   const finish=(error,token)=>{clearTimeout(timeout);if(error)reject(error);else resolve(token);};
   const client=window.google.accounts.oauth2.initTokenClient({
    client_id:prefs.clientId,scope:SCOPE,include_granted_scopes:false,
    callback:resp=>resp?.access_token?finish(null,resp):finish(Error('Google hat die Freigabe nicht erteilt.')),
    error_callback:err=>finish(Error(err?.type==='popup_closed'?'Anmeldefenster geschlossen. '+RECONNECT:'Google-Anmeldung fehlgeschlagen. Browser-Popups prüfen.'))
   });
   try{client.requestAccessToken({prompt:prefs.folderId?'select_account':'consent select_account'});}catch(error){finish(error);}
  });
  const seconds=Number(response.expires_in??3600);
  if(!Number.isFinite(seconds)||seconds<=0)throw Error('Google hat keine gültige Ablaufzeit geliefert.');
  if(response.scope&&!response.scope.split(/\s+/).includes(SCOPE))throw Error('Die Drive-Dateifreigabe wurde nicht erteilt.');
  accessToken=response.access_token;
  tokenExpires=Date.now()+Math.max(seconds-90,seconds/2)*1000;
  tokenTimer=setTimeout(()=>{clearSession();showExpiry();},tokenExpires-Date.now());
  tokenTimer.unref?.();
  status(connectionHint());
  if(prefs.folderId)await loadCurrentFolder();
 }catch(error){status(error.message,true);}
 finally{connecting=false;updateUi();}
 await maybeAuto();
}
async function api(path,options={}){
 const token=accessToken,method=options.method||'GET';
 for(let attempt=0;attempt<(method==='GET'?3:1);attempt++){
  if(!hasToken()||accessToken!==token)throw Error(EXPIRED);
  if(offline())throw Error('Google Drive ist offline.');
  let response;
  try{
   response=await fetch('https://www.googleapis.com/'+path,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});
  }catch(error){
   if(method!=='GET'||attempt===2)throw Error('Netzwerkfehler beim Zugriff auf Google Drive.',{cause:error});
  }
  if(accessToken!==token)throw Error(EXPIRED);
  if(response?.status===401){clearSession();throw Error(EXPIRED);}
  if(response?.ok)return response;
  if(method==='GET'&&attempt<2&&(!response||response.status===429||response.status>=500)){
   await new Promise(resolve=>setTimeout(resolve,400*(attempt+1)));
   continue;
  }
  const message={
   403:'Drive hat den Zugriff abgelehnt oder ein Limit erreicht (HTTP 403).',
   404:'Das Element ist für diese OAuth-App nicht verfügbar (HTTP 404).',
   429:'Drive-Anfragelimit erreicht (HTTP 429). Bitte erneut versuchen.'
  }[response.status]||'Google Drive HTTP '+response.status+'.';
  throw Object.assign(Error(message),{httpStatus:response.status});
 }
}
async function listQuery(q,fields,driveId){
 const result=[];let pageToken='';
 const pages=new Set();
 do{
  const params=new URLSearchParams({
   q,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100',orderBy:'createdTime desc',spaces:'drive',
   supportsAllDrives:'true',includeItemsFromAllDrives:'true',corpora:driveId?'drive':'user'
  });
  if(driveId)params.set('driveId',driveId);
  if(pageToken){
   if(pages.has(pageToken)||pages.size>=100)throw Error('Drive hat keine vollständige Liste geliefert.');
   pages.add(pageToken);params.set('pageToken',pageToken);
  }
  const json=await (await api('drive/v3/files?'+params)).json();
  if(json.incompleteSearch||!Array.isArray(json.files))throw Error('Drive hat keine vollständige Liste geliefert.');
  result.push(...json.files);pageToken=json.nextPageToken||'';
 }while(pageToken&&result.length<5000);
 if(pageToken)throw Error('Drive-Liste zu groß für eine vollständige Anzeige.');
 return result;
}
function folderIdFromInput(input){
 const value=input.trim();
 if(validId(value))return value;
 try{
  const url=new URL(value);
  const match=url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/);
  if(url.origin==='https://drive.google.com'&&validId(match?.[1]))return match[1];
 }catch{}
 throw Error('Bitte einen Google-Drive-Ordnerlink oder eine gültige Ordner-ID eingeben.');
}
async function inspectFolder(id){
 const fields='id,name,mimeType,trashed,driveId,capabilities(canAddChildren,canListChildren)';
 const folder=await (await api('drive/v3/files/'+encodeURIComponent(id)+'?supportsAllDrives=true&fields='+fields)).json();
 if(folder.id!==id||folder.trashed||folder.mimeType!==FOLDER_MIME||!folder.name)throw Error('Dieser Drive-Ordner ist nicht verfügbar.');
 if(folder.capabilities?.canAddChildren!==true||folder.capabilities?.canListChildren!==true)throw Error('Für diesen Ordner braucht FolioLab Lesezugriff und die Berechtigung, Dateien hinzuzufügen.');
 return folder;
}
async function filesInFolder(folder){
 const q="'"+folder.id+"' in parents and trashed = false and name contains 'FolioLab-'";
 const result=await listQuery(q,'id,name,createdTime,capabilities(canDownload)',folder.driveId);
 return result.filter(file=>validId(file.id)&&BACKUP_NAME.test(file.name||''));
}
function renderList(list,message=''){
 const readable=list?.filter(file=>file.capabilities?.canDownload===true);
 listedBackups=readable??null;
 if(list&&readable.length<list.length)message='Einige Drive-Sicherungen sind für die OAuth-App nicht zum Download freigegeben.';
 const select=get('driveBackupSelect'),selected=select.value;
 select.replaceChildren();
 if(!readable?.length){
  const caption=list?.length?'Keine herunterladbare Drive-Sicherung':list?'Keine sichtbaren Drive-Sicherungen':'Sicherungen nicht verfügbar';
  select.add(new Option(caption,''));
 }else{
  for(const file of readable){
   const date=asDate(file.createdTime);
   select.add(new Option(file.name+(date?' · '+date.toLocaleString('de-AT'):''),file.id));
  }
  if(readable.some(file=>file.id===selected))select.value=selected;
 }
 if(select.value!==selected)get('driveRecoveryInput').value='';
 get('driveListStatus').textContent=message;
}
async function loadCurrentFolder(){
 checkedFolder=null;
 get('driveListStatus').textContent='Sicherungen werden geladen …';
 updateUi();
 try{
  const folder=await inspectFolder(prefs.folderId);
  checkedFolder=folder;
  renderList(await filesInFolder(folder));
  status(connectionHint());
 }catch(error){
  renderList(null,'Drive-Liste konnte nicht geladen werden: '+error.message);
  if(checkedFolder&&[403,404].includes(error.httpStatus))checkedFolder=null;
  if(!checkedFolder)status('Gespeicherter Ordner konnte nicht geprüft werden: '+error.message,true);
  else status(connectionHint());
 }
}
async function refreshList(){
 if(busy||connecting||choice||!hasToken()||offline()||!prefs.folderId)return;
 busy=true;updateUi();
 try{await loadCurrentFolder();}
 finally{busy=false;updateUi();}
}
async function openFolderChoice(){
 if(busy||connecting||!hasToken()||offline())return;
 const request={};choice=request;busy=true;updateUi();
 const hint=get('driveFolderStatus'),select=get('driveFolderSelect');
 select.replaceChildren(new Option('Ordner auswählen',''));
 hint.textContent='Für diese OAuth-App sichtbare Ordner werden geladen …';
 try{
  const folders=await listQuery("mimeType = '"+FOLDER_MIME+"' and trashed = false",'id,name');
  if(choice!==request)return;
  folders.filter(folder=>validId(folder.id)&&folder.name)
   .sort((a,b)=>a.name.localeCompare(b.name,'de'))
   .forEach(folder=>select.add(new Option(folder.name,folder.id)));
  hint.textContent=select.options.length>1?'Wähle einen sichtbaren Ordner oder füge seinen Drive-Link ein.':'Für diese OAuth-App sind keine Ordner sichtbar. Ein Drive-Link kann vorhandenen App-Zugriff prüfen.';
 }catch(error){
  if(error.message===EXPIRED)showExpiry();
  else if(choice===request)hint.textContent='Ordnerliste konnte nicht geladen werden: '+error.message;
 }
 finally{busy=false;updateUi();if(choice===request)(select.options.length>1?select:get('driveFolderLink')).focus?.();}
}
function closeFolderChoice(){
 choice=null;
 get('driveFolderLink').value='';get('driveFolderNewName').value='';
 updateUi();get('openDriveFolderDialog').focus?.();
}
async function bindFolder(input,create=false){
 if(!choice||busy||connecting||!hasToken()||offline())return;
 const request=choice,hint=get('driveFolderStatus');
 let id;
 try{
  if(create){
   if(!input||input.length>80||/[\\/]/.test(input))throw Error('Bitte einen Ordnernamen bis 80 Zeichen ohne Schrägstriche eingeben.');
   if(!confirm('Ordner „'+input+'“ in Google Drive unter „Meine Ablage“ (oberste Ebene) anlegen?'))return;
  }else id=folderIdFromInput(input);
 }catch(error){hint.textContent=error.message;return;}
 creating=create;busy=true;updateUi();hint.textContent=create?'Ordner wird in „Meine Ablage“ angelegt …':'Ordner und Zugriff werden geprüft …';
 try{
  if(create){
   const response=await api('drive/v3/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:input,mimeType:FOLDER_MIME,parents:['root']})});
   id=(await response.json()).id;
   if(!validId(id))throw Error('Drive hat die Ordnererstellung nicht bestätigt.');
  }
  const folder=await inspectFolder(id);
  if(choice!==request)return;
  const files=await filesInFolder(folder);
  if(choice!==request)return;
  const changed=folder.id!==prefs.folderId;
  const next={...prefs,folderId:folder.id,folderName:folder.name};
  if(changed)Object.assign(next,{mode:'off',lastBackupAt:'',cleanupPending:false});
  savePrefs(next);
  if(changed){initialAutoDone=false;lastBackupFailed=false;get('driveRecoveryInput').value='';}
  get('driveAutoMode').value=prefs.mode;
  checkedFolder=folder;renderList(files);closeFolderChoice();status(connectionHint());
 }catch(error){
  if(error.message===EXPIRED)showExpiry();
  else if(choice===request){
   hint.textContent=(create?'Ordner konnte nicht als Ziel eingerichtet werden. Prüfe vor einem erneuten Anlegen „Meine Ablage“. ':'Ordner konnte nicht gewählt werden: ')+error.message;
   get('driveFolderSelect').value='';
  }
 }finally{creating=false;busy=false;updateUi();if(!choice&&hasToken())get('openDriveFolderDialog').focus?.();}
}
async function createFile(parent,encrypted){
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');
 const name='FolioLab-'+stamp+'.encrypted.json';
 const metadata={name,mimeType:'application/json',parents:[parent],appProperties:{foliolabBackup:BACKUP_LABEL}};
 const boundary='foliolab'+Math.random().toString(36).slice(2);
 const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),
  '\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',encrypted,'\r\n--'+boundary+'--'],
  {type:'multipart/related; boundary='+boundary});
 const res=await api('upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id',
  {method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
 const file=await res.json();if(!file.id)throw Error('Drive hat den Upload nicht bestätigt.');
 return file;
}
async function snapshotGuard(){
 if(typeof backend?.backupGuard!=='function')throw Error('Backupprüfung nicht verfügbar. Anwendung bitte neu laden.');
 const verify=await backend.backupGuard();
 if(typeof verify!=='function')throw Error('Backupprüfung nicht verfügbar. Anwendung bitte neu laden.');
 return verify;
}
async function backup(automatic=false){
 if(!canSave())return;
 const target=checkedFolder;
 busy=true;status('Verschlüsseltes Backup wird erstellt …');
 let confirmedUpload=false;
 try{
  const verify=await snapshotGuard();
  let encrypted;
  if(backend.encryptPortfolio)encrypted=await backend.encryptPortfolio();
  else{
   // Compatibility with the original, link-free backend.
   const data=await backend.readData();
   if(!data||!Array.isArray(data.positions)||!Array.isArray(data.providers)||!Array.isArray(data.accounts))throw Error('Lokale Bestände sind nicht lesbar.');
   if(!data.positions.length&&!data.providers.length&&!data.accounts.length)throw Error('Portfolio ist leer. Vorhandene Drive-Backups bleiben erhalten.');
   const full=backend.buildCompleteBackup(data,backend.readBackupConfiguration?.()??null);
   encrypted=await backend.encryptPasswordBackup(JSON.stringify(full));
  }
  await verify();
  try{checkedFolder=await inspectFolder(target.id);}
  catch(error){checkedFolder=null;renderList(null,'Backup-Ordner muss erneut geprüft werden.');throw error;}
  await verify();
  await createFile(target.id,encrypted);confirmedUpload=true;
  lastBackupFailed=false;autoPausedForChoice=false;
  if(prefs.mode==='start')initialAutoDone=true;
  prefs.lastBackupAt=new Date().toISOString();
  prefs.cleanupPending=false;
  savePrefs();
  try{await verify();}catch{
   status('Backup gespeichert. Neuere lokale Änderungen sind noch nicht gesichert. Ältere Drive-Sicherungen bleiben erhalten.',true);
   return;
  }
  backend.onBackedUp?.();
  let message=(automatic?'Automatische Sicherung':'Backup')+' erfolgreich · '+new Date(prefs.lastBackupAt).toLocaleString('de-AT');
  try{renderList(await filesInFolder(target));}
  catch(error){
   renderList(null,'Drive-Liste konnte nicht geladen werden: '+error.message);
   if(error.message===EXPIRED)message+=' · '+EXPIRED;
  }
  status(message);
 }catch(error){
  // A revoked choice needs an explicit manual attempt before automatic
  // triggers (visibility, online, checkDue) may submit another backup.
  if(error.code==='BACKUP_CHOICE_CHANGED')autoPausedForChoice=true;
  lastBackupFailed=!confirmedUpload;
  status((confirmedUpload?'Backup hochgeladen. Abschlussprüfung fehlgeschlagen: ':'Backup fehlgeschlagen: ')+error.message,true);
 }finally{busy=false;updateUi();}
}
async function maybeAuto(){
 if(!backend||autoPausedForChoice||!due()||!listedBackups)return;
 await backup(true);
}
async function inspectSelectedDriveBackup(){
 const id=get('driveBackupSelect').value;
 if(!listedBackups?.some(file=>file.id===id))throw Error('Bitte zuerst ein zugängliches Drive-Backup auswählen.');
 const password=get('driveRecoveryInput').value;
 if(password.length<10)throw Error('Bitte dein Backup-Passwort eingeben.');
 const res=await api('drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true');
 const text=await res.text();
 backend.assertDriveBackupTextSize(text);
 const envelope=JSON.parse(text);
 if(envelope.format!=='foliolab-open-encrypted-v2')throw Error('Diese Sicherung verwendet ein altes Format. Bitte ein neues Passwort-Backup auswählen.');
 const payload=JSON.parse(await backend.decryptPasswordBackup(envelope,password));
 const unpacked=await backend.unpackCompleteBackup(payload,text,password);
 const report={strict:true};
 const data=backend.validateData(unpacked.data,report);
 return {data,message:report.message,configuration:unpacked.configuration,password,envelope};
}
async function restore(){
 if(!hasToken()||!checkedFolder||choice||offline())return;
 if(!get('driveBackupSelect').value)return status('Bitte zuerst ein Drive-Backup auswählen.',true);
 if(busy)return;
 busy=true;updateUi();status('Backup wird heruntergeladen und entschlüsselt …');
 let portfolioRestored=false,passwordAdopted=false;
 try{
  const {data:next,message,configuration,password,envelope}=await inspectSelectedDriveBackup();
  const preview='Backup-Vorschau: '+next.positions.length+' Positionen und '+(next.bookings?.length??0)+' Buchungen.';
  if(!confirm(preview+'\n\nLokales Portfolio durch dieses Backup ersetzen?'))return status('Wiederherstellung abgebrochen.');
  await backend.restoreData(next,configuration);
  portfolioRestored=true;
  await backend.adoptPasswordVault(envelope,password);
  passwordAdopted=true;
  get('restoreBackupDialog')?.close();
  status(message||'Drive-Backup wiederhergestellt. '+next.positions.length+' Positionen geladen.');
 }catch(e){
  // A later password/settings/UI error cannot undo a confirmed portfolio commit.
  // Keep that boundary visible rather than inviting a destructive full retry.
  const message=String(e?.message||e);
  if(e?.restoreCommitted===true&&!portfolioRestored){
   status('Portfolio wiederhergestellt. Nachbereitung der Einstellungen fehlgeschlagen: '+message+'. Das Backup-Passwort wurde noch nicht übernommen. Portfolio nicht erneut importieren.',true);
  }else if(portfolioRestored&&!passwordAdopted){
   status('Portfolio wiederhergestellt. Das Backup-Passwort konnte nicht vollständig übernommen werden: '+message+'. Passwortstatus unter „Backup-Verschlüsselung“ prüfen. Portfolio nicht erneut importieren.',true);
  }else if(portfolioRestored){
   status('Portfolio wiederhergestellt. Abschlussanzeige fehlgeschlagen: '+message+'. Portfolio nicht erneut importieren.',true);
  }else status('Wiederherstellung fehlgeschlagen: '+message,true);
 }
 finally{get('driveRecoveryInput').value='';busy=false;updateUi()}
}
async function init(app){
 backend=app;loadPrefs();
 try{vaultConfigured=await backend.hasPasswordVault();}catch{vaultConfigured=false;}
 const idInput=get('driveClientId');
 idInput.value=prefs.clientId;
 idInput.oninput=()=>{
  if(statusMessage)status(connectionHint());
  else get('driveConnect').disabled=!canConnect();
 };
 idInput.onchange=()=>{
  const id=idInput.value.trim();
  if(id&&!validClientId(id))return status('Ungültige Client-ID. Füge die vollständige OAuth-Client-ID mit der Endung .apps.googleusercontent.com ein.',true);
  try{
   if(id!==prefs.clientId){savePrefs({...prefs,clientId:id});lastBackupFailed=false;}
   idInput.value=prefs.clientId;
   status(connectionHint()||(id?'Das Format der Client-ID stimmt. Die Anmeldung bei Google steht noch aus.':''));
   if(id)void loadGoogle().catch(()=>{});
  }catch{idInput.value=prefs.clientId;status('Client-ID konnte nicht gespeichert werden. Prüfe den lokalen Browserspeicher.',true);}
 };
 get('driveAutoMode').value=prefs.mode;
 get('driveAutoMode').onchange=async()=>{
  const mode=get('driveAutoMode').value;
  if(!MODES.includes(mode)||!checkedFolder||busy||connecting)return;
  try{savePrefs({...prefs,mode});}
  catch(error){get('driveAutoMode').value=prefs.mode;return status('Sicherungsintervall konnte nicht gespeichert werden: '+error.message,true);}
  status(connectionHint());await maybeAuto();
 };
 get('driveConnect').onclick=async()=>{
  await connect();
  if(hasToken())get(canSave()?'driveSaveNow':'openDriveFolderDialog').focus?.();
 };
 get('driveDisconnect').onclick=disconnect;
 get('driveSaveNow').onclick=()=>backup();
 get('driveRefreshList').onclick=refreshList;
 get('driveRetryFolder').onclick=refreshList;
 get('openDriveFolderDialog').onclick=openFolderChoice;
 get('driveFolderCancel').onclick=closeFolderChoice;
 get('driveFolderSelect').onchange=()=>bindFolder(get('driveFolderSelect').value);
 get('driveFolderLinkForm').onsubmit=event=>{event.preventDefault();return bindFolder(get('driveFolderLink').value);};
 get('driveFolderCreateForm').onsubmit=event=>{event.preventDefault();return bindFolder(get('driveFolderNewName').value.trim(),true);};
 get('driveBackupSelect').onchange=()=>{get('driveRecoveryInput').value='';updateUi();};
 get('driveRestore').onclick=restore;
 get('driveRestoreLocal').onclick=()=>get('backupFile').click();
 window.addEventListener('offline',networkNotice);
 window.addEventListener('online',async()=>{
  networkNotice();
  if(hasToken()&&prefs.folderId)await refreshList();
  await maybeAuto();
 });
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')void maybeAuto();
 });
 status(connectionHint());
 if(prefs.clientId)void loadGoogle().catch(()=>{});
}
function reloadRestoredConfiguration(){
 const oldId=prefs.clientId,oldFolder=prefs.folderId;
 loadPrefs();
 if(oldId!==prefs.clientId||oldFolder!==prefs.folderId)lastBackupFailed=false;
 if(oldId!==prefs.clientId)clearSession();
 else if(oldFolder!==prefs.folderId){
  checkedFolder=null;choice=null;get('driveRecoveryInput').value='';
  renderList(null,'Backup-Ordner muss erneut geprüft werden.');
 }
 get('driveClientId').value=prefs.clientId;
 get('driveAutoMode').value=prefs.mode;
 status(connectionHint());
}
window.FolioDriveBackup={init,checkDue:maybeAuto,reloadRestoredConfiguration,getStatus,connect,saveNow:()=>backup(),
 refreshVaultStatus:async()=>{
  vaultConfigured=await backend.hasPasswordVault();
  if(busy||connecting)updateUi();else status(connectionHint());
 }
};
})();
