import {normalizeWalletIdentifier} from './wallet-identity.js';
import {assertLocalBackupFileSize} from './backup-limits.js';
import {encryptWithBackupPassword,decryptPasswordBackup} from './backup-vault.js';
import {COMPLETE_BACKUP_KIND,LINKED_BACKUP_VERSION,validateLinkedEvidence,initialSetupTransition,checkImportProof,equalJSON,rejectConnectionCopies,linkedFinancialDigest,parseLinkedJSON,portableDrivePreferences} from './complete-backup.js';
import {normalizeSavedBookingFilter} from './saved-booking-filter.js';
import {portableWalletHistory} from './wallet-history-state.js';
import {retainsObservations} from './holding-observations.js';
import {previewImportBatchUndo,recordImportBatch} from './import-batch-undo.js';
import {prepareLinkedPortfolioRemoval,preparePortfolioRemoval} from './portfolio-removal.js';
import {assertFlatexSettlementOwnershipTransition,sourceDigest} from './import-identity.js';
import {validateAllocationPlan} from './allocation-plan.js';
import {refreshSettings} from './refresh-frequency.js';
import {withoutRetiredSettings,retiredSettingsPresent} from './retired-providers.js';
import {validateWalletLinks, ETF_DATA_VERSION, OBSERVATION_DATA_VERSION, checkedETFPlan, blankModel, backup, safeImport, migratePortfolio, storedPortfolioError, STORE_KEY,defaultSettings} from './model.js';

// Transactional canonical portfolio storage; legacy staging remains explicit.
export const PORTFOLIO_DB = 'foliolab-open-portfolio';
export const PORTFOLIO_DB_VERSION = 1;
export const MODE_KEY='foliolab-open-storage-mode';
export const MODE_VALUE='idb-v1';
export const REVERT_INTENT_KEY='foliolab-open-idb-revert-intent';
const STORE = 'records';
const KEY = 'portfolio';
const ETHEREUM_CHECKPOINT_KEY = 'ethereum-scanner-checkpoint';
const HISTORY_RECOVERY_KEY = 'journal-history-original';
const BOOKING_UNDO_PREFIX = 'booking-undo/';
const MAX_BOOKING_UNDOS = 3;
const BOOKING_UNDO_AGE = 24 * 60 * 60 * 1000;
const BOOKING_OPERATIONS = new Set(['import', 'edit', 'delete', 'import-reversal']);

function validBookingOperation(operation) {
  return BOOKING_OPERATIONS.has(operation?.kind) && !Object.hasOwn(operation,'walletLinks') &&
    typeof operation.id === 'string' && /^[a-z0-9-]{1,80}$/i.test(operation.id) &&
    (operation.count === undefined || Number.isSafeInteger(operation.count) && operation.count >= 0) &&
    (operation.immediate === undefined || typeof operation.immediate === 'boolean') &&
    (operation.target === undefined || operation.kind==='delete' && ['account','position','booking'].includes(operation.target)) &&
    (operation.removalKey === undefined || Boolean(operation.target) && /^[a-f0-9]{64}$/.test(operation.removalKey)) &&
    (operation.bookingId === undefined ||
      (typeof operation.bookingId === 'string' && operation.bookingId.length <= 300));
}

function bookingUndoKey(id) {
  return BOOKING_UNDO_PREFIX + id;
}

function clearBookingSnapshots(store) {
  store.delete(IDBKeyRange.bound(BOOKING_UNDO_PREFIX, BOOKING_UNDO_PREFIX + '\uffff'));
}

function bookingUndoEntries(record) {
  const index = record?.bookingUndo;
  if (!index || index.revision !== record.revision || !Array.isArray(index.entries) ||
      index.entries.length > MAX_BOOKING_UNDOS ||
      !index.entries.every(entry => validBookingOperation(entry) && Number.isFinite(entry.createdAt)) ||
      new Set(index.entries.map(entry => entry.id)).size !== index.entries.length) {
    return [];
  }
  return index.entries;
}

function recentBookingEntries(entries, now) {
  return entries.slice(entries.findLastIndex(entry => now - entry.createdAt >= BOOKING_UNDO_AGE) + 1);
}

export function activeBookingUndo(record, now = Date.now()) {
  return recentBookingEntries(bookingUndoEntries(record), now).at(-1) ?? null;
}

function prepareImportedUndo(value, {migrate = true} = {}) {
  if (value === undefined) return null;
  const operation = value?.operation;
  if (value?.version !== 1 || operation?.kind !== 'import' || !validBookingOperation(operation) ||
      !Number.isSafeInteger(operation.createdAt) || operation.createdAt <= 0 ||
      operation.target !== undefined || operation.removalKey !== undefined) {
    throw Error('Ungültige Import-Rücknahme im Backup.');
  }
  const {id, kind, createdAt, count, immediate, bookingId} = operation;
  if(value.before?.importUndo!==undefined)throw Error('Verschachtelte Import-Rücknahme ist ungültig.');
  const before = safeImport(value.before, {migrate});
  return {
    operation:{id, kind, createdAt,
      ...(count===undefined?{}:{count}),
      ...(immediate===undefined?{}:{immediate}),
      ...(bookingId===undefined?{}:{bookingId}),
    },
    snapshot:{id, raw:backup(before,{includeHistory:true}), csvImport:null},
  };
}

export function validateBackupImportUndo(value) {
  prepareImportedUndo(value);
}

function attachImportedUndo(store, record, undo) {
  if (!undo) return;
  const now = Date.now();
  const {operation, snapshot} = undo;
  if (now - operation.createdAt >= BOOKING_UNDO_AGE) return;
  store.put(snapshot, bookingUndoKey(operation.id));
  record.bookingUndo = {revision:record.revision, entries:[{
    ...operation, createdAt:Math.min(operation.createdAt,now),
  }]};
}

export function openPortfolioDB(factory = globalThis.indexedDB) {
  if (!factory) return Promise.reject(new Error('IndexedDB ist in diesem Browser nicht verfügbar.'));
  return new Promise((resolve, reject) => {
    const request = factory.open(PORTFOLIO_DB, PORTFOLIO_DB_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Die Speicheraktualisierung wird durch einen anderen offenen Tab blockiert. Bitte andere FolioLab-Tabs schließen.'));
    };
    request.onerror = () => reject(request.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
  });
}

function portableSettings(settings) {
 if(settings===undefined)return undefined; // old staged records remain readable
 if(settings===null)return null; // deletion tombstone
 const defaults=defaultSettings();
 if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('Ungültige Portfoliokonfiguration.');
 settings=refreshSettings(settings);
 const values={};
 for(const [key,reference] of Object.entries(defaults)){
  const value=Object.hasOwn(settings,key)?settings[key]:reference;
  if(key==='allocationPlan'){
   values[key]=validateAllocationPlan(value);
   continue;
  }
  if(typeof value!==typeof reference|| (typeof value==='string'&&value.length>4096))
   throw Error('Ungültige Einstellung: '+key);
  values[key]=value;
 }
 return withoutRetiredSettings(values);
}

function portablePortfolio(raw) {
  if (typeof raw !== 'string') throw new TypeError('Ein Portfolio muss als JSON-Text vorliegen.');
  // Validation happens before opening a readwrite transaction. Never transfer
  // locally configured API credentials or user-specific private RPC endpoints.
  return backup(safeImport(JSON.parse(raw)),{includeHistory:true});
}

// Restore only the rows and metadata changed by a linked removal. Ordinals keep
// journal and source order stable across consecutive undos and offline reloads.
const removalRows={accounts:'id',positions:'id',bookings:'id',journalEntries:'id',openingPositions:'positionId',
 externalCashFlows:'id',snapshots:'id',csvTemplates:'id',bindings:'key',links:'key',deleted:null,archivedIds:null};
const removalMaps=new Set(['priceHistories','csvSourceState','bookingPresentation']);
function removalInverse(before,after){
 const edits=[];
 for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
  if(key==='assets'||JSON.stringify(before[key])===JSON.stringify(after[key]))continue;
  if(removalMaps.has(key)&&before[key]&&after[key]){
   edits.push({key,fields:removalInverse(before[key],after[key])});
  }else if(Object.hasOwn(removalRows,key)&&Array.isArray(before[key])&&Array.isArray(after[key])){
   const field=removalRows[key],id=row=>field===null?row:row[field];
   const previous=new Map(before[key].map(row=>[id(row),row]));
   const next=new Map(after[key].map(row=>[id(row),row]));
   const rows=before[key].flatMap((row,index)=>JSON.stringify(row)===JSON.stringify(next.get(id(row)))?[]:[{row,index}]);
   const replaced=new Set(rows.map(({row})=>id(row)));
   const added=after[key].filter(row=>!previous.has(id(row))).map(id);
   const order=before[key].filter(row=>!replaced.has(id(row))).map(id);
   const retained=after[key].filter(row=>previous.has(id(row))&&!replaced.has(id(row))).map(id);
   edits.push({key,rows,added,...(order.some((id,index)=>id!==retained[index])?{order}:{})});
  }else edits.push({key,value:before[key]});
 }
 return edits;
}

