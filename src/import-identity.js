import {BITPANDA_HEADERS} from './bitpanda-preview.js';
/** Versioned provenance, not a second journal. Legacy bookings remain untouched. */
import {units,mul} from './decimal.js';
import {FLATEX_NATIVE_COLUMNS,nativeFlatexColumns,nativeFlatexScope,parseFlatexNativeCSV,FLATEX_MISSING_SCOPE} from './flatex-native.js';
const nativeReference=v=>typeof v==='string'&&v.trim()!==''&&v.trim()!=='-'&&v.length<=200&&!/[\u0000-\u001f\u007f-\u009f]/.test(v);
/** Reserved optional evidence inside the existing sourcePayload, not a new schema. */
export function validateNativeSourceEvidence(source){
 const native=typeof source?.sourceId==='string'&&source.sourceId.startsWith('flatex-native-'),v=source?.sourceEvidence;
 if(!native){if(v!==undefined)throw Error('Native Quellevidenz benötigt ihren eigenen Namespace.');return undefined;}
 if(!/^flatex-native-v1:(depot|account):[a-f0-9]{64}$/.test(source.sourceId)||!nativeReference(source.externalId)||!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='payloadDigest,version'||v.version!==1||typeof v.payloadDigest!=='string'||!/^[a-f0-9]{64}$/.test(v.payloadDigest))throw Error('Native Quellidentität oder Quellevidenz ungültig.');
 return {version:1,payloadDigest:v.payloadDigest};
}
export function readRetainedFlatexDepot(source,payload=JSON.parse(source.sourcePayload)){
 const fields=payload?.nativeDepotFields;
 if(fields===undefined)return null;
 if(!source.sourceId.startsWith('flatex-native-v1:depot:')||!Array.isArray(fields)||
  fields.length!==FLATEX_NATIVE_COLUMNS.depot.length||fields.some(value=>typeof value!=='string'||value.length>300)){
  throw Error('Gespeicherter Flatex-Depotbeleg ist ungültig.');
 }
 const quote=value=>'"'+value.replaceAll('"','""')+'"';
 const document=parseFlatexNativeCSV(
  FLATEX_NATIVE_COLUMNS.depot.map(column=>quote(column.header)).join(';')+'\n'+fields.map(quote).join(';'));
 const row=inspectNativeFlatexSourceIdentities([document]).rows[0];
 if(row.status!=='candidate-source'||row.sourceId!==source.sourceId||row.externalId!==source.externalId||
    row.payloadDigest!==payload.sourceEvidence?.payloadDigest){
  throw Error('Gespeicherter Flatex-Depotbeleg widerspricht seiner Quellenidentität.');
 }
 return document;
}
export function importSourceKey(source){
 return source?.externalId?JSON.stringify([source.sourceId,source.accountId,source.externalId]):null;
}
/** Native bank identity already includes its bank scope; a local account cannot create a new source. */
export function nativeBankSourceKey(source){
 return /^flatex-native-v1:(depot|account):[a-f0-9]{64}$/.test(source?.sourceId||'')&&source?.externalId?JSON.stringify([source.sourceId,source.externalId]):null;
}
// Index the original bank identities from existing portable provenance. A net
// trade owns its second (cash) source even though it has only one booking.
export function nativeFlatexSourceOwners(model){
 const owners=new Map(),positions=new Map((model.positions??[]).map(p=>[p.id,p]));
 function add(source,booking,accountId,payloadDigest,embedded=false){
  const key=nativeBankSourceKey(source);
  if(!key)return;
  const claims=owners.get(key)??[];
  claims.push({booking,accountId,payloadDigest,embedded});
  owners.set(key,claims);
 }
 for(const booking of model.bookings??[]){
  const source=booking.importSource;
  if(!nativeBankSourceKey(source))continue;
  let payload;
  try{payload=JSON.parse(source.sourcePayload);}catch{}
  add(source,booking,source.accountId,payload?.sourceEvidence?.payloadDigest);
  if(Array.isArray(payload?.relatedEvidence))for(const proof of payload.relatedEvidence){
   if(!Array.isArray(proof))continue;
   const [sourceId,externalId,payloadDigest]=proof;
   add({sourceId,externalId},booking,source.accountId,payloadDigest);
  }
  const settlement=booking.netSettlement?.account??booking.flatexCancellation?.account;
  if(settlement&&booking.cashPositionId)
   add(settlement,booking,positions.get(booking.cashPositionId)?.accountId,settlement.payloadDigest,true);
 }
 return owners;
}

/** Reject new overlaps with an embedded settlement, while preserving the
 * ability to open, restore or undo portfolios saved by earlier builds. */
