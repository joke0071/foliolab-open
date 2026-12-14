/** Ethereum mainnet only. Public read-only facts, no portfolio/storage changes. */
import {PUBLIC_EVM_NETWORKS,walletBalanceExact} from './market.js';
import {ETH_RPC,ETH_LST_CONTRACTS} from './ethereum-fallback.js';
import {validateAddress} from './blockchain-adapters.js';
import {sourceDigest} from './import-identity.js';
import {ETH_WITHDRAWAL_SOURCE,validateHistoryEvent,dedupeHistoryEvents,replayWalletHistory,reconcileWalletHistory} from './wallet-history-core.js';
const TRANSFER='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const addr=v=>validateAddress('1',v).toLowerCase();
const hash=v=>{if(typeof v!=='string'||!/^0x[0-9a-f]{64}$/i.test(v))throw Error('invalid-hash');return v.toLowerCase();};
const raw=v=>{if(typeof v!=='string'||!/^(0|[1-9]\d{0,99})$/.test(v))throw Error('invalid-raw');return BigInt(v);};
const hex=v=>{if(typeof v!=='string'||!/^0x[0-9a-f]{1,64}$/i.test(v))throw Error('invalid-hex');return BigInt(v);};
const index=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error('invalid-index');return String(v);};
const identity=(accountId,token)=>({network:'ethereum',chainId:'1',accountId,assetId:token?token.contract:'ethereum',contract:token?.contract??null,mint:null,decimals:token?.decimals??18});
const time=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v))throw Error('invalid-time');return new Date(v).toISOString();};
const abort=s=>{if(s?.aborted){const e=Error('aborted');e.name='AbortError';throw e;}};
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const checkpointPageLimit=1000;
const digestFormat=/^[a-f0-9]{64}$/;
function checkCheckpoint(checkpoint,scope,jobCount){
 if(checkpoint?.schema!==1||checkpoint.scope!==scope)throw Error('cursor-scope-mismatch');
 const {tip,pages}=checkpoint;
 if(!tip||!Array.isArray(pages)||pages.length!==jobCount||
    !pages.every(job=>Array.isArray(job)&&job.length<=checkpointPageLimit&&job.every(d=>typeof d==='string'&&digestFormat.test(d))))
  throw Error('invalid-cursor');
 const length=pages.reduce((total,job)=>total+job.length,0);
 if(!length||length>checkpointPageLimit)throw Error('invalid-cursor');
 hash(tip.hash);hex(tip.number);
}
const cursorFields=Object.freeze({
 transactions:['block_number','index','items_count','fee','value','inserted_at','hash'],
 'token-transfers':['block_number','index','items_count','log_index','batch_log_index','batch_block_hash','batch_transaction_hash','index_in_batch'],
 'internal-transactions':['block_number','index','items_count','transaction_index','include_zero_value']
});
/** Exact endpoint cursor values, never an arbitrary query map or URL. */
export function validateEthereumCursor(cursor,kind){
 if(cursor===null)return null;
 const allowed=cursorFields[kind],numeric=v=>Number.isSafeInteger(v)&&v>=0||typeof v==='string'&&/^\d{1,100}$/.test(v);
 if(!allowed||!cursor||typeof cursor!=='object'||Array.isArray(cursor)||!Object.keys(cursor).length||Object.keys(cursor).length>12)throw Error('provider-cursor-format-changed');
 for(const [key,value]of Object.entries(cursor)){
  if(!allowed.includes(key))throw Error('provider-cursor-format-changed');
  const nullable=kind==='transactions'&&['fee','value','block_number','index'].includes(key)||kind==='token-transfers'&&key.startsWith('batch_')||key==='index_in_batch';
  if(value===null&&nullable)continue;
  let valid;
  // Blockscout echoes the default scope. A cursor cannot change that scope.
  if(key==='include_zero_value')valid=value===true;
  else if(key==='hash'||key.endsWith('_hash'))valid=typeof value==='string'&&/^0x[0-9a-f]{64}$/i.test(value);
  else if(key==='inserted_at')valid=typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value)&&Number.isFinite(Date.parse(value));
  else if(['fee','value'].includes(key))valid=numeric(value)||typeof value==='string'&&/^\d{1,80}\.\d{1,18}$/.test(value);
  else valid=numeric(value);
  if(!valid)throw Error('provider-cursor-format-changed');
 }
 if(!Object.entries(cursor).some(([k,v])=>v!==null&&['block_number','index','hash','batch_block_hash','batch_transaction_hash','batch_log_index','index_in_batch'].includes(k)))throw Error('provider-cursor-format-changed');
 return cursor;
}
export const ethereumHistoryRestartRequired=code=>!['page-limit','aborted','timeout','network','http-429','http-500','http-502','http-503','http-504','rate-limit-wait-required'].includes(code);
/** Receipt-backed normalization; raw provider payloads are never journal entries. */
export function ethereumHistoryEvents({wallets,tokens=[],transactions=[],transfers=[],internals=[],evidence={},source=PUBLIC_EVM_NETWORKS[1].host,observedAt=new Date().toISOString()}){
 const owners=new Map(),aliases=[];
 for(const w of [...wallets].sort((a,b)=>a.accountId.localeCompare(b.accountId))){const a=addr(w.address);if(owners.has(a)){aliases.push({address:a,accountId:w.accountId,canonicalAccountId:owners.get(a)});}else owners.set(a,w.accountId);}
 const issues=new Set(),events=[],registry=new Map(tokens.map(t=>[addr(t.contract),t]));
 const facts=new Map();
 for(const tx of transactions){const id=hash(tx.hash);if(facts.has(id)&&canonical(facts.get(id))!==canonical(tx))issues.add('conflicting-transaction');else facts.set(id,tx);}
 const provenance=id=>{
  const p=evidence[id];if(!p?.receipt||!p?.transaction||!p?.block)throw Error('missing-provenance');
  const r=p.receipt,t=p.transaction,b=p.block;
  if(hash(r.transactionHash)!==id||hash(t.hash)!==id||hash(r.blockHash)!==hash(b.hash)||hash(t.blockHash)!==hash(b.hash)||hex(r.blockNumber)!==hex(b.number)||hex(t.blockNumber)!==hex(b.number))throw Error('reorg');
  if(!['0x0','0x1'].includes(r.status)||!Array.isArray(r.logs))throw Error('receipt-incomplete');
  const successful=r.status==='0x1';
  return {p,successful,base:{txid:id,blockHeight:hex(b.number).toString(),blockHash:hash(b.hash),timestamp:new Date(Number(hex(b.timestamp))*1000).toISOString(),txIndex:hex(r.transactionIndex).toString(),source,observedAt,status:successful?'confirmed':'failed',finality:'confirmed',coverage:'verified',qualityCode:'receipt-backed'}};
 };
 const legs=(base,from,to,quantity,locator,token)=>{
  const a=from?addr(from):null,b=to?addr(to):null;
  // Distinct self-transfer legs preserve both effects while remaining net zero.
  if(owners.has(a))events.push(validateHistoryEvent({...base,...identity(owners.get(a),token),walletId:owners.get(a),type:owners.has(b)?'internal_transfer':'outgoing',quantityBaseUnits:(-quantity).toString(),locator:{...locator,subindex:'0'}}));
  if(owners.has(b))events.push(validateHistoryEvent({...base,...identity(owners.get(b),token),walletId:owners.get(b),type:owners.has(a)?'internal_transfer':'incoming',quantityBaseUnits:quantity.toString(),locator:{...locator,subindex:'1'}}));
 };
 for(const [id,tx] of facts){
  try{
   const {p,successful,base}=provenance(id),t=p.transaction,r=p.receipt;
   if(addr(tx.from.hash)!==addr(t.from)||(tx.to?.hash?addr(tx.to.hash):null)!==(t.to?addr(t.to):null)||raw(tx.value)!==hex(t.value)||index(tx.block_number)!==base.blockHeight)throw Error('transaction-conflict');
   const payer=owners.get(addr(t.from));
   if(payer){
    if(t.type==='0x3'&&(r.blobGasUsed==null||r.blobGasPrice==null))throw Error('missing-blob-fee');
    const fee=hex(r.gasUsed)*hex(r.effectiveGasPrice??t.gasPrice)+(r.blobGasUsed!=null?hex(r.blobGasUsed)*hex(r.blobGasPrice):0n);
    if(tx.fee?.type!=='actual'||raw(tx.fee.value)!==fee)throw Error('fee-conflict');
    events.push(validateHistoryEvent({...base,...identity(payer),walletId:payer,type:'fee',quantityBaseUnits:(-fee).toString(),locator:{kind:'fee',index:'0',subindex:'0'}}));
   }
   if(successful){
    const plainToken=tx.to?.hash&&registry.get(addr(tx.to.hash))?.balanceModel==='transfer'&&['0xa9059cbb','0x23b872dd'].includes(t.input?.slice(0,10));
    if((t.input!=='0x'||tx.to?.is_contract===true)&&!plainToken||tx.from?.is_contract===true)issues.add('contract-effects-partial');
    if(hex(t.value)>0n)legs(base,t.from,t.to??r.contractAddress,hex(t.value),{kind:'subindex',index:'0'});
   }
  }catch(e){issues.add(e.message);}
 }
 // Embedded transaction transfers and the paginated transfers use the same log IDs.
 for(const transfer of [...transfers,...transactions.flatMap(t=>t.token_transfers??[])]){
  try{
   const id=hash(transfer.transaction_hash),{p,successful,base}=provenance(id);
   if(!successful){issues.add('failed-transfer-suppressed');continue;}
   const contract=addr(transfer.token?.address_hash),token=registry.get(contract);
   if(!token){issues.add('unknown-contract');continue;}
   if(transfer.token.type!=='ERC-20'||(transfer.token_type&&transfer.token_type!=='ERC-20'))throw Error('unsupported-token-type');
   if(String(token.decimals)!==String(transfer.token.decimals)||String(token.decimals)!==String(transfer.total?.decimals))throw Error('decimals-conflict');
   if(token.balanceModel!=='transfer'||ETH_LST_CONTRACTS.some(t=>t.contract===contract))issues.add('unsupported-token-model');
   const logIndex=index(transfer.log_index),log=p.receipt.logs.find(l=>hex(l.logIndex).toString()===logIndex);
   if(!log||log.removed!==false||hash(log.blockHash)!==base.blockHash||hash(log.transactionHash)!==id||addr(log.address)!==contract||log.topics?.length!==3||log.topics[0].toLowerCase()!==TRANSFER)throw Error('log-provenance-conflict');
   if(!/^0x[0-9a-f]{64}$/i.test(log.data)||log.topics.slice(1).some(t=>!/^0x0{24}[0-9a-f]{40}$/i.test(t)))throw Error('invalid-log-encoding');
   const from=addr('0x'+log.topics[1].slice(-40)),to=addr('0x'+log.topics[2].slice(-40));
   if(from!==addr(transfer.from.hash)||to!==addr(transfer.to.hash)||hex(log.data)!==raw(transfer.total.value)||hash(transfer.block_hash)!==base.blockHash)throw Error('log-value-conflict');
   legs(base,from,to,raw(transfer.total.value),{kind:'log',index:logIndex},token);
  }catch(e){issues.add(e.message);}
 }
 // One Blockscout execution may appear on several pages or for both
 // endpoints. Check identity before suppressing failures or creating legs.
 const traces=new Map();
 for(const internal of internals){
  let key;
  try{
   key=hash(internal.transaction_hash)+':'+index(internal.index);
   const fact=canonical([internal.type,internal.success,Boolean(internal.error),internal.value,
    internal.from?.hash?.toLowerCase(),internal.to?.hash?.toLowerCase(),internal.created_contract?.hash?.toLowerCase(),
    internal.block_number,time(internal.timestamp)]);
   if(traces.has(key)&&traces.get(key).fact!==fact){
    issues.add('trace-conflict');
    traces.set(key,{fact:null});
   }else traces.set(key,{fact,internal});
  }catch{
   if(key){
    if(traces.has(key))issues.add('trace-conflict');
    traces.set(key,{fact:null});
   }
   issues.add('internal-provenance-missing');
  }
 }
 for(const {internal} of traces.values()){
  if(!internal)continue;
  try{
   const id=hash(internal.transaction_hash),{p,successful,base}=provenance(id);
   if(!successful||internal.success===false||internal.error){if(!successful&&internal.success)issues.add('failed-internal-suppressed');continue;}
   if(internal.success!==true||index(internal.block_number)!==base.blockHeight||time(internal.timestamp)!==base.timestamp)throw Error('internal-provenance-missing');
   const n=index(internal.index),value=raw(internal.value),to=internal.to?.hash??internal.created_contract?.hash;
   // Trace root is the transaction value already represented above, not another transfer.
   if(n==='0'){if(addr(internal.from.hash)!==addr(p.transaction.from)||(to?addr(to):null)!==(p.transaction.to?addr(p.transaction.to):p.receipt.contractAddress?addr(p.receipt.contractAddress):null)||value!==hex(p.transaction.value))throw Error('ambiguous-root-trace');continue;}
   if(!['call','create','create2','selfdestruct'].includes(internal.type))throw Error('unsupported-trace');
   if(value>0n)legs(base,internal.from.hash,to,value,{kind:'instruction',index:n});
  }catch(e){issues.add(e.message);}
 }
 const result=dedupeHistoryEvents(events);if(result.conflicts.length)issues.add('event-conflict');
 return {...result,issues:[...issues].sort(),aliases,accounts:[...new Set(owners.values())].sort()};
}
// The window and both indexed filters depend only on the finalized anchor and
// configured contracts. Never seed this enumeration with explorer tx hashes.
async function compareTokenLogs({address,tokens,tip,rpc,signal,events,evidence}){
 const contracts=tokens.map(t=>t.contract).filter(c=>!ETH_LST_CONTRACTS.some(t=>t.contract===c));
 if(!contracts.length)return null;
 const end=hex(tip.number),start=end>127n?end-127n:0n;
 const window={from:String(start),to:String(end),tipHash:hash(tip.hash)};
 const filter={address:contracts,fromBlock:'0x'+start.toString(16),toBlock:tip.number};
 const owner='0x'+address.slice(2).padStart(64,'0');
 const check=ok=>{if(!ok)throw Error('token-window-conflict');};
 // Receipts for known transactions can expose omissions shared by both
 // listings, including self transfers that do not change the balance.
 // Only eth_getLogs is windowed. Older finalized receipts already loaded
 // for this scan are equally binding, but cannot enumerate unknown hashes.
 const listed=events.filter(e=>e.locator.kind==='log'&&contracts.includes(e.contract));
 const legsById=new Set(listed.map(e=>e.txid+':'+e.locator.index+':'+e.locator.subindex));
 for(const [id,{receipt}] of Object.entries(evidence)){
  if(hex(receipt.blockNumber)>end)continue;
  const seen=new Set();
  for(const log of receipt.logs){
   if(!contracts.includes(log.address?.toLowerCase())||log.topics?.[0]?.toLowerCase()!==TRANSFER)continue;
   const topics=log.topics.map(t=>t.toLowerCase());
   if(!topics.slice(1,3).includes(owner))continue;
   const index=String(hex(log.logIndex));
   if(seen.has(index)||receipt.status!=='0x1'||log.removed!==false||topics.length!==3||
    hash(log.transactionHash)!==id||hash(log.blockHash)!==hash(receipt.blockHash)||
    (log.blockNumber!=null&&hex(log.blockNumber)!==hex(receipt.blockNumber))||
    [1,2].some(side=>topics[side]===owner&&!legsById.has(id+':'+index+':'+(side-1))))
    throw Error('token-receipt-conflict');
   seen.add(index);
  }
 }
 const records=new Set(),expected=new Map(),paid=new Set(),unavailable=new Set();
 const feeEvents=new Map(events.filter(e=>e.type==='fee').map(e=>[e.txid,e.quantityBaseUnits]));
 let fees=0n;
 for(const side of [1,2]){
  let logs;
  try{
   logs=await rpc('eth_getLogs',[{...filter,topics:side===1?[TRANSFER,owner]:[TRANSFER,null,owner]}]);
  }catch{
   abort(signal);
   // Still compare the other direction. Its contradiction takes priority.
   unavailable.add(String(side-1));
   continue;
  }
  check(Array.isArray(logs));
  for(const log of logs){
   check(log?.removed===false&&Array.isArray(log.topics)&&log.topics.length===3&&
    log.topics.every(t=>typeof t==='string'&&/^0x[0-9a-f]{64}$/i.test(t))&&
    log.topics[0].toLowerCase()===TRANSFER&&log.topics[side].toLowerCase()===owner&&
    log.topics.slice(1).every(t=>/^0x0{24}/i.test(t))&&typeof log.data==='string'&&/^0x[0-9a-f]{64}$/i.test(log.data));
   const id=hash(log.transactionHash),index=String(hex(log.logIndex)),height=hex(log.blockNumber);
   const key=id+':'+index,contract=addr(log.address),blockHash=hash(log.blockHash);
   check(contracts.includes(contract)&&height>=start&&height<=end);
   const value=hex(log.data),topics=log.topics.map(t=>t.toLowerCase());
   const p=evidence[id],receipt=p?.receipt;
   check(receipt?.status==='0x1'&&hash(receipt.blockHash)===blockHash&&hex(receipt.blockNumber)===height);
   check(hash(receipt.transactionHash)===id&&hash(p.transaction.hash)===id);
   const matches=receipt.logs.filter(l=>hex(l.logIndex)===BigInt(index));
   check(matches.length===1&&addr(matches[0].address)===contract&&hex(matches[0].data)===value&&
    canonical(matches[0].topics.map(t=>t.toLowerCase()))===canonical(topics));
   records.add(key);
   expected.set(key+':'+(side-1),[contract,String(height),blockHash,String(side===1?-value:value)]);
   if(!paid.has(id)&&addr(p.transaction.from)===address){
    const fee=hex(receipt.gasUsed)*hex(receipt.effectiveGasPrice??p.transaction.gasPrice)+
     (receipt.blobGasUsed==null?0n:hex(receipt.blobGasUsed)*hex(receipt.blobGasPrice));
    check(feeEvents.get(id)===String(-fee));
    paid.add(id);fees+=fee;
   }
  }
 }
 const legs=expected.size;
 for(const e of listed){
  if(BigInt(e.blockHeight)<start||unavailable.has(e.locator.subindex))continue;
  const key=e.txid+':'+e.locator.index+':'+e.locator.subindex;
  check(canonical(expected.get(key))===canonical([e.contract,e.blockHeight,e.blockHash,e.quantityBaseUnits]));
  expected.delete(key);
 }
 check(!expected.size);
 if(unavailable.size)return {...window,status:'unavailable'};
 return {...window,status:legs?'matched':'empty',logs:records.size,legs,feesWei:String(fees)};
}
// A bounded window independent of the address transaction list. Compare the
// whole block before selecting a recipient. Neither source alone proves absence.
async function withdrawalWindow({wallet,tip,first,pin,rpc,read,host,observedAt,signal}){
 const last=hex(tip.number);
 const bounds={from:String(first),to:String(last)};
 const unavailable={...bounds,status:'unavailable',events:[]};
 if(!Array.isArray(tip.withdrawals))return unavailable;
 const events=[],recipient=addr(wallet.address);
 let previous=null,parent=null,previousTime=null;
 const uint=value=>{
  if(typeof value!=='string'||!/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/i.test(value))throw Error('withdrawal-conflict');
  return BigInt(value);
 };
 try{
  for(let height=first;height<=last;height++){
   abort(signal);
   const block=height===last?tip:await rpc('eth_getBlockByNumber',['0x'+height.toString(16),false]);
   if(hex(block.number)!==height||parent&&hash(block.parentHash)!==parent)throw Error('reorg');
   pin(height,block);
   const blockHash=hash(block.hash),stamp=hex(block.timestamp);
   if(previousTime!==null&&stamp<=previousTime)throw Error('withdrawal-conflict');
   previousTime=stamp;parent=blockHash;
   if(!Array.isArray(block.withdrawals))return unavailable;
   const indexed=await read(host+'/api/v2/blocks/'+height+'/withdrawals');
   if(!Array.isArray(indexed?.items)||indexed.next_page_params!==null)return unavailable;
   if(indexed.items.length>100||block.withdrawals.length>100)return unavailable;
   const rows=new Map();
   for(const item of indexed.items){
    const id=index(item.index);
    if(rows.has(id))throw Error('withdrawal-conflict');
    rows.set(id,item);
   }
   for(const w of block.withdrawals){
    const id=uint(w.index),validator=uint(w.validatorIndex),amount=uint(w.amount),to=addr(w.address);
    const row=rows.get(String(id)),wei=amount*1000000000n;
    if(!amount||previous!==null&&id!==previous+1n||!row||index(row.validator_index)!==String(validator)||
       addr(row.receiver.hash)!==to||raw(row.amount)!==wei)throw Error('withdrawal-conflict');
    rows.delete(String(id));previous=id;
    if(to!==recipient)continue;
    events.push(validateHistoryEvent({...identity(wallet.accountId,null),walletId:wallet.accountId,
     txid:null,txIndex:null,blockHeight:String(height),blockHash,recipient,
     locator:{kind:'withdrawal',index:String(id),subindex:String(validator)},
     type:'protocol_withdrawal',quantityBaseUnits:String(wei),timestamp:new Date(Number(stamp)*1000).toISOString(),
     status:'confirmed',finality:'finalized',source:ETH_WITHDRAWAL_SOURCE,
     qualityCode:'eip4895',coverage:'verified',observedAt}));
   }
   if(rows.size)throw Error('withdrawal-conflict');
  }
  return {...bounds,status:'matched',events};
 }catch(error){
  abort(signal);
  if(['reorg','withdrawal-conflict'].includes(error.message))throw error;
  return unavailable;
 }
}

