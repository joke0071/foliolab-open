import {blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {parseHistoricalPriceCSV} from '../src/historical-csv.js';
import {cashMoveDraft} from '../src/cash-transfer.js';
import {executeTransaction} from '../src/transactions.js';

export const friday='2026-11-27',saturday='2026-11-28',sunday='2026-11-29',monday='2026-11-30';
export const xetraSessions=[friday,monday];
export const weekendReferenceName='Synthetische VWCE-Referenz';
export function weekendBenchmarkCsv(type){
 return [`Date;${type};Name;Ticker;MIC;ISIN;Currency`,
  ...xetraSessions.map((date,index)=>`${date};${[200,240][index]};${weekendReferenceName};VWCE;XETR;IE00BK5BQT80;EUR`)].join('\n');
}

export function weekendPortfolio(scenario){
 const model=blankModel();
 model.settings.autoRefresh=false;
 const providerId='weekend-provider';
 model.providers.push(createProvider({id:providerId,name:'Synthetischer Anbieter',type:'broker'}));
 for(const [id,name] of [['cash-a','Geldkonto A'],['cash-b','Geldkonto B']]){
  const account=createAccount({id:id+'-account',name,providerId,type:'checking',currency:'EUR'},model);
  model.accounts.push(account);
  model.positions.push(createPosition({id,name,providerId,accountId:account.id,kind:'cash',currency:'EUR',quantity:0,price:1},model));
 }
 const xetraOnly=scenario==='unvalued';
 const asset=createPosition({id:'asset',name:'Synthetische Anlage',providerId,currency:'EUR',quantity:0,price:0,
  ...(xetraOnly?{kind:'etf',symbol:'TEST',exchange:'Xetra',mic:'XETR'}:{kind:'crypto',symbol:'BTC'})
 },model);
 model.positions.push(asset);
 executeTransaction(model,{type:'deliver_in',positionId:asset.id,date:friday,quantity:'1',
  opening:{boundary:'start',marketValueEUR:'80'}});
 executeTransaction(model,{type:'deposit',positionId:'cash-a',date:friday,quantity:'20',
  opening:{boundary:'start',marketValueEUR:'20'}});
 model.openingPositions.find(opening=>opening.positionId==='cash-b').asOf=friday;
 // Weekend observations in the proved case belong only to the synthetic crypto position.
 const prices=xetraOnly?[[friday,80],[monday,106]]:[[friday,80],[saturday,90],[sunday,96],[monday,106]];
 model.priceHistories[asset.id]=parseHistoricalPriceCSV(['Date;Close',...prices.map(point=>point.join(';'))].join('\n'),asset);
 if(scenario==='internal')return cashMoveDraft(model,{fromId:'cash-a',toId:'cash-b',quantity:'10',date:saturday});
 executeTransaction(model,scenario==='unvalued'?{type:'deposit',positionId:'cash-a',date:saturday,quantity:'50'}:
  {type:'deposit',positionId:'cash-b',date:saturday,quantity:'50',opening:{boundary:'end',marketValueEUR:'50'}});
 return model;
}
