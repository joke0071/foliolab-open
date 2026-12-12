/** Review-only Kraken Spot/Earn simulation. This module is outside the application. */
import {exact,units} from '../../src/decimal.js';
import {csvIdentityKey,importWasDeleted,krakenAssetCode,sourceDigest} from '../../src/import-identity.js';
import {parseKrakenLedgerCSV} from '../../src/kraken-ledger.js';
import {krakenReferenceOrder} from '../../src/kraken-import.js';
import {KRAKEN_LEDGER_CONFLICT,prepareKrakenSourcePlan} from '../../src/kraken-source-plan.js';
import {KRAKEN_SOURCE} from '../../src/kraken-withdrawal-evidence.js';
import {evidenceTimestamp,nextJournalSequence,replayJournalQuantities} from '../../src/transactions.js';
import {assetKey} from '../../src/assets.js';

const spot='spot / main',earn='earn / liquid';
const subtypes=new Set(['allocation','deallocation','autoallocate','autoallocation']);
const classes=new Set(['crypto','stable_coin','fiat']);
const scope=({asset,wallet,subclass})=>JSON.stringify([asset,wallet,subclass]);
const observedTime=row=>row.issues.some(issue=>issue.startsWith('Zeitpunkt'))?null:row.values.time;
const iso=time=>time.replace(' ','T')+'.000Z';
const validBoundary=time=>typeof time==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time)&&evidenceTimestamp(iso(time))===iso(time);
const nativeTime=time=>new Date(time).toISOString().slice(0,19).replace('T',' ');
const quantity=position=>units(position.quantityExact??position.quantity);
const isCredit=({values:v})=>v.type==='trade'&&v.subclass==='internal'&&v.asset==='FEE';
const isAllocation=row=>row.values.type==='earn'&&subtypes.has(row.values.subtype);

// The native plan deliberately omits some Earn and FEE legs from booking groups.
// Join its per-line identities to the original parse, including documentary legs.
function sourceGroups(inputs){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>20)throw Error('1 bis 20 Ledger-Dateien erforderlich.');
 const documents=inputs.map(text=>parseKrakenLedgerCSV(text));
 const {ledgerRecords}=prepareKrakenSourcePlan(documents,{nativeAccounting:true});
 const indexes=documents.map(doc=>new Map(doc.rows.map(row=>[row.line,row])));
 const groups=new Map();
 for(const {file,line,identity,payloadDigest,status} of ledgerRecords){
  const {values,issues,numbers,transferHash}=indexes[file].get(line);
  const id=values.refid?csvIdentityKey(['kraken-ref-v1',values.refid]):csvIdentityKey(['unidentified',file,line]);
  if(!groups.has(id))groups.set(id,new Map());
  const members=groups.get(id);
  if(!members.has(payloadDigest)){
   const {amount,fee,balance}=numbers;
   const delta=amount===null||fee===null||fee!=='0'&&values.feecurrency!==values.asset?null:units(amount)-units(fee);
   const flags=issues.filter(issue=>!issue.startsWith('Identische txid-Wiederholung')&&
    !(fee==='0'&&issue==='Gebührenwährung nicht ausdrücklich deklariert.'));
   if(status==='conflict')flags.push(KRAKEN_LEDGER_CONFLICT);
   if(values.txid==='-'||values.refid==='-')flags.push('Quellidentität fehlt.');
   members.set(payloadDigest,{values,identity,payloadDigest,transferHash,issues:flags,occurrences:[],
    streamId:scope(values),amountExact:amount,feeExact:fee,balanceExact:balance,
    deltaExact:delta===null?null:exact(delta),beforeExact:delta===null||balance===null?null:exact(units(balance)-delta)});
  }
  members.get(payloadDigest).occurrences.push({file,line});
 }
 return [...groups].map(([id,rows])=>({id,members:[...rows.values()]}));
}

function feeEvidence(rows){
 if(rows.some(row=>row.feeExact===null||
  row.feeExact!=='0'&&(units(row.feeExact)<0n||row.values.feecurrency!==row.values.asset)))return 'unresolved';
 return rows.some(row=>row.feeExact!=='0')?'declared':'none';
}

