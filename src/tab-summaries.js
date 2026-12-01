import {units,exact} from './decimal.js';
import {performanceIssues,portfolioExternalFlows} from './performance.js';

export function historyCardSamples(samples){
 const dated=samples.filter(s=>{
  const raw=s.totalEURExact??s.total;
  return raw!=null&&String(raw).trim()!==''&&Number.isFinite(Number(raw));
 });
 return dated.sort((a,b)=>a.date.localeCompare(b.date));
}

export function overviewChartView(view){return view;}

// The starting valuation already includes that day's flows. Link adjacent returns
// for drawdown so an external withdrawal alone cannot create a new loss.
export function periodGain(model,samples,basis){
 const unavailable=reason=>({points:[],gain:null,net:null,rate:null,drawdown:null,reason});
 if(basis!=='reconstructed')return unavailable('Für die persönliche Rendite werden bestätigte Vermögensstände benötigt.');
 if(samples.length<2)return unavailable('Für den Vergleich fehlt ein zweiter bestätigter Bewertungstag.');
 const first=samples[0],last=samples.at(-1);
 const issue=performanceIssues(model,first.date,last.date,samples)[0];
 if(issue)return unavailable(issue+'.');
 if(samples.some((s,i)=>i&&s.date<=samples[i-1].date))return unavailable('Die Reihenfolge der Bewertungen ist nicht eindeutig.');
 const flows=portfolioExternalFlows(model).filter(f=>f.date>first.date&&f.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
 const amount=s=>units(s.totalEURExact??s.total);
 const asNumber=v=>Number(exact(v));
 const initial=amount(first);
 let cursor=0,net=0n,index=1,peak=1,rate=null,gain=0,startDate=null,broken=false,estimated=false;
 const points=[];
 for(let i=0;i<samples.length;i++){
  const sample=samples[i],end=amount(sample);
  let interval=0n,weighted=0;
  const prev=samples[i-1];
  while(cursor<flows.length&&flows[cursor].date<=sample.date){
   const flow=flows[cursor++],v=units(flow.amountExactEUR??flow.amountEUR);
   interval+=v;
   if(v!==0n){
    weighted+=asNumber(v)*(Date.parse(sample.date)-Date.parse(flow.date))/(Date.parse(sample.date)-Date.parse(prev.date));
    if(startDate)estimated=true;
   }
  }
  net+=interval;
  gain=asNumber(end-initial-net);
  if(!startDate){
   if(end<=0n)continue;
   startDate=sample.date;rate=0;
  }else{
   const opening=amount(prev);
   const capital=asNumber(opening)+weighted;
   if(capital<=0||end<0n){broken=true;break;}
   const change=asNumber(end-opening-interval)/capital;
   const factor=1+change;
   if(factor<0||!Number.isFinite(index*factor)){broken=true;break;}
   rate+=index*change;
   index*=factor;
   peak=Math.max(peak,index);
  }
  points.push({date:sample.date,total:100*rate,drawdown:index/peak-1,breakBefore:sample.breakBefore,evidenceKind:sample.evidenceKind});
 }
 // A nonpositive percentage denominator must never suppress a provable EUR gain.
 if(broken){
  for(;cursor<flows.length;cursor++)net+=units(flows[cursor].amountExactEUR??flows[cursor].amountEUR);
  gain=asNumber(amount(last)-initial-net);
 }
 const comparable=!broken&&points.length>=2;
 const bridge={start:first.date,end:last.date,opening:exact(initial),net:exact(net),result:exact(amount(last)-initial-net),closing:exact(amount(last))};
 return {points:comparable?points:[],bridge,gain,net:asNumber(net),startDate,estimated,rate:comparable?rate:null,
  drawdown:comparable?index/peak-1:null,reason:comparable?'':'Für die Rendite fehlen zwei vergleichbare Werte ab positiver Kapitalbasis.'};
}

/** Summarize observed peaks on the existing linked return index. Raw wealth has no index. */
export function drawdownHistory(gain){
 if(gain.raw||gain.rate==null||gain.points.length<2)return null;
 let peak=gain.points[0].date,worst=null,recovered=null,gaps=false;
 const points=gain.points.map((point,i)=>{
  // Round-off from linking identical endpoint values must not prolong an episode.
  const drop=Math.abs(point.drawdown)<=4*Number.EPSILON?0:point.drawdown;
  if(i&&point.breakBefore)gaps=true;
  if(drop===0){
   if(worst&&!recovered)recovered=point.date;
   peak=point.date;
  }else if(!worst||drop<worst.drop){
   worst={peak,trough:point.date,drop};recovered=null;
  }
  return {date:point.date,total:100*drop,breakBefore:point.breakBefore};
 });
 const last=points.at(-1),days=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000;
 return {points,worst,recovered,gaps,current:last.total/100,lastDate:last.date,
  underwaterDays:gaps?null:days(peak,last.date),
  recoveryDays:!gaps&&recovered?days(worst.peak,recovered):null};
}

// Keep the measured change distinct from investment performance and its cash flows.
export function historyPeriodSummary(model,samples,basis){
 const result=periodGain(model,samples,basis);
 if(result.gain!==null||samples.length<2||basis!=='reconstructed')return result;
 const first=samples[0],last=samples.at(-1);
 if(first.date===last.date)return result;
 const value=s=>units(s.totalEURExact??s.total);
 const opening=value(first),end=value(last),difference=n=>Number(exact(n-opening));
 const ratio=n=>difference(n)/Number(exact(opening));
 const points=opening>0n?samples.map(s=>({date:s.date,total:100*ratio(value(s)),breakBefore:s.breakBefore,evidenceKind:s.evidenceKind})):[];
 const peak=samples.reduce((high,s)=>{const n=value(s);return n>high?n:high;},opening);
 const issues=performanceIssues(model,first.date,last.date,samples);
 const flowsOpen=issues.length>0;
 return {...result,raw:true,flowsOpen,change:difference(end),rate:points.length?ratio(end):null,points,
  drawdown:peak>0n?Number(exact(end-peak))/Number(exact(peak)):null,startDate:first.date};
}

// Income evidence is shared with the income tab. Each posting counts once,
// even when several filtered bookings reference the same journal entry.
export function filteredBookingNet(rows,incomeRecords){
 const ids=new Set(rows.map(row=>row.id));
 const journals=new Set(rows.map(row=>row.journalEntryId||row.id));
 let invested=0n,income=0n;
 for(const row of rows){
  if(row.type!=='buy'&&row.type!=='sell')continue;
  if(row.tradeExactEUR==null){invested=null;break;}
  const gross=units(row.tradeExactEUR);
  invested+=row.type==='buy'?gross:-gross;
 }
 for(const record of incomeRecords){
  const included=record.bookingIds.length?record.bookingIds.some(id=>ids.has(id)):journals.has(record.journalId);
  if(!included)continue;
  if(record.amountExactEUR==null){income=null;break;}
  const amount=units(record.amountExactEUR);
  income+=record.kind==='fee'||record.kind==='tax'?-amount:amount;
 }
 return {invested,income};
}
