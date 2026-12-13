import {SCALE} from './decimal.js';
import {decodePchainUTXO} from './pchain-evidence.js';
import {decodePchainAddress} from './pchain-identity.js';
import {dedupeHistoryEvents,replayWalletHistory,reconcileWalletHistory} from './wallet-history-core.js';

// Mainnet CB58 IDs from the Builder Hub, stored as canonical raw hex.
const C_CHAIN='0427d4b22a2a78bcddd456742caf91b56badbff985ee19aef14573e7343fd652';
const P_CHAIN='0'.repeat(64);
const AVAX='21e67317cbc4be2aeb00677ad6462778a8f52274b9d605df2591b23027a87dff';
const MAX_UINT64=(1n<<64n)-1n;
const WEI_PER_NANO=SCALE/10n**9n;
const id=(value,length=64)=>typeof value==='string'&&value.length===length&&/^[0-9a-f]+$/.test(value);
const source=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9 .:_-]{0,179}$/.test(value);
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&
 Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const uint=(value,max=MAX_UINT64)=>typeof value==='string'&&value.length<=max.toString().length&&
 /^(0|[1-9]\d*)$/.test(value)&&BigInt(value)<=max;
const index=value=>Number.isInteger(value)&&!Object.is(value,-0)&&value>=0&&value<=0xffffffff;
const isChain=value=>value===C_CHAIN||value===P_CHAIN;
const reject=status=>({status,transfer:null,events:[]});
const key=parts=>JSON.stringify(parts);

// Keep one canonical fact per role, while retaining a differing candidate as a conflict.
// Provider labels and repeated observations cannot change the underlying facts.
function transactionFacts(observation){
 const {kind,networkID,chainId,counterpartyChainId,txid,blockHeight,blockHash,finality,wallet,fee}=observation;
 const facts={kind,networkID,chainId,counterpartyChainId,txid,blockHeight,blockHash,finality,
  wallet:{ownerId:wallet?.ownerId,assetId:wallet?.assetId,decimals:wallet?.decimals,amountBaseUnits:wallet?.amountBaseUnits},
  fee:{txid:fee?.txid,ownerId:fee?.ownerId,assetId:fee?.assetId,amountAtomic:fee?.amountAtomic}};
 if(kind==='export'){
  return {...facts,baseOutputCount:observation.baseOutputCount,utxoHex:observation.exportedUTXOs[0]};
 }
 const input=observation.importedInputs[0];
 return {...facts,importedInput:{transactionId:input?.transactionId,outputIndex:input?.outputIndex,
  assetId:input?.assetId,amountAtomic:input?.amountAtomic}};
}

function matchAnchor(leg,anchor){
 return anchor?.networkID==='1'&&anchor.chainId===leg.chainId&&anchor.finality==='finalized'&&source(anchor.source)&&
  uint(anchor.blockHeight)&&id(anchor.blockHash)&&timestamp(anchor.timestamp)&&
  anchor.blockHeight===leg.blockHeight&&anchor.blockHash===leg.blockHash;
}

function walletStatus(leg,owner,principal,scale){
 const {wallet,fee,kind}=leg;
 if(wallet?.ownerId!==owner||fee?.ownerId!==owner)return 'owner-mismatch';
 if(wallet?.assetId!==AVAX||fee?.assetId!==AVAX)return 'asset-mismatch';
 const native=BigInt(wallet.amountBaseUnits);
 if(native%scale!==0n)return 'precision-mismatch';
 const feeAtomic=BigInt(fee.amountAtomic);
 const expected=kind==='export'?principal+feeAtomic:principal-feeAtomic;
 return expected<=0n||native/scale!==expected?'wallet-effect-mismatch':null;
}

function legEvents(leg,anchor,principal,observedAt){
 const decimals=leg.wallet.decimals,scale=leg.chainId===C_CHAIN?WEI_PER_NANO:1n;
 const accountId=leg.wallet.ownerId;
 const common={network:'avalanche',chainId:leg.chainId,accountId,walletId:accountId,assetId:AVAX,
  txid:leg.txid,blockHeight:anchor.blockHeight,blockHash:anchor.blockHash,timestamp:anchor.timestamp,observedAt,
  decimals,status:'confirmed',finality:'finalized',coverage:'verified',qualityCode:'avax-atomic-pair'};
 const events=[{...common,source:leg.source,type:'internal_transfer',locator:{kind:'subindex',index:'0',subindex:'0'},
  quantityBaseUnits:(principal*scale*(leg.kind==='export'?-1n:1n)).toString()}];
 if(leg.fee.amountAtomic!=='0')events.push({...common,source:leg.fee.source,type:'fee',
  locator:{kind:'fee',index:'0',subindex:'0'},quantityBaseUnits:(-BigInt(leg.fee.amountAtomic)*scale).toString()});
 return events;
}

