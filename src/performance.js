import {transferValuationIssue} from './transactions.js';
import {units,exact} from './decimal.js';
import {registryCoin} from './asset-registry.js';
import {historicalEURValue,historicalPositionMarket} from './historical-position-value.js';
import {projectHistoricalPortfolio,evidencedClose} from './historical-portfolio-value.js';
import {bitpandaSwapLegIds} from './bitpanda-withdrawal-evidence.js';
/** Investor cashflow sign convention: deposits are negative, withdrawals positive. */
export function xirr(flows){
 if(!Array.isArray(flows)||flows.length<2)return null;
 // Reject unknown amounts before Number() can coerce null/empty to zero.
 const daily=new Map();
 for(const flow of flows){
  if(!flow||typeof flow.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(flow.date)||
     !Number.isFinite(Date.parse(flow.date+'T00:00:00Z'))||
     new Date(flow.date+'T00:00:00Z').toISOString().slice(0,10)!==flow.date||
     !['number','string'].includes(typeof flow.amount)||String(flow.amount).trim()===''||!Number.isFinite(Number(flow.amount)))return null;
  try{daily.set(flow.date,(daily.get(flow.date)??0n)+units(flow.amount));}
  catch{return null;}
 }
 const ordered=[...daily].filter(([,amount])=>amount!==0n).sort(([a],[b])=>a.localeCompare(b));
 // One sign change proves uniqueness for a positive discount factor.
 let changes=0;
 for(let i=1;i<ordered.length;i++)if((ordered[i][1]<0n)!==(ordered[i-1][1]<0n))changes++;
 if(changes!==1)return null;
 if(ordered.reduce((sum,[,amount])=>sum+amount,0n)===0n)return 0;
 // ACT/365. Bisect log(1+r), scaling all discounted terms by the largest
 // magnitude at each trial. The residual is relative to total absolute PV.
 const t0=Date.parse(ordered[0][0]);
 const terms=ordered.map(([date,amount])=>({
  sign:amount<0n?-1:1,log:Math.log(Math.abs(Number(amount))),years:(Date.parse(date)-t0)/864e5/365
 }));
 function residual(y){
  let scale=-Infinity,sum=0,weight=0;
  for(const t of terms)scale=Math.max(scale,t.log-t.years*y);
  for(const t of terms){
   const value=Math.exp(t.log-t.years*y-scale);
   sum+=t.sign*value;weight+=value;
  }
  return sum/weight;
 }
 let lo=Math.log1p(-1+Number.EPSILON/2),hi=Math.log1p(Number.MAX_VALUE);
 const left=residual(lo);
 if(left*residual(hi)>0)return null;
 for(let i=0;i<160;i++){
  const mid=(lo+hi)/2;
  if(hi-lo<=1e-13){
   const rate=Math.expm1(mid);
   if(Number.isFinite(rate)&&rate>-1&&Math.abs(residual(Math.log1p(rate)))<=1e-12)return rate;
  }
  if(mid===lo||mid===hi)break;
  if(residual(mid)*left>0)lo=mid;else hi=mid;
 }
 return null;
}
const valueOf=sample=>sample.totalEURExact??sample.total;
// Chart-only gap markers must never enter returns or observed drawdown.
export function verifiedClose(day){
 return day.coverage==='reconstructed'&&!day.estimated&&day.evidenceKind!=='estimated'&&
  day.valuationStatus!=='estimated'&&!(day.before&&day.after)&&valueOf(day)!=null;
}
function periodSamples(model,start,end,samples){
 if(samples)return samples;
 try{return projectHistoricalPortfolio(model).days.filter(day=>day.date>=start&&day.date<=end).map(evidencedClose);}
 catch{return [];}
}
/** An import without a counterpart is not by itself proof of an external contribution. */
export function ledgerIncomingCandidate(model,booking,entry,position){
 if(booking?.type!=='deliver_in'||booking.opening||booking.transferMatch||booking.transferGroupId||
    booking.importSource?.sourceId!=='ledger-live-csv-v1'||entry?.source!=='ledger-live-csv-v1'||
    entry.type!=='deliver_in'||entry.transferGroupId||!entry.importTransfer?.hash||position?.kind!=='crypto'||
    entry.postings.length!==1||entry.postings[0].role!=='nonmonetary'||entry.postings[0].positionId!==position.id||
    entry.date!==booking.date||booking.amountExactEUR!=null||booking.amountEUR!=null||booking.unitPrice!=null)return false;
 return !model.externalCashFlows?.some(f=>f.id===booking.id)&&
  !model.journalEntries.some(e=>e.id!==entry.id&&e.importTransfer?.hash===entry.importTransfer.hash&&e.type==='deliver_out');
}
export const ledgerIncomingCoinId=p=>p?.coinId&&p.symbol!=='S'&&registryCoin(p)?.id===p.coinId?p.coinId:null;
export function ledgerIncomingDayQuote(model,position,date){
 if(!ledgerIncomingCoinId(position))return null;
 try{
  const {history,quotes,valuationCurrency}=historicalPositionMarket(model,position,{marketHistory:model.csvSessionHistories?.[position.id]??null});
  const price=quotes.get(date);
  return history&&!history.mixedSources&&valuationCurrency==='EUR'&&price?{price,source:history.source||'Tageskurs'}:null;
 }catch{return null;}
}
export function portfolioExternalFlows(model,{incomingEstimates=false}={}){
 const journals=new Map((model.journalEntries??[]).map(entry=>[entry.id,entry]));
 const prior=new Map((model.externalCashFlows??[]).map(flow=>[flow.id,flow]));
 const positions=new Map((model.positions??[]).map(position=>[position.id,position]));
 const swapLegIds=bitpandaSwapLegIds(model.bookings??[],journals);
 const result=[];
 for(const booking of model.bookings??[]){
  if(booking.transferMatch||booking.transferGroupId||swapLegIds.has(booking.id))continue;
  const entry=journals.get(booking.journalEntryId);
  if(entry?.flatexOrderTradeBookingId||entry?.source==='csv'&&entry.status==='unresolved-clearing'&&booking.external===false&&
     ['deposit','withdraw'].includes(booking.type))continue;
  if(entry?.opening){
   let amount=entry.opening.marketValueEURExact;
   const position=positions.get(booking.positionId);
   if(amount===null&&position&&entry.opening.boundary==='end'){
    try{
     const market=historicalPositionMarket(model,position);
     amount=historicalEURValue(entry.postings[0].quantityDeltaExact,market.quotes.get(entry.date)??null,
      market.valuationCurrency==='EUR'?'1':market.fx.get(entry.date)??null);
    }catch{/* An invalid or conflicting price leaves the opening unvalued. */}
   }
   result.push({id:booking.id,date:entry.date,amountExactEUR:amount});
  }else if(['deposit','withdraw','deliver_in','deliver_out'].includes(booking.type)||
    booking.type==='buy'&&entry?.source==='unified-bitcoin'&&entry.status==='scan-reflected-acquisition'){
   const original=prior.get(booking.id),posting=entry?.postings?.find(post=>post.role==='external-clearing');
   // A recorded UNKNOWN cannot be replaced by a display value or today's FX.
   // The confirmed scan-reflected purchase clears the full gross amount once.
   let amount=null;
   if(posting){
    if(posting.quantityDeltaExact===null&&posting.amountBookEURExact!=null&&posting.amountBookEURExact!=='UNKNOWN')
     amount=exact(-units(posting.amountBookEURExact));
   }else if(original&&(original.date==null||original.date===booking.date)){
    amount=original.amountExactEUR??original.amountEUR??null;
   }
   const estimate=booking.incomingValuation;
   const position=positions.get(booking.positionId);
   if(incomingEstimates&&amount===null&&!original&&!posting&&estimate?.status==='estimated'&&
       estimate.coinId===position?.coinId&&ledgerIncomingCoinId(position)&&ledgerIncomingCandidate(model,booking,entry,position)){
     const value=historicalEURValue(booking.quantityExact,estimate.unitPriceEURExact,'1');
     result.push({id:booking.id,date:booking.date,amountExactEUR:value,status:'estimated'});
   }else result.push({id:booking.id,date:booking.date,amountExactEUR:amount});
  }
 }
 return result;
}
export function portfolioXirr(model,startDate,endDate,samples=null){
 const shots=periodSamples(model,startDate,endDate,samples);
 if(shots.length<2)return null;
 const first=shots[0],last=shots.at(-1);
 if(performanceIssues(model,startDate,endDate,[first,last]).length)return null;
 const flows=portfolioExternalFlows(model).filter(x=>x.date>startDate&&x.date<=endDate);
 return xirr([{date:first.date,amount:exact(-units(valueOf(first)))},
  ...flows.map(flow=>({date:flow.date,amount:exact(-units(flow.amountExactEUR))})),
  {date:last.date,amount:valueOf(last)}]);
}
/** Exact TWR only when each external cashflow has a pre-/post-flow valuation. */
export function twr(periods){
 if(!Array.isArray(periods)||!periods.length)return null;
 let product=1;
 for(const p of periods){
   if(!p||!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.start<=0||p.end<0||p.hasUnvaluedExternalFlow)return null;
   product*=p.end/p.start;
   if(!Number.isFinite(product))return null;
 }
 return product-1;
}
/** Money-weighted approximated return; label as Modified Dietz, never TWR. */
export function modifiedDietz({start,end,netFlowEUR,weightedFlowEUR}){
 if(![start,end,netFlowEUR,weightedFlowEUR].every(Number.isFinite))return null;
 const denominator=start+weightedFlowEUR;
 const result=denominator>0?(end-start-netFlowEUR)/denominator:null;
 return Number.isFinite(result)?result:null;
}

