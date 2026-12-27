import {parseUnambiguousJSON} from './strict-json.js';
import {equalJSON,parseLinkedJSON,rejectConnectionCopies,validateLinkedPortfolio} from './complete-backup.js';
import {backup,defaultSettings,safeImport} from './model.js';
import {validateBackupImportUndo} from './atomic-storage.js';
import {portableWalletHistory} from './wallet-history-state.js';
import {writeBookingCSV} from './booking-csv.js';
import {assertLocalBackupFileSize} from './backup-limits.js';

export const PLAIN_BACKUP_NOTICE='Wallet-Verbindungen sind nicht enthalten. Nach der Wiederherstellung Wallets manuell neu verbinden.';
function blocked(){
 throw Error('Klartext-Export gestoppt. Wallet-Verbindungen und Finanzbelege lassen sich nicht sicher trennen. Bitte eine verschlüsselte Komplettsicherung verwenden.');
}

// Known structured material only. This is not a general free-text scrubber.
// Legacy wallets can determine ledger precision, opening rules and bridge
// identities. Never turn one into a manual balance by deleting fields.
function checkConnections(value,links){
 const roots=[value],pending=[[value,false,false]],seen=new WeakSet();
 while(pending.length){
  const [item,identity,solana]=pending.pop();
  if(typeof item==='string'){
   if(/[xyz]pub[1-9A-HJ-NP-Za-km-z]{90,120}/.test(item))blocked();
   // Historical identities and CSV keys can themselves contain JSON,
   // including escaped member names and nested, quoted JSON.
   const text=item.startsWith('id:')?item.slice(3):item;
   if(identity){
    if(/^(?:0x[a-f0-9]{40}|bc1[ac-hj-np-z02-9]{11,87}|[13r][a-km-zA-HJ-NP-Z1-9]{24,47})$/i.test(text.trim()))blocked();
    if(solana&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text.trim()))blocked();
   }
   if(!/^\s*[\[{"]/.test(text))continue;
   try{
    const nested=parseUnambiguousJSON(text,blocked);
    roots.push(nested);
    pending.push([nested,identity,solana]);
   }catch(error){
    if(!(error instanceof SyntaxError))blocked();
   }
  }else if(item&&typeof item==='object'){
   // IDB metadata may contain a structured-clone cycle or non-JSON object.
   const proto=Object.getPrototypeOf(item);
   if(seen.has(item)||!Array.isArray(item)&&proto!==Object.prototype&&proto!==null)blocked();
   seen.add(item);
   // A walletHoldingKey tuple can itself be a JSON member name. Keep
   // identity context through all layers, even without a current link.
   const holding=Array.isArray(item)&&item.length===4&&['btc','btc-hd','evm','erc20'].includes(item[0])&&
    (item[1]===null||Number.isSafeInteger(item[1]));
   for(const key of Object.keys(item)){
    if(/^(?:walletLinks?|linkCount|etfProtected|address|walletAddress|[xyz]pub|recipient|destination|accountIdentity)$/i.test(key)||
       key==='wallet'&&item[key]!=null)blocked();
    const field=key==='walletKey'||key==='walletId'||key==='accountId';
    pending.push([key,identity,solana],[item[key],identity||field||holding&&key==='2',
     solana||field&&(item.chain==='sol'||item.network==='solana')]);
   }
  }
 }
 try{rejectConnectionCopies(roots,links);}catch{blocked();}
}

// Only the established export scope may differ. Check the original before
// omitting settings, retired totals or optional history, then exercise the
// actual restore normalization on what would leave this device.
function project(source,includeHistory){
 if(Object.hasOwn(source,'importUndo'))blocked();
 const model=safeImport(source);
 const data=JSON.parse(backup(model,{includeHistory:true,omitRetiredTotals:true}));
 const settings={...defaultSettings(),allocationPlan:source.settings?.allocationPlan??null};
 const {snapshots,...original}=source;
 if(!equalJSON({...original,settings},data))blocked();
 if(!includeHistory)delete data.walletHistory;
 const restored=safeImport(data,{migrate:true});
 if(!equalJSON(data,JSON.parse(backup(restored,{includeHistory,omitRetiredTotals:true}))))blocked();
 return {data,model:restored};
}

// Match linkedEconomicData used at proof issuance. Resume checkpoints
// were scanned above and are not part of the financial proof.
function proofState(data){
 return data.walletHistory?{...data,walletHistory:portableWalletHistory(data.walletHistory)}:data;
}

// Accept committed, canonical economic JSON (including history) or its
// local equivalent. IDB callers must use readPlainPortfolioExport so the
// private link list and active Undo come from the same readonly transaction.
export function projectPlainBackup({raw,settings,walletLinks,importUndo},format='json'){
 if(!['json','migration','booking-csv'].includes(format))throw Error('Unbekanntes Klartextformat.');
 const portfolio=parseLinkedJSON(raw),links=walletLinks??[];
 const undo=importUndo===undefined?undefined:{version:1,operation:structuredClone(importUndo.operation),
  before:parseLinkedJSON(importUndo.raw),proof:importUndo.proof};
 checkConnections({portfolio,settings,undo},links);
 if(walletLinks!==undefined){
  validateLinkedPortfolio(proofState(portfolio),walletLinks,undo&&{...undo,before:proofState(undo.before)});
 }else if(undo?.proof!==undefined)blocked();
 const includeHistory=format!=='json';
 const {data,model}=project(portfolio,includeHistory);
 if(undo){
  const {operation}=undo;
  if(Object.keys(operation).some(k=>!['kind','id','createdAt','count','immediate','bookingId'].includes(k))||
     operation.createdAt>Date.now()||!equalJSON(portfolio.etfPlan,undo.before.etfPlan))blocked();
  const {data:before}=project(undo.before,includeHistory);
  data.importUndo={version:1,operation,before};
  validateBackupImportUndo(data.importUndo);
  safeImport(data,{migrate:true});
 }
 checkConnections(data,links);
 if(format==='booking-csv'){
  return writeBookingCSV(model,{checkProjection:rows=>checkConnections(rows,links)});
 }
 assertLocalBackupFileSize(new TextEncoder().encode(JSON.stringify(data)).length);
 return data;
}
