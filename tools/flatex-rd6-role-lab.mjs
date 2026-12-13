import {open} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {CSV_MAX_BYTES,CSV_MAX_FILES,inspectCSVBytes} from '../src/csv-intake.js';
import {exact,SCALE,units} from '../src/decimal.js';
import {canonicalFlatexDetails} from '../src/flatex-native.js';
import {inspectFlatexNetPairs} from '../src/flatex-net-settlement.js';

const maximumOrderSpan=7*86400000;
const eurCent=SCALE/100n;
const collectionText=/^Kauf\s+[A-Z]{2}[A-Z0-9]{10}\s+\d{9}$/i;
const overlapNotice=/^Identische Bankreferenz-Zeilen;/;

function hasUniqueBuyReference(row,isin,reference){
 const details=canonicalFlatexDetails(row.values.details);
 const mentions=[...details.matchAll(/\b(Kauf|Verkauf)\s+([A-Z]{2}[A-Z0-9]{10})\s+(?:Ausführung\s+)?(\d+)\b/gi)];
 return row.order?.type==='buy'&&row.order.isin===isin&&mentions.length===1&&
  mentions[0][1].toLowerCase()==='kauf'&&mentions[0][2].toUpperCase()===isin&&mentions[0][3]===reference&&
  details.toUpperCase().match(/\b[A-Z]{2}[A-Z0-9]{10}\b/g).every(value=>value===isin);
}

function reviewTriad(reference,depot,account){
 const entries=[depot,...account];
 const fail=reason=>({status:'held',reason});
 if(entries.some(entry=>entry.invalid))return fail('source-evidence');
 const isin=depot.row.values.isin.toUpperCase();
 if(!/^\d{9}$/.test(reference)||entries.some(({row})=>!hasUniqueBuyReference(row,isin,reference)))
  return fail('order-or-instrument');
 if(account[0].identity.sourceId!==account[1].identity.sourceId)return fail('different-cash-account');
 if(!['Stk.','Stück','Stk'].includes(depot.row.values.unit)||depot.row.values.priceCurrency!=='EUR'||
  account.some(({row})=>row.values.amountCurrency!=='EUR'))return fail('currency-or-unit');
 for(const field of ['bookingDate','valueDate']){
  const dates=entries.map(({row})=>Date.parse(row.dates[field]+'T00:00:00Z'));
  if(!(Math.max(...dates)-Math.min(...dates)<=maximumOrderSpan))return fail('order-date-window');
 }
 const quantity=units(depot.row.numbers.nominal),price=units(depot.row.numbers.rate);
 const settlement=account.find(({row})=>units(row.numbers.amount)<0n);
 const collection=account.find(({row})=>units(row.numbers.amount)>0n);
 if(quantity<=0n||price<=0n||!settlement||!collection||!collectionText.test(collection.row.values.details))
  return fail('cash-or-execution-direction');
 // #604 keeps the credit under review even when all three references agree.
 if(depot.row.kind!=='order-buy'||settlement.row.kind!=='order-buy'||collection.row.kind!=='order-credit-review')
  return fail('source-role');
 const debit=units(settlement.row.numbers.amount),credit=units(collection.row.numbers.amount);
 const product=quantity*price;
 if(product%SCALE!==0n||credit!==-debit)return fail('exact-amount-relation');
 const gross=product/SCALE;
 const roundedGross=(gross+eurCent/2n)/eurCent*eurCent;
 // A smaller debit qualifies only if it equals the commercial cent rounding exactly.
 if(credit<gross&&credit!==roundedGross)return fail('exact-amount-relation');
 return {
  status:'candidate',isin,currency:'EUR',grossExact:exact(gross),grossRoundedCentExact:exact(roundedGross),
  unexplainedDebitDifferenceExact:exact(credit-gross),feeExact:null,taxExact:null,costBasisExact:null,
  coverage:collection.row.dates.valueDate>settlement.row.dates.valueDate?'later-value-date':'unproven',
  roles:[
   {role:'execution',source:depot.source,quantityDeltaExact:exact(quantity),cashDeltaExact:'0',fifoInput:true},
   {role:'settlement',source:settlement.source,quantityDeltaExact:'0',cashDeltaExact:exact(debit),fifoInput:false},
   {role:'collection',source:collection.source,quantityDeltaExact:'0',cashDeltaExact:exact(credit),fifoInput:false,capitalFlowRole:null},
  ],
 };
}

