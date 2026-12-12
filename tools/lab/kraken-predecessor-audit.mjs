/** Native source and quantity checks for review. No portfolio or journal I/O. */
import {exact,units} from '../../src/decimal.js';
import {krakenBalanceTrail,krakenReferenceOrder} from '../../src/kraken-import.js';
import {KRAKEN_LEDGER_CONFLICT} from '../../src/kraken-source-plan.js';
import {evidenceTimestamp} from '../../src/transactions.js';
import {krakenLabAffected,krakenLabComponents,krakenLabOrderReason,planKrakenTransferLab} from './kraken-transfer-plan.mjs';

const spot='spot / main';
const supported=new Set(['crypto','stable_coin','fiat']);
const scope=({asset,wallet,subclass})=>JSON.stringify([asset,wallet,subclass]);
const utc=time=>evidenceTimestamp(typeof time==='string'?time.replace(' ','T')+'Z':null);
const isCredit=member=>member.role==='fee-credit';
const amount=row=>units(row.values.amount);
const isTrade=row=>['trade','spend','receive'].includes(row.values.type);
const isFiat=({subclass,asset})=>subclass==='fiat'&&/^[A-Z]{3}$/.test(asset);
const labels=group=>({id:group.id,reference:group.reference,time:group.time});

function tradeFees(rows,credits){
 const claims=rows.filter(row=>row.feeExact!=='0'&&row.values.feecurrency!==row.values.asset);
 if(credits.some(row=>row.deltaExact===null||row.values.wallet!==spot||units(row.balanceExact)<0n||
  row.values.feecurrency!=='FEE'||amount(row)!==0n&&row.feeExact!=='0'))return null;
 const usage=credits.filter(row=>units(row.deltaExact)<0n);
 if(usage.length&&credits.length!==1)return null;
 if(!claims.length)return usage.map(row=>({creditIdentity:row.identity,claimIdentity:null,creditQuantityExact:exact(-units(row.deltaExact))}));
 if(claims.length!==1||claims[0].values.feecurrency!=='FEE'||usage.length!==1||
  units(claims[0].feeExact)!==-units(usage[0].deltaExact))return null;
 return [{creditIdentity:usage[0].identity,claimIdentity:claims[0].identity,creditQuantityExact:claims[0].feeExact}];
}

function classify(group){
 const members=group.members.map(member=>({...member,streamId:scope(member.values)}));
 const credits=members.filter(isCredit),rows=members.filter(member=>!isCredit(member));
 const facts={...labels(group),members,rows,class:'outside',sourceCause:null};
 if(members.some(row=>!row.identity||row.issues.includes(KRAKEN_LEDGER_CONFLICT)))
  return {...facts,sourceCause:'identity-unproved'};
 if(group.sourceReason==='reference-crosses-start'||!group.time)return {...facts,sourceCause:'reference-time-unproved'};
 if(members.some(row=>row.feeExact===null||units(row.feeExact)<0n))
  return {...facts,sourceCause:'fee-unproved'};
 if(members.some(row=>row.issues.length))return {...facts,sourceCause:'source-fields-unproved'};
 if(!rows.length)return {...facts,class:'credit-observation',
  sourceCause:members.some(row=>row.feeExact!=='0')?'fee-unproved':null};
 if(group.sourceStatus==='source-proved')return {...facts,class:'spot-earn-principal'};
 if(rows.some(row=>row.values.type==='deposit')){
  const [row]=rows;
  if(row.feeExact!=='0'&&row.values.feecurrency!==row.values.asset)return {...facts,class:'spot-credit',sourceCause:'fee-unproved'};
  if(rows.length!==1||credits.length||row.values.wallet!==spot||row.values.type!=='deposit'||row.values.subtype||
   !supported.has(row.values.subclass)||row.values.subclass==='fiat'&&!isFiat(row.values)||amount(row)<=0n||units(row.deltaExact)<=0n)
   return {...facts,class:'deposit-observation',sourceCause:'deposit-role-unproved'};
  return {...facts,class:'spot-credit'};
 }
 if(!rows.some(isTrade))return {...facts,sourceCause:'outside-predecessor-scope'};
 const out=rows.filter(row=>amount(row)<0n),incoming=rows.filter(row=>amount(row)>0n);
 if(rows.some(row=>row.values.wallet!==spot||!supported.has(row.values.subclass)||!isTrade(row))||
  out.length!==1||incoming.length!==1||out[0].values.asset===incoming[0].values.asset||
  out[0].values.type==='receive'||incoming[0].values.type==='spend'||
  rows.some(row=>amount(row)===0n&&(row.values.type!=='trade'||row.feeExact==='0')))
  return {...facts,class:'spot-trade',sourceCause:'trade-counterpart-unproved'};
 const creditUsage=tradeFees(rows,credits);
 if(!creditUsage)return {...facts,class:'spot-trade',sourceCause:'fee-unproved'};
 // With an exact FEE debit, the claim changes only the FEE pool.
 for(const {claimIdentity} of creditUsage){
  if(!claimIdentity)continue;
  const principal=rows.find(row=>row.identity===claimIdentity);
  principal.deltaExact=exact(amount(principal));
  principal.beforeExact=exact(units(principal.balanceExact)-amount(principal));
 }
 return {...facts,class:'spot-trade',creditUsage,projectionCause:'trade-outside-quantity-pass'};
}

