import {previewPortfolioRemoval} from './portfolio-removal.js';
/** #165 phase 1: read-only provenance and transient selection. No mutation API. */
import {bookingHistoryRows,setArchivePresentation} from './booking-history.js';
import {ledgerQuantityAudit} from './transactions.js';
import {updatePositionSelection,positionSelectionSummary} from './position-selection.js';

function unique(items,label){
 if(!Array.isArray(items))throw Error(label+' fehlen.');
 const seen=new Set();for(const item of items){if(typeof item?.id!=='string'||!item.id||seen.has(item.id))throw Error(label+' sind nicht eindeutig.');seen.add(item.id);}
}
function rows(model){
 unique(model?.bookings,'Buchungen');unique(model?.journalEntries,'Journal');unique(model?.positions,'Positionen');
 const result=bookingHistoryRows(model);unique(result,'Buchungsansicht');return result;
}
/** Reuse the existing stable-ID selection engine, including explicit global consent. */
export function updateBookingSelection(model,selectedIds,action){
 return updatePositionSelection({positions:rows(model)},selectedIds,action);
}
export function bookingSelectionSummary(model,selectedIds,matchingIds){
 return positionSelectionSummary({positions:rows(model)},selectedIds,matchingIds);
}
export function reviewBookingSelection(model,selectedIds,matchingIds){
 const items=rows(model),summary=positionSelectionSummary({positions:items},selectedIds,matchingIds);
 if(summary.requiresRefresh)throw Error('Buchungsauswahl veraltet. Neu prüfen.');
 let ledgerIssue=null;try{if(!ledgerQuantityAudit(model).ok)ledgerIssue='Bestand und Journal stimmen nicht überein.';}catch{ledgerIssue='Journalverlauf ist nicht vollständig prüfbar.';}
 const selected=new Set(selectedIds);
 return {kind:'booking-management-review',version:1,writeEnabled:false,summary,
  items:items.filter(b=>selected.has(b.id)).map(b=>{
   const original=model.bookings.find(x=>x.id===b.id),entry=model.journalEntries.find(e=>e.id===(b.journalEntryId??b.id));
   const position=model.positions.find(p=>p.id===b.positionId),categories=[];
   if(original?.importSource||original?.importFingerprint||entry?.source==='csv')categories.push('import');
   if(original?.transferMatch||['transfer','swap','merger'].includes(b.type)||entry?.status==='matched-internal-transfer')categories.push('linked');
   if(!original||['correction','adjust'].includes(b.type))categories.push('technical');
   if(position?.wallet?.enabled||position?.wallet?.address||position?.wallet?.xpub||entry?.source==='wallet'||entry?.source==='blockchain')categories.push('wallet');
   if(!categories.length)categories.push(original&&entry?.source==='manual'?'manual':'unknown');
   const reasons=[];
   if(ledgerIssue)reasons.push(ledgerIssue);
   if(!position)reasons.push('Zugeordnete Position fehlt.');
   if(!entry)reasons.push('Zugehöriger Journalnachweis fehlt.');
   if(entry&&model.bookings.filter(x=>(x.journalEntryId??x.id)===entry.id).length>1)reasons.push('Journal wird von mehreren Buchungen referenziert.');
   const messages={import:'Importherkunft erhalten; selektive Rücknahme ist noch nicht nachgewiesen.',linked:'Wirtschaftlich verknüpfter Vorgang; gemeinsame Auswirkungen zuerst prüfen.',technical:'Technischer Bestandsabgleich; keine direkte Entfernung von Journalpostings.',wallet:'Wallet-/Blockchain-Nachweis; kein manueller Eingriff ohne Replayvertrag.',unknown:'Herkunft ist nicht belegt.',manual:'Korrektur und Rücknahme benötigen einen geprüften Auswirkungen- und Commitvertrag.'};
   reasons.push(...categories.map(c=>messages[c]));
   return {id:b.id,positionId:b.positionId,journalEntryId:entry?.id??null,categories,approvedActions:[],reasons};
  })};
}

// Economic edits require a complete, independently balanced EUR journal.
import {captureOpenings,validCalendarDate,validateJournalEntry,nextJournalSequence,rebuildJournalPositions,openingTerms} from './transactions.js';
import {units,exact,mul} from './decimal.js';
import {safeImport,totalExactEUR} from './model.js';
import {sourceDigest,provenCashImport,provenGenericTrade,importSourceKey,importedFundSaleSettlement,recordedEURPurchaseWithFee} from './import-identity.js';
const cashTypes=new Set(['deposit','withdraw','dividend','interest','fee','tax']);
const clone=x=>structuredClone(x);
const raw=x=>JSON.stringify(x);
const costUnits=value=>{
 if(!['string','number'].includes(typeof value)||String(value).trim()==='')return null;
 try{return units(value);}catch{return null;}
};
function references(value,ids,guard={nodes:0},depth=0){
 if(++guard.nodes>200000||depth>64)throw Error('Referenzprüfung überschreitet das sichere Prüflimit.');
 if(value==null)return false;
 if(typeof value==='string'){
  if(ids.some(id=>value.includes(id)))return true;
  const text=value.trim();
  if(['{','[','"'].includes(text[0])){
   let decoded;
   try{decoded=JSON.parse(text);}catch{
    if(value.includes('\\u'))throw Error('Codierte Referenzdaten sind nicht vollständig lesbar. Keine Änderungsfreigabe.');
    return false; // Ordinary bracketed notes are not serialized references.
   }
   return references(decoded,ids,guard,depth+1);
  }
  if(value.includes('\\u'))throw Error('Ungeklärte codierte Referenzdaten. Keine Änderungsfreigabe.');
  return false;
 }
 if(typeof value!=='object')return false;
 return Object.entries(value).some(([k,v])=>references(k,ids,guard,depth+1)||references(v,ids,guard,depth+1));
}
const bookingKeys=new Set('id type date positionId accountId positionName quantity quantityExact unitPrice feeEUR taxEUR fxRate fxRateDate fxSource amountEUR amountExactEUR targetPositionId external notes journalEntryId cashPositionId reconciliationStatus opening newSymbol newIsin targetQuantityExact ratioNumerator ratioDenominator importSource importFingerprint transferMatch'.split(' '));
const journalKeys=new Set('id type date recordedAt sequence postings cashPositionId status source opening'.split(' '));
const postingKeys=new Set('id role positionId accountId quantityDeltaExact amountBookEURExact'.split(' '));
function referenceReasons(model,b,e){
 const reasons=[];
 if(Object.keys(b).some(k=>!bookingKeys.has(k))||Object.keys(e).some(k=>!journalKeys.has(k))||e.postings.some(p=>Object.keys(p).some(k=>!postingKeys.has(k))))reasons.push('Unbekannte Buchungs- oder Journalfelder: Referenzkette zuerst klären.');
 const history=model.journalEntries.filter(j=>j.type==='booking-management-audit'&&j.managementAudit.originals.some(o=>o.booking.id===b.id));
 if(history.length){
  const lastSequence=Math.max(...history.map(j=>j.sequence)),latest=history.filter(j=>j.sequence===lastSequence);
  const sorted=v=>raw(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)));
  const last=latest[0],index=last.managementAudit.originals.findIndex(o=>o.booking.id===b.id),after=last.managementAudit.afterBookings[index];
  if(latest.length!==1||!after||sorted(after)!==sorted(b))reasons.push('Gespeicherte Änderungskette passt nicht zum aktuellen Vorgang.');
 }
 const targets=[b.id,e.id,...e.postings.map(p=>p.id)];
 // Validated archive IDs are presentation references, never economic dependencies.
 const sourceState=model.csvSourceState;
 const rest={...model,bookingPresentation:undefined,csvSourceState:sourceState?{...sourceState,links:sourceState.links.filter(link=>link.bookingId!==b.id)}:undefined,
  bookings:model.bookings.filter(x=>x.id!==b.id),journalEntries:model.journalEntries.filter(x=>x.id!==e.id&&x.type!=='booking-management-audit'),externalCashFlows:model.externalCashFlows.filter(x=>x.id!==b.id)};
 if(references(rest,targets))reasons.push('Weitere gespeicherte Referenzen verhindern eine isolierte Änderung.');
 return reasons;
}
const importFileKey=b=>JSON.stringify([b.importSource?.sourceId,b.accountId,b.importSource?.fileId]);

