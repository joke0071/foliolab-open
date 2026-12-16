import {exact,units,preciseValue} from './decimal.js';
import {valueSign} from './defi.js';
import {validCalendarDate} from './transactions.js';

const dayMs=86400000;
const actions=new Set(['split','swap','merger','ticker_change','isin_change','delist']);

// A current observation needs its original, matching position scope. An
// aggregate alone cannot stand in for quantities or a security close.
export function historyObservations(model){
 const observations=[],positions=model.positions;
 if(!positions.length)return observations;
 for(const snapshot of model.snapshots??[]){
  const {date,recordedAt,valuationStatus,source,byPosition,totalEURExact}=snapshot;
  if(source!=='current'||valuationStatus!=='observed'||!validCalendarDate(date)||
     recordedAt?.slice(0,10)!==date||!byPosition||Object.keys(byPosition).length!==positions.length||
     !positions.every(p=>Object.hasOwn(byPosition,p.id)&&byPosition[p.id]!=null))continue;
  try{
   if(positions.reduce((sum,p)=>sum+units(byPosition[p.id]),0n)!==units(totalEURExact))continue;
   observations.push({date,totalEURExact,detail:'Beobachteter Gesamtstand',evidenceKind:'checkpoint',breakBefore:true});
  }catch{/* Incomplete legacy observations remain outside this series. */}
 }
 return observations;
}

function activityIndex(model){
 const blocked=new Set(),actionsByDate=new Map(),movements=new Map();
 const journals=new Set((model.journalEntries??[]).map(entry=>entry.id));
 const bookings=new Set((model.bookings??[]).map(booking=>booking.id));
 function mark(index,date,id){
  const ids=index.get(date)??new Set();
  ids.add(id);index.set(date,ids);
 }
 for(const flow of model.externalCashFlows??[])if(!flow.id||!bookings.has(flow.id))blocked.add(flow.date);
 for(const b of model.bookings??[]){
  if(!b.journalEntryId||!journals.has(b.journalEntryId))blocked.add(b.date);
  if(actions.has(b.type)){
   mark(actionsByDate,b.date,b.positionId);
   if(b.targetPositionId)mark(actionsByDate,b.date,b.targetPositionId);
  }
 }
 for(const entry of model.journalEntries??[]){
  if(!entry.postings?.length)blocked.add(entry.date);
  for(const post of entry.postings??[]){
   if(actions.has(entry.type))mark(actionsByDate,entry.date,post.positionId);
   if(post.quantityDeltaExact!=null)mark(movements,entry.date,post.positionId);
  }
 }
 return {blocked,actionsByDate,movements};
}

// Drawing only. Use the verified quantity and FX on the missing day. Never
// feed the result back as a quote, a holding or another interpolation anchor.
export function historyDisplayEstimates(wealth,model){
 if(wealth.basis!=='reconstructed')return [];
 const daily=wealth.projection.days;
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const observed=new Set(historyObservations(model).map(s=>s.date));
 const {blocked,actionsByDate,movements}=activityIndex(model);
 const cache=new Map(),estimates=[];
 function rowAt(i,id){
  const day=daily[i];
  if(!cache.has(i)){
   const rows=new Map(day.components.map(row=>[row.positionId,row]));
   for(const item of day.missing)if(item.valuation)rows.set(item.positionId,item.valuation);
   cache.set(i,rows);
  }
  return cache.get(i).get(id);
 }
 function anchor(i,id,direction){
  for(let step=1;step<=7;step++){
   const j=i+direction*step;
   if(!daily[j]||Date.parse(daily[j].date)-Date.parse(daily[i].date)!==direction*step*dayMs)return null;
   const candidate=rowAt(j,id);
   if(candidate?.priceExact!=null)return {row:candidate,index:j};
  }
  return null;
 }
 function estimate(i,item){
  const row=item.valuation,p=positions.get(item.positionId);
  if(!p||p.kind==='cash'||!row||row.mixedSources||!row.source||row.source==='Keine Kursquelle'||row.quantityExact==null||row.fxExact==null||row.priceExact!==null||
     !item.reason.startsWith('Historischer Schlusskurs fehlt')||valueSign(p)===0||
     (p.wallet?.enabled&&row.quantitySource!=='blockchain-UTC-EOD')||
     (p.currency!==row.currency&&!(p.kind==='crypto'&&row.currency==='EUR')))return null;
  const left=anchor(i,p.id,-1),right=anchor(i,p.id,1);
  if(!left||!right||right.index-left.index>8)return null;
  for(const {row:a,index} of [left,right]){
   if(a.priceDate!==daily[index].date||a.source!==row.source||a.priceType!==row.priceType||
      a.currency!==row.currency||a.accountId!==row.accountId||a.positionId!==row.positionId)return null;
  }
  let changed=false;
  for(let j=left.index+1;j<=right.index;j++){
   const date=daily[j].date;
   if(blocked.has(date)||actionsByDate.get(date)?.has(p.id))return null;
   if(movements.get(date)?.has(p.id))changed=true;
  }
  if(!changed&&!p.wallet?.enabled&&[left,right].some(a=>a.row.quantityExact!=null&&a.row.quantityExact!==row.quantityExact))return null;
  const span=BigInt(right.index-left.index);
  const numerator=units(left.row.priceExact)*BigInt(right.index-i)+units(right.row.priceExact)*BigInt(i-left.index);
  const price=exact((numerator+span/2n)/span);
  try{
   const value=preciseValue(row.quantityExact,price,row.fxExact,p.wallet);
   return {before:left.row.priceDate,after:right.row.priceDate,value:units(value)*BigInt(valueSign(p))};
  }catch{return null;} // Keep the gap if the calculated value exceeds ledger precision.
 }
 for(let i=1;i<daily.length-1;i++){
  cache.delete(i-8);
  const day=daily[i];
  if(day.totalEURExact!==null||!day.missing.length||observed.has(day.date))continue;
  const anchors=new Map();
  let sum=day.components.reduce((n,row)=>n+units(row.valueEURExact),0n),complete=true;
  for(const item of day.missing){
   const part=estimate(i,item);
   if(!part){complete=false;break;}
   const {before,after,value}=part;
   sum+=value;anchors.set(before+after,{before,after});
  }
  if(!complete)continue;
  const pairs=[...anchors.values()];
  estimates.push({date:day.date,...pairs[0],totalEURExact:exact(sum),...(pairs.length>1?{anchors:pairs}:{})});
 }
 return estimates;
}
