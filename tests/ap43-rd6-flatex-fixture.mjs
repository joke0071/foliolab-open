import {inspectCSVBytes} from '../src/csv-intake.js';
import {executeTransaction} from '../src/transactions.js';
import {blankModel,createAccount,createPosition,createProvider} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';

// Invented Classic Depot12/Konto10 statements. No values are derived from private exports.
export const isin='ZZ00RDTEST01';
export const otherIsin='ZZ00RDTEST02';
export const order='700000002';
export const otherOrder='700000004';
const buy=`ORDER Kauf ${isin} ${order}`;
const previousBuy=`ORDER Kauf ${isin} 700000001`;
const sell=`ORDER Verkauf ${isin} 700000003`;
const depot=(ref,details,quantity,price,day='06.02.2001',valueDay='08.02.2001')=>({
 1:day,2:valueDay,3:isin,4:'Synthetischer RD.6 Testfonds',5:quantity,7:details,8:ref,9:price,12:'RD6-TEST-DEPOT',
});
const cash=(ref,details,amount,day='06.02.2001',valueDay='08.02.2001')=>({
 0:day,1:valueDay,4:details,5:ref,6:amount,9:'RD6-TEST-KONTO',
});
const files=(executions,movements)=>[['depot',executions],['account',movements]].map(([type,rows])=>({
 name:type==='depot'?'RD6-Depot.csv':'RD6-Konto.csv',mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV(type,rows)),
}));
export const rd6Documents=inputs=>inputs.map(({name,buffer})=>inspectCSVBytes(buffer,{name}));

const prior=files([depot('D-PRIOR',previousBuy,'1,25','8','02.02.2001','03.02.2001')],[
 cash('C-OPEN','Einzahlung Teststart','100','01.02.2001','01.02.2001'),
 cash('C-PRIOR',previousBuy,'-10','02.02.2001','03.02.2001'),
]);
export const rd6Baseline=()=>planBookingFileSelection(blankModel(),rd6Documents(prior),{}).draft;

const execution=depot('D-BUY',buy,'2,375','8');
const settlement=cash('C-SETTLEMENT',buy,'-19');
const funding=(security=isin,reference=order,amount='19')=>
 cash('C-FUNDING',`Kauf ${security} ${reference}`,amount,'07.02.2001','08.02.2001');
const fills=[depot('D-FILL-1',buy,'0,75','8'),depot('D-FILL-2',buy,'1,625','12')];
const fillSettlement=cash('C-SETTLEMENT',buy,'-26,25');
const reverseDepot=depot('D-CANCEL',`Storno ${buy}`,'-2,375','8','09.02.2001','10.02.2001');
const reverseCash=cash('C-CANCEL',`Storno ${buy}`,'19','09.02.2001','10.02.2001');
const lotOut=depot('D-LOT-OUT',`Erträgnisausschüttung ${isin}`,'-2,375','8');
const lotIn=depot('D-LOT-IN',`Erträgnisausschüttung ${isin}`,'2,375','8');
const accrualLot={...depot('D-ACCRUAL',`Thesaurierung ${otherIsin}`,'-0,4','11'),3:otherIsin};
const accrualTax=cash('C-ACCRUAL-TAX',`KESt ${otherIsin}`,'-0,625');

export function rd6AccrualPairing(){
 const movement=(ref,quantity)=>depot(ref,`Thesaurierung ${isin}`,quantity,'');
 // Independently stipulated source-event pairs. They carry no historic lot or cost references.
 const pairs=[
  [movement('ACCRUAL-OUT-A','-1,25'),movement('ACCRUAL-IN-A','1,25')],
  [movement('ACCRUAL-OUT-B','-1,25'),movement('ACCRUAL-IN-B','1,25')],
 ];
 const [[outA,inA],[outB,inB]]=pairs;
 const exported=[outA,outB,inB],tax=[cash('C-PAIRING-TAX',`KESt ${isin}`,'-0,5')];
 return {
  csv:files(exported,tax),
  confirmedProjection:files([...exported,inA],tax),
  pairReferences:pairs.map(pair=>pair.map(row=>row[8])),
 };
}