function originalCorrectionSource(model,booking){
 if(booking?.importSource?.ownership!=='manual')return null;
 const preceding=model.journalEntries.findLast(entry=>entry.type==='booking-management-audit'&&
  entry.managementAudit.version===2&&entry.managementAudit.afterBookings.some(row=>row?.id===booking.id));
 if(!preceding)return null;
 const i=preceding.managementAudit.afterBookings.findIndex(row=>row?.id===booking.id);
 const canonical=value=>raw(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)));
 return canonical(preceding.managementAudit.afterBookings[i])===canonical(booking)?preceding.managementAudit.originals[i]:null;
}

function manualReplayTrade(model,booking,journal,position){
 const correction=originalCorrectionSource(model,booking);
 if(!booking||!journal||!(journal.source==='manual'&&!booking.importSource&&!booking.importFingerprint||
  !(position?.kind==='fund'&&booking.type==='sell')&&(provenGenericTrade(booking,journal)||
   correction&&provenGenericTrade(correction.booking,correction.journal)))||
  !['buy','sell'].includes(booking.type)||booking.type!==journal.type||booking.date!==journal.date||
  !position||!['stock','etf','fund'].includes(position.kind)||position.currency!=='EUR'||
  position.accountId!==booking.accountId||booking.targetPositionId||booking.transferMatch||
  booking.external!==false||booking.fxRate!==1||booking.costsVerified===false||
  model.externalCashFlows.some(flow=>flow.id===booking.id))return null;
 const cash=booking.cashPositionId?model.positions.find(p=>p.id===booking.cashPositionId):null;
 if(journal.cashPositionId!==(cash?.id??null)||booking.cashPositionId!==(cash?.id??null)||
  journal.status!==(cash?'recorded':'unresolved-clearing')||
  (cash&&(cash.kind!=='cash'||cash.currency!=='EUR'||cash.wallet?.enabled||cash.representedByPositionId)))return null;
 const qty=costUnits(booking.quantityExact),price=costUnits(booking.unitPrice),gross=costUnits(booking.amountExactEUR);
 const fee=costUnits(booking.feeEUR),tax=costUnits(booking.taxEUR),side=booking.type==='buy'?1n:-1n;
 if(qty===null||qty<=0n||price===null||price<=0n||gross!==mul(qty,price)||fee===null||fee<0n||tax===null||tax<0n)return null;
 const [asset,counterpart,...charges]=journal.postings,net=-side*gross-fee-tax;
 if(asset?.role!=='asset'||asset.positionId!==position.id||asset.accountId!==position.accountId||
  costUnits(asset.quantityDeltaExact)!==side*qty||costUnits(asset.amountBookEURExact)!==side*gross||
  counterpart?.role!==(cash?'cash':'clearing')||counterpart.positionId!==(cash?.id??null)||
  counterpart.accountId!==(cash?.accountId??null)||costUnits(counterpart.amountBookEURExact)!==net||
  (cash?costUnits(counterpart.quantityDeltaExact)!==net:counterpart.quantityDeltaExact!==null)||
  charges.length!==Number(fee>0n)+Number(tax>0n))return null;
 for(const [role,amount] of [['fee',fee],['tax',tax]]){
  const matches=charges.filter(post=>post.role===role);
  if(matches.length!==Number(amount>0n)||matches.some(post=>post.positionId!==null||post.accountId!==null||
   post.quantityDeltaExact!==null||costUnits(post.amountBookEURExact)!==amount))return null;
 }
 return {price,fee,tax,side,cashId:cash?.id??null};
}

function validTradePosition(position){
 return position?.currency==='EUR'&&!position.wallet?.enabled&&!position.wallet?.address&&!position.wallet?.xpub&&
  !position.representedByPositionId&&(position.economicRole??'standard')==='standard'&&
  (position.valuationMode??'included')==='included';
}

export function tradeReplayDestinations(model){
 return {
  assets:model.positions.filter(position=>validTradePosition(position)&&['stock','etf','fund'].includes(position.kind)),
  settlements:model.positions.filter(position=>validTradePosition(position)&&position.kind==='cash'),
 };
}

