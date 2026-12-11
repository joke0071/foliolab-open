import {rebuildAssets} from './assets.js';
import {deletedImportFingerprint,flatexCashReimportProof,importSourceKey,importWasDeleted,nativeBankSourceKey,sourceDigest,sourceUnmodified} from './import-identity.js';
import {rebuildJournalPositions,replayJournalQuantities} from './transactions.js';

const noId='Keine eindeutige Stapel-ID vorhanden. Dieser Import kann nicht selektiv zurückgenommen werden.';
const shared='Der Stapel hat bereits vorhandene Buchungen, Belege oder Zuordnungen geändert.';
const unsupported='Für diesen Stapel ist keine eindeutige Umkehr der Buchungswirkungen belegt.';
const altered='Buchungen, Konten oder Quellzuordnungen des Stapels wurden geändert oder fehlen.';
const dependent='Eine spätere Buchung verwendet den Bestand, die Zuordnung oder FIFO-Lots dieses Stapels.';
const structuralTypes=new Set(['split','isin_change','flatex_cancellation','correction','ticker_change','legacy-opening','booking-management-audit']);
const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
const sorted=values=>[...values].sort();
const index=(rows,key='id')=>new Map(rows.map(row=>[row[key],row]));
const keyed=(rows,ids)=>ids.map(id=>rows.get(id)??null);
const emptyState=()=>({version:1,bindings:[],links:[]});

function selection(model,batch){
 const state=model.csvSourceState??emptyState(),bookingIds=new Set(batch.bookings);
 const bookings=keyed(index(model.bookings),batch.bookings);
 if(bookings.some(b=>!b?.journalEntryId))return null;
 const journalIds=new Set(bookings.map(b=>b.journalEntryId));
 if(journalIds.size!==bookings.length)return null;
 const journal=keyed(index(model.journalEntries),sorted(journalIds));
 if(journal.some(entry=>!entry)||model.bookings.some(b=>!bookingIds.has(b.id)&&journalIds.has(b.journalEntryId)))return null;
 const positionIds=new Set(journal.flatMap(entry=>entry.postings.map(post=>post.positionId).filter(Boolean)));
 const openings=keyed(index(model.openingPositions,'positionId'),sorted(positionIds));
 const positions=keyed(index(model.positions),sorted(positionIds));
 if(positions.some(p=>!p||p.wallet?.enabled))return null;
 const accountIds=new Set([...positions.map(p=>p.accountId),
  ...bookings.map(b=>b.accountId),...journal.flatMap(entry=>entry.postings.map(post=>post.accountId).filter(Boolean))]);
 const accounts=keyed(index(model.accounts),sorted(accountIds));
 if(accounts.some(a=>!a))return null;
 const bindings=batch.bindings?keyed(index(state.bindings,'key'),batch.bindings):
  state.bindings.filter(binding=>positionIds.has(binding.positionId)||!binding.positionId&&accountIds.has(binding.accountId))
   .sort((a,b)=>a.key.localeCompare(b.key));
 const links=state.links.filter(link=>bookingIds.has(link.bookingId)).sort((a,b)=>a.key.localeCompare(b.key));
 const flows=model.externalCashFlows.filter(flow=>bookingIds.has(flow.id)||journalIds.has(flow.id));
 const proof=sourceDigest(JSON.stringify([bookings,journal,links,bindings,flows,openings,
  positions.map(p=>[p.id,p.accountId,p.providerId,p.kind,p.currency,p.isin,p.symbol,p.coinId,p.economicRole,p.valuationMode,p.representedByPositionId,p.managementSource]),
  accounts.map(a=>[a.id,a.providerId,a.type,a.currency])]));
 return {bookings,bookingIds,journal,journalIds,positions,positionIds,accounts,bindings,proof};
}

function additions(before,after,key='id'){
 const previous=index(before,key),next=index(after,key);
 if(before.some(row=>changed(row,next.get(row[key]))))return null;
 return after.filter(row=>!previous.has(row[key]));
}

function hasUnprovenMembers(part,after){
 const journal=index(part.journal),positions=index(part.positions);
 return part.bookings.some(b=>{
  const entry=journal.get(b.journalEntryId);
  return positions.get(b.positionId)?.accountId!==b.accountId||
   !b.importSource||!(b.importSource.externalId||b.importSource.fileId)||
   !sourceUnmodified({journalEntries:[entry]},b)||importWasDeleted(after,b.importSource,b.importFingerprint)||
   b.transferMatch||b.netSettlement||b.netFunding||b.flatexCancellation||
   entry.opening||structuralTypes.has(entry.type)||
   [entry.flatexOrderCashBookingId,entry.flatexOrderTradeBookingId].some(id=>id&&!part.bookingIds.has(id))||
   entry.postings.some(post=>post.positionId&&positions.get(post.positionId)?.accountId!==post.accountId);
 });
}

