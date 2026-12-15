/** Local byte intake. This module only describes source documents. */
import {csvHeaderKey,indexCSVHeader,projectCSVHeader,readCSVRecords,readCSVText} from './csv-records.js';
import {inferMapping} from './csv-import.js';
import {detectFlatexCSV} from './flatex-import.js';
import {flatexCSVHeaders,readFlatexNativeBytes} from './flatex-native.js';
import {BITPANDA_HEADERS,BITPANDA_SIGNATURE,parseBitpandaCSV} from './bitpanda-preview.js';
import {KRAKEN_TRADES_HEADERS,parseKrakenTradesCSV,KRAKEN_FX_HEADERS,parseKrakenFXCSV} from './kraken-trades.js';
import {KRAKEN_LEDGER_HEADERS,parseKrakenLedgerCSV} from './kraken-ledger.js';
import {LEDGER_LIVE_HEADERS,parseLedgerLiveCSV} from './ledger-live.js';
import {BITTR_HEADERS,parseBittrEvidence} from './purchase-evidence.js';

export const CSV_MAX_BYTES=2_000_000;
export const CSV_MAX_FILES=20;
export const CSV_MAX_ROWS=5000;
export const FOLIOLAB_BOOKING_HEADERS=['format','version','recordKind','id','parentId','payloadJSON'];
const AUDIT_HEADERS=['Datei','Zeile','Bereich','Datum','Status','Referenz','Konto/Depot','ISIN','Typ','Menge','Kurs','Betrag laut Export','Hinweis'];
export const CSV_PROFILE_NAMES={flatex:'Flatex AT','flatex-beta':'Flatex Österreich – Beta',bitpanda:'Bitpanda',kraken:'Kraken','kraken-trades':'Kraken Trades','kraken-fx':'Kraken FX-Beleg',ledger:'Ledger Live',bittr:'Bittr',generic:'Allgemeine CSV',foliolab:'FolioLab Buchungs-CSV','flatex-report':'Flatex-Prüfbericht',unknown:'Unbekanntes Format'};
const definitions=[
 {kind:'bitpanda',fields:BITPANDA_HEADERS,anchors:BITPANDA_SIGNATURE,min:3,date:'Timestamp',amount:'Amount Asset',short:true},
 {kind:'kraken-fx',fields:KRAKEN_FX_HEADERS,anchors:KRAKEN_FX_HEADERS,min:2,amount:'fx_eur_per_usd'},
 {kind:'kraken-trades',fields:KRAKEN_TRADES_HEADERS,anchors:['ordertxid','pair','ledgers'],min:2,date:'time',amount:'cost'},
 {kind:'kraken',fields:KRAKEN_LEDGER_HEADERS,anchors:['txid','refid','aclass','subclass','wallet','feecurrency'],min:3,date:'time',amount:'amount'},
 {kind:'ledger',fields:LEDGER_LIVE_HEADERS,anchors:['Operation Date','Operation Type','Operation Hash','Account xpub','Countervalue at CSV Export'],min:2,date:'Operation Date',amount:'Operation Amount'},
 {kind:'bittr',fields:BITTR_HEADERS,anchors:['Bitcoin Transaction ID','Bitcoin Purchased','Bittr Fee','Mining Fee'],min:2,date:'Timestamp',amount:'Fiat Amount'},
 {kind:'foliolab',fields:FOLIOLAB_BOOKING_HEADERS,anchors:['format','version','recordKind','payloadJSON'],min:3},
 {kind:'flatex-report',fields:AUDIT_HEADERS,anchors:['Bereich','Konto/Depot','Betrag laut Export','Hinweis'],min:3}
].map(profile=>({...profile,keys:profile.fields.map(csvHeaderKey),anchorKeys:profile.anchors.map(csvHeaderKey)}));
const dateLike=value=>/^(?:\d{4}-\d\d?-\d\d?|\d\d?\.\d\d?\.\d{4})/.test(value?.trim());
const numberLike=value=>/^[+-]?\d[\d.,]*(?:e[+-]?\d+)?$/i.test(value?.trim());
const widthLike=(cells,width,short)=>cells.length===width||short&&cells.length===width-1;

