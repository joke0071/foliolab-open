import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {CSV_MAX_BYTES,CSV_MAX_FILES,inspectCSVBytes} from '../src/csv-intake.js';
import {exact,units} from '../src/decimal.js';
import {canonicalFlatexDetails} from '../src/flatex-native.js';
import {inspectNativeFlatexSourceIdentities} from '../src/import-identity.js';

const roles=['depotOriginal','cashOriginal','depotReversal','cashReversal'];
const orderText=/^(Storno\s+)?(?:ABR\s+)?(?:ORDER\s+)?(Kauf|Verkauf)\s+([A-Z]{2}[A-Z0-9]{10})\s+(?:Ausführung\s+)?(\d+)(?:\s+Ausführung)?$/i;
const chargeText=/\b(?:KESt|Kapitalertragsteuer|Steuer|Gebühr|Depotgebühr|Kontoführungsgebühr|Provision)\b/i;
const sha256=/^[a-f0-9]{64}$/;
const isCancellation=row=>['cancellation','fusion-cancellation'].includes(row.kind);
const sameKeys=(object,keys)=>object&&typeof object==='object'&&!Array.isArray(object)&&
 Object.keys(object).length===keys.length&&keys.every(key=>Object.hasOwn(object,key));
const add=(map,key,value)=>{
 const group=map.get(key)??[];
 group.push(value);
 map.set(key,group);
};

function validateLinks(manifest){
 if(!sameKeys(manifest,['version','links'])||manifest.version!==1||!Array.isArray(manifest.links)||manifest.links.length>5000)
  throw Error('Expected a version 1 cancellation link manifest.');
 const ids=new Set();
 for(const link of manifest.links){
  if(!sameKeys(link,['caseId',...roles])||typeof link.caseId!=='string'||!/^[A-Za-z0-9._-]{1,100}$/.test(link.caseId)||ids.has(link.caseId))
   throw Error('Each link needs a unique opaque caseId and four record locators.');
  ids.add(link.caseId);
  for(const role of roles){
   const locator=link[role];
   if(!sameKeys(locator,['sha256','line'])||typeof locator.sha256!=='string'||!sha256.test(locator.sha256)||
    !Number.isSafeInteger(locator.line)||locator.line<2)
    throw Error('Each record locator needs a lowercase file SHA-256 and a physical start line.');
  }
 }
}

function indexSources(inputs){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>CSV_MAX_FILES)
  throw Error('Supply one to twenty Classic CSV inputs.');
 const statements=new Map();
 for(const bytes of inputs){
  if(!(bytes instanceof Uint8Array)||bytes.length>CSV_MAX_BYTES)throw Error('Expected native CSV bytes up to 2 MB.');
  const digest=createHash('sha256').update(bytes).digest('hex');
  if(statements.has(digest))continue;
  const input=inspectCSVBytes(bytes);
  if(input.failed||input.kind!=='flatex'||input.document.dialect!==undefined)
   throw Error('Expected readable Classic Depot12 or Konto10 CSV.');
  statements.set(digest,input.document);
 }
 const files=[...statements.keys()].sort();
 const documents=files.map(digest=>statements.get(digest));
 const rowsByLine=documents.map(doc=>new Map(doc.rows.map(row=>[row.line,row])));
 const identities=inspectNativeFlatexSourceIdentities(documents);
 const records=new Map(),byLocator=new Map(),byOrder=new Map(),byInstrument=new Map();
 const seenInStatement=new Set();

 for(const identity of identities.rows){
  const {sourceIndex,line,sourceId,externalId,payloadDigest,sourceType,status}=identity;
  const row=rowsByLine[sourceIndex].get(line);
  const locatorKey=JSON.stringify([files[sourceIndex],line]);
  const key=sourceId&&externalId?JSON.stringify([sourceId,externalId,payloadDigest]):locatorKey;
  const invalid=!sourceId||!externalId||status==='conflict'||row.issues.some(issue=>
   !issue.startsWith('Identische Bankreferenz-Zeilen;')&&!issue.startsWith('rate: Quellzahl unbekannt'));
  let entry=records.get(key);
  if(!entry){
   entry={key,row,sourceId,sourceType,invalid,duplicateInStatement:false};
   records.set(key,entry);
   if(row.order)add(byOrder,row.order.reference,entry);
   if(sourceType==='depot')add(byInstrument,row.values.isin.toUpperCase(),entry);
  }else entry.invalid||=invalid||entry.row.kind!==row.kind;
  const occurrence=JSON.stringify([files[sourceIndex],key]);
  if(seenInStatement.has(occurrence))entry.duplicateInStatement=true;
  seenInStatement.add(occurrence);
  byLocator.set(locatorKey,entry);
 }
 return {records,byLocator,byOrder,byInstrument};
}

