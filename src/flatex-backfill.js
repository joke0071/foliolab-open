import {inspectFlatexNetPairs,prepareFlatexFundingPreview,prepareFlatexNetPreview,prepareFlatexNetWithdrawalPreview,prepareFlatexNetAugmentationPreview,prepareFlatexNetBackfillPreview,prepareFlatexCancellationPreview} from './flatex-net-settlement.js';
import {units,exact} from './decimal.js';
import {CSV_FIELDS,previewCSV} from './csv-import.js';
import {executeTransaction,ledgerQuantityAudit,validCalendarDate} from './transactions.js';
import {reconcileFlatexPositions,flatexCustodyAccounts} from './flatex-reconciliation.js';
import {FLATEX_MAPPING,prepareNativeFlatexImport} from './flatex-import.js';
import {reviewNativeFlatexBindings} from './flatex-native-ui.js';
import {bookingOwnership,inspectNativeFlatexSourceIdentities,sourceUnmodified} from './import-identity.js';
import {assetKey} from './assets.js';
import {prepareFlatexNetReconciliationPreview} from './flatex-net-reconciliation.js';
import {flatexMixedActionReason,nativeFlatexIsinChange} from './flatex-native.js';

const cashKind={'cash-tax':'tax','cash-interest':'interest','cash-dividend':'dividend','cash-fee':'fee'};

function prepareFlatexCashPreview(model,documents,assignments,{openingDate,openingConfirmed,stale=false}){
 const identities=inspectNativeFlatexSourceIdentities(documents);
 const prepared={identities,issues:[],cashRows:[]};
 const blocked=reason=>({kind:'flatex-native-trade-preview',eligible:false,ready:false,writeEnabled:false,reason,preview:null,prepared});
 if(stale||!openingConfirmed||!validCalendarDate(openingDate)||documents.some(document=>document.type!=='account')){
  return blocked('Ausschließlich EUR-Kontobelege und einen unabhängig belegten Anfangsbestand wählen.');
 }
 const binding=reviewNativeFlatexBindings(model,identities,assignments,{stale});
 const [context]=binding.contexts;
 if(binding.contexts.length!==1||!context.confirmed||
  binding.rows.some(row=>!['source-only','existing-source'].includes(row.status))){
  return blocked('Ein eigenes EUR-Verrechnungskonto ohne Quellenkonflikte bestätigen.');
 }
 const candidates=model.positions.filter(p=>p.accountId===context.accountId&&p.kind==='cash'&&p.currency==='EUR'&&!p.wallet?.enabled);
 if(candidates.length!==1)return blocked('Genau eine manuelle EUR-Guthabenposition im gewählten Konto benötigt.');
 const position=candidates[0],parsed={headers:CSV_FIELDS,rows:[],sourceIdentities:{}};
 const locators=new Map(identities.rows.map(row=>[JSON.stringify([row.sourceIndex,row.line]),row]));
 for(const [index,document] of documents.entries())for(const row of document.rows){
  const type=cashKind[row.kind],day=row.dates.bookingDate,value=row.numbers.amount===null?null:units(row.numbers.amount);
  const identity=locators.get(JSON.stringify([index,row.line]))?.identity;
  if(!type||row.order||!identity||row.values.amountCurrency!=='EUR'||value===null||!value||
   (['fee','tax'].includes(type)!==(value<0n))||openingDate>=day){
   return blocked('Nur eigenständige, eindeutig belegte EUR-Erträge, Gebühren oder Steuerabbuchungen nach dem Anfangsbestand zulässig.');
  }
  prepared.cashRows.push({sourceId:identity.sourceId,externalId:identity.externalId,valueDay:row.dates.valueDate});
  parsed.sourceIdentities[parsed.rows.length+2]=identity;
  parsed.rows.push({date:day,type,position:position.id,quantity:exact(value<0n?-value:value),unitPrice:'1',
   feeEUR:'0',taxEUR:'0',fxRate:'1',notes:row.values.details,externalId:identity.externalId});
 }
 const preview=previewCSV(model,parsed,FLATEX_MAPPING,{allowedAccountId:context.accountId});
 const previousDays=model.journalEntries.filter(entry=>entry.postings.some(post=>post.positionId===position.id)).map(entry=>entry.date);
 const lastDay=previousDays.sort().at(-1);
 const newRows=preview.rows.filter(row=>row.status==='ready');
 const opening=model.openingPositions.find(item=>item.positionId===position.id);
 if(preview.issues.length||newRows.some(row=>lastDay&&row.row.date<=lastDay)||
  newRows.length&&opening?.asOf&&opening.asOf!==openingDate){
  return blocked('Quellenkonflikt oder historischer Kontobestand. Frühere Kontobewegungen getrennt abgleichen.');
 }
 if(newRows.length&&!lastDay){
  preview.simulated.openingPositions.find(item=>item.positionId===position.id).asOf=openingDate;
 }
 return {kind:'flatex-native-trade-preview',eligible:true,ready:false,writeEnabled:false,reason:'',preview,prepared};
}