function replayTradeChange(candidate,booking,journal,trade,action,changes){
 const date=action==='edit'?(changes.date??booking.date):booking.date;
 const affectedSince=date<booking.date?date:booking.date;
 const destinations=tradeReplayDestinations(candidate);
 const nextPosition=destinations.assets.find(position=>position.id===(changes.positionId??booking.positionId));
 const cashId=changes.cashPositionId===undefined?trade.cashId:changes.cashPositionId;
 const cash=destinations.settlements.find(position=>position.id===cashId)??null;
 if(!nextPosition||booking.importSource&&booking.positionId!==nextPosition.id)
  throw Error('Eine eigene EUR-Wertpapieranlage oder die belegte Quellposition auswählen.');
 if(cashId!=null&&!cash)throw Error('Das neue Verrechnungskonto ist keine eigene EUR-Guthabenposition.');
 const assetIds=new Set([booking.positionId,nextPosition.id]);
 const ids=new Set([...assetIds,trade.cashId,cashId].filter(Boolean));
 const later=candidate.journalEntries.filter(entry=>entry.id!==journal.id&&entry.date>=affectedSince)
  .sort((a,b)=>a.date.localeCompare(b.date)||(a.sequence??0)-(b.sequence??0));
 if(later.some(entry=>['split','correction'].includes(entry.type)&&entry.postings.some(post=>assetIds.has(post.positionId)))){
  throw Error('Kapitalmaßnahme oder Bestandsabgleich hängt von diesem Handelsvorgang ab.');
 }
 if(candidate.openingPositions.some(opening=>ids.has(opening.positionId)&&opening.asOf&&date<opening.asOf)){
  throw Error('Buchungsdatum liegt vor einem belegten Anfangsbestand.');
 }
 for(const entry of later){
  if(!['transfer','swap','merger'].includes(entry.type))continue;
  const out=entry.postings.find(post=>post.role==='transfer-out'||post.role==='nonmonetary-out');
  const incoming=entry.postings.find(post=>post.role==='transfer-in'||post.role==='nonmonetary-in');
  if(ids.has(out?.positionId)&&incoming?.positionId)ids.add(incoming.positionId);
 }
 if(action==='remove'){
  candidate.bookings=candidate.bookings.filter(row=>row.id!==booking.id);
  candidate.journalEntries=candidate.journalEntries.filter(entry=>entry.id!==journal.id);
  if(candidate.bookingPresentation)setArchivePresentation(candidate,{bookingIds:candidate.bookingPresentation.archivedIds.filter(id=>id!==booking.id)});
 }else{
  if(Object.keys(changes).some(key=>!['quantity','date','notes','feeEUR','taxEUR','positionId','cashPositionId','type','unitPrice'].includes(key))){
   throw Error('Nicht unterstütztes Feld für die Handelsänderung.');
  }
  // A previously unused destination needs its observed opening before posting.
  captureOpenings(candidate,{positionIds:ids,preserveExisting:true});
  const quantity=units(changes.quantity??booking.quantityExact),note=String(changes.notes??booking.notes??'').trim();
  const fee=units(changes.feeEUR??exact(trade.fee)),tax=units(changes.taxEUR??exact(trade.tax));
  const price=units(changes.unitPrice??exact(trade.price)),unitPrice=Number(exact(price));
  const type=changes.type??booking.type,side=type==='buy'?1n:-1n;
  if(!['buy','sell'].includes(type)||quantity<=0n||price<=0n||fee<0n||tax<0n||note.length>180)throw Error('Buchungsart, Menge, Kurs, Nebenkosten oder Notiz sind ungültig.');
  if(!Number.isFinite(unitPrice)||units(unitPrice)!==price)throw Error('Der Kurs muss exakt speicherbar sein.');
  const gross=mul(quantity,price),net=-side*gross-fee-tax;
  const status=cash?'recorded':'unresolved-clearing';
  Object.assign(booking,{type,unitPrice,quantityExact:exact(quantity),quantity:Number(exact(quantity)),
   amountExactEUR:exact(gross),amountEUR:Number(exact(gross)),positionId:nextPosition.id,
   positionName:nextPosition.name,accountId:nextPosition.accountId,cashPositionId:cashId,
   feeEUR:Number(exact(fee)),taxEUR:Number(exact(tax)),date,notes:note,reconciliationStatus:status});
  nextPosition.managementSource='transactions';
  if(cash)cash.managementSource='transactions';
  Object.assign(journal,{type,date,status,cashPositionId:cashId});
  const [asset,counterpart,...charges]=journal.postings;
  Object.assign(asset,{positionId:nextPosition.id,accountId:nextPosition.accountId,
   quantityDeltaExact:exact(side*quantity),amountBookEURExact:exact(side*gross)});
  Object.assign(counterpart,{role:cash?'cash':'clearing',positionId:cashId,accountId:cash?.accountId??null,
   quantityDeltaExact:cash?exact(net):null,amountBookEURExact:exact(net)});
  journal.postings=[asset,counterpart];
  for(const [role,value] of [['fee',fee],['tax',tax]]){
   if(value===0n)continue;
   const previous=charges.find(post=>post.role===role);
   journal.postings.push({id:previous?.id??globalThis.crypto.randomUUID(),role,positionId:null,
    accountId:null,quantityDeltaExact:null,amountBookEURExact:exact(value)});
  }
  validateJournalEntry(journal);
 }
 rebuildJournalPositions(candidate,[...ids]);
 return ids;
}

function replayCashEdit(candidate,booking,journal,changes){
 if(Object.keys(changes).some(key=>!['quantity','date','type','positionId','notes'].includes(key)))throw Error('Dieses Feld gehört nicht zu einer EUR-Geldbuchung.');
 const pos=candidate.positions.find(p=>p.id===(changes.positionId??booking.positionId)),type=changes.type??booking.type;
 if(!validTradePosition(pos)||pos.kind!=='cash'||units(pos.priceExact??pos.price)!==units(1)||
  booking.importSource&&booking.accountId!==pos.accountId||!cashTypes.has(type))throw Error('Eigenes EUR-Guthaben und gültige Geldbuchungsart auswählen.');
 const date=changes.date??booking.date,quantity=units(changes.quantity??booking.quantityExact),notes=String(changes.notes??booking.notes??'').trim();
 if(!validCalendarDate(date)||quantity<=0n||notes.length>180)throw Error('Datum, Betrag oder Notiz ist ungültig.');
 const affected=[...new Set([booking.positionId,pos.id])];
 if(candidate.openingPositions.some(opening=>affected.includes(opening.positionId)&&opening.asOf&&opening.asOf>date))
  throw Error('Buchungsdatum liegt vor einem belegten Anfangsbestand.');
 captureOpenings(candidate,{positionIds:new Set(affected),preserveExisting:true});
 const delta=['deposit','dividend','interest'].includes(type)?quantity:-quantity;
 const external=type==='deposit'||type==='withdraw';
 const own=journal.postings.find(p=>p.positionId===booking.positionId),counterpart=journal.postings.find(p=>p!==own);
 Object.assign(own,{positionId:pos.id,accountId:pos.accountId,quantityDeltaExact:exact(delta),amountBookEURExact:exact(delta)});
 Object.assign(counterpart,{role:external?'external-clearing':['tax','fee'].includes(type)?type:'income',amountBookEURExact:exact(-delta)});
 Object.assign(journal,{type,date});
 const amount=exact(quantity);
 Object.assign(booking,{positionId:pos.id,accountId:pos.accountId,positionName:pos.name,type,date,notes,external,
  quantityExact:amount,amountExactEUR:amount,quantity:Number(amount),amountEUR:Number(amount)});
 const flow=candidate.externalCashFlows.find(f=>f.id===booking.id);
 if(external){
  const cashFlow={id:booking.id,date,amountExactEUR:exact(delta),amountEUR:Number(exact(delta))};
  if(flow)Object.assign(flow,cashFlow);
  else candidate.externalCashFlows.push(cashFlow);
 }else if(flow)candidate.externalCashFlows=candidate.externalCashFlows.filter(f=>f.id!==booking.id);
 validateJournalEntry(journal);
 rebuildJournalPositions(candidate,affected);
 return affected;
}

