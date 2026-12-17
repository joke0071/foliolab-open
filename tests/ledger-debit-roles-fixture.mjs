// Synthetic draws on three independent account scopes, without any chain lookup.
import {ledger,csvFile,solanaOpening} from './p0-multi-csv-fixture.mjs';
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

// A held redemption prevents the next ETH debit. Its gas and the LINK
// movements have their own verifiable amounts and separate source roles.
export function linkChain(){
 const receipt=row('ETH',3,'9','IN','5','0.01');
 const token={...receipt,'Currency Ticker':'stETH','Operation Type':'OUT','Operation Amount':'4','Operation Fees':''};
 const debit=row('ETH',4,'a','OUT','6','0.002');
 const transfer=row('LINK',5,'b','OUT','2.5');
 const network=row('ETH',5,'b','FEES','0.004','0.004');
 const credits=[row('LINK',6,'c','IN','1'),row('LINK',7,'d','IN','3','0'),
  row('LINK',8,'e','IN','4'),row('LINK',9,'f','IN','2','0')];
 return [linkIn,ethIn,linkOut,gas,receipt,token,debit,transfer,network,...credits];
}
export function linkedExchange(){
 const move=(type,time,amount,balance)=>({type,time:'2008-03-02 '+time+':00',refid:'chain-'+time,subtype:'',
  asset:'LINK',amount,fee:'0',balance,feecurrency:'LINK'});
 return csvFile('trades.csv',krakenCSV([move('deposit','04:01','10','10'),move('withdrawal','05:30','-1','9'),
  move('withdrawal','06:30','-3','6'),move('withdrawal','07:30','-4','2'),move('withdrawal','08:30','-2','0')]));
}

export const opening={...solanaOpening,'Operation Amount':'9'};
export const out={...opening,'Operation Type':'OUT','Operation Hash':'1'.repeat(63)+'7',
 'Operation Date':'2025-01-02T01:00:00.000Z','Operation Amount':'2.00001','Operation Fees':'0.00001'};
export const wallet=source([opening,out]);
export const receipt={refid:'synthetic-sol',time:'2025-01-02 01:10:00',subtype:'',type:'deposit',
 asset:'SOL',amount:'2',balance:'2',fee:'0',feecurrency:'SOL'};
export const exchange=csvFile('exchange.csv',krakenCSV([receipt]));

const address='0x'+'a'.repeat(40);
export const tokenRows=(symbol='UNI')=>[linkIn,ethIn,linkOut,gas].map(r=>({...r,
 'Currency Ticker':r['Currency Ticker']==='LINK'?symbol:'ETH','Account xpub':address,
 ...(r===linkOut?{'Operation Amount':'20'}:{})}));
