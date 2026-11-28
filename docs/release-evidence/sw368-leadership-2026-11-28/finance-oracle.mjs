import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.REVIEW_ROOT;
if(!root)throw new Error('Set REVIEW_ROOT to the reviewed SW368/SW370 checkout.');
const {periodGain}=await import(pathToFileURL(resolve(root,'src/tab-summaries.js')));
const snapshots=[{date:'2026-01-01',total:100,valuationStatus:'manual'},{date:'2026-01-06',total:155,valuationStatus:'manual'},{date:'2026-01-11',total:170,valuationStatus:'manual'}];
const base={snapshots,performanceFlowTrackingSince:'2026-01-01',bookings:[],journalEntries:[],externalCashFlows:[]};
let checks=0;
function near(a,b){assert.ok(Math.abs(a-b)<1e-12,`${a} != ${b}`);checks++;}
for(const flows of [[],[{date:'2026-01-06',amountEUR:50}],[{date:'2026-01-06',amountEUR:-20}],[{date:'2026-01-03',amountEUR:50},{date:'2026-01-08',amountEUR:-10}],[{date:'2026-01-01',amountEUR:900},{date:'2026-01-11',amountEUR:50}]]){
 const m={...base,externalCashFlows:flows.map((f,i)=>({...f,id:String(i)}))};const before=JSON.stringify(m);const got=periodGain(m,snapshots,'observed');
 // Independent day-based definition: weighted capital=sum(C_i * remaining_days / elapsed_days).
 for(const [i,s] of snapshots.entries()){
  const days=(Date.parse(s.date)-Date.parse(snapshots[0].date))/864e5;
  const applicable=flows.filter(f=>f.date>snapshots[0].date&&f.date<=s.date);
  const net=applicable.reduce((sum,f)=>sum+f.amountEUR,0);
  const weighted=applicable.reduce((sum,f)=>sum+f.amountEUR*((Date.parse(s.date)-Date.parse(f.date))/864e5)/days,0);
  const expected=i?(s.total-100-net)/(100+weighted):0;
  near(got.points[i].total,100*expected);
  if(i===snapshots.length-1){near(got.gain,s.total-100-net);near(got.rate,expected);}
 }
 assert.equal(JSON.stringify(m),before);checks++;
}
for(const missing of [null,undefined,'',false,NaN]){assert.equal(periodGain({...base,externalCashFlows:[{id:'missing',date:'2026-01-06',amountEUR:missing}]},snapshots,'observed').gain,null);checks++;}
for(const change of [{performanceFlowTrackingSince:null},{performanceFlowTrackingSince:'2026-01-02'},{bookings:[{id:'untracked',date:'2026-01-06',type:'deposit'}]},{journalEntries:[{date:'2026-01-06',status:'unresolved-clearing'}]},{bookings:[{date:'2026-01-06',type:'buy'}]},{bookings:[{date:'2026-01-06',type:'deliver_in'}]}]){assert.equal(periodGain({...base,...change},snapshots,'observed').gain,null);checks++;}
for(const basis of ['partial','model','reconstructed']){assert.equal(periodGain(base,snapshots,basis).rate,null);checks++;}
const zeroBase=[{date:'2026-01-01',total:0,valuationStatus:'manual'},{date:'2026-01-11',total:0,valuationStatus:'manual'}];assert.equal(periodGain({...base,snapshots:zeroBase},zeroBase,'observed').rate,null);checks++;
console.log(JSON.stringify({status:'PASS',checks,scope:'Independent day-weighted Modified Dietz oracle, endpoint flows, mixed signs, missing data, zero capital, input immutability'}));