// Independent balance reads bound only the observed net movements. Equal
// endpoints cannot prove that offsetting movements were enumerated.
async function compareObservedRange({events,evidence,observations,address,tip,rpc,signal,issues,validEnd}){
 if(!events.length)return null;
 const first=events.reduce((a,b)=>BigInt(a.blockHeight)<BigInt(b.blockHeight)?a:b);
 const before=BigInt(first.blockHeight)-1n;
 const range={from:first.blockHeight,to:hex(tip.number).toString(),tipHash:hash(tip.hash)};
 const unavailable={...range,rows:[]};
 if(!validEnd||before<0n||issues.has('token-metadata-conflict'))return unavailable;
 const number='0x'+before.toString(16);
 try{
  const firstBlock=first.locator.kind==='withdrawal'?await rpc('eth_getBlockByNumber',['0x'+BigInt(first.blockHeight).toString(16),false]):evidence[first.txid].block;
  if(hash(firstBlock.hash)!==first.blockHash)throw Error('reorg');
  const parent=hash(firstBlock.parentHash);
  const rows=[];
  for(const {contract,quantityBaseUnits:end} of observations){
   const block={blockHash:parent,requireCanonical:true};
   const value=contract?await rpc('eth_call',[{to:contract,data:'0x70a08231'+address.slice(2).padStart(64,'0')},block]):
    await rpc('eth_getBalance',[address,block]);
   if(contract&&!/^0x[0-9a-f]{64}$/i.test(value))return unavailable;
   const start=hex(value);
   const delta=events.filter(e=>e.contract===contract).reduce((sum,e)=>sum+BigInt(e.quantityBaseUnits),0n);
   const difference=BigInt(end)-start-delta;
   rows.push({contract,start:String(start),delta:String(delta),end,difference:String(difference)});
  }
  const anchor=await rpc('eth_getBlockByNumber',[number,false]);
  if(hex(anchor.number)!==before||hash(anchor.hash)!==parent)throw Error('reorg');
  return {...range,parent,rows};
 }catch(e){
  abort(signal);
  if(e.message==='reorg')throw e;
  return unavailable;
 }
}
// Enumerate from the finalized anchor, independently of the explorer address list.
// The RPC supplies both block bodies and receipts. This is not a trace/export proof.
async function compareNativeWindow({address,tip,start,pin,rpc,signal,events,evidence}){
 const end=hex(tip.number),owner=addr(address);
 const window={from:String(start),to:String(end),tipHash:hash(tip.hash)};
 const unavailable={...window,status:'unavailable'};
 const check=ok=>{if(!ok)throw Error('native-window-conflict');};
 const pending=new Map(),seen=new Set();
 for(const event of events){
  const {kind,subindex}=event.locator;
  if(!['subindex','fee'].includes(kind)||event.contract||BigInt(event.blockHeight)<start||BigInt(event.blockHeight)>end)continue;
  const key=event.txid+':'+kind+':'+subindex;
  check(!pending.has(key));
  pending.set(key,event);
 }
 let expected=window.tipHash,later=null,legs=0,feesWei=0n,fees=0;
 for(let height=end;height>=start;height--){
  abort(signal);
  let block,count;
  try{
   block=await rpc('eth_getBlockByNumber',['0x'+height.toString(16),true]);
   if(!Array.isArray(block.transactions)||block.transactions.length>4096)return unavailable;
   check(hash(block.hash)===expected&&hex(block.number)===height);
   count=await rpc('eth_getBlockTransactionCountByHash',[expected]);
  }catch(error){
   abort(signal);
   if(error.message==='native-window-conflict')throw error;
   return unavailable;
  }
  pin(height,block,'native-window-conflict');
  const stamp=hex(block.timestamp);
  check(hex(count)===BigInt(block.transactions.length)&&(later===null||stamp<later));
  later=stamp;
  const timestamp=new Date(Number(stamp)*1000).toISOString();
  for(const [i,tx] of block.transactions.entries()){
   if(!tx||typeof tx!=='object')return unavailable;
   const id=hash(tx.hash),from=addr(tx.from),to=tx.to===null?null:addr(tx.to),value=hex(tx.value);
   check(!seen.has(id)&&hash(tx.blockHash)===expected&&hex(tx.blockNumber)===height&&hex(tx.transactionIndex)===BigInt(i));
   seen.add(id);
   if(from!==owner&&!(to===owner&&value))continue;
   const {transaction:t,receipt:r}=evidence[id]??{};
   check(t&&r&&addr(t.from)===from&&(t.to===null?null:addr(t.to))===to&&hex(t.value)===value&&
    hash(r.transactionHash)===id&&hash(r.blockHash)===expected&&hex(r.blockNumber)===height&&
    hex(r.transactionIndex)===BigInt(i)&&['0x0','0x1'].includes(r.status));
   const consume=(kind,side,amount)=>{
    const key=id+':'+kind+':'+side,event=pending.get(key);
    check(event&&event.blockHash===expected&&event.blockHeight===String(height)&&event.timestamp===timestamp&&
     event.txIndex===String(i)&&event.quantityBaseUnits===String(amount)&&event.status===(r.status==='0x1'?'confirmed':'failed'));
    pending.delete(key);
   };
   if(from===owner){
    check((r.blobGasUsed==null)===(r.blobGasPrice==null));
    if(tx.type!=null&&hex(tx.type)===3n)check(r.blobGasUsed!=null);
    const fee=hex(r.gasUsed)*hex(r.effectiveGasPrice??tx.gasPrice)+(r.blobGasUsed==null?0n:hex(r.blobGasUsed)*hex(r.blobGasPrice));
    consume('fee','0',-fee);feesWei+=fee;fees++;
   }
   if(r.status==='0x1'&&value){
    if(from===owner){consume('subindex','0',-value);legs++;}
    if(to===owner){consume('subindex','1',value);legs++;}
   }
  }
  expected=hash(block.parentHash);
 }
 check(!pending.size);
 return {...window,status:legs||fees?'matched':'empty',legs,fees,feesWei:String(feesWei)};
}