function applyRemovalInverse(target,edits){
 for(const {key,fields,rows,added,order,value} of edits){
  if(fields){applyRemovalInverse(target[key],fields);continue;}
  if(rows){
   const field=removalRows[key],id=row=>field===null?row:row[field];
   const replaced=new Set([...added,...rows.map(({row})=>id(row))]);
   const remaining=target[key].filter(row=>!replaced.has(id(row)));
   const byId=order&&new Map(remaining.map(row=>[id(row),row]));
   const kept=order?order.map(key=>byId.get(key)):remaining;
   const original=new Map(rows.map(({row,index})=>[index,row]));
   let next=0;
   target[key]=Array.from({length:rows.length+kept.length},(_,index)=>original.get(index)??kept[next++]);
  }else if(value===undefined)delete target[key];
  else Object.defineProperty(target,key,{value,enumerable:true,configurable:true,writable:true});
 }
}

function linkedRemovalReceipt(before,after){
 return {expected:sourceDigest(after),inverse:removalInverse(JSON.parse(before),JSON.parse(after))};
}

function undoLinkedRemoval(raw,receipt){
 if(receipt.expected!==sourceDigest(raw))throw Error('Die gespeicherte Rücknahme passt nicht zum aktuellen Journal.');
 const model=JSON.parse(raw);
 applyRemovalInverse(model,receipt.inverse);
 return portablePortfolio(JSON.stringify(model));
}

// Keep the app revision numeric. On disk, both the record schema and the
// revision shape reject older writers, even through their recovery paths.
export function hasETFProtection(record){
 return record?.schemaVersion===2||record?.schemaVersion===3&&record.etfProtected===true;
}
function decodeRecord(record){
 if(!record)return record;
 const linked=record.schemaVersion===3;
 if(!linked&&(Object.hasOwn(record,'walletLinks')||Object.hasOwn(record,'etfProtected')))
  throw Error('Ungültige geschützte Speicherrevision.');
 if(!linked&&record.schemaVersion!==2)return record;
 const revision=record.revision;
 if(!Number.isSafeInteger(revision?.sequence)||revision.sequence<1||Object.keys(revision).length!==(linked?2:1)||
    linked&&(!(record.walletLinks instanceof Map)||record.walletLinks.size!==revision.linkCount||
      typeof record.etfProtected!=='boolean'||record.deleted&&revision.linkCount!==0))
  throw Error('Ungültige geschützte Speicherrevision.');
 if(!linked)return {...record,revision:revision.sequence};
 const walletLinks=[];
 for(const [id,link] of record.walletLinks){
  if(link?.positionId!==id)throw Error('Ungültige geschützte Speicherrevision.');
  walletLinks.push(link);
 }
 return {...record,revision:revision.sequence,walletLinks};
}
function assertProtection(record,data){
 if((data.version===ETF_DATA_VERSION)!==hasETFProtection(record))
  throw Error('ETF-Daten und Speicherrevision widersprechen sich.');
 if(record.schemaVersion===3){
  if(data.journalHistoryVersion!==1||![3,4,5,6,7,8,ETF_DATA_VERSION].includes(data.version))
   throw Error('Ungültige Datenversion für Wallet-Verknüpfungen.');
  validateWalletLinks(data,record.walletLinks);
 }
}
// W07 can keep the same data version even when the dated setup boundary
// disappears. Compare the linked opening itself, independently of row order.
function assertLinkedSetup(before,after,links,confirmedRestore=false){
 if(!links?.length)return;
 // safeImport already checks uniqueness, source and empty cost fields.
 const ids=new Set(links.map(link=>link.positionId));
 const next=new Map(after.openingPositions.map(row=>[row.positionId,row]));
 for(const row of before.openingPositions){
  if(!row.setupObservation||!ids.has(row.positionId))continue;
  const candidate=next.get(row.positionId);
  if(candidate?.setupObservation!==true||(!confirmedRestore&&
     (candidate.asOf!==row.asOf||candidate.quantityExact!==row.quantityExact)))
   throw Error('Einrichtungsnachweis der verknüpften Position fehlt oder wurde geändert.');
 }
}
function putRecord(store,record){
 if(!Number.isSafeInteger(record.revision)||record.revision<1)
  throw Error('Ungültige Speicherrevision.');
 if(record.raw!==null)assertProtection(record,JSON.parse(record.raw));
 const revision=record.schemaVersion===1?record.revision:{sequence:record.revision,
  ...(record.schemaVersion===3?{linkCount:record.walletLinks.length}:{})};
 // IndexedDB preserves Map entries. SW664's unverified recovery download
 // uses JSON.stringify directly, which must not expose connection details.
 // This is a serialization boundary, not encryption of the local store.
 const metadata=record.schemaVersion===3?{walletLinks:new Map(record.walletLinks.map(link=>[link.positionId,link]))}:{};
 store.put({...record,revision,...metadata},KEY);
}
function samePlan(before,after){
 if(JSON.stringify(before?.etfPlan)!==JSON.stringify(after?.etfPlan))
  throw Error('ETF-Plan nur ausdrücklich ändern oder wiederherstellen.');
}
// A confirmed replacement with older data is only possible after explicit
// plan removal. Preserve protection for the replacement and its pre-state.
function keepProtection(raw){
 const model=safeImport(JSON.parse(raw));
 if(Object.hasOwn(model,'etfPlans'))throw Error('Unerwarteter geschützter Vorzustand.');
 model.etfPlans=new Map();
 return backup(model,{includeHistory:true});
}
function checkUndo(data,undo){
 if(!undo)return;
 samePlan(data,JSON.parse(undo.snapshot.raw));
}