function principalPairs(rows){
 const {subtype}=rows[0].values;
 if(rows.length<2||rows.length>24||rows.length%2||rows.some(row=>!isAllocation(row)||
  row.values.subtype!==subtype||!classes.has(row.values.subclass)))return null;
 const byAsset=new Map();
 for(const row of rows){
  const {asset}=row.values;
  if(!byAsset.has(asset))byAsset.set(asset,[]);
  byAsset.get(asset).push(row);
 }
 const pairs=[],directions=new Set();
 for(const [asset,legs] of [...byAsset].sort(([a],[b])=>a.localeCompare(b))){
  const debit=legs.find(row=>units(row.amountExact)<0n),credit=legs.find(row=>units(row.amountExact)>0n);
  if(legs.length!==2||!debit||!credit||debit.values.subclass!==credit.values.subclass||
   units(debit.amountExact)!==-units(credit.amountExact))return null;
  const from=debit.values.wallet,to=credit.values.wallet;
  if(!((from===spot&&to===earn&&subtype!=='deallocation')||(from===earn&&to===spot&&subtype!=='allocation')))return null;
  directions.add(from);
  pairs.push({asset,debit,credit});
 }
 if(directions.size!==1)return null;
 return pairs;
}

function classify({id,members}){
 const ordered=[...members].sort((a,b)=>(a.identity??'').localeCompare(b.identity??'')||a.payloadDigest.localeCompare(b.payloadDigest));
 const rows=ordered.filter(row=>!isCredit(row)),credits=ordered.filter(isCredit);
 const commonTime=new Set(ordered.map(observedTime));
 const time=commonTime.size===1?[...commonTime][0]:null;
 const fees=feeEvidence(ordered);
 const result={id,reference:ordered[0].values.refid,time,members:ordered,rows,credits,fees,pairs:[]};
 if(rows.length&&!rows.some(isAllocation))return {...result,reason:'outside-transfer-scope'};
 if(fees!=='none')return {...result,reason:fees==='unresolved'?'fee-unresolved':'fee-outside-contract'};
 if(ordered.some(row=>row.issues.length))return {...result,reason:'source-fields'};
 if(!time)return {...result,reason:'reference-time'};
 if(!rows.length)return {...result,reason:'credit-only'};
 if(rows.some(row=>row.values.subclass==='fiat'&&!/^[A-Z]{3}$/.test(row.values.asset)))return {...result,reason:'fiat-identity-unproved'};
 if(new Set(ordered.map(row=>row.identity)).size!==ordered.length)return {...result,reason:'source-fields'};
 const pairs=principalPairs(rows);
 return pairs?{...result,pairs,reason:null}:{...result,reason:'unproved-pair'};
}

function bindingsAtBoundary(model,bindings,after,startUTC){
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const openings=new Map(model.openingPositions.map(opening=>[opening.positionId,opening]));
 const accounts=new Map(model.accounts.map(account=>[account.id,account]));
 const seen=new Set(),bound=new Map();
 for(const binding of bindings){
  const key=scope(binding);
  if(!binding.asset||!binding.wallet||!binding.subclass||!binding.positionId||bound.has(key)||seen.has(binding.positionId))
   throw Error('Jeder Quellbereich benötigt eine eigene eindeutige Positionsbindung.');
  seen.add(binding.positionId);
  const position=positions.get(binding.positionId),opening=openings.get(binding.positionId);
  const cash=binding.subclass==='fiat',account=accounts.get(position?.accountId);
  const aligned=position&&account?.providerId===position.providerId&&!position.wallet?.enabled&&!position.representedByPositionId&&position.managementSource!=='wallet'&&
   (cash?position.kind==='cash'&&position.currency===binding.asset&&account.currency===binding.asset:
    position.kind==='crypto'&&position.currency==='EUR'&&position.symbol===krakenAssetCode(binding.asset));
  const openingAt=evidenceTimestamp(binding.openingAt);
  const datedOpening=opening?.asOf&&(binding.openingAt===undefined?opening.asOf<after.slice(0,10):
   openingAt&&binding.openingAt.slice(0,10)===opening.asOf&&openingAt<=(startUTC??iso(after)));
  let reason='unproved-start';
  if(aligned&&datedOpening&&typeof binding.startExact==='string'&&
   binding.startExact===exact(units(binding.startExact))&&units(binding.startExact)>=0n&&quantity(position)===units(binding.startExact)){
   const day=after.slice(0,10),atEnd=after.endsWith('23:59:59');
   const openingDay=openingAt?.slice(0,10)??opening.asOf;
   const history=model.journalEntries.filter(entry=>entry.postings.some(post=>post.positionId===position.id));
   const crossed=history.some(entry=>!entry.date||entry.date<openingDay||entry.date>day||
    openingAt&&entry.date===openingDay&&(!entry.sourceTime||entry.sourceTime<openingAt)||
    entry.date===day&&(entry.sourceTime?entry.sourceTime>iso(after):!atEnd)||
    entry.postings.some(post=>post.positionId===position.id&&post.uncovered));
   const times=history.filter(entry=>entry.sourceTime).sort((a,b)=>a.date.localeCompare(b.date)||a.sequence-b.sequence);
   if(!crossed&&!times.some((entry,index)=>index>0&&entry.sourceTime<times[index-1].sourceTime))reason=null;
  }
  bound.set(key,{position,reason});
 }
 return bound;
}

