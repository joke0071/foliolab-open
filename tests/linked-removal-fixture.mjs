import {blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

export function linkedRemovalFixture(){
 const model=blankModel();
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'bank',name:'Testbank',type:'broker'}));
 for(const [id,name,type] of [['empty-account','Leeres Depot','securities'],['depot','Testdepot','securities'],
  ['bank-account','Verrechnungskonto','checking']])model.accounts.push(createAccount({id,name,type,providerId:'bank'},model));
 for(const [id,name,kind,accountId] of [['empty','Leere Position','other','depot'],['asset','Test-ETF','etf','depot'],
  ['retained','Zweiter ETF','etf','depot'],['cash','EUR Guthaben','cash','bank-account']]){
  model.positions.push(createPosition({id,name,kind,accountId,providerId:'bank',currency:'EUR',quantity:'0',price:1},model));
 }
 const defi={providerId:'bank',accountId:'depot',kind:'crypto',currency:'EUR',quantity:'0',price:1};
 model.positions.push(createPosition({...defi,id:'defi-base',name:'Test-Token'},model));
 model.positions.push(createPosition({...defi,id:'defi-child',name:'Gebundener Test-Token',representedByPositionId:'defi-base',
  economicRole:'collateral',valuationMode:'excluded',archived:true},model));
 model.positions.push(createPosition({...defi,id:'defi:second',name:'Zweiter <Synthetik-Token>',representedByPositionId:'defi-base',
  economicRole:'wrapped'},model));
 for(const booking of [
  {id:'cash-opening',positionId:'cash',type:'deposit',date:'2025-01-01',quantity:'200',opening:{boundary:'start'}},
  {id:'asset-opening',positionId:'asset',type:'deliver_in',date:'2025-01-01',quantity:'1',opening:{boundary:'start',costBasisEUR:'3',marketValueEUR:'4'}},
  {id:'asset-buy',positionId:'asset',type:'buy',date:'2025-01-02',quantity:'2',unitPrice:'10',cashPositionId:'cash',feeEUR:'2',taxEUR:'1'},
  {id:'other-buy-1',positionId:'retained',type:'buy',date:'2025-01-03',quantity:'2',unitPrice:'5',cashPositionId:'cash'},
  {id:'other-buy-2',positionId:'retained',type:'buy',date:'2025-01-04',quantity:'3',unitPrice:'8',cashPositionId:'cash'},
  {id:'asset-sale',positionId:'asset',type:'sell',date:'2025-01-05',quantity:'2',unitPrice:'20',cashPositionId:'cash',feeEUR:'1'},
  {id:'other-sale',positionId:'retained',type:'sell',date:'2025-01-06',quantity:'3',unitPrice:'10',cashPositionId:'cash'},
 ])executeTransaction(model,booking);
 return model;
}