function replayOpeningChange(candidate,booking,journal,action,changes){
 const ids=new Set([booking.positionId]);
 const today=new Date().toISOString().slice(0,10);
 const date=changes.date??booking.date;
 if(!validCalendarDate(date)||date>today)throw Error('Bitte ein gültiges Eröffnungsdatum bis heute angeben.');
 const later=candidate.journalEntries.filter(entry=>entry.id!==journal.id).sort((a,b)=>(a.date??'').localeCompare(b.date??'')||a.sequence-b.sequence);
 for(const entry of later){
  const out=entry.postings.find(p=>['transfer-out','nonmonetary-out'].includes(p.role));
  const incoming=entry.postings.find(p=>['transfer-in','nonmonetary-in'].includes(p.role));
  if(out&&incoming&&ids.has(out.positionId))ids.add(incoming.positionId);
 }
 if(action==='remove'){
  candidate.bookings=candidate.bookings.filter(row=>row.id!==booking.id);
  candidate.journalEntries=candidate.journalEntries.filter(entry=>entry.id!==journal.id);
  candidate.externalCashFlows=candidate.externalCashFlows.filter(flow=>flow.id!==booking.id);
  if(candidate.bookingPresentation)setArchivePresentation(candidate,{bookingIds:candidate.bookingPresentation.archivedIds.filter(id=>id!==booking.id)});
 }else{
  if(Object.keys(changes).some(key=>!['quantity','date','notes','boundary','marketValueEUR','costBasisEUR','fxRate','time'].includes(key)))
   throw Error('Dieses Feld gehört nicht zur Eröffnung.');
  const quantity=units(changes.quantity??booking.quantityExact),notes=String(changes.notes??booking.notes).trim();
  if(quantity<=0n||notes.length>180)throw Error('Menge oder Notiz ist ungültig.');
  const cash=booking.type==='deposit',fx=cash?units(changes.fxRate??booking.fxRate):null;
  if(cash&&(fx<=0n||fx>units(1000)))throw Error('Bitte einen gültigen EUR-Wechselkurs angeben.');
  const previous=journal.opening;
  const opening=openingTerms({boundary:changes.boundary??previous.boundary,time:changes.time??previous.time,
   marketValueEUR:cash?exact(mul(quantity,fx)):changes.marketValueEUR===undefined?previous.marketValueEURExact:changes.marketValueEUR,
   costBasisEUR:cash?null:changes.costBasisEUR===undefined?previous.costBasisEURExact:changes.costBasisEUR});
  const [posting,clearing]=journal.postings;
  const quantityExact=exact(quantity),value=opening.marketValueEURExact;
  Object.assign(posting,{quantityDeltaExact:quantityExact,amountBookEURExact:cash?value:'0'});
  if(cash)clearing.amountBookEURExact=exact(-units(value));
  Object.assign(journal,{opening,date});
  Object.assign(booking,{opening:structuredClone(opening),date,notes,quantityExact,quantity:Number(quantityExact),
   ...(cash?{amountExactEUR:value,amountEUR:Number(value),fxRate:Number(exact(fx))}:{})});
  Object.assign(candidate.externalCashFlows.find(flow=>flow.id===booking.id),{date,amountExactEUR:value,amountEUR:value===null?null:Number(value)});
 }
 rebuildJournalPositions(candidate,[...ids]);
 return ids;
}

function fundSaleReversal(model,b,e,fund,settlement){
 const fail=message=>{throw Error(message);};
 if(!settlement)fail('Verkaufsbetrag, Provision, Steuer und Verrechnung müssen durch dieselbe Importzeile und das vollständige Journal belegt sein.');
 const cash=model.positions.find(p=>p.id===b.cashPositionId);
 const account=model.accounts.find(a=>a.id===fund.accountId),cashAccount=model.accounts.find(a=>a.id===cash?.accountId);
 if(fund.currency!=='EUR'||fund.accountId!==b.accountId||!account||account.currency!=='EUR'||!cash||cash.kind!=='cash'||cash.currency!=='EUR'||
  cash.accountId!==settlement.cashAccountId||!cashAccount||cashAccount.currency!=='EUR'||cash.accountId===fund.accountId||cash.providerId!==fund.providerId||
  cash.wallet?.enabled||cash.wallet?.address||cash.wallet?.xpub||cash.representedByPositionId||(cash.economicRole??'standard')!=='standard'||(cash.valuationMode??'included')!=='included'||
  units(cash.priceExact??cash.price)!==units(1)||[cash.costBasisExact,cash.costBasisEUR,cash.realizedPnLExact,cash.realizedPnLEUR].some(x=>x!=null))
  fail('Eigenes EUR-Verrechnungskonto des Fondsverkaufs ist nicht eindeutig belegt.');
 if(model.positions.some(p=>p.representedByPositionId===fund.id||p.representedByPositionId===cash.id))fail('Eine weitere Position ist dem Fonds oder Verrechnungskonto zugeordnet.');
 const migrated=model.journalEntries.find(entry=>entry.type==='legacy-opening'&&entry.postings[0].positionId===fund.id);
 const touches=(entry,id)=>entry?.postings.some(p=>p.positionId===id),later=entry=>entry.date>e.date||(entry.date===e.date&&(!entry.sequence||entry.sequence>=e.sequence));
 const depends=entry=>entry.id!==e.id&&entry.id!==migrated?.id&&(touches(entry,fund.id)||(touches(entry,cash.id)&&later(entry)));
 if(model.journalEntries.some(j=>depends(j)||j.managementAudit?.originals.some(o=>depends(o.journal)))||model.bookings.some(x=>x.id!==b.id&&
  ([x.positionId,x.cashPositionId,x.targetPositionId].includes(fund.id)||([x.positionId,x.cashPositionId,x.targetPositionId].includes(cash.id)&&
   !model.journalEntries.some(j=>j.id===x.journalEntryId&&touches(j,cash.id)&&!later(j))))))
  fail('Weitere Fondsbuchungen oder spätere beziehungsweise ungeklärte Verrechnungsvorgänge verhindern die Einzelrücknahme.');
 const observed=model.openingPositions.find(o=>o.positionId===fund.id);
 const opening=migrated&&observed?.quantityExact==='0'&&observed.costBasisExact===null&&observed.realizedPnLExact===null?
  {...observed,...migrated.legacyOpening,asOf:migrated.date,quantityExact:migrated.postings[0].quantityDeltaExact}:observed;
 if(opening?.source!=='observed-opening'||(opening.asOf&&opening.asOf>=b.date)||opening.costBasisExact==null||units(opening.costBasisExact)<0n||
  units(opening.quantityExact)!==settlement.quantity||units(fund.quantityExact)!==0n||costUnits(fund.costBasisExact)!==0n||costUnits(fund.costBasisEUR)!==0n)
  fail('Der vollständige Abgang aus dem belegten Fonds-Eröffnungsbestand ist nicht nachweisbar.');
 const previousResult=opening.realizedPnLExact==null?null:units(opening.realizedPnLExact);
 const expectedResult=(previousResult??0n)+settlement.net-units(opening.costBasisExact);
 if(costUnits(fund.realizedPnLExact)!==expectedResult||fund.realizedPnLEUR!==Number(exact(expectedResult))||units(cash.quantityExact)<settlement.net||model.externalCashFlows.some(f=>f.id===b.id))
  fail('Realisierter Erfolg, Cash-Bestand oder externer Geldfluss widersprechen dem Verkaufsnachweis.');
 return {opening,cashId:cash.id,cashAfter:units(cash.quantityExact)-settlement.net};
}

