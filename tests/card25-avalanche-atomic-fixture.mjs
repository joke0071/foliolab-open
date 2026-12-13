// Fixed synthetic wire vectors encoded independently with Python struct.pack
// (>H32sI32sIQQII20s). Native balance observations below are separate literals.
export const C='0427d4b22a2a78bcddd456742caf91b56badbff985ee19aef14573e7343fd652';
export const P='0'.repeat(64);
export const AVAX='21e67317cbc4be2aeb00677ad6462778a8f52274b9d605df2591b23027a87dff';
export const C_OWNER='cc'.repeat(20),P_OWNER='aa'.repeat(20);
const C_EXPORT='0x000011111111111111111111111111111111111111111111111111111111111111110000000021e67317cbc4be2aeb00677ad6462778a8f52274b9d605df2591b23027a87dff00000007002000000000000100000000000000000000000100000001aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const P_EXPORT='0x000022222222222222222222222222222222222222222222222222222222222222220000000321e67317cbc4be2aeb00677ad6462778a8f52274b9d605df2591b23027a87dff00000007fffffffffffffff100000000000000000000000100000001aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

export function atomicCase(direction='C-to-P'){
 const forward=direction==='C-to-P',from=forward?C:P,to=forward?P:C;
 const outputIndex=forward?0:3,transactionId=(forward?'11':'22').repeat(32),importId='33'.repeat(32);
 const anchors={
  [from]:{networkID:'1',chainId:from,blockHeight:'9007199254740100',blockHash:'44'.repeat(32),
   finality:'finalized',source:'synthetic export block',timestamp:'2026-01-01T00:01:00.000Z'},
  [to]:{networkID:'1',chainId:to,blockHeight:'19',blockHash:'55'.repeat(32),
   finality:'finalized',source:'synthetic import block',timestamp:'2026-01-02T00:01:00.000Z'}
 };
 const observation=(kind,chainId,counterpartyChainId,txid,amountBaseUnits,amountAtomic)=>{
  const {blockHeight,blockHash}=anchors[chainId],ownerId=chainId===C?C_OWNER:P_OWNER;
  return {kind,networkID:'1',chainId,counterpartyChainId,txid,blockHeight,blockHash,finality:'finalized',
   source:'synthetic '+kind+' transaction',wallet:{ownerId,assetId:AVAX,decimals:chainId===C?18:9,amountBaseUnits},
   fee:{txid,ownerId,assetId:AVAX,amountAtomic,source:'synthetic '+kind+' fee receipt'}};
 };
 return {scope:{networkID:'1',cOwnerId:C_OWNER,pAddress:'P-avax142424242424242424242424242424242gukazp'},
  anchors,observedAt:'2026-01-03T00:00:00.000Z',observations:[
   {...observation('export',from,to,transactionId,forward?'9007199254741000000000000':'18446744073709551603',forward?'7':'2'),
    baseOutputCount:outputIndex,exportedUTXOs:[forward?C_EXPORT:P_EXPORT]},
   {...observation('import',to,from,importId,forward?'9007199254740990':'18446744073709551596000000000',forward?'3':'5'),
    importedInputs:[{transactionId,outputIndex,assetId:AVAX,amountAtomic:forward?'9007199254740993':'18446744073709551601'}]}
  ]};
}

export const END_BALANCES={
 'C-to-P':{[C]:'19990992800745259000000000000',[P]:'20009007199254740990'},
 'P-to-C':{[P]:'1553255926290448397',[C]:'38446744073709551596000000000'}
};

export function independentStreams(direction){
 // Independent checkpoint literals, never copied from the transaction under test.
 const [from,to]=direction==='C-to-P'?[C,P]:[P,C];
 const checkpoints=[
  {chainId:from,blockHeight:'9007199254740100',blockHash:'44'.repeat(32)},
  {chainId:to,blockHeight:'19',blockHash:'55'.repeat(32)}
 ];
 const streams=checkpoints.map(({chainId,blockHeight,blockHash})=>({
  network:'avalanche',chainId,accountId:chainId===C?C_OWNER:P_OWNER,assetId:AVAX,decimals:chainId===C?18:9,
  throughBlock:blockHeight,
  opening:{quantityBaseUnits:chainId===C?'20000000000000000000000000000':'20000000000000000000',
   beforeBlock:blockHeight,source:'synthetic opening state'},
  coverage:{status:'verified',fromBlock:blockHeight,toBlock:blockHeight,tipHash:blockHash,source:'synthetic isolated block'}
 }));
 const ending=streams.map(({chainId,accountId,assetId,decimals,throughBlock,coverage})=>({
  network:'avalanche',chainId,accountId,assetId,decimals,blockHeight:throughBlock,blockHash:coverage.tipHash,
  quantityBaseUnits:END_BALANCES[direction][chainId],source:'synthetic independent end state'
 }));
 return {streams,ending};
}
