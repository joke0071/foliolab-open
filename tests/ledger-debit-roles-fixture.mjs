// Synthetic draws on three independent account scopes, without any chain lookup.
import {ledger,csvFile} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
const row=(currency,hour,hash,type,amount,fee='')=>({
 'Currency Ticker':currency,'Account xpub':'synthetic-'+(currency==='LINK'?'ETH':currency),
 'Operation Date':'2008-03-02T0'+hour+':00:00.000Z','Operation Hash':hash.repeat(64),
 'Operation Type':type,'Operation Amount':amount,'Operation Fees':fee
});
export const xrpIn=row('XRP',1,'a','IN','70');
export const xrpOut=row('XRP',2,'b','OUT','12.000023','0.000023');
export const xrpFailed={...row('XRP',3,'c','OUT','0.000023','0.000023'),Status:'Failed'};
export const btcIn=row('BTC',1,'4','IN','3');
export const btcOut=row('BTC',2,'5','OUT','1.003','0.003');
export const linkIn=row('LINK',1,'6','IN','20');
export const ethIn=row('ETH',1,'7','IN','2');
export const linkOut=row('LINK',2,'8','OUT','3.4');
export const gas=row('ETH',2,'8','FEES','0.002','0.002');
export const incoming=csvFile('exchange.csv',krakenCSV([
 {time:'2008-03-02 03:00:00',type:'deposit',subtype:'',asset:'BTC',amount:'1',fee:'0',balance:'1',feecurrency:'BTC'},
]));
export const source=rows=>ledger('wallet.csv',rows);
export const combined=()=>[source([btcIn,linkIn,ethIn,xrpIn,gas,xrpOut,xrpFailed,linkOut,btcOut]),incoming];