function prepareFlatexCorporatePreview(model,documents,assignments,{mode,openingDate,openingConfirmed,expectedClosing,closingConfirmed,stale=false}){
 const identities=inspectNativeFlatexSourceIdentities(documents),prepared={identities,issues:[],corporateActions:[]};
 const split=mode==='split';
 const blocked=reason=>({kind:'flatex-native-trade-preview',eligible:false,ready:false,writeEnabled:false,reason,preview:null,prepared});
 if(stale||!openingConfirmed||!closingConfirmed||!validCalendarDate(openingDate)||
  documents.some(document=>document.type!=='depot')){
  return blocked('Depotbelege und unabhängig geprüfte Anfangs- und Endbestände wählen.');
 }
 const staging=reviewNativeFlatexBindings(model,identities,assignments,{stale});
 const bindings=new Map(staging.contexts.map(context=>[context.sourceId,context]));
 const positions=new Map();
 for(const p of model.positions){
  const key=JSON.stringify([p.accountId,p.isin]);
  if(!positions.has(key))positions.set(key,[]);
  positions.get(key).push(p);
 }
 const stageByRow=new Map(staging.rows.map(row=>[JSON.stringify([row.sourceIndex,row.line]),row]));
 const sourceRows=documents.map(document=>new Map(document.rows.map(row=>[row.line,row])));
 const currentBySource=new Map(model.bookings.filter(booking=>booking.importSource).map(booking=>
  [JSON.stringify([booking.importSource.sourceId,booking.importSource.externalId]),booking]));
 const rows=[],draft=structuredClone(model),touched=new Set();
 let ready=0,duplicates=0;
 try{
  for(const source of identities.rows){
   const {sourceIndex,line,sourceId,externalId}=source;
   const stage=stageByRow.get(JSON.stringify([sourceIndex,line])),context=bindings.get(sourceId);
   const document=documents[sourceIndex],row=sourceRows[sourceIndex].get(line),day=row.dates.bookingDate;
   const ratio=split?/^Split\s+([1-9]\d{0,31})\s*:\s*([1-9]\d{0,31})$/i.exec(row.values.details):null;
   const isinChange=split?null:nativeFlatexIsinChange(row);
   if(!context?.confirmed||!source.identity||!['source-only','existing-source'].includes(stage?.status)||
    row.kind!==(split?'split':'isin-change')||!(ratio||isinChange)||!['Stk.','Stück'].includes(row.values.unit)||
    row.numbers.nominal===null||openingDate>=day){
    throw Error('Eindeutigen Kapitalmaßnahmenbeleg, depotgebundene Stückangabe und bestätigten Anfangsbestand auswählen.');
   }
   const key=JSON.stringify([sourceId,externalId]),original=currentBySource.get(key);
   const newIsin=isinChange?.newIsin;
   const matches=original?model.positions.filter(position=>position.id===original.positionId):
    positions.get(JSON.stringify([context.accountId,row.values.isin]))??[];
   if(matches.length!==1||matches[0].accountId!==context.accountId||matches[0].wallet?.enabled||
    matches[0].currency!=='EUR'||!['etf','fund','stock'].includes(matches[0].kind)){
    throw Error('Eine bestehende EUR-Wertpapierposition für die Kapitalmaßnahme eindeutig zuordnen.');
   }
   const [position]=matches,type=split?'split':'isin_change',before=units(position.quantityExact??position.quantity);
   const reported=units(row.numbers.nominal);
   if(original){
    const payload=JSON.parse(original.importSource.sourcePayload);
    if(original.type!==type||payload.sourceEvidence?.payloadDigest!==source.payloadDigest||
     !sourceUnmodified(model,original))throw Error('Vorhandener Kapitalmaßnahmenbeleg hat sich geändert.');
    prepared.corporateActions.push({key,bookingId:original.id,valueDay:payload.valueDay,terms:payload.terms,
     delta:exact(units(payload.closingQuantity)-units(payload.openingQuantity))});
    rows.push({line,status:'duplicate',row:{positionId:position.id}});
    duplicates++;
    continue;
   }
   const existingOpening=model.openingPositions.find(opening=>opening.positionId===position.id);
   if(touched.has(position.id)||before<=0n||
    existingOpening?.asOf&&existingOpening.asOf>=day||
    model.journalEntries.some(entry=>entry.date>=day&&entry.postings.some(post=>post.positionId===position.id))||
    model.snapshots.some(snapshot=>snapshot.date>=day&&snapshot.byPosition&&Object.hasOwn(snapshot.byPosition,position.id))){
    throw Error('Eine neue Kapitalmaßnahme benötigt einen zeitlich eindeutigen Bestand und vollständige frühere Bewegungen.');
   }
   const closing=units(expectedClosing?.[position.id]??'');
   let action,terms;
   if(split){
    const a=BigInt(ratio[1]),b=BigInt(ratio[2]);
    const matchesRatio=[[a,b],[b,a]].filter(([numerator,denominator])=>
     before*numerator===closing*denominator&&closing-before===reported);
    if(closing<=0n||!reported||matchesRatio.length!==1)throw Error('Split-Verhältnis, Stückdifferenz und belegter Endbestand widersprechen sich.');
    const [[numerator,denominator]]=matchesRatio;
    terms=action={ratioNumerator:String(numerator),ratioDenominator:String(denominator)};
   }else{
    if(closing!==before||(reported!==0n&&reported!==before)||positions.has(JSON.stringify([context.accountId,newIsin]))){
     throw Error('ISIN-Wechsel benötigt unveränderten Endbestand und eine freie Ziel-ISIN im selben Depot.');
    }
    action={newIsin};
    terms={fromAsset:'asset:'+encodeURIComponent(assetKey(position)),
     toAsset:'asset:'+encodeURIComponent(assetKey({...position,isin:newIsin}))};
   }
   const booking=executeTransaction(draft,{type,date:day,positionId:position.id,quantity:split?'1':'0',unitPrice:'0',
    ...action,notes:row.values.details});
   if(split&&position.updatedAt?.slice(0,10)>=day){
    const changed=draft.positions.find(entry=>entry.id===position.id);
    for(const field of ['price','priceExact','priceStatus','updatedAt'])changed[field]=position[field];
   }
   if(!existingOpening)draft.openingPositions.find(opening=>opening.positionId===position.id).asOf=openingDate;
   draft.journalEntries.find(entry=>entry.id===booking.journalEntryId).source='csv';
   if(isinChange)booking.flatexIsinChange={version:1,fields:[...row.fields],
    ...(document.dialect?{dialect:document.dialect,sourceContext:{...document.sourceContext}}:{})};
   booking.importSource={version:1,sourceId,accountId:position.accountId,externalId,
    sourcePayload:JSON.stringify({sourceEvidence:source.identity.sourceEvidence,terms,
     openingQuantity:exact(before),closingQuantity:exact(closing),valueDay:row.dates.valueDate}),
    ownedSnapshot:bookingOwnership(draft,booking),fileId:externalId,occurrence:1,ownership:'imported'};
   if(!ledgerQuantityAudit(draft).ok)throw Error('Kapitalmaßnahmenjournal und Endbestand widersprechen sich.');
   touched.add(position.id);
   if(!split)positions.set(JSON.stringify([context.accountId,newIsin]),[position]);
   prepared.corporateActions.push({key,bookingId:booking.id,valueDay:row.dates.valueDate,terms,delta:exact(closing-before)});
   rows.push({line,status:'ready',row:{positionId:position.id,notes:row.values.details}});
   ready++;
  }
 }catch(error){return blocked(error.message);}
 const preview={baseline:JSON.stringify(model),simulated:draft,rows,ready,duplicates,issues:[],skipped:0};
 return {kind:'flatex-native-trade-preview',eligible:true,ready:false,writeEnabled:false,reason:'',preview,prepared};
}

