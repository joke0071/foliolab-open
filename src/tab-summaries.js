import {capitalReferenceSeries} from './capital-flows.js';
import {performanceIssues,modifiedDietz} from './performance.js';

// Use the observed capital ledger for both figures. Each percentage is the
// Modified Dietz return from the same opening day to that particular point.
export function periodGain(model,samples,basis){
 const unavailable=reason=>({points:[],gain:null,rate:null,reason});
 if(basis!=='observed')return unavailable('Für den Gewinn sind vollständig bewertete Stichtage nötig.');
 if(samples.length<2)return unavailable('Für den Gewinn fehlen zwei vergleichbare Stichtage.');
 const first=samples[0],last=samples.at(-1);
 const issue=performanceIssues(model,first.date,last.date)[0];
 if(issue)return unavailable(issue+'.');
 const reference=capitalReferenceSeries(model,samples);
 if(!reference)return unavailable('Startwert oder Nachweis externer Geldflüsse fehlt.');
 const start=Number(first.totalEURExact??first.total),openingDay=Date.parse(first.date);
 const flows=model.externalCashFlows.filter(f=>f.date>first.date&&f.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
 let cursor=0,weightedTime=0,rate=null,gain=0;
 const points=[];
 for(const [i,sample] of samples.entries()){
  const end=Number(sample.totalEURExact??sample.total),duration=Date.parse(sample.date)-openingDay;
  while(cursor<flows.length&&flows[cursor].date<=sample.date){
   const flow=flows[cursor++];
   weightedTime+=Number(flow.amountExactEUR??flow.amountEUR)*(Date.parse(flow.date)-openingDay);
  }
  const net=reference[i].netExternalFlow;
  gain=end-reference[i].total;
  rate=i===0?(start>0?0:null):modifiedDietz({start,end,netFlowEUR:net,weightedFlowEUR:net-weightedTime/duration});
  if(rate!==null)points.push({date:sample.date,total:100*rate,breakBefore:sample.breakBefore||points.length!==i});
 }
 return {gain,rate,points,reason:rate===null?'Keine positive Kapitalbasis für die Prozentangabe.':''};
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