/** Common valuation and cash-flow requirements for personal returns. */
export function performanceIssues(model,startDate,endDate,samples=null,flowOptions){
 const problems=[];
 const shots=periodSamples(model,startDate,endDate,samples);
 const known=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value));
 if(shots.length<2||startDate>=endDate||shots[0].date!==startDate||shots.at(-1).date!==endDate)problems.push('Start- oder Endbewertung fehlt');
 if(shots.some(day=>!verifiedClose(day)||!known(valueOf(day))))problems.push('Bewertung offen: '+(shots.flatMap(day=>day.missing??[])[0]?.reason??'Vollständiger Vermögenswert fehlt.'));
 const scope=day=>JSON.stringify(day.components?.map(c=>[c.accountId,c.positionId]).sort()??null);
 if(shots.length&&scope(shots[0])!==scope(shots.at(-1)))problems.push('Wechselnder Portfolioumfang');
 const transferIssue=transferValuationIssue(model,shots);if(transferIssue)problems.push(transferIssue);
 if(portfolioExternalFlows(model,flowOptions).some(flow=>flow.date>startDate&&flow.date<=endDate&&!known(flow.amountExactEUR)))
  problems.push('Bewertung eines externen Kapitalflusses fehlt');
 if((model.journalEntries??[]).some(e=>e.date>startDate&&e.date<=endDate&&e.status==='unresolved-clearing'))
  problems.push('Kauf oder Verkauf mit ungeklärter Verrechnung');
 if((model.bookings??[]).some(b=>b.date>startDate&&b.date<=endDate&&(['adjust','correction'].includes(b.type)||
  ['buy','sell'].includes(b.type)&&!b.journalEntryId)))problems.push('Bestandsabgleich oder historische Buchung ohne vollständigen Beleg');
 return [...new Set(problems)];
}

