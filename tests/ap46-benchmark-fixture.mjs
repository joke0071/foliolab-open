import {blankModel,createProvider,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {parseHistoricalPriceCSV} from '../src/historical-csv.js';

export const benchmarkDates=['2026-11-27','2026-11-30','2026-12-01'];
export const benchmarkOracle={portfolio:110/100*231/210*100,reference:121,lagging:120,spread:1};
export function benchmarkCsv({end=121,name='Synthetic World',symbol='VWCE',mic='XETR',isin='IE00BK5BQT80',
 currency='EUR',type='TotalReturn',gap=false,fx=true}={}){
 const listing=[name,symbol,mic,isin,currency].join(';');
 return 'Date;'+type+';Name;Ticker;MIC;ISIN;Currency'+(currency==='EUR'?'':';EURPerUnit;FXDate')+'\n'+
  benchmarkDates.flatMap((date,i)=>gap&&i===1?[]:[date+';'+[100,110,end][i]+';'+listing+
   (currency==='EUR'?'':fx||i!==1?';0.9;'+date:';;')]).join('\n');
}
export function benchmarkPortfolio({unvaluedFlow=false}={}){
 const model=blankModel();
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'benchmark-broker',name:'Synthetic broker',type:'broker'}));
 for(const [id,symbol] of [['existing','OLD'],['incoming','NEW']]){
  model.positions.push(createPosition({id,providerId:'benchmark-broker',name:symbol,kind:'etf',symbol,
   exchange:'Xetra',mic:'XETR',currency:'EUR',quantity:0,price:0},model));
 }
 const [start,boundary,end]=benchmarkDates;
 executeTransaction(model,{type:'deliver_in',positionId:'existing',date:start,quantity:'1',
  opening:{boundary:'start',marketValueEUR:'100'}});
 executeTransaction(model,{type:'deliver_in',positionId:'incoming',date:boundary,quantity:'1',
  ...(unvaluedFlow?{unitPrice:'100'}:{opening:{boundary:'end',marketValueEUR:'100'}})});
 model.openingPositions.find(row=>row.positionId==='incoming').asOf=start;
 model.priceHistories.existing=parseHistoricalPriceCSV('Date;Close\n'+start+';100\n'+boundary+';110\n'+end+';121',model.positions[0]);
 model.priceHistories.incoming=parseHistoricalPriceCSV('Date;Close\n'+boundary+';100\n'+end+';110',model.positions[1]);
 return model;
}