/** Strict native simulation over the existing CSV/backfill engines. No write API. */
export function prepareNativeFlatexPreview(model,documents,assignments,options={}){
 for(const document of documents)for(const row of document.rows){
  const reason=flatexMixedActionReason(row);
  if(reason)return {kind:'flatex-native-trade-preview',eligible:false,ready:false,writeEnabled:false,reason,preview:null,prepared:{issues:[reason]}};
 }
 if(options?.mode==='cancellation'){
  if(Object.keys(options).some(key=>!['mode','stale'].includes(key)))throw Error('Unzulässige Stornooptionen.');
  return prepareFlatexCancellationPreview(model,documents,assignments,options);
 }
 if(['split','isin-change'].includes(options?.mode)){
  if(Object.keys(options).some(key=>!['mode','openingDate','openingConfirmed','expectedClosing','closingConfirmed','stale'].includes(key)))throw Error('Unzulässige Optionen für Kapitalmaßnahmen.');
  return prepareFlatexCorporatePreview(model,documents,assignments,options);
 }
 if(options?.mode==='cash'){
  if(Object.keys(options).some(key=>!['mode','openingDate','openingConfirmed','stale'].includes(key)))throw Error('Unzulässige Optionen für EUR-Kontobewegungen.');
  return prepareFlatexCashPreview(model,documents,assignments,options);
 }
 if(options?.mode==='net-funding'){
  if(Object.keys(options).some(k=>!['mode','stale','selectedIds','fundingRoles','openingDate','openingConfirmed'].includes(k)))throw Error('Unzulässige Optionen im Finanzierungsablauf.');
  return prepareFlatexFundingPreview(model,documents,assignments,options);
 }
 if(options?.mode==='net-reconcile'){
  if(Object.keys(options).some(k=>!['mode','stale','selectedIds','observations','confirmed'].includes(k)))throw Error('Unzulässige Optionen im datierten Bestandsabgleich.');
  return prepareFlatexNetReconciliationPreview(model,documents,assignments,options);
 }
 if(options?.mode==='net-backfill'){if(Object.keys(options).some(k=>!['mode','stale','selectedIds','openingDate','openingConfirmed','openingQuantities','expectedClosing','closingConfirmed'].includes(k)))throw Error('Unzulässige Optionen im Endbestandsabgleich.');return prepareFlatexNetBackfillPreview(model,documents,assignments,options);}

 if(['net','net-remove','net-augment'].includes(options?.mode)&&Object.keys(options).some(k=>!['mode','stale','selectedIds','openingDate','openingConfirmed'].includes(k)))throw Error('Unzulässige Optionen im EUR-Paarablauf.');
 if(['net','net-remove','net-augment'].includes(options?.mode))return (options.mode==='net'?prepareFlatexNetPreview:options.mode==='net-remove'?prepareFlatexNetWithdrawalPreview:prepareFlatexNetAugmentationPreview)(model,documents,assignments,options);
 if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!['mode','stale'].includes(k))||!['append','backfill'].includes(options.mode)||(options.stale!==undefined&&typeof options.stale!=='boolean'))throw Error('Expliziten nativen Vorschautyp ohne Importoverrides wählen.');
 const prepared=prepareNativeFlatexImport(documents);
 const blocked=reason=>({kind:'flatex-native-trade-preview',eligible:false,ready:false,writeEnabled:false,reason,preview:null,prepared});
 if(prepared.issues.length||!prepared.parsed.rows.length)return blocked('Alle Quellen müssen geklärt sein; keine teilweise Übernahme von Cash-, Sonder- oder fehlerhaften Vorgängen.');
 const binding=reviewNativeFlatexBindings(model,prepared.identities,assignments,{stale:options.stale});
 if(binding.contexts.length!==1||binding.contexts[0].sourceType!=='depot'||!binding.contexts[0].confirmed||binding.rows.some(r=>!['source-only','existing-source'].includes(r.status)))return blocked('Eine aktuelle ausdrücklich bestätigte Depot-/Quellzuordnung ohne Manual- oder Quellenkonflikt ist erforderlich.');
 const accountId=binding.contexts[0].accountId;
 const reconciliation=reconcileFlatexPositions(prepared,model,accountId);
 if(reconciliation.results.some(r=>!r.positionId))return blocked('Jede ISIN muss genau einer bestehenden Anlage im gewählten Depot zugeordnet sein.');
 const positions=reconciliation.results.map(r=>model.positions.find(p=>p.id===r.positionId));
 if(positions.some(p=>!['etf','stock','fund'].includes(p.kind)||p.currency!=='EUR'||p.wallet?.enabled||p.managementSource==='wallet'))return blocked('Nur bestehende EUR-Positionen vom Typ ETF, Aktie oder Fonds ohne Walletverwaltung sind qualifiziert.');
 let preview;
 if(options.mode==='backfill'){
  const result=prepareFlatexBackfillPreview(model,prepared,accountId);
  if(!result.eligible)return blocked(result.reason);preview=result.preview;
 }else{
  preview=previewCSV(model,prepared.parsed,prepared.mapping,{allowedAccountId:accountId});
  if(preview.issues.length)return blocked('Gemeinsame Importprüfung meldet Quellen-, Kosten- oder Bestandskonflikte.');
  const touched=new Set(preview.rows.filter(r=>r.status==='ready').map(r=>r.row.positionId));
  for(const p of positions.filter(p=>touched.has(p.id))){
   if(units(p.quantityExact??p.quantity)!==0n||p.costBasisExact!=null||p.costBasisEUR!=null||p.realizedPnLExact!=null||p.realizedPnLEUR!=null||
    model.bookings.some(b=>[b.positionId,b.targetPositionId,b.cashPositionId].includes(p.id))||
    model.journalEntries.some(e=>e.postings?.some(x=>x.positionId===p.id))||
    (model.openingPositions||[]).some(o=>o.positionId===p.id&&(o.asOf||units(o.quantityExact)!==0n||o.costBasisExact!=null||o.realizedPnLExact!=null))||
    (model.snapshots||[]).some(s=>s.byPosition&&Object.hasOwn(s.byPosition,p.id)&&units(s.byPosition[p.id])!==0n))return blocked('Neue native Historie nur in eine leere ungeschützte Position; vorhandene Bestände über den geprüften Backfillpfad abgleichen.');
  }
 }
 if(preview.issues.length||preview.skipped||preview.ready+preview.duplicates!==prepared.parsed.rows.length||!ledgerQuantityAudit(preview.simulated).ok)return blocked('Kein vollständiger atomarer Simulationsnachweis.');
 return {kind:'flatex-native-trade-preview',eligible:true,ready:false,writeEnabled:false,reason:'',prepared,preview,
  note:'Gemeinsame Simulation ohne UI- oder Übernahmefreigabe. Nebenkosten und vollständige historische Abdeckung bleiben ungeprüft.'};
}