// A verified closing opening is the last event for its position.
 // Its closing component proves the new asset's immediate post-flow value.
function closingFlowValue(day,flow,booking){
 const component=day?.components?.find(component=>component.positionId===booking?.positionId);
 if(booking?.opening?.boundary!=='end'||component?.valueEURExact!==flow.amountExactEUR||
    component.quantityExact!==booking.quantityExact)return null;
 return Number(exact(units(valueOf(day))-units(flow.amountExactEUR)));
}

/** Link verified daily returns, stopping at an unproved cash-flow boundary. */
export function portfolioTwrIndex(model,samples){
 if(samples.length<2)return {points:[],reason:'Ein zweiter gemeinsamer Bewertungstag fehlt.'};
 const byDate=new Map(),bookings=new Map((model.bookings??[]).map(booking=>[booking.id,booking]));
 for(const flow of portfolioExternalFlows(model)){
  if(flow.date<=samples[0].date||flow.date>samples.at(-1).date)continue;
  if(flow.amountExactEUR==null)return {points:[],reason:flow.date+': EUR-Bewertung des externen Geldflusses fehlt.',flowGap:true};
  if(units(flow.amountExactEUR)===0n)continue;
  const sameDay=byDate.get(flow.date)??[];
  sameDay.push(flow);byDate.set(flow.date,sameDay);
 }
 const dates=new Set(samples.map(sample=>sample.date));
 for(const date of byDate.keys())if(!dates.has(date))return {points:[],reason:date+': Bewertung an einer Geldflussgrenze fehlt.',flowGap:true};
 const issue=performanceIssues(model,samples[0].date,samples.at(-1).date,samples)[0];
 if(issue)return {points:[],reason:issue+'.'};
 let value=100,previous=Number(valueOf(samples[0]));
 const points=[{date:samples[0].date,total:value}];
 for(const day of samples.slice(1)){
  const flows=byDate.get(day.date)??[];
  const end=Number(valueOf(day));
  const before=flows.length===0?end:flows.length===1?closingFlowValue(day,flows[0],bookings.get(flows[0].id)):null;
  if(before===null)return {points,reason:day.date+': Bewertung an einer Geldflussgrenze fehlt.',flowGap:true};
  if(previous<=0||before<0||end<0||!Number.isFinite(value*(before/previous)))
   return {points,reason:day.date+': Keine vergleichbare Kapitalbasis.'};
  value*=before/previous;
  points.push({date:day.date,total:value});
  previous=end;
 }
 return {points,reason:''};
}

/** Time weighting needs a verified valuation at each side of an intervening flow. */
export function portfolioTwr(model,startDate,endDate,samples=null){
 const shots=periodSamples(model,startDate,endDate,samples).filter(verifiedClose);
 if(performanceIssues(model,startDate,endDate,shots).length)return null;
 const flows=portfolioExternalFlows(model).filter(flow=>flow.date>startDate&&flow.date<=endDate&&units(flow.amountExactEUR)!==0n);
 const days=new Map(shots.map(day=>[day.date,day]));
 const bookings=new Map((model.bookings??[]).map(booking=>[booking.id,booking]));
 const counts=new Map();
 for(const flow of flows)counts.set(flow.date,(counts.get(flow.date)??0)+1);
 let start=Number(valueOf(shots[0]));
 const periods=[];
 for(const flow of flows.sort((a,b)=>a.date.localeCompare(b.date))){
  const booking=bookings.get(flow.id),day=days.get(flow.date);
  const before=counts.get(flow.date)===1?closingFlowValue(day,flow,booking):null;
  if(before===null)return null;
  periods.push({start,end:before});
  start=Number(valueOf(day));
 }
 periods.push({start,end:Number(valueOf(shots.at(-1)))});
 return twr(periods);
}