function assertRecord(record,parse=JSON.parse) {
  if (record == null) return;
  if (![1,2,3].includes(record.schemaVersion) || !Number.isSafeInteger(record.revision) || record.revision < 1 ||
      (record.raw !== null && typeof record.raw !== 'string') ||
      typeof record.deleted !== 'boolean' || record.deleted !== (record.raw === null) ||
      (record.schemaVersion!==1&&!record.deleted&&!record.settings)||
      (record.settings!==undefined && record.settings!==null && (typeof record.settings!=='object'||Array.isArray(record.settings)))) {
    throw new Error('Unbekannte oder beschädigte Speicherrevision. Keine Änderungen vorgenommen.');
  }
  // A structurally plausible but invalid portfolio must not be silently
  // accepted or overwritten. Preserve its original IndexedDB bytes.
  if(record.settings!==undefined&&record.settings!==null)portableSettings(record.settings);
  if(record.raw !== null){
    let data;
    try{
      data=parse(record.raw);
      assertProtection(record,data);
      migratePortfolio(data);
      return data;
    }
    catch{
      throw storedPortfolioError(data,Error('Gespeicherte Portfolio-Daten sind beschädigt. Keine Änderungen vorgenommen.'));
    }
  }
}

// Check every active predecessor against its immediate successor, including
// deltas. Only a proven initial capture may terminate the chain without links.
function checkUndoChain(store,current,target,data,fail,done,parse,editedLinks){
 const entries=bookingUndoEntries(current);
 if(current.bookingUndo&&!entries.length)throw Error('Ungültige Rücknahme vor Wallet-Verknüpfung.');
 const active=recentBookingEntries(entries,Date.now());
 let latest;
 function check(index,raw,successor){
  if(index<0)return done(latest);
  const operation=active[index],read=store.get(bookingUndoKey(operation.id));
  read.onsuccess=()=>{try{
   const snapshot=read.result;
   if(snapshot?.id!==operation.id||Boolean(snapshot.linked)===(typeof snapshot.raw==='string'))
    throw Error('Die gespeicherte Rücknahme ist unvollständig.');
   const previous=snapshot.linked?undoLinkedRemoval(raw,snapshot.linked):snapshot.raw;
   const before=parse(previous);
   safeImport(before);
   samePlan(data,before);
   // This local marker is never imported from ordinary JSON. A missing
   // proof cannot turn a marked capture back into an ordinary import.
   const initial=snapshot.initialSetup===true;
   if(Object.hasOwn(snapshot,'initialSetup')&&!initial)throw Error('Ungültiger Einrichtungsnachweis.');
   if(initial||Object.hasOwn(snapshot,'proof')){
    const proven=checkImportProof({proof:snapshot.proof,operation,before:linkedEconomicData(previous)},linkedEconomicData(raw));
    if(snapshot.linked||initial!==proven||(!initial&&current.schemaVersion!==3)||
       initial&&(index!==0||snapshot.csvImport!==null||operation.createdAt>Date.now()))
     throw Error('Widersprüchlicher Konsistenznachweis der Import-Rücknahme.');
   }
   if(operation.kind==='import'&&(typeof snapshot.raw!=='string'||
      Object.keys(snapshot).some(k=>!['raw','id','csvImport','proof','initialSetup'].includes(k))))
    throw Error('Mehrdeutige Import-Rücknahme.');
   if(editedLinks){
    // Removing a link must not hide an invalid predecessor or leave its
    // address in a snapshot after it disappears from the export filter.
    if(!initial){
     assertProtection(current,before);
     assertLinkedSetup(successor,before,current.walletLinks);
    }
    rejectConnectionCopies([operation,before],editedLinks,{nested:true});
   }
   if(initial&&target.walletLinks?.length)rejectConnectionCopies([operation,before,successor],target.walletLinks);
   const predecessor=initial&&target.schemaVersion===3?{...target,walletLinks:[]}:target;
   assertProtection(predecessor,before);
   assertLinkedSetup(successor,before,predecessor.walletLinks);
   if(!latest)latest={operation,snapshot,initial,before,previous};
   check(index-1,previous,before);
  }catch(error){fail(error);}};
 }
 check(active.length-1,current.raw,data);
}

function walletChangeTarget(current,data,{action,link,expectedLink,expectedRevision}){
 if(!current.settings||current.revision!==expectedRevision)
  throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte neu laden.');
 const walletLinks=[...(current.walletLinks??[])];
 if(action==='add')walletLinks.push(link);
 else{
  const index=walletLinks.findIndex(item=>item.positionId===expectedLink.positionId);
  const old=walletLinks[index];
  if(!old||!equalJSON(old,expectedLink))
   throw Error('Bisherige Wallet-Verknüpfung stimmt nicht überein. Bitte erneut prüfen.');
  if(action==='disconnect')walletLinks.splice(index,1);
  else{
   if(['positionId','providerId','accountId','network','instrument','coinId'].some(k=>old[k]!==link[k]))
    throw Error('Das Ziel der Wallet-Verknüpfung darf sich nicht ändern.');
   if(equalJSON(old,link)||['evm','erc20'].includes(old.chain)&&typeof link.address==='string'&&
      normalizeWalletIdentifier(old.address,old.chain)===normalizeWalletIdentifier(link.address,old.chain))
    throw Error('Wallet-Verknüpfung ist unverändert.');
   walletLinks[index]=link;
  }
 }
 const target={...current,schemaVersion:3,etfProtected:hasETFProtection(current),walletLinks};
 assertProtection(target,data);
 return target;
}

function withWritableRecord(store,fail,apply,{change,undo=false,parse=JSON.parse}={}){
 const request=store.get(KEY);
 request.onsuccess=()=>{try{
  const current=decodeRecord(request.result)??null;
  const data=assertRecord(current,parse);
  if(!data||(!change&&!undo&&current.schemaVersion!==3))return apply(current,data);
  const target=change?walletChangeTarget(current,data,change):current;
  const editedLinks=change?.editedLinks;
  if(editedLinks)rejectConnectionCopies([data,current.settings],editedLinks,{nested:true});
  checkUndoChain(store,current,target,data,fail,latest=>apply(current,data,target,latest),parse,editedLinks);
 }catch(error){fail(error);}};
}

// The only entry for individual links. Neither a draft nor caller-supplied
// metadata on an ordinary save can activate links or replace economic bytes.
// Disconnect requires both an explicit action and a null replacement. A
// missing or incomplete replacement must never implicitly delete a link.
export async function commitWalletLink(db,{expectedRevision,link,confirmed,action='add',expectedLink}){
 if(confirmed!==true||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||
    !(action==='add'&&link&&expectedLink===undefined||
      action==='replace'&&link&&expectedLink||action==='disconnect'&&link===null&&expectedLink))
  throw Error('Wallet-Verknüpfung ausdrücklich bestätigen.');
 const change=structuredClone({action,link,expectedLink,expectedRevision});
 // These new bindings have no UI preflight. Check embedded copies on
 // first attachment too, using the same snapshot as the revision check.
 if(change.expectedLink||change.link.chain==='erc20'||change.link.freeNative===true)
  change.editedLinks=[change.expectedLink,change.link].filter(Boolean);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite',{durability:'strict'}),store=tx.objectStore(STORE);
  let result,failure;
  withWritableRecord(store,error=>{failure=error;tx.abort();},(current,data,target)=>{
   if(!data)throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte neu laden.');
   const revision=current.revision+1;
   result={...target,revision,updatedAt:new Date().toISOString(),
    ...(current.bookingUndo?{bookingUndo:{...current.bookingUndo,revision}}:{})};
   putRecord(store,result);
  },{change,parse:change.editedLinks?parseLinkedJSON:JSON.parse});
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(failure||tx.error||Error('Wallet-Verknüpfung nicht gespeichert.'));
 });
}

