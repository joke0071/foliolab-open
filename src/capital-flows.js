import {verifiedClose,performanceIssues,portfolioExternalFlows} from './performance.js';
import {units,exact} from './decimal.js';

/** Start at the first included day's closing value and add each later flow once. */
export function capitalReferenceSeries(model,samples){
 if(!Array.isArray(samples)||samples.length<2)return null;
 const days=[...samples].sort((a,b)=>a.date.localeCompare(b.date));
 const first=days[0],last=days.at(-1);
 if(performanceIssues(model,first.date,last.date,days.filter(d=>d===first||d===last||verifiedClose(d))).length)return null;
 const opening=units(first.totalEURExact??first.total);
 const flows=portfolioExternalFlows(model).filter(flow=>flow.date>first.date&&flow.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
 const daily=new Map();
 for(const flow of flows)daily.set(flow.date,(daily.get(flow.date)??0n)+units(flow.amountExactEUR));
 let cumulative=0n;
 const dates=new Set([...days.map(d=>d.date),...daily.keys()]);
 return [...dates].sort().map(date=>{
  cumulative+=daily.get(date)??0n;
  return {date,total:Number(exact(opening+cumulative)),netExternalFlow:Number(exact(cumulative)),capitalStep:daily.has(date)};
 });
}