export function assertFlatexSettlementOwnershipTransition(before,after){
 const hasEmbeddedSettlement=model=>model.bookings.some(b=>b.cashPositionId&&(b.netSettlement||b.flatexCancellation));
 if(!hasEmbeddedSettlement(before)&&!hasEmbeddedSettlement(after))return;
 const prior=nativeFlatexSourceOwners(before);
 const signature=({booking,accountId,payloadDigest,embedded})=>JSON.stringify([booking.id,accountId,payloadDigest,embedded]);
 for(const [key,owners] of nativeFlatexSourceOwners(after)){
  const previous=prior.get(key)??[];
  if(!owners.some(owner=>owner.embedded)&&!previous.some(owner=>owner.embedded))continue;
  if(new Set([...previous,...owners].map(owner=>owner.booking.id)).size<2)continue;
  const previousClaims=new Set(previous.map(signature));
  if(owners.some(owner=>!previousClaims.has(signature(owner))))
   throw Error('Flatex-Quellkonflikt: Der Abrechnungsbeleg gehört bereits zu einer Buchung. Bitte Import erneut prüfen.');
 }
}
export function bookingOwnership(model,booking){
 const fields=['date','type','positionId','accountId','quantityExact','quantity','unitPrice','feeEUR','taxEUR','fxRate','amountExactEUR','amountEUR','targetPositionId','cashPositionId','notes','costsVerified','netSettlement'];
 // Preserve existing snapshot bytes for every old booking. Only the explicit
 // cash augmentation opts into the additional, durable original-source audit.
 if(booking.netAugmentation!==undefined)fields.push('netAugmentation');
 if(booking.netMember!==undefined)fields.push('netMember');
 if(booking.netFunding!==undefined)fields.push('netFunding','netFundingMember');
 if(booking.flatexCancellation!==undefined)fields.push('flatexCancellation');
 if(booking.flatexIsinChange!==undefined)fields.push('flatexIsinChange');
 if(booking.type==='split')fields.push('ratioNumerator','ratioDenominator');
 if(booking.type==='isin_change')fields.push('newIsin');
 const entry=model.journalEntries?.find(e=>e.id===booking.journalEntryId);
 return JSON.stringify([fields.map(k=>booking[k]??null),entry??null]);
}
export function validateImportSource(value,accountId){
 if(value==null)return undefined;
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||
    !['imported','manual'].includes(value.ownership))throw Error('Ungültige Importherkunft im Backup.');
 const limits={sourceId:120,accountId:120,externalId:200,sourcePayload:4000,ownedSnapshot:20000,fileId:200};
 for(const [key,max] of Object.entries(limits)){
  if(typeof value[key]!=='string'||value[key].length>max||/[\u0000-\u001f]/.test(value[key]))throw Error('Ungültige Importherkunft: '+key);
 }
 if(!value.sourceId||!value.accountId||value.accountId!==accountId||!value.sourcePayload||!value.ownedSnapshot||
    !Number.isSafeInteger(value.occurrence)||value.occurrence<1)throw Error('Importherkunft passt nicht zur Buchung.');
 let payload;try{payload=JSON.parse(value.sourcePayload);}catch{}
 validateNativeSourceEvidence({...value,sourceEvidence:payload?.sourceEvidence});
 if(payload?.nativeDepotFields!==undefined)readRetainedFlatexDepot(value,payload);
 return Object.fromEntries(['version','sourceId','accountId','externalId','sourcePayload','ownedSnapshot','fileId','occurrence','ownership'].map(k=>[k,value[k]]));
}
export function sourceUnmodified(model,booking){
 return booking.importSource?.ownership==='imported'&&booking.importSource.ownedSnapshot===bookingOwnership(model,booking);
}