function headerCandidates(raw,profileChoice){
 const candidates=[];
 for(const delimiter of [';',',','\t']){
  const {records}=readCSVRecords(raw,{delimiter,maxRecords:24,scan:true});
  for(const [index,record] of records.slice(0,21).entries()){
   const {cells}=record,{indexes,duplicates}=indexCSVHeader(cells);
   const sample=records.slice(index+1,index+4);
   const add=(kind,valid,score,profile)=>{
    candidates.push({kind,valid,score,profile,record,index,delimiter});
   };
   for(const profile of definitions){
    if(profile.anchorKeys.filter(key=>indexes.has(key)).length<profile.min)continue;
    const valid=profile.keys.every(key=>indexes.has(key)&&!duplicates.has(key));
    const at=(row,key)=>row.cells[indexes.get(csvHeaderKey(key))];
    const compatible=sample.filter(row=>widthLike(row.cells,cells.length,profile.short)&&
     (!profile.date||dateLike(at(row,profile.date)))&&(!profile.amount||numberLike(at(row,profile.amount))));
    add(profile.kind,valid,compatible.length,profile);
   }
   const flatex=flatexCSVHeaders(cells);
   if(flatex.length){
    const profile=flatex[0],date=profile.columns.findIndex(c=>c.key==='bookingDate');
    add('flatex',profile.valid,sample.filter(row=>row.cells.length===cells.length&&dateLike(row.cells[profile.positions[date]])).length);
   }else if(detectFlatexCSV({headers:cells}))add('flatex-beta',true,sample.filter(row=>row.cells.length===cells.length).length);
   if(cells.length<2)continue;
   const mapping=inferMapping([...indexes.keys()]);
   const known=['date','type','position','quantity','unitPrice'].filter(key=>mapping[key]).length;
   const generic=known>=2||mapping.date&&['amount','betrag'].some(key=>indexes.has(key));
   const genericType=sample.some(row=>dateLike(row.cells[indexes.get(mapping.date)])||numberLike(row.cells[indexes.get(mapping.quantity)]));
   if(generic||index===0)add(generic?'generic':'unknown',true,(genericType?4:0)+sample.filter(row=>row.cells.length===cells.length).length);
  }
 }
 const native=candidates.filter(c=>c.kind!=='generic'&&c.kind!=='unknown');
 const ranked=(native.length?native:candidates).sort((a,b)=>
  Number(b.valid)-Number(a.valid)||b.score-a.score||
  Number(b.kind==='generic')-Number(a.kind==='generic')||a.index-b.index);
 let winner=ranked[0];
 if(!winner)return null;
 const tied=ranked.find(c=>c!==winner&&(c.kind!==winner.kind||c.delimiter!==winner.delimiter)&&
  c.valid===winner.valid&&c.score===winner.score&&(native.length||c.kind===winner.kind&&c.index===winner.index));
 if(tied&&(native.length||winner.kind==='generic')){
  const choices=ranked.filter(c=>c.valid&&winner.valid&&c.record.line===winner.record.line&&c.score===winner.score&&
   ['flatex','ledger','bittr','kraken','bitpanda'].includes(c.kind));
  const profiles=[...new Set(choices.map(c=>c.kind))].filter(kind=>
   new Set(choices.filter(c=>c.kind===kind).map(c=>c.delimiter)).size===1);
  if(profiles.length<2||!profiles.includes(profileChoice))
   throw Object.assign(Error('CSV-Profil oder Trennzeichen ist mehrdeutig. Bitte das Originalformat prüfen.'),
    {line:Math.min(winner.record.line,tied.record.line),profiles:profiles.length>1?profiles:null});
  winner=choices.find(c=>c.kind===profileChoice);
 }
 // Start at the first recognizable header of this profile to surface repeats.
 return ranked.filter(c=>c.kind===winner.kind&&c.delimiter===winner.delimiter&&c.valid===winner.valid).reduce((first,c)=>c.index<first.index?c:first,winner);
}