function purchaseReversal(model,b,e,asset,proof){
 if(!proof)throw Error('Kauf, Kontobelastung und Gebühr sind nicht vollständig belegt.');
 const cash=model.positions.find(p=>p.id===b.cashPositionId),open=model.openingPositions.find(p=>p.positionId===asset.id);
 if(!['etf','stock','fund'].includes(asset.kind)||asset.currency!=='EUR'||asset.accountId!==b.accountId||
  !cash||cash.kind!=='cash'||cash.currency!=='EUR'||cash.accountId!==proof.cashAccountId||cash.providerId!==asset.providerId||
  !model.accounts.some(a=>a.id===cash.accountId&&a.currency==='EUR')||!model.accounts.some(a=>a.id===asset.accountId&&a.currency==='EUR')||
  [cash,asset].some(p=>p.wallet?.enabled||p.wallet?.address||p.wallet?.xpub||p.representedByPositionId||
   (p.economicRole??'standard')!=='standard'||(p.valuationMode??'included')!=='included')||
  model.positions.some(p=>[asset.id,cash.id].includes(p.representedByPositionId))||
  [cash.costBasisExact,cash.costBasisEUR,cash.realizedPnLExact,cash.realizedPnLEUR].some(x=>x!=null)||
  costUnits(cash.priceExact??cash.price)!==units(1))throw Error('Eigenes EUR-Verrechnungskonto des Kaufs zuerst prüfen.');
 const touches=(entry,id)=>entry.postings.some(p=>p.positionId===id);
 if(model.journalEntries.some(j=>j.id!==e.id&&(touches(j,asset.id)||
  (touches(j,cash.id)&&(j.date>e.date||(j.date===e.date&&j.sequence>=e.sequence)))))||
  model.bookings.some(x=>x.id!==b.id&&[x.positionId,x.cashPositionId,x.targetPositionId].includes(asset.id))||
  model.externalCashFlows.some(f=>f.id===b.id))throw Error('Abhängige Buchung zuerst prüfen.');
 if(!open||costUnits(open.quantityExact)!==0n||open.costBasisExact!=null||open.realizedPnLExact!=null||
  units(asset.quantityExact)!==proof.quantity||costUnits(asset.costBasisExact)!==proof.debit||costUnits(asset.costBasisEUR)!==proof.debit||
  asset.realizedPnLExact!=null||asset.realizedPnLEUR!=null)throw Error('Der Kauf muss den gesamten belegten Bestand und Einstand erklären.');
 return {opening:open,cashId:cash.id,cashAfter:units(cash.quantityExact)+proof.debit};
}