/** Qualify a complete follow-up against already journaled 1:1 source pairs. */
export function knownFlatexFollowup(model,documents){
 try{
  const {identities,pairs,reviewCount}=inspectFlatexNetPairs(documents);
  if(reviewCount||!pairs.length||pairs.some(pair=>pair.version!==1)||
   identities.rows.some(row=>!row.sourceId||!row.externalId||!pairs.some(pair=>[pair.depot,pair.account].some(source=>
    source.sourceId===row.sourceId&&source.externalId===row.externalId&&source.payloadDigest===row.payloadDigest))))return null;
  const prior=model.bookings.filter(b=>b.netSettlement?.version===1&&!b.netFunding&&sourceUnmodified(model,b));
  if(!pairs.some(pair=>prior.some(b=>b.netSettlement.id===pair.id)))return null;
  const depotSource=pairs[0].depot.sourceId,cashSource=pairs[0].account.sourceId;
  if(pairs.some(pair=>pair.depot.sourceId!==depotSource||pair.account.sourceId!==cashSource))return null;
  const positionAccounts=new Map(model.positions.map(p=>[p.id,p.accountId]));
  const depotIds=new Set(prior.filter(b=>b.netSettlement.depot.sourceId===depotSource).map(b=>b.accountId));
  const cashIds=new Set(prior.filter(b=>b.netSettlement.account.sourceId===cashSource).map(b=>positionAccounts.get(b.cashPositionId)));
  if(depotIds.size!==1||cashIds.size!==1)return null;
  const [depotId]=depotIds,[cashId]=cashIds;
  if(!depotId||!cashId||depotId===cashId)return null;
  const bindings={[depotSource]:{accountId:depotId},[cashSource]:{accountId:cashId}};
  for(const context of reviewNativeFlatexBindings(model,identities,bindings).contexts){
   if(!context.accountSnapshot)return null;
   Object.assign(bindings[context.sourceId],{confirmed:true,accountSnapshot:context.accountSnapshot});
  }
  const result=prepareNativeFlatexPreview(model,documents,bindings,{mode:'net',selectedIds:pairs.map(pair=>pair.id)});
  if(!result.eligible||result.preview.ready+result.preview.duplicates!==pairs.length||!result.preview.duplicates)return null;
  return {accountId:depotId,preview:result.preview};
 }catch{return null;}
}