function genericDocument(bound,name,findings){
 const keys=bound.record.cells.map(csvHeaderKey);
 const headers=bound.record.cells.map(v=>v.trim().replace(/^\uFEFF/,'').trim().slice(0,120));
 const seen=new Set(),columns=[];
 for(const [index,key] of keys.entries()){
  if(!key){
   const occupied=bound.records.find(row=>row.cells[index]?.trim());
   if(occupied)throw Object.assign(Error('Unbenannte CSV-Spalte enthält Daten.'),{line:occupied.line});
   continue;
  }
  if(seen.has(csvHeaderKey(headers[index])))throw Error('Doppelte CSV-Spalte: '+headers[index]+'.');
  seen.add(csvHeaderKey(headers[index]));columns.push(index);
 }
 const required=['date','type','position','quantity','unitPrice'];
 const semantic=keys.map(key=>inferMapping([key]));
 for(const field of required){
  const positions=semantic.flatMap((mapping,index)=>mapping[field]?[index]:[]);
  if(positions.length<2)continue;
  const conflict=bound.records.find(({cells})=>new Set(positions.map(i=>cells[i]?.trim()).filter(Boolean)).size>1);
  if(conflict)throw Object.assign(Error('Widersprüchliche Pflichtspalten: '+positions.map(i=>headers[i]).join(' / ')+'.'),{line:conflict.line});
 }
 const currency=keys.findIndex(key=>['currency','währung','waehrung','betrag währung','amount currency'].includes(key));
 const amount=keys.findIndex(key=>['amount','betrag','kurs','price','unit price'].includes(key));
 if(currency>=0&&amount>=0)for(const row of bound.records){
  if(numberLike(row.cells[amount])&&!/^[A-Z]{3}$/i.test(row.cells[currency]?.trim()))
   findings.push({line:row.line,message:'Betragswährung nicht bestimmbar.'});
 }
 const sourceRows=bound.records;
 const rows=sourceRows.map(({cells,line})=>{
  if(cells.length!==headers.length)throw Object.assign(Error('CSV enthält Zeilen mit abweichender Spaltenanzahl.'),{line});
  return Object.fromEntries(columns.map(index=>[headers[index],cells[index].trim()]));
 });
 return {headers:columns.map(index=>headers[index]),sourceName:name,delimiter:bound.delimiter,rows,lines:sourceRows.map(row=>row.line)};
}

function rowFindings(kind,document){
 const findings=[];
 for(const row of (kind==='ledger'?document.operations:document.rows)||[]){
  for(const message of row.issues??[])findings.push({line:row.line,message});
 }
 if(kind==='bittr')for(const row of document.receiptRecords){
  if(row.status==='duplicate')findings.push({line:row.line,message:'Identische Wiederholung eines Bittr-Kaufbelegs.'});
 }
 const currencyCode=kind==='kraken'?/^[a-z0-9][a-z0-9._-]{0,19}$/i:/^[a-z0-9][a-z0-9._-]{1,19}$/i;
 const currencies=kind==='kraken'?[['amount','asset'],['fee','feecurrency']]:
  kind==='bitpanda'?[['Amount Fiat','Fiat'],['Asset market price','Asset market price currency'],['Fee','Fee asset'],['Spread','Spread Currency']]:[];
 for(const row of currencies.length?document.rows:[])for(const [amount,currency] of currencies){
  const code=row.values[currency];
  if(row.numbers[amount]!==null&&!(amount.toLowerCase()==='fee'&&row.numbers[amount]==='0')&&!currencyCode.test(code??'')){
   const fieldFinding=row.fieldFindings?.find(f=>f.currencyField===currency);
   if(fieldFinding?.code==='optional-reference-currency-missing'){
    findings.push({...fieldFinding,message:'Optionaler Marktpreis 0 ohne Währung. Kein Kursbeleg.'});
    continue;
   }
   findings.push({...fieldFinding,line:row.line,message:currency+': Betragswährung nicht bestimmbar.'});
  }
 }
 if(kind==='ledger')for(const operation of document.operations){
  if((operation.counterAtOperation!==null||operation.counterAtExport!==null)&&!operation.counterCurrency)
   findings.push({line:operation.line,message:'Countervalue Ticker: Gegenwertwährung nicht bestimmbar.'});
 }
 return findings;
}