function readRecord(db, {withBackup = false, encrypted = false, plain = false, previewUndo = false} = {}) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    let record = null;
    let latest, unowned, failure, data;
    const fail=error=>{failure=error;tx.abort();};
    const request = store.get(KEY);
    request.onsuccess = () => {
      try {
        record=decodeRecord(request.result)??null;
        if(!record)unowned=store.count();
        data=assertRecord(record);
        if(withBackup&&data)checkUndoChain(store,record,record,data,fail,value=>{latest=value;},JSON.parse);
      } catch(error){ fail(error); }
    };
    tx.oncomplete = () => {
      try {
        if(unowned?.result)throw Error('Unvollständiger IndexedDB-Datenstand. Keine automatische Übernahme.');
        if (!withBackup) return resolve(record);
        if (!record) throw Error('Der aktive IndexedDB-Datensatz fehlt.');
        // The private export paths check both snapshots and links together.
        const {walletLinks,...snapshotRecord}=record;
        const {operation,snapshot,initial,before}=latest??{};
        if(previewUndo)return resolve({revision:record.revision,id:operation?.id,
          removedLinks:initial?walletLinks?.length??0:0});
        const result={record:snapshotRecord};
        if(encrypted||plain){
          if((encrypted&&record.schemaVersion!==3)||!record.raw)
            throw Error('Kein vollständiger verknüpfter Speicherstand.');
          result.walletLinks=walletLinks;
        }
        if(operation?.kind!=='import')return resolve(result);
        if(plain)assertLinkedSetup(before,data,walletLinks);
        // The internal proof of an unlinked setup was checked above. Neither
        // the v1 reader nor its public plaintext projection gets that proof.
        resolve({...result,importUndo:{operation,raw:snapshot.raw,
          ...(encrypted||plain&&walletLinks?{proof:snapshot.proof}:{})}});
      } catch (error) { reject(error); }
    };
    tx.onabort = () => reject(failure || tx.error || new Error('Lesetransaktion abgebrochen.'));
    tx.onerror = () => {};
  });
}

export function previewBookingUndo(db){
 return readRecord(db,{withBackup:true,previewUndo:true});
}

export function readPortfolioRecord(db) {
  return readRecord(db);
}

export function readPortfolioBackupRecord(db) {
  return readRecord(db, {withBackup:true});
}

// Inactive. No record, configuration, link or local proof crosses this boundary.
export async function readPlainPortfolioExport(db,{expectedRevision,format}){
 const {projectPlainBackup}=await import('./plain-backup.js');
 try{
  const {record,walletLinks,importUndo}=await readRecord(db,{withBackup:true,plain:true});
  if(record.revision!==expectedRevision)throw Error('Datenstand geändert. Bitte neu laden.');
  return projectPlainBackup({raw:record.raw,settings:record.settings,walletLinks,importUndo},format);
 }catch(error){
  // Native JSON errors can quote fragments of an invalid source record.
  if(error instanceof SyntaxError)throw Error('Klartext-Export gestoppt. Ungültige gespeicherte Daten.');
  throw error;
 }
}

// Inactive. The wallet-capable reader and writer never accept a plaintext
// replacement from a caller. The ordinary backup reader remains link-free.
function checkedLinkedRestore(payload){
 const initial=validateLinkedEvidence(payload);
 const {portfolio,walletLinks,importUndo}=payload;
 const undo=prepareImportedUndo(importUndo,{migrate:false});
 if(undo){
  // The ordinary attachment path clamps future timestamps. A proof binds
  // the original operation, so reject clock skew instead of changing it.
  if(undo.operation.createdAt>Date.now())throw Error('Import-Rücknahme liegt in der Zukunft.');
  undo.snapshot.proof=importUndo.proof;
  if(initial)undo.snapshot.initialSetup=true;
  const before=importUndo.before;
  checkUndo(portfolio,undo);
  assertLinkedSetup(portfolio,before,initial?[]:walletLinks);
  assertLinkedSetup(before,portfolio,walletLinks);
 }
 return undo;
}

function linkedEconomicData(raw){
 const data=parseLinkedJSON(raw);
 if(data.walletHistory)data.walletHistory=portableWalletHistory(data.walletHistory);
 return data;
}

export async function encryptLinkedPortfolioBackup(db,{expectedRevision,preferences=null}){
 const options=structuredClone(preferences);
 const {record,walletLinks,importUndo}=await readRecord(db,{withBackup:true,encrypted:true});
 if(record.revision!==expectedRevision)throw Error('Datenstand geändert. Bitte neu laden.');
 const payload={kind:COMPLETE_BACKUP_KIND,backupVersion:LINKED_BACKUP_VERSION,
  createdAt:new Date().toISOString(),portfolio:linkedEconomicData(record.raw),linkCount:walletLinks.length,walletLinks};
 if(walletLinks.length===0)payload.walletLinksEmpty=true;
 if(importUndo)payload.importUndo={version:1,operation:importUndo.operation,before:linkedEconomicData(importUndo.raw),proof:importUndo.proof};
 if(options!==null){
  payload.configuration={settings:portableSettings(record.settings),drive:portableDrivePreferences(options.drive),
   ...(Object.hasOwn(options,'savedBookingFilter')?{savedBookingFilter:normalizeSavedBookingFilter(options.savedBookingFilter)}:{})};
 }
 checkedLinkedRestore(payload);
 return encryptWithBackupPassword(JSON.stringify(payload));
}

async function authenticatedLinkedBackup(text,password){
 if(typeof text!=='string')throw Error('Verschlüsselte Backupdatei erforderlich.');
 assertLocalBackupFileSize(text.length);
 assertLocalBackupFileSize(new Blob([text]).size);
 const envelope=parseLinkedJSON(text);
 const payload=parseLinkedJSON(await decryptPasswordBackup(envelope,password));
 const undo=checkedLinkedRestore(payload);
 return {payload,undo};
}

export async function openLinkedPortfolioBackup(text,password){
 const {payload}=await authenticatedLinkedBackup(text,password);
 return payload;
}

// A null revision is only available through a deferred installation. Bind
// the controller to its exact connection, never to a backup-supplied flag.
const pristineOwners=new WeakMap();
export function rememberPristineOwner(owner){
 pristineOwners.set(owner.db,owner);
}
function assertPristineRestore(owner,db){
 owner.assertPristineMode();
 // Only the actual browser origin is eligible. Check the canonical markers
 // and recovery copies again inside the IDB transaction under the Web Lock.
 const storage=globalThis.localStorage;
 if(owner.db!==db||db.name!==PORTFOLIO_DB||!owner.isIndexedDB||owner.storage!==storage||
    !owner.pristine||owner.revision!==null||[MODE_KEY,REVERT_INTENT_KEY,STORE_KEY,
     STORE_KEY+'-pre-journal-history',STORE_KEY+'-premigration-v1',STORE_KEY+'-premigration-v2']
     .some(key=>storage.getItem(key)!==null))
  throw Error('Kein leerer Zielspeicher für die Wiederherstellung.');
}

