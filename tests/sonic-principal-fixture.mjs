import {blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {syntheticSonicWithdrawal,OWNER,SFC} from './card25-synthetic-sonic.mjs';

const word = n => '0x'+BigInt(n).toString(16).padStart(64,'0');
const hex = n => '0x'+BigInt(n).toString(16);
export const quantity = '12.000000000000000003';
export const liquid = '34.000000000000000001';
const raw = 12000000000000000003n;

export function principalPacket(principal=raw) {
  const evidence = syntheticSonicWithdrawal({restake:false,principal});
  const funded = evidence.anchors.beforeRequest;
  const before = structuredClone(funded);
  before.block = {number:hex(99),hash:word(99),parentHash:word(98),timestamp:hex(1767225599)};
  before.stakeAtValidator = word(0);
  before.delegatorBalance = hex(34000000000000000001n+principal);
  const receipt = {...evidence.receipts.request,blockHash:funded.block.hash,blockNumber:funded.block.number,transactionHash:word(900)};
  receipt.logs = [{...receipt.logs[0],blockHash:receipt.blockHash,blockNumber:receipt.blockNumber,transactionHash:receipt.transactionHash,
    topics:['0x9a8f44850296624dadfd9c246d17e47171d35727a181bd090aa14bbbe00238bb',word(OWNER),word(1)],data:word(principal)}];
  return {version:1,kind:'sonic',evidence,principal:{funding:{before,receipt,valueCalls:[{
    callType:'call',traceAddress:[0],from:OWNER,to:SFC,input:'0x9fa6dd35'+word(1).slice(2),value:hex(principal)
  }]}}};
}

const firstBuy = {id:'original-buy',date:'2025-12-29',quantity,unitPrice:'3'};
const otherBuy = {id:'other-buy',date:'2025-12-30',quantity:liquid,unitPrice:'5'};
export const pairedBuys = [
  {id:'earlier-buy',date:'2025-12-28',quantity:'5',unitPrice:'2',feeEUR:'1'},
  {...firstBuy,quantity:'7.000000000000000003'},otherBuy
];

export function principalPortfolio(packet=principalPacket(),buys=[firstBuy,otherBuy],delegation=quantity) {
  const model = blankModel();
  model.settings.autoRefresh = false;
  const provider = createProvider({id:'synthetic-sonic-provider',name:'Synthetic Sonic',type:'wallet'});
  model.providers.push(provider);
  const account = createAccount({id:'synthetic-sonic-account',name:'Synthetic Account',type:'wallet',providerId:provider.id},model);
  model.accounts.push(account);
  const common = {providerId:provider.id,accountId:account.id,kind:'crypto',symbol:'S',coinId:'sonic-3',price:'2'};
  for (const [id,name] of [['free-ledger','Freies Sonic'],['stake-ledger','Delegiertes Sonic']]) {
    model.positions.push(createPosition({...common,id,name,quantity:'0'},model));
  }
  for (const [id,chain,chainId,contract,target] of [
    ['free-watch','evm',146,'','free-ledger'],
    ['stake-watch','sonic-stake',undefined,'1','stake-ledger']
  ]) {
    model.positions.push(createPosition({...common,id,name:id,quantity:'0',valuationMode:'excluded',representedByPositionId:target,
      wallet:{enabled:true,chain,chainId,contract,decimals:18,address:OWNER}},model));
  }
  for (const trade of buys) executeTransaction(model,{type:'buy',positionId:'free-ledger',...trade});
  executeTransaction(model,{id:'funding-transfer',type:'transfer',date:'2026-01-01',positionId:'free-ledger',
    targetPositionId:'stake-ledger',quantity:delegation,unitPrice:'3',notes:packet.principal.funding.receipt.transactionHash});
  return model;
}

// The original purchases and delegation stay fixed. Only the requested amount changes.
export function partialPacket(amount=8n*10n**18n,principal=raw) {
  const packet=principalPacket(principal), e=packet.evidence;
  const {requested,beforeWithdrawal,withdrawn}=e.anchors;
  for(const anchor of [requested,beforeWithdrawal,withdrawn]) anchor.stakeAtValidator=word(principal-amount);
  requested.withdrawalRequest=beforeWithdrawal.withdrawalRequest=requested.withdrawalRequest.slice(0,-64)+word(amount).slice(2);
  withdrawn.delegatorBalance=hex(BigInt(beforeWithdrawal.delegatorBalance)+amount);
  e.receipts.request.logs[0].data=word(amount);
  e.receipts.withdrawal.logs[0].data=word(amount)+word(0).slice(2);
  e.withdrawalTraceValueCallsTouchingDelegator[0].value=hex(amount);
  return packet;
}

export function pendingPacket(packet=principalPacket()) {
  const e=packet.evidence;
  e.anchors.pending=e.anchors.beforeWithdrawal;
  delete e.anchors.beforeWithdrawal;
  delete e.anchors.withdrawn;
  delete e.receipts.withdrawal;
  delete e.withdrawalTraceValueCallsTouchingDelegator;
  e.matchingLifecycleLogs.pop();
  e.anchors.pending.pendingRewards=word(250000000000000000n);
  return packet;
}

// The next request starts at the previous settlement checkpoint, with its own receipts.
export function nextPayment(previous,amount,index=1){
  const packet=partialPacket(amount),e=packet.evidence;
  const last=previous.evidence.anchors.withdrawn;
  packet.principal.funding.after=structuredClone(previous.principal.funding.after??previous.evidence.anchors.beforeRequest);
  e.requestId=String(9+index);
  const time=BigInt(last.block.timestamp),height=BigInt(last.block.number);
  const epoch=BigInt(last.currentEpoch),stake=BigInt(last.stakeAtValidator),free=BigInt(last.delegatorBalance);
  e.anchors.beforeRequest=structuredClone(last);
  for(const [key,offset] of [['requested',1n],['beforeWithdrawal',5n],['withdrawn',6n],['finalizedReference',8n]]){
    const number=height+offset;
    const block={number:hex(number),hash:word(number),parentHash:word(number-1n),timestamp:hex(time+offset*60n)};
    if(key==='finalizedReference'){e.finalizedReference=block;continue;}
    const a=e.anchors[key];
    a.block=block;
    a.currentEpoch=word(offset===1n?epoch:epoch+1n);
    a.stakeAtValidator=word(stake-amount);
    a.delegatorBalance=hex(key==='withdrawn'?free+amount:free);
    if(key!=='withdrawn')a.withdrawalRequest=word(epoch)+word(time+60n).slice(2)+word(amount).slice(2);
  }
  e.observedAt=new Date(Number(time+540n)*1000).toISOString();
  for(const [i,key] of ['request','withdrawal'].entries()){
    const r=e.receipts[key],b=e.anchors[i?'withdrawn':'requested'].block;
    const ids={blockHash:b.hash,transactionHash:word(901+2*index+i)};
    Object.assign(r,ids,{blockNumber:b.number});
    Object.assign(r.logs[0],ids,{blockNumber:b.number});
    r.logs[0].topics[3]=word(e.requestId);
    Object.assign(e.matchingLifecycleLogs[i],ids);
  }
  return packet;
}

// Two independently shaped synthetic exports. No RPC calls or personal addresses.
export function rangedPayment(previous,amount){
  const start=previous.evidence.anchors.withdrawn;
  const shifted=structuredClone(previous),range={blocks:[],archive:[]};
  let tip=start.block;
  for(const i of [1,2]){
    const height=BigInt(tip.number)+1n,hash=word(height),tx=word(2000+i);
    tip={number:hex(height),hash,parentHash:tip.hash,timestamp:hex(BigInt(tip.timestamp)+60n)};
    range.blocks.push({...tip,transactions:[tx],gasUsed:'0x5208'});
    range.archive.push({blockHash:hash,owner:previous.evidence.delegator,validatorId:previous.evidence.validatorId,
      stakeAtValidator:start.stakeAtValidator,delegatorBalance:start.delegatorBalance,
      receipts:[{blockHash:hash,blockNumber:tip.number,transactionHash:tx,transactionIndex:'0x0',
        from:'0x'+'dd'.repeat(20),status:'0x1',gasUsed:'0x5208',effectiveGasPrice:'0x1',logs:[]}]});
  }
  shifted.evidence.anchors.withdrawn.block=tip;
  const packet=nextPayment(shifted,amount);
  packet.principal.range=range;
  return packet;
}

// One S of the final purchase stays liquid throughout the delegation.
export const splitBuys = [pairedBuys[0],{...pairedBuys[1],quantity:'8.000000000000000003'},
  {...pairedBuys[2],quantity:'33.000000000000000001'}];
