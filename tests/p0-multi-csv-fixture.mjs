import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {ledgerCSV,txid} from './ledger-live-fixture.mjs';
import {krakenCSV,krakenHeaders} from './kraken-ledger-fixture.mjs';
import {bitpandaCSV} from './bitpanda-fixture.mjs';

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
export const six=[depot,flatexCash,kraken(),ledgerFull,bittr,bitpanda];