// Reopen the authenticated file after confirmation. Neither mutable preview
// objects nor a caller's portfolio draft can supply the links for this write.
export async function restoreLinkedPortfolioBackup(db,{text,password,expectedRevision,confirmedRestore,restoreSettings=false}){
 const first=expectedRevision===null;
 const owner=first?pristineOwners.get(db):null;
 if(confirmedRestore!==true||typeof restoreSettings!=='boolean'||
    (first?!owner:!Number.isSafeInteger(expectedRevision)||expectedRevision<1))
  throw Error('Wiederherstellung und aktuellen Datenstand ausdrücklich bestätigen.');
 const {payload,undo}=await authenticatedLinkedBackup(text,password);
 const {portfolio,walletLinks,configuration}=payload;
 if(restoreSettings&&!configuration)throw Error('Keine optionalen Einstellungen in der Sicherung.');
 const raw=JSON.stringify(portfolio,null,2);
 const etfProtected=portfolio.version===ETF_DATA_VERSION;
 const commit=()=>new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite',{durability:'strict'}),store=tx.objectStore(STORE);
  let result,failure;
  // Count the whole store, including orphan snapshots, recovery originals,
  // null values and scanner keys, under the same write lock as the inserts.
  const keys=first?store.count():null;
  withWritableRecord(store,error=>{failure=error;tx.abort();},(current,baseline)=>{
   if(first)assertPristineRestore(owner,db);
   if(first?current!==null||keys.result!==0:current?.revision!==expectedRevision)
    throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte neu laden.');
   if(hasETFProtection(current)&&!etfProtected)
    throw Error('Geschütztes Portfolio kann nicht zurückgestuft werden.');
   if(baseline)assertLinkedSetup(baseline,portfolio,walletLinks,true);
   const settings=portableSettings({...(restoreSettings?configuration.settings:current?.settings),
    allocationPlan:portfolio.settings.allocationPlan});
   result={schemaVersion:3,revision:first?1:expectedRevision+1,raw,settings,walletLinks,etfProtected,
    deleted:false,confirmedActive:true,updatedAt:new Date().toISOString()};
   if(!first)clearBookingSnapshots(store);
   attachImportedUndo(store,result,undo);
   putRecord(store,result);
  },{parse:parseLinkedJSON});
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(failure||tx.error||Error('Wiederherstellung abgebrochen.'));
  tx.onerror=()=>{};
 });
 if(!first)return commit();
 return owner.withLocalLock(async()=>{
  assertPristineRestore(owner,db);
  const record=await commit();
  pristineOwners.delete(db);
  owner.rememberRecord(record);
  // As for the first ordinary save, initializeNew can finish the cutover
  // from confirmedActive if the marker write fails after the IDB commit.
  try{owner.storage.setItem(MODE_KEY,MODE_VALUE);}catch{/* already committed */}
  return record;
 });
}

// One replaceable scanner progress record, outside the portfolio and backups.
export function ethereumCheckpointRecord(db,{revision,expected,next}={}){
 const write=next!==undefined;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,write?'readwrite':'readonly'),store=tx.objectStore(STORE);
  const portfolio=write?store.get(KEY):null,progress=store.get(ETHEREUM_CHECKPOINT_KEY);
  let value,failure;
  progress.onsuccess=()=>{
   const raw=progress.result;
   value=raw===undefined?null:typeof raw==='string'?raw:'';
   if(!write)return;
   let current;
   try{current=decodeRecord(portfolio.result);if(current?.schemaVersion===3)assertRecord(current);}
   catch(error){failure=error;tx.abort();return;}
   if(!current||![1,2,3].includes(current.schemaVersion)||current.deleted||current.revision!==revision)failure=Error('cursor-portfolio-changed');
   else if(value!==expected)failure=Error('checkpoint-replaced');
   if(failure){tx.abort();return;}
   if(next===null)store.delete(ETHEREUM_CHECKPOINT_KEY);
   else store.put(next,ETHEREUM_CHECKPOINT_KEY);
  };
  tx.oncomplete=()=>resolve(value);
  tx.onabort=()=>reject(failure||tx.error||Error('checkpoint-write-failed'));
 });
}

// Store only the pending action ID and counts. Selection files never enter storage.
export function stageCSVImport(db,expectedRevision,attempt){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
  let failure;
  withWritableRecord(store,error=>{failure=error;tx.abort();},current=>{
    if(!current||current.deleted||current.revision!==expectedRevision)
     throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
    const priorImport = current.csvImport?.state === 'pending'
      ? current.priorCSVImport : current.csvImport;
    putRecord(store,{...current, priorCSVImport:priorImport ?? null,
     csvImport:{...attempt,state:'pending'}});
  });
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(failure||tx.error||Error('Import konnte nicht vorgemerkt werden.'));
 });
}

/**
 * Compare-and-swap within ONE IndexedDB readwrite transaction.
 * expectedRevision=null means the store must be empty. A deletion writes a
 * tombstone, preserving the revision and preventing a stale tab from reviving it.
 * raw=null removes the portfolio without resetting the conflict history.
 */