/** Keep membership evidence with the financial data, without a prior portfolio or local revision. */
export function recordImportBatch(before,after,{id,createdAt:at}){
 const state=after.csvSourceState??emptyState(),prior=before.csvSourceState??emptyState();
 const bookings=additions(before.bookings,after.bookings),journal=additions(before.journalEntries,after.journalEntries);
 const flows=additions(before.externalCashFlows,after.externalCashFlows),links=additions(prior.links,state.links,'key');
 const bindings=additions(prior.bindings,state.bindings,'key');
 const openings=additions(before.openingPositions,after.openingPositions,'positionId');
 const ids=sorted(bookings?.map(b=>b.id)??[]);
 const previousBookingIds=new Set(before.bookings.map(b=>b.id));
 const batch={id,at,count:after.bookings.filter(b=>!previousBookingIds.has(b.id)).length};
 const part=ids.length?selection(after,{bookings:ids}):null;
 if(!bookings||!journal||!flows||!links||!bindings||!openings||
  changed(prior.deleted,state.deleted)||changed(before.purchaseEvidence,after.purchaseEvidence)||
  changed(before.walletHistory,after.walletHistory)||changed(before.flatexNetRemovals,after.flatexNetRemovals)||
  changed(before.bookingPresentation,after.bookingPresentation)){
  batch.blocked='shared';
 }else if(!part||journal.length!==part.journal.length||hasUnprovenMembers(part,after)||
  flows.some(flow=>!part.bookingIds.has(flow.id)&&!part.journalIds.has(flow.id))||
  links.some(link=>!part.bookingIds.has(link.bookingId))||
  openings.some(opening=>opening.quantityExact!=='0')){
  batch.blocked='unsupported';
 }else{
  batch.bookings=ids;
  batch.bindings=part.bindings.map(binding=>binding.key);
  batch.proof=part.proof;
 }
 after.version=6;
 after.csvSourceState={...state,batches:[...(prior.batches??[]),batch]};
 return after;
}

export function hasUnidentifiedImports(model){
 const known=new Set(model.csvSourceState?.batches?.flatMap(batch=>batch.bookings??[])??[]);
 const knownJournal=new Set();
 for(const booking of model.bookings){
  if(known.has(booking.id))knownJournal.add(booking.journalEntryId);
  else if(booking.importSource||booking.importFingerprint)return true;
 }
 return model.journalEntries.some(entry=>entry.source==='csv'&&!knownJournal.has(entry.id));
}

function conflictingSources(model,part){
 const keys=source=>[deletedImportFingerprint(source),importSourceKey(source),nativeBankSourceKey(source)].filter(Boolean);
 const fingerprints=new Set(part.bookings.flatMap(b=>keys(b.importSource)));
 const groups=new Set(part.journal.map(entry=>entry.transferGroupId).filter(Boolean));
 const evidence=new Set(part.journal.flatMap(entry=>entry.evidenceIds??[]));
 return model.csvSourceState?.cashReimports?.some(([key])=>fingerprints.has(key))||
  model.bookings.some(b=>!part.bookingIds.has(b.id)&&b.importSource&&keys(b.importSource).some(key=>fingerprints.has(key)))||
  model.journalEntries.some(entry=>!part.journalIds.has(entry.id)&&(
   groups.has(entry.transferGroupId)||entry.evidenceIds?.some(id=>evidence.has(id))||
   entry.krakenMixedAllocation?.predecessorIds.some(id=>part.journalIds.has(id))||
   evidence.has(entry.krakenFiatExchange?.predecessorFeeId)||
   part.bookingIds.has(entry.flatexOrderCashBookingId)||part.bookingIds.has(entry.flatexOrderTradeBookingId)||
   [entry.managementAudit,entry.krakenWithdrawal,entry.bitpandaWithdrawal]
    .some(audit=>audit?.originals?.some(original=>part.bookingIds.has(original.booking.id)))));
}

function retainedFifo(model,ignored,laterOrigins){
 const usages=new Map();
 const replay=replayJournalQuantities(model,{includeCosts:true,onLotUse:(entry,lots)=>{
  if(ignored.has(entry.id))return;
  const legs=usages.get(entry.id)??[];
  legs.push(lots.map(lot=>[lot.origin,lot.date,lot.sequence,lot.sourceTime??null,lot.unsequenced??false,
   String(lot.quantity),lot.cost===null?null:String(lot.cost)]));
  usages.set(entry.id,legs);
 }});
 if(!replay.ok)throw Error(dependent);
 const lots=[...replay.costs].map(([id,position])=>[id,position.lots.filter(lot=>laterOrigins.has(lot.origin))]);
 return [[...usages].sort(([a],[b])=>a.localeCompare(b)),lots];
}