/** Pure native source offers. No account binding, deduplication or financial rows. */
export function inspectNativeFlatexSourceIdentities(documents){
 if(!Array.isArray(documents)||!documents.length||documents.length>20||documents.some(d=>d?.kind!=='flatex-native-document-preview'||d.version!==1||!Object.isFrozen(d)||d.ready!==false||d.writeEnabled!==false||!Array.isArray(d.rows)||!Object.isFrozen(d.rows)||!nativeFlatexColumns(d)))throw Error('Native Flatex-Quelldokumente fehlen oder sind ungeprüft.');
 const total=documents.reduce((n,d)=>n+d.rows.length,0);if(!total||total>5000)throw Error('Native Quellidentität benötigt 1 bis maximal 5.000 Zeilen.');
 const rows=[],keys=new Map();
 for(const [sourceIndex,d]of documents.entries()){
  const columns=nativeFlatexColumns(d),lines=new Set();
  if(!Array.isArray(d.columns)||d.columns.length!==columns.length||columns.some((c,i)=>d.columns[i]?.key!==c.key||d.columns[i]?.header!==c.header||d.columns[i]?.index!==i))throw Error('Native Flatex-Quellspalten ungeprüft.');
  for(const r of d.rows){
   if(!Number.isSafeInteger(r?.line)||r.line<2||lines.has(r.line)||!Object.isFrozen(r)||!Object.isFrozen(r.values)||!Array.isArray(r.fields)||!Object.isFrozen(r.fields)||r.fields.length!==columns.length||!Array.isArray(r.issues)||!Object.isFrozen(r.issues)||r.issues.some(i=>typeof i!=='string')||Object.keys(r.values).length!==columns.length||columns.some((c,i)=>typeof r.values[c.key]!=='string'||r.values[c.key]!==r.fields[i])||(r.order!==null&&typeof r.order?.reference!=='string'))throw Error('Native Flatex-Quellzeile nicht eindeutig prüfbar.');
   lines.add(r.line);const v=r.values,sourceScope=nativeFlatexScope(d,r),bankReference=v.transactionReference;
   const sourceId=nativeReference(sourceScope)?'flatex-native-v1:'+d.type+':'+sourceDigest(JSON.stringify(sourceScope)):null;
   const externalId=nativeReference(bankReference)?bankReference:null;
   const payloadDigest=sourceDigest(JSON.stringify([...columns.filter(c=>c.key!=='number').map(c=>[c.key,v[c.key]]),...(d.sourceContext?[['sourceContext',d.sourceContext]]:[])]));
   const entry={sourceIndex,line:r.line,sourceType:d.type,sourceScope,bankReference,orderReference:r.order?.reference??null,sourceId,externalId,payloadDigest,status:'source-review',identity:null,reasons:r.issues.filter(i=>!(d.sourceContext&&i===(d.type==='depot'?FLATEX_MISSING_SCOPE:FLATEX_MISSING_SCOPE.replace('Depotkennung','Kontokennung'))))};rows.push(entry);
   if(!sourceId||!externalId)entry.reasons.push('Quellkontext oder Bankreferenz fehlt oder ist ungeklärt; kein Ersatzschlüssel.');
   else{const key=JSON.stringify([sourceId,externalId]),list=keys.get(key)||[];list.push(entry);keys.set(key,list);}
  }
 }
 for(const list of keys.values()){
  const conflict=new Set(list.map(r=>r.payloadDigest)).size>1;
  for(const r of list){
   if(conflict){r.status='conflict';r.reasons.unshift('Dieselbe Quellidentität enthält geänderte Originalfelder.');}
   else if(list.length>1){r.status='overlap-review';r.reasons.unshift('Mehrere Vorkommen derselben Quelle; alle Zeilen bleiben erhalten.');}
   else if(!r.reasons.length){r.status='candidate-source';r.identity={sourceId:r.sourceId,externalId:r.externalId,sourceEvidence:{version:1,payloadDigest:r.payloadDigest},costsVerified:false};}
  }
 }
 const freeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
 return freeze({kind:'flatex-native-source-identities',version:1,ready:false,writeEnabled:false,rows,note:'Quellenidentitäten ohne Kontobindung, Authentizitätsnachweis, Finanzmapping, Deduplizierung oder Importfreigabe.'});
}

// SHA-256 of canonical parsed source data. Synchronous to preserve the existing
// side-effect-free preview API. No source document is persisted or uploaded.
const primes=[];
for(let n=2;primes.length<64;n++)if(!primes.some(p=>p*p<=n&&n%p===0))primes.push(n);
const initial=primes.slice(0,8).map(p=>(Math.sqrt(p)*2**32)>>>0);
const constants=primes.map(p=>(Math.cbrt(p)*2**32)>>>0);
const rotate=(x,n)=>(x>>>n)|(x<<(32-n));
export function sourceDigest(text){
 const bytes=new TextEncoder().encode(text),length=Math.ceil((bytes.length+9)/64)*64;
 const padded=new Uint8Array(length);padded.set(bytes);padded[bytes.length]=128;
 const data=new DataView(padded.buffer);data.setUint32(length-4,bytes.length*8);data.setUint32(length-8,Math.floor(bytes.length/2**29));
 const hash=[...initial],w=new Uint32Array(64);
 for(let offset=0;offset<length;offset+=64){
  for(let i=0;i<16;i++)w[i]=data.getUint32(offset+4*i);
  for(let i=16;i<64;i++){
   const a=w[i-15],b=w[i-2];
   w[i]=(w[i-16]+(rotate(a,7)^rotate(a,18)^(a>>>3))+w[i-7]+(rotate(b,17)^rotate(b,19)^(b>>>10)))>>>0;
  }
  let [a,b,c,d,e,f,g,h]=hash;
  for(let i=0;i<64;i++){
   const t1=(h+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+constants[i]+w[i])>>>0;
   const t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
   h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
  }
  [a,b,c,d,e,f,g,h].forEach((v,i)=>hash[i]=(hash[i]+v)>>>0);
 }
 return hash.map(n=>n.toString(16).padStart(8,'0')).join('');
}

/** Narrow provenance proof for removal, never permission to edit or import.
 * Native/broker/wallet and legacy identities require their own evidence contract.
 */