export function commitPortfolioRecord(db, {
  expectedRevision, raw, settings, confirmedActive = false, csvImport, bookingOperation, removal, importUndo, trackImportBatch, reverseImportBatchId, firstImport = false, confirmedSetup = false, confirmedRestore = false, plainRestore = false,
}) {
  if (expectedRevision !== null &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
    return Promise.reject(new TypeError('Ungültige erwartete Speicherrevision.'));
  }
  if(bookingOperation)bookingOperation=structuredClone(bookingOperation);
  if (bookingOperation && !validBookingOperation(bookingOperation)) {
    return Promise.reject(new TypeError('Ungültige Buchungsaktion.'));
  }
  if ((trackImportBatch && (bookingOperation?.kind !== 'import' || removal || importUndo || raw === null)) ||
      (reverseImportBatchId !== undefined && (bookingOperation?.kind !== 'import-reversal' || removal ||
        importUndo || trackImportBatch || typeof reverseImportBatchId !== 'string'))) {
    return Promise.reject(new TypeError('Ungültiger Importstapel-Vorgang.'));
  }
  let portable,portablePrefs,restoredUndo;
  try {
    portable = removal || reverseImportBatchId !== undefined ? undefined : raw === null ? null : portablePortfolio(raw);
    portablePrefs = portableSettings(settings);
    restoredUndo = prepareImportedUndo(importUndo);
    if (restoredUndo && (bookingOperation || removal || portable === null || csvImport !== null))
      throw Error('Import-Rücknahme benötigt eine Backup-Wiederherstellung.');
  }
  catch (error) { return Promise.reject(error); }
  return new Promise((resolve, reject) => {
    let failure = null;
    let nextRecord = null;
    const tx = db.transaction(STORE, 'readwrite', bookingOperation || restoredUndo ? {durability:'strict'} : undefined);
    const store = tx.objectStore(STORE);
    const initialKeys = expectedRevision === null ? store.count() : null;
    const fail=error=>{
      failure=error;
      try { tx.abort(); }
      catch (abortError) { if (abortError.name !== 'InvalidStateError') throw abortError; }
    };
    withWritableRecord(store,fail,(current,baseline)=>{
        if(!current&&initialKeys?.result)throw Error('Unvollständiger IndexedDB-Datenstand. Keine automatische Übernahme.');
        const protectedRecord=hasETFProtection(current);
        const linked=current?.schemaVersion===3;
        const links=current?.walletLinks;
        // Opt-in by the restore adapter, never by a field read from a file.
        // Check the actual destination inside the replacement transaction.
        if(plainRestore!==false){
          if(plainRestore!==true||!confirmedRestore)throw Error('Klartext-Wiederherstellung ausdrücklich bestätigen.');
          if(links?.length)throw Error('Klartext-Backup kann vorhandene Wallet-Verbindungen nicht übernehmen. Ein unverbundenes Ziel verwenden und Wallets anschließend manuell verbinden.');
        }
        if(confirmedRestore!==false&&(confirmedRestore!==true||csvImport!==null||bookingOperation||removal||!portable))
          throw Error('Ungültige Wiederherstellung.');
        const revision = current?.revision ?? null;
        const undoEntries = bookingUndoEntries(current);
        const lastOperation=undoEntries.at(-1);
        if (bookingOperation && revision === expectedRevision + 1 && lastOperation?.id === bookingOperation.id &&
            (removal ? lastOperation.removalKey===bookingOperation.removalKey : current.raw === portable)) {
          nextRecord = current;
          return;
        }
        if (revision !== expectedRevision) {
          throw new Error('Portfolio wurde in einem anderen Tab geändert. Bitte Daten neu laden.');
        }
        // Keep the CAS against the real revision above. Only a confirmed import
        // can use an in-memory empty before-image for batch tracking and Undo.
        // Never persist that image as a separate portfolio revision.
        if (confirmedActive && bookingOperation?.kind === 'import' && csvImport === null &&
            !removal && (current?.deleted || (firstImport && !current && expectedRevision === null))) {
          const empty=blankModel();
          if(protectedRecord)empty.etfPlans=new Map();
          current = {raw:backup(empty,{includeHistory:true})};
        }
        if (removal) {
          if (!current?.raw) throw Error('Gespeichertes Portfolio fehlt.');
          const prepare=removal.linked?prepareLinkedPortfolioRemoval:preparePortfolioRemoval;
          const draft = prepare(safeImport(JSON.parse(current.raw)), removal);
          portable = portablePortfolio(backup(draft,{includeHistory:true}));
          portablePrefs = current.settings;
        }
        const importDraft = bookingOperation?.kind==='import' && portable ? JSON.parse(portable) : null;
        const importBaseline = importDraft && current?.raw ? JSON.parse(current.raw) : null;
        if (importBaseline) assertFlatexSettlementOwnershipTransition(importBaseline,importDraft);
        if (trackImportBatch || reverseImportBatchId !== undefined) {
          if (!current?.raw) throw Error('Gespeichertes Portfolio fehlt.');
          const before = safeImport(importBaseline ?? JSON.parse(current.raw));
          if (trackImportBatch) {
            const draft = recordImportBatch(before,safeImport(importDraft),{...bookingOperation,createdAt:Date.now()});
            portable = backup(draft,{includeHistory:true});
          } else {
            const preview = previewImportBatchUndo(before,reverseImportBatchId);
            if (!preview.draft) throw Error(preview.reason);
            portable = portablePortfolio(backup(preview.draft,{includeHistory:true}));
            portablePrefs = current.settings;
          }
        }
        if (revision === Number.MAX_SAFE_INTEGER) {
          throw new Error('Speicherrevision kann nicht weiter erhöht werden.');
        }
        const preserveEvidence = (protectedRecord || linked) ? !confirmedRestore : bookingOperation || csvImport !== null;
        if(baseline?.holdingObservations&&portable&&preserveEvidence&&
           !retainsObservations(baseline,JSON.parse(portable)))
          throw Error('Vorhandene Bestandsnachweise würden verloren gehen.');
        let data=portable===null?null:JSON.parse(portable);
        if(data){
          if(protectedRecord&&data.version!==ETF_DATA_VERSION){
            if(!confirmedRestore||baseline?.etfPlan)throw Error('Geschütztes Portfolio kann nicht zurückgestuft werden. ETF-Plan zuerst ausdrücklich entfernen.');
            portable=keepProtection(portable);
            data=JSON.parse(portable);
            if(restoredUndo)restoredUndo.snapshot.raw=keepProtection(restoredUndo.snapshot.raw);
          }
          if(!confirmedRestore)samePlan(baseline??(protectedRecord?{etfPlan:null}:null),data);
          if(linked||data.version===ETF_DATA_VERSION){
            if(portablePrefs===undefined)portablePrefs=current?.settings??portableSettings(data.settings);
            if(!portablePrefs)throw Error('Geschützte Einstellungen fehlen.');
          }
          if(linked){
            validateWalletLinks(data,links);
            assertLinkedSetup(baseline,data,links,confirmedRestore);
            if(bookingOperation)assertLinkedSetup(data,baseline,links);
            if(restoredUndo){
              const before=JSON.parse(restoredUndo.snapshot.raw);
              validateWalletLinks(before,links);
              assertLinkedSetup(data,before,links);
            }
          }
          checkUndo(data,restoredUndo);
        }
        let result=csvImport===null?null:current?.csvImport;
        if(csvImport){
          const expected=csvImport.state==='committed'?'pending':'committed';
          if(result?.id!==csvImport.id||result.state!==expected)
            throw Error('Importstatus in einem anderen Tab geändert. Bitte neu laden.');
          result={...result,state:csvImport.state};
        }
        const etfProtected=protectedRecord||data?.version===ETF_DATA_VERSION;
        nextRecord = {
          schemaVersion: linked?3:etfProtected?2:1,
          ...(linked?{walletLinks:portable===null?[]:links,etfProtected}:{}),
          ...(portable!==null&&result?{csvImport:result}:{}),
          revision: (revision ?? 0) + 1,
          raw: portable,
          ...(confirmedActive && portable !== null ? {confirmedActive: true} : {}),
          ...(portablePrefs===undefined?{}:{settings:portablePrefs}),
          deleted: portable === null,
          updatedAt: new Date().toISOString()
        };
        if(portable===null){store.delete(HISTORY_RECOVERY_KEY);store.delete(ETHEREUM_CHECKPOINT_KEY);}
        if (bookingOperation) {
          if (!current || current.deleted || portable === null ||
              undoEntries.some(entry => entry.id === bookingOperation.id)) {
            throw Error('Buchungsaktion kann nicht gespeichert werden.');
          }
          const createdAt = Date.now();
          const operation = {...bookingOperation, createdAt};
          const retained = recentBookingEntries(undoEntries, createdAt).slice(-(MAX_BOOKING_UNDOS - 1));
          const retainIds = new Set(retained.map(entry => entry.id));
          if (!undoEntries.length) clearBookingSnapshots(store);
          for (const entry of undoEntries) {
            if (!retainIds.has(entry.id)) store.delete(bookingUndoKey(entry.id));
          }
          const previousImport = current.csvImport?.state === 'pending' && csvImport?.id === current.csvImport.id
            ? current.priorCSVImport : current.csvImport;
          const undo=removal?.linked?{linked:linkedRemovalReceipt(current.raw,portable)}:{raw:current.raw};
          // Issue evidence only here, against the original committed bytes.
          // A later link, plaintext restore or ordinary save cannot certify setup.
          const initial=confirmedSetup===true&&confirmedActive===true&&csvImport===null&&
            !trackImportBatch&&!retained.length&&!current.csvImport&&!current.priorCSVImport&&
            initialSetupTransition(parseLinkedJSON(current.raw),data,operation);
          if(initial)undo.initialSetup=true;
          if(initial||linked&&operation.kind==='import'&&operation.count!==undefined){
            const {id,kind,count}=operation,tracked=Boolean(trackImportBatch);
            undo.proof={version:1,id,kind,count,tracked,...(initial?{initialSetup:true}:{}),
              beforeDigest:linkedFinancialDigest(linkedEconomicData(current.raw),operation,tracked,initial),
              afterDigest:linkedFinancialDigest(linkedEconomicData(portable),operation,tracked,initial)};
          }
          store.put({id:operation.id,...undo,csvImport:previousImport??null},bookingUndoKey(operation.id));
          nextRecord.bookingUndo = {revision:nextRecord.revision, entries:[...retained, operation]};
        } else {
          if (current?.bookingUndo || restoredUndo) clearBookingSnapshots(store);
          attachImportedUndo(store, nextRecord, restoredUndo);
        }
        putRecord(store,nextRecord);
    });
    tx.oncomplete = () => failure ? reject(failure) : resolve(nextRecord);
    tx.onabort = () => reject(failure || tx.error || new Error('Speichertransaktion abgebrochen.'));
    tx.onerror = () => {};
  });
}

