import {validateNetSettlement,validateFlatexFundingProof,validateFlatexNetSettlements,hasFlatexNetState,netEvidenceExtension,validateNetAugmentationTransition} from './flatex-net-settlement.js';
import {importSourceKey,nativeBankSourceKey,bookingOwnership,sourceUnmodified,sourceDigest,validateNativeSourceEvidence,removedImportSources,importWasDeleted} from './import-identity.js';
import {units,exact} from './decimal.js';
import {applyJournalCostReplay,executeTransaction,ledgerQuantityAudit,openingOverlap,openingOverlapText,journalOpeningIndex,evidenceTimestamp} from './transactions.js';
import {safeImport,backup} from './model.js';
import {csvHeaderKey,readCSVRecords} from './csv-records.js';
/** Client-only CSV parser; never uploads the original document to a remote service. */
export function parseCSV(input,{delimiter,sourceName=''}={}){
 const lexed=readCSVRecords(input,{delimiter}),sep=lexed.delimiter,rows=lexed.records.map(r=>r.cells);
 if(rows.length<2||rows.length>5001)throw Error('CSV benötigt Kopfzeile und maximal 5.000 Datenzeilen.');
 const headers=rows.shift().map(h=>h.trim().slice(0,120));
 if(headers.some(x=>!x)||new Set(headers.map(x=>x.toLowerCase())).size!==headers.length)throw Error('Leere oder doppelte CSV-Spalten.');
 if(rows.some(x=>x.length!==headers.length))throw Error('CSV enthält Zeilen mit abweichender Spaltenanzahl.');
 return {delimiter:sep,sourceName:String(sourceName),headers,rows:rows.map(values=>Object.fromEntries(headers.map((h,i)=>[h,values[i].trim()])))};
}
export const CSV_FIELDS=['date','type','position','quantity','unitPrice','feeEUR','taxEUR','fxRate','cashPosition','notes','externalId'];
const auto={date:/^(datum|date|trade.?date|buchungsdatum)$/i,type:/^(typ|type|transaktion|vorgang)$/i,position:/^(isin|symbol|ticker|position|wertpapier|asset)$/i,quantity:/^(menge|quantity|stueck|stück|anzahl|shares)$/i,unitPrice:/^(kurs|price|unit.?price|preis)$/i,feeEUR:/^(gebuehr|gebühr|fee|fees)$/i,taxEUR:/^(tax|steuer|steuern)$/i,fxRate:/^(fx|wechselkurs|fxrate)$/i,cashPosition:/^(verrechnungskonto|cashposition|cash.?account)$/i,notes:/^(notiz|notes|comment|beschreibung)$/i,externalId:/^(id|trade.?id|referenz|external.?id)$/i};
export const inferMapping=headers=>Object.fromEntries(CSV_FIELDS.map(f=>[f,headers.find(h=>auto[f]?.test(csvHeaderKey(h)))||'']));
export function normalizeCSVNumber(input,{optional=false}={}){
 let s=String(input??'').trim().replace(/[\u00A0\u202F\s']/g,'');
 if(!s){if(optional)return '0';throw Error('Pflichtbetrag fehlt.');}
 if(!/^[+-]?[\d.,]+$/.test(s))throw Error('Ungültiger Zahlenwert.');
 if(s.includes(',')&&s.includes('.')){const decimal=s.lastIndexOf(',')>s.lastIndexOf('.')?',':'.';const group=decimal===','?'.':',';s=s.replaceAll(group,'').replace(decimal,'.');}
 else if(s.includes(','))s=s.replace(',','.');
 else if((s.match(/\./g)||[]).length>1)s=s.replaceAll('.','');
 return exact(units(s));
}
function typeOf(value){const t=String(value??'').toLowerCase().trim();return ({kauf:'buy',buy:'buy',verkauf:'sell',sell:'sell',einzahlung:'deposit',deposit:'deposit',auszahlung:'withdraw',withdraw:'withdraw',dividende:'dividend',dividend:'dividend',zinsen:'interest',interest:'interest',gebühr:'fee',gebuehr:'fee',fee:'fee',steuer:'tax',tax:'tax',reward:'reward',airdrop:'airdrop',transfer:'transfer'})[t]||null;}
const sourceConflict=message=>Object.assign(Error(message),{code:'source-conflict'});
const fingerprint=r=>JSON.stringify([r.date,r.type,r.positionId,r.quantity,r.unitPrice,r.feeEUR,r.taxEUR,r.fxRate,r.externalId||'']);
function resolvePosition(model,key,defaultId,allowedAccountId=''){
 const needle=String(key||'').trim().toLowerCase();
 if(!needle){const p=model.positions.find(p=>p.id===defaultId);if(!p)throw Error('Anlage fehlt – bitte diese Buchung ausdrücklich zuordnen.');return p;}
 const hits=model.positions.filter(p=>(!allowedAccountId||p.accountId===allowedAccountId)&&[p.id,p.name,p.isin,p.symbol].some(s=>s&&String(s).toLowerCase()===needle));
 if(hits.length!==1)throw Error('Anlage nicht eindeutig erkannt: '+needle.slice(0,42)+'. Bitte zuordnen.');
 return hits[0];
}
/** Preview never changes original portfolio; transaction engine validates clone only. */
export function previewCSV(model,parsed,mapping,{defaultPositionId='',cashPositionId='',positionOverrides={},skippedLines=[],allowedAccountId='',allowedCashAccountId,fxRateOverrides={},sourceId='generic-csv',sourceIdentities={}}={}){
 const baseline=JSON.stringify(model);
 const draft=structuredClone(model),claimedIds=new Set();
 let nativeSeen=model.bookings.some(b=>b.importSource?.sourceId?.startsWith('flatex-native-'));
 const fileDigest=sourceDigest(JSON.stringify([parsed.sourceName||'',parsed.headers,parsed.rows]));
 const removed=removedImportSources(model);
 const list=[],issues=[],occurrences=new Map(),ignored=new Set(skippedLines.map(Number));let duplicates=0;
 const mapped=parsed.rows.map((data,index)=>({data,index:index+2,date:String(data[mapping.date]||'').trim()})).sort((a,b)=>a.date.localeCompare(b.date)||a.index-b.index);
 const disputed=new Map();
 const openings=journalOpeningIndex(model);
 if(openings.size){
  const groups=new Map();
  const timeHeader=parsed.headers.find(header=>/^(zeitstempel|ausführungszeit|timestamp|trade ?time)$/i.test(csvHeaderKey(header)));
  const orderHeader=parsed.headers.find(header=>/^(order ?id|ordernummer)$/i.test(header.trim()));
  for(const item of mapped){
   const order=String(item.data[orderHeader]??'').trim();
   const key=order?JSON.stringify([item.date,order]):item.index;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(item);
  }
  for(const group of groups.values()){
   const positions=[];
   let complete=true;
   for(const {data,index} of group){
    try{
     const position=resolvePosition(draft,positionOverrides[index]||data[mapping.position],defaultPositionId,allowedAccountId);
     positions.push(position.id);
     const type=typeOf(data[mapping.type]),cashName=String(data[mapping.cashPosition]??'').trim();
     const cashId=cashName?resolvePosition(draft,cashName,'',allowedCashAccountId).id:cashPositionId;
     if(['buy','sell'].includes(type)){
      if(cashId)positions.push(cashId);
      else complete=false;
     }
     if(ignored.has(index))complete=false;
    }catch{complete=false;}
   }
   const times=new Set(group.map(item=>evidenceTimestamp(item.data[timeHeader])));
   const time=times.size===1?[...times][0]:null;
   const status=openingOverlap(model,group[0].date,positions,{complete,openings,time});
   if(status!=='new')for(const item of group)disputed.set(item.index,status);
  }
 }
 for(const item of mapped){
  if(ignored.has(item.index)){list.push({line:item.index,status:'skipped'});continue;}
  try{
   const d=item.data,type=typeOf(d[mapping.type]);if(!type)throw Error('Buchungstyp unbekannt.');
   const pos=resolvePosition(draft,positionOverrides[item.index]||d[mapping.position],defaultPositionId,allowedAccountId);
   if(allowedAccountId&&pos.accountId!==allowedAccountId)throw Error('Anlage gehört nicht zum gewählten Konto. Bitte Kontozuordnung prüfen.');
   const qty=normalizeCSVNumber(d[mapping.quantity]);
   if(['buy','sell'].includes(type)&&!String(d[mapping.unitPrice]??'').trim())throw Error('Historischer Ausführungskurs fehlt. Aktueller Kurs wird nicht eingesetzt.');
   const price=normalizeCSVNumber(d[mapping.unitPrice]||pos.price,{optional:true});
   const fee=normalizeCSVNumber(d[mapping.feeEUR],{optional:true});
   const tax=normalizeCSVNumber(d[mapping.taxEUR],{optional:true});
   const providedFx=Object.hasOwn(fxRateOverrides,item.index)?fxRateOverrides[item.index]:(d[mapping.fxRate]||(pos.currency==='EUR'?'1':''));
   if(pos.currency!=='EUR'&&!String(providedFx).trim())throw Error('Historischer Wechselkurs fehlt. Bitte den tatsächlichen Brokerkurs in EUR je Handelswährung eingeben.');
   const fx=normalizeCSVNumber(providedFx,{optional:pos.currency==='EUR'});
   const ref=String(d[mapping.externalId]||'').trim();
   if(ref.length>200)throw Error('Buchungs-ID ist zu lang.');
   const linked=String(d[mapping.cashPosition]||'').trim();
   const c=linked?resolvePosition(draft,linked,'',allowedCashAccountId).id:(['buy','sell'].includes(type)?cashPositionId||'':'');
   if(c&&allowedCashAccountId!==undefined&&!draft.positions.some(p=>p.id===c&&p.kind==='cash'&&p.accountId===allowedCashAccountId))
    throw Error('Verrechnungskonto weicht von der bestätigten Kontobindung ab.');
   const row={type,date:item.date,positionId:pos.id,quantity:qty,unitPrice:price,feeEUR:fee,taxEUR:tax,fxRate:fx,cashPositionId:c,notes:String(d[mapping.notes]||'').slice(0,180),externalId:ref};
   const origin=sourceIdentities[item.index]||parsed.sourceIdentities?.[item.index];
   const trade=['buy','sell'].includes(type);
   const feeKnown=!!String(d[mapping.feeEUR]??'').trim()&&origin?.costsVerified!==false;
   const taxKnown=!!String(d[mapping.taxEUR]??'').trim()&&origin?.costsVerified!==false;
   const costsKnown=!trade||(feeKnown&&taxKnown);
   if(trade){if(!feeKnown)row.feeEUR=null;if(!taxKnown)row.taxEUR=null;}
   const identity={sourceId:origin?.sourceId||sourceId,externalId:origin?.externalId??ref,sourceEvidence:origin?.sourceEvidence};
   const evidence=validateNativeSourceEvidence(identity);
   if(origin?.netSettlement){
    const n=validateNetSettlement(origin.netSettlement);
    if(!evidence||identity.sourceId!==n.depot.sourceId||identity.externalId!==n.depot.externalId||evidence.payloadDigest!==n.depot.payloadDigest||costsKnown||!c)throw Error('Nettocash ohne passende native Paarherkunft.');
    row.netSettlement=structuredClone(n);row.tradeAmountEURExact=n.grossExact;
   }
   const sourceRow=evidence?{...row,sourceEvidence:evidence}:row;
   if(row.netSettlement){delete sourceRow.netSettlement;sourceRow.netSettlementId=origin.netSettlement.id;sourceRow.netCashExact=origin.netSettlement.cashExact;}
   if(origin?.netFunding){
    const f=validateFlatexFundingProof(origin.netFunding),member=origin.netFundingMember,s=member==='trade'?f.settlement.depot:member==='funding'?f.funding:null;
    if(!s||!evidence||identity.sourceId!==s.sourceId||identity.externalId!==s.externalId||evidence.payloadDigest!==s.payloadDigest||
     (member==='trade'?row.netSettlement?.id!==f.settlement.id:type!=='deposit'||item.date!==f.date||qty!==f.cashExact||c||price!=='1'||fee!=='0'||tax!=='0'||fx!=='1'))throw Error('Finanzierungsrolle oder native Mitgliedsquelle widersprüchlich.');
    sourceRow.netFundingId=f.id;sourceRow.netFundingMember=member;
    row.netFunding=f;row.netFundingMember=member;
   }
   // Leave room for the later settlement metadata within the provenance bound.
   const fields=origin?.nativeDepotFields;
   if(Array.isArray(fields)&&fields.every(value=>typeof value==='string'&&value.length<=300)&&
      JSON.stringify({...sourceRow,nativeDepotFields:fields}).length<=3600){
    sourceRow.nativeDepotFields=fields;
   }
   const source={version:1,sourceId:identity.sourceId,accountId:pos.accountId,
    externalId:identity.externalId,sourcePayload:JSON.stringify(sourceRow),fileId:origin?.fileId||fileDigest+':'+item.index,occurrence:1,ownership:'imported',ownedSnapshot:''};
   // An omitted settlement selection on repeat import cannot erase the
   // previously confirmed link; an explicitly changed selection conflicts.
   const samePayload=prior=>{
    const previous=JSON.parse(prior.sourcePayload),current={...sourceRow};
    delete previous.nativeDepotFields;
    delete current.nativeDepotFields;
    if(!current.cashPositionId&&!linked&&!cashPositionId)current.cashPositionId=previous.cashPositionId;
    return JSON.stringify(previous)===JSON.stringify(current);
   };
   const key=importSourceKey(source);
   if(importWasDeleted(model,source))throw sourceConflict('Diese Quelle könnte eine ausdrücklich gelöschte Importbuchung erneut anlegen. Wiederimport bleibt gesperrt.');
   if(evidence&&draft.bookings.some(b=>nativeBankSourceKey(b.importSource)===nativeBankSourceKey(source)&&b.accountId!==source.accountId))
    throw sourceConflict('Diese native Bankquelle wurde bereits einem anderen Portfolio-Konto zugeordnet. Keine erneute Buchungswirkung.');
   if(removed.some(prior=>(prior.accountId===source.accountId&&((source.externalId&&prior.externalId===source.externalId)||prior.fileId===source.fileId||(!source.externalId&&(()=>{const old=JSON.parse(prior.sourcePayload);return old.positionId===row.positionId&&old.date===row.date&&old.type===row.type;})())))))
    throw sourceConflict('Diese Quelle könnte eine ausdrücklich gelöschte Importbuchung erneut anlegen. Kein automatischer Wiederimport; Rücknahme oder geprüfte Sicherung verwenden.');
   const matches=key?draft.bookings.filter(b=>importSourceKey(b.importSource)===key):[];
   if(matches.length){
    if(matches.length!==1||!samePayload(matches[0].importSource))
     throw sourceConflict('Quellkonflikt: dieselbe Buchungs-ID enthält abweichende Angaben. Bitte prüfen.');
    if(!sourceUnmodified(draft,matches[0]))throw sourceConflict('Manuell geänderte Buchung bleibt geschützt. Bitte Importkonflikt prüfen.');
    duplicates++;list.push({line:item.index,status:'duplicate',row});continue;
   }
   if(evidence)nativeSeen=true;
   if(nativeSeen&&draft.bookings.some(b=>b.accountId===source.accountId&&Boolean(evidence)!==Boolean(b.importSource?.sourceId?.startsWith('flatex-native-'))&&
      (((b.importSource?.sourceId==='flatex-at'||source.sourceId==='flatex-at')&&b.importSource?.externalId===source.externalId)||(b.positionId===row.positionId&&b.date===row.date&&b.type===row.type))))
    throw sourceConflict('Native und andere Buchungsherkunft könnten dieselbe Quelle betreffen. Bitte Herkunft ausdrücklich prüfen.');
   const base=fingerprint(row);
   const count=ref?1:(occurrences.get(base)||0)+1;
   if(!ref)occurrences.set(base,count);
   // Identical rows in one file may be distinct transactions. Keep a stable
   // occurrence number, while explicit broker transaction IDs stay unique.
   const id=count===1?base:base+'#'+count;
   if(importWasDeleted(model,source,id))throw sourceConflict('Diese Quelle könnte eine ausdrücklich gelöschte Importbuchung erneut anlegen. Wiederimport bleibt gesperrt.');
   source.occurrence=count;
   const fileMatches=draft.bookings.filter(b=>b.importSource?.sourceId===source.sourceId&&
    b.importSource.accountId===source.accountId&&b.importSource.fileId===source.fileId);
   if(fileMatches.length){
    const prior=fileMatches[0];
    if(fileMatches.length!==1||(claimedIds.has(prior.id)&&!origin?.fileId)||!samePayload(prior.importSource)||!sourceUnmodified(draft,prior))
     throw sourceConflict('Dateikonflikt oder manuell geänderte Buchung. Bitte prüfen.');
    claimedIds.add(prior.id);duplicates++;list.push({line:item.index,status:'duplicate',row});continue;
   }
   // Legacy fingerprints do not prove a source/file identity. Matching values
   // in another document are only review candidates, never automatic skips.
   const legacy=model.bookings.some(b=>!b.importSource&&b.importFingerprint&&(b.importFingerprint===id||
    (b.positionId===row.positionId&&b.date===row.date&&b.type===row.type)));
   const economic=r=>JSON.stringify([r.date,r.type,r.positionId,r.quantity,r.unitPrice,r.feeEUR,r.taxEUR,r.fxRate,r.cashPositionId||'']);
   const candidate=!source.externalId&&draft.bookings.some(b=>{
    // Identical rows inside one original file may be independent fills.
    if(b.importSource?.fileId?.split(':')[0]===source.fileId.split(':')[0])return false;
    if(b.importSource?.accountId!==source.accountId)return false;
    try{return economic(JSON.parse(b.importSource.sourcePayload))===economic(row);}catch{return false;}
   });
   if(legacy||candidate)throw sourceConflict('Mögliche bereits vorhandene Buchung aus einer anderen oder älteren Datei. Bitte ausdrücklich prüfen; keine automatische Übernahme.');
   const overlap=disputed.get(item.index);
   if(overlap){
    list.push({line:item.index,status:overlap,row,message:openingOverlapText[overlap]});
    continue;
   }
   if(!costsKnown){
    if(c&&!row.netSettlement)throw Error('Gebühren oder Steuern fehlen. Für eine Geldbuchung bitte belegte Werte (auch 0) in der CSV angeben; sonst ohne Verrechnungskonto nur Stückzahlen übernehmen.');
    if(pos.costBasisExact!=null||pos.costBasisEUR!=null||pos.realizedPnLExact!=null||pos.realizedPnLEUR!=null)
     throw Error('Unbekannte Nebenkosten: vorhandene bestätigte Anschaffungskosten bleiben geschützt. Bitte Abrechnung ergänzen.');
   }
   const event=executeTransaction(draft,row);const booking=draft.bookings.find(b=>b.id===event.id);
   if(!costsKnown){
    const changed=draft.positions.find(p=>p.id===pos.id);
    changed.costBasisExact=null;changed.costBasisEUR=null;changed.realizedPnLExact=null;changed.realizedPnLEUR=null;
    if(!feeKnown)booking.feeEUR=null;if(!taxKnown)booking.taxEUR=null;
    booking.costsVerified=false;
   }
   booking.importFingerprint=id;draft.journalEntries.find(j=>j.id===booking.journalEntryId).source='csv';
   if(origin?.netFunding){booking.netFunding=structuredClone(origin.netFunding);booking.netFundingMember=origin.netFundingMember;if(booking.netFundingMember==='trade')booking.netAugmentation={version:3,fundingId:booking.netFunding.id};}
   source.occurrence=count;source.ownedSnapshot=bookingOwnership(draft,booking);booking.importSource=source;
   list.push({line:item.index,status:'ready',row});
  }catch(e){issues.push({line:item.index,code:e.code||'invalid-row',message:String(e.message).slice(0,200)});list.push({line:item.index,status:'error',message:String(e.message).slice(0,200)});}
 }
 if(!issues.length){
  const protectedPositions=new Set(draft.bookings.filter(booking=>booking.netSettlement).map(booking=>booking.positionId));
  const costPositions=[...new Set(list.filter(item=>item.status==='ready'&&['buy','sell'].includes(item.row.type)&&
   item.row.feeEUR!==null&&item.row.taxEUR!==null&&!protectedPositions.has(item.row.positionId)).map(item=>item.row.positionId))];
  try{applyJournalCostReplay(draft,costPositions);}
  catch(error){issues.push({line:null,code:'fifo-replay',message:String(error.message).slice(0,200)});}
 }
 return {rows:list,issues,duplicates,skipped:list.filter(r=>r.status==='skipped').length,ready:list.filter(r=>r.status==='ready').length,simulated:draft,baseline};
}
/** All-or-nothing commit. An invalid row never leaves partial imported positions. */
export function importCSV(model,preview){
 if(typeof preview.baseline!=='string'||preview.baseline!==JSON.stringify(model))throw Error('Das Portfolio wurde seit der CSV-Vorschau verändert. Bitte Vorschau erneut erstellen.');
 if(preview.issues.length)throw Error('CSV enthält fehlerhafte Zeilen – vor Import korrigieren.');
 if(!preview.ready&&!preview.evidenceUpdates)return {imported:0,duplicates:preview.duplicates};
 const next=structuredClone(preview.simulated);
 if(preview.netAugmentation!==undefined){
  const augmented=validateNetAugmentationTransition(model,next,preview.netAugmentation);
  if(preview.ready!==augmented||preview.duplicates!==0||preview.evidenceUpdates||preview.skipped)throw Error('Ungültige Stückhistorienergänzung.');
  safeImport(JSON.parse(backup(next)));
  if(!ledgerQuantityAudit(next).ok)throw Error('Ergänzungsjournal und Bestände widersprechen sich.');
  Object.assign(model,next);return {imported:0,augmented,duplicates:0};
 }
 const replacement=preview.netOpeningReplacement;
 const removedBooks=new Set(),removedJournals=new Set();
 if(replacement!==undefined){
  const invalid=()=>{throw Error('Historischer Import ersetzt keinen eindeutig bestätigten Endbestand.');};
  const {bookingIds,auditIds}=replacement,equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(!preview.netBackfill||!Array.isArray(bookingIds)||!Array.isArray(auditIds)||
   !bookingIds.length||bookingIds.length!==auditIds.length||new Set(bookingIds).size!==bookingIds.length||
   new Set(auditIds).size!==auditIds.length||!equal(model.positions,next.positions))invalid();
  const priorIds=new Set(model.bookings.map(b=>b.id));
  const added=next.bookings.filter(b=>!priorIds.has(b.id));
  if(added.length!==preview.ready||added.some(b=>!b.netSettlement||b.netSettlement.version!==1))invalid();
  for(const [index,id] of bookingIds.entries()){
   const booking=model.bookings.find(b=>b.id===id);
   const journal=model.journalEntries.find(e=>e.id===booking?.journalEntryId);
   const audit=next.journalEntries.find(e=>e.id===auditIds[index]);
   const flows=model.externalCashFlows.filter(flow=>flow.id===id);
   const trading=added.filter(b=>[b.positionId,b.cashPositionId].includes(booking?.positionId));
   const position=model.positions.find(p=>p.id===booking?.positionId);
   if(booking?.opening?.boundary!=='end'||booking.importSource||journal?.source!=='manual'||
    !trading.length||trading.some(b=>b.date>booking.date)||!position||units(position.quantityExact)!==units(booking.quantityExact)||
    next.bookings.some(b=>b.id===id)||next.journalEntries.some(e=>e.id===journal.id)||model.journalEntries.some(e=>e.id===audit?.id)||
    audit?.type!=='booking-management-audit'||audit.managementAudit?.action!=='remove'||
    !equal(audit.managementAudit?.originals,[{booking,journal,flows}])||!equal(audit.managementAudit?.afterBookings,[null]))invalid();
   removedBooks.add(id);removedJournals.add(journal.id);
  }
  if(!equal(next.externalCashFlows,model.externalCashFlows.filter(flow=>!removedBooks.has(flow.id))))invalid();
 }
 if(next.bookings.length!==(model.bookings||[]).length+preview.ready-removedBooks.size||(next.version!==model.version&&!(next.version===5&&[3,4].includes(model.version)&&hasFlatexNetState(next)))||
    model.bookings.some(b=>!removedBooks.has(b.id)&&!next.bookings.some(n=>n.id===b.id&&(JSON.stringify(n)===JSON.stringify(b)||(preview.evidenceUpdates&&netEvidenceExtension(b,n)))))||
    model.journalEntries.some(e=>!removedJournals.has(e.id)&&!next.journalEntries.some(n=>n.id===e.id&&JSON.stringify(n)===JSON.stringify(e))))throw Error('CSV-Vorschau stimmt nicht zum Datenmodell.');
 validateFlatexNetSettlements(next);safeImport(JSON.parse(backup(next)));
 if(!ledgerQuantityAudit(next).ok)throw Error('CSV-Journal und Bestände widersprechen sich. Nichts übernommen.');
 Object.assign(model,next);return {imported:preview.ready,duplicates:preview.duplicates};
}
