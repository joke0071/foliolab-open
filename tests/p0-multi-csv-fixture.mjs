import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {ledgerCSV,txid} from './ledger-live-fixture.mjs';
import {krakenCSV,krakenHeaders} from './kraken-ledger-fixture.mjs';
import {bitpandaCSV} from './bitpanda-fixture.mjs';
import {blankModel,createAccount,createPosition,createProvider} from '../src/model.js';

export const csvFile=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
const at=hour=>'2025-01-01T'+String(hour).padStart(2,'0')+':00:00.000Z';
const hash=value=>value.repeat(64);
const order='ORDER Kauf IE00SYNTH001 001234567 Ausf hrung';
export const depot=csvFile('Flatex-Depot.csv',nativeFlatexCSV('depot',[{5:'2',7:order,9:'10'}]));
export const flatexCash=csvFile('Flatex-Konto.csv',nativeFlatexCSV('account',[
 {0:'01.01.1999',1:'01.01.1999',4:'Einzahlung Girokonto',5:'FUNDING',6:'100'},
 {4:order,6:'-21,75000001'},
]));
export const kraken=(withHash=true,currency='EUR')=>csvFile('Kraken.csv',krakenCSV([
 {refid:'fund',time:'2025-01-01 01:00:00',type:'deposit',asset:currency,subclass:'fiat',amount:'100',balance:'100',feecurrency:currency},
 {refid:'trade',time:'2025-01-01 02:00:00',type:'trade',asset:currency,subclass:'fiat',amount:'-60',balance:'40',feecurrency:currency},
 {refid:'trade',time:'2025-01-01 02:00:00',type:'trade',asset:'ETH',amount:'3',balance:'3',feecurrency:'ETH'},
 {refid:'withdraw',time:'2025-01-01 03:00:00',type:'withdrawal',asset:'ETH',amount:'-2',fee:'0.01',balance:'0.99',feecurrency:'ETH',txhash:withHash?hash('f'):undefined},
].map(row=>({subtype:'',fee:'0',...row})),withHash?[...krakenHeaders,'txhash']:krakenHeaders));
export const ethIn={
 'Operation Date':at(4),'Currency Ticker':'ETH','Operation Amount':'2','Operation Hash':hash('f'),
};
export const reward={
 'Operation Date':at(7),'Currency Ticker':'BTC','Operation Type':'REWARD',
 'Operation Amount':'0.0003','Operation Fees':'0','Operation Hash':hash('d'),
};
export const ledger=(name,rows)=>csvFile(name,ledgerCSV(rows));
export const solanaOpening={
 'Operation Date':at(1),'Currency Ticker':'SOL','Account xpub':'1'.repeat(31)+'2',
 'Operation Amount':'0.000000001','Operation Fees':'0','Operation Hash':'1'.repeat(63)+'2',
};
export const failedSolanaFee={
 ...solanaOpening,'Operation Date':'2025-01-03T03:00:00.000Z',Status:'Failed','Operation Type':'FEES',
 'Operation Amount':'0.000005001','Operation Fees':'0.000005001','Operation Hash':'1'.repeat(63)+'3',
};
export const ledgerFull=ledger('Ledger-Live.csv',[{'Operation Amount':'0.0248'},ethIn,reward]);
export const bittr=csvFile('Bittr.csv',
 'Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp\n'+
 ['500,9,0.0125,0.0001,0.0124','300,5,0.0125,0.0001,0.0124'].map((fields,i)=>
  'EUR,'+fields+','+txid+',2025-01-01 11:0'+i+':00Z').join('\n'));
export const bitpanda=csvFile('Bitpanda.csv',bitpandaCSV([{
 'Transaction ID':'PANDA-REWARD',Timestamp:at(1),'Amount Fiat':'50','Amount Asset':'0.125',
 Asset:'ETH','Product ID':'ETH','Transaction Type':'reward','In/Out':'incoming',Fee:'0','Fee asset':'EUR',
}]));
export const bitpandaCreditRow={
 'Transaction ID':'SYN-BP-EUR-CREDIT',Timestamp:at(2),'Transaction Type':'deposit','In/Out':'incoming',
 'Asset class':'Fiat',Asset:'EUR','Amount Fiat':'100.75','Amount Asset':'100.5','Asset market price':'1',
 'Product ID':'-',Fee:'0.25','Fee asset':'EUR','Tax Fiat':'-',
};
export const bitpandaDependentPurchase={
 'Transaction ID':'SYN-BP-DEPENDENT-BUY',Timestamp:at(3),'Transaction Type':'buy','In/Out':'outgoing',
 Asset:'ETH','Amount Fiat':'100','Amount Asset':'0.5','Product ID':'SYN-BP-ETH',Fee:'0','Fee asset':'EUR',
};
export const bitpandaCreditFile=(rows=[bitpandaCreditRow,bitpandaDependentPurchase])=>
 csvFile('Bitpanda-Synthetic-Credit.csv',bitpandaCSV(rows));
export function bitpandaCreditWallet(){
 const model=blankModel();
 model.providers.push(createProvider({id:'synthetic-bp',name:'Bitpanda'}));
 model.accounts.push(createAccount({id:'synthetic-eur',providerId:'synthetic-bp',name:'Synthetic EUR',type:'checking',currency:'EUR'},model));
 model.positions.push(createPosition({id:'synthetic-cash',providerId:'synthetic-bp',accountId:'synthetic-eur',
  name:'Synthetic cash',kind:'cash',symbol:'EUR',currency:'EUR',price:1,managementSource:'transactions'},model));
 return model;
}
export const six=[depot,flatexCash,kraken(),ledgerFull,bittr,bitpanda];

// An unbacked gross debit must not consume the principal, its fee or the later receipt.
export function independentWalletFile(){
 const debit={'Currency Ticker':'AVAX','Operation Type':'OUT','Operation Hash':hash('b'),
  'Operation Amount':'3','Operation Fees':'0.1'};
 return ledger('Independent.csv',[{},debit,{...debit,'Operation Type':'IN','Operation Fees':'0',
  'Operation Hash':hash('c'),'Operation Date':'2025-01-02T12:00:00.000Z'}]);
}

// Date-ordered movements around an unresolved transfer. The second receipt
// must neither fund the earlier debit nor erase the missing counterparty.
export function deferredPair(walletOut=false){
 const later={...ethIn,'Operation Date':at(8),'Operation Hash':hash('9'),'Operation Amount':'0.5'};
 if(!walletOut)return [ledger('ETH.csv',[later,ethIn]),kraken(false)];
 const wallet=ledger('ETH.csv',[later,{...ethIn,'Operation Date':at(1),'Operation Amount':'3','Operation Hash':hash('3')},
  {...ethIn,'Operation Date':at(2),'Operation Type':'OUT','Operation Amount':'2.01','Operation Fees':'0.01'}]);
 const exchange=csvFile('Kraken.csv',krakenCSV([
  {time:'2025-01-01 03:00:00',type:'deposit',subtype:'',asset:'ETH',amount:'2',fee:'0',balance:'2',feecurrency:'ETH'},
  {time:'2025-01-01 05:00:00',refid:'convert',type:'trade',asset:'ETH',amount:'-1',fee:'0',balance:'1',feecurrency:'ETH'},
  {time:'2025-01-01 05:00:00',refid:'convert',type:'trade',asset:'EUR',subclass:'fiat',amount:'12',fee:'0',balance:'12',feecurrency:'EUR'},
 ]));
 return [wallet,exchange];
}