/** Scopes a row could affect. An inline fee supplies its asset and wallet, never its subclass. */
export function krakenLabAffected(row,knownScopes){
 const {asset,wallet,subclass,feecurrency}=row.values;
 if(isCredit(row)&&row.feeExact==='0')return [];
 const scopes=asset&&wallet&&subclass&&row.feeExact!==null&&(row.feeExact==='0'||feecurrency===asset)?
  [scope(row.values)]:knownScopes.filter(({parts:[code,area,kind]})=>{
  const principal=(!asset||asset===code)&&(!subclass||subclass===kind);
  const fee=row.feeExact!=='0'&&(!feecurrency||feecurrency===code);
  return (!wallet||wallet===area)&&(principal||fee);
 }).map(({key})=>key);
 if(isAllocation(row)&&asset&&subclass&&(wallet===spot||wallet===earn))
  scopes.push(scope({...row.values,wallet:wallet===spot?earn:spot}));
 return scopes;
}

function cohorts(items,after,through,knownScopes){
 const times=new Map();
 for(const item of items){
  if(item.reason==='credit-only')continue;
  for(const row of item.members){
   const dated=observedTime(row);
   if(dated&&(dated<=after||dated>through))continue;
   const time=dated??after;
   if(!times.has(time))times.set(time,new Map());
   const bucket=times.get(time),lanes=bucket.get(item)??new Set();
   for(const key of krakenLabAffected(row,knownScopes))lanes.add(key);
   bucket.set(item,lanes);
  }
 }
 return [...times].sort(([a],[b])=>a.localeCompare(b));
}

// Unknown diagnostics never establish an order.
export function krakenLabOrderReason(error){
 if(error.message.includes('mehrere vollständige Reihenfolgen'))return 'ambiguous-order';
 return /Quellsaldo passt nicht|Quellsaldo enthält eine Lücke/.test(error.message)?'balance-gap':'unproved-order';
}

export function krakenLabComponents(bucket){
 const byScope=new Map(),pending=new Set(bucket.keys()),result=[];
 for(const [item,keys] of bucket)for(const key of keys){
  if(!byScope.has(key))byScope.set(key,[]);
  byScope.get(key).push(item);
 }
 while(pending.size){
  const sample=pending.values().next().value,group=[sample],visited=new Set();
  pending.delete(sample);
  for(const item of group)for(const key of bucket.get(item)){
   if(visited.has(key))continue;
   visited.add(key);
   for(const neighbour of byScope.get(key))if(pending.delete(neighbour))group.push(neighbour);
  }
  result.push(group);
 }
 return result;
}

