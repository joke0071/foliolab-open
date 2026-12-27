import {normalizeWalletIdentifier} from './wallet-identity.js';
import {parseUnambiguousJSON} from './strict-json.js';
import {sourceDigest} from './import-identity.js';
import {recordImportBatch,previewImportBatchUndo} from './import-batch-undo.js';
import {retainsObservations} from './holding-observations.js';
import {validateAllocationPlan} from './allocation-plan.js';
import {refreshSettings} from './refresh-frequency.js';
import {withoutRetiredSettings} from './retired-providers.js';
import {portableWalletHistory} from './wallet-history-state.js';
import {normalizeSavedBookingFilter} from './saved-booking-filter.js';
/**
 * A portable, encrypted FolioLab backup contains all financial data and,
 * strictly opt-in, app preferences + user-supplied API/RPC credentials.
 * OAuth access/refresh tokens, device vault keys and transient runtime state
 * are NEVER part of this format.
 */
import {blankModel,SETUP_DATA_VERSION,backup,safeImport,validateWalletLinks,defaultSettings,assertDataVersion,storedPortfolio,ETF_DATA_VERSION} from './model.js';
import {normalizePositionFX} from './fx-state.js';
import {validateUnpricedUSDTransfers} from './transactions.js';
import {JOURNAL_HISTORY_VERSION} from './journal-migration.js';
export const COMPLETE_BACKUP_KIND='FolioLabCompleteBackup';
export const COMPLETE_BACKUP_VERSION=1;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function plain(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)}
function checkedString(v,label,max=8192){
 if(typeof v!=='string'||v.length>max)throw Error(label+' enthält ungültige oder zu lange Werte.');
 return v;
}
export function portableSettings(input){
 if(!plain(input))throw Error('Backup-Einstellungen haben ein ungültiges Format.');
 input=refreshSettings(input);
 const defaults=defaultSettings(),result={...defaults};
 for(const [key,value] of Object.entries(defaults)){
  if(!own(input,key))continue;
  const candidate=input[key];
  if(key==='allocationPlan'){
   result[key]=validateAllocationPlan(candidate);
   continue;
  }
  if(typeof value==='boolean'){
   if(typeof candidate!=='boolean')throw Error('Einstellung '+key+' muss ein Wahrheitswert sein.');
  }else if(typeof value==='string')checkedString(candidate,'Einstellung '+key);
  else throw Error('Unbekannter Einstellungstyp '+key);
  result[key]=candidate;
 }
 return withoutRetiredSettings(result);
}
export function portableDrivePreferences(input){
 if(!plain(input))throw Error('Drive-Einstellungen sind beschädigt.');
 const id=checkedString(input.clientId??'','OAuth-Client-ID',220).trim();
 if(id&&!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id))throw Error('Backup enthält eine ungültige OAuth-Client-ID.');
 const mode=input.mode??'off';
 if(!['off','start','daily','weekly','monthly'].includes(mode))throw Error('Backup enthält ungültige Backup-Intervalle.');
 const retention=input.retention??3;
 if(!Number.isInteger(retention)||retention<1||retention>30)throw Error('Backup enthält ungültige Backup-Aufbewahrung.');
 // Deliberately omit last run, folder IDs, access tokens and credentials tied
 // to a specific session / Google account. Folder may be reselected manually.
 return {clientId:id,mode,retention};
}
export function createCompleteBackup(data,configuration=null,history=null){
 if(!plain(data)||!Array.isArray(data.positions)||(!Array.isArray(data.snapshots)&&
  (Object.hasOwn(data,'snapshots')||data.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)))throw Error('Ungültige Portfoliodaten.');
 assertDataVersion(data);
 validateUnpricedUSDTransfers(data);
 const copy={kind:COMPLETE_BACKUP_KIND,backupVersion:COMPLETE_BACKUP_VERSION,createdAt:new Date().toISOString(),data:{...storedPortfolio(data),positions:data.positions.map(p=>({...p,...normalizePositionFX(p,{legacy:true})})),settings:{...defaultSettings(),allocationPlan:validateAllocationPlan(data.settings?.allocationPlan)}}};
 if(configuration!==null){
  if(!plain(configuration))throw Error('Backup-Konfiguration ungültig.');
  copy.configuration={
   settings:portableSettings(configuration.settings),
   drive:portableDrivePreferences(configuration.drive),
   ...(own(configuration,'savedBookingFilter')?{savedBookingFilter:normalizeSavedBookingFilter(configuration.savedBookingFilter)}:{})
  };
 }
 if(history!==null)copy.walletHistory=portableWalletHistory(history);
 return copy;
}
export function unpackCompleteBackup(raw){
 if(!plain(raw)||raw.kind!==COMPLETE_BACKUP_KIND||raw.backupVersion!==COMPLETE_BACKUP_VERSION||!plain(raw.data))
  throw Error('Unbekanntes vollständiges Backupformat.');
 if(raw.data.version===ETF_DATA_VERSION||raw.data.importUndo?.before?.version===ETF_DATA_VERSION)
  assertDataVersion(raw.data);
 const configuration=raw.configuration===undefined?null:raw.configuration;
 let validated=null;
 if(configuration!==null){
  if(!plain(configuration))throw Error('Backup-Konfiguration beschädigt.');
  validated={settings:portableSettings(configuration.settings),drive:portableDrivePreferences(configuration.drive),
   ...(own(configuration,'savedBookingFilter')?{savedBookingFilter:normalizeSavedBookingFilter(configuration.savedBookingFilter)}:{})};
 }
 const data={...raw.data,...(raw.data.settings?{settings:withoutRetiredSettings(raw.data.settings)}:{})};
 return {data:raw.walletHistory?{...data,walletHistory:portableWalletHistory(raw.walletHistory)}:data,configuration:validated};
}
/** Local unencrypted JSON exports remain intentionally credential-free. */
export function hasPortableCredentials(config){
 if(!config?.settings)return false;
 return ['alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey',
 'eodhdWorkerAccessToken'].some(k=>Boolean(config.settings[k]))
 || /(?:[?&](?:api[_-]?key|token|secret)=|\/api\/)/i.test(config.settings.solanaRpc||'');
}

