import {A, B, C, T, H, transaction, transfer} from './ethereum-history-fixtures.mjs';
import {provider as bitcoinProvider,tx as bitcoinTransaction} from './bitcoin-history-fixtures.mjs';
import {at,ledgerCSV,ledgerModel,txid} from './ledger-live-fixture.mjs';
import {createPosition} from '../src/model.js';
import {fetchBitcoinHistory} from '../src/bitcoin-history.js';
import {acceptHistory,bitcoinHistoryScope,historyPreview} from '../src/wallet-history-state.js';

export const address=A,contract=T,cutoff='2025-01-02';
const received='1234567890123456789012345',sent='234567890123456789012345';
const hex=n=>'0x'+BigInt(n).toString(16);
const blocks=['2025-01-01T23:59:59.000Z','2025-01-02T00:00:00.000Z'].map((at,i)=>
 ({parentHash:H(9+i),hash:H(10+i),number:hex(10+i),timestamp:hex(Date.parse(at)/1000)}));
const transactions=[
 transaction(1,{value:'200'}),
 transaction(2,{from:A,to:T,value:'0'})
];
const tokenLogs=[transfer(3,{value:received}),transfer(8,{from:A,to:C,value:sent})];
for(const [i,{tx,evidence}] of transactions.entries()){
 const block=blocks[i],{item,log}=tokenLogs[i];
 evidence.block=block;
 Object.assign(evidence.transaction,{blockHash:block.hash,blockNumber:block.number});
 Object.assign(evidence.receipt,{blockHash:block.hash,blockNumber:block.number});
 Object.assign(log,{transactionHash:tx.hash,blockHash:block.hash});
 Object.assign(item,{transaction_hash:tx.hash,block_hash:block.hash,total:{...item.total,decimals:'24'},token:{...item.token,decimals:'24'}});
 evidence.receipt.logs.push(log);
 tx.block_number=10+i;
}
transactions[0].tx.token_transfers=[tokenLogs[0].item];
const trace={type:'call',index:2,transaction_hash:H(2),block_number:11,timestamp:cutoff+'T00:00:00.000Z',
 success:true,value:'15',from:{hash:B},to:{hash:A}};
const tokenCursor={index:8,block_number:11};
const laterBlock={number:'0xc',hash:H(12),timestamp:hex(Date.parse('2025-01-02T00:00:12.000Z')/1000)};
const laterBalance={eth:'230',token:'2000000000000000000000000'};
const laterTransfer={...tokenLogs[1].item,transaction_hash:H(3),block_hash:laterBlock.hash};
export const expectedEvents=[
 ['log','3',received,T,'2025-01-01T23:59:59.000Z'],
 ['subindex','0','200',null,'2025-01-01T23:59:59.000Z'],
 ['fee','0','-6',null,cutoff+'T00:00:00.000Z'],
 ['instruction','2','15',null,cutoff+'T00:00:00.000Z'],
 ['log','8','-'+sent,T,cutoff+'T00:00:00.000Z']
];
export const expectedDeltas={eth:'209',token:'1000000000000000000000000'};

export function addCard26EthereumPositions(model){
 for(const [id,name,symbol,coinId,chain] of [['w02-eth','Wallet ETH','ETH','ethereum','evm'],['w02-token','Wallet Token','TEST','test','erc20']]){
  model.positions.push(createPosition({id,name,symbol,coinId,kind:'crypto',providerId:'p',accountId:'own',quantity:'1',price:'1',
   wallet:{enabled:true,chain,chainId:1,address,contract:chain==='erc20'?contract:'',decimals:chain==='erc20'?24:18}},model));
 }
 return model;
}
export const ethereumLedgerRows={
 outgoing:{'Currency Ticker':'ETH','Operation Date':expectedEvents[1][4],'Operation Type':'OUT',
  'Operation Amount':'0.000000000000000017','Operation Fees':'0.000000000000000006',
  'Operation Hash':`eip155:1:${H(77)}:native:${blocks[0].hash}`},
 native:{'Currency Ticker':'ETH','Operation Date':expectedEvents[1][4],'Operation Amount':'0.0000000000000002',
  'Operation Hash':`eip155:1:${H(1)}:native:${blocks[0].hash}`},
 withdrawal:{'Currency Ticker':'ETH','Operation Date':expectedEvents[3][4],'Operation Amount':'0.000000002',
  'Operation Hash':`eip155:1:withdrawal:81:55:${blocks[1].hash}`},
 log:{'Currency Ticker':'TEST','Operation Date':expectedEvents[0][4],'Operation Amount':'1.234567890123456789012345',
  'Operation Hash':`eip155:1:${H(1)}:log:3:${contract}`},
 trace:{'Currency Ticker':'ETH','Operation Date':expectedEvents[3][4],'Operation Amount':'0.000000000000000015',
  'Operation Hash':`eip155:1:${H(2)}:blockscout-trace:2:${blocks[1].hash}`}
};
export function ethereumLedgerCSV(rows){
 return ledgerCSV(rows.map(row=>({'Account xpub':address,'Operation Fees':'0',...row})));
}

