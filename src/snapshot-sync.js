import {assertDriveBackupTextSize,DRIVE_BACKUP_FILE_CHARS} from './backup-limits.js';
import {isPasswordBackup} from './backup-vault.js';
import {retainsObservations} from './holding-observations.js';

class UncertainUpload extends Error {constructor(){super('Upload-Ergebnis unklar. Erneut lesen.');}}
const conflict=()=>Error('Cloud-Stand geändert. Neu vergleichen und erneut entscheiden.');
const object='foliolab-snapshot-v1.json';
const SYNC_ROLLBACK_KEY='sync-rollback';
const generation=value=>{
 if(typeof value!=='string'||!/^[1-9]\d{0,19}$/.test(value))throw Error('Ungültige Cloud-Revision.');
 return value;
};

// Only transmit the exact v2 envelope produced by the local vault. A restored
// vault can retain metadata outside the authenticated ciphertext.
function assertUploadEnvelope(text){
 const value=JSON.parse(text);
 const fixed=(s,n)=>{
  if(typeof s!=='string'||s.length!==4*Math.ceil(n/3))return false;
  try{const raw=atob(s);return raw.length===n&&btoa(raw)===s;}catch{return false;}
 };
 const {keyId,wrap,iv,data,createdAt}=value??{};
 if(!isPasswordBackup(value)||!fixed(keyId,16)||!fixed(wrap?.salt,16)||
    !fixed(wrap.iv,12)||!fixed(wrap.data,48)||!fixed(iv,12)||
    typeof data!=='string'||data.length<24||data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||
    typeof createdAt!=='string'||!Number.isFinite(Date.parse(createdAt))||new Date(createdAt).toISOString()!==createdAt||
    Object.keys(value).length!==6||Object.keys(wrap).length!==3||JSON.stringify(value)!==text)
  throw Error('Verschlüsselte Sicherung im lokalen V2-Format erforderlich.');
}

// The review build supplies an isolated session. No Drive token, proxy or stored OAuth credentials.
export function cloudObject({bucket,authorize,request}){
 if(typeof bucket!=='string'||!/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))throw Error('Ungültiger Speicher.');
 const path='/storage/v1/b/'+bucket+'/o';
 async function send(url,body){
  const token=await authorize();
  if(typeof token!=='string'||!token||/\s/.test(token))throw Error('Keine aktive Sitzung.');
  const headers={Authorization:'Bearer '+token};
  if(body!==undefined)headers['Content-Type']='application/octet-stream';
  let response;
  try{
   response=await request('https://storage.googleapis.com'+url,{method:body===undefined?'GET':'POST',
    body,headers,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(30000)});
  }catch{if(body!==undefined)throw new UncertainUpload();throw Error('Verbindung unterbrochen. Stand erneut lesen.');}
  if(response.status===412)throw conflict();
  if(response.status===401||response.status===403)throw Error('Cloud-Zugriff verweigert.');
  if(body!==undefined&&response.status>=500)throw new UncertainUpload();
  if(response.status!==200&&!(response.status===404&&url.endsWith('?fields=generation')))
   throw Error('Cloud-Antwort unklar. Stand erneut lesen.');
  return response;
 }
 async function current(){
  const response=await send(path+'/'+object+'?fields=generation');
  return response.status===404?'0':generation((await response.json()).generation);
 }
 return {
  bucket,current,
  async read(){
   const revision=await current();
   if(revision==='0')return {revision,text:null};
   const response=await send(path+'/'+object+'?alt=media&ifGenerationMatch='+revision);
   // Keep a leading BOM visible for the byte-exact upload readback.
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
   let text='',bytes=0;
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.length;
    if(bytes>DRIVE_BACKUP_FILE_CHARS){await reader.cancel();throw Error('Cloud-Sicherung zu groß.');}
    text+=decoder.decode(value,{stream:true});
   }
   if(await current()!==revision)throw conflict();
   return {revision,text:text+decoder.decode()};
  },
  async write(base,text){
   if(base!=='0')generation(base);
   assertDriveBackupTextSize(text);
   if(new TextEncoder().encode(text).length>DRIVE_BACKUP_FILE_CHARS)throw Error("Cloud-Sicherung zu groß.");
   assertUploadEnvelope(text);
   const response=await send('/upload'+path+'?uploadType=media&name='+object+'&ifGenerationMatch='+base,text);
   let revision;
   try{revision=generation((await response.json()).generation);}catch{throw new UncertainUpload();}
   if(revision===base)throw conflict();
   return revision;
  }
 };
}