function commitRemoval(db,{expectedRevision,removal,operationId=crypto.randomUUID()}){
  const scope=[removal?.kind,[...(removal?.ids??[])].sort()];
  const removalKey=sourceDigest(JSON.stringify(removal?.linked?[...scope,true]:scope));
  const operation={id:operationId,kind:'delete',target:removal?.kind,count:removal?.ids?.length,removalKey};
  return commitPortfolioRecord(db,{expectedRevision,removal,bookingOperation:operation,csvImport:null,confirmedActive:true});
}

export function removePortfolioItems(db,{expectedRevision,removal,operationId}) {
  return commitRemoval(db,{expectedRevision,removal:{...removal,linked:removal.kind!=='booking'},operationId});
}

export function removeImportedAccount(db,{expectedRevision,accountId,operationId}) {
  return commitRemoval(db,{expectedRevision,removal:{kind:'account',ids:[accountId]},operationId});
}

/** Undo the latest operation using the same revisioned record transaction. */
export function undoPortfolioBooking(db, {expectedRevision, operationId, confirmedLinkCount=0}) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite', {durability:'strict'});
    const store = tx.objectStore(STORE);
    let restored, failure, unavailable;
    const fail = error => { failure = error; tx.abort(); };
    withWritableRecord(store,fail,(current,data,target,latest)=>{
        if (current?.revision === expectedRevision + 1 && current.lastBookingUndo?.id === operationId) {
          restored = current;
          return;
        }
        if (!current || current.deleted || current.revision !== expectedRevision) {
          throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte Daten neu laden.');
        }
        const entries = bookingUndoEntries(current);
        const available = recentBookingEntries(entries, Date.now());
        const operation = available.at(-1);
        if (!operation || operation.id !== operationId || current.revision === Number.MAX_SAFE_INTEGER) {
          if(confirmedLinkCount)throw Error('Die geprüfte Rücknahme ist nicht mehr verfügbar.');
          if(current.bookingUndo&&(!entries.length||available.length!==entries.length)){
            const {bookingUndo, ...record}=current;
            if(!available.length)clearBookingSnapshots(store);
            else for(const entry of entries.slice(0, entries.length-available.length))store.delete(bookingUndoKey(entry.id));
            putRecord(store,{...record,...(available.length?{bookingUndo:{revision:current.revision,entries:available}}:{})});
          }
          unavailable=Error('Diese Buchungsaktion kann nicht mehr rückgängig gemacht werden.');
          return;
        }
        const before=latest?.snapshot;
        if(before?.id!==operationId)throw Error('Die gespeicherte Rücknahme ist unvollständig.');
        const removedLinks=latest.initial?current.walletLinks?.length??0:0;
        if(removedLinks!==confirmedLinkCount)
          throw Error('Wegfall der Wallet-Verbindungen ausdrücklich bestätigen.');
        const revision = current.revision + 1;
        const remaining = available.slice(0, -1);
        const {bookingUndo, csvImport, priorCSVImport, ...record} = current;
        restored = {
          ...record, revision, ...(removedLinks?{walletLinks:[]}:{}), raw:latest.previous,
          ...(before.csvImport ? {csvImport:before.csvImport} : {}),
          ...(remaining.length ? {bookingUndo:{revision, entries:remaining}} : {}),
          lastBookingUndo:{id:operationId, kind:operation.kind},
          updatedAt:new Date().toISOString(),
        };
        samePlan(data,assertRecord(restored));
        const keepIds = new Set(remaining.map(entry => entry.id));
        for (const entry of entries) {
          if (!keepIds.has(entry.id)) store.delete(bookingUndoKey(entry.id));
        }
        putRecord(store,restored);
    },{undo:true});
    tx.oncomplete = () => unavailable ? reject(unavailable) : resolve(restored);
    tx.onabort = () => reject(failure || tx.error || Error('Rückgängig wurde abgebrochen.'));
    tx.onerror = () => {};
  });
}

/**
 * Explicit staging operation only, never called on startup. Keeps the legacy
 * localStorage data byte-identical as rollback material, strips keys from the
 * IDB copy, and reports if the legacy source changed while staging. Adoption
 * must NOT proceed when legacyUnchanged is false.
 */
export async function stageLegacyPortfolio(db, storage, {expectedRevision = null} = {}) {
  const legacyRaw = storage.getItem(STORE_KEY);
  if (legacyRaw === null) throw new Error('Kein bestehendes Portfolio für die Migration gefunden.');
  const record = await commitPortfolioRecord(db, {expectedRevision, raw: legacyRaw});
  return {
    record,
    legacyUnchanged: storage.getItem(STORE_KEY) === legacyRaw,
    legacyPreserved: true
  };
}

/** For explicit disaster recovery downloads only. Bypasses semantic validation;
 * the returned record may contain private API keys under .settings. */
export function readUnverifiedRecord(db,{historyOriginal=false}={}){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly');
  let value=null;
  const req=tx.objectStore(STORE).get(historyOriginal?HISTORY_RECOVERY_KEY:KEY);
  req.onsuccess=()=>{value=req.result??null;};
  tx.oncomplete=()=>resolve(value);
  tx.onabort=()=>reject(tx.error||Error('Wiederherstellungsdaten konnten nicht gelesen werden.'));
 });
}
/**
 * ONLY for explicit user-approved recovery from a damaged IDB record, after
 * downloading original bytes. Compare original record in one readwrite tx, so
 * a concurrently repaired or changed record cannot be overwritten.
 */
export function restoreDamagedRecord(db,{expected,raw,settings,importUndo,confirmedRestore=false}){
 let portable,prefs,restoredUndo;
 try{portable=portablePortfolio(raw);prefs=portableSettings(settings);restoredUndo=prepareImportedUndo(importUndo);}
 catch(error){return Promise.reject(error);}
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite',restoredUndo?{durability:'strict'}:undefined);
  const storage=tx.objectStore(STORE);
  let failure=null,record=null;
  const read=storage.get(KEY);
  read.onsuccess=()=>{
   try{
    const current=read.result??null;
    if(JSON.stringify(current)!==JSON.stringify(expected))
     throw Error('Speicher wurde zwischen Sicherung und Wiederherstellung verändert. Nichts überschrieben.');
    // A damaged link cannot be reconstructed from a financial backup.
    if(current&&(current.schemaVersion===3||Object.hasOwn(current,'walletLinks')||Object.hasOwn(current,'etfProtected')))
     throw Error('Geschützte Wallet-Verknüpfungen dürfen nicht überschrieben werden.');
    const data=JSON.parse(portable);
    let existing;
    try{existing=JSON.parse(current?.raw);}catch{/* Recovery may replace unreadable bytes. */}
    if(existing?.version>OBSERVATION_DATA_VERSION&&existing.version!==ETF_DATA_VERSION)throw storedPortfolioError(existing,Error('Unbekannte Datenversion.'));
    if((existing?.version===ETF_DATA_VERSION||current?.schemaVersion===2)&&data.version!==ETF_DATA_VERSION)
     throw Error('Geschütztes Portfolio kann nicht zurückgestuft werden.');
    if(current?.schemaVersion!==undefined&&![1,2].includes(current.schemaVersion))
     throw Error('Unbekannte Speicherrevision.');
    if(data.version===ETF_DATA_VERSION){
     if(confirmedRestore!==true)throw Error('Geschützte Wiederherstellung ausdrücklich bestätigen.');
     if(prefs===undefined)prefs=portableSettings(data.settings);
     if(!prefs)throw Error('Geschützte Einstellungen fehlen.');
    }
    checkUndo(data,restoredUndo);
    const revision=decodeRecord(current)?.revision??0;
    if(!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)
     throw Error('Beschädigte Versionskennung; automatische Wiederherstellung verweigert.');
    record={schemaVersion:data.version===ETF_DATA_VERSION?2:1,revision:revision+1,raw:portable,settings:prefs,deleted:false,updatedAt:new Date().toISOString()};
    if(current?.bookingUndo||restoredUndo)clearBookingSnapshots(storage);
    attachImportedUndo(storage,record,restoredUndo);
    putRecord(storage,record);
   }catch(error){failure=error;tx.abort();}
  };
  tx.oncomplete=()=>resolve(record);
  tx.onabort=()=>reject(failure||tx.error||Error('Wiederherstellung abgebrochen.'));
 });
}

