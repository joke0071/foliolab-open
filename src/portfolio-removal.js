import {modelETFPlan} from './model.js';
import {rebuildAssets} from './assets.js';
import {setArchivePresentation} from './booking-history.js';
import {exact,units} from './decimal.js';
import {bookingOwnership,deletedImportFingerprint,sourceDigest,sourceUnmodified} from './import-identity.js';
import {rebuildJournalPositions,replayJournalQuantities,undoTransferMatch} from './transactions.js';

const abs=value=>value<0n?-value:value;
const money=value=>value==='UNKNOWN'?0n:units(value??'0');
const scopeError=()=>Error('Die Löschvorschau enthält ein nicht mehr vorhandenes Objekt.');

function removalScope(model,{kind,ids}){
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw scopeError();
 const collection={account:model.accounts,position:model.positions,booking:model.bookings}[kind];
 const items=ids.map(id=>collection?.find(row=>row.id===id));
 if(items.some(item=>!item))throw scopeError();
 const accounts=new Set(kind==='account'?ids:[]);
 const positions=new Set(kind==='position'?ids:model.positions.filter(p=>accounts.has(p.accountId)).map(p=>p.id));
 const bookings=new Set(kind==='booking'?ids:model.bookings.filter(b=>positions.has(b.positionId)||accounts.has(b.accountId)).map(b=>b.id));
 return {kind,items,accounts,positions,bookings};
}

export function previewPortfolioRemoval(model,request){
 const scope=removalScope(model,request);
 const prior=model.bookings.filter(b=>scope.bookings.has(b.id));
 const draft=preparePortfolioRemoval(model,request,scope);
 const surviving=new Map(draft.bookings.map(b=>[b.id,b]));
 const journal=new Map(draft.journalEntries.map(entry=>[entry.id,entry]));
 const priorJournal=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const originalIds=new Set(model.bookings.map(b=>b.id));
 const newCounterparts=draft.bookings.filter(b=>!originalIds.has(b.id));
 const detached=model.bookings.filter(b=>{
  const after=surviving.get(b.id);
  return after&&(b.transferGroupId&&!after.transferGroupId||b.transferMatch&&!after.transferMatch);
 });
 const incoming=[...detached.map(b=>surviving.get(b.id)),...newCounterparts].filter(b=>b.type==='deliver_in');
 const affected=new Set(incoming.map(b=>b.positionId));
 const sells=entry=>entry.type==='sell'&&entry.postings.some(post=>post.uncovered&&!priorJournal.get(entry.id)?.postings.some(old=>old.id===post.id&&old.uncovered));
 const beforeUnknown=new Set();
 const afterUnknown=new Set();
 if(model.bookings.some(b=>b.type==='sell')){
  replayJournalQuantities(model,{includeCosts:true,onLotUse:(entry,lots)=>{
   if(entry.type==='sell'&&lots.some(lot=>lot.cost===null))beforeUnknown.add(entry.id);
  }});
  replayJournalQuantities(draft,{includeCosts:true,onLotUse:(entry,lots)=>{
   if(entry.type==='sell'&&lots.some(lot=>lot.cost===null))afterUnknown.add(entry.id);
  }});
 }
 return {draft,items:scope.items,count:prior.length,detached:detached.length+newCounterparts.length,incoming:incoming.length,
  unknownSales:[...journal.values()].filter(entry=>sells(entry)||entry.type==='sell'&&
   (afterUnknown.has(entry.id)&&!beforeUnknown.has(entry.id)||entry.postings.some(post=>affected.has(post.positionId))&&afterUnknown.has(entry.id))).length};
}

export function previewImportAccountRemoval(model,accountId){
 return previewPortfolioRemoval(model,{kind:'account',ids:[accountId]});
}

