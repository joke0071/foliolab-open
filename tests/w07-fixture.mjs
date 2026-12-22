import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';

export const isin='XX0000000010',date='2025-03-31';
export function journal({settled=false}={}){
 const m=blankModel();
 const provider=createProvider({name:'Flatex',type:'broker'});
 m.providers.push(provider);
 const account=createAccount({name:'Depot A',providerId:provider.id,type:'securities',currency:'EUR'},m);
 m.accounts.push(account);
 const p=createPosition({providerId:provider.id,accountId:account.id,name:'Testfonds',kind:'etf',
  isin,quantity:'0',currency:'EUR',price:'50',managementSource:'transactions'},m);
 m.positions.push(p);
 const trade={positionId:p.id,unitPrice:'30',feeEUR:'1',taxEUR:'2'};
 if(settled){
  const cash=createAccount({name:'Verrechnung',providerId:provider.id,type:'checking'},m);
  m.accounts.push(cash);
  const balance=createPosition({providerId:provider.id,accountId:cash.id,name:cash.name,kind:'cash',quantity:'0',currency:'EUR',price:'1'},m);
  m.positions.push(balance);
  executeTransaction(m,{positionId:balance.id,type:'deposit',date:'2025-01-02',quantity:'794'});
  trade.cashPositionId=balance.id;
 }
 executeTransaction(m,{...trade,date:'2025-01-03',quantity:'11',type:'buy'});
 executeTransaction(m,{...trade,date:'2025-01-07',quantity:'1',unitPrice:'42',type:'sell'});
 m.settings.autoRefresh='off';
 return m;
}
export function csv(day='10.02.2025',id='W07-C'){
 return nativeFlatexCSV('depot',[{1:day,2:day,3:isin,4:'Testfonds',5:'2',7:'ORDER Kauf '+isin+' 001234567 Ausf hrung',8:id}]);
}
export const amount=exact=>({exact,raw:exact,state:'exact'});
export function proposal(model,changes=[{}],day=date){
 const bindings={};
 const items=changes.map(({index=0,quantity='12',image=1,status='changed',fields={},...overrides},i)=>{
  const p=model.positions[index],account=model.accounts.find(a=>a.id===p.accountId);
  const provider=model.providers.find(a=>a.id===p.providerId);
  const id=image+'-'+i;
  const type=p.kind==='cash'?(account.cashTerms?.fixedTerm?'fixed':'flex'):p.kind;
  bindings[id]={positionId:p.id,providerId:provider.id,accountId:account.id,isin:p.isin};
  const row={provider:provider.name,account:account.name,type,name:p.name,isin:p.isin,symbol:p.symbol,
   network:p.kind==='crypto'?'Ethereum':null,quantity:amount(quantity),currency:p.currency,
   price:p.kind==='cash'?null:amount('51'),date:day,uncertain:[],...fields};
  return {id,image,coverage:'complete',selected:true,status,issues:[],row,...overrides};
 });
 return {view:{date:day,items,totals:[]},bindings};
}

export const start='2025-01-08',end='2025-03-01',next='2025-04-30',newIsin='XX0000000028';
export const token={type:'crypto',account:'Wallet',name:'Token A',symbol:'AAA',network:'Ethereum',quantity:'1',currency:'EUR'};
export const fund={type:'etf',name:'Testfonds',account:'Depot A',isin,currency:'EUR',price:'50',quantity:'10'};
export function withPrices(model){
 model.settings.autoRefresh='off';
 model.priceHistories[model.positions[0].id]={source:'CSV (selbst geprüft)',currency:'EUR',
  points:[{date:start,total:50},{date:end,total:55},{date,total:57},{date:next,total:58}]};
 return model;
}
