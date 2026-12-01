import {sourceDigest} from './import-identity.js';
import {units,exact} from './decimal.js';
import {captureOpenings,nextJournalSequence,validCalendarDate} from './transactions.js';

export const JOURNAL_HISTORY_VERSION=1;
const totalLists=['snapshots','checkpoints','stichtage'];

export function omitLegacyPortfolioTotals(data){
 for(const field of totalLists)delete data[field];
 return data;
}

export const isDerivedQuoteText=value=>/stichtag|abgeleit/i.test(String(value??''));
export const normalizeLegacyQuoteText=value=>typeof value==='string'?value.replace(/stichtag/gi,'Bewertungstag'):value;

function totalValue(row){
 if(!row||typeof row!=='object'||!validCalendarDate(row.date))return null;
 const value=row.totalEURExact??row.total??row.valueEUR??row.value;
 if(!['number','string'].includes(typeof value)||String(value).trim()==='')return null;
 try{return exact(units(value));}catch{return null;}
}

/** Inspect only retired fields at the portfolio root. Embedded proofs are opaque. */
export function removeLegacyPortfolioTotals(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Datei ist kein unterstütztes FolioLab-Backup.');
 if(raw.journalHistoryVersion!==undefined&&raw.journalHistoryVersion!==JOURNAL_HISTORY_VERSION)
  throw Error('Unbekannte Version der Verlaufsmigration.');
 const data={...raw,snapshots:[]};
 const identified=new Map(),valuesByDay=new Map(),priorLists=new Set();
 let count=0,ambiguous=false;
 for(const name of totalLists){
  if(name!=='snapshots')delete data[name];
  if(!Object.hasOwn(raw,name))continue;
  const list=raw[name];
  if(!Array.isArray(list)){ambiguous=true;continue;}
  if(!list.length)continue;
  const normalized=list.map(row=>({row,value:totalValue(row)}));
  if(normalized.some(({value})=>value===null)){ambiguous=true;continue;}
  const signature=JSON.stringify(normalized.map(({row,value})=>[row.id??null,row.date,value,row]).map(x=>JSON.stringify(x)).sort());
  if(priorLists.has(signature))continue;
  priorLists.add(signature);
  const localDays=new Map();
  for(const {row,value} of normalized){
   const id=typeof row.id==='string'&&row.id?row.id:null;
   const fingerprint=JSON.stringify([row.date,value]);
   const previouslySeen=Boolean(id&&identified.has(id));
   if(previouslySeen&&identified.get(id)!==fingerprint)ambiguous=true;
   if(previouslySeen)continue;
   const previous=valuesByDay.get(row.date);
   if(previous&&(!id||previous.has(null)))ambiguous=true;
   if(id)identified.set(id,fingerprint);
   if(!localDays.has(row.date))localDays.set(row.date,new Set());
   localDays.get(row.date).add(id);
   count++;
  }
  for(const [date,ids] of localDays){
   const previous=valuesByDay.get(date)??new Set();
   valuesByDay.set(date,new Set([...previous,...ids]));
  }
 }
 if(raw.bookingPresentation?.version===2){
  const archive=raw.bookingPresentation;
  if(!Array.isArray(archive.archivedIds)||!Array.isArray(archive.referenceArchivedIds)||
   Object.keys(archive).sort().join(',')!=='archivedIds,referenceArchivedIds,version')throw Error('Buchungsarchiv ist beschädigt.');
  if(archive.archivedIds.length)data.bookingPresentation={version:1,archivedIds:archive.archivedIds};
  else{
   delete data.bookingPresentation;
   if(data.version===4)data.version=3;
  }
 }
 return {data,skipped:ambiguous?null:count};
}

export function migrateOpeningBalances(model){
 const managed=new Set(model.journalEntries.flatMap(entry=>entry.postings.map(post=>post.positionId)));
 const protectedIds=new Set(model.bookings.filter(row=>row.netSettlement||row.netFunding||row.netReconciliation||row.flatexCancellation)
  .flatMap(row=>[row.positionId,row.cashPositionId,row.targetPositionId]));
 const unused=new Set(model.positions.filter(p=>!p.wallet?.enabled&&!managed.has(p.id)).map(p=>p.id));
 captureOpenings(model,{positionIds:unused});
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 let sequence=nextJournalSequence(model);
 for(const opening of model.openingPositions){
  const position=positions.get(opening.positionId);
  if(!position||position.wallet?.enabled||protectedIds.has(position.id))continue;
  if(units(opening.quantityExact)===0n&&opening.realizedPnLExact===null&&opening.costBasisExact===null)continue;
  const id='legacy-opening:'+sourceDigest(position.id);
  if(model.journalEntries.some(entry=>entry.id===id))throw Error('Doppelte Eröffnungsidentität bei der Altbestandsmigration.');
  model.journalEntries.push({
   id,type:'legacy-opening',date:opening.asOf,sequence:sequence++,source:'migration',
   legacyOpening:{costBasisExact:opening.costBasisExact,realizedPnLExact:opening.realizedPnLExact},
   postings:[{id:id+':quantity',role:'nonmonetary',positionId:position.id,accountId:position.accountId,
    quantityDeltaExact:opening.quantityExact,amountBookEURExact:'0'}],
  });
  opening.quantityExact='0';
  opening.costBasisExact=null;
  opening.realizedPnLExact=null;
 }
 model.journalHistoryVersion=JOURNAL_HISTORY_VERSION;
 return model;
}

export function skippedTotalMessage(skipped,{empty=false}={}){
 if(skipped===0)return '';
 const counts=skipped===null?'Frühere Gesamtwerte wurden übersprungen. Ihre Anzahl ist nicht eindeutig bestimmbar.':
  skipped===1?'1 früherer Gesamtwert wurde übersprungen.':skipped+' frühere Gesamtwerte wurden übersprungen.';
 return 'Import abgeschlossen. '+counts+' Deinen Verlauf berechnet FolioLab aus Anlagen und Buchungen.'+
  (empty?' Das Backup enthält keine Buchungen oder Anlagen für einen Verlauf.':'');
}