function eligibility(model,b,action,{checkReferences=true,index=null}={}){
 const e=index?index.journals.get(b?.journalEntryId):model.journalEntries.find(e=>e.id===b?.journalEntryId),p=index?index.positions.get(b?.positionId):model.positions.find(p=>p.id===b?.positionId),reasons=[];
 if(!b||!e||!p)return ['Buchung, Journal oder Position fehlen.'];
 const imported=e.source!=='manual'||b.importSource||b.importFingerprint;
 const fundSale=action==='remove'&&p.kind==='fund'&&b.type==='sell';
 const purchase=action==='remove'&&b.type==='buy'&&recordedEURPurchaseWithFee(b,e);
 const settlement=fundSale?importedFundSaleSettlement(b,e):null;
 const correction=originalCorrectionSource(model,b);
 const proven=imported&&(provenCashImport(b,e)||provenGenericTrade(b,e)||correction||action==='remove'&&(purchase||settlement))&&
  (index?index.importKeys.get(importSourceKey(b.importSource)):model.bookings.filter(x=>importSourceKey(x.importSource)===importSourceKey(b.importSource)).length)===1&&
  (!settlement||(index?index.importFiles.get(importFileKey(b)):model.bookings.filter(x=>importFileKey(x)===importFileKey(b)).length)===1);
 if(imported&&!proven)reasons.push('Importierte oder unbekannte Herkunft: den beleggebundenen Import-/Undo-Weg verwenden.');
 if(b.transferMatch||b.targetPositionId||e.status==='matched-internal-transfer'||['transfer','swap','merger'].includes(b.type))reasons.push('Verknüpfter Vorgang: Gegenbuchungen müssen gemeinsam fachlich geprüft werden.');
 if(p.wallet?.enabled||p.wallet?.address||p.wallet?.xpub)reasons.push('Wallet-/Blockchain-Ereignisse sind hier gesperrt.');
 if((index?(index.journalCounts.get(e.id)||0):model.bookings.filter(x=>x.journalEntryId===e.id).length)!==1||e.type!==b.type||e.date!==b.date)reasons.push('Buchungs-/Journalzuordnung ist nicht eindeutig.');
 if(p.representedByPositionId||(p.economicRole&&p.economicRole!=='standard')||(p.valuationMode&&p.valuationMode!=='included'))reasons.push('Wirtschaftlich zugeordnete Position: gemeinsame Auswirkungen ungeklärt.');
 if(checkReferences)reasons.push(...referenceReasons(model,b,e));
 else if(Object.keys(b).some(k=>!bookingKeys.has(k))||Object.keys(e).some(k=>!journalKeys.has(k))||e.postings.some(p=>Object.keys(p).some(k=>!postingKeys.has(k))))reasons.push('Unbekannte Buchungs- oder Journalfelder: Referenzkette zuerst klären.');
 if(action==='notes')return [...new Set(reasons)];
 if(b.opening){
  if(e.opening===undefined||imported)reasons.push('Eröffnung und Journal sind nicht eindeutig zugeordnet.');
  if(action==='remove'&&units(p.quantityExact)<units(b.quantityExact))
   reasons.push('Abhängige Buchung zuerst prüfen. Rücknahme führt zu negativem Bestand.');
  return [...new Set(reasons)];
 }
 const replayTrade=manualReplayTrade(model,b,e,p);
 if(replayTrade){
  if(action==='remove'&&replayTrade.side===1n&&units(p.quantityExact??p.quantity)<units(b.quantityExact)){
   reasons.push('Abhängige Buchung zuerst prüfen. Rücknahme führt zu negativem Bestand.');
  }
  if(model.bookings.some(row=>row.positionId===p.id&&(row.netSettlement||row.flatexIsinChange||row.flatexCancellation))||
   model.journalEntries.some(entry=>entry.date>=b.date&&entry.id!==e.id&&
    ['correction','split'].includes(entry.type)&&entry.postings.some(post=>post.positionId===p.id)))
    reasons.push('Kapitalmaßnahme oder Bestandsabgleich hängt von diesem Handelsvorgang ab.');
  return [...new Set(reasons)];
 }
 if(model.snapshots.some(s=>s.date>=b.date))reasons.push('Spätere Kontrollpunkte könnten widersprechen; zuerst beleggebunden abgleichen.');
 if(purchase){
  try{purchaseReversal(model,b,e,p,purchase);}catch(error){reasons.push(error.message);}
  return [...new Set(reasons)];
 }
 if(fundSale){
  try{fundSaleReversal(model,b,e,p,settlement);}catch(error){reasons.push(error.message);}
  return [...new Set(reasons)];
 }
 if(e.status!=='recorded'||b.external!==['deposit','withdraw'].includes(b.type))reasons.push('Status oder Kapitalflussklassifikation ist nicht belegt.');
 if(!cashTypes.has(b.type)||p.kind!=='cash'||p.currency!=='EUR'||Number(b.fxRate)!==1||units(p.priceExact??p.price)!==units(1))reasons.push('Wirtschaftliche Änderung derzeit nur für vollständig belegte EUR-Geldbuchungen.');
 if(b.cashPositionId||costUnits(b.feeEUR)!==0n||costUnits(b.taxEUR)!==0n||Number(b.feeEUR)!==0||Number(b.taxEUR)!==0)reasons.push('Gebühren oder Steuern sind unbekannt, nicht null oder mit einem Gegenkonto verknüpft. Zuerst beleggebunden prüfen.');
 try{
  validateJournalEntry(e);
  const q=units(b.quantityExact),sign=['deposit','dividend','interest'].includes(b.type)?1n:-1n;
  const own=e.postings.filter(x=>x.positionId===p.id),other=e.postings.filter(x=>!x.positionId);
  const role=['deposit','withdraw'].includes(b.type)?'external-clearing':['fee','tax'].includes(b.type)?b.type:'income';
  if(q<=0n||units(b.quantity)!==q||units(b.amountExactEUR)!==q||units(b.amountEUR)!==q||
   e.postings.length!==2||own.length!==1||other.length!==1||own[0].role!=='cash'||other[0].role!==role||
   own[0].accountId!==p.accountId||b.accountId!==p.accountId||own[0].quantityDeltaExact==null||
   units(own[0].quantityDeltaExact)!==sign*q||units(own[0].amountBookEURExact)!==sign*q||units(other[0].amountBookEURExact)!==-sign*q||other[0].quantityDeltaExact!=null||other[0].accountId!=null)
    reasons.push('Mengen, EUR-Beträge oder Kontobelege widersprechen dem Geldvorgang.');
  const flows=index?(index.flows.get(b.id)||[]):model.externalCashFlows.filter(f=>f.id===b.id);
  if(['deposit','withdraw'].includes(b.type)?flows.length!==1||units(flows[0].amountExactEUR)!==sign*q||units(flows[0].amountEUR)!==sign*q||flows[0].date!==b.date:flows.length!==0)
    reasons.push('Externer Kapitalfluss ist nicht eindeutig belegt.');
 }catch{reasons.push('Exakte Mengen- oder Journalnachweise sind ungültig.');}
 return [...new Set(reasons)];
}
export function previewAuditedBookingChange(model,request){
 const ids=request?.ids,action=request?.action;
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||!['notes','edit','remove'].includes(action))throw Error('Ungültiger Änderungsauftrag.');
 if(ids.length>200)throw Error('Höchstens 200 Buchungen je Änderung prüfen; Auswahl eingrenzen.');
 if(raw(model).length>8_000_000)throw Error('Datenumfang überschreitet das sichere Prüflimit.');
 rows(model);safeImport(clone(model));
 if(!ledgerQuantityAudit(model).ok)throw Error('Journal und Bestände stimmen nicht überein.');
 if(action==='notes'&&Object.keys(request.changes||{}).some(k=>k!=='notes'))throw Error('Nur die Notiz ist änderbar.');
 if(action!=='remove'&&ids.length!==1)throw Error('Korrekturen benötigen genau eine Buchung.');
 const reason=String(request.reason||'').trim();if(!reason||reason.length>180)throw Error('Bitte eine Belegreferenz oder Begründung mit höchstens 180 Zeichen angeben.');
 const selected=ids.map(id=>{const b=model.bookings.find(x=>x.id===id);if(!b)throw Error('Buchung nicht vorhanden oder technisch; Auswahl neu prüfen.');return b;});
 const blocks=selected.flatMap(b=>eligibility(model,b,action).map(reason=>({id:b.id,reason})));
 if(action==='remove'&&ids.length!==1&&selected.some(b=>b.opening||['buy','sell'].includes(b.type)))blocks.push({id:ids[0],reason:'Kauf oder Fondsverkauf zur Rücknahme separat auswählen.'});
 const result={action,ids:[...ids],blocks,ready:false,effects:[],beforeTotalEURExact:totalExactEUR(model),afterTotalEURExact:null,candidate:null};
 const selectedTrade=selected.length===1?manualReplayTrade(model,selected[0],model.journalEntries.find(j=>j.id===selected[0].journalEntryId),
  model.positions.find(p=>p.id===selected[0].positionId)):null;
 if(action==='edit'&&!selectedTrade&&!selected[0].opening&&request.changes?.date&&model.snapshots.some(s=>s.date>=request.changes.date))blocks.push({id:ids[0],reason:'Das neue Datum berührt gespeicherte Kontrollpunkte.'});
 if(action==='edit'&&model.journalEntries.some(entry=>entry.sequence>model.journalEntries.find(e=>e.id===selected[0].journalEntryId)?.sequence&&
  entry.type==='correction'&&entry.postings.some(posting=>posting.positionId===selected[0].positionId)))
  blocks.push({id:ids[0],reason:'Späteren Bestandsabgleich der Position zuerst prüfen.'});
 if(blocks.length)return result;
 if(action!=='remove'){
  const b=selected[0],changes=request.changes||{},sameNote=String(changes.notes??b.notes??'').trim()===String(b.notes||'');
  if(sameNote&&(action==='notes'||!economicBookingChange(b,changes)))throw Error('Keine Änderung angegeben.');
 }
 const candidate=clone(model),originals=selected.map(b=>clone(originalCorrectionSource(model,b)??{
  booking:b,journal:model.journalEntries.find(e=>e.id===b.journalEntryId),flows:model.externalCashFlows.filter(f=>f.id===b.id)}));
 const effectsPositions=new Set(selected.map(b=>b.positionId));
 if(action==='notes'){
  const note=String(request.changes?.notes??'').trim();if(note.length>180)throw Error('Notiz ist zu lang.');
  candidate.bookings.find(b=>b.id===ids[0]).notes=note;
 }else if(selected.length===1&&selected[0].opening){
  const booking=candidate.bookings.find(b=>b.id===ids[0]),journal=candidate.journalEntries.find(e=>e.id===booking.journalEntryId);
  try{
   for(const positionId of replayOpeningChange(candidate,booking,journal,action,request.changes??{}))effectsPositions.add(positionId);
  }catch(error){
   blocks.push({id:booking.id,reason:error.message});
   return result;
  }
 }else if(selectedTrade){
  const booking=candidate.bookings.find(b=>b.id===ids[0]),journal=candidate.journalEntries.find(j=>j.id===booking.journalEntryId);
  try{
   for(const positionId of replayTradeChange(candidate,booking,journal,selectedTrade,action,request.changes??{}))effectsPositions.add(positionId);
  }catch(error){
   blocks.push({id:booking.id,reason:error.message});
   return result;
  }
 }else if(action==='edit'){
  const booking=candidate.bookings.find(b=>b.id===ids[0]),journal=candidate.journalEntries.find(e=>e.id===booking.journalEntryId);
  for(const positionId of replayCashEdit(candidate,booking,journal,request.changes??{}))effectsPositions.add(positionId);
 }else{
   for(const b of selected){
    const e=model.journalEntries.find(e=>e.id===b.journalEntryId),posting=e.postings.find(p=>p.positionId===b.positionId),p=candidate.positions.find(p=>p.id===b.positionId);
    if(['buy','sell'].includes(b.type)){
     const {opening,cashId,cashAfter}=b.type==='buy'?purchaseReversal(model,b,e,p,recordedEURPurchaseWithFee(b,e)):
      fundSaleReversal(model,b,e,p,importedFundSaleSettlement(b,e));
     const cash=candidate.positions.find(p=>p.id===cashId);
     p.quantityExact=opening.quantityExact;p.quantity=Number(p.quantityExact);
     p.costBasisExact=opening.costBasisExact??null;p.costBasisEUR=p.costBasisExact===null?null:Number(p.costBasisExact);
     p.realizedPnLExact=opening.realizedPnLExact??null;p.realizedPnLEUR=p.realizedPnLExact===null?null:Number(p.realizedPnLExact);
     cash.quantityExact=exact(cashAfter);cash.quantity=Number(cash.quantityExact);
     effectsPositions.add(cashId);
     continue;
    }
    const next=units(p.quantityExact)-units(posting.quantityDeltaExact);if(next<0n)throw Error('Rücknahme führt zu negativem Geldbestand.');
    p.quantityExact=exact(next);p.quantity=Number(p.quantityExact);
   }
   candidate.bookings=candidate.bookings.filter(b=>!ids.includes(b.id));
   const journals=selected.map(b=>b.journalEntryId);candidate.journalEntries=candidate.journalEntries.filter(e=>!journals.includes(e.id));
   candidate.externalCashFlows=candidate.externalCashFlows.filter(f=>!ids.includes(f.id));
   if(action==='remove'&&candidate.bookingPresentation)setArchivePresentation(candidate,{bookingIds:candidate.bookingPresentation.archivedIds.filter(id=>!ids.includes(id))});
   if(!ledgerQuantityAudit(candidate).ok)throw Error('Verbleibender chronologischer Verlauf ist nicht sicher.');
 }
 for(const {booking} of originals)if(booking.importSource){
  const after=candidate.bookings.find(b=>b.id===booking.id);
  if(after)after.importSource={...booking.importSource,ownership:'manual'};
  if(candidate.csvSourceState)for(const link of candidate.csvSourceState.links)if(link.bookingId===booking.id){
   if(after)link.manual=true;
   else link.removed=true;
  }
 }
 const afterBookings=ids.map(id=>clone(candidate.bookings.find(b=>b.id===id)||null));
 // An audit-only entry has no financial or quantity postings. Originals remain
 // reviewable after complete business-event removal, including backup/restore.
 const auditId=globalThis.crypto.randomUUID();
 const dates=[...model.journalEntries.map(e=>e.date),...candidate.journalEntries.map(e=>e.date)].filter(Boolean).sort();
 candidate.journalEntries.push({id:auditId,type:'booking-management-audit',date:dates.at(-1),recordedAt:new Date().toISOString(),sequence:nextJournalSequence(candidate),source:'management-audit',postings:[{id:globalThis.crypto.randomUUID(),role:'documentation',positionId:null,accountId:null,quantityDeltaExact:null,amountBookEURExact:'0'}],managementAudit:{version:originals.some(o=>o.booking.importSource)?2:1,action,reason,originals,afterBookings}});
 safeImport(clone(candidate));
 result.effects=[...effectsPositions].map(positionId=>{
  const before=model.positions.find(p=>p.id===positionId),after=candidate.positions.find(p=>p.id===positionId),group=selected.filter(b=>b.positionId===positionId),groupIds=group.map(b=>b.id),afterGroup=candidate.bookings.filter(b=>groupIds.includes(b.id));
  const charges=(books,kind)=>{
   let total=0n;
   for(const b of books){
    const additional=costUnits(b[kind==='fee'?'feeEUR':'taxEUR']),own=b.type===kind?costUnits(b.amountExactEUR):0n;
    if(additional===null||own===null)return null;
    total+=additional+own;
   }
   return exact(total);
  };
  return {bookingIds:groupIds,positionId,accountId:before.accountId,currency:before.currency,beforeQuantityExact:before.quantityExact,afterQuantityExact:after.quantityExact,deltaExact:exact(units(after.quantityExact)-units(before.quantityExact)),beforeCostBasisExact:before.costBasisExact??null,afterCostBasisExact:after.costBasisExact??null,feeEUR:charges(group,'fee'),afterFeeEUR:charges(afterGroup,'fee'),taxEUR:charges(group,'tax'),afterTaxEUR:charges(afterGroup,'tax'),beforeFlows:clone(model.externalCashFlows.filter(f=>groupIds.includes(f.id))),afterFlows:clone(candidate.externalCashFlows.filter(f=>groupIds.includes(f.id))),history:action==='notes'?'Nur Notiz; finanzielle Historie unverändert.':'Vorhandene datierte Journalereignisse werden korrigiert; keine Kurse oder Renditewerte erfunden.'};
 });
 result.ready=true;result.candidate=candidate;result.afterTotalEURExact=totalExactEUR(candidate);result.auditId=auditId;return result;
}
export function previewBookingChange(model,request){
 if(request?.action!=='remove')return previewAuditedBookingChange(model,request);
 // Keep the original amendment receipt where its contract still applies.
 // Complex removals use the same journal projection as account and position removal.
 if(request.reason&&request.ids?.length<=200){
  const audited=previewAuditedBookingChange(model,request);
  if(audited.ready)return audited;
 }
 const effect=previewPortfolioRemoval(model,{kind:'booking',ids:request.ids});
 return {...effect,action:'remove',ids:[...request.ids],blocks:[],ready:true,candidate:effect.draft,effects:[],
  beforeTotalEURExact:totalExactEUR(model),afterTotalEURExact:totalExactEUR(effect.draft)};
}
export function prepareBookingChange(model,request,{expectedModel,confirmed}={}){
 if(confirmed!==true||expectedModel!==raw(model))throw Error('Bestätigung fehlt oder Vorschau ist veraltet.');
 const preview=previewBookingChange(model,request);if(!preview.ready)throw Error(preview.blocks.map(x=>x.reason).join(' '));
 return {candidate:preview.candidate,receipt:{kind:'booking-change-undo',before:expectedModel,after:raw(preview.candidate),digest:sourceDigest(raw(preview.candidate))}};
}
export function canUndoBookingChange(model,receipt){return Boolean(receipt?.kind==='booking-change-undo'&&receipt.after===raw(model));}
export function prepareBookingUndo(model,receipt){
 if(!canUndoBookingChange(model,receipt))throw Error('Portfolio seit der Änderung verändert; Undo gesperrt.');
 const candidate=JSON.parse(receipt.before);safeImport(clone(candidate));return candidate;
}