/** Bounded, uncached Blockscout v2 session, with receipt and pinned RPC evidence. */
export async function fetchEthereumHistory({wallets,tokens=[],openings=[],previousSession=null,compareRange=false,chainId=1,fetcher=globalThis.fetch,signal,maxPages=1000,timeoutMs=15000,retries=1,retryDelayMs=250,resume=null,checkpoint=null,onVerifiedPage,onCheckpoint,observedAt=new Date().toISOString(),settings={}}={}){
 if(Number(chainId)!==1)throw Error('ethereum-mainnet-only');
 if(!Array.isArray(wallets)||!wallets.length||wallets.length>50)throw Error('wallets-required');
 wallets=wallets.map(w=>{if(typeof w.accountId!=='string'||!w.accountId||w.accountId.length>100)throw Error('invalid-account');return {accountId:w.accountId,address:addr(w.address)};});
 tokens=tokens.map(t=>{if(!Number.isInteger(t.decimals)||t.decimals<0||t.decimals>255)throw Error('invalid-decimals');return {contract:addr(t.contract),decimals:t.decimals,balanceModel:t.balanceModel??'unknown'};});
 if(new Set(tokens.map(t=>t.contract)).size!==tokens.length)throw Error('duplicate-contract');
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>10000||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000||!Number.isInteger(retries)||retries<0||retries>2||!Number.isInteger(retryDelayMs)||retryDelayMs<0||retryDelayMs>5000)throw Error('invalid-limits');
 const host=PUBLIC_EVM_NETWORKS[1].host,scope=canonical([1,host,wallets,tokens,openings]);
 if(resume?.scope!==undefined&&resume.scope!==scope)throw Error('cursor-scope-mismatch');
 const expected=wallets.flatMap(w=>['transactions','token-transfers','internal-transactions'].map(kind=>({address:w.address,kind})));
 const emptyJobs=()=>expected.map(j=>({...j,cursor:null,done:false,items:[],cursors:[]}));
 const checkpointScope=checkpoint||onVerifiedPage?sourceDigest(canonical([scope,ETH_RPC])):null;
 const pageDigests=expected.map(()=>[]);
 let verifiedPages=0;
 let state=resume?structuredClone(resume):{schema:1,scope,tip:null,jobs:emptyJobs(),evidence:{}};let pages=0,section='chain';
 const issues=new Set(),snapshot=()=>structuredClone(state);
 async function read(url,body){
  for(let attempt=0;;attempt++){
   abort(signal);const controller=new AbortController(),listener=()=>controller.abort();let timer;
   signal?.addEventListener('abort',listener,{once:true});
   try{
    const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('timeout'));controller.abort();},timeoutMs);controller.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});
    const r=await Promise.race([fetcher(url,{method:body?'POST':'GET',...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'}),expired]);
    if(!r.ok){const e=Error('http-'+r.status);e.retryable=r.status===429||r.status>=500;e.delay=r.headers?.get('Retry-After');throw e;}
    const d=await Promise.race([r.json(),expired]);if(d?.error)throw Error('rpc-error');return d;
   }catch(e){abort(signal);if(e instanceof TypeError&&/fetch|CORS|network|load failed/i.test(e.message))e.network=true;if(!e.retryable||attempt>=retries)throw e;
    const wait=e.delay==null?retryDelayMs:Number(e.delay)*1000;if(!Number.isFinite(wait)||wait>5000)throw Error('rate-limit-wait-required');await new Promise(r=>setTimeout(r,Math.max(0,wait)));
   }finally{clearTimeout(timer);signal?.removeEventListener('abort',listener);}
  }
 }
 const rpc=async(method,params)=>{const d=await read(ETH_RPC,{jsonrpc:'2.0',id:1,method,params});if(d.result===undefined||d.result===null)throw Error('rpc-missing');return d.result;};
 function appendPage(job,page,next){
  if(next!==null){
   const id=canonical(next);
   if(job.cursors.includes(id)||!page.items.length)throw Error('nonadvancing-cursor');
   job.cursors.push(id);
  }
  job.items.push(...page.items);job.cursor=next;job.done=next===null;
 }
 async function readPage(job){
  const query=new URLSearchParams(job.kind==='token-transfers'?{type:'ERC-20'}:{});
  if(job.cursor)for(const [k,v] of Object.entries(job.cursor))query.set(k,String(v));
  const page=await read(host+'/api/v2/addresses/'+job.address+'/'+job.kind+'?'+query);
  if(!Array.isArray(page.items)||page.items.length>100||!Object.hasOwn(page,'next_page_params'))throw Error('invalid-page');
  return page;
 }
 const pageDigest=page=>sourceDigest(canonical([page.items,page.next_page_params]));
 const receipts=new Map();
 async function receiptFor(id){
  hash(id);
  if(!receipts.has(id))receipts.set(id,await rpc('eth_getTransactionReceipt',[id]));
  return receipts.get(id);
 }
 async function anchoredBlock(anchor){
  const block=await rpc('eth_getBlockByNumber',[anchor.number,false]);
  if(hex(block.number)!==hex(anchor.number)||hash(block.hash)!==anchor.hash)throw Error('reorg');
  return block;
 }
 async function checkPageRange(job,page,next,anchor){
  const height=hex(anchor.number);
  // The Explorer's address endpoints are not capped at the RPC anchor.
  // Prove the range before a page can contribute to the durable checkpoint.
  const cursorHeight=next?.block_number;
  if(cursorHeight!=null&&BigInt(cursorHeight)>height)throw Error('page-outside-finalized-range');
  function checkBlock(blockHeight,blockHash){
   if(blockHeight>height)throw Error('page-outside-finalized-range');
   if(blockHeight===height&&blockHash!==anchor.hash)throw Error('reorg');
  }
  async function checkReceipt(id,claimedHeight,claimedHash){
   const receipt=await receiptFor(id),blockHeight=hex(receipt.blockNumber),blockHash=hash(receipt.blockHash);
   checkBlock(blockHeight,blockHash);
   if(hash(receipt.transactionHash)!==hash(id)||
      claimedHeight!=null&&BigInt(claimedHeight)!==blockHeight||
      claimedHash!=null&&hash(claimedHash)!==blockHash)throw Error('page-block-conflict');
  }
  for(const item of page.items){
   const id=job.kind==='transactions'?item.hash:item.transaction_hash;
   const claimedHeight=item.block_number==null?null:raw(String(item.block_number));
   await checkReceipt(id,claimedHeight,item.block_hash);
  }
  const cursorTx=next?.batch_transaction_hash??next?.hash;
  if(cursorTx)await checkReceipt(cursorTx,null,next.batch_block_hash);
  else if(next?.batch_block_hash){
   const blockHash=hash(next.batch_block_hash);
   const block=await rpc('eth_getBlockByHash',[blockHash,false]);
   if(hash(block.hash)!==blockHash)throw Error('page-block-conflict');
   checkBlock(hex(block.number),blockHash);
   await anchoredBlock({number:block.number,hash:blockHash});
  }
 }
 try{
  if(checkpoint){
   if(resume)throw Error('invalid-cursor');
   checkCheckpoint(checkpoint,checkpointScope,expected.length);
  }
  if(state.schema!==1||state.scope!==scope||!Array.isArray(state.jobs)||!state.evidence||typeof state.evidence!=='object'||Array.isArray(state.evidence))throw Error('invalid-cursor');
  // Older early-network checkpoints had no jobs and no tip/progress. Rebuild
  // only that empty, scope-bound initial state; never discard retained pages.
  if(resume&&!state.jobs.length&&!state.tip&&!Object.keys(state.evidence).length)state.jobs=emptyJobs();
  if(canonical(state.jobs.map(({address,kind})=>({address,kind})))!==canonical(expected))throw Error('invalid-cursor');
  if(hex(await rpc('eth_chainId',[]))!==1n)throw Error('wrong-chain');
  let tip=await rpc('eth_getBlockByNumber',['finalized',false]);
  const current={number:hex(tip.number),hash:hash(tip.hash)};
  if(state.tip&&canonical(state.tip)!==canonical(tip))throw Error('tip-changed-restart-required');
  if(checkpoint){
   const previous={number:hex(checkpoint.tip.number),hash:hash(checkpoint.tip.hash)};
   if(current.number<previous.number||current.number===previous.number&&current.hash!==previous.hash)
    throw Error('tip-changed-restart-required');
   if(current.number>previous.number)tip=await anchoredBlock({number:checkpoint.tip.number,hash:previous.hash});
  }
  const anchor={number:tip.number,hash:hash(tip.hash)};
  state.tip=tip;
  // Rebuild page contents and provider cursors from matching source responses.
  // A stored checkpoint cannot supply events, URLs or request parameters.
  if(checkpoint)for(const [i,job] of state.jobs.entries()){
   section=job.kind;
   for(const digest of checkpoint.pages[i]){
    if(job.done||state.jobs.slice(0,i).some(prior=>!prior.done))throw Error('invalid-cursor');
    const page=await readPage(job);
    if(pageDigest(page)!==digest)throw Error('cursor-provider-changed');
    const next=validateEthereumCursor(page.next_page_params,job.kind);
    await checkPageRange(job,page,next,anchor);
    appendPage(job,page,next);
    pageDigests[i].push(digest);verifiedPages++;
   }
  }
  // Re-fetch completed pages to validate untrusted checkpoints, then continue the
  // retained cursor. Validation reads do not consume the NEW-page budget.
  if(resume)for(const job of state.jobs){
   section=job.kind;
   if(!Array.isArray(job.items)||!Array.isArray(job.cursors)||job.cursors.length>10000||typeof job.done!=='boolean')throw Error('invalid-cursor');
   try{validateEthereumCursor(job.cursor,job.kind);}catch{throw Error('invalid-cursor');}
   let cursor=null;const items=[],seen=[];
   const length=job.cursors.length+(job.done?1:0);
   for(let i=0;i<length;i++){
    const page=await readPage({...job,cursor});
    items.push(...page.items);cursor=validateEthereumCursor(page.next_page_params,job.kind);
    if(cursor!==null){const id=canonical(cursor);if(id!==job.cursors[i]||seen.includes(id))throw Error('invalid-cursor');seen.push(id);}
    else if(i!==length-1||!job.done)throw Error('cursor-provider-changed');
   }
   if(canonical(items)!==canonical(job.items)||canonical(cursor)!==canonical(job.cursor))throw Error('cursor-provider-changed');
  }
  state.evidence={};
  for(const [i,job] of state.jobs.entries()){
   section=job.kind;
   while(!job.done){
    abort(signal);if(pages>=maxPages)throw Error('page-limit');
    if(onVerifiedPage&&verifiedPages>=checkpointPageLimit)throw Error('checkpoint-capacity');
    const page=await readPage(job);
    const next=validateEthereumCursor(page.next_page_params,job.kind);
    if(checkpointScope)await checkPageRange(job,page,next,anchor);
    if(onVerifiedPage)await anchoredBlock(anchor);
    abort(signal);
    appendPage(job,page,next);
    pages++;
    if(onVerifiedPage){
     pageDigests[i].push(pageDigest(page));verifiedPages++;
     await onVerifiedPage({schema:1,scope:checkpointScope,tip:anchor,pages:pageDigests.map(digests=>[...digests])});
    }
    onCheckpoint?.(snapshot());
   }
  }
  section='chain';
  const txs=state.jobs.filter(j=>j.kind==='transactions').flatMap(j=>j.items),transfers=state.jobs.filter(j=>j.kind==='token-transfers').flatMap(j=>j.items),internals=state.jobs.filter(j=>j.kind==='internal-transactions').flatMap(j=>j.items);
  const ids=[...new Set([...txs.map(t=>t.hash),...transfers.map(t=>t.transaction_hash),...internals.map(t=>t.transaction_hash)])];
  for(const id of ids){
   const receipt=await receiptFor(id),transaction=await rpc('eth_getTransactionByHash',[id]);
   if(!receipt.blockNumber||hex(receipt.blockNumber)>hex(tip.number)){issues.add('unfinalized-events');continue;}
   const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);state.evidence[id]={receipt,transaction,block};
   // Pull parent details when a token/trace endpoint supplies a hash absent from address transactions.
   if(!txs.some(t=>t.hash===id))txs.push(await read(host+'/api/v2/transactions/'+id));
  }
  const normalized=ethereumHistoryEvents({wallets,tokens,transactions:txs,transfers,internals,evidence:state.evidence,source:host,observedAt});normalized.issues.forEach(i=>issues.add(i));
  const conflict=normalized.issues.find(i=>i==='reorg'||i.includes('conflict'));
  if(conflict)throw Error(conflict);
  for(const token of tokens){
   const metadata=await read(host+'/api/v2/tokens/'+token.contract);
   const onchain=hex(await rpc('eth_call',[{to:token.contract,data:'0x313ce567'},tip.number]));
   if(addr(metadata.address_hash)!==token.contract||metadata.type!=='ERC-20'||String(metadata.decimals)!==String(token.decimals)||onchain!==BigInt(token.decimals))issues.add('token-metadata-conflict');
  }
  const observations=[],streams=[];
  let validEnd=true;
  for(const accountId of normalized.accounts){
   const addresses=[...new Set(wallets.filter(w=>w.accountId===accountId||normalized.aliases.some(a=>a.accountId===w.accountId&&a.canonicalAccountId===accountId)).map(w=>w.address))];
   for(const token of [null,...tokens]){
    const ident=identity(accountId,token),opening=openings.find(o=>o.accountId===accountId&&(o.contract??null)===(token?.contract??null));
    if(!opening?.source)issues.add('missing-opening');
    let sum=0n;
    for(const address of addresses){
     const value=token?await rpc('eth_call',[{to:token.contract,data:'0x70a08231'+address.slice(2).padStart(64,'0')},tip.number]):await rpc('eth_getBalance',[address,tip.number]);
     if(token&&!/^0x[0-9a-f]{64}$/i.test(value))validEnd=false;
     sum+=hex(value);
     // Existing scanner uses latest; compare only with a separately sampled stable latest head.
     const latestBefore=await rpc('eth_getBlockByNumber',['latest',false]);
     try{
      const scanner=await walletBalanceExact({enabled:true,chain:token?'erc20':'evm',chainId:1,address,...(token?{contract:token.contract,decimals:token.decimals}:{})},settings,async(url,options)=>{
       const response=await read(url,options?.body?JSON.parse(options.body):undefined);return {ok:true,status:200,json:async()=>response};
      });
      const latestValue=token?await rpc('eth_call',[{to:token.contract,data:'0x70a08231'+address.slice(2).padStart(64,'0')},latestBefore.number]):await rpc('eth_getBalance',[address,latestBefore.number]);
      const d=token?.decimals??18,parts=scanner.split('.');const scannerRaw=BigInt(parts[0])*10n**BigInt(d)+BigInt((parts[1]??'').padEnd(d,'0')||'0');
      if(scannerRaw!==hex(latestValue))issues.add('scanner-mismatch');
      if(hash((await rpc('eth_getBlockByNumber',['latest',false])).hash)!==hash(latestBefore.hash))issues.add('scanner-head-changed');
     }catch{issues.add('scanner-unavailable');}
    }
    observations.push({...ident,quantityBaseUnits:sum.toString(),blockHeight:hex(tip.number).toString(),blockHash:hash(tip.hash),source:ETH_RPC});
    // Transaction/trace APIs do not enumerate protocol withdrawals, rewards or genesis credits.
    if(!token)issues.add('native-protocol-credits-uncovered');
    if(token&&(token.balanceModel!=='transfer'||ETH_LST_CONTRACTS.some(t=>t.contract===token.contract)))issues.add('unsupported-token-model');
    streams.push({...ident,throughBlock:hex(tip.number).toString(),opening:opening?{quantityBaseUnits:raw(opening.quantityBaseUnits).toString(),beforeBlock:raw(opening.beforeBlock).toString(),source:opening.source}:null,coverage:{status:'partial',fromBlock:'0',toBlock:hex(tip.number).toString(),tipHash:hash(tip.hash),source:host}});
   }
  }
  const tokenWindow=compareRange&&wallets.length===1?await compareTokenLogs({
   address:wallets[0].address,tokens,tip,rpc,signal,events:normalized.events,evidence:state.evidence
  }):null;
  if(tokenWindow?.status==='unavailable')issues.add('token-window-unavailable');
  let withdrawals,nativeWindow,backfill;
  if(compareRange&&wallets.length===1){
   const [wallet]=wallets,end=hex(tip.number),start=end>3n?end-3n:0n;
   const previous=previousSession?.streams.find(s=>s.assetId==='ethereum'&&s.accountId===wallet.accountId);
   const prior=previousSession?.events.filter(e=>e.locator.kind==='withdrawal')??[];
   // Bind adjacent ranges and both RPC reads to the same block hashes.
   const hashes=new Map();
   function remember(height,value,conflict='reorg'){
    if(hashes.has(height)&&hashes.get(height)!==value)throw Error(conflict);
    hashes.set(height,value);
   }
   function pin(height,block,conflict){
    remember(height,hash(block.hash),conflict);
    if(height>0n)remember(height-1n,hash(block.parentHash),conflict);
   }
   remember(end,hash(tip.hash));
   let first=start;
   if(previousSession){
    if(!previous||!previous.coverage.tipHash||BigInt(previous.throughBlock)>end)throw Error('history-anchor-conflict');
    const height=BigInt(previous.throughBlock);
    await anchoredBlock({number:'0x'+height.toString(16),hash:previous.coverage.tipHash});
    remember(height,previous.coverage.tipHash);
    // A saved gap is a request to recheck blocks, never evidence of activity or absence.
    const gap=previousSession.issues.find(i=>i.startsWith('eth-window-gap:'));
    first=height+1n;
    if(gap){
     const bounds=/^eth-window-gap:(\d+):(\d+)(?::(0x[a-f0-9]{64}))?$/.exec(gap);
     if(!bounds||BigInt(bounds[1])>BigInt(bounds[2])||BigInt(bounds[2])>height)throw Error('history-anchor-conflict');
     first=BigInt(bounds[1]);
     if(bounds[3]&&first>0n)remember(first-1n,bounds[3]);
    }else if(previousSession.issues.includes('withdrawals-unavailable'))first=height>3n?height-3n:0n;
   }
   async function inspect(block,from){
    const protocol=await withdrawalWindow({wallet,tip:block,first:from,pin,rpc,read,host,observedAt,signal});
    const direct=await compareNativeWindow({address:wallet.address,tip:block,start:from,pin,rpc,signal,events:normalized.events,evidence:state.evidence});
    return {protocol,direct,checked:protocol.status==='matched'&&direct.status!=='unavailable'};
   }
   // Always inspect the latest four blocks. Spend at most four more on
   // the oldest unresolved interval, even after a long absence.
   const current=await inspect(tip,start),windows=[current.protocol];
   nativeWindow=current.direct;
   const window=current.protocol;
   withdrawals={from:window.from,to:window.to,status:window.status,count:window.status==='matched'?window.events.length:null};
   if(first<start){
    const last=first+3n<start?first+3n:start-1n;
    const number='0x'+last.toString(16);
    const block=await rpc('eth_getBlockByNumber',[number,false]);
    if(hex(block.number)!==last)throw Error('reorg');
    const extra=await inspect(block,first);
    const confirmed=await anchoredBlock({number,hash:hash(block.hash)});
    if(extra.protocol.status==='matched'&&canonical(confirmed.withdrawals)!==canonical(block.withdrawals))throw Error('withdrawal-conflict');
    windows.push(extra.protocol);
    backfill={from:String(first),to:String(last),checked:extra.checked};
    if(extra.checked)first=last+1n;
   }
   if(windows.some(w=>w.status==='unavailable'))issues.add('withdrawals-unavailable');
   if(!current.checked&&first>start)first=start;
   const missingThrough=current.checked?start-1n:end;
   if(first<=missingThrough){
    // Carry the preceding hash across confirmations to check the next join.
    const parent=hashes.get(first-1n);
    issues.add('eth-window-gap:'+first+':'+missingThrough+(parent?':'+parent:''));
   }
   for(const old of prior){
    if(old.recipient!==wallet.address||old.accountId!==wallet.accountId||
       windows.some(w=>w.status==='matched'&&BigInt(old.blockHeight)>=BigInt(w.from)&&BigInt(old.blockHeight)<=BigInt(w.to)&&!w.events.some(e=>e.id===old.id)))
     throw Error('withdrawal-conflict');
   }
   const credits=windows.flatMap(w=>w.events);
   for(const event of credits){
    if(normalized.events.some(e=>e.blockHeight===event.blockHeight&&e.blockHash!==event.blockHash))throw Error('reorg');
   }
   const combined=dedupeHistoryEvents([...normalized.events,...prior,...credits]);
   if(combined.conflicts.length)throw Error('withdrawal-conflict');
   if(previousSession){
    const ids=new Set(combined.events.map(e=>e.id));
    if(previousSession.events.some(e=>!ids.has(e.id))||dedupeHistoryEvents([...previousSession.events,...combined.events]).conflicts.length)
     throw Error('history-event-conflict');
   }
   normalized.events=combined.events;
  }
  const range=compareRange&&wallets.length===1?await compareObservedRange({
   events:normalized.events,evidence:state.evidence,observations,address:wallets[0].address,tip,rpc,signal,issues,validEnd
  }):null;
  const confirmedTip=await anchoredBlock(anchor);
  if(withdrawals?.status==='matched'&&canonical(confirmedTip.withdrawals)!==canonical(tip.withdrawals))throw Error('withdrawal-conflict');
  abort(signal);
  // First reconcile candidate sums; no unmatched balance may become verified.
  const candidates=streams.map(s=>({...s,coverage:{...s.coverage,status:s.contract&&!issues.has('token-window-unavailable')&&tokens.find(t=>t.contract===s.contract)?.balanceModel==='transfer'&&!issues.has('unsupported-token-model')&&!issues.has('token-metadata-conflict')&&!issues.has('missing-opening')&&!normalized.issues.length&&!issues.has('unfinalized-events')&&!issues.has('scanner-mismatch')&&!issues.has('scanner-unavailable')&&!issues.has('scanner-head-changed')?'verified':'partial'}}));
  let replay=replayWalletHistory({events:normalized.events,streams:candidates});const reconciliation=reconcileWalletHistory(replay,observations);
  for(const s of candidates)if(reconciliation.some(r=>r.accountId===s.accountId&&r.contract===s.contract&&r.status!=='verified'))s.coverage.status='partial';
  replay=replayWalletHistory({events:normalized.events,streams:candidates});
  return {...normalized,...(backfill?{backfill}:{}),...(nativeWindow?{nativeWindow}:{}),...(withdrawals?{withdrawals}:{}),...(tokenWindow?{tokenWindow}:{}),...(range?{range}:{}),issues:[...issues].sort(),coverage:replay.balances.every(b=>b.coverage==='verified')?'verified':'partial',replay,reconciliation,observations,tip:{height:hex(tip.number).toString(),hash:hash(tip.hash),finality:'finalized'},oldestReached:true,resume:null};
 }catch(e){
  const code=e.name==='AbortError'?'aborted':e.network?'network':/^[a-z][a-z0-9-]{1,70}$/.test(e.message)?e.message:'provider-or-schema-error',restartRequired=ethereumHistoryRestartRequired(code);
  return {coverage:'partial',issues:[code],replay:null,oldestReached:false,resume:restartRequired?null:snapshot(),restartRequired,sourceSection:section,pagesRead:pages};
 }
}