function genericImportRow(booking,journal){
  const s=validateImportSource(booking.importSource,booking.accountId);
  if(!s||Object.keys(booking.importSource).some(k=>!Object.hasOwn(s,k))||s.sourceId!=='generic-csv'||!s.externalId||!s.fileId||s.occurrence!==1||journal.source!=='csv'||
   !sourceUnmodified({journalEntries:[journal]},booking))return null;
  const r=JSON.parse(s.sourcePayload),keys='type date positionId quantity unitPrice feeEUR taxEUR fxRate cashPositionId notes externalId'.split(' ');
  if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))||r.externalId!==s.externalId||
   r.type!==booking.type||r.date!==booking.date||r.positionId!==booking.positionId||r.notes!==(booking.notes||''))return null;
  const fingerprint=JSON.stringify([r.date,r.type,r.positionId,r.quantity,r.unitPrice,r.feeEUR,r.taxEUR,r.fxRate,r.externalId]);
  return booking.importFingerprint===fingerprint?r:null;
}

export function provenCashImport(booking,journal){
 try{
  const r=genericImportRow(booking,journal);
  if(!r||!['deposit','withdraw','dividend','interest','fee','tax'].includes(booking.type)||r.cashPositionId||booking.cashPositionId||
   units(r.quantity)<=0n||units(r.quantity)!==units(booking.quantityExact)||units(r.unitPrice)!==units(1)||units(booking.unitPrice)!==units(1)||
   units(r.feeEUR)!==0n||units(r.taxEUR)!==0n||units(r.fxRate)!==units(1))return false;
  const q=units(r.quantity),sign=['deposit','dividend','interest'].includes(booking.type)?1n:-1n;
  const own=journal.postings?.filter(p=>p.positionId===booking.positionId),other=journal.postings?.filter(p=>p.positionId==null);
  const role=['deposit','withdraw'].includes(booking.type)?'external-clearing':['fee','tax'].includes(booking.type)?booking.type:'income';
  if(journal.id!==booking.journalEntryId||journal.type!==booking.type||journal.date!==booking.date||journal.status!=='recorded'||journal.cashPositionId||
   booking.external!==['deposit','withdraw'].includes(booking.type)||booking.targetPositionId||booking.transferMatch||
   units(booking.quantity)!==q||units(booking.amountExactEUR)!==q||units(booking.amountEUR)!==q||units(booking.feeEUR)!==0n||units(booking.taxEUR)!==0n||units(booking.fxRate)!==units(1)||
   journal.postings.length!==2||own.length!==1||other.length!==1||own[0].role!=='cash'||own[0].accountId!==booking.accountId||
   units(own[0].quantityDeltaExact)!==sign*q||units(own[0].amountBookEURExact)!==sign*q||other[0].role!==role||other[0].quantityDeltaExact!=null||other[0].accountId!=null||units(other[0].amountBookEURExact)!==-sign*q)return false;
  return true;
 }catch{return false;}
}

/** Returns exact settlement only when every leg belongs to the same recorded CSV sale. */
export function importedFundSaleSettlement(booking,journal){
 try{
  const r=genericImportRow(booking,journal);
  if(!r||r.type!=='sell'||!r.cashPositionId||r.cashPositionId===booking.positionId||r.cashPositionId!==booking.cashPositionId||
   ![r.quantity,r.unitPrice,r.feeEUR,r.taxEUR,r.fxRate].every(v=>typeof v==='string'&&v.length)||
   ![booking.unitPrice,booking.feeEUR,booking.taxEUR,booking.fxRate,booking.amountEUR].every(Number.isFinite)||
   booking.costsVerified===false||booking.external!==false||booking.targetPositionId||booking.transferMatch||
   journal.id!==booking.journalEntryId||journal.type!=='sell'||journal.date!==booking.date||journal.status!=='recorded'||journal.cashPositionId!==r.cashPositionId)return null;
  const quantity=units(r.quantity),price=units(r.unitPrice),fee=units(r.feeEUR),tax=units(r.taxEUR);
  const gross=mul(quantity,price),net=gross-fee-tax;
  if(quantity<=0n||price<=0n||fee<0n||tax<0n||net<=0n||units(r.fxRate)!==units(1)||booking.fxRate!==1||
   units(booking.quantityExact)!==quantity||units(booking.quantity)!==quantity||units(booking.unitPrice)!==price||
   units(booking.feeEUR)!==fee||units(booking.taxEUR)!==tax||units(booking.amountExactEUR)!==gross||units(booking.amountEUR)!==gross)return null;
  const matches=(p,role,positionId,accountId,delta,value)=>p.role===role&&p.positionId===positionId&&p.accountId===accountId&&
   (delta===null?p.quantityDeltaExact===null:p.quantityDeltaExact!=null&&units(p.quantityDeltaExact)===delta)&&units(p.amountBookEURExact)===value;
  const [asset,cash,...charges]=journal.postings;
  if(!asset||!cash||!cash.accountId||!matches(asset,'asset',booking.positionId,booking.accountId,-quantity,-gross)||
   !matches(cash,'cash',r.cashPositionId,cash.accountId,net,net))return null;
  const expected=[['fee',fee],['tax',tax]].filter(([,amount])=>amount!==0n);
  if(charges.length!==expected.length||expected.some(([role,amount],i)=>!matches(charges[i],role,null,null,null,amount)))return null;
  return {quantity,net,cashAccountId:cash.accountId};
 }catch{return null;}
}

