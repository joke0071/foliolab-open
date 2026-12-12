import {krakenCSV} from './kraken-ledger-fixture.mjs';

const spot='spot / main',earn='earn / liquid';
const source=(ref,time)=> (asset,wallet,amount,balance,extra={})=>({
 txid:`SYN-MIX-${ref}-${asset}-${wallet===spot?'S':'E'}`,refid:`SYN-MIX-${ref}`,time:`2025-08-13 ${time}:00:00`,
 type:'earn',subtype:'autoallocation',aclass:'currency',subclass:asset==='USD'?'fiat':'crypto',asset,wallet,amount,balance,
 fee:'0',feecurrency:asset,amountusd:'',feeusd:'',balanceusd:'',...extra,
});
const seed=source('start','09'),out=source('out','10'),back=source('back','11');
export const mixedFunding=[
 seed('USD',spot,'90.75','90.75',{type:'deposit',subtype:''}),seed('USD',earn,'12.4','12.4',{type:'deposit',subtype:''}),
 seed('ETH',spot,'4.2','4.2',{type:'deposit',subtype:''}),seed('ETH',earn,'0.35','0.35',{type:'deposit',subtype:''}),
].map(row=>({...row,refid:row.txid}));
export const mixedOut=[
 out('USD',spot,'-35.25','55.5'),out('USD',earn,'35.25','47.65'),
 out('ETH',spot,'-1.625','2.575'),out('ETH',earn,'1.625','1.975'),
];
export const mixedBack=[
 back('USD',spot,'5.125','60.625'),back('USD',earn,'-5.125','42.525'),
 back('ETH',spot,'0.3','2.875'),back('ETH',earn,'-0.3','1.675'),
];
export const mixedFile=(rows=mixedOut,name='Kraken-Synthetic-Mixed.csv')=>({name,mimeType:'text/csv',buffer:Buffer.from(krakenCSV(rows))});
export const mixedBalances=model=>model.positions.map(p=>[p.id,p.quantityExact]).sort(([a],[b])=>a.localeCompare(b));
export const expectedOut=Object.freeze({'USD spot':'55.5','USD earn':'47.65','ETH spot':'2.575','ETH earn':'1.975'});
export const expectedBack=Object.freeze({'USD spot':'60.625','USD earn':'42.525','ETH spot':'2.875','ETH earn':'1.675'});

export function byWallet(model){
 return Object.fromEntries(model.positions.map(p=>{
  const b=model.bookings.find(b=>b.positionId===p.id&&b.type!=='transfer');
  const start=mixedFunding.find(row=>row.asset===(p.kind==='cash'?p.currency:p.symbol)&&row.amount===b?.quantityExact);
  return [start.asset+' '+start.wallet.split(' ')[0],p.quantityExact];
 }));
}
