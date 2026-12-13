import {blankModel,createAccount,createProvider,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {delegationCase} from './card25-avax-delegation-fixture.mjs';
import {P,C_OWNER} from './card25-avalanche-atomic-fixture.mjs';

export function avaxCase(lastPurchase='45.000000003'){
 const evidence=delegationCase(true);
 const {pAddress}=evidence.scope,txid=evidence.stake.txid;
 const creation={networkID:'1',chainId:P,finality:'finalized',blockHash:'55'.repeat(32),blockHeight:'100100',
  timestamp:'1652000001',feeAtomic:'0',txid,pAddress,
  outputs:[{outputIndex:1,amountAtomic:'30000000001'},{outputIndex:2,amountAtomic:'40000000002'}]};
 const packet={version:1,kind:'avalanche',evidence,principal:{creation}};
 const model=blankModel();
 model.settings.autoRefresh=false;
 const provider=createProvider({id:'test-provider',type:'wallet',name:'Synthetic'});
 model.providers.push(provider);
 const account=createAccount({id:'test-account',name:'Synthetic',type:'wallet',providerId:provider.id},model);
 model.accounts.push(account);
 const common={providerId:provider.id,accountId:account.id,kind:'crypto',coinId:'avalanche-2',symbol:'AVAX',price:'4',quantity:'0'};
 for(const id of ['liquid-p','stake-p'])model.positions.push(createPosition({...common,id,name:id},model));
 const selected=createPosition({...common,id:'watch-c',name:'Synthetic C',quantity:'1',wallet:{
  enabled:true,chain:'evm',chainId:43114,address:'0x'+C_OWNER,decimals:18}},model);
 model.positions.push(selected);
 for(const [id,date,quantity,unitPrice] of [['first','2022-04-01','25','2'],['next','2022-04-02',lastPurchase,'3']])
  executeTransaction(model,{id,date,type:'buy',positionId:'liquid-p',quantity,unitPrice,feeEUR:'1'});
 executeTransaction(model,{id:'funding',type:'transfer',date:'2022-04-15',quantity:'70.000000003',unitPrice:'4',
  positionId:'liquid-p',targetPositionId:'stake-p',notes:'AVAX-P '+txid+' '+pAddress+' '+C_OWNER});
 return {model,packet,selected};
}