function independentStarts(openings,startUTC){
 const starts=new Map();
 for(const opening of openings){
  const key=scope(opening);
  if(starts.has(key)||!opening.asset||!opening.wallet||!supported.has(opening.subclass)||typeof opening.quantityExact!=='string'||
   evidenceTimestamp(opening.at)!==startUTC||units(opening.quantityExact)<0n)
   throw Error('Jeder Anfang braucht einen eindeutigen unabhängigen Beleg zum Stichtag.');
  starts.set(key,units(opening.quantityExact));
 }
 return starts;
}

function quantityTimeline(groups,starts,startUTC,endUTC){
 const known=[...new Set([...starts.keys(),...groups.flatMap(group=>group.rows.map(row=>row.streamId))])]
  .map(key=>({key,parts:JSON.parse(key)}));
 const timeline=new Map();
 for(const group of groups){
  if(group.class==='credit-observation')continue;
  for(const time of new Set(group.rows.map(row=>utc(row.values.time)??startUTC))){
   if(time<startUTC||time>endUTC)continue;
   if(!timeline.has(time))timeline.set(time,new Map());
   const rows=group.rows.filter(row=>(utc(row.values.time)??startUTC)===time);
   timeline.get(time).set(group,new Set(rows.flatMap(row=>krakenLabAffected(row,known))));
  }
 }
 return [...timeline].sort(([a],[b])=>a.localeCompare(b));
}

function timelineSteps(timeline,starts){
 const balances=new Map(starts),receipts=new Map(),blocked=new Map(),quantityOrder=[];
 const hold=(group,bucket,reason,dependentOn=[])=>{
  if(!receipts.has(group))receipts.set(group,{status:'held',reason,dependentOn});
  for(const key of bucket.get(group))if(!blocked.has(key))blocked.set(key,dependentOn.length?dependentOn:[group.id]);
 };
 for(const [,bucket] of timeline){
  for(const component of krakenLabComponents(bucket)){
   const roots=new Map();
   for(const group of component){
    const failed=[...new Set([...bucket.get(group)].flatMap(key=>blocked.get(key)??[]))];
    if(group.sourceCause||group.projectionCause)roots.set(group,{reason:group.sourceCause??group.projectionCause,depends:[]});
    else if(failed.length)roots.set(group,{reason:'dependent-predecessor',depends:failed});
    else if(group.rows.some(row=>!balances.has(row.streamId)))roots.set(group,{reason:'opening-unproved',depends:[]});
   }
   if(roots.size){
    const ids=[...new Set([...roots].flatMap(([group,root])=>root.depends.length?root.depends:[group.id]))].sort();
    for(const group of component){
     const root=roots.get(group);
     hold(group,bucket,root?.reason??'dependent-predecessor',root?.depends??ids);
    }
    continue;
   }
   let order;
   try{
    order=krakenReferenceOrder(component.map(group=>({...group,issues:[]})),balances);
   }catch(error){
    const spotDeltas=new Map();
    for(const group of component)for(const row of group.rows)if(row.values.wallet===spot)
     spotDeltas.set(row.streamId,(spotDeltas.get(row.streamId)??0n)+units(row.deltaExact));
    const insufficient=[...spotDeltas].some(([key,delta])=>balances.get(key)+delta<0n);
    for(const group of component)hold(group,bucket,insufficient?'spot-coverage-insufficient':krakenLabOrderReason(error));
    continue;
   }
   const trial=new Map(balances),projections=[];
   for(const group of order){
    const pools=new Map();
    for(const row of group.rows){
     if(!pools.has(row.streamId))pools.set(row.streamId,[]);
     pools.get(row.streamId).push(row);
    }
    const paths=[...pools].map(([key,rows])=>{
     const before=trial.get(key),trail=krakenBalanceTrail(rows,before);
     const after=units(trail.at(-1).balanceExact);
     trial.set(key,after);
     return {scope:JSON.parse(key),beforeExact:exact(before),afterExact:exact(after),order:trail.map(row=>row.identity),
      nonnegative:trail.every(row=>units(row.balanceExact)>=0n)};
    });
    projections.push({group,paths});
   }
   if(projections.some(({paths})=>paths.some(path=>!path.nonnegative))){
    for(const group of component)hold(group,bucket,'negative-source-path');
    continue;
   }
   for(const [key,value] of trial)balances.set(key,value);
   for(const {group,paths} of projections){
    receipts.set(component.find(candidate=>candidate.id===group.id),{status:'quantity-proved',reason:null,paths});
    quantityOrder.push(group.id);
   }
  }
 }
 return {receipts,balances,blocked,quantityOrder};
}

