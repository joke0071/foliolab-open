import {executeTransaction} from '../src/transactions.js';
import {fixture} from './flatex-net-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';

export const distributionDetail='Erträgnisausschüttung SYN-FONDS';
export const distributionReference='SYN-CASH-DISTRIBUTION';
export function distributionFile(changes={}){
 return {
  name:'synthetic-classic-cash.csv',
  text:nativeFlatexCSV('account',[{4:distributionDetail,5:distributionReference,6:'7,45',...changes}])
 };
}

export function distributionPortfolio(){
 const {model,assignments}=fixture();
 model.settings.autoRefresh=false;
 for(const trade of [
  {type:'buy',date:'1998-12-01',quantity:'2',unitPrice:'10',feeEUR:'1'},
  {type:'buy',date:'1998-12-02',quantity:'3',unitPrice:'12',feeEUR:'0'},
  {type:'sell',date:'1998-12-03',quantity:'3',unitPrice:'15',feeEUR:'0'}
 ])executeTransaction(model,{...trade,positionId:'etf',taxEUR:'0',fxRate:'1'});
 return {model,assignments};
}

export const distributionOracle={
 cash:'107.45',units:'2',costBasis:'24',realized:'12',
 lots:[{date:'1998-12-02',quantityExact:'2',costBasisExact:'24'}]
};
