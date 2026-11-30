import {accountHeaders,depotHeaders,nativeFlatexCSV,syntheticCP1252} from './flatex-native-fixture.mjs';
import {bitpandaCSV,bitpandaHeaders} from './bitpanda-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {ledgerCSV} from './ledger-live-fixture.mjs';
import {exportFlatexAuditCSV} from '../src/flatex-review-export.js';

const csv=name=>name+'.csv';
const utf8=text=>new TextEncoder().encode(text);
const file=(name,text,kind,rows,encode=utf8)=>({name:csv(name),bytes:encode(text),kind,rows});
const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
const line=(cells,separator)=>cells.map(quote).join(separator);

export function ap02SmallFiles(){
 const depotColumns=[11,0,1,2,3,4,9,10,7,5,6,8];
 const depot='Testvorspann\r\n'+[depotColumns.map(i=>depotHeaders[i]).concat('Zusatz'),
  ['000-SYN','0007','02.01.1999','04.01.1999','IE00SYNTH001','Synthetischer Ölpreis €\r\nzweite Zeile','2,5','','ORDER Kauf IE00SYNTH001 0009','1,25','Stk.','0003','Originalwert']].map(row=>line(row,';')).join('\r\n');
 const account=nativeFlatexCSV('account',[{4:'Synthetischer Übertrag',5:'00004',7:''}],{headers:accountHeaders});
 const bpHeaders=['Extra',...bitpandaHeaders.slice(0,-1).reverse(),bitpandaHeaders.at(-1)];
 const bp=bitpandaCSV([{'Transaction ID':'00021'},{'Transaction Type':'reward',omitTax:true},{'Transaction Type':'transfer(stake)',omitTax:true},{'Transaction Type':'transfer(unstake)',omitTax:true}],
  {preamble:['Synthetischer Export','"Vorspann\r\nüber zwei Zeilen"','Profil; "Synthetisch"','Zeitraum,1999','Quelle,Synthetisch'],headers:bpHeaders,newline:'\r\n'});
 const bittrHeaders=['From','Deposit Code','Currency','Fiat Amount','Bittr Fee','Bitcoin Purchased','Mining Fee','Bitcoin Amount','Bitcoin Transaction ID','Timestamp','Current Value','Return','Net Return'];
 const bittr=line(bittrHeaders,',')+'\n'+line(['SYN','00042','EUR','500','9','0.0125','0.0001','0.0124','1'.repeat(64),'1999-01-02 12:00:00Z','520','20','11'],',');
 const generic=['Synthetischer Vorspann',line(['Datum','Typ','Notiz','Betrag','','Währung','ID'],'\t'),line(['1999-02-01','deposit','Größe, Zeile\n"zwei"','125','','EUR','0005'],'\t')].join('\n');
 const foliolab=line(['format','version','recordKind','id','parentId','payloadJSON'],',')+'\n'+line(['FolioLab','1','event','0006','','{"note":"synthetic"}'],',');
 return [
  file('ap02-depot',depot,'flatex',1,syntheticCP1252),file('ap02-konto',account,'flatex',1,syntheticCP1252),
  file('ap02-bitpanda',bp,'bitpanda',4),file('ap02-kraken',krakenCSV(),'kraken',1),
  file('ap02-bittr',bittr,'bittr',1),file('ap02-ledger',ledgerCSV(),'ledger',1),file('ap02-generic',generic,'generic',1,syntheticCP1252),
  file('ap02-foliolab',foliolab,'foliolab',1),
  file('ap02-pruefbericht',exportFlatexAuditCSV({parsed:{rows:[]},cashItems:[],issues:[]}),'flatex-report',1)
 ];
}
export function ap02LargeFiles(){
 const kr=(n,prefix)=>krakenCSV(Array.from({length:n},(_,i)=>({txid:prefix+String(i).padStart(6,'0'),refid:prefix+'-REF-'+i})));
 const bp=bitpandaCSV(Array.from({length:2500},()=>({})),{preamble:['Synthetisch','Owner,Test','Version,1','Range,Test','Account,Test']});
 const generic='Datum;Typ;Menge;ID\n'+Array.from({length:1500},(_,i)=>'1999-02-01;deposit;1;'+String(i).padStart(6,'0')).join('\n');
 return [file('ap02-gross-kraken-a',kr(3000,'SYN-A'),'kraken',3000),file('ap02-gross-kraken-b',kr(3000,'SYN-B'),'kraken',3000),
  file('ap02-gross-bitpanda',bp,'bitpanda',2500),file('ap02-gross-generic',generic,'generic',1500)];
}

export function ap02Defects(){
 return [
  file('ap02-defekt-kraken',krakenCSV().replace('feecurrency','Unbekannt'),'kraken',null),
  file('ap02-konflikt','Datum;Date;Typ;Menge\n1999-01-02;1999-02-01;deposit;1','generic',null),
  file('ap02-waehrung','Datum;Typ;Betrag;Währung\n1999-01-01;deposit;1;','generic',1),
 ];
}
