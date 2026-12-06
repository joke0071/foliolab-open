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