// Inactive schema-3 portability. Only the authenticated v2 file path may
// restore these links. Keep both the version and the field name distinct
// from v1's "data", so even a v1 fallback cannot strip the metadata.
export const LINKED_BACKUP_VERSION=2;
function invalidLinked(){
 throw Error('Unvollständiges oder mehrdeutiges Wallet-Backup.');
}

// Local to this format and its source records. JSON.parse checks the grammar
// first. Scan member names before trusting the result (including escaped keys).
// Skip long ciphertext strings without a recursive regexp or a depth limit on
// historical snapshot revisions. Writers always emit JSON.stringify numbers.
export function parseLinkedJSON(text){
 if(typeof text!=='string')invalidLinked();
 const value=JSON.parse(text),stack=[];
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='{'||c==='[')stack.push(c==='{'?new Set():null);
  else if(c==='}'||c===']')stack.pop();
  else if(c==='"'){
   const start=i;
   while(text[++i]!=='"')if(text[i]==='\\')i++;
   let next=i+1;
   while(/\s/.test(text[next]))next++;
   if(text[next]!==':')continue;
   const key=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);
   if(keys.has(key))invalidLinked();
   keys.add(key);
  }else if(c==='-'||c>='0'&&c<='9'){
   const start=i;
   while(i+1<text.length&&/[0-9eE+.-]/.test(text[i+1]))i++;
   const raw=text.slice(start,i+1);
   if(String(Number(raw))!==raw)invalidLinked();
  }
 }
 return value;
}