/** Atomic credential-only retirement. A revision bump invalidates pre-update tabs.
 * Never reserialize valid financial bytes unless their settings contain old keys. */
/** Preserve the original and rewrite the active revision and every retained
 * AP06 pre-state in one compare-and-swap transaction. */
export function upgradePortfolioHistory(db,expectedRevision){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),request=store.get(KEY);
  let result,failure;
  const fail=error=>{failure=error;tx.abort();};
  request.onsuccess=()=>{try{
   const current=decodeRecord(request.result);
   assertRecord(current);
   if(!current||current.revision!==expectedRevision)throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
   result=current;
   if(current.raw===null)return;
   const data=JSON.parse(current.raw);
   if(data.journalHistoryVersion===1)return;
   if(current.revision===Number.MAX_SAFE_INTEGER)throw Error('Speicherrevision kann nicht weiter erhöht werden.');
   const {model}=migratePortfolio(data);
   const revision=current.revision+1;
   const {bookingUndo,...original}=current;
   const entries=recentBookingEntries(bookingUndoEntries(current),Date.now());
   result={...original,raw:backup(model,{includeHistory:true}),revision,updatedAt:new Date().toISOString(),
    ...(retiredSettingsPresent(current.settings)?{settings:withoutRetiredSettings(current.settings)}:{}),
    ...(entries.length?{bookingUndo:{revision,entries}}:{})};
   const recovery=store.get(HISTORY_RECOVERY_KEY);
   recovery.onsuccess=()=>{if(recovery.result===undefined)store.add({revision:current.revision,raw:current.raw},HISTORY_RECOVERY_KEY);};
   for(const entry of entries){
    const key=bookingUndoKey(entry.id),previous=store.get(key);
    previous.onsuccess=()=>{try{
     const before=previous.result;
     if(before?.id!==entry.id||typeof before.raw!=='string')throw Error('Der gespeicherte Vorzustand ist unvollständig.');
     const {model}=migratePortfolio(JSON.parse(before.raw));
     store.put({...before,raw:backup(model,{includeHistory:true})},key);
    }catch(error){fail(error);}};
   }
   for(const entry of bookingUndoEntries(current))if(!entries.includes(entry))store.delete(bookingUndoKey(entry.id));
   putRecord(store,result);
  }catch(error){fail(error);}};
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(failure||tx.error||Error('Verlaufsmigration abgebrochen.'));
  tx.onerror=()=>{};
 });
}

export function retirePortfolioCredentials(db,expectedRevision){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);let result,failure;
  withWritableRecord(store,error=>{failure=error;tx.abort();},current=>{
   if(!current||current.revision!==expectedRevision)throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
   const data=current.raw===null?null:JSON.parse(current.raw);
   const prefsChanged=retiredSettingsPresent(current.settings),rawChanged=retiredSettingsPresent(data?.settings);
   if(!prefsChanged&&!rawChanged){
    result=current;
    const entries = bookingUndoEntries(current);
    const remaining = recentBookingEntries(entries, Date.now());
    if(current.bookingUndo&&(!entries.length||remaining.length!==entries.length)){
     const {bookingUndo, ...record}=current;
     const liveIds=new Set(remaining.map(entry=>entry.id));
     if(!remaining.length)clearBookingSnapshots(store);
     else for(const entry of entries)if(!liveIds.has(entry.id))store.delete(bookingUndoKey(entry.id));
     result={...record,...(remaining.length?{bookingUndo:{revision:current.revision,entries:remaining}}:{})};
     putRecord(store,result);
    }
    return;
   }
   if(current.revision===Number.MAX_SAFE_INTEGER)throw Error('Speicherrevision kann nicht weiter erhöht werden.');
   const {bookingUndo, ...record}=current;
   if(bookingUndo)clearBookingSnapshots(store);
   result={...record,revision:current.revision+1,updatedAt:new Date().toISOString(),
    ...(prefsChanged?{settings:withoutRetiredSettings(current.settings)}:{}),
    ...(rawChanged?{raw:JSON.stringify({...data,settings:withoutRetiredSettings(data.settings)})}:{})};
   putRecord(store,result);
  });
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||tx.error||Error('Zugangsbereinigung abgebrochen.'));tx.onerror=()=>{};
 });
}

// The only non-restore path into v10. Use the committed bytes, never a caller's
// portfolio draft. Rebase retained undo receipts in the same transaction so
// undo cannot revert an ETF decision or resurrect the old record format.
export async function commitETFPlan(db,{expectedRevision,plan,confirmed}){
 if(confirmed!==true||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)
  throw Error('ETF-Plan und geschütztes Datenformat ausdrücklich bestätigen.');
 const input=structuredClone(plan);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite',{durability:'strict'}),store=tx.objectStore(STORE);
  let failure,result;
  const fail=error=>{failure=error;tx.abort();};
  withWritableRecord(store,fail,(current,data)=>{
   if(!data||!current.settings||current.revision!==expectedRevision)
    throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte neu laden.');
   if(current.revision===Number.MAX_SAFE_INTEGER)throw Error('Speicherrevision kann nicht weiter erhöht werden.');
   const target=checkedETFPlan(input,data,{requireCoverage:true});
   if(!target&&!data.etfPlan)throw Error('Kein ETF-Plan zum Entfernen.');
   const update=raw=>{
    const source=JSON.parse(raw);
    samePlan(data,source);
    const next={...source,version:ETF_DATA_VERSION,etfBaseVersion:source.etfBaseVersion??source.version,etfPlan:target};
    safeImport(next);
    return JSON.stringify(next,null,2);
   };
   const revision=current.revision+1;
   const entries=bookingUndoEntries(current);
   if(current.bookingUndo&&!entries.length)throw Error('Ungültige Rücknahme vor ETF-Planänderung.');
   result={...current,...(current.schemaVersion===3?{etfProtected:true}:{schemaVersion:2}),revision,raw:update(current.raw),updatedAt:new Date().toISOString(),
    ...(entries.length?{bookingUndo:{revision,entries}}:{})};
   function rebase(index,oldRaw,newRaw){
    if(index<0){putRecord(store,result);return;}
    const id=entries[index].id,key=bookingUndoKey(id),read=store.get(key);
    read.onsuccess=()=>{try{
     const snapshot=read.result;
     if(snapshot?.id!==id)throw Error('Fehlende Rücknahme vor ETF-Planänderung.');
     const previous=snapshot.linked?undoLinkedRemoval(oldRaw,snapshot.linked):snapshot.raw;
     let raw;
     try{safeImport(JSON.parse(previous));raw=update(previous);}
     catch(cause){throw Error('Der ETF-Plan passt nicht zur gespeicherten Rücknahme. Nichts geändert.',{cause});}
     store.put(snapshot.linked?{...snapshot,linked:linkedRemovalReceipt(raw,newRaw)}:{...snapshot,raw},key);
     rebase(index-1,previous,raw);
    }catch(error){fail(error);}};
   }
   rebase(entries.length-1,current.raw,result.raw);
  });
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(failure||tx.error||Error('ETF-Plan nicht gespeichert.'));
 });
}