function reviewCase({caseId,legs},claims,{byOrder,byInstrument}){
 const hold=reason=>({caseId,status:'held',reason});
 if(legs.some(leg=>!leg))return hold('linked-record-missing');
 const keys=new Set(legs.map(leg=>leg.key));
 if(keys.size!==4||legs.some(leg=>claims.get(leg.key)>1))return hold('linked-record-reused');
 if(legs.some(leg=>leg.invalid))return hold('source-evidence-conflict-or-unknown');
 if(legs.some(leg=>leg.duplicateInStatement))return hold('repeated-record-in-statement');

 const [depot,cash,reverseDepot,reverseCash]=legs;
 if(depot.sourceType!=='depot'||reverseDepot.sourceType!=='depot'||cash.sourceType!=='account'||
  reverseCash.sourceType!=='account'||depot.sourceId!==reverseDepot.sourceId||cash.sourceId!==reverseCash.sourceId)
  return hold('source-scope-mismatch');

 const {order}=depot.row;
 const details=legs.map(({row})=>canonicalFlatexDetails(row.values.details));
 if(details.some(text=>chargeText.test(text)))return hold('fee-or-tax-role');
 const texts=details.map(text=>orderText.exec(text));
 if(!order||texts.some((match,i)=>!match||Boolean(match[1])!==(i>=2)||
  match[2].toLowerCase()!==(order.type==='buy'?'kauf':'verkauf')||
  match[3].toUpperCase()!==order.isin||match[4]!==order.reference||
  (i<2?legs[i].row.kind!=='order-'+order.type:legs[i].row.kind!=='cancellation')))
  return hold('execution-link-contradicted-by-source');

 const extra=(byOrder.get(order.reference)??[]).filter(({key,row,sourceId})=>!keys.has(key)&&
  (row.order.isin===order.isin||sourceId===depot.sourceId||sourceId===cash.sourceId));
 if(extra.some(({row})=>chargeText.test(row.values.details)))return hold('additional-fee-or-tax-record');
 if(extra.some(({row})=>isCancellation(row)))return hold('competing-cancellation');
 if(extra.some(({row})=>!row.dates.bookingDate||row.dates.bookingDate>=reverseDepot.row.dates.bookingDate))
  return hold('possible-correction-or-replacement');
 if(extra.length)return hold('additional-fill-or-settlement');

 if([depot,reverseDepot].some(({row})=>!['Stk.','Stk','Stück'].includes(row.values.unit)||
     row.values.priceCurrency!=='EUR'||row.numbers.nominal===null)||
    [cash,reverseCash].some(({row})=>row.values.amountCurrency!=='EUR'||row.numbers.amount===null))
  return hold('instrument-unit-or-currency');

 const changes=[depot.row.numbers.nominal,cash.row.numbers.amount,reverseDepot.row.numbers.nominal,reverseCash.row.numbers.amount].map(units);
 const [quantity,amount,oppositeQuantity,oppositeAmount]=changes;
 const sign=order.type==='buy'?1n:-1n;
 if(quantity*sign<=0n||amount*sign>=0n||oppositeQuantity*sign>=0n||oppositeAmount*sign<=0n)
  return hold('movement-direction');
 if(quantity!==-oppositeQuantity||amount!==-oppositeAmount)return hold('partial-or-non-opposite-effect');

 const dates=legs.map(({row})=>row.dates);
 for(const [original,reversal] of [[dates[0],dates[2]],[dates[1],dates[3]]]){
  if(reversal.bookingDate<original.bookingDate||reversal.valueDate<original.valueDate)
   return hold('reversal-precedes-original');
 }

 const history=(byInstrument.get(order.isin)??[]).filter(({key,sourceId,row})=>!keys.has(key)&&
  (!sourceId||sourceId===depot.sourceId)&&(!row.dates.bookingDate||!row.dates.valueDate||
   row.dates.bookingDate>=dates[0].bookingDate||row.dates.valueDate>=dates[0].valueDate));
 return {
  caseId,status:'verified-opposite-effects',
  records:Object.fromEntries(roles.map((role,i)=>[role,{...dates[i],
   [i%2?'cashDeltaEURExact':'quantityDeltaExact']:exact(changes[i])}])),
  historyReview:{
   sameDayInEitherStream:[0,1].some(i=>dates[i].bookingDate===dates[i+2].bookingDate||dates[i].valueDate===dates[i+2].valueDate),
   possibleLaterSale:history.some(({row})=>row.kind==='order-sell'),
   possibleLaterAcquisition:history.some(({row})=>row.kind==='order-buy'),
   possibleLaterSameSideExecution:history.some(({row})=>row.kind==='order-'+order.type),
   otherInstrumentActivity:history.some(({row})=>!['order-buy','order-sell'].includes(row.kind)),
   fifo:null,costBasis:null,valuation:null,feeReversal:null,taxReversal:null,
  },
 };
}

