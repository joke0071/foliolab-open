import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {parseHistoricalPriceCSV} from '../src/historical-csv.js';
import {executeTransaction} from '../src/transactions.js';

export function annualAttributionFixture({currency='EUR',firstBasis=true,scenario='oracle'}={}){
 const model=blankModel();
 model.settings.autoRefresh=false;
 const provider=createProvider({name:'Testbank',type:'broker'});
 model.providers.push(provider);
 function account(name,type){
  const entry=createAccount({providerId:provider.id,name,type},model);
  model.accounts.push(entry);
  return entry;
 }
 function position(account,name,kind,currency){
  const entry=createPosition({providerId:provider.id,accountId:account.id,name,kind,currency,quantity:0,price:1,...(kind==='etf'?{isin:'IE00BK5BQT80'}:{})},model);
  model.positions.push(entry);
  return entry;
 }
 const depot=account('Wertpapierdepot','securities'),cashAccount=account('Separates Verrechnungskonto','checking');
 const asset=position(depot,'Jahresprobe ETF','etf',currency),cash=position(cashAccount,'EUR-Verrechnung','cash','EUR');
 const book=(id,type,date,fields)=>executeTransaction(model,{id,type,date,...fields});
 const buySell=(id,type,date,price,fields={})=>book(id,type,date,{positionId:asset.id,cashPositionId:cash.id,
  quantity:1,unitPrice:price,feeEUR:0,taxEUR:0,fxRate:'1',...fields});
 book('cash-opening','deposit','2024-12-27',{positionId:cash.id,quantity:1000});
 if(firstBasis)buySell('old-buy','buy','2024-12-30',100,{feeEUR:scenario==='costs'?2:0});
 else book('old-delivery','deliver_in','2024-12-30',{positionId:asset.id,quantity:1,unitPrice:100});
 if(scenario==='costs'){
  book('distribution','dividend','2025-01-02',{positionId:cash.id,quantity:10});
  book('separate-tax','tax','2025-01-03',{positionId:cash.id,quantity:4});
 }
 if(scenario!=='transfer'){
  buySell('year-buy','buy','2025-02-01',140,{feeEUR:scenario==='costs'?3:0});
  buySell('year-sale','sell','2025-03-01',150,{feeEUR:scenario==='costs'?5:0,taxEUR:scenario==='costs'?2:0});
 }
 const prices=(p,start,end)=>{model.priceHistories[p.id]=parseHistoricalPriceCSV(
  'Date,Close\n2024-12-31,'+start+'\n2025-05-01,145\n2025-12-31,'+end,p);};
 prices(asset,120,160);
 let recipient;
 if(scenario==='transfer'){
  const target=account('Zweites Depot','securities');
  recipient=position(target,'Derselbe ETF','etf',currency);
  book('transfer','transfer','2025-05-01',{positionId:asset.id,targetPositionId:recipient.id,quantity:1,unitPrice:42,fxRate:'1'});
  model.openingPositions.find(o=>o.positionId===recipient.id).asOf='2024-12-31';
  prices(recipient,120,160);
 }
 return {model,depot,asset,cash,recipient};
}