// Compare the entire JSON state, independent of object member order. A
// normalized, inferred or dropped field would make an exact restore unsafe.
export function equalJSON(source,checked){
 const pending=[[source,checked]];
 while(pending.length){
  const [a,b]=pending.pop();
  if(a===b)continue;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)||
     Object.keys(a).length!==Object.keys(b).length)return false;
  for(const key of Object.keys(a)){
   if(!own(b,key))return false;
   pending.push([a[key],b[key]]);
  }
 }
 return true;
}
function sameJSON(source,checked){
 if(!equalJSON(source,checked))invalidLinked();
}

// Check only actual new connection values. Do not edit legacy wallet or
// bridge evidence. Check keys too, including opaque snapshot revisions.
export function rejectConnectionCopies(value,links,{nested=links.some(l=>l.chain==='erc20'||l.freeNative===true)}={}){
 // Index by prefix to avoid searching the whole portfolio once per link.
 const addresses=new Map(),width=12;
 for(const link of links){
  const address=normalizeWalletIdentifier(link.address,link.chain);
  const prefix=address.slice(0,width);
  if(!addresses.has(prefix))addresses.set(prefix,[]);
  addresses.get(prefix).push(address);
 }
 const pending=[value],seen=nested?new WeakSet():null;
 while(pending.length){
  const item=pending.pop();
  // Before retiring an address, include the embedded JSON strings also
  // inspected by the plaintext projection (including historical ID keys).
  if(nested&&typeof item==='string'){
   const inner=item.startsWith('id:')?item.slice(3):item;
   if(/^\s*[\[{"]/.test(inner)){
    // Embedded text is scanned for copies, never restored as financial
    // data. Its numbers need not have the backup writer's exact spelling.
    try{pending.push(parseUnambiguousJSON(inner,invalidLinked));}
    catch(error){if(!(error instanceof SyntaxError))invalidLinked();}
   }
  }
  if(typeof item==='string'&&item.length>=width){
   const text=item.replace(/0x[0-9a-f]{40}/gi,match=>match.toLowerCase());
   for(let i=0;i<=text.length-width;i++){
    const candidates=addresses.get(text.slice(i,i+width));
    if(candidates?.some(address=>text.startsWith(address,i)))invalidLinked();
   }
  }else if(item&&typeof item==='object'){
   if(seen?.has(item)||own(item,'walletLinks')||own(item,'etfProtected'))invalidLinked();
   seen?.add(item);
   for(const key of Object.keys(item))pending.push(key,item[key]);
  }
 }
}

function checkEconomicData(data,links){
 if(!plain(data)||data.journalHistoryVersion!==JOURNAL_HISTORY_VERSION||
    ![3,4,5,6,7,8,ETF_DATA_VERSION].includes(data.version)||own(data,'importUndo'))invalidLinked();
 // Check original IDs before a legacy constructor can mint missing ones.
 for(const rows of [data.providers,data.accounts,data.positions]){
  if(!Array.isArray(rows)||rows.some(row=>typeof row?.id!=='string'||!row.id.trim()||row.id!==row.id.trim()))invalidLinked();
 }
 validateWalletLinks(data,links);
 rejectConnectionCopies(data,links);
 const model=safeImport(data);
 validateWalletLinks(model,links);
 sameJSON(data,JSON.parse(backup(model,{includeHistory:true})));
 return model;
}

// Consistency only, not authentication. The same portable JSON feeds the
// import transaction and encrypted backup. Preserve array order and all
// financial fields, including the underlying version. Only the independently
// checked ETF plan and its protection wrapper can be rebased on retained Undo.
function financialState(data){
 if(data.version===ETF_DATA_VERSION){
  const {etfBaseVersion,etfPlan,...base}=data;
  return {...base,version:etfBaseVersion};
 }
 return data;
}
export function linkedFinancialDigest(data,operation,tracked,initialSetup=false){
 const input=[1,operation,tracked,financialState(data)];
 // Preserve the exact digest input of ordinary imports, including old v2 backups.
 if(initialSetup)input.push({initialSetup:true});
 return sourceDigest(JSON.stringify(input,(_,value)=>
  plain(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value));
}

// Only the first dated holding capture can have a genuinely empty predecessor.
// Compare the complete canonical state, including optional history/source fields.
// ETF protection is independently checked and may have been rebased since capture.
export function initialSetupTransition(before,after,operation){
 if(operation.kind!=='import'||operation.count!==0||Object.keys(operation).length!==4||
    !Number.isSafeInteger(operation.createdAt)||operation.createdAt<=0)return false;
 const empty=JSON.parse(backup(blankModel(),{includeHistory:true}));
 if(!equalJSON(financialState(before),empty)||!equalJSON(before.etfPlan,after.etfPlan))return false;
 const {providers,accounts,positions,assets,openingPositions}=after;
 if(!positions.length||positions.length!==openingPositions.length||
    !openingPositions.every(row=>row.setupObservation===true))return false;
 const opened=new Map(openingPositions.map(row=>[row.positionId,row.quantityExact]));
 const owners=new Set(positions.map(p=>p.providerId)),used=new Set(positions.map(p=>p.accountId));
 return providers.every(p=>owners.has(p.id))&&accounts.every(a=>used.has(a.id))&&
  positions.every(p=>!p.wallet&&!p.archived&&p.managementSource==='transactions'&&opened.get(p.id)===p.quantityExact)&&
  equalJSON(financialState(after),{...empty,version:SETUP_DATA_VERSION,setupBaseVersion:empty.version,
   providers,accounts,positions,assets,openingPositions});
}

export function checkImportProof({proof,operation,before},after){
 if(!plain(proof))throw Error('Fehlender Konsistenznachweis der aktiven Import-Rücknahme. Wallet-Backup nicht möglich.');
 const initial=own(proof,'initialSetup');
 if(!plain(before)||before.walletHistory?.pending?.length||after.walletHistory?.pending?.length||
    Object.keys(proof).length!==(initial?8:7)||proof.version!==1||typeof proof.tracked!=='boolean'||
    !Number.isSafeInteger(operation.count)||operation.count<0||operation.kind!=='import'||
    proof.id!==operation.id||proof.kind!==operation.kind||proof.count!==operation.count||
    proof.beforeDigest!==linkedFinancialDigest(before,operation,proof.tracked,initial)||
    proof.afterDigest!==linkedFinancialDigest(after,operation,proof.tracked,initial))invalidLinked();
 // The shape can disprove a claimed setup, never establish consent on its own.
 if(initial&&(proof.initialSetup!==true||proof.tracked||!initialSetupTransition(before,after,operation)))invalidLinked();
 return initial;
}

function importContent({version,csvSourceState,...model}){
 // Recording an empty batch alone must not manufacture an Undo.
 const {batches,...sources}=csvSourceState??{version:1,bindings:[],links:[]};
 return {...model,csvSourceState:sources};
}

// Validate only the active import. Older batches may already be non-reversible.
// The writer timestamps the batch before it creates the Undo operation.
function checkLinkedImport(before,after,operation,tracked){
 const prior=before.csvSourceState?.batches??[],current=after.csvSourceState?.batches??[];
 if(prior.some(batch=>batch.id===operation.id)||equalJSON(importContent(before),importContent(after)))invalidLinked();
 if(!tracked){
  // W07 and untracked imports do not append a batch.
  if(operation.count!==after.bookings.length-before.bookings.length)invalidLinked();
  sameJSON(before.csvSourceState?.batches,after.csvSourceState?.batches);
  return;
 }
 const batch=current.at(-1);
 if(current.length!==prior.length+1||batch.id!==operation.id||batch.count!==operation.count||
    batch.at>operation.createdAt)invalidLinked();
 if(operation.bookingId!==undefined&&(!after.bookings.some(b=>b.id===operation.bookingId)||
    before.bookings.some(b=>b.id===operation.bookingId)))invalidLinked();
 // recordImportBatch assigns version and csvSourceState on its draft only.
 const replay=recordImportBatch(before,{...after},{id:operation.id,createdAt:batch.at});
 sameJSON(current,replay.csvSourceState.batches);
 // A valid blocked batch still supports full Undo. Where selective Undo is
 // available, both paths must agree on pre-existing balances and FIFO costs.
 const {draft}=previewImportBatchUndo(after,operation.id);
 if(!draft)return;
 const positions=new Map(draft.positions.map(p=>[p.id,p]));
 for(const p of before.positions){
  const restored=positions.get(p.id);
  if(!restored||restored.quantityExact!==p.quantityExact||restored.costBasisExact!==p.costBasisExact||
     restored.realizedPnLExact!==p.realizedPnLExact)invalidLinked();
 }
}

export function validateLinkedEvidence(payload){
 if(!plain(payload))invalidLinked();
 const {kind,backupVersion,createdAt,portfolio,walletLinks,linkCount,configuration,importUndo}=payload;
 const allowed=['kind','backupVersion','createdAt','portfolio','walletLinks','linkCount','walletLinksEmpty','configuration','importUndo'];
 if(Object.keys(payload).some(k=>!allowed.includes(k))||
    kind!==COMPLETE_BACKUP_KIND||backupVersion!==LINKED_BACKUP_VERSION||
    typeof createdAt!=='string'||!Number.isFinite(Date.parse(createdAt))||new Date(createdAt).toISOString()!==createdAt||
    !Array.isArray(walletLinks)||walletLinks.length>5000||walletLinks.length!==linkCount)invalidLinked();
 // This tag distinguishes the protected empty format. It cannot attest to past links.
 if(linkCount===0){
  if(!own(payload,'walletLinksEmpty')||payload.walletLinksEmpty!==true)invalidLinked();
 }else if(own(payload,'walletLinksEmpty'))invalidLinked();
 const initial=validateLinkedPortfolio(portfolio,walletLinks,importUndo);
 if(configuration!==undefined){
  const {settings,drive,savedBookingFilter}=configuration;
  sameJSON(configuration,{settings:portableSettings(settings),drive:portableDrivePreferences(drive),
   ...(own(configuration,'savedBookingFilter')?{savedBookingFilter:normalizeSavedBookingFilter(savedBookingFilter)}:{})});
 }
 return initial;
}

// The two export paths check the very same financial evidence.
export function validateLinkedPortfolio(portfolio,walletLinks,importUndo){
 const afterModel=checkEconomicData(portfolio,walletLinks);
 if(importUndo!==undefined){
  if(!plain(importUndo)||Object.keys(importUndo).some(key=>!['version','operation','before','proof'].includes(key))||
     importUndo.version!==1||!plain(importUndo.operation)||Object.keys(importUndo.operation).some(key=>
      !['kind','id','createdAt','count','immediate','bookingId'].includes(key)))invalidLinked();
  const initial=checkImportProof(importUndo,portfolio);
  const beforeModel=checkEconomicData(importUndo.before,initial?[]:walletLinks);
  if(initial)rejectConnectionCopies(importUndo.before,walletLinks);
  const {before,operation}=importUndo;
  rejectConnectionCopies(operation,walletLinks);
  // W07 itself is an import with zero bookings and can append evidence.
  // A booking import cannot rewrite, remove or manufacture observations.
  if(!retainsObservations(before,portfolio))invalidLinked();
  if(operation.count!==0||portfolio.bookings.length!==before.bookings.length)
   sameJSON(portfolio.holdingObservations,before.holdingObservations);
  checkLinkedImport(beforeModel,afterModel,operation,importUndo.proof.tracked);
  return initial;
 }
}