/** Native documentary input. Role deltas describe evidence and never operate on a portfolio. */
export function inspectClassicRoleCandidates(documents){
 if(!Array.isArray(documents)||documents.some(doc=>doc?.dialect!==undefined))
  throw Error('Das Rollenlabor erwartet Classic-Depot12 und Classic-Konto10.');
 const {identities,pairs}=inspectFlatexNetPairs(documents);
 const existingByOrder=new Map(pairs.map(pair=>[pair.orderReference,pair.version]));
 const rowsByLine=documents.map(doc=>new Map(doc.rows.map(row=>[row.line,row])));
 const byOrder=new Map();
 let nonOrderRows=0;
 for(const identity of identities.rows){
  const {sourceIndex,line,sourceId,externalId,sourceType,orderReference}=identity;
  if(!orderReference){nonOrderRows++;continue;}
  const members=byOrder.get(orderReference)??new Map();
  byOrder.set(orderReference,members);
  const row=rowsByLine[sourceIndex].get(line);
  // Conflicting payloads stay separate and fail the group. Exact export overlaps share one role.
  const key=sourceId&&externalId?JSON.stringify([sourceId,externalId,identity.payloadDigest]):JSON.stringify([sourceIndex,line]);
  const occurrence={sourceIndex,line};
  const invalid=!sourceId||!externalId||identity.status==='conflict'||row.issues.some(issue=>!overlapNotice.test(issue));
  const previous=members.get(key);
  if(previous){previous.source.occurrences.push(occurrence);previous.invalid||=invalid;continue;}
  const source={sourceId,externalId,sourceType,kind:row.kind,occurrences:[occurrence],...row.dates,
   quantityExact:row.numbers.nominal??null,amountExact:row.numbers.amount??null};
  members.set(key,{identity,row,source,invalid});
 }
 const groups=[...byOrder.keys()].sort().map(orderReference=>{
  const entries=[...byOrder.get(orderReference).values()];
  const depot=entries.filter(({source})=>source.sourceType==='depot');
  const account=entries.filter(({source})=>source.sourceType==='account');
  const existingNetPairVersion=existingByOrder.get(orderReference)??null;
  const group={orderReference,existingNetPairVersion,rows:entries.map(entry=>entry.source)};
  if(depot.length===1&&account.length===2)return {...group,...reviewTriad(orderReference,depot[0],account)};
  if(existingNetPairVersion===depot.length&&account.length===1)
   return {...group,status:depot.length===1?'existing-pair':'existing-multifill'};
  return {...group,status:'held',reason:'outside-triad'};
 });
 const candidates=groups.filter(group=>group.status==='candidate');
 const roles=candidates.flatMap(group=>group.roles);
 const summary={
  orders:groups.length,triadCandidates:candidates.length,existingPairs:pairs.filter(pair=>pair.version===1).length,
  existingMultifills:pairs.filter(pair=>pair.version>1).length,heldOrders:groups.filter(group=>group.status==='held').length,nonOrderRows,
  executions:roles.filter(role=>role.fifoInput).length,
  settlements:roles.filter(role=>role.role==='settlement').length,
  collections:roles.filter(role=>role.role==='collection').length,
  collectionRowsWithQuantityEffect:roles.filter(role=>role.role==='collection'&&role.quantityDeltaExact!=='0').length,
  roleSourceCollisions:roles.length-new Set(roles.map(({source})=>JSON.stringify([source.sourceId,source.externalId]))).size,
 };
 return {kind:'flatex-rd6-classic-role-lab',version:1,ready:false,writeEnabled:false,summary,groups};
}

async function readClassic(path,index){
 const input=await open(path,'r').catch(()=>{throw Error(`Eingabe ${index+1} konnte nicht geöffnet werden.`);});
 try{
  const info=await input.stat();
  if(!info.isFile()||info.size>CSV_MAX_BYTES)throw Error(`Eingabe ${index+1} muss eine reguläre CSV-Datei bis 2 MB sein.`);
  const inspected=inspectCSVBytes(await input.readFile());
  if(inspected.failed||inspected.kind!=='flatex'||inspected.document.dialect!==undefined)
   throw Error(`Eingabe ${index+1} ist keine lesbare Classic-CSV.`);
  return inspected.document;
 }finally{await input.close();}
}

async function main(args){
 const {values,positionals}=parseArgs({args,options:{details:{type:'boolean'}},allowPositionals:true});
 if(!positionals.length||positionals.length>CSV_MAX_FILES)
  throw Error('Aufruf: node tools/flatex-rd6-role-lab.mjs [--details] -- DEPOT.csv KONTO.csv');
 const documents=[];
 for(const [index,path] of positionals.entries())documents.push(await readClassic(path,index));
 const result=inspectClassicRoleCandidates(documents);
 if(!values.details)delete result.groups;
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await main(process.argv.slice(2));}
 catch(error){process.stderr.write(error.message+'\n');process.exitCode=1;}
}