export function inspectCSVBytes(input,{name='CSV',category=null,profileChoice}={}){
 const bytes=input instanceof ArrayBuffer?new Uint8Array(input):input;
 let kind='unknown',header;
 try{
  if(!(bytes instanceof Uint8Array)||bytes.length>CSV_MAX_BYTES)throw Error('Je Datei sind höchstens 2 MB erlaubt.');
  let text,decodeError;
  try{text=readCSVText(bytes);}catch(error){decodeError=error;}
  // A lossy probe can identify an ASCII native signature after a decoding error.
  // Only Flatex may then use its separate decoder on the original buffer.
  const probe=text??new TextDecoder('utf-8').decode(bytes);
  if(probe.trim())header=headerCandidates(probe,profileChoice);
  if(header)kind=header.kind;
  if(kind==='flatex'){
   const document=readFlatexNativeBytes(bytes,{header:{line:header.record.line,delimiter:header.delimiter}});
   return {name,category,kind,document,rows:document.rows.length,headerLine:document.headerLine,
    headers:document.sourceHeaders,sourceRows:document.sourceRows,findings:rowFindings(kind,document)};
  }
  if(decodeError)throw decodeError;
  if(!header)throw Error('Kein unterstützter CSV-Header in den ersten 21 nichtleeren Records gefunden.');
  const {record,index,delimiter}=header;
  const [strictHeader,...records]=readCSVRecords(text,{delimiter,offset:record.offset,startLine:record.line}).records;
  if(!records.length&&kind!=='foliolab')throw Error('CSV benötigt mindestens eine Datenzeile.');
  const bound={record:strictHeader,records,index,delimiter};
  let document;const findings=[];
  switch(kind){
   case 'bitpanda':document=parseBitpandaCSV(text,bound);break;
   case 'kraken-fx':document=parseKrakenFXCSV(bound);break;
   case 'kraken-trades':document=parseKrakenTradesCSV(bound);break;
   case 'kraken':document=parseKrakenLedgerCSV(text,bound);break;
   case 'ledger':document=parseLedgerLiveCSV(text,bound);break;
   case 'bittr':document=parseBittrEvidence(text,bound);break;
   case 'foliolab':
    document=projectCSVHeader(bound,FOLIOLAB_BOOKING_HEADERS,'FolioLab CSV');
    for(const [i,row] of document.rows.entries())if(!/^foliolab(?:-bookings)?$/i.test(row.format)||!/^\d+$/.test(row.version))
     throw Object.assign(Error('FolioLab-Formatkennung oder Version ungültig.'),{line:document.lines[i]});
    break;
   case 'flatex-report':document=projectCSVHeader(bound,AUDIT_HEADERS,'Flatex-Prüfbericht');break;
   default:document=genericDocument(bound,name,findings);
  }
  return {name,category,kind,document,rows:records.length,headerLine:record.line,headers:strictHeader.cells,sourceRows:records,
   findings:findings.concat(rowFindings(kind,document))};
 }catch(error){
  const prefix=kind==='unknown'?'':CSV_PROFILE_NAMES[kind]+': ';
  const message=error.message.startsWith(prefix)?error.message:prefix+error.message;
  return {name,category,kind,rows:null,...(error.profiles?{profiles:error.profiles}:{}),findings:[{line:error.line??header?.record.line??null,message}],failed:true};
 }
}