/**
 * Conservative historical trade replacement for manually observed positions.
 *
 * A complete nonnegative CSV trade sequence may replace a manual opening
 * quantity ONLY if its final balance agrees exactly with today's quantity,
 * there is no prior booking/journal for the position and no pre-existing
 * trusted cost basis or realised P&L to lose.
 *
 * All transformations happen on clones. The returned preview is compatible
 * with importCSV's original-model baseline check and atomic commit. Missing
 * broker charges remain unknown: reconstructed cost bases and realised P&L are
 * deliberately null even when gross execution prices are known.
 *
 * Passing this check does NOT prove the export covers earlier corporate
 * actions or excluded cash settlements. User acknowledgement is mandatory.
 */
export function prepareFlatexBackfillPreview(model,prepared,accountId,options={}){
 const blocked=reason=>({eligible:false,reason,preview:null,positions:[]});
 if(!accountId||!flatexCustodyAccounts(model).some(a=>a.id===accountId))
  return blocked('Ein vorhandenes Flatex-Wertpapierdepot auswählen.');
 if(!prepared?.parsed?.rows?.length)return blocked('Keine Wertpapierkäufe und -verkäufe in den Dateien.');
 if(prepared.depotIdentifiers?.length>1)return blocked('Mehrere Depotnummern: die Historien einzeln je Depot importieren.');
 if(prepared.issues?.length)return blocked('Unbekannte, fehlerhafte oder mehrdeutige Depot- und Kontovorgänge müssen zuerst geklärt werden.');
 if(options.skippedLines?.length)return blocked('Für die historische Rekonstruktion dürfen keine Buchungen übersprungen werden.');
 if(options.cashPositionId)return blocked('Historische Wertpapierkäufe zunächst ohne automatisches Verrechnungskonto rekonstruieren.');
 const check=reconcileFlatexPositions(prepared,model,accountId);
 if(check.results.some(x=>x.status!=='arithmetically-aligned'))
  return blocked('Die CSV-Käufe und -Verkäufe ergeben nicht für alle Anlagen genau den aktuellen Bestand ohne erforderlichen Anfangsbestand.');
 const ids=new Set(check.results.map(x=>x.positionId));
 if(!ids.size)return blocked('Keine eindeutig zugeordneten Wertpapiere gefunden.');
 const selected=(model.positions||[]).filter(p=>ids.has(p.id));
 if(selected.some(p=>p.wallet?.enabled||p.managementSource==='wallet'))
  return blocked('Automatisch verwaltete Wallet-Positionen können nicht rekonstruiert werden.');
 if(!selected.some(p=>units(p.quantityExact??p.quantity)>0n))
  return blocked('Es gibt keinen vorhandenen manuellen Anfangsbestand, der abgeglichen werden muss.');
 if(selected.some(p=>p.costBasisExact!=null||p.costBasisEUR!=null||
    p.realizedPnLExact!=null||p.realizedPnLEUR!=null))
  return blocked('Bereits erfasste Anschaffungskosten oder realisierte Ergebnisse dürfen nicht ersetzt werden.');
 if((model.bookings||[]).some(b=>ids.has(b.positionId)||ids.has(b.targetPositionId)||ids.has(b.cashPositionId)))
  return blocked('Zu den betroffenen Anlagen existieren bereits Buchungen. Historie nicht überschreiben.');
 if((model.journalEntries||[]).some(e=>e.postings?.some(p=>ids.has(p.positionId))))
  return blocked('Zu den betroffenen Anlagen existiert bereits ein Journal. Rückdatierung nicht erlaubt.');
 if(selected.some(p=>(model.openingPositions||[]).some(o=>o.positionId===p.id&&
    (o.asOf||o.costBasisExact!=null||o.realizedPnLExact!=null))))
  return blocked('Ein datierter Eröffnungsbestand oder bereits dokumentierte Anschaffungskosten dürfen nicht überschrieben werden.');
 const earliest=prepared.parsed.rows.map(r=>r.date).sort()[0];
 if((model.snapshots||[]).some(shot=>shot.date<earliest&&selected.some(p=>
    shot.byPosition&&Object.hasOwn(shot.byPosition,p.id)&&units(shot.byPosition[p.id])!==0n)))
  return blocked('Ein älterer Bewertungstag enthält bereits einen Wert für dieses Wertpapier. Die historische Rekonstruktion muss zuerst mit den Bewertungsdaten abgeglichen werden.');
 if((prepared.parsed.rows||[]).some(x=>!['buy','sell'].includes(x.type)||!x.externalId))
  return blocked('Die Exportdaten enthalten Vorgänge ohne eindeutige Importidentität.');
 const original=JSON.stringify(model),draft=structuredClone(model);
 for(const p of draft.positions.filter(p=>ids.has(p.id))){
  p.quantityExact='0';p.quantity=0;
  p.costBasisExact=null;p.costBasisEUR=null;
  p.realizedPnLExact=null;p.realizedPnLEUR=null;
 }
 for(const opening of draft.openingPositions||[]){
  if(ids.has(opening.positionId)){
   opening.quantityExact='0';opening.costBasisExact=null;opening.realizedPnLExact=null;
  }
 }
 let result;
 try{result=previewCSV(draft,prepared.parsed,prepared.mapping,{
  ...options,allowedAccountId:accountId,skippedLines:[]
 });}catch(e){return blocked('Historische Vorschau fehlgeschlagen: '+e.message);}
 if(result.issues.length||result.ready!==prepared.parsed.rows.length||result.duplicates)
  return blocked('Mindestens eine historische Buchung konnte nicht chronologisch und eindeutig übernommen werden.');
 for(const p of result.simulated.positions.filter(p=>ids.has(p.id))){
  const old=model.positions.find(x=>x.id===p.id);
  if(units(p.quantityExact??p.quantity)!==units(old.quantityExact??old.quantity))
   return blocked('Rekonstruierte und beobachtete Stückzahl stimmen nicht überein.');
  // No actual fee, withholding tax or corporate-action completeness proof exists.
  p.costBasisExact=null;p.costBasisEUR=null;
  p.realizedPnLExact=null;p.realizedPnLEUR=null;
 }
 const audit=ledgerQuantityAudit(result.simulated);
 if(!audit.ok)return blocked('Die rekonstruierten Journalbestände stimmen nicht überein.');
 const preview={...result,baseline:original};
 if(JSON.stringify(model)!==original)throw Error('Historische Vorschau hat das Original unerwartet verändert.');
 return {
  eligible:true,reason:'',
  positions:selected.map(p=>({id:p.id,name:p.name,quantityExact:String(p.quantityExact??p.quantity)})),
  preview,
  note:'Der beobachtete Gesamtbestand bleibt gleich. Nur die belegten Käufe und Verkäufe ersetzen die bisher undatierte Anfangsmenge; Gebühren, Steuern und steuerliche Anschaffungskosten bleiben ausdrücklich unbekannt. Historische Vollständigkeit wird nicht behauptet.'
 };
}