function backwardSpotCheck(checkpoint,groups,startUTC,endUTC){
 const key=scope(checkpoint),at=evidenceTimestamp(checkpoint.at);
 if(!checkpoint.asset||!supported.has(checkpoint.subclass)||checkpoint.wallet!==spot||!at||at<startUTC||at>endUTC||typeof checkpoint.quantityExact!=='string'||
  units(checkpoint.quantityExact)<0n)throw Error('Mengen-Kontrollpunkt benötigt einen datierten unabhängigen Spot-Bestand.');
 const facts={scope:JSON.parse(key),at,quantityExact:checkpoint.quantityExact,coverage:'quantity-only'};
 const byTime=new Map();
 for(const [time,bucket] of quantityTimeline(groups,new Map([[key,0n]]),startUTC,at)){
  for(const [group,scopes] of bucket){
   if(!scopes.has(key))continue;
   if(group.sourceCause||group.projectionCause)return {...facts,status:'path-open'};
   for(const row of group.rows.filter(row=>row.streamId===key&&utc(row.values.time)===time)){
    if(units(row.beforeExact)<0n||units(row.balanceExact)<0n)return {...facts,status:'path-open'};
    if(!byTime.has(time))byTime.set(time,[]);
    byTime.get(time).push({...row,beforeExact:row.balanceExact,balanceExact:row.beforeExact});
   }
  }
 }
 if(!byTime.size)return {...facts,status:'snapshot-only'};
 let terminal=units(checkpoint.quantityExact);
 try{
  for(const [,rows] of [...byTime].sort(([a],[b])=>b.localeCompare(a))){
   const reversed=krakenBalanceTrail(rows,terminal);
   terminal=units(reversed.at(-1).balanceExact);
  }
 }catch{return {...facts,status:'path-open'};}
 return {...facts,status:'source-path-matches',impliedBeforeFirstExact:exact(terminal)};
}

function localLinks(timeline){
 const streams=new Map(),links=[];
 // A missing counterleg or an unresolved fee is a barrier even without a row in this pool.
 for(const [time,bucket] of timeline)for(const [group,keys] of bucket){
  for(const key of keys){
   const rows=streams.get(key)??[];
   const row=group.rows.find(candidate=>candidate.streamId===key);
   rows.push({group,row,time});
   streams.set(key,rows);
  }
 }
 for(const [key,rows] of streams){
  for(const [index,current] of rows.entries()){
   const previous=rows[index-1];
   if(!previous?.row||!current.row||[previous.group,current.group].some(group=>group.sourceCause||group.projectionCause)||
    previous.time===current.time||rows[index-2]?.time===previous.time||rows[index+1]?.time===current.time||
    previous.row.balanceExact!==current.row.beforeExact||units(previous.row.beforeExact)<0n||units(current.row.beforeExact)<0n||
    units(current.row.balanceExact)<0n)continue;
   links.push({scope:JSON.parse(key),from:labels(previous.group),to:labels(current.group),
    balanceExact:current.row.beforeExact,coverage:'local-source-only'});
  }
 }
 return links;
}

/** The caller supplies independently evidenced starts. */
export function auditKrakenPredecessors(inputs,{start,through,openings=[],checkpoints=[]}={}){
 if(!evidenceTimestamp(start))throw Error('Expliziter Stichtag mit Zeitzone erforderlich.');
 const source=planKrakenTransferLab(inputs,{start}),endUTC=evidenceTimestamp(through);
 if(!endUTC||endUTC<source.startUTC)throw Error('Explizite Zeitgrenze mit Zeitzone erforderlich.');
 const starts=independentStarts(openings,source.startUTC);
 const groups=[];
 for(const group of source.groups){
  const members=group.members.filter(row=>!utc(row.values.time)||utc(row.values.time)<=endUTC);
  if(members.length===group.members.length)groups.push(classify(group));
  else if(members.length)groups.push(classify({...group,members,time:null}));
 }
 const timeline=quantityTimeline(groups,starts,source.startUTC,endUTC);
 const {receipts,balances,blocked,quantityOrder}=timelineSteps(timeline,starts);
 return {startUTC:source.startUTC,groups:groups.map(group=>({
  ...labels(group),class:group.class,
  members:group.members.map(member=>({...member,assignedRole:isCredit(member)?'fee-credit':
   group.class==='spot-credit'?'spot-credit-open-counterparty':
    member.deltaExact!==null&&amount(member)===0n&&member.feeExact!=='0'?'fee-debit':'principal'})),
  sourceComplete:!group.sourceCause,sourceCause:group.sourceCause,
  creditUsage:group.creditUsage??[],creditCoverage:group.members.some(isCredit)?'observations-only':null,
  ...(receipts.get(group)??{status:group.sourceCause?'held':'documented',reason:group.sourceCause}),
 })),
  quantityOrder,localLinks:localLinks(timeline),
  blockingPools:[...blocked].map(([key,causes])=>({scope:JSON.parse(key),causes})),
  positions:[...balances].map(([key,value])=>({scope:JSON.parse(key),quantityExact:exact(value),
   coverage:blocked.has(key)?'through-last-proved-movement':'no-observed-gap-in-window'})),
  checks:checkpoints.map(checkpoint=>backwardSpotCheck(checkpoint,groups,source.startUTC,endUTC)),
  basis:'unproven',valuation:'unproven',journalBookings:0,externalCashFlowExact:'0'};
}