/** Exact purchase, linked EUR cash debit and separately posted fee. */
export function recordedEURPurchaseWithFee(b,j){
 try{
  if(b.type!=='buy'||!b.cashPositionId||b.cashPositionId===b.positionId||
   b.costsVerified===false||b.external!==false||b.targetPositionId||b.transferMatch||b.netSettlement||
   j.type!=='buy'||j.id!==b.journalEntryId||j.date!==b.date||j.cashPositionId!==b.cashPositionId||j.status!=='recorded'||
   ![b.unitPrice,b.feeEUR,b.taxEUR,b.fxRate,b.amountEUR].every(Number.isFinite)||b.fxRate!==1)return null;
  const q=units(b.quantityExact),gross=mul(q,units(b.unitPrice)),fee=units(b.feeEUR),tax=units(b.taxEUR),debit=gross+fee+tax;
  if(q<=0n||gross<=0n||fee<=0n||tax<0n||units(b.quantity)!==q||units(b.amountExactEUR)!==gross||units(b.amountEUR)!==gross)return null;
  if(j.source==='csv'){
   const r=genericImportRow(b,j);
   if(!r||r.cashPositionId!==b.cashPositionId||units(r.quantity)!==q||units(r.unitPrice)!==units(b.unitPrice)||
    units(r.feeEUR)!==fee||units(r.taxEUR)!==tax||units(r.fxRate)!==units(1))return null;
  }else if(j.source!=='manual'||b.importSource||b.importFingerprint)return null;
  const [asset,cash,feePosting,taxPosting]=j.postings;
  const matches=(p,role,id,accountId,delta,value)=>p?.role===role&&p.positionId===id&&p.accountId===accountId&&
   (delta===null?p.quantityDeltaExact===null:p.quantityDeltaExact!=null&&units(p.quantityDeltaExact)===delta)&&units(p.amountBookEURExact)===value;
  if(j.postings.length!==(tax>0n?4:3)||!cash?.accountId||!matches(asset,'asset',b.positionId,b.accountId,q,gross)||
   !matches(cash,'cash',b.cashPositionId,cash.accountId,-debit,-debit)||!matches(feePosting,'fee',null,null,null,fee)||
   (tax>0n&&!matches(taxPosting,'tax',null,null,null,tax)))return null;
  return {quantity:q,debit,cashAccountId:cash.accountId};
 }catch{return null;}
}

export function provenGenericTrade(booking,journal){
 try{
  const row=genericImportRow(booking,journal);
  if(!row||!['buy','sell'].includes(row.type)||booking.costsVerified===false||booking.external||
   booking.targetPositionId||booking.transferMatch||booking.netSettlement||
   row.cashPositionId!==(booking.cashPositionId||'')||journal.cashPositionId!==booking.cashPositionId||
   journal.status!==(booking.cashPositionId?'recorded':'unresolved-clearing')||row.fxRate!=='1'||booking.fxRate!==1||
   [row.quantity,row.unitPrice,row.feeEUR,row.taxEUR].some(value=>typeof value!=='string'))return false;
  const quantity=units(row.quantity),price=units(row.unitPrice),fee=units(row.feeEUR),tax=units(row.taxEUR);
  const side=row.type==='buy'?1n:-1n,gross=mul(quantity,price),net=-side*gross-fee-tax;
  if(quantity<=0n||price<=0n||fee<0n||tax<0n||units(booking.quantityExact)!==quantity||
   units(booking.unitPrice)!==price||units(booking.amountExactEUR)!==gross||units(booking.feeEUR)!==fee||units(booking.taxEUR)!==tax)return false;
  const [asset,counterpart,...charges]=journal.postings;
  const match=(part,role,positionId,delta,amount)=>part?.role===role&&part.positionId===positionId&&
   (delta===null?part.quantityDeltaExact===null:part.quantityDeltaExact!=null&&units(part.quantityDeltaExact)===delta)&&
   units(part.amountBookEURExact)===amount;
  return match(asset,'asset',booking.positionId,side*quantity,side*gross)&&asset.accountId===booking.accountId&&
   match(counterpart,booking.cashPositionId?'cash':'clearing',booking.cashPositionId,booking.cashPositionId?net:null,net)&&
   charges.length===Number(fee>0n)+Number(tax>0n)&&
   [['fee',fee],['tax',tax]].filter(([,amount])=>amount>0n).every(([role,amount])=>charges.some(p=>match(p,role,null,null,amount)));
 }catch{return false;}
}
export const provenBookingRemovalImport=(booking,journal)=>provenCashImport(booking,journal)||provenGenericTrade(booking,journal)||
 Boolean(importedFundSaleSettlement(booking,journal))||Boolean(booking.importSource&&recordedEURPurchaseWithFee(booking,journal));