/** The same existing eligibility contract, evaluated on demand rather than cloning per visible row. */
export function bookingChangePermissions(model,id){
 rows(model);safeImport(clone(model));const b=model.bookings.find(b=>b.id===id);
 const audit=ledgerQuantityAudit(model).ok?[]:['Journal und Bestände stimmen nicht überein.'];
 return {...Object.fromEntries(['notes','edit'].map(action=>[action,[...audit,...eligibility(model,b,action)]])),remove:b?audit:['Buchung nicht vorhanden.']};
}
/** Note-only edits retain the original financial event exactly. */
function economicBookingChange(booking,values){
 return (values.date??booking.date)!==booking.date||
  (values.type??booking.type)!==booking.type||
  units(values.quantity??booking.quantityExact)!==units(booking.quantityExact)||
  ['positionId','cashPositionId'].some(key=>values[key]!==undefined&&values[key]!==booking[key])||
  (booking.opening&&(
   (values.boundary??booking.opening.boundary)!==booking.opening.boundary||
   values.time!==undefined&&(values.time||null)!==(booking.opening.time??null)||
   [['marketValueEUR','marketValueEURExact'],['costBasisEUR','costBasisEURExact']].some(([key,field])=>
    values[key]!==undefined&&(costUnits(values[key])!==costUnits(booking.opening[field])))||
   values.fxRate!==undefined&&units(values.fxRate)!==units(booking.fxRate)
  ))||
  ['unitPrice','feeEUR','taxEUR'].some(key=>values[key]!==undefined&&units(values[key])!==units(booking[key]));
}
export function bookingEditRequest(booking,values){
 const economic=economicBookingChange(booking,values),changes={notes:values.notes};
 if(economic){
  for(const key of ['quantity','date','feeEUR','taxEUR','positionId','cashPositionId','type','unitPrice','boundary','marketValueEUR','costBasisEUR','fxRate','time'])if(values[key]!==undefined)changes[key]=values[key];
 }
 return {ids:[booking.id],action:economic?'edit':'notes',reason:values.reason,changes};
}
export function previewBookingArchive(model,ids,archived){
 if(!Array.isArray(ids)||!ids.length||ids.length>5000||new Set(ids).size!==ids.length||typeof archived!=='boolean')throw Error('Höchstens 5.000 eindeutige Buchungen zum Archivieren auswählen.');
 safeImport(clone(model));const known=new Map(rows(model).map(b=>[b.id,b])),current=new Set(model.bookingPresentation?.archivedIds||[]);
 const items=ids.map(id=>{const b=known.get(id);if(!b)throw Error('Buchungsauswahl veraltet.');return {id,positionId:b.positionId,date:b.date,wasArchived:current.has(id),archived};});
 return {items,changed:items.filter(b=>b.wasArchived!==archived).length,archived};
}
export function prepareBookingArchive(model,{ids,archived},{expectedModel,confirmed}={}){
 if(confirmed!==true||expectedModel!==raw(model))throw Error('Bestätigung fehlt oder Archivvorschau ist veraltet.');
 const preview=previewBookingArchive(model,ids,archived);if(!preview.changed)throw Error('Keine Änderung am Archivstatus.');
 const candidate=clone(model),next=new Set(candidate.bookingPresentation?.archivedIds||[]);
 for(const id of ids)if(archived)next.add(id);else next.delete(id);
 setArchivePresentation(candidate,{bookingIds:[...next]});
 safeImport(clone(candidate));
 return {candidate,receipt:{kind:'booking-change-undo',before:expectedModel,after:raw(candidate),digest:sourceDigest(raw(candidate))}};
}