export const rd6Cases={
 pair:files([execution],[settlement]),
 funding:files([execution],[settlement,funding()]),
 lateFunding:files([execution],[settlement,{...funding(),0:'09.02.2001',1:'09.02.2001'}]),
 explicitDeposit:files([execution],[settlement,cash('C-FUNDING','Einzahlung Test-Sparplan extern','19','07.02.2001','08.02.2001')]),
 separateFee:files([execution],[
  {...settlement,4:'Kauf '+isin+' '+order,6:'-19,75'},
  cash('C-SEPARATE','Depotgebühr Test','-0,75','07.02.2001','08.02.2001'),
 ]),
 opaqueDifference:files([execution],[{...settlement,6:'-19,75'}]),
 foreignOrder:files([execution],[settlement,funding(isin,otherOrder)]),
 foreignIsin:files([execution],[settlement,funding(otherIsin,order)]),
 fills:files(fills,[fillSettlement]),
 fundedFills:files(fills,[fillSettlement,funding(isin,order,'26,25')]),
 cancellation:files([execution,reverseDepot],[settlement,reverseCash]),
 fundedCancellation:files([execution,reverseDepot],[settlement,funding(),reverseCash]),
 taxLotHold:files([execution,lotOut,{...lotIn,1:'07.02.2001'}],[settlement]),
 standaloneTax:files([execution],[settlement,accrualTax]),
 unpairedAccrualTax:files([execution,accrualLot],[settlement,accrualTax]),
 control:files([execution,lotOut,lotIn,depot('D-SELL',sell,'-1,5','12','12.02.2001','14.02.2001')],[
  settlement,
  cash('C-FEE','Depotgebühr Test','-0,37500001','08.02.2001','08.02.2001'),
  cash('C-TAX','KESt Test','-0,125','08.02.2001','08.02.2001'),
  cash('C-DISTRIBUTION',`Erträgnisausschüttung ${isin}`,'1,5','08.02.2001','08.02.2001'),
  cash('C-IN','Überweisungseingang Test','5,25','09.02.2001','09.02.2001'),
  cash('C-OUT','Überweisungsausgang Test','-3','10.02.2001','10.02.2001'),
  cash('C-SELL',sell,'18','12.02.2001','14.02.2001'),
 ]),
};

const openCredit='Flatex-Gutschrift mit Kaufreferenz: Herkunft und Gegenbuchung sind offen.';
export const rd6HoldReasons={
 funding:openCredit,
 lateFunding:openCredit,
 foreignOrder:openCredit,
 foreignIsin:openCredit,
 fundedFills:openCredit,
 cancellation:'Flatex-Quellereignis benötigt einen gesonderten Abgleich.',
 fundedCancellation:openCredit,
 taxLotHold:'Steuerliche Depotumbuchung ist ohne mengenneutralen Gegenbeleg offen.',
 unpairedAccrualTax:'Steuerliche Depotumbuchung ist ohne mengenneutralen Gegenbeleg offen.',
};

export const mixedActionFiles=(details='Split 1:2 mit Barausgleich',movement='Einzahlung Spitzenausgleich')=>files([
 depot('MIX-OUT',details,'-1,25','0'),
 depot('MIX-IN','Split 1:2','2,5','0')
],[cash('MIX-CASH',movement,'2,30')]);
export const filesForMixedFollowup=()=>files([
 depot('MIX-SELL',sell,'-1','8','09.02.2001','09.02.2001')
],[
 cash('MIX-SETTLE',sell,'8','09.02.2001','09.02.2001'),
 cash('INDEPENDENT','Zinsgutschrift','1','10.02.2001','10.02.2001')
]);

export const boundaryCash=files([],[
 cash('BOUNDARY','Einzahlung Testkonto','100','05.02.2001','05.02.2001')
])[1];
export function boundaryPortfolio(boundary){
 const model=blankModel();
 model.providers.push(createProvider({id:'broker',name:'Flatex Synthetic'}));
 model.accounts.push(createAccount({id:'account',providerId:'broker',name:'EUR',type:'checking',currency:'EUR'},model));
 model.positions.push(createPosition({id:'money',providerId:'broker',accountId:'account',name:'EUR',kind:'cash',quantity:0,price:1},model));
 executeTransaction(model,{type:'deposit',positionId:'money',date:'2001-02-05',quantity:'100',opening:{boundary}});
 return model;
}

export function sameDayOrders(saleFirst,reverse=false,ambiguous=false){
 const [buyId,sellId]=saleFirst?['00002','00001']:['00001','00002'];
 const trades=[depot(buyId,buy,'2','10'),depot(sellId,sell,'-1','13')];
 const funds=[cash('OPEN','Einzahlung Testkonto','100','05.02.2001','05.02.2001'),cash('C-BUY',buy,'-20'),cash('C-SELL',sell,'13')];
 if(ambiguous){
  trades.push(depot('00003',previousBuy,'2','15'));
  funds.push(cash('C-OTHER',previousBuy,'-30'));
 }
 return reverse?files(trades.reverse(),funds.reverse()).reverse():files(trades,funds);
}
