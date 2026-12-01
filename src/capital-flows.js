import {performanceIssues,portfolioExternalFlows} from './performance.js';
import {units,exact} from './decimal.js';

/** Start at the first included day's closing value and add each later flow once. */
export function capitalReferenceSeries(model,samples){
 if(!Array.isArray(samples)||samples.length<2)return null;
 const days=[...samples].sort((a,b)=>a.date.localeCompare(b.date));
 const first=days[0],last=days.at(-1);
 if(performanceIssues(model,first.date,last.date,days).length)return null;
 const opening=units(first.totalEURExact??first.total);
 const flows=portfolioExternalFlows(model).filter(flow=>flow.date>first.date&&flow.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
 let cursor=0,cumulative=0n;
 return days.map(day=>{
  while(cursor<flows.length&&flows[cursor].date<=day.date)cumulative+=units(flows[cursor++].amountExactEUR);
  return {date:day.date,total:Number(exact(opening+cumulative)),netExternalFlow:Number(exact(cumulative))};
 });
}
