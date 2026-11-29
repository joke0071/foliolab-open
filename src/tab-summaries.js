import {units,exact} from './decimal.js';
import {performanceIssues} from './performance.js';

export function historyCardSamples(samples){
 const dated=samples.filter(s=>{
  const raw=s.totalEURExact??s.total;
  return raw!=null&&String(raw).trim()!==''&&Number.isFinite(Number(raw));
 });
 return dated.sort((a,b)=>a.date.localeCompare(b.date));
}

// Use the first saved valuation as the overview's left edge. Keep one
// evidence series throughout, including the observations under the tooltips.
export function overviewChartView(view){
 if(view.basis==='observed')return view;
 const observations=historyCardSamples(view.projection.observations);
 if(!observations.length)return view;
 const first=observations[0].date;
 const samples=view.samples.filter(sample=>sample.date>=first);
 if(samples[0]?.date===first&&samples.at(-1).date>=observations.at(-1).date){
  return {...view,samples};
 }
 return {...view,basis:'observed',label:'Erfasste Stichtage',samples:observations.map(sample=>({...sample,breakBefore:true}))};
}

// The starting valuation already includes that day's flows. Link adjacent returns
// for drawdown so an external withdrawal alone cannot create a new loss.
export function periodGain(model,samples,basis){
 const unavailable=reason=>({points:[],gain:null,net:null,rate:null,drawdown:null,reason});
 if(!['observed','reconstructed'].includes(basis))return unavailable('Für die persönliche Rendite werden bestätigte Vermögensstände benötigt.');
 if(samples.length<2)return unavailable('Für den Vergleich fehlt ein zweiter bestätigter Stichtag.');
 const first=samples[0],last=samples.at(-1);
 const issue=performanceIssues(model,first.date,last.date,samples)[0];
 if(issue)return unavailable(issue+'.');
 if(!model.performanceFlowTrackingSince||model.performanceFlowTrackingSince>first.date)
  return unavailable('Die externen Geldflüsse sind ab dem Startwert nicht vollständig belegt.');
 if(samples.some((s,i)=>i&&s.date<=samples[i-1].date))return unavailable('Die Reihenfolge der Bewertungen ist nicht eindeutig.');
 const flows=model.externalCashFlows.filter(f=>f.date>first.date&&f.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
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
  points.push({date:sample.date,total:100*rate,breakBefore:sample.breakBefore,evidenceKind:sample.evidenceKind});
 }
 // A nonpositive percentage denominator must never suppress a provable EUR gain.
 if(broken){
  for(;cursor<flows.length;cursor++)net+=units(flows[cursor].amountExactEUR??flows[cursor].amountEUR);
  gain=asNumber(amount(last)-initial-net);
 }
 const comparable=!broken&&points.length>=2;
 return {points:comparable?points:[],gain,net:asNumber(net),startDate,estimated,rate:comparable?rate:null,
  drawdown:comparable?index/peak-1:null,reason:comparable?'':'Für die Rendite fehlen zwei vergleichbare Werte ab positiver Kapitalbasis.'};
}

// Keep the measured change distinct from investment performance and its cash flows.
export function historyPeriodSummary(model,samples,basis){
 const result=periodGain(model,samples,basis);
 if(result.gain!==null||samples.length<2||!['observed','reconstructed'].includes(basis))return result;
 const first=samples[0],last=samples.at(-1);
 if(first.date===last.date)return result;
 const value=s=>units(s.totalEURExact??s.total);
 const opening=value(first),end=value(last),difference=n=>Number(exact(n-opening));
 const ratio=n=>difference(n)/Number(exact(opening));
 const points=opening>0n?samples.map(s=>({date:s.date,total:100*ratio(value(s)),breakBefore:s.breakBefore,evidenceKind:s.evidenceKind})):[];
 const peak=samples.reduce((high,s)=>{const n=value(s);return n>high?n:high;},opening);
 const issues=performanceIssues(model,first.date,last.date,samples);
 const flowsOpen=!model.performanceFlowTrackingSince||model.performanceFlowTrackingSince>first.date||
  issues.some(reason=>reason!=='Ungeprüfte oder unvollständige Stichtage');
 return {...result,raw:true,flowsOpen,change:difference(end),rate:points.length?ratio(end):null,points,
  drawdown:peak>0n?Number(exact(end-peak))/Number(exact(peak)):null,startDate:first.date};
}

export function externalBookingTotals(rows,flows){
 const ledger=new Map((flows||[]).map(f=>[f.id,f]));
 const sums={deposit:0,withdraw:0};
 for(const row of rows){
  if(!Object.hasOwn(sums,row.type)||row.transferMatch)continue;
  const flow=ledger.get(row.id)||ledger.get(row.journalEntryId);
  const raw=flow?.amountExactEUR??flow?.amountEUR;
  if(raw==null||raw===''||!Number.isFinite(Number(raw)))sums[row.type]=null;
  else if(sums[row.type]!==null)sums[row.type]+=Math.abs(Number(raw));
 }
 return sums;
}

// Calendar arithmetic uses ISO days so daylight-saving changes never shift a bar.
export function bookingActivity(rows,today){
 const day=86400000;
 const end=Date.parse(today);
 const monday=end-((new Date(end).getUTCDay()+6)%7)*day;
 const start=monday-21*day;
 const counts=Array(28).fill(0);
 const first=new Date(start).toISOString().slice(0,10);
 for(const row of rows){
  if(row.date<first||row.date>today)continue;
  const index=(Date.parse(row.date)-start)/day;
  if(Number.isInteger(index)&&index>=0&&index<counts.length)counts[index]++;
 }
 const weekdays=['Mo','Di','Mi','Do','Fr','Sa','So'];
 const daily=counts.slice(21).some(Boolean);
 const bins=(daily?weekdays:Array(4).fill('')).map((weekday,i)=>{
  const offset=daily?21+i:7*i;
  const date=new Date(start+offset*day).toISOString().slice(0,10);
  const shortDate=date.slice(8)+'.'+date.slice(5,7)+'.';
  const count=daily?counts[offset]:counts.slice(offset,offset+7).reduce((a,b)=>a+b,0);
  return {label:daily?weekday:shortDate,date,count};
 });
 return {daily,bins,total:bins.reduce((sum,bin)=>sum+bin.count,0)};
}

// Input is the full filtered history projection, before list pagination.
export function bookingTradeSummary(rows){
 const months=new Map(),totals={buy:0n,sell:0n},unknown={buy:0,sell:0};
 let count=0;
 for(const row of rows){
  if(row.removed||row.transferMatch||!Object.hasOwn(totals,row.type))continue;
  count++;
  const key=row.date.slice(0,7);
  const month=months.get(key)||{net:0n,unknown:0};
  if(row.tradeExactEUR==null){
   unknown[row.type]++;
   month.unknown++;
  }else{
   const amount=units(row.tradeExactEUR);
   totals[row.type]+=amount;
   month.net+=row.type==='buy'?amount:-amount;
  }
  months.set(key,month);
 }
 return {count,totals,unknown,months};
}
