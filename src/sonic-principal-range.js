// Offline projections of two archive reads. The user must authenticate their
// provenance independently. Equal balances or a claimed empty log page never suffice.
const hash=s=>typeof s==='string'&&/^0x[a-f0-9]{64}$/.test(s);
const hex=s=>typeof s==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/.test(s);
const fields=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).sort().join(',')===keys;

export function sameSonicCheckpoint(a,b){
 return Boolean(a&&b&&['hash','height','time','stake','free'].every(key=>a[key]===b[key]));
}

// Check the complete transaction index, not just receipts selected by an event filter.
// Intentionally limited to nonempty, log-free blocks with external gas payers.
export function connectsSonicPayments(previous,chain,claimed){
 const {start,range,owner,validatorId}=chain;
 if(range===undefined)return sameSonicCheckpoint(previous,start);
 if(!fields(range,'archive,blocks')||!Array.isArray(range.blocks)||!Array.isArray(range.archive)||
    !range.blocks.length||range.blocks.length!==range.archive.length||
    BigInt(start.height)-BigInt(previous.height)!==BigInt(range.blocks.length)||
    start.stake!==previous.stake||start.free!==previous.free)return false;
 const hashes=new Set([previous.hash,chain.end.hash,chain.funded]),transactions=new Set();
 let parent=previous.hash,time=BigInt(previous.time);
 for(const [i,b] of range.blocks.entries()){
  const a=range.archive[i];
  if(!fields(b,'gasUsed,hash,number,parentHash,timestamp,transactions')||
     !hash(b.hash)||hashes.has(b.hash)||b.parentHash!==parent||!hex(b.number)||
     BigInt(b.number)!==BigInt(previous.height)+BigInt(i+1)||!hex(b.timestamp)||BigInt(b.timestamp)<time||
     !hex(b.gasUsed)||!Array.isArray(b.transactions)||!b.transactions.length||
     !fields(a,'blockHash,delegatorBalance,owner,receipts,stakeAtValidator,validatorId')||
     a.blockHash!==b.hash||a.owner!==owner||a.validatorId!==validatorId||
     !hash(a.stakeAtValidator)||BigInt(a.stakeAtValidator)!==BigInt(previous.stake)||
     !hex(a.delegatorBalance)||BigInt(a.delegatorBalance)!==BigInt(previous.free)||
     !Array.isArray(a.receipts)||a.receipts.length!==b.transactions.length)return false;
  let gas=0n;
  for(const [index,tx] of b.transactions.entries()){
   const r=a.receipts[index];
   if(!hash(tx)||transactions.has(tx)||claimed.has(tx.slice(2))||
      !fields(r,'blockHash,blockNumber,effectiveGasPrice,from,gasUsed,logs,status,transactionHash,transactionIndex')||
      r.blockHash!==b.hash||r.blockNumber!==b.number||r.transactionHash!==tx||
      r.transactionIndex!=='0x'+index.toString(16)||!['0x0','0x1'].includes(r.status)||
      typeof r.from!=='string'||!/^0x[a-f0-9]{40}$/.test(r.from)||/^0x0+$/.test(r.from)||r.from===owner||
      !hex(r.gasUsed)||!BigInt(r.gasUsed)||!hex(r.effectiveGasPrice)||!Array.isArray(r.logs)||r.logs.length)return false;
   transactions.add(tx);
   gas+=BigInt(r.gasUsed);
  }
  if(gas!==BigInt(b.gasUsed))return false;
  hashes.add(b.hash);
  parent=b.hash;
  time=BigInt(b.timestamp);
 }
 return parent===start.hash&&time===BigInt(start.time);
}


// Preserve array order but ignore JSON property order when a user exports again.
export function sameSonicRange(saved,input){
 if(saved===input)return true;
 if(!saved||!input||typeof saved!=='object'||typeof input!=='object'||
    Array.isArray(saved)!==Array.isArray(input))return false;
 const keys=Object.keys(saved);
 return keys.length===Object.keys(input).length&&keys.every(key=>
  Object.hasOwn(input,key)&&sameSonicRange(saved[key],input[key]));
}
