import {KRAKEN_LEDGER_CONFLICT} from './kraken-source-plan.js';
/** Review facts for the regular booking picker. The register never seeds the journal. */
export function krakenGroupReview(plan,assignments){
 const results=new Map(plan.groups.map(group=>[group.id,group]));
 const facts=plan.source.sourceGroups.map(({id,members,kind,status})=>{
  const result=results.get(id);
  const time=members[0].values.time;
  const dated=members.every(row=>row.values.time===time&&!row.issues.some(issue=>issue.startsWith('Zeitpunkt')));
  const message=result?.reason??result?.message;
  return {id,time:dated?time:null,kind,
   status:result?.status??(status==='documentary'?'documented':'held'),
   members:members.map(row=>({identity:row.identity,observedAt:row.values.time,occurrences:row.occurrences,streamId:row.streamId,
    asset:row.values.asset,wallet:row.values.wallet,subclass:row.values.subclass,
    role:row.values.type,subtype:row.values.subtype,exclusion:row.exclusion,issues:row.issues,
    amountExact:row.amountExact,feeExact:row.feeExact,feeAsset:row.values.feecurrency,
    beforeExact:row.beforeExact,balanceExact:row.balanceExact,deltaExact:row.deltaExact,
    positionId:assignments[row.streamId]??null})),
   predecessors:[...(plan.predecessors.get(id)??[])], anchors:[],
   primary:message&&!result?.dependentOn?.length?{code:result.code??result.status,reason:message}:null,
   balanceFailures:result?.balanceFailures??[],dependentOn:result?.dependentOn??[],
   coverage:{quantity:result?.status==='ready'?'journal-projection':result?.status==='existing'?'owned-journal':'source-observations',
    lotOrigin:'unproven-by-source-balance',costBasis:'unproven-by-source-balance',valuation:'unproven-by-source-balance'}};
 });
 const sequence=new Map(plan.groups.map(({id},i)=>[id,i]));
 facts.sort((a,b)=>(a.time??'').localeCompare(b.time??'')||
  (sequence.get(a.id)??facts.length)-(sequence.get(b.id)??facts.length)||a.id.localeCompare(b.id));
 const streams=new Map();
 for(const group of facts){
  if(!group.time)continue;
  const groupStreams=new Map();
  for(const member of group.members){
   if(!member.asset||!member.wallet)continue;
   const list=groupStreams.get(member.streamId)??[];
   list.push(member);groupStreams.set(member.streamId,list);
  }
  for(const [streamId,members] of groupStreams){
   if(!streams.has(streamId))streams.set(streamId,[]);
   // For a multi-row boundary only a proved path can supply the endpoints.
   const boundary=members.length===1?members[0]:results.get(group.id)?.boundaries?.get(streamId);
   streams.get(streamId).push({group,boundary});
  }
 }
 const corroborated=new Map();
 for(const [streamId,entries] of streams){
  const timestamps=new Map();
  for(const entry of entries){
   const cohort=timestamps.get(entry.group.time)??[];
   cohort.push(entry);timestamps.set(entry.group.time,cohort);
  }
  let prior;
  for(const cohort of timestamps.values()){
   const links=cohort.map(({group})=>group.predecessors.find(link=>link.streamId===streamId));
   const followed=new Set(links.filter(Boolean).map(link=>link.id));
   // An unproved timestamp cannot establish the first or last group on this stream.
   if(followed.size!==cohort.length-1){prior=undefined;continue;}
   const first=cohort[links.indexOf(undefined)];
   if(prior){
    const linked=first.boundary?.beforeExact!=null&&prior.boundary?.balanceExact===first.boundary.beforeExact;
    first.group.predecessors.push({id:prior.group.id,streamId,linked});
    if(linked&&simpleBalance(prior.group)&&simpleBalance(first.group)){
     for(const item of [prior,first])corroborated.set(item.group.id,{streamId,balanceExact:item.boundary.balanceExact,time:item.group.time});
    }
   }
   prior=cohort.find(({group})=>!followed.has(group.id));
  }
 }
 const byId=new Map(facts.map(group=>[group.id,group]));
 for(const group of facts){
  if(!group.balanceFailures.length)continue;
  const causes=new Set();
  const direct=group.balanceFailures.filter(failure=>{
   const link=group.predecessors.find(link=>link.streamId===failure.streamId&&link.linked);
   const prior=link&&byId.get(link.id);
   if(failure.code!=='balance-gap'||!prior||['ready','existing'].includes(prior.status))return true;
   if(prior.primary||!prior.dependentOn.length)causes.add(prior.id);
   for(const id of prior.dependentOn)causes.add(id);
   return false;
  });
  group.dependentOn=[...causes];
  group.primary=direct.length?{code:direct[0].code,reason:direct[0].reason}:null;
  const anchor=corroborated.get(group.id);
  if(anchor)group.anchors.push({...anchor,coverage:'source-quantity-only'});
 }
 return facts;
}

function simpleBalance(group){
 const [member]=group.members;
 return group.members.length===1&&!member.exclusion&&!member.issues.length&&
  (['ready','existing'].includes(group.status)||group.balanceFailures.length===1&&group.balanceFailures[0].code==='balance-gap')&&
  member.beforeExact!==null&&member.balanceExact!==null&&(member.feeExact==='0'||member.feeAsset===member.asset);
}

// A documentary comparison only. Neither a later journal balance nor a
// matching number supplies a missing predecessor. Never break a tie by file order.
export function krakenExportBalances(groups,positions){
 const streams=new Map(),owners=new Map();
 for(const group of groups)for(const member of group.members){
  const {asset,wallet,streamId,positionId,observedAt,issues}=member;
  if(!asset||!wallet||asset==='FEE')continue;
  const stream=streams.get(streamId)??{asset,wallet,positionId,latest:null};
  streams.set(streamId,stream);
  if(positionId)owners.set(positionId,owners.has(positionId)&&owners.get(positionId)!==streamId?null:streamId);
  if(positionId!==stream.positionId)stream.positionId=null;
  if(!['ready','existing','opening-included','documented'].includes(group.status)||
     member.exclusion==='autoallocation')stream.unresolved=true;
  if(!observedAt||issues.some(s=>s.startsWith('Zeitpunkt')||s===KRAKEN_LEDGER_CONFLICT))stream.uncertain=true;
  if(!stream.latest||stream.latest.observedAt<observedAt){
   stream.latest=member;stream.tied=false;
  }else if(stream.latest.observedAt===observedAt)stream.tied=true;
 }
 return [...streams].map(([id,s])=>{
  const latest=s.latest,readable=!s.uncertain&&!s.tied&&!latest.issues.length;
  const position=owners.get(s.positionId)===id?positions.get(s.positionId):null;
  return {asset:s.asset,wallet:s.wallet,time:readable?latest.observedAt:null,
   balance:readable?latest.balanceExact:null,journal:position?.quantityExact??null,unresolved:Boolean(s.unresolved)};
 }).sort((a,b)=>a.wallet.localeCompare(b.wallet)||a.asset.localeCompare(b.asset));
}