// Only reconcile the two isolated transaction blocks. File contents cannot
// prove independent provenance or completeness outside those blocks.
function balancesMatch(events,proof){
 const {streams,ending}=proof??{};
 if(![streams,ending].every(rows=>Array.isArray(rows)&&rows.length===2&&
    new Set(rows.map(row=>row?.chainId)).size===2))return false;
 for(const row of [...streams,...ending]){
  const leg=events.find(e=>e.chainId===row?.chainId);
  if(!leg||row.network!==leg.network||row.accountId!==leg.accountId||
     row.assetId!==leg.assetId||row.decimals!==leg.decimals)return false;
 }
 for(const stream of streams){
  const {blockHeight,blockHash}=events.find(e=>e.chainId===stream.chainId);
  const {opening,coverage}=stream;
  if(stream.throughBlock!==blockHeight||opening?.beforeBlock!==blockHeight||
     !source(opening.source)||!uint(opening.quantityBaseUnits,(1n<<256n)-1n)||
     coverage?.fromBlock!==blockHeight||coverage.toBlock!==blockHeight||
     coverage.tipHash!==blockHash||coverage.status!=='verified'||!source(coverage.source))return false;
 }
 if(ending.some(row=>!source(row.source)||!uint(row.quantityBaseUnits,(1n<<256n)-1n)))return false;
 try{
  const replay=replayWalletHistory({streams,events});
  return reconcileWalletHistory(replay,ending).every(row=>row.status==='verified');
 }catch{return false;}
}

/**
 * Qualify one Mainnet AVAX outpoint from separately normalized, complete candidate
 * observations. The caller must supply all competing facts and the two current
 * canonical accepted/executed block observations. See docs/KONSOLIDIERTE_ROADMAP.md.
 * No chain/provider queries, portfolio session, balance coverage or journal writes.
 */