/** Retained removal evidence prevents a later CSV from silently resurrecting it. */
export function removedImportSources(model){
 return (model.journalEntries||[]).filter(j=>j.type==='booking-management-audit'&&j.managementAudit?.version===2&&j.managementAudit.action==='remove')
  .flatMap(j=>j.managementAudit.originals.filter(o=>provenBookingRemovalImport(o.booking,o.journal)).map(o=>o.booking.importSource));
}

const groupedDeletionSources=new Set(['kraken-uh03-v1','bitpanda-uh03-v1','ledger-live-csv-v1','bittr-csv-v1']);
export function deletedImportFingerprint(source){
 return sourceDigest(JSON.stringify([source.sourceId,groupedDeletionSources.has(source.sourceId)?
  source.fileId:source.externalId||source.fileId]));
}
export function importWasDeleted(model,source,bookingFingerprint=null){
 const deleted=model.csvSourceState?.deleted;
 return deleted?.includes(deletedImportFingerprint(source))||
  Boolean(bookingFingerprint&&deleted?.includes(sourceDigest(JSON.stringify(['booking-fingerprint',bookingFingerprint]))));
}

export function flatexCashReimportProof(model,source,position){
 const account=model.accounts.find(a=>a.id===position.accountId);
 return sourceDigest(JSON.stringify([source.sourceId,source.externalId,source.payloadDigest,position.id,
  position.accountId,position.providerId,position.kind,position.currency,account?.type,account?.currency]));
}

export const csvIdentityKey=value=>sourceDigest(JSON.stringify(value));
const digestPattern=/^[a-f0-9]{64}$/;
const isinPattern=/^[A-Z]{2}[A-Z0-9]{10}$/;
const code=value=>String(value??'').trim().normalize('NFC').toUpperCase();
export const krakenAssetCode=value=>({XBT:'BTC',XXBT:'BTC',ZEUR:'EUR'})[code(value)]??code(value);

export function csvAssetIdentity(asset,catalogs=[]){
 const {kind}=asset;
 const symbol=code(asset.symbol),isin=code(asset.isin),wkn=code(asset.wkn),mic=code(asset.mic),currency=code(asset.currency);
 if(kind==='cash')return /^[A-Z]{3}$/.test(currency)?['fiat',currency]:null;
 if(kind==='crypto'){
  if(asset.chain&&asset.contract)return ['token',asset.chain,asset.contract];
  if(asset.product)return ['product',asset.provider,asset.product];
  if(asset.market&&symbol)return ['market',asset.provider,asset.market,symbol];
  if(asset.chain&&asset.native)return ['coin',asset.chain];
  return null;
 }
 if(isin)return isinPattern.test(isin)?['isin',isin]:null;
 if(wkn){
  const matches=new Set(catalogs.filter(entry=>code(entry.wkn)===wkn&&isinPattern.test(code(entry.isin))).map(entry=>code(entry.isin)));
  if(matches.size)return matches.size===1?['isin',...matches]:null;
 }
 if(symbol&&/^[A-Z0-9]{4}$/.test(mic)&&/^[A-Z]{3}$/.test(currency))return ['listing',symbol,mic,currency];
 return null;
}

const slotKey=(signature,slot)=>csvIdentityKey(['csv-slot',1,signature,slot]);
const covers=(view,day)=>view?.complete===true&&view.from<=day&&day<=view.to;
const increment=(map,key,value)=>{
 const list=map.get(key);
 if(list)list.push(value);else map.set(key,[value]);
};