function standaloneMovement(draft,entry,post,position,id,sequence,source){
 const delta=units(post.quantityDeltaExact),cash=position.kind==='cash';
 const type=cash?delta>0n?'deposit':'withdraw':delta>0n?'deliver_in':'deliver_out';
 const amount=cash?money(post.amountBookEURExact):0n;
 const known=cash&&position.currency==='EUR'&&amount===delta;
 const quantityExact=exact(abs(delta)),notes='Eigenständige Gegenbuchung nach Löschung.';
 const journal={id,type,date:entry.date,recordedAt:entry.recordedAt,sequence,source:entry.source,
  status:'recorded',cashPositionId:null,postings:[{...post,id:id+':asset',role:cash?'cash':'nonmonetary',
   amountBookEURExact:exact(amount)}]};
 if(entry.sourceTime)journal.sourceTime=entry.sourceTime;
 if(entry.evidenceIds)journal.evidenceIds=[...entry.evidenceIds];
 if(amount)journal.postings.push({id:id+':clearing',positionId:null,accountId:null,role:'clearing',quantityDeltaExact:null,amountBookEURExact:exact(-amount)});
 const row={id,type,journalEntryId:id,date:entry.date,positionId:position.id,accountId:position.accountId,positionName:position.name,
  quantity:Number(quantityExact),quantityExact,unitPrice:known?1:null,fxRate:known?1:null,fxRateDate:null,fxSource:null,
  amountEUR:known?Number(abs(amount)):null,amountExactEUR:known?exact(abs(amount)):null,
  cashPositionId:null,targetPositionId:null,feeEUR:null,taxEUR:null,costsVerified:false,external:false,
  reconciliationStatus:journal.status,notes};
 // Keep the source identity when the surviving original was already bound to this position.
 if(source?.accountId===position.accountId)row.importSource={...source,ownership:'manual'};
 draft.bookings.push(row);
 return journal;
}

const jointTypes=new Set(['transfer','swap','merger','flatex_cancellation']);
const flatexFields=['netAugmentation','netSettlement','netMember','netFunding','netFundingMember','flatexCancellation'];
const linkedTypes=new Set(['transfer','swap','merger','flatex_cancellation','split','isin_change','ticker_change','correction']);
const deletedKeys=b=>[
 b.importSource&&deletedImportFingerprint(b.importSource),
 b.importFingerprint&&sourceDigest(JSON.stringify(['booking-fingerprint',b.importFingerprint])),
].filter(Boolean);

function etfConflict(model,{accounts,positions}){
 if(!model.etfPlans?.size)return;
 for(const id of accounts)if(model.etfPlans.has(id))return 'Der ETF-Plan verwendet dieses Konto.';
 if(positions.size){
  try{modelETFPlan({...model,positions:model.positions.filter(p=>!positions.has(p.id))});}
  catch{return 'Der ETF-Plan benötigt die letzte Zuordnung eines Ziels.';}
 }
}