// Earlier flatex EUR cash rows can be replayed from their original export.
// Retain only hashes, and never use this route for a settlement or transfer.
function permitCashReimport(draft,part){
 const positions=index(part.positions),journal=index(part.journal);
 const permissions=new Map(draft.csvSourceState.cashReimports??[]);
 for(const booking of part.bookings){
  const source=booking.importSource,entry=journal.get(booking.journalEntryId);
  const position=positions.get(booking.positionId);
  if(!source.sourceId.startsWith('flatex-native-v1:account:')||position.kind!=='cash'||position.currency!=='EUR'||
   !['deposit','withdraw','dividend','interest','fee','tax'].includes(booking.type)||
   entry.status!=='recorded'||entry.flatexOrderTradeBookingId||entry.transferGroupId)continue;
  const payload=JSON.parse(source.sourcePayload);
  if(Object.keys(payload).join(',')!=='sourceEvidence')continue;
  const key=deletedImportFingerprint(source),proof=flatexCashReimportProof(draft,
   {...source,payloadDigest:payload.sourceEvidence.payloadDigest},position);
  permissions.set(key,proof);
 }
 if(permissions.size)draft.csvSourceState.cashReimports=[...permissions];
}

export function previewImportBatchUndo(model,id){
 const batch=model.csvSourceState?.batches?.find(record=>record.id===id);
 const blocked=reason=>({batch,reason});
 if(!batch)return blocked(noId);
 if(batch.blocked)return blocked(batch.blocked==='shared'?shared:unsupported);
 const part=selection(model,batch);
 if(!part||part.proof!==batch.proof||hasUnprovenMembers(part,model)||
  model.bookingPresentation?.archivedIds.some(id=>part.bookingIds.has(id)))return blocked(altered);
 if(conflictingSources(model,part))return blocked('Quellbelege oder Transferzuordnungen werden mit anderen Buchungen gemeinsam genutzt.');
 const firstSequenceByPosition=new Map(),mixedByPosition=new Map();
 for(const entry of part.journal)for(const post of entry.postings){
  firstSequenceByPosition.set(post.positionId,Math.min(entry.sequence,firstSequenceByPosition.get(post.positionId)??Infinity));
  if(entry.krakenMixedAllocation)mixedByPosition.set(post.positionId,
   Math.min(entry.sequence,mixedByPosition.get(post.positionId)??Infinity));
 }
 if(model.journalEntries.some(entry=>!part.journalIds.has(entry.id)&&entry.postings.some(post=>post.positionId&&
  (entry.sequence>mixedByPosition.get(post.positionId)||entry.krakenMixedAllocation&&entry.sequence>firstSequenceByPosition.get(post.positionId)))))
  return blocked(dependent);
 const dates=part.journal.map(entry=>entry.date).sort(),firstByPosition=new Map();
 for(const entry of part.journal)for(const post of entry.postings){
  if(post.positionId&&(!firstByPosition.has(post.positionId)||entry.date<firstByPosition.get(post.positionId)))
   firstByPosition.set(post.positionId,entry.date);
 }
 if(model.journalEntries.some(entry=>!part.journalIds.has(entry.id)&&
  entry.postings.some(post=>firstByPosition.has(post.positionId)&&entry.date>=firstByPosition.get(post.positionId)&&
   (structuralTypes.has(entry.type)||post.uncovered))))return blocked(dependent);
 const draft=structuredClone(model);
 draft.bookings=draft.bookings.filter(b=>!part.bookingIds.has(b.id));
 draft.journalEntries=draft.journalEntries.filter(entry=>!part.journalIds.has(entry.id));
 draft.externalCashFlows=draft.externalCashFlows.filter(flow=>!part.bookingIds.has(flow.id)&&!part.journalIds.has(flow.id));
 draft.csvSourceState.links=draft.csvSourceState.links.filter(link=>!part.bookingIds.has(link.bookingId));
 draft.csvSourceState.batches=draft.csvSourceState.batches.filter(record=>record.id!==id);
 try{
  const firstSequence=Math.min(...part.journal.map(entry=>entry.sequence));
  const laterJournals=new Set(model.journalEntries.filter(entry=>!part.journalIds.has(entry.id)&&entry.sequence>firstSequence).map(entry=>entry.id));
  const laterOrigins=new Set([...laterJournals,...model.bookings.filter(b=>laterJournals.has(b.journalEntryId)).map(b=>b.id)]);
  const before=retainedFifo(model,part.journalIds,laterOrigins);
  rebuildJournalPositions(draft,[...part.positionIds]);
  if(changed(before,retainedFifo(draft,new Set(),laterOrigins)))return blocked(dependent);
 }catch(error){
  if(/Negativ|Bestand|FIFO/i.test(error.message))return blocked(dependent);
  return blocked(altered);
 }
 permitCashReimport(draft,part);
 rebuildAssets(draft);
 const affected=index(draft.positions),accounts=index(part.accounts);
 const balances=part.positions.map(p=>({name:p.name,account:accounts.get(p.accountId).name,unit:p.kind==='cash'?p.currency:p.symbol||'Stück',
  before:p.quantityExact,after:affected.get(p.id).quantityExact}));
 return {batch,draft,from:dates[0],to:dates.at(-1),balances};
}