export async function reconcileAvalancheAtomicTransfer({scope,observations,anchors,observedAt,balances}={}){
 if(scope?.networkID!=='1'||!id(scope.cOwnerId,40)||!timestamp(observedAt)||
    !Array.isArray(observations)||observations.length>64)return reject('invalid-evidence');
 let pOwnerId;
 try{pOwnerId=decodePchainAddress(scope.pAddress,{networkID:'1'}).ownerId;}
 catch{return reject('invalid-evidence');}
 const owners={[C_CHAIN]:scope.cOwnerId,[P_CHAIN]:pOwnerId};
 const byRole=new Map();
 for(const leg of observations){
  if(!['export','import'].includes(leg?.kind)||leg.networkID!=='1'||!isChain(leg.chainId)||
     !isChain(leg.counterpartyChainId)||leg.chainId===leg.counterpartyChainId||
     !id(leg.txid)||leg.finality!=='finalized'||!source(leg.source))return reject('invalid-evidence');
  if(!source(leg.fee?.source)||leg.fee.txid!==leg.txid||!uint(leg.fee.amountAtomic))return reject('unproven-fee');
  if(!id(leg.wallet?.ownerId,40)||!id(leg.fee.ownerId,40))return reject('owner-mismatch');
  if(!id(leg.wallet.assetId)||!id(leg.fee.assetId))return reject('asset-mismatch');
  const scale=leg.chainId===C_CHAIN?WEI_PER_NANO:1n;
  if(leg.wallet.decimals!==(leg.chainId===C_CHAIN?18:9)||!uint(leg.wallet.amountBaseUnits,MAX_UINT64*scale))return reject('precision-mismatch');
  if(!uint(leg.blockHeight)||!id(leg.blockHash))return reject('unmatched-anchor');
  if(leg.kind==='export'){
   if(!Array.isArray(leg.exportedUTXOs)||leg.exportedUTXOs.length!==1||!index(leg.baseOutputCount)||
      typeof leg.exportedUTXOs[0]!=='string'||leg.exportedUTXOs[0].length>514||
      !/^0x(?:[0-9a-f]{2})+$/.test(leg.exportedUTXOs[0]))return reject('invalid-export-output');
  }else{
   const input=leg.importedInputs?.[0];
   if(!Array.isArray(leg.importedInputs)||leg.importedInputs.length!==1||!id(input?.transactionId)||
      !index(input.outputIndex)||!id(input.assetId)||!uint(input.amountAtomic))return reject('invalid-import-input');
  }
  const facts=transactionFacts(leg),fact=key(facts),previous=byRole.get(leg.kind);
  if(previous&&fact!==previous.fact)return reject('conflicting-observations');
  const provenance=key([leg.source,leg.fee.source]);
  if(!previous||provenance<previous.provenance){
   byRole.set(leg.kind,{leg:{...facts,source:leg.source,fee:{...facts.fee,source:leg.fee.source}},fact,provenance});
  }
 }
 const outgoing=byRole.get('export')?.leg,incoming=byRole.get('import')?.leg;
 if(!outgoing||!incoming)return reject('missing-counterpart');
 if(outgoing.chainId!==incoming.counterpartyChainId||outgoing.counterpartyChainId!==incoming.chainId)return reject('direction-mismatch');
 const exportAnchor={...anchors?.[outgoing.chainId]},importAnchor={...anchors?.[incoming.chainId]};
 if(!matchAnchor(outgoing,exportAnchor)||!matchAnchor(incoming,importAnchor)||
    exportAnchor.timestamp>importAnchor.timestamp||importAnchor.timestamp>observedAt)return reject('unmatched-anchor');

 let utxo;
 try{utxo=await decodePchainUTXO(outgoing.utxoHex,{encoding:'hexnc'});}
 catch{return reject('invalid-export-output');}
 // P-Chain appends exported outputs after base outputs. C-Chain starts at zero.
 if(!index(outgoing.baseOutputCount)||(outgoing.chainId===C_CHAIN&&outgoing.baseOutputCount!==0)||
    utxo.transactionId!==outgoing.txid||utxo.outputIndex!==outgoing.baseOutputCount)return reject('invalid-export-output');
 const input=incoming.importedInput;
 if(!input||input.transactionId!==utxo.transactionId||input.outputIndex!==utxo.outputIndex)return reject('outpoint-mismatch');
 if(utxo.assetId!==AVAX||input.assetId!==utxo.assetId)return reject('asset-mismatch');
 if(input.amountAtomic!==utxo.amountAtomic)return reject('atomic-amount-mismatch');
 if(utxo.threshold!==1||utxo.ownerIds.length!==1||utxo.ownerIds[0]!==pOwnerId)return reject('owner-mismatch');
 if(utxo.stakeableLocktime!==null||BigInt(utxo.locktime)>BigInt(Math.floor(Date.parse(importAnchor.timestamp)/1000)))return reject('locked-output');

 const principal=BigInt(utxo.amountAtomic);
 for(const leg of [outgoing,incoming]){
  const scale=leg.chainId===C_CHAIN?WEI_PER_NANO:1n;
  const status=walletStatus(leg,owners[leg.chainId],principal,scale);
  if(status)return reject(status);
 }
 const {events}=dedupeHistoryEvents([
  ...legEvents(outgoing,exportAnchor,principal,observedAt),
  ...legEvents(incoming,importAnchor,principal,observedAt)
 ]);
 const {transactionId,outputIndex,assetId,amountAtomic}=utxo;
 const sourceChainId=outgoing.chainId,destinationChainId=incoming.chainId;
 if(balances!==undefined&&!balancesMatch(events,balances))return reject('balance-conflict');
 return {status:'matched',balancesMatched:balances!==undefined,transfer:{
  key:key(['avax-atomic-v1','1',sourceChainId,transactionId,outputIndex,assetId]),
  direction:sourceChainId===C_CHAIN?'C-to-P':'P-to-C',sourceChainId,destinationChainId,
  transactionId,outputIndex,assetId,amountAtomic,importTxid:incoming.txid,
  exportFeeAtomic:outgoing.fee.amountAtomic,importFeeAtomic:incoming.fee.amountAtomic
 },events};
}