/** The manifest supplies independently established links. The probe tests the source effects. */
export function inspectClassicCancellations(inputs,manifest){
 validateLinks(manifest);
 const sources=indexSources(inputs);
 const claims=new Map();
 const cases=manifest.links.map(link=>{
  const legs=roles.map(role=>{
   const {sha256,line}=link[role];
   const entry=sources.byLocator.get(JSON.stringify([sha256,line]));
   if(entry)claims.set(entry.key,(claims.get(entry.key)??0)+1);
   return entry;
  });
  return {caseId:link.caseId,legs};
 }).sort((a,b)=>a.caseId<b.caseId?-1:1);
 const results=cases.map(entry=>reviewCase(entry,claims,sources));
 const cancellations=[...sources.records.values()].filter(({row})=>isCancellation(row));
 const verified=results.filter(result=>result.status==='verified-opposite-effects').length;
 return {
  kind:'flatex-rd6-classic-cancellation-probe',version:1,ready:false,writeEnabled:false,
  summary:{
   cancellationSourceRecords:cancellations.length,
   cancellationRecordsOutsideVerifiedCases:cancellations.length-2*verified,
   chargeCancellationSourceRecords:cancellations.filter(({row})=>chargeText.test(row.values.details)).length,
   verified,held:results.length-verified,
  },
  cases:results,
 };
}

async function readBounded(path,label){
 const file=await open(path,constants.O_RDONLY|constants.O_NONBLOCK).catch(()=>{throw Error(label+' could not be opened.');});
 try{
  const stat=await file.stat();
  if(!stat.isFile()||stat.size>CSV_MAX_BYTES)throw Error(label+' must be a regular file up to 2 MB.');
  // Read at most one extra byte, including if the file grows after stat.
  const buffer=Buffer.alloc(stat.size+1);
  let offset=0;
  while(offset<buffer.length){
   const {bytesRead}=await file.read(buffer,offset,buffer.length-offset);
   if(!bytesRead)break;
   offset+=bytesRead;
  }
  if(offset!==stat.size)throw Error(label+' changed while reading.');
  return buffer.subarray(0,offset);
 }finally{await file.close();}
}

async function main(args){
 const {values,positionals}=parseArgs({args,options:{links:{type:'string'}},allowPositionals:true});
 if(!values.links||!positionals.length||positionals.length>CSV_MAX_FILES)
  throw Error('Usage: node tools/flatex-rd6-cancellation-probe.mjs --links LINKS.json -- DEPOT.csv KONTO.csv');
 const manifestBytes=await readBounded(values.links,'Link manifest');
 let manifest;
 try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes));}
 catch{throw Error('The link manifest must be valid UTF-8 JSON.');}
 const inputs=[];
 for(const [index,path] of positionals.entries())inputs.push(await readBounded(path,'CSV input '+(index+1)));
 process.stdout.write(JSON.stringify(inspectClassicCancellations(inputs,manifest),null,2)+'\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await main(process.argv.slice(2));}
 catch(error){process.stderr.write(error.message+'\n');process.exitCode=1;}
}