/** This indexes source evidence. Portfolio, booking and revision writes belong to the caller. */
export function planCSVSourceIdentities(observations,previous=[]){
 const native=new Map(),idless=new Map(),known=new Map(),bySignature=new Map();
 const results=[],links=[];
 for(const link of previous){
  known.set(link.key,link);
  if(link.signature)increment(bySignature,link.signature,link);
 }
 for(const row of observations){
  const payload=JSON.stringify(row.payload),payloadDigest=sourceDigest(payload);
  const signature=row.nativeId?null:csvIdentityKey(['csv-econ',1,row.scope,row.economic]);
  const key=row.nativeId?csvIdentityKey(['csv-id',1,row.scope,row.namespace,row.nativeId,row.locator??null]):null;
  increment(key?native:idless,key??signature,{...row,payload,payloadDigest,signature});
 }
 const evidence=(row,key,slot=null)=>({key,signature:row.signature,slot,payload:row.payload,payloadDigest:row.payloadDigest,
  scope:row.scope,view:row.view,day:row.day,complete:covers(row.coverage,row.day),
  ...(covers(row.coverage,row.day)?{coverage:{from:row.coverage.from,to:row.coverage.to}}:{}),
  accountId:row.accountId,positionId:row.positionId});
 const classify=(row,key,prior,status)=>results.push({...row,key,status,bookingId:prior?.bookingId??null});
 const matched=prior=>prior?.removed?'removed':prior?.manual?'manual':'duplicate';
 for(const [key,rows] of native){
  const first=rows[0],prior=known.get(key)??first.legacy;
  if(rows.some(row=>row.payload!==first.payload)||prior&&(prior.payload!==first.payload||prior.payloadDigest!==first.payloadDigest)){
   for(const row of rows)classify(row,key,prior,'source-conflict');
  }else if(prior){
   for(const row of rows)classify(row,key,prior,matched(prior));
  }else{
   classify(first,key,null,'new');links.push(evidence(first,key));
   for(const row of rows.slice(1))classify(row,key,null,'duplicate');
  }
 }
 for(const [signature,rows] of idless){
  const views=new Map(),prior=bySignature.get(signature)??[];
  for(const row of rows)increment(views,JSON.stringify([row.view,row.fileIndex??null]),row);
  const documentViews=[...views.values()];
  const viewKeys=new Set(documentViews.map(view=>view[0].view));
  const firstView=documentViews.sort((a,b)=>b.length-a.length||(a[0].view<b[0].view?-1:a[0].view>b[0].view?1:0))[0];
  const samePayload=rows.every(row=>row.payload===rows[0].payload)&&prior.every(link=>link.payload===rows[0].payload);
  const overlapProved=samePayload&&[...views.values()].every(view=>covers(view[0].coverage,view[0].day))&&prior.every(link=>link.complete);
  const matchingView=prior.length>0&&[...viewKeys].every(view=>prior.some(link=>link.view===view));
  if(!samePayload||(!overlapProved&&!matchingView&&(viewKeys.size>1||prior.length))){
   for(const row of rows)classify(row,null,null,'overlap-open');
   continue;
  }
  const count=Math.max(prior.length,firstView.length),priorSlots=new Map(prior.map(link=>[link.slot,link]));
  for(let slot=1;slot<=count;slot++){
   const old=priorSlots.get(slot),key=slotKey(signature,slot);
   if(!old&&firstView[slot-1])links.push(evidence(firstView[slot-1],key,slot));
   for(const view of views.values()){
    const row=view[slot-1];
    if(row)classify(row,key,old,old?matched(old):view===firstView?'new':'duplicate');
   }
  }
 }
 return {rows:results,links};
}

const importBatchIdPattern=/^[a-z0-9-]{1,80}$/i;
function validateImportBatches(batches){
 const validIds=(ids,max)=>Array.isArray(ids)&&ids.length<=max&&new Set(ids).size===ids.length&&
  ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=300);
 if(!Array.isArray(batches)||batches.length>25000)throw Error('Importstapel im Backup sind ungültig.');
 const ids=new Set(),members=new Set();
 for(const batch of batches){
  if(!batch||typeof batch.id!=='string'||!importBatchIdPattern.test(batch.id)||ids.has(batch.id)||
   !Number.isSafeInteger(batch.at)||batch.at<=0||batch.at>8640000000000000||
   !Number.isSafeInteger(batch.count)||batch.count<0||batch.count>25000){
   throw Error('Importstapel im Backup sind ungültig.');
  }
  ids.add(batch.id);
  if(batch.blocked==='shared'||batch.blocked==='unsupported'){
   if(Object.keys(batch).sort().join(',')==='at,blocked,count,id')continue;
  }else if(Object.keys(batch).sort().join(',')==='at,bindings,bookings,count,id,proof'&&
   validIds(batch.bookings,25000)&&batch.bookings.length>0&&batch.bookings.length===batch.count&&
   validIds(batch.bindings,10000)&&batch.bindings.every(id=>digestPattern.test(id))&&
   typeof batch.proof==='string'&&digestPattern.test(batch.proof)&&batch.bookings.every(id=>!members.has(id))){
   for(const id of batch.bookings)members.add(id);
   continue;
  }
  throw Error('Importstapel im Backup sind ungültig.');
 }
}

