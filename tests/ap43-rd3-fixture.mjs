import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {csvFile} from './p0-multi-csv-fixture.mjs';

export const event=(id,second,fields={})=>({txid:'SYN-RD3-'+id,refid:'SYN-RD3-'+id.split('/')[0],
 time:'2003-04-19 13:28:'+String(second).padStart(2,'0'),type:'deposit',subtype:'',
 wallet:'spot / main',asset:'EUR',subclass:'fiat',feecurrency:'EUR',fee:'0',...fields});
export const ledgerFile=(name,rows)=>csvFile(name,krakenCSV(rows));
const eight=['7.125','14.25','21.375','28.5','35.625','42.75','49.875','57']
 .map((balance,i)=>event('series'+(i+1),2*i,{amount:'7.125',balance}));
const independent=event('independent',5,{asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.31234',fee:'0.00011',balance:'0.31223'});
const unknown=[event('unproved-start',17,{asset:'SOL',subclass:'crypto',feecurrency:'SOL',amount:'0.25',balance:'3.375'}),
 event('unproved-start-next',19,{asset:'SOL',subclass:'crypto',feecurrency:'SOL',amount:'0.3125',balance:'3.6875'})];
export const fullEight=ledgerFile('Acht.csv',eight);
export const unknownType=ledgerFile('Acht-mit-Typluecke.csv',eight.map((row,i)=>i===2?{...row,type:'unsupported'}:row));
export const missingThird=ledgerFile('Teilreihe.csv',[...eight.filter((_,i)=>i!==2),independent,...unknown]);
export const missingEvidence=ledgerFile('Nachlieferung.csv',[eight[2]]);

const coin=(asset,fields)=>({asset,subclass:'crypto',feecurrency:asset,...fields});
const simultaneousRows=[
 event('simultaneous-root',23,{type:'unsupported',amount:'17.31',balance:'17.31'}),
 event('simultaneous-follow',23,{amount:'3.82',balance:'21.13'}),
 event('simultaneous-spot',23,coin('ETH',{type:'unsupported',amount:'0.25',balance:'0.25'})),
 event('simultaneous-earn',23,coin('ETH',{wallet:'earn / liquid',amount:'0.71324',fee:'0.00017',balance:'0.71307'})),
];
export const simultaneous=ledgerFile('Zeitgleiche Quellen.csv',simultaneousRows);
export const reverseSimultaneous=ledgerFile('Zeitgleiche Quellen umgekehrt.csv',[...simultaneousRows].reverse());

const linkedRows=[
 event('component-funding',25,coin('BTC',{amount:'0.0903',balance:'0.0903'})),
 event('component-root',26,{type:'unsupported',amount:'39.4',balance:'39.4'}),
 event('component-first/cash',26,{type:'spend',amount:'-17.15',balance:'22.25'}),
 event('component-first/asset',26,coin('ETH',{type:'receive',amount:'0.72',balance:'0.72'})),
 event('component-second/spend',26,coin('ETH',{type:'spend',amount:'-0.31',balance:'0.41'})),
 event('component-second/receive',26,coin('SOL',{type:'receive',amount:'2.4',balance:'2.4'})),
 event('component-second/fee',26,coin('BTC',{type:'trade',amount:'0',fee:'0.0000027',balance:'0.0902973'})),
 event('component-follow',26,coin('BTC',{amount:'0.0032',balance:'0.0934973'})),
 event('component-isolated',26,coin('ADA',{amount:'1.27',balance:'1.27'})),
];
export const linkedComponents=ledgerFile('Verbundene Quellbereiche.csv',linkedRows);
export const resolvedComponents=ledgerFile('Verbundene Quellbereiche belegt.csv',linkedRows.map((row,i)=>i===1?{...row,type:'deposit'}:row));
export const ambiguousComponents=ledgerFile('Zeitgleiche Alternativen.csv',[
 event('component-cycle-a',32,{amount:'2.23',balance:'2.23'}),
 event('component-cycle-a-return',32,{type:'withdrawal',amount:'-2.23',balance:'0'}),
 event('component-cycle-b',32,{amount:'3.81',balance:'3.81'}),
 event('component-cycle-b-return',32,{type:'withdrawal',amount:'-3.81',balance:'0'}),
 event('component-isolated-ambiguous',32,coin('SOL',{amount:'0.425',balance:'0.425'})),
]);
export const inlineFeeComponent=ledgerFile('Nicht belegtes Saldobein.csv',[
 event('inline-fee',36,{amount:'6.4',balance:'6.4',fee:'0.000019',feecurrency:'BTC'}),
 event('inline-fee-market',36,coin('BTC',{amount:'0.08',balance:'0.08'})),
 event('inline-fee-earn',36,coin('BTC',{wallet:'earn / liquid',amount:'0.06',balance:'0.06'})),
]);