function linkedRemoval(model,request){
 const scope=removalScope(model,request);
 const {accounts,positions,bookings}=scope;
 const byPosition=new Map(model.positions.map(p=>[p.id,p]));
 const byAccount=new Map(model.accounts.map(a=>[a.id,a]));
 const byBooking=new Map(model.bookings.map(b=>[b.id,b]));
 const journal=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const owner=new Map(),sharedJournals=new Set(),selectedEntries=new Set(),evidence=new Set(),sourceKeys=new Set();
 const conflicts=new Map(),counterparts=new Map();
 const block=(kind,id,reason)=>{
  const key=JSON.stringify([kind,id]);
  if(!conflicts.has(key))conflicts.set(key,{kind,id,reason});
 };
 const touchesBooking=b=>[b.positionId,b.targetPositionId,b.cashPositionId].some(id=>positions.has(id))||accounts.has(b.accountId);
 const touchesEntry=e=>positions.has(e.cashPositionId)||e.postings.some(p=>positions.has(p.positionId)||accounts.has(p.accountId));
 const hasOwnAccount=p=>p&&byAccount.get(p.accountId)?.providerId===p.providerId&&byAccount.has(p.accountId);
 for(const p of model.positions){
  if(p.representedByPositionId&&(positions.has(p.id)||positions.has(p.representedByPositionId))){
   const linked=byPosition.get(p.representedByPositionId);
   const own=positions.has(p.id),other=own?linked:p;
   block('position',other?.id??p.id,'Wirtschaftliche Zuordnung zwischen „'+p.name+'“ und „'+(linked?.name??p.representedByPositionId)+'“.');
  }
  if(positions.has(p.id)&&(!hasOwnAccount(p)||p.wallet?.enabled||p.wallet?.address||p.wallet?.xpub||
   (p.economicRole??'standard')!=='standard'||(p.valuationMode??'included')!=='included'))
   block('position',p.id,'Die Position hat eine Wallet, eine wirtschaftliche Zuordnung oder kein eindeutig belegtes Konto.');
 }
 for(const b of model.bookings){
  if(b.journalEntryId){
   if(owner.has(b.journalEntryId))sharedJournals.add(b.journalEntryId);
   else owner.set(b.journalEntryId,b);
  }
  if(!bookings.has(b.id))continue;
  const p=byPosition.get(b.positionId),entry=journal.get(b.journalEntryId);
  if(!positions.has(b.positionId)||!hasOwnAccount(p)||p.accountId!==b.accountId||!entry||entry.date!==b.date||entry.type!==b.type){
   block('booking',b.id,'Buchung, Position, Konto und Journal sind nicht eindeutig zugeordnet.');
   continue;
  }
  selectedEntries.add(entry.id);
  for(const id of entry.evidenceIds??[])evidence.add(id);
  for(const key of deletedKeys(b))sourceKeys.add(key);
  if(b.targetPositionId&&!positions.has(b.targetPositionId)||b.transferGroupId||b.transferMatch||
   b.netReconciliation||flatexFields.some(key=>b[key])||b.importSource&&
   !sourceUnmodified({journalEntries:[entry]},b)||b.importFingerprint&&!b.importSource)
   block('booking',b.id,'Die Buchung hat eine gemeinsame Zuordnung oder ihre Importherkunft ist nicht eindeutig belegt.');
 }
 const hasOriginals=(audit)=>audit?.originals?.some(({booking,journal})=>
  bookings.has(booking.id)||touchesBooking(booking)||touchesEntry(journal));
 for(const entry of model.journalEntries){
  const b=owner.get(entry.id),postings=entry.postings.filter(post=>post.positionId);
  const linkedAudit=[entry.managementAudit,entry.krakenWithdrawal,entry.bitpandaWithdrawal].some(hasOriginals)||
   entry.managementAudit?.afterBookings?.some(row=>row&&bookings.has(row.id));
  const flatexLink=entry.flatexOrderCashBookingId||entry.flatexOrderTradeBookingId;
  if(linkedAudit||bookings.has(flatexLink)){
   block(b?'booking':'journal',b?.id??entry.id,'Ein gespeicherter Änderungs- oder Abrechnungsnachweis verwendet diesen Vorgang.');
  }
  if(!selectedEntries.has(entry.id)){
   if(!b&&entry.type==='legacy-opening'&&postings.length===1&&positions.has(postings[0].positionId)&&
    byPosition.get(postings[0].positionId)?.accountId===postings[0].accountId){
    selectedEntries.add(entry.id);
   }else if(touchesEntry(entry)||entry.evidenceIds?.some(id=>evidence.has(id))){
    block(b?'booking':'journal',b?.id??entry.id,'Eine weitere Buchung verwendet die Position, das Konto oder denselben Quellbeleg.');
   }
   continue;
  }
  if(!b||sharedJournals.has(entry.id)||!postings.some(p=>p.positionId===b.positionId)||
   entry.postings.some(p=>p.positionId?byPosition.get(p.positionId)?.accountId!==p.accountId:p.accountId!=null)||
   linkedTypes.has(entry.type)||flatexLink||entry.transferGroupId||entry.netSettlementId||entry.netFundingId||entry.detachedLots){
   block('booking',b?.id??entry.id,'Der Journalvorgang hat keine eindeutige, einzeln umkehrbare Zugehörigkeit.');
   continue;
  }
  const other=postings.filter(post=>!positions.has(post.positionId));
  if(!other.length)continue;
  const [post]=other,cash=byPosition.get(post.positionId),asset=byPosition.get(b.positionId);
  if(other.length!==1||!['buy','sell'].includes(b.type)||entry.status!=='recorded'||
   b.cashPositionId!==post.positionId||entry.cashPositionId!==post.positionId||post.role!=='cash'||post.uncovered||
   post.quantityDeltaExact===null||post.quantityDeltaExact!==post.amountBookEURExact||
   asset.currency!=='EUR'||!hasOwnAccount(cash)||cash.kind!=='cash'||cash.currency!=='EUR'||cash.wallet?.enabled||
   cash.representedByPositionId||(cash.economicRole??'standard')!=='standard'||(cash.valuationMode??'included')!=='included'){
   block('booking',b.id,'Die Buchung hat einen Gegenposten, dessen eigenständige Umkehr nicht eindeutig belegt ist.');
   continue;
  }
  const counter=counterparts.get(cash.id)??{amount:0n,from:entry.date};
  counter.amount-=units(post.quantityDeltaExact);
  if(entry.date<counter.from)counter.from=entry.date;
  counterparts.set(cash.id,counter);
 }
 for(const b of model.bookings)if(!bookings.has(b.id)&&(touchesBooking(b)||deletedKeys(b).some(key=>sourceKeys.has(key))||
  bookings.has(b.flatexCancellation?.originalBookingId)))
  block('booking',b.id,'Eine andere Buchung verwendet die Position, das Konto oder dieselbe Importidentität.');
 for(const entry of model.journalEntries){
  if(selectedEntries.has(entry.id))continue;
  const post=entry.postings.find(p=>counterparts.has(p.positionId)&&entry.date>=counterparts.get(p.positionId).from&&
   (p.uncovered||linkedTypes.has(entry.type)||entry.legacyOpening||entry.opening));
  if(post){const b=owner.get(entry.id);block(b?'booking':'journal',b?.id??entry.id,'Dieser Vorgang hängt vom Verlauf des Gegenkontos ab.');}
 }
 for(const row of model.csvSourceState?.links??[]){
  const booking=byBooking.get(row.bookingId);
  if(booking&&bookings.has(booking.id)&&(row.accountId!==booking.accountId||row.positionId&&row.positionId!==booking.positionId)){
   block('booking',booking.id,'Die Quellenzuordnung verweist auf ein anderes Konto oder eine andere Position.');
  }
  if(!bookings.has(row.bookingId)&&(accounts.has(row.accountId)||positions.has(row.positionId))){
   const kind=booking?'booking':row.positionId?'position':'account';
   const id=kind==='booking'?row.bookingId:row.positionId??row.accountId;
   block(kind,id,row.removed?'Eine gespeicherte Löschmarkierung ist an dieses Objekt gebunden.':'Die Quellenzuordnung wird weiterhin als Beleg verwendet.');
  }
 }
 for(const row of model.flatexNetRemovals??[])if(touchesBooking(row.booking)||touchesEntry(row.journal))
  block('position',row.booking.positionId,'Ein gespeicherter Abrechnungsnachweis verwendet diese Position.');
 for(const template of model.csvTemplates??[])if(accounts.has(template.accountId)||accounts.has(template.cashAccountId)){
  const id=accounts.has(template.accountId)?template.accountId:template.cashAccountId;
  block('account',id,'Eine gespeicherte CSV-Vorlage verwendet dieses Konto.');
 }
 const conflict=etfConflict(model,scope);
 if(conflict)block(request.kind,request.ids[0],conflict);
 const allocationAccount=model.settings?.allocationPlan?.accountId;
 if(accounts.has(allocationAccount))block('account',allocationAccount,'Der Zielplan verwendet dieses Konto.');
 for(const key of ['sessions','pending'])for(const row of model.walletHistory?.[key]??[])if(positions.has(row.walletKey))
  block('position',row.walletKey,'Eine gespeicherte Wallet-Historie verwendet diese Position.');
 const blocks=[...conflicts.values()];
 const result={...scope,blocks,counterparts,selectedEntries};
 if(blocks.length)return result;
 try{
  result.draft=preparePortfolioRemoval(model,request,result);
 }catch(error){
  if(!counterparts.size||!/Bestand|FIFO|Eröffnung/i.test(error.message))throw error;
  for(const id of counterparts.keys())blocks.push({kind:'position',id,reason:'Ohne den Gegenposten lässt sich der Bestand dieses Gegenkontos nicht vollständig aus dem Journal ableiten.'});
 }
 return result;
}