function journalConflict(model,bound){
 const entries=model.journalEntries.flatMap(entry=>[entry,...(entry.krakenWithdrawal?.originals??[]).map(o=>o.journal)]);
 const identities=new Set(entries.flatMap(entry=>entry.evidenceIds??[]));
 const links=new Set(model.csvSourceState?.links.map(link=>link.key));
 const owned=(row,providerId)=>{
  if(identities.has(row.identity))return true;
  const position=bound.get(scope(row.values))?.position;
  if(position&&identities.has(csvIdentityKey([KRAKEN_SOURCE,position.accountId,row.identity])))return true;
  // Internal credits share the source provider without owning a portfolio position.
  if(!providerId)return false;
  const namespace='kraken-ledger',area=csvIdentityKey(['csv-scope',1,'kraken',providerId,namespace]);
  return links.has(csvIdentityKey(['csv-id',1,area,namespace,row.values.txid.trim().normalize('NFC'),null]));
 };
 const references=new Set(model.bookings.filter(b=>b.importSource?.sourceId===KRAKEN_SOURCE).map(b=>b.importSource.fileId));
 for(const entry of entries){
  if(entry.krakenWithdrawal)references.add(entry.krakenWithdrawal.group);
  for(const id of entry.krakenMixedAllocation?.ledgerIds??[])identities.add(id);
  if(entry.krakenFiatExchange)identities.add(entry.krakenFiatExchange.feeId);
 }
 return item=>{
  const providerId=bound.get(scope(item.rows[0].values))?.position?.providerId;
  return references.has(item.id)||item.members.some(row=>owned(row,providerId))||
   importWasDeleted(model,{sourceId:KRAKEN_SOURCE,fileId:item.id});
 };
}

function applyGroup(draft,cashBalances,item,bound){
 const changes=new Map(),cash=new Map(cashBalances),additions=[],transfers=[];
 const providers=new Set(item.rows.map(row=>bound.get(scope(row.values)).position.providerId));
 if(providers.size!==1)return {reason:'binding-conflict'};
 let sequence=nextJournalSequence(draft);
 for(const {credit,debit} of item.pairs){
  const out=bound.get(scope(debit.values)).position,target=bound.get(scope(credit.values)).position;
  if(out.providerId!==target.providerId||out.accountId===target.accountId||assetKey(out)!==assetKey(target))
   return {reason:'binding-conflict'};
  // One journal transfer per pair. Recognition and application remain atomic per reference.
  const id='kraken-lab:'+item.id+':'+transfers.length,isCash=out.kind==='cash';
  const postings=[[out,debit,'transfer-out'],[target,credit,'transfer-in']].map(([position,row,role])=>{
   const amount=units(row.amountExact),balance=units(row.balanceExact);
   const value=draft.positions.find(candidate=>candidate.id===position.id);
   if((cash.get(position.id)??quantity(value))+amount!==balance||balance<0n)throw Error('Unexpected transfer boundary');
   (isCash?cash:changes).set(position.id,balance);
   return {role,positionId:position.id,quantityDeltaExact:row.amountExact};
  });
  transfers.push({reference:item.reference,time:item.time,asset:debit.values.asset,postings});
  // Cash stays in its native quantity projection. EUR valuation and FX are separate evidence.
  if(isCash)continue;
  if(!Number.isSafeInteger(sequence))return {reason:'journal-replay'};
  const entryPosts=postings.map((post,index)=>({...post,id:id+':'+index,
   accountId:index?target.accountId:out.accountId,amountBookEURExact:'0'}));
  additions.push({id,type:'transfer',date:item.time.slice(0,10),recordedAt:iso(item.time),sequence:sequence++,
   source:KRAKEN_SOURCE,sourceTime:iso(item.time),evidenceIds:[debit.identity,credit.identity],
   status:'recorded',cashPositionId:null,postings:entryPosts});
 }
 const next={...draft,journalEntries:[...draft.journalEntries,...additions],
  positions:draft.positions.map(position=>changes.has(position.id)?{...position,quantityExact:exact(changes.get(position.id))}:position)};
 if(!replayJournalQuantities(next,{includeCosts:true}).ok)return {reason:'journal-replay'};
 return {next,cash,transfers};
}

