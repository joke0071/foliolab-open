import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {credit,purchase,stake,reward} from './ap43-rd4-fixture.mjs';

export const fiatPlaceholder={...credit,'Amount Asset':'N/A'};
export const oneBuy={...purchase,'Amount Asset':'1','Amount Fiat':'100',Fee:'0','Fee asset':'-'};
export const badCrypto={...oneBuy,'Amount Asset':'N/A'};
export const lateBuy={...oneBuy,'Transaction ID':'RD4-AUDIT-LATE',Timestamp:'2017-02-07T08:38:12Z'};
export const firstReward={...reward,'Transaction ID':'RD4-AUDIT-GAP',Asset:'BNB','Product ID':'RD4-BNB','Amount Asset':'N/A',
 Timestamp:'2017-02-03T08:38:12Z',Fee:'0','Tax Fiat':'0',omitTax:false};
export const exactReward={...firstReward,'Transaction ID':'RD4-AUDIT-NET',Timestamp:'2017-02-04T08:38:12Z','Amount Asset':'0.5'};
export const bnbStake={...stake,'Transaction ID':'RD4-AUDIT-STAKE',Timestamp:'2017-02-06T08:38:12Z',
 Asset:'BNB','Product ID':'RD4-BNB','Amount Asset':'0.25'};
export const bnbSale={...oneBuy,'Transaction ID':'RD4-AUDIT-SALE',Timestamp:'2017-02-06T08:38:12Z','Transaction Type':'sell',
 'In/Out':'incoming',Asset:'BNB','Product ID':'RD4-BNB','Amount Asset':'0.25','Amount Fiat':'7'};
export const unresolvedFiat={...credit,'Transaction ID':'RD4-AUDIT-NET-MISSING',Timestamp:'2017-02-02T07:38:12Z',
 'Amount Fiat':'100',Fee:'85','Fee asset':'EUR'};
export const laterFiat={...fiatPlaceholder,'Amount Fiat':'95'};
export const cryptoCredit={...exactReward,'Transaction ID':'RD4-AUDIT-DEPOSIT','Transaction Type':'deposit','Tax Fiat':'0'};
export const nativeTransfer={...cryptoCredit,'Transaction ID':'RD4-AUDIT-TRANSFER','Transaction Type':'transfer'};
export const custodyDeposit={...cryptoCredit,'Transaction ID':'RD4-AUDIT-CUSTODY',Asset:'ETH','Product ID':'RD4-ETH',
 Timestamp:'2017-02-10T08:38:12Z'};
export const earlyCash={...credit,'Transaction ID':'RD4-AUDIT-EARLY-CASH','Amount Fiat':'100'};
export const replayLateCash={...credit,'Transaction ID':'RD4-AUDIT-LATE-CASH',Timestamp:'2017-02-10T08:38:12Z'};
export const replayLateBuy={...oneBuy,'Transaction ID':'RD4-AUDIT-LATE-BUY',Timestamp:'2017-02-11T08:38:12Z','Amount Fiat':'80'};
export const replayLateSale={...oneBuy,'Transaction ID':'RD4-AUDIT-LATE-SELL',Timestamp:'2017-02-12T08:38:12Z',
 'Transaction Type':'sell','In/Out':'incoming','Amount Asset':'0.5','Amount Fiat':'50'};

export function manualPositions(entries){
 const model=blankModel(),providerId='rd4-audit-provider';
 model.providers.push(createProvider({id:providerId,name:'Bitpanda Audit',type:'other'}));
 for(const {id,currency='EUR',name=id,quantity='0',openingDate,boundary='start',costBasisExact=null} of entries){
  const cash=id==='cash',accountId='rd4-audit-'+id;
  model.accounts.push(createAccount({id:accountId,providerId,name,type:cash?'checking':'exchange',currency},model));
  model.positions.push(createPosition({id,name:cash?'EUR':'ETH',providerId,accountId,currency,kind:cash?'cash':'crypto',
   symbol:cash?'EUR':'ETH',coinId:cash?'':'ethereum',quantityExact:openingDate?'0':quantity,price:cash?1:0},model));
  if(openingDate)executeTransaction(model,{type:cash?'deposit':'deliver_in',positionId:id,quantity,
   date:openingDate,opening:{boundary,costBasisEUR:costBasisExact}});
 }
 return model;
}
export const manualEarn=()=>manualPositions([
 {id:'spot',name:'Spot',quantity:'2',openingDate:'2017-02-01',costBasisExact:'200'},
 {id:'earn',name:'Umbenannter Bestand',quantity:'0.25',openingDate:'2017-02-02',costBasisExact:'25'},
]);