// Public deterministic test vector also used by browser-ledger-xpub.mjs.
export const ledgerXpub='xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XyuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V';
export async function card26LedgerModel(){
 const model=ledgerModel(),position=model.positions[0];
 const wallet={...position.wallet,chain:'btc-hd',address:ledgerXpub,addressType:'p2wpkh'};
 position.wallet=wallet;
 const tx=bitcoinTransaction(1,2480000);
 tx.txid=txid;
 tx.status.block_time=Date.parse(at)/1000;
 tx.vout[0].scriptpubkey_address='bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
 const result=await fetchBitcoinHistory({wallets:[{...wallet,accountId:position.accountId}],fetcher:bitcoinProvider([tx]).fetcher,observedAt:at});
 return acceptHistory(model,historyPreview(result,{id:'wallet-history:wallet',chain:'btc',walletKey:position.id,walletScopeDigest:bitcoinHistoryScope(wallet),acceptedAt:at}));
}

export function card26Provider({finalHeight=11,traceConflict=false,nativeOut=false,omitDebit=false,self=false,failed=false,protocol=false,omitOutgoing=false,hiddenSelf=false,wrongParent=false,startWei=0,missingArchive=false,loop=false,reorg=false,logConflict=false,expired=false,advance=false,latePage=false,lateCursor=false,batchCursor=false,wrongAnchorHeight=false,reorgOnTokenPage=false}={}){
 const extra=transaction(77,{from:A,to:self?A:C,value:'17',success:!failed});
 extra.evidence.block=blocks[0];
 extra.evidence.receipt.transactionIndex='0x1';
 extra.evidence.transaction.transactionIndex='0x1';
 const history=nativeOut?[transactions[0],extra,transactions[1]]:[...transactions];
 // The two listing endpoints both omit the same zero-net transfer.
 if(hiddenSelf){
  history[0]=structuredClone(history[0]);
  history[0].evidence.receipt.logs.push(transfer(9,{from:A,to:A}).log);
 }
 const endWei=String((protocol?2000000209n:209n)-(nativeOut?(self||failed?6n:23n):0n));
 const calls=[];
 async function fetcher(url,{method,body}={}){
  const {pathname,searchParams}=new URL(url);let data;
  if(method==='POST'){
   const {method,params}=JSON.parse(body);
   const evidence=history.find(t=>t.tx.hash===params[0])?.evidence;
   const tip=blocks.at(-1);
   switch(method){
    case 'eth_getLogs':{
     const filter=params[0],side=filter.topics[1]===null?2:1;
     data=omitOutgoing&&side===1?[]:tokenLogs.map(({log},i)=>({...log,blockNumber:blocks[i].number}))
      .filter(log=>BigInt(log.blockNumber)>=BigInt(filter.fromBlock)&&BigInt(log.blockNumber)<=BigInt(filter.toBlock)&&filter.address.includes(log.address)&&log.topics[side]===filter.topics[side]);
     break;
    }
    case 'eth_chainId':data='0x1';break;
    case 'eth_getBlockTransactionCountByHash':data=hex(history.filter(t=>t.evidence.block.hash===params[0]).length);break;
    case 'eth_getBlockByNumber':data=blocks.find(b=>b.number===params[0])||tip;
     const height=['finalized','latest'].includes(params[0])?finalHeight:Number(params[0]);
     if(height>11&&height<=finalHeight)data={number:hex(height),hash:H(height),parentHash:H(height-1),
      timestamp:hex(BigInt(tip.timestamp)+BigInt(height-11))};
     if(params[0]==='0x9')data={number:'0x9',hash:H(wrongParent?99:9)};
     if(protocol){
      if(params[0]==='0x8'||params[0]==='0x9'){
       const n=Number(params[0]);
       data={number:params[0],hash:H(n),parentHash:H(n-1),timestamp:hex(BigInt(blocks[0].timestamp)-BigInt(10-n))};
      }
      data={...data,withdrawals:data.number==='0xb'?[{amount:'0x2',index:'0x51',validatorIndex:'0x37',address:A}]:[]};
     }
     if(protocol&&params[1]===true)data={...data,transactions:history.filter(t=>t.evidence.block.hash===data.hash)
      .map(({evidence:e})=>({...e.transaction,transactionIndex:e.receipt.transactionIndex}))};
     if(reorg&&params[0]==='finalized')data={...tip,hash:H(12)};
     if(advance&&['finalized','latest',laterBlock.number].includes(params[0]))data=laterBlock;
     if(wrongAnchorHeight&&params[0]===tip.number)data={...tip,number:laterBlock.number};
     if(reorgOnTokenPage&&params[0]===tip.number&&calls.includes('token-transfers'))data={...tip,hash:H(13)};
     break;
    case 'eth_getBlockByHash':data=[...blocks,laterBlock].find(block=>block.hash===params[0]);break;
    case 'eth_getTransactionReceipt':
     data=(latePage||batchCursor)&&params[0]===laterTransfer.transaction_hash?
      {transactionHash:laterTransfer.transaction_hash,blockHash:laterBlock.hash,blockNumber:laterBlock.number}:evidence.receipt;
     break;
    case 'eth_getTransactionByHash':data=evidence.transaction;break;
    case 'eth_getBalance':data=hex(advance&&params[1]===laterBlock.number?laterBalance.eth:endWei);break;
    case 'eth_call':data=params[0].data==='0x313ce567'?hex(24):hex(advance&&params[1]===laterBlock.number?laterBalance.token:expectedDeltas.token);break;
    default:throw Error('Unexpected RPC '+method);
   }
   if(params[1]?.blockHash){
    if(params[1].blockHash!==H(9)||!params[1].requireCanonical)throw Error('wrong reference');
    data=missingArchive?null:method==='eth_getBalance'?hex(startWei):'0x'+'0'.repeat(64);
   }
   if(method==='eth_call'&&data)data='0x'+data.slice(2).padStart(64,'0');
   calls.push(method);
   return {ok:true,status:200,json:async()=>({jsonrpc:'2.0',id:1,result:data})};
  }
  const kind=pathname.split('/').at(-1),next=searchParams.has('index');
  calls.push(kind+(next?':next':''));
  if(protocol&&kind==='withdrawals')data={items:pathname.endsWith('/11/withdrawals')?[{index:81,validator_index:55,amount:'2000000000',receiver:{hash:A}}]:[],next_page_params:null};
  else if(pathname.endsWith('/tokens/'+T))data={address_hash:T,type:'ERC-20',decimals:'24'};
  else if(kind==='transactions')data={items:history.filter(t=>!omitDebit||t!==extra).map(t=>t.tx).reverse(),next_page_params:null};
  else if(kind==='token-transfers'){
   if(expired&&next)return {ok:false,status:422,json:async()=>({})};
   const item=latePage&&!next?laterTransfer:tokenLogs[next?0:1].item;
   let cursor=lateCursor?{...tokenCursor,block_number:12}:tokenCursor;
   if(batchCursor){
    cursor={index:8,batch_block_hash:laterBlock.hash};
    if(batchCursor==='transaction')cursor.batch_transaction_hash=laterTransfer.transaction_hash;
   }
   data={items:[logConflict?{...item,total:{...item.total,value:'3'}}:item],next_page_params:!next||loop?cursor:null};
  }
  else if(kind==='internal-transactions')data={
   items:traceConflict?[trace,{...trace,from:trace.to,to:trace.from}]:[trace],next_page_params:null
  };
  else if(kind==='token-balances')data=[{token:{address_hash:T,decimals:'24'},value:(advance?laterBalance:expectedDeltas).token}];
  else if(pathname==='/api/v2/addresses/'+A)data={coin_balance:advance?laterBalance.eth:endWei};
  else throw Error('Unexpected indexer request '+pathname);
  return {ok:true,status:200,json:async()=>structuredClone(data)};
 }
 return {fetcher,calls};
}
