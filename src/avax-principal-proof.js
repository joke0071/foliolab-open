import {decodePchainAddress} from './pchain-identity.js';
// A P-chain return never credits the C-chain wallet used to open the file.
import {atomicDecimal,exact,units} from './decimal.js';
import {sourceDigest} from './import-identity.js';
import {FX_UNKNOWN} from './fx-state.js';

export const AVAX_RETURN='avax-p-principal-v1';
export const fundingNote=({txid,pAddress,cOwnerId})=>'AVAX-P '+txid+' '+pAddress+' '+cOwnerId;
export const avaxDate=time=>new Date(Number(time)*1000).toISOString().slice(0,10);
// Backup encoders may reorder object keys. Output and FIFO array order is significant.
export const avaxDigest=proof=>sourceDigest(JSON.stringify(proof,(_,value)=>
 value&&typeof value==='object'&&!Array.isArray(value)?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value));
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)&&s!=='0'.repeat(64);
const positive=s=>typeof s==='string'&&/^[1-9]\d{0,19}$/.test(s)&&BigInt(s)<2n**64n;

// Only the final FIFO purchase may straddle the two P-chain positions.
export function avaxPurchaseQuantity(lot,residual){
 return residual?.origin===lot.origin?exact(units(lot.quantityExact)+units(residual.quantityExact)):lot.quantityExact;
}

export function validateAvaxEntry(entry,validLots){
 const p=entry.avaxPrincipal,[out,into]=entry.postings;
 const fail=()=>{throw Error('AVAX-Rückgabe: Journal oder Auszahlungsbeleg widersprüchlich.');};
 if(p&&Object.hasOwn(p,'residual')){
  const r=p.residual,last=Array.isArray(p.lots)&&p.lots.at(-1);
  if(!validLots([r])||r.origin!==last?.origin||r.date!==last.date||
     units(r.quantityExact)%1000000000n||units(last.quantityExact)%1000000000n)fail();
 }
 if(!p||Object.keys(p).filter(key=>key!=='residual').sort().join(',')!=='cOwnerId,feeAtomic,fundingId,lots,outputs,pAddress,returnHash,returnHeight,returnTime,stakeHash,stakeHeight,stakeTime,txid'||
    entry.type!=='transfer'||entry.status!==AVAX_RETURN||entry.source!==AVAX_RETURN||
    entry.sonicPrincipal!==undefined||entry.nativeCurrency!==undefined||entry.cashPositionId!==null||
    !hash(p.txid)||entry.id!=='avax-p:'+p.txid||!hash(p.stakeHash)||!hash(p.returnHash)||
    !positive(p.stakeTime)||!positive(p.returnTime)||!positive(p.stakeHeight)||!positive(p.returnHeight)||
    BigInt(p.stakeHeight)>=BigInt(p.returnHeight)||BigInt(p.stakeTime)>=BigInt(p.returnTime)||
    avaxDate(p.returnTime)!==entry.date||p.feeAtomic!=='0'||!validLots(p.lots)||typeof p.fundingId!=='string'||!p.fundingId||
    typeof p.cOwnerId!=='string'||p.cOwnerId==='0'.repeat(40)||!/^[a-f0-9]{40}$/.test(p.cOwnerId)||
    !Array.isArray(p.outputs)||!p.outputs.length||p.outputs.length>1024||
    p.outputs.some(output=>!output||Object.keys(output).sort().join(',')!=='amountAtomic,outputIndex')||
    p.outputs.some(({outputIndex:i,amountAtomic:q},k)=>
      !Number.isSafeInteger(i)||i<0||i>0xffffffff||i!==p.outputs[0].outputIndex+k||!positive(q))||
    entry.evidenceIds?.length!==4||[p.txid,p.stakeHash,p.returnHash,avaxDigest(p)].some((v,i)=>entry.evidenceIds[i]!==v))fail();
 decodePchainAddress(p.pAddress,{networkID:'1'});
 const quantity=atomicDecimal(p.outputs.reduce((n,o)=>n+BigInt(o.amountAtomic),0n),9);
 if(entry.postings.length!==2||!out.id||!into.id||out.id===into.id||!out.accountId||out.accountId!==into.accountId||
    !out.positionId||!into.positionId||out.positionId===into.positionId||out.role!=='transfer-out'||into.role!=='transfer-in'||
    out.quantityDeltaExact!=='-'+quantity||into.quantityDeltaExact!==quantity||
    entry.postings.some(x=>x.amountBookEURExact!==FX_UNKNOWN||x.uncovered))fail();
 return entry;
}
