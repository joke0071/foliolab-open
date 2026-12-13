import {createHash} from 'node:crypto';
import {atomicCase,P,P_OWNER,AVAX} from './card25-avalanche-atomic-fixture.mjs';

// Synthetic codec-0 vectors. Signature bytes are placeholders, never broadcast.
const u32=n=>n.toString(16).padStart(8,'0'),u64=n=>n.toString(16).padStart(16,'0');
const owners=u64(0)+u32(1)+u32(1)+P_OWNER;
const output=n=>AVAX+u32(7)+u64(n)+owners;

export function delegationCase(legacy=false){
 const a=30000000001n,b=legacy?40000000002n:9007199254740993n;
 const base=u32(1)+P+u32(1)+output(100n)+u32(1)+'19'.repeat(32)+u32(0)+AVAX+u32(5)+
  u64(a+b+1000100n)+u32(1)+u32(0)+u32(0);
 const signed='0000'+u32(legacy?14:26)+base+'12'.repeat(20)+u64(legacy?1650000000:0)+u64(legacy?1652000000:1800000000)+u64(a+b)+
  (legacy?'':P)+u32(2)+output(a)+output(b)+u32(11)+owners+u32(1)+u32(9)+u32(1)+'01'.repeat(64)+'00';
 const txid=createHash('sha256').update(Buffer.from(signed,'hex')).digest('hex');
 const utxo=(index,n)=>'0x0000'+txid+u32(index)+output(n);
 const anchor={networkID:'1',chainId:P,finality:'finalized'};
 return {kind:'p-delegation',scope:atomicCase().scope,
  stake:{...anchor,blockHeight:'100',blockHash:'45'.repeat(32),timestamp:legacy?'1649999000':'1798000000',txid,signedHex:'0x'+signed},
  snapshot:{...anchor,blockHeight:'100100',blockHash:'55'.repeat(32),timestamp:legacy?'1652000001':'1800000001',
   sourceChainId:P,utxos:[utxo(2,b),utxo(1,a)]},
  reward:{method:'platform.getRewardUTXOs',networkID:'1',chainId:P,txid,utxos:[utxo(3,17n)]}};
}
