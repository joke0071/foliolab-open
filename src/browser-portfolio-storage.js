import {retainsObservations} from './holding-observations.js';
import {portableSettings} from './complete-backup.js';
/**
 * Canonical IndexedDB for new installations; consented legacy migration.
 * No background legacy migration. Storage switching retains local credentials.
 * Encrypted complete backups may optionally include user-approved credentials.
 */
import {blankModel,defaultSettings,load,persist,backup,storedPortfolio,safeImport,migratePortfolio,STORE_KEY,purgeLocalAppData,retireLegacyProviderCredentials} from './model.js';
import {commitWalletLink,hasETFProtection,commitETFPlan,openPortfolioDB,readPortfolioRecord,readPortfolioBackupRecord,readPlainPortfolioExport,commitPortfolioRecord,readUnverifiedRecord,restoreDamagedRecord,retirePortfolioCredentials,upgradePortfolioHistory,stageCSVImport,ethereumCheckpointRecord,activeBookingUndo,undoPortfolioBooking,removePortfolioItems,validateBackupImportUndo} from './atomic-storage.js';
import {previewBookingUndo,rememberPristineOwner,MODE_KEY,MODE_VALUE,REVERT_INTENT_KEY} from './atomic-storage.js';
export {MODE_KEY,MODE_VALUE,REVERT_INTENT_KEY};
// This non-secret checksum catches accidental local-copy changes, not attacks.
function localFingerprint(raw){
 let h=2166136261;
 for(let i=0;i<raw.length;i++)h=Math.imul(h^raw.charCodeAt(i),16777619);
 return raw.length+':'+(h>>>0).toString(16);
}
const clone = model => structuredClone(model);
function restored(record){
 if(!record)return null;
 if(record.raw===null)return hasETFProtection(record)?{...blankModel(),etfPlans:new Map()}:blankModel();
 if(!record.settings||typeof record.settings!=='object'||Array.isArray(record.settings))
  throw Error('Die gespeicherten IndexedDB-Einstellungen sind unvollständig. Nichts wird überschrieben.');
 const m=migratePortfolio(JSON.parse(record.raw)).model;
 const allowed=defaultSettings();
 for(const key of Object.keys(allowed))if(Object.hasOwn(record.settings,key))allowed[key]=record.settings[key];
 m.settings=portableSettings(allowed);
 return m;
}
export class PortfolioStorage {
 constructor(storage=globalThis.localStorage){
  this.storage=storage;this.mode='local';this.db=null;this.revision=null;this.csvImport=null;
  this.bookingUndoIndex=null;this.lastBookingUndo=null;
  // Capture the source bytes without re-importing legacy v1/v2 portfolios.
  // v1 normalization can create fresh internal account IDs on each parse.
  try{this.legacyRaw=storage.getItem(STORE_KEY);}catch{this.legacyRaw=undefined;}
 }
 get isIndexedDB(){return this.mode==='idb';}
 get bookingUndo(){return activeBookingUndo({revision:this.revision,bookingUndo:this.bookingUndoIndex});}
 rememberRecord(record){
  this.pristine=false;
  this.revision=record.revision;
  this.csvImport=record.csvImport??null;
  this.bookingUndoIndex=record.bookingUndo??null;
  this.lastBookingUndo=record.lastBookingUndo??null;
 }
 async initialize({deferNew=false}={}){
  this.pristine=false;this.revision=null;
  if(this.storage.getItem(MODE_KEY)!==MODE_VALUE){
   if(this.storage.getItem(MODE_KEY)!==null)throw Error('Unbekannter Speichermodus. Keine Daten automatisch übernommen.');
   if(this.storage.getItem(STORE_KEY)===null)return this.initializeNew(deferNew);
   // The native lock gets a fulfilled result even when parsing fails immediately.
   // Propagate the original error through initialize(), already awaited by startup.
   const result=await this.withLocalLock(async()=>{
    try{
     retireLegacyProviderCredentials(this.storage);
     const model=load(this.storage);
     this.legacyRaw=this.storage.getItem(STORE_KEY);
     return {model};
    }catch(error){return {error};}
   });
   if(Object.hasOwn(result,'error'))throw result.error;
   return result.model;
  }
  this.mode='idb'; // marker decides canonical store, even if opening IndexedDB fails
  this.db=await openPortfolioDB(); // never fall back to stale localStorage on error
  const record=await readPortfolioRecord(this.db); // fail closed
  if(!record)throw Error('Aktiver IndexedDB-Speicher nicht gefunden. Bitte eine Sicherung wiederherstellen.');
  // A rollback can be interrupted AFTER the IDB tombstone has committed but
  // BEFORE the storage-mode marker is cleared. Recover only its exact intent.
  if(record.deleted&&record.raw===null){
   const pending=this.storage.getItem(REVERT_INTENT_KEY);
   if(pending!==null){
    let intent;
    try{intent=JSON.parse(pending);}
    catch{throw Error('Rückwechsel-Marker beschädigt. Keine Daten automatisch übernommen.');}
    if(intent?.revision===record.revision){
     const raw=this.storage.getItem(STORE_KEY);
     if(typeof raw!=='string'||localFingerprint(raw)!==intent.fingerprint)
      throw Error('Die lokale Kopie stimmt nicht mit der Rückmigration überein. Kein automatischer Wechsel.');
     const copy=load(this.storage); // validate legacy bytes before switching
     this.storage.removeItem(MODE_KEY);
     try{this.storage.removeItem(REVERT_INTENT_KEY);}catch{}
     this.db.close();this.db=null;this.mode='local';this.revision=null;
     this.legacyRaw=this.storage.getItem(STORE_KEY);
     return copy;
    }
   }
  }
  const upgraded=await upgradePortfolioHistory(this.db,record.revision);
  const clean=await retirePortfolioCredentials(this.db,upgraded.revision);
  const model=restored(clean);
  this.rememberRecord(clean);
  return model;
 }
 /** New installations never write a portfolio to localStorage. The marker is
  * last; an interrupted identical blank commit can be resumed, not overwritten. */
 async initializeNew(deferNew){
  this.mode='idb'; // unavailable/quota/marker failures must never permit local saves
  return this.withLocalLock(async()=>{
   // Another tab may have initialized or created a legacy portfolio while waiting.
   const mode=this.storage.getItem(MODE_KEY);
   if(mode===MODE_VALUE)return this.initialize();
   if(mode!==null||this.storage.getItem(STORE_KEY)!==null)
    throw Error('Speichermodus wurde geändert. Bitte neu laden.');
   const db=await openPortfolioDB();
   try{
    const model=blankModel(),raw=backup(model,{includeHistory:true}),settings=portableSettings(model.settings);
    const existing=await readPortfolioRecord(db);
    // The app can remain read-only through onboarding and CSV analysis. Only a
    // verified absence in BOTH stores can enter this state. An active IDB marker
    // with a missing record still fails in initialize() above.
    if(deferNew&&!existing){
     if(this.storage.getItem(MODE_KEY)!==null||this.storage.getItem(STORE_KEY)!==null||
        this.storage.getItem(REVERT_INTENT_KEY)!==null)throw Error('Speichermodus wurde geändert. Bitte neu laden.');
     this.db=db;this.revision=null;this.pristine=true;
     rememberPristineOwner(this);
     return model;
    }
    // Only a save from an already active IDB writer sets this field, in the
    // same transaction as the portfolio. Staging and rollback never set it.
    if (existing?.confirmedActive === true && !existing.deleted) {
     restored(existing);
     if (this.storage.getItem(MODE_KEY) !== null ||
         this.storage.getItem(STORE_KEY) !== null ||
         this.storage.getItem(REVERT_INTENT_KEY) !== null) {
      throw Error('Speichermodus wurde geändert. Bitte neu laden.');
     }
     this.storage.setItem(MODE_KEY, MODE_VALUE);
     db.close();
     return this.initialize();
    }
    let record=existing;
    if(existing){
     if(existing.raw!==raw||JSON.stringify(existing.settings)!==JSON.stringify(settings))
      throw Error('IndexedDB enthält einen unbestätigten Datenstand. Keine automatische Überschreibung.');
    }else record=await commitPortfolioRecord(db,{expectedRevision:null,raw,settings});
    const check=await readPortfolioRecord(db);
    if(check?.revision!==record.revision||check.raw!==raw||JSON.stringify(check.settings)!==JSON.stringify(settings))
     throw Error('IndexedDB konnte nicht vollständig überprüft werden.');
    if(this.storage.getItem(MODE_KEY)!==null||this.storage.getItem(STORE_KEY)!==null)
     throw Error('Speichermodus wurde geändert. Bitte neu laden.');
    this.storage.setItem(MODE_KEY,MODE_VALUE);
    this.db=db;this.rememberRecord(check);
    return restored(check);
   }catch(error){db.close();throw error;}
  });
 }
 assertPristineMode(){
  if(!this.pristine||!this.db||this.revision!==null||this.storage.getItem(MODE_KEY)!==null||
     this.storage.getItem(STORE_KEY)!==null||this.storage.getItem(REVERT_INTENT_KEY)!==null)
   throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
 }
 async reload(){
  if(!this.isIndexedDB)return this.withLocalLock(()=>{retireLegacyProviderCredentials(this.storage);const m=load(this.storage);this.legacyRaw=this.storage.getItem(STORE_KEY);return m;});
  const current=await readPortfolioRecord(this.db);
  if(this.pristine){
   if(!current){this.assertPristineMode();return blankModel();}
   if(this.storage.getItem(MODE_KEY)!==MODE_VALUE)throw Error('Speichermodus wurde geändert. Bitte neu laden.');
  }
  if(!current)throw Error('Der aktive IndexedDB-Datensatz fehlt.');
  const upgraded=await upgradePortfolioHistory(this.db,current.revision);
  const clean=await retirePortfolioCredentials(this.db,upgraded.revision);
  const model=restored(clean);
  this.rememberRecord(clean);
  return model;
 }
 /** Read-only freshness check; never adopts a newer revision for stale writes. */
 async assertCurrent(){
  const mode=this.storage.getItem(MODE_KEY);
  if(this.pristine){
   this.assertPristineMode();
   if(await readPortfolioRecord(this.db))throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
   return;
  }
  if(this.isIndexedDB){
   if(mode!==MODE_VALUE||!this.db)throw Error('Speichermodus wurde geändert. Bitte neu laden.');
   const current=await readPortfolioRecord(this.db);
   if(!current||current.revision!==this.revision)throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
  }else if(mode===MODE_VALUE||this.legacyRaw===undefined||this.storage.getItem(STORE_KEY)!==this.legacyRaw){
   throw Error('Datenstand in einem anderen Tab geändert. Bitte neu laden.');
  }
 }
 // Legacy portfolios keep scanner progress in the current tab only.
 readEthereumCheckpoint(){
  if(!this.isIndexedDB)return undefined;
  if(!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)throw Error('cursor-portfolio-changed');
  return ethereumCheckpointRecord(this.db);
 }
 replaceEthereumCheckpoint(revision,expected,next){
  if(!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE||revision!==this.revision)throw Error('cursor-portfolio-changed');
  return ethereumCheckpointRecord(this.db,{revision,expected,next});
 }
 /** Read the committed export snapshot without advancing this tab's write revision. */
 async readForBackup(){
  if(this.pristine){await this.assertCurrent();return {model:blankModel()};}
  if(this.storage.getItem(MODE_KEY)!==MODE_VALUE||!this.db)
   throw Error('Speichermodus wurde geändert. Bitte neu laden.');
  const {record,importUndo}=await readPortfolioBackupRecord(this.db);
  return {model:restored(record),importUndo};
 }
 async readPlainExport(format='json'){
  const {db,revision}=this;
  if(!this.isIndexedDB||!db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Kein aktiver IndexedDB-Datenstand.');
  const result=await readPlainPortfolioExport(db,{expectedRevision:revision,format});
  if(this.db!==db||this.revision!==revision||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Datenstand geändert. Bitte neu laden.');
  return result;
 }
 async stageCSVImport(attempt){
  if(!this.isIndexedDB||this.storage.getItem(MODE_KEY)!==MODE_VALUE||!this.db)
   throw Error('Schnellimport benötigt den aktiven IndexedDB-Speicher.');
  await stageCSVImport(this.db,this.revision,attempt);
  this.csvImport={...attempt,state:'pending'};
 }
 async saveWalletLink(link,{confirmed=false,expectedRevision,action='add',expectedLink}={}){
  if(!this.isIndexedDB||!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Wallet-Verknüpfungen benötigen aktiven IndexedDB-Speicher.');
  if(this.revision!==expectedRevision)throw Error('Datenstand geändert. Wallet-Verknüpfung erneut prüfen.');
  const record=await commitWalletLink(this.db,{expectedRevision,link,confirmed,action,expectedLink});
  this.rememberRecord(record);
  return restored(record);
 }
 async saveETFPlan(plan,{confirmed=false,expectedRevision}={}){
  if(!this.isIndexedDB||!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Der geschützte ETF-Plan benötigt aktiven IndexedDB-Speicher.');
  if(this.revision!==expectedRevision)throw Error('Datenstand geändert. ETF-Plan erneut prüfen.');
  const record=await commitETFPlan(this.db,{expectedRevision,plan,confirmed});
  this.rememberRecord(record);
  return restored(record);
 }
 async save(model,{csvImport,bookingOperation,confirmedSetup,importUndo,trackImportBatch,confirmedRestore=false,plainRestore=false}={}){
  if(!this.isIndexedDB){
   if(bookingOperation)throw Error('Diese Buchungsaktion benötigt den aktiven IndexedDB-Speicher.');
   validateBackupImportUndo(importUndo);
   const draft=clone(model);
   return this.withLocalLock(()=>{
    if(this.storage.getItem(MODE_KEY)===MODE_VALUE)throw Error('Speichermodus wurde in einem anderen Tab geändert. Bitte neu laden.');
    if(this.legacyRaw===undefined||this.storage.getItem(STORE_KEY)!==this.legacyRaw)
     throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte Daten neu laden.');
    if(csvImport!==null&&this.legacyRaw&&!retainsObservations(JSON.parse(this.legacyRaw),draft))
     throw Error('Vorhandene Bestandsnachweise würden verloren gehen.');
    persist(draft,this.storage);
    this.legacyRaw=this.storage.getItem(STORE_KEY);
   });
  }
  if(!this.db)throw Error('IndexedDB-Verbindung geschlossen. Seite neu laden.');
  const draft=clone(model);
  const first=this.pristine;
  const commit=async()=>{
   if(first)this.assertPristineMode();
   else if(this.storage.getItem(MODE_KEY)!==MODE_VALUE||this.revision===null)throw Error('Speichermodus wurde geändert. Bitte neu laden.');
   const current=await commitPortfolioRecord(this.db,{
    expectedRevision:this.revision,raw:backup(draft,{includeHistory:true}),settings:draft.settings,
    confirmedActive:true,csvImport,bookingOperation,confirmedSetup,importUndo,trackImportBatch,confirmedRestore,plainRestore,firstImport:first&&bookingOperation?.kind==='import'
   });
   this.rememberRecord(current); // only after tx.oncomplete
   // A marker interruption must never turn a completed write into a retry.
   // initializeNew recovers this exact confirmedActive record on next startup.
   if(first){try{this.storage.setItem(MODE_KEY,MODE_VALUE);}catch{/* IDB is authoritative */}}
   if(trackImportBatch||confirmedRestore)return restored(current);
  };
  return first?this.withLocalLock(commit):commit();
 }
 async reverseImportBatch(batchId,expectedRevision,bookingOperation){
  if(!this.isIndexedDB||!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Die Stapelrücknahme benötigt den aktiven IndexedDB-Speicher.');
  if(expectedRevision!==this.revision)throw Error('Datenstand geändert. Bitte den Stapel erneut prüfen.');
  const current=await commitPortfolioRecord(this.db,{expectedRevision,bookingOperation,
   reverseImportBatchId:batchId,confirmedActive:true,csvImport:null});
  this.rememberRecord(current);
  return restored(current);
 }
 async removeItems(removal,operationId){
  if(!this.isIndexedDB||!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Löschen mit Rücknahme benötigt den aktiven IndexedDB-Speicher.');
  const record=await removePortfolioItems(this.db,{expectedRevision:this.revision,removal,operationId});
  this.rememberRecord(record);
  const model=restored(record);
  return model;
 }
 async previewSetupUndo(operationId){
  const revision=this.revision;
  const preview=await previewBookingUndo(this.db);
  if(preview.id!==operationId||preview.revision!==revision||this.revision!==revision)
   throw Error('Datenstand geändert. Rücknahme erneut prüfen.');
  return preview;
 }
 async undoBooking(operationId,preview){
  if(!this.isIndexedDB||!this.db||this.storage.getItem(MODE_KEY)!==MODE_VALUE)
   throw Error('Buchungsrücknahme benötigt den aktiven IndexedDB-Speicher.');
  if(preview&&(preview.id!==operationId||preview.revision!==this.revision))
   throw Error('Datenstand geändert. Rücknahme erneut prüfen.');
  const record=await undoPortfolioBooking(this.db,{expectedRevision:this.revision,operationId,
   confirmedLinkCount:preview?.removedLinks});
  this.rememberRecord(record);
  return restored(record);
 }
 async withLocalLock(action){
  if(typeof window!=='undefined'&&globalThis.navigator?.locks)return navigator.locks.request('foliolab-portfolio-write',action);
  if(typeof window!=='undefined')throw Error('Sicheres Speichern benötigt Web Locks. Bitte einen aktuellen Browser verwenden.');
  return action(); // synchronous in-memory adapters in Node tests
 }
 async migrate(model){return this.withLocalLock(()=>this.migrateLocked(model));}
 async migrateLocked(model){
  if(this.isIndexedDB)throw Error('IndexedDB ist bereits aktiv.');
  const original=this.storage.getItem(STORE_KEY);
  if(this.legacyRaw!==undefined&&original!==this.legacyRaw)
   throw Error('Das lokale Portfolio wurde in einem anderen Tab geändert. Bitte neu laden und die Migration erneut starten.');
  if(original!==null)safeImport(JSON.parse(original)); // reject corrupt source without rebuilding ID comparisons
  const db=await openPortfolioDB();
  try{
   const existing=await readPortfolioRecord(db);
   const portable=backup(model,{includeHistory:true}),preferences=portableSettings(model.settings);
   let record;
   if(existing?.deleted&&existing.raw===null){
    // A deliberate prior rollback/reset leaves an IDB tombstone. Only a NEW,
    // explicitly consented migration may supersede it at its exact revision.
    record=await commitPortfolioRecord(db,{
     expectedRevision:existing.revision,raw:portable,settings:preferences
    });
   }else if(existing){
    // Interrupted prior migration may be resumed only when its bytes and
    // credentials are exactly the same; never overwrite a different record.
    if(existing.raw!==portable||JSON.stringify(existing.settings)!==JSON.stringify(preferences))
     throw Error('IndexedDB enthält einen abweichenden Datenstand. Automatische Überschreibung verweigert.');
    record=existing;
   }else record=await commitPortfolioRecord(db,{
    expectedRevision:null,raw:portable,settings:preferences
   });
   const check=await readPortfolioRecord(db);
   if(check?.revision!==record.revision||check.raw!==portable||JSON.stringify(check.settings)!==JSON.stringify(preferences))
    throw Error('IndexedDB-Migration konnte nicht vollständig überprüft werden.');
   if(this.storage.getItem(STORE_KEY)!==original)
    throw Error('Das lokale Portfolio wurde während der Migration geändert. Wechsel abgebrochen; Originaldaten bleiben erhalten.');
   // Marker is the final cutover. A failed marker write leaves legacy canonical.
   this.storage.setItem(MODE_KEY,MODE_VALUE);
   this.db=db;this.rememberRecord(record);this.mode='idb';
  }catch(error){db.close();throw error;}
 }
 async historyOriginal(){
  if(!this.isIndexedDB)return this.storage.getItem(STORE_KEY+'-pre-journal-history');
  if(!this.db)return null;
  return (await readUnverifiedRecord(this.db,{historyOriginal:true}))?.raw??null;
 }
 async unverifiedBackup(){
  if(!this.isIndexedDB)throw Error('IndexedDB ist nicht geöffnet.');
  // Failed new-install verification may have closed the connection. Original
  // records must still be downloadable for the existing explicit recovery UI.
  if(!this.db)this.db=await openPortfolioDB();
  const record=await readUnverifiedRecord(this.db);
  if(record&&(record.schemaVersion===3||Object.hasOwn(record,'walletLinks')))
   throw Error('Geschützte Wallet-Verknüpfungen können nicht als Originaldatei ausgegeben werden.');
  return record;
 }
 async recoverFromBackup(model,expected,importUndo,{confirmedRestore=false}={}){
  return this.withLocalLock(async()=>{
   if(!this.isIndexedDB||!this.db)throw Error('IndexedDB ist nicht verfügbar.');
   const mode=this.storage.getItem(MODE_KEY),legacy=this.storage.getItem(STORE_KEY);
   if(mode!==MODE_VALUE&&(mode!==null||legacy!==null))
    throw Error('Speichermodus wurde geändert. Bitte neu laden.');
   const raw=backup(model,{includeHistory:true}),settings=portableSettings(model.settings);
   const recovered=await restoreDamagedRecord(this.db,{expected,raw,settings,importUndo,confirmedRestore});
   const check=await readPortfolioRecord(this.db);
   if(check?.revision!==recovered.revision||check.raw!==raw||JSON.stringify(check.settings)!==JSON.stringify(settings))
    throw Error('Wiederherstellung konnte nicht vollständig überprüft werden.');
   if(mode===null){
    // Explicit recovery of a record without a cutover marker; never adopt it
    // automatically or overwrite a concurrently created legacy portfolio.
    if(this.storage.getItem(MODE_KEY)!==null||this.storage.getItem(STORE_KEY)!==null)
     throw Error('Speichermodus wurde geändert. Bitte neu laden.');
    this.storage.setItem(MODE_KEY,MODE_VALUE);
   }
   this.rememberRecord(recovered);
   return recovered;
  });
 }
 async removeAll(){return this.withLocalLock(()=>this.removeAllLocked());}
 async removeAllLocked(){
  if(this.isIndexedDB){
   if(this.pristine)this.assertPristineMode();
   else if(this.revision===null||this.storage.getItem(MODE_KEY)!==MODE_VALUE)throw Error('Speichermodus wurde geändert. Bitte neu laden.');
   // A failed older rollback may have left a recovery intent. Never allow an
   // intentional delete-all tombstone to accidentally match that old intent.
   if(this.storage.getItem(REVERT_INTENT_KEY)!==null)
    this.storage.removeItem(REVERT_INTENT_KEY);
   if(this.storage.getItem(REVERT_INTENT_KEY)!==null)
    throw Error('Alter Rückwechsel-Marker konnte nicht entfernt werden. Löschung abgebrochen.');
   const record=await commitPortfolioRecord(this.db,{expectedRevision:this.revision,raw:null,settings:null});
   if(this.pristine)this.storage.setItem(MODE_KEY,MODE_VALUE);
   this.rememberRecord(record);
  }else{
   if(this.storage.getItem(MODE_KEY)===MODE_VALUE||this.storage.getItem(STORE_KEY)!==this.legacyRaw)
    throw Error('Portfolio wurde in einem anderen Tab geändert. Bitte neu laden.');
  }
  purgeLocalAppData(this.storage,{preserveStorageMode:this.isIndexedDB});
  this.legacyRaw=null;
 }
 async revert(model){return this.withLocalLock(()=>this.revertLocked(model));}
 async revertLocked(model){
  if(!this.isIndexedDB)throw Error('Es ist bereits lokale Speicherung aktiv.');
  const current=await readPortfolioRecord(this.db);
  if(current?.revision!==this.revision)throw Error('Ein anderer Tab hat den IndexedDB-Datensatz geändert. Zuerst neu laden.');
  if(current?.schemaVersion!==1||Object.hasOwn(model,'etfPlans'))throw Error('Geschütztes Portfolio benötigt IndexedDB.');
  const before=this.storage.getItem(STORE_KEY);
  const raw=JSON.stringify(storedPortfolio(clone(model)));
  const priorIntent=this.storage.getItem(REVERT_INTENT_KEY);
  this.storage.setItem(STORE_KEY,raw); // failure leaves IndexedDB canonical
  try{
   this.storage.setItem(REVERT_INTENT_KEY,JSON.stringify({
    revision:current.revision+1,fingerprint:localFingerprint(raw)
   }));
   const deleted=await commitPortfolioRecord(this.db,{expectedRevision:this.revision,raw:null,settings:null});
   this.rememberRecord(deleted);
  }catch(error){
   // The IDB transaction did not commit, so keep it as the canonical source.
   try{
    if(this.storage.getItem(STORE_KEY)===raw){
     if(before===null)this.storage.removeItem(STORE_KEY);
     else this.storage.setItem(STORE_KEY,before);
    }
    if(priorIntent===null)this.storage.removeItem(REVERT_INTENT_KEY);
    else this.storage.setItem(REVERT_INTENT_KEY,priorIntent);
   }catch{} // never overwrite the original transaction error
   throw error;
  }
  // A crash here leaves MODE_KEY and the exact recovery intent in place. The
  // next startup can finish the switch safely if local bytes still match.
  this.storage.removeItem(MODE_KEY);
  try{this.storage.removeItem(REVERT_INTENT_KEY);}catch{}
  this.mode='local';this.db.close();this.db=null;
  this.legacyRaw=this.storage.getItem(STORE_KEY);
 }
 close(){this.db?.close();this.db=null;}
}
