import {cases} from './catalog.mjs';
import {open,fingerprint} from './status.mjs';

const mode=process.argv[2]??'all';
if(!['all','open','green','guards'].includes(mode))throw Error('Usage: node tests/imp03c/run.mjs [all|open|green|guards]');
const counts={PASS:0,OPEN:0,XPASS:0,NEW:0,CHANGED:0};
for(const item of cases.values()){
 const {name,file,check}=item;
 const known=open.get(name);
 if(mode==='open'&&!known||mode==='green'&&known)continue;
 if(mode==='guards'&&!['guards.mjs','csv-chain.mjs'].includes(file))continue;
 let status=known?'XPASS':'PASS',failure;
 try{await check()}catch(error){
  const signature=fingerprint(error);
  status=!known?'NEW':signature&&known===signature?'OPEN':'CHANGED';
  failure={signature,expectedSignature:known,code:error.code,operator:error.operator,
   actual:error.actual instanceof Error?error.actual.stack:error.actual,expected:error.expected,stack:error.stack};
 }
 counts[status]++;
 console.log(JSON.stringify({name,file,status,failure}));
}
console.log(JSON.stringify({mode,counts}));
if(!Object.values(counts).some(Boolean))throw Error('Empty test selection');
process.exitCode=counts.NEW||counts.CHANGED||counts.XPASS?2:counts.OPEN?1:0;