/** Row controls use the same eligibility rules; expensive cross-portfolio reference review stays on demand. */
export function bookingRowActionReasons(model,id){
 const b=model.bookings.find(b=>b.id===id);
 return {notes:eligibility(model,b,'notes',{checkReferences:false}),remove:b?[]:['Buchung nicht vorhanden.']};
}

/** One synchronous read-only row review. Indices never escape this call or grant
 * economic permissions; all action previews retain their fresh full checks. */
export function bookingRowsActionReasons(model,ids,{direct=false}={}){
 if(!ids.length)return new Map();
 const first=(items,key)=>{const map=new Map();for(const item of items)if(!map.has(item[key]))map.set(item[key],item);return map;};
 const bookings=first(model.bookings,'id'),index={journals:first(model.journalEntries,'id'),positions:first(model.positions,'id'),journalCounts:new Map(),flows:new Map(),importKeys:new Map(),importFiles:new Map()};
 for(const b of model.bookings){
  index.journalCounts.set(b.journalEntryId,(index.journalCounts.get(b.journalEntryId)||0)+1);
  if(b.importSource){const key=importSourceKey(b.importSource),file=importFileKey(b);index.importKeys.set(key,(index.importKeys.get(key)||0)+1);index.importFiles.set(file,(index.importFiles.get(file)||0)+1);}
 }
 for(const flow of model.externalCashFlows){if(!index.flows.has(flow.id))index.flows.set(flow.id,[]);index.flows.get(flow.id).push(flow);}
 return new Map(ids.map(id=>{const b=bookings.get(id);return [id,{notes:eligibility(model,b,'notes',{checkReferences:false,index}),remove:b?[]:['Buchung nicht vorhanden.'],...(direct&&b?{edit:eligibility(model,b,'edit',{checkReferences:false,index})}:{})}];}));
}
