import {krakenCSV} from './kraken-ledger-fixture.mjs';

const row=(id,ref,time,asset,amount,balance,extra={})=>({
 txid:`SYN-FX-${id}`,refid:`SYN-FX-${ref}`,time:`2025-06-12 ${time}:00:00`,type:'trade',subtype:'tradespot',
 aclass:'currency',subclass:asset==='FEE'?'internal':'fiat',asset,wallet:'spot / main',amount,fee:'0',balance,
 amountusd:'',feeusd:'',balanceusd:'',feecurrency:asset,...extra,
});

export const fxFunding=[row('fund','fund','08','EUR','180','180',{type:'deposit',subtype:''})];
export const fxConversion=[
 row('eur','one','09','EUR','-75.35','104.65',{fee:'0.025',feecurrency:'FEE'}),
 row('usd','one','09','USD','81.2','81.2'),
 row('fee','one','09','FEE','-0.025','1.975'),
];
export const fxNext=[
 row('usd-back','two','10','USD','-28.4','52.8'),
 row('eur-back','two','10','EUR','25','129.65',{fee:'0.015',feecurrency:'FEE'}),
 row('fee-back','two','10','FEE','0','1.96',{fee:'0.015'}),
];
export const fxReuseFee=fxNext.map(row=>row.asset==='FEE'?{...row,txid:fxConversion[2].txid}:row);
export const fxFile=(rows=fxConversion,name='Kraken-Synthetic-FX.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(krakenCSV(rows))});