export function previewLinkedPortfolioRemoval(model,request){
 const {items,positions,bookings,blocks,counterparts,selectedEntries,draft}=linkedRemoval(model,request);
 const balances=draft?[...counterparts].map(([id,{amount}])=>{
  const position=model.positions.find(p=>p.id===id);
  return {id,name:position.name,account:model.accounts.find(a=>a.id===position.accountId).name,
   before:position.quantityExact,after:draft.positions.find(p=>p.id===id).quantityExact,amount:exact(amount)};
 }):[];
 const members=request.kind==='account'?model.positions.filter(p=>positions.has(p.id)):[];
 const openingCount=model.journalEntries.filter(entry=>(entry.opening||entry.legacyOpening)&&selectedEntries.has(entry.id)).length;
 return {items,members,openingCount,count:bookings.size,blocks,balances,draft};
}

export function prepareLinkedPortfolioRemoval(model,request){
 const {draft,blocks}=linkedRemoval(model,request);
 if(!draft)throw Error(blocks[0].reason);
 return draft;
}

export function preparePortfolioRemoval(model,request,scope=removalScope(model,request)){
 const {kind,accounts,positions,bookings,selectedEntries,counterparts}=scope,draft=structuredClone(model);
 const conflict=etfConflict(model,scope);
 if(conflict)throw Error(conflict);
 const localPositions=new Map(model.positions.map(p=>[p.id,p]));
 const livePost=post=>!positions.has(post.positionId)&&!accounts.has(post.accountId);
 const selected=model.bookings.filter(b=>bookings.has(b.id));
 const selectedJournals=new Set(selected.map(b=>b.journalEntryId));
 if(model.journalEntries.some(entry=>entry.krakenFiatExchange&&
  (selectedJournals.has(entry.id)||entry.postings.some(post=>!livePost(post)))))
  throw Error('Vollständigen Kraken-EUR/USD-Umtausch über die Rücknahme des CSV-Imports entfernen.');
 const protectedJournals=model.journalEntries.filter(j=>j.krakenMixedAllocation);
 const protectedSequence=new Map();
 for(const entry of protectedJournals)for(const post of entry.postings)
  protectedSequence.set(post.positionId,Math.max(entry.sequence,protectedSequence.get(post.positionId)??0));
 if(protectedJournals.some(entry=>selectedJournals.has(entry.id)||entry.postings.some(post=>!livePost(post))||
  entry.krakenMixedAllocation.predecessorIds.some(id=>selectedJournals.has(id)))||
  protectedSequence.size&&model.journalEntries.some(entry=>selectedJournals.has(entry.id)&&
   entry.postings.some(post=>entry.sequence<protectedSequence.get(post.positionId))))
  throw Error('Die gemischte Kraken-Spot/Earn-Umbuchung und ihre Quellvorgänger bleiben verbunden. Vollständigen CSV-Import rückgängig machen.');
 const shadow=new Set(selectedEntries?[]:model.bookings.filter(b=>positions.has(b.targetPositionId)||positions.has(b.cashPositionId)).map(b=>b.id));
 const pairedGroups=new Set(selected.map(b=>b.transferGroupId).filter(Boolean));
 const retainedLots=new Map();
 if(!selectedEntries&&(pairedGroups.size||model.journalEntries.some(entry=>entry.type==='transfer'&&
  (selected.some(b=>b.journalEntryId===entry.id)||entry.postings.some(post=>!livePost(post)))))){
  replayJournalQuantities(model,{includeCosts:true,onLotUse:(entry,lots)=>{
   if(!pairedGroups.has(entry.transferGroupId)&&entry.type!=='transfer')return;
   const key=entry.transferGroupId??entry.id;
   const retained=retainedLots.get(key)??[];
   for(const lot of lots)retained.push({date:lot.date,sequence:lot.sequence,quantityExact:exact(lot.quantity),
    ...(lot.sourceTime?{sourceTime:lot.sourceTime}:{}),unsequenced:Boolean(lot.unsequenced)});
   retainedLots.set(key,retained);
  }});
 }
 const cashMatches=new Set(selected.map(b=>b.transferMatch?.id).filter(Boolean));
 for(const id of cashMatches)undoTransferMatch(draft,id);

 const deleted=new Set(draft.csvSourceState?.deleted??[]);
 const remember=b=>{
  const source=b?.importSource;
  if(source)deleted.add(deletedImportFingerprint(source));
  if(source?.sourceId==='ledger-live-csv-v1'&&b.type==='swap'){
   const entry=model.journalEntries.find(e=>e.id===b.journalEntryId);
   for(const fileId of entry?.evidenceIds?.slice(1)??[])deleted.add(deletedImportFingerprint({...source,fileId}));
  }
  if(b?.importFingerprint)deleted.add(sourceDigest(JSON.stringify(['booking-fingerprint',b.importFingerprint])));
 };
 for(const b of selected)remember(b);
 const settlements=new Set(model.bookings.filter(b=>bookings.has(b.id)||shadow.has(b.id))
  .flatMap(b=>[b.netSettlement?.id,b.netFunding?.id]).filter(Boolean));
 const owned=new Set(selectedEntries?[]:draft.bookings.filter(b=>sourceUnmodified(draft,b)).map(b=>b.id));
 const attached=new Map(draft.bookings.map(b=>[b.journalEntryId,b]));
 const affected=new Set();
 let sequence=draft.journalEntries.reduce((max,e)=>Math.max(max,e.sequence??0),0);
 draft.journalEntries=selectedEntries?draft.journalEntries.filter(entry=>!selectedEntries.has(entry.id)):draft.journalEntries.flatMap(entry=>{
  const b=attached.get(entry.id),selectedBooking=b&&bookings.has(b.id);
  const postings=entry.postings.filter(livePost),touches=postings.length!==entry.postings.length;
  const singleJoint=kind==='booking'&&selectedBooking&&entry.type==='transfer';
  if(selectedBooking||touches)for(const post of entry.postings){
   if(post.positionId&&livePost(post)&&post.quantityDeltaExact!=null)affected.add(post.positionId);
  }
  if(b?.transferGroupId&&pairedGroups.has(b.transferGroupId)&&!selectedBooking){
   if(entry.type==='deliver_in'&&retainedLots.has(b.transferGroupId))entry.detachedLots=retainedLots.get(b.transferGroupId);
   delete b.transferGroupId;delete entry.transferGroupId;delete entry.importTransfer;
   affected.add(b.positionId);
  }
  if(entry.flatexOrderCashBookingId&&bookings.has(entry.flatexOrderCashBookingId)){
   delete entry.flatexOrderCashBookingId;
   entry.evidenceIds=entry.evidenceIds?.slice(0,1);
   entry.postings=entry.postings.filter(post=>post.role!=='fee'&&post.id!==entry.id+':order-difference');
   const clearing=entry.postings.find(post=>post.role==='clearing');
   clearing.amountBookEURExact=exact(-money(entry.postings.find(post=>post.role==='asset').amountBookEURExact));
   b.feeEUR=null;b.taxEUR=null;b.costsVerified=false;
   b.reconciliationStatus=entry.status='unresolved-clearing';
   affected.add(b.positionId);
  }
  if(entry.flatexOrderTradeBookingId&&bookings.has(entry.flatexOrderTradeBookingId)){
   delete entry.flatexOrderTradeBookingId;entry.evidenceIds=entry.evidenceIds?.slice(0,1);
   b.reconciliationStatus=entry.status='unresolved-clearing';
  }
  if(b&&settlements.has(b.netSettlement?.id??b.netFunding?.id)&&!selectedBooking){
   for(const key of flatexFields)delete b[key];
   delete entry.netSettlementId;delete entry.netFundingId;delete entry.netFundingMember;
   if(entry.status==='unresolved-net-settlement'||entry.status==='matched-internal-transfer')
    b.reconciliationStatus=entry.status='unresolved-clearing';
   for(const post of entry.postings)if(post.role==='unresolved-net-amount')post.role='clearing';
   b.costsVerified=false;affected.add(b.positionId);
  }
  const originals=entry.managementAudit?.originals??entry.krakenWithdrawal?.originals??entry.bitpandaWithdrawal?.originals??[];
  const removedOriginals=originals.filter(({booking,journal})=>
   bookings.has(booking.id)||positions.has(booking.positionId)||journal.postings.some(post=>!livePost(post)));
  if(removedOriginals.length){
   // A previous explicit withdrawal must not become importable because its account was removed later.
   for(const {booking} of removedOriginals)remember(booking);
   return [];
  }
  if(!selectedBooking&&!touches)return [entry];
  if(b?.type==='isin_change'&&selectedBooking&&!positions.has(b.positionId)){
   const earlier=draft.journalEntries.filter(j=>j.type==='isin_change'&&j.id!==entry.id&&j.postings.some(p=>p.positionId===b.positionId))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.sequence-b.sequence).at(-1);
   const p=draft.positions.find(p=>p.id===b.positionId);
   p.isin=earlier?.newIsin??entry.previousIsin??b.flatexIsinChange?.oldIsin??p.isin;
  }
  if(kind==='booking'&&selectedBooking&&!singleJoint)return [];
  const moves=postings.filter(post=>post.positionId&&localPositions.has(post.positionId)&&post.quantityDeltaExact!=null&&
   units(post.quantityDeltaExact)!==0n&&(!singleJoint||post.positionId!==b.positionId));
  if(!moves.length)return [];
  if(!selectedBooking&&b&&!jointTypes.has(b.type)){
   const orphan=entry.postings.filter(post=>!livePost(post)).reduce((sum,post)=>sum+money(post.amountBookEURExact),0n);
   // Turn the removed settlement posting into a quantity-free clearing entry.
   entry.postings=postings.map(post=>({...post,amountBookEURExact:exact(money(post.amountBookEURExact))}));
   if(orphan)entry.postings.push({id:entry.id+':removed-counterpart',role:'clearing',positionId:null,accountId:null,
    quantityDeltaExact:null,amountBookEURExact:exact(orphan)});
   delete entry.nativeCurrency;
   b.cashPositionId=entry.cashPositionId=null;
   if(positions.has(b.targetPositionId))b.targetPositionId=null;
   b.reconciliationStatus=entry.status='unresolved-clearing';
   return [entry];
  }
  if(b){
   bookings.add(b.id);remember(b);
   affected.add(b.positionId);
  }
  return moves.map((post,index)=>{
   const id='detached:'+sourceDigest(JSON.stringify([entry.id,post.id]));
   const result=standaloneMovement(draft,entry,post,localPositions.get(post.positionId),id,index===0?entry.sequence:++sequence,
    selectedBooking?null:b?.importSource);
   if(result.type==='deliver_in'&&entry.type==='transfer'&&retainedLots.has(entry.id))
    result.detachedLots=retainedLots.get(entry.id);
   return result;
  });
 });
 draft.bookings=draft.bookings.filter(b=>!bookings.has(b.id));
 draft.accounts=draft.accounts.filter(a=>!accounts.has(a.id));
 draft.positions=draft.positions.filter(p=>!positions.has(p.id));
 for(const p of draft.positions)if(positions.has(p.representedByPositionId)){
  p.representedByPositionId=null;if(p.valuationMode==='excluded')p.valuationMode='included';
 }
 draft.openingPositions=draft.openingPositions.filter(o=>!positions.has(o.positionId));
 draft.externalCashFlows=draft.externalCashFlows.filter(flow=>!bookings.has(flow.id));
 for(const id of positions)delete draft.priceHistories?.[id];
 if(draft.csvTemplates){
  draft.csvTemplates=draft.csvTemplates.filter(t=>!accounts.has(t.accountId)&&!accounts.has(t.cashAccountId));
  if(!draft.csvTemplates.length)delete draft.csvTemplates;
 }
 if(draft.bookingPresentation)setArchivePresentation(draft,{bookingIds:draft.bookingPresentation.archivedIds.filter(id=>!bookings.has(id))});
 if(draft.flatexNetRemovals){
  draft.flatexNetRemovals=draft.flatexNetRemovals.filter(row=>{
   if(row.journal.postings.every(livePost))return true;
   remember(row.booking);return false;
  });
  if(!draft.flatexNetRemovals.length)delete draft.flatexNetRemovals;
 }
 if(draft.csvSourceState||deleted.size){
  const state=draft.csvSourceState??{version:1,bindings:[],links:[]};
  const known=draft.bookings.reduce((ids,b)=>ids.add(b.id),new Set());
  state.bindings=state.bindings.filter(row=>!accounts.has(row.accountId)&&!positions.has(row.positionId));
  state.links=state.links.filter(row=>!accounts.has(row.accountId)&&!positions.has(row.positionId))
   .map(row=>bookings.has(row.bookingId)||!selectedEntries&&row.bookingId&&!known.has(row.bookingId)?{...row,removed:true}:row);
  if(deleted.size)state.deleted=[...deleted].sort();
  draft.csvSourceState=state;draft.version=6;
 }
 if(draft.walletHistory)for(const key of ['sessions','pending'])
  draft.walletHistory[key]=draft.walletHistory[key].filter(row=>!positions.has(row.walletKey));
 for(const shot of draft.snapshots){
  const values=[...positions].filter(id=>Object.hasOwn(shot.byPosition??{},id));
  const ownedAccounts=[...accounts].filter(id=>Object.hasOwn(shot.byAccount??{},id));
  const positionAccounts=new Set(values.map(id=>localPositions.get(id)?.accountId));
  const missing=ownedAccounts.filter(id=>!positionAccounts.has(id)).reduce((sum,id)=>sum+units(shot.byAccount[id]),0n);
  const amount=values.reduce((sum,id)=>sum+units(shot.byPosition[id]),0n);
  if(!values.length&&!ownedAccounts.length)continue;
  for(const id of values){
   const account=localPositions.get(id)?.accountId;
   if(!accounts.has(account)&&Object.hasOwn(shot.byAccount??{},account))
    shot.byAccount[account]=exact(units(shot.byAccount[account])-units(shot.byPosition[id]));
   delete shot.byPosition[id];
  }
  for(const id of ownedAccounts)delete shot.byAccount[id];
  if(Array.isArray(shot.quoteTimes))shot.quoteTimes=shot.quoteTimes.filter(quote=>!positions.has(quote.positionId));
  shot.totalEURExact=exact(units(shot.totalEURExact??shot.total)-amount-missing);
  shot.total=Number(shot.totalEURExact);
 }
 if(!selectedEntries)for(const b of draft.bookings){
  if(owned.has(b.id)&&b.importSource)b.importSource.ownedSnapshot=bookingOwnership(draft,b);
 }
 if(selectedEntries){
  rebuildJournalPositions(draft,[...counterparts.keys()]);
  rebuildAssets(draft);
  return draft;
 }
 // Carry any revised lots through the existing transfer groups and joint postings.
 const groups=new Map();
 for(const entry of draft.journalEntries)if(entry.transferGroupId){
  const ids=groups.get(entry.transferGroupId)??[];
  ids.push(entry.postings[0].positionId);groups.set(entry.transferGroupId,ids);
 }
 const neighbours=[...groups.values(),...draft.journalEntries.map(e=>e.postings
  .filter(post=>post.quantityDeltaExact!=null&&post.positionId).map(post=>post.positionId))];
 let size=0;
 while(size!==affected.size){
  size=affected.size;
  for(const pair of neighbours)if(pair.some(id=>affected.has(id)))for(const id of pair)affected.add(id);
 }
 const retained=[...affected].filter(id=>!positions.has(id)&&!localPositions.get(id)?.wallet?.enabled);
 rebuildJournalPositions(draft,retained,{allowUncovered:true});
 rebuildAssets(draft);
 return draft;
}

export function prepareImportAccountRemoval(model,accountId){
 return preparePortfolioRemoval(model,{kind:'account',ids:[accountId]});
}