// Serialize rotation across tabs. The caller must await transaction completion before applying.
export function recoveryCopies(db,append){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('records',append?'readwrite':'readonly',{durability:'strict'});
  const store=tx.objectStore('records'),read=store.get(SYNC_ROLLBACK_KEY);
  let copies;
  tx.onabort=()=>reject(Error('Lokale Rückfallsicherung fehlgeschlagen. Übernahme abgebrochen.'));
  tx.oncomplete=()=>resolve(copies);
  read.onsuccess=()=>{
   copies=read.result??[];
   if(!Array.isArray(copies)||copies.some(c=>typeof c.text!=='string'))return tx.abort();
   if(append){
    copies=[append,...copies].slice(0,3);
    store.put(copies,SYNC_ROLLBACK_KEY);
   }
  };
 });
}

function replacementConflict(target,source,side,undoConflict){
 const lost=[];
 if(!retainsObservations(target,source))lost.push('Bestandsnachweisen');
 if(undoConflict)lost.push('Rücknahme');
 return lost.length?'Konflikt beim Ersetzen '+side+'. Möglicher Verlust von '+lost.join(' und ')+'.':null;
}

export async function compareSnapshots({cloud,local,password}){
 const guard=await local.backupGuard();
 const scope='gcs:'+cloud.bucket+'/'+object;
 const {revision:expectedRevision,accepted,hasActiveUndo}=await local.base(scope);
 const previous=accepted?.generation??null;
 const data=await local.snapshotData();
 const payload=local.buildCompleteBackup(data,null);
 payload.syncBucket=cloud.bucket;
 const text=await local.encryptPasswordBackup(JSON.stringify(payload));
 assertDriveBackupTextSize(text);
 async function inspect(bytes){
  const envelope=JSON.parse(bytes);
  if(!isPasswordBackup(envelope))throw Error('Unbekanntes Sicherungsformat.');
  const raw=JSON.parse(await local.decryptPasswordBackup(envelope,password));
  if(raw.syncBucket!==cloud.bucket)throw Error("Sicherung gehört nicht zu diesem Speicher.");
  const unpacked=local.unpackCompleteBackup(raw);
  if(unpacked.configuration)throw Error('Geräteeinstellungen dürfen nicht synchronisiert werden.');
  return {data:local.validateData(unpacked.data,{}),createdAt:raw.createdAt};
 }
 // Check recoverability with this password even on the first upload.
 const current=(await inspect(text)).data;
 const {revision,text:remote}=await cloud.read();
 const incoming=remote===null?null:await inspect(remote);
 await guard();
 if(!incoming&&previous)throw Error('Bekannter Cloud-Stand fehlt. Zugriff und Speicher prüfen.');
 // A portable receipt cannot reconstruct the local undo stack. Never clear it.
 const takeConflict=incoming&&replacementConflict(current,incoming.data,'des lokalen Stands',hasActiveUndo||current.importUndo);
 // A different before-image is a conflict even when operation IDs match.
 const uploadConflict=incoming&&replacementConflict(incoming.data,current,'des Cloud-Stands',
  incoming.data.importUndo&&JSON.stringify(incoming.data.importUndo)!==JSON.stringify(current.importUndo));
 const upload=!incoming?'create':previous===revision?'save':
  accepted&&accepted.revision!==expectedRevision?'replace':null;
 const change={scope,previous,expectedRevision};
 let used=false;
 return {
  revision,upload:uploadConflict?null:upload,previous,localCount:data.positions.length,remoteCount:incoming?.data.positions.length,
  conflicts:{take:takeConflict,upload:uploadConflict},
  createdAt:incoming?.createdAt,
  async decide(action){
   if(used)throw Error('Bitte erneut vergleichen.');
   used=true;
   if(action==='take'&&incoming){
    if(takeConflict)throw Error(takeConflict);
    await guard();
    if(await cloud.current()!==revision)throw conflict();
    const proof=await local.retain({text,revision:expectedRevision,at:new Date().toISOString()});
    if(await cloud.current()!==revision)throw conflict();
    await guard();
    return local.apply(incoming.data,{...change,generation:revision,recovery:text,proof});
   }
   if(!upload||action!==upload)throw Error('Auswahl passt nicht zur Cloud-Revision.');
   if(uploadConflict)throw Error(uploadConflict);
   await guard();
   let written;
   try{written=await cloud.write(revision,text);}
   catch(error){
    // Never resend an uncertain POST. A fresh encrypted envelope has a random nonce.
    if(!(error instanceof UncertainUpload))throw error;
   }
   const confirmed=await cloud.read();
   if(confirmed.revision===revision||(written&&confirmed.revision!==written)||confirmed.text!==text)throw conflict();
   await guard();
   await local.base(scope,{...change,generation:confirmed.revision});
   return confirmed.revision;
  }
 };
}

// No enrollment or network in the release build. Only the isolated browser fixture binds a session.
export const reviewSession=null;