/** Validate optional versioned provenance before portable backup or restoration. */
export function validateCSVSourceState(state,model){
 const fail=()=>{throw Error('CSV-Quellenbindungen im Backup sind ungültig.');};
 const hasKeys=(item,keys)=>item&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).every(key=>keys.includes(key));
 if(!hasKeys(state,['version','bindings','links','deleted','batches','cashReimports','bitpandaIgnored'])||state.version!==1||!Array.isArray(state.bindings)||state.bindings.length>10000||!Array.isArray(state.links)||state.links.length>100000)fail();
 if(state.batches!==undefined)validateImportBatches(state.batches);
 if(state.cashReimports!==undefined&&(!Array.isArray(state.cashReimports)||state.cashReimports.length>100000||
  state.cashReimports.some(row=>!Array.isArray(row)||row.length!==2||row.some(value=>typeof value!=='string'||!digestPattern.test(value)))||
  new Set(state.cashReimports.map(([key])=>key)).size!==state.cashReimports.length))fail();
 const accounts=new Map(model.accounts.map(account=>[account.id,account]));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const bookings=new Set(model.bookings.map(row=>row.id));
 for(const entry of model.journalEntries??[]){
  const originals=entry.krakenWithdrawal?.originals??entry.bitpandaWithdrawal?.originals??
   (entry.managementAudit?.action==='remove'?entry.managementAudit.originals:[]);
  for(const original of originals)bookings.add(original.booking.id);
 }
 const bindings=new Set(),links=new Set();
 const hash=x=>typeof x==='string'&&digestPattern.test(x);
 if(state.bitpandaIgnored!==undefined){
  const ids=new Set();
  if(!Array.isArray(state.bitpandaIgnored)||state.bitpandaIgnored.length>25000)fail();
  for(const record of state.bitpandaIgnored){
   if(!hasKeys(record,['id','payload','reason','values','transferHash'])||!hash(record.id)||ids.has(record.id)||
      !hash(record.payload)||!['series','small'].includes(record.reason)||
      !record.values||typeof record.values!=='object'||Array.isArray(record.values)||
      Object.keys(record.values).length!==BITPANDA_HEADERS.length||
      BITPANDA_HEADERS.some(key=>typeof record.values[key]!=='string'||record.values[key].length>300)||
      !record.values['Transaction ID']||record.values['Asset class']!=='Cryptocurrency'||
      !['buy','sell'].includes(record.values['Transaction Type'])||
      record.transferHash!==undefined&&(typeof record.transferHash!=='string'||record.transferHash.length>300)||
      sourceDigest(JSON.stringify(['bitpanda-transaction-v1',record.values['Transaction ID']]))!==record.id||
      sourceDigest(JSON.stringify(record.transferHash?[record.values,record.transferHash]:record.values))!==record.payload)fail();
   ids.add(record.id);
  }
 }
 if(state.deleted!==undefined&&(!Array.isArray(state.deleted)||state.deleted.length>100000||
  state.deleted.some(value=>!hash(value))||new Set(state.deleted).size!==state.deleted.length))fail();
 for(const entry of state.bindings){
  if(!hasKeys(entry,['key','accountId','positionId'])||!hash(entry.key)||bindings.has(entry.key)||!accounts.has(entry.accountId)||
     entry.positionId!=null&&positions.get(entry.positionId)?.accountId!==entry.accountId)fail();
  bindings.add(entry.key);
 }
 for(const link of state.links){
  if(!hasKeys(link,['key','signature','slot','payload','payloadDigest','scope','view','day','complete','coverage','accountId','positionId','bookingId','removed','manual'])||
    !hash(link.key)||links.has(link.key)||!hash(link.scope)||!hash(link.view)||!hash(link.payloadDigest)||
    typeof link.payload!=='string'||link.payload.length>4000||sourceDigest(link.payload)!==link.payloadDigest||
    !validSourceDay(link.day)||typeof link.complete!=='boolean'||
    link.complete!==Boolean(link.coverage)||link.coverage&&(!hasKeys(link.coverage,['from','to'])||!validSourceDay(link.coverage.from)||
     !validSourceDay(link.coverage.to)||link.coverage.from>link.day||link.coverage.to<link.day)||
    (link.signature===null?link.slot!==null:!hash(link.signature)||!Number.isSafeInteger(link.slot)||link.slot<1||link.key!==slotKey(link.signature,link.slot))||
    !accounts.has(link.accountId)||link.positionId!=null&&positions.get(link.positionId)?.accountId!==link.accountId||
    link.bookingId!=null&&(typeof link.bookingId!=='string'||(!link.removed&&!bookings.has(link.bookingId)))||
    ['manual','removed'].some(key=>link[key]!==undefined&&typeof link[key]!=='boolean'))fail();
  try{if(!Array.isArray(JSON.parse(link.payload)))fail();}catch{fail();}
  links.add(link.key);
 }
}

function validSourceDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const day=new Date(value+'T00:00:00Z');
 return Number.isFinite(+day)&&day.toISOString().slice(0,10)===value;
}


const nativeAssets={
 BTC:['bitcoin','bitcoin'], ETH:['ethereum','ethereum'], STETH:['ethereum','staked-ether'],
 AVAX:['avalanche','avalanche-2'], SAVAX:['avalanche','benqi-liquid-staked-avax'],
 SOL:['solana','solana'], LINK:['ethereum','chainlink'],
};

export function nativeImportAsset(symbol){
 return nativeAssets[String(symbol).toUpperCase()]??[null,null];
}

export function importTransactionHash(value){
 const hash=String(value??'').trim();
 if(/^(?:0x)?[0-9a-f]{64}$/i.test(hash))return hash.replace(/^0x/i,'').toLowerCase();
 if(/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(hash))return hash;
 return null;
}