function project(items,model,after,through,bindings,startUTC){
 if(!validBoundary(after)||!validBoundary(through)||after>=through)
  throw Error('Ein gültiges UTC-Fenster nach dem belegten Stichtag ist erforderlich.');
 if(!replayJournalQuantities(model,{includeCosts:true}).ok)throw Error('Anfangsjournal und Bestände widersprechen sich.');
 const bound=bindingsAtBoundary(model,bindings,after,startUTC);
 const keys=new Set([...bound.keys(),...items.flatMap(item=>item.rows.map(row=>scope(row.values)))]);
 const knownScopes=[...keys].map(key=>({key,parts:JSON.parse(key)}));
 const covered=journalConflict(model,bound),blocked=new Map(),receipts=new Map(),transfers=[],causes=new Map();
 const startGaps=new Map();
 let draft=model,cash=new Map();
 const refer=({id,reference,time})=>({id,reference,time});
 const cause=(reason,rootItems,keysForCause)=>{
  const groups=rootItems.map(refer).sort((a,b)=>a.id.localeCompare(b.id));
  const scopes=[...new Set(keysForCause)].sort().map(key=>JSON.parse(key));
  const id=sourceDigest(JSON.stringify([reason,groups.map(group=>group.id),scopes]));
  causes.set(id,{id,reason,kind:reason==='unproved-start'?'start-evidence':'open-predecessor',groups,scopes});
  return id;
 };
 const hold=(item,bucket,time,reason,primary,dependencies=[])=>{
  const origin=[...new Set([...primary,...dependencies])].sort();
  for(const lane of bucket.get(item)){
   const current=blocked.get(lane);
   if(!current)blocked.set(lane,{time,firstOpen:[refer(item)],causes:origin});
   else if(current.time===time){
    current.firstOpen.push(refer(item));
    current.causes=[...new Set([...current.causes,...origin])].sort();
   }
  }
  if(!receipts.has(item))receipts.set(item,{status:'held',reason,primaryCauses:primary,dependentOn:dependencies});
 };
 const previousCauses=(item,bucket)=>[...new Set([...bucket.get(item)].flatMap(key=>blocked.get(key)?.causes??[]))].sort();
 for(const [time,bucket] of cohorts(items,after,through,knownScopes)){
  for(const component of krakenLabComponents(bucket)){
   const roots=new Map();
   for(const item of component){
    let reason=item.reason;
    if(!reason&&covered(item))reason='overlapping-journal';
    const predecessors=previousCauses(item,bucket);
    const missing=[];
    for(const row of item.rows){
     const key=scope(row.values),binding=bound.get(key);
     const rowTime=observedTime(row);
     if(binding?.reason===null||!bucket.get(item).has(key)||(rowTime??after)!==time)continue;
     missing.push(key);
     if(!startGaps.has(key))startGaps.set(key,{scope:JSON.parse(key),at:time,
      reason:binding?'independent-start-unproved':'position-unbound',observations:[]});
     const gap=startGaps.get(key);
     if(gap.at===time)gap.observations.push({...refer(item),time:rowTime,identity:row.identity,observedBeforeExact:row.beforeExact});
    }
    if(!reason&&!predecessors.length&&missing.length)reason='unproved-start';
    if(reason)roots.set(item,{reason,primary:[cause(reason,[item],reason==='unproved-start'?missing:bucket.get(item))],predecessors});
    else if(predecessors.length)roots.set(item,{reason:'dependent-stream',primary:[],predecessors});
   }
   if(roots.size){
    const inferred=[...new Set([...roots.values()].flatMap(root=>[...root.primary,...root.predecessors]))].sort();
    for(const item of component){
     const root=roots.get(item);
     hold(item,bucket,time,root?.reason??'dependent-stream',root?.primary??[],root?.predecessors??inferred);
    }
    continue;
   }
   const byId=new Map(component.map(item=>[item.id,item])),starts=new Map();
   for(const item of component)for(const row of item.rows){
    const positionId=bound.get(scope(row.values)).position.id;
    starts.set(row.streamId,cash.get(positionId)??quantity(draft.positions.find(position=>position.id===positionId)));
   }
   let order;
   try{order=krakenReferenceOrder(component.map(item=>({id:item.id,rows:item.rows,issues:[]})),starts);}
   catch(error){
    const reason=krakenLabOrderReason(error);
    const primary=cause(reason,component,component.flatMap(item=>[...bucket.get(item)]));
    for(const item of component)hold(item,bucket,time,reason,[primary]);
    continue;
   }
   for(const {id} of order){
    const item=byId.get(id);
    const predecessors=previousCauses(item,bucket);
    if(predecessors.length){hold(item,bucket,time,'dependent-stream',[],predecessors);continue;}
    let applied;
    try{applied=applyGroup(draft,cash,item,bound);}catch{applied={reason:'journal-replay'};}
    if(applied.reason){hold(item,bucket,time,applied.reason,[cause(applied.reason,[item],bucket.get(item))]);continue;}
    draft=applied.next;
    cash=applied.cash;
    receipts.set(item,{status:'projected',reason:null});
    transfers.push(...applied.transfers);
   }
  }
 }
 const {costs}=replayJournalQuantities(draft,{includeCosts:true});
 const positions=new Map(draft.positions.map(position=>[position.id,position]));
 const streams=[...bound].filter(([,binding])=>!binding.reason).map(([key,{position}])=>({
  scope:JSON.parse(key),positionId:position.id,
  quantityExact:exact(cash.get(position.id)??quantity(positions.get(position.id))),
  coverage:blocked.has(key)?'through-last-proved-movement':'no-observed-gap-in-window',
  fifo:costs.get(position.id)??null,valuation:'outside-scope',
 })).sort((a,b)=>JSON.stringify(a.scope).localeCompare(JSON.stringify(b.scope)));
 const blockingStreams=[...blocked].sort(([a],[b])=>a.localeCompare(b)).map(([key,hold])=>({
  scope:JSON.parse(key),firstOpen:hold.firstOpen.sort((a,b)=>a.id.localeCompare(b.id)),causes:hold.causes,
 }));
 const dependentGroups=[...receipts].filter(([,receipt])=>receipt.dependentOn?.length)
  .map(([item,receipt])=>({...refer(item),causes:receipt.dependentOn}));
 const startEvidence=[...startGaps].sort(([a],[b])=>a.localeCompare(b)).map(([,gap])=>gap);
 return {receipts,streams,transfers,blockingStreams,dependentGroups,startEvidence,primaryCauses:[...causes.values()]};
}

