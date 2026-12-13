import {decodePchainUTXO} from './pchain-evidence.js';
import {decodePchainAddress,pchainUTXOIdentity} from './pchain-identity.js';

// Local projections only. Chain inclusion and signature validity remain external.
const P='0'.repeat(64),AVAX='21e67317cbc4be2aeb00677ad6462778a8f52274b9d605df2591b23027a87dff';
const native={networkID:'1',sourceChainId:P,destinationChainId:P};
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const max=(1n<<64n)-1n;
const check=(ok,reason='stake')=>{if(!ok)throw Error(reason);};
const uint=s=>typeof s==='string'&&/^(0|[1-9]\d{0,19})$/.test(s)&&BigInt(s)<=max;
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)&&s!==P;
const anchor=a=>a?.networkID==='1'&&a.chainId===P&&a.finality==='finalized'&&hash(a.blockHash)&&
 uint(a.blockHeight)&&uint(a.timestamp)&&BigInt(a.timestamp)>0n;

// https://build.avax.network/docs/rpcs/p-chain/txn-format
// Codec 0, mainnet AddDelegatorTx (historical) or AddPermissionlessDelegatorTx, plain SECP256K1 1-of-1 outputs.
export async function decodeStake({signedHex,txid},owner){
 check(hash(txid)&&typeof signedHex==='string'&&signedHex.length<=131074&&/^0x(?:[a-f0-9]{2})+$/.test(signedHex));
 const bytes=Uint8Array.from(signedHex.slice(2).match(/../g),s=>parseInt(s,16));
 check(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))===txid);
 const view=new DataView(bytes.buffer);
 let offset=0;
 const take=n=>{check(offset+n<=bytes.length);const i=offset;offset+=n;return i;};
 const id=n=>{const i=take(n);return hex(bytes.subarray(i,i+n));};
 const u32=()=>view.getUint32(take(4)),u64=()=>view.getBigUint64(take(8));
 const oneOwner=()=>{check(u64()===0n&&u32()===1&&u32()===1);return id(20);};
 const output=()=>{
  check(id(32)===AVAX&&u32()===7);
  const amount=u64();check(amount>0n);
  return {amount,owner:oneOwner()};
 };
 check(view.getUint16(take(2))===0);
 const type=u32();
 check((type===14||type===26)&&u32()===1&&id(32)===P);
 const baseCount=u32();
 let spent=0n,inputs=0n;
 for(let i=0;i<baseCount;i++)spent+=output().amount;
 const inputCount=u32(),seen=new Set();
 for(let i=0;i<inputCount;i++){
  const key=id(36);
  check(!seen.has(key)&&id(32)===AVAX&&u32()===5);
  seen.add(key);
  const value=u64();check(value>0n&&u32()===1);u32();inputs+=value;
 }
 const memo=u32();check(memo<=256);take(memo);
 const node=id(20),start=u64(),end=u64(),weight=u64();
 check(node!=='0'.repeat(40)&&end>start&&(type===14?start>0n:id(32)===P)&&inputs<=max&&inputs>=spent+weight);
 const count=u32(),lots=[];
 let total=0n;
 for(let i=0;i<count;i++){
  const lot=output();
  check(lot.owner===owner);
  lots.push(lot.amount);total+=lot.amount;
 }
 check(count>0&&total===weight&&u32()===11);
 const rewardOwner=oneOwner();
 check(inputCount>0&&u32()===inputCount);
 for(let i=0;i<inputCount;i++){check(u32()===9&&u32()===1);take(65);}
 check(offset===bytes.length);
 return {baseCount,lots,end,weight,rewardOwner};
}

async function observed(raw,txid,owner){
 const u=await decodePchainUTXO(raw,{encoding:'hexnc'});
 check(u.transactionId===txid&&u.assetId===AVAX&&u.threshold===1&&u.ownerIds.length===1&&
  u.ownerIds[0]===owner&&u.locktime==='0'&&u.stakeableLocktime===null,'outputs');
 return {...pchainUTXOIdentity(u,native),amountAtomic:u.amountAtomic};
}

// AvalancheGo proposal_tx_executor.go, rewardDelegatorTx and unstakeUTXOs.
// The original transaction's regular outputs precede all returned stake outputs.
// The optional reward observation is separate and never increases principal.
export async function previewDelegation({scope,stake,snapshot,reward}){
 let reason='stake';
 try{
  const current=stake?.method==='platform.getTxStatus';
  check(scope.networkID==='1'&&(current?
   stake.networkID==='1'&&stake.chainId===P&&stake.status==='Committed'&&
   !('timestamp' in stake||'blockHash' in stake||'blockHeight' in stake):anchor(stake)));
  const owner=decodePchainAddress(scope.pAddress,{networkID:'1'}).ownerId;
  const {baseCount,lots,end,weight,rewardOwner}=await decodeStake(stake,owner);
  const {txid}=stake;
  reason='outputs';
  check(anchor(snapshot)&&snapshot.sourceChainId===P&&(current?
   snapshot.method==='platform.getUTXOs'&&snapshot.blockHeight===snapshot.heightAfter:
   snapshot.blockHash!==stake.blockHash&&BigInt(snapshot.blockHeight)>BigInt(stake.blockHeight)&&BigInt(stake.timestamp)<end)&&
   BigInt(snapshot.timestamp)>=end&&Array.isArray(snapshot.utxos)&&snapshot.utxos.length===lots.length,reason);
  const outputs=[];
  for(const raw of snapshot.utxos)outputs.push(await observed(raw,txid,owner));
  outputs.sort((a,b)=>a.outputIndex-b.outputIndex);
  check(outputs.every((o,i)=>o.outputIndex===baseCount+i&&BigInt(o.amountAtomic)===lots[i]),reason);
  reason='reward';
  let rewardOutput=null;
  if(reward!==undefined){
   check(reward?.method==='platform.getRewardUTXOs'&&reward.networkID==='1'&&reward.chainId===P&&
    reward.txid===txid&&Array.isArray(reward.utxos)&&reward.utxos.length===1&&rewardOwner===owner,reason);
   rewardOutput=await observed(reward.utxos[0],txid,rewardOwner);
   check(rewardOutput.outputIndex===baseCount+lots.length,reason);
  }
  return {status:'matched',kind:'avalanche',pAddress:scope.pAddress,delegation:{
   current,txid,outputs,principalAtomic:String(weight),reward:rewardOutput,blockHeight:snapshot.blockHeight}};
 }catch{
  return {status:'open',detail:{
   stake:'Originale P-Chain-Delegation, Transaktions-ID oder Einzelinhaber nicht eindeutig belegt.',
   outputs:'Kapitalrückgabe offen. Finale native Ausgänge fehlen oder widersprechen den Stake-Ausgängen.',
   reward:'Reward-Beleg fehlt oder ist nicht eindeutig getrennt. Keine Gesamtsumme gebildet.'
  }[reason]};
 }
}
