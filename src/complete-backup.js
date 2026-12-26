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
import {defaultSettings,assertDataVersion,storedPortfolio,ETF_DATA_VERSION} from './model.js';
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