/** Retains source facts in memory. The CLI redacts details unless requested locally. */
export function planKrakenTransferLab(inputs,{model=null,start,after,through,bindings=[]}={}){
 const startUTC=start===undefined?null:evidenceTimestamp(start);
 if(start!==undefined&&(!startUTC||!startUTC.endsWith('.000Z')||after!==undefined))
  throw Error('Start als eigener Stichtag mit Zeitzone und ganzen Sekunden angeben.');
 const cutoff=startUTC?nativeTime(Date.parse(startUTC)-1000):after;
 if(cutoff!==undefined&&!validBoundary(cutoff))throw Error('Ungültiger UTC-Stichtag.');
 const items=[];
 for(const group of sourceGroups(inputs)){
  const members=cutoff===undefined?group.members:group.members.filter(row=>observedTime(row)===null||observedTime(row)>cutoff);
  if(!members.length)continue;
  const item=classify({...group,members});
  if(members.length!==group.members.length){
   item.reason='reference-crosses-start';
   item.pairs=[];
  }
  items.push(item);
 }
 items.sort((a,b)=>a.id.localeCompare(b.id));
 const {receipts,streams,transfers,blockingStreams,dependentGroups,startEvidence,primaryCauses}=model?
  project(items,model,cutoff,through,bindings,startUTC):
  {receipts:new Map(),streams:[],transfers:[],blockingStreams:[],dependentGroups:[],startEvidence:[],primaryCauses:[]};
 const groups=items.map(item=>{
  const sourceStatus=item.reason?item.reason==='credit-only'?'documented':'held':'source-proved';
  const status=model&&sourceStatus==='source-proved'?'outside-window':sourceStatus;
  return {id:item.id,reference:item.reference,time:item.time,sourceStatus,sourceReason:item.reason,status,reason:item.reason,
   feeEvidence:item.fees,creditCoverage:item.credits.length?'observations-only':null,
   ...receipts.get(item),
   pairs:item.pairs.map(({debit,credit})=>[debit.values.txid,credit.values.txid]),
   members:item.members.map(row=>({values:row.values,identity:row.identity,payloadDigest:row.payloadDigest,
    occurrences:row.occurrences,role:isCredit(row)?'fee-credit':isAllocation(row)?'principal-candidate':'other',
    issues:row.issues,...(row.transferHash?{transferHash:row.transferHash}:{}),
    beforeExact:row.beforeExact,balanceExact:row.balanceExact,feeExact:row.feeExact,deltaExact:row.deltaExact})),
  };
 });
 const members=items.flatMap(item=>item.members);
 const conflicts=new Set(members.filter(row=>row.issues.includes(KRAKEN_LEDGER_CONFLICT)).map(row=>row.identity));
 return {mode:model?'replay':'source',groups,streams,transfers,blockingStreams,primaryCauses,startEvidence,dependentGroups,
  startUTC,purchases:0,externalCashFlowExact:'0',
  sourceRows:members.reduce((sum,row)=>sum+row.occurrences.length,0),conflictingIdentities:conflicts.size};
}
