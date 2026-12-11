/** Entirely invented data. No private export rows or financial references. */
export const krakenHeaders=['txid','refid','time','type','subtype','aclass','subclass','asset','wallet','amount','fee','balance','amountusd','feeusd','balanceusd','feecurrency'];
export function krakenCSV(changes=[{}],headers=krakenHeaders){
 const quote=v=>{const s=String(v??'');return /[,"\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;};
 return [headers.join(','),...changes.map((change,i)=>{
  const row={txid:'SYNTHETIC-LEDGER-'+i,refid:'SYNTHETIC-GROUP',time:'1999-01-02 12:00:00',type:'trade',subtype:'tradespot',aclass:'currency',subclass:'crypto',asset:'BTC',wallet:'spot',amount:'0.01',fee:'0.00001',balance:'0.01',amountusd:'500',feeusd:'0.5',balanceusd:'500',feecurrency:'BTC',...change};
  return headers.map(h=>quote(row[h])).join(',');
 })].join('\n');
}

export const earnMigrationRows=[
 {txid:'SYN-EARN-MIGRATION-DEBIT',refid:'SYN-EARN-MIGRATION',time:'2025-01-02 02:00:00',
  type:'earn',subtype:'migration',wallet:'earn / legacy',amount:'-2',fee:'0',balance:'1'},
 {txid:'SYN-EARN-MIGRATION-CREDIT',refid:'SYN-EARN-MIGRATION',time:'2025-01-02 02:00:00',
  type:'earn',subtype:'migration',wallet:'earn / liquid',amount:'2',fee:'0',balance:'2'},
];

export function krakenLedgerResponse(entries=[['L-SYNTHETIC-1',{}]],{count=entries.length,cursor}={}){
 const ledger=Object.fromEntries(entries.map(([id,change])=>[id,{
  refid:'SYNTHETIC-REFERENCE',time:1688500000.1857,type:'deposit',subtype:'',aclass:'currency',
  asset:'ZUSD',amount:'50.25',fee:'0.2',balance:'50.05',...change
 }]));
 return {error:[],result:{ledger,count,...(cursor===undefined?{}:{cursor})}};
}

export const comparisonLedger=[
 ['L-BASE',{refid:'T-FILL',type:'trade',asset:'XXBT',amount:'0.02',fee:'0.00001',balance:'0.01999'}],
 ['L-QUOTE',{refid:'T-FILL',type:'trade',asset:'ZUSD',amount:'-600.2',fee:'0',balance:'100'}]
];
export function krakenTradesResponse(entries=[['T-FILL',{}]],{count=entries.length,cursor}={}){
 const trades=Object.fromEntries(entries.map(([id,change])=>[id,{
  ordertxid:'O-SYNTHETIC',pair:'XXBTZUSD',time:1688500000.1857,type:'buy',ordertype:'limit',
  price:'30010.00000',cost:'600.20000',fee:'0.30010',vol:'0.02000000',margin:'0',misc:'',
  ledgers:['L-BASE','L-QUOTE'],...change
 }]));
 return {error:[],result:{trades,count,...(cursor===undefined?{}:{cursor})}};
}

export function krakenTradesCSV(changes=[{}]){
 const headers=['txid','ordertxid','pair','time','type','order-type','price','cost','fee','vol','margin','misc','ledgers'];
 return krakenCSV(changes.map(change=>({
  txid:'T-FILL',ordertxid:'O-SYNTHETIC',pair:'BTC/USD',time:'2023-07-04 19:46:40.1857',type:'buy',
  'order-type':'limit',price:'30010',cost:'600.2',fee:'0.30010',vol:'0.02',margin:'0',misc:'',
  ledgers:'L-BASE,L-QUOTE',...change
 })),headers);
}

export const nativeTradeTime='2023-07-04 19:46:40';
export const nativeTradeLedger=comparisonLedger.map(([txid,fields],index)=>{
 const asset=index===0?'BTC':'USD';
 return {...fields,txid,asset,feecurrency:asset,subclass:index===0?'crypto':'fiat',time:nativeTradeTime,wallet:'spot / main',
  amountusd:'',feeusd:'',balanceusd:''};
});
