/** Native source evidence only. No portfolio, persistence, network or booking API. */
import {csvHeaderKey,indexCSVHeader,readCSVRecords} from './csv-records.js';
import {units,exact} from './decimal.js';

const schema=(headers,keys)=>Object.freeze(headers.map((header,index)=>Object.freeze({header,key:keys[index],index})));
export const FLATEX_NATIVE_COLUMNS=Object.freeze({
 depot:schema(['Nummer','Buchtag','Valuta','ISIN','Bezeichnung','Nominal','','Buchungsinformationen','TA-Nr.','Kurs','','Depot'],
  ['number','bookingDate','valueDate','isin','description','nominal','unit','details','transactionReference','rate','priceCurrency','depot']),
 account:schema(['Buchtag','Valuta','BIC / BLZ','IBAN / Kontonummer','Buchungsinformationen','TA-Nr.','Betrag','','Auftraggeberkonto','Konto'],
  ['bookingDate','valueDate','counterpartyBIC','counterpartyAccount','details','transactionReference','amount','amountCurrency','originatorAccount','account'])
});
// A separate original dialect: these exports do not contain a depot scope.
// Keep their fields intact; a filename/ISIN/order is never a replacement scope.
export const FLATEX_DEPOT13_COLUMNS=schema(
 ['Buchungstag','Valuta','Bezeichnung','ISIN','Nominal (Stk.)','','Betrag','','Kurs','','Devisenkurs','TA.-Nr.','Buchungsinformation'],
 ['bookingDate','valueDate','description','isin','nominal','unit','amount','amountCurrency','rate','priceCurrency','fxRate','transactionReference','details']);
export const FLATEX_ACCOUNT8_COLUMNS=schema(
 ['Buchungstag','Valuta','Empfänger','Zahlungspfl.','TA.Nr.','Buchungsinformationen','Betrag',''],
 ['bookingDate','valueDate','recipient','payer','transactionReference','details','amount','amountCurrency']);
export const FLATEX_MISSING_SCOPE='Depotkennung fehlt in diesem Export; Quellenzuordnung vor einer Übernahme gesondert belegen.';
const validScope=s=>typeof s==='string'&&s===s.trim()&&s!==''&&s!=='-'&&s.length<=120&&!/[\u0000-\u001f\u007f-\u009f]/.test(s);
export function nativeFlatexScope(document,row){
 if(['depot13','account8'].includes(document?.dialect)){
  const c=document.sourceContext;
  if(c===undefined)return '';
  if(!c||Object.keys(c).sort().join(',')!=='confirmed,scope,version'||c.version!==1||c.confirmed!==true||!validScope(c.scope))throw Error('Explizite Flatex-Quellenkennung ungeprüft.');
  return c.scope;
 }
 if(document?.sourceContext!==undefined)throw Error('Originale Quellenkennung darf nicht ersetzt werden.');
 return (document.type==='depot'?row.values.depot:row.values.account)??'';
}
/** Explicit user declaration for this exact document, never inferred from other files. */
export function bindNativeFlatexSourceContext(document,{scope,confirmed}={}){
 if(!Object.isFrozen(document)||!['depot13','account8'].includes(document.dialect)||!nativeFlatexColumns(document)||confirmed!==true||!validScope(scope))throw Error('Depot-/Kontokennung anhand des eigenen Auszugs eingeben und bestätigen.');
 return Object.freeze({...document,sourceContext:Object.freeze({version:1,scope,confirmed:true})});
}
export function nativeFlatexColumns(document){
 if(document?.dialect==='account8')return document.type==='account'?FLATEX_ACCOUNT8_COLUMNS:null;
 if(document?.dialect==='depot13')return document.type==='depot'?FLATEX_DEPOT13_COLUMNS:null;
 if(document?.dialect!==undefined)return null;
 return FLATEX_NATIVE_COLUMNS[document?.type]??null;
}
const matchesHeaders=(columns,headers)=>columns.length===headers.length&&columns.every((c,i)=>c.header===headers[i]);
const dialects=[
 {type:'depot',columns:FLATEX_NATIVE_COLUMNS.depot,anchors:['Nummer']},
 {type:'account',columns:FLATEX_NATIVE_COLUMNS.account,anchors:['BIC / BLZ','Auftraggeberkonto','Konto']},
 {type:'depot',dialect:'depot13',columns:FLATEX_DEPOT13_COLUMNS,anchors:['Betrag','Devisenkurs']},
 {type:'account',dialect:'account8',columns:FLATEX_ACCOUNT8_COLUMNS,anchors:['Empfänger']}
];
export function flatexCSVHeaders(cells){
 const {indexes,duplicates}=indexCSVHeader(cells),hasBlank=cells.some(cell=>!csvHeaderKey(cell));
 const headers=dialects.flatMap(profile=>{
  const {columns,anchors}=profile;
  const named=columns.filter(c=>c.header).map(c=>csvHeaderKey(c.header));
  const hits=named.filter(key=>indexes.has(key)).length;
  const hasAnchor=anchors.some(h=>indexes.has(csvHeaderKey(h)));
  // Depot and Zahlungspfl. also occur in named-only Beta exports. Require
  // a native-only anchor or an unnamed unit column before claiming a match.
  if(hits<4||(!hasBlank&&hits<named.length-1)||(!hasAnchor&&!hasBlank))return [];
  const positions=columns.map((c,i)=>c.header?indexes.get(csvHeaderKey(c.header)):indexes.get(csvHeaderKey(columns[i-1].header))+1);
  const duplicate=named.some(key=>duplicates.has(key));
  const valid=!duplicate&&positions.every((index,i)=>index!==undefined&&index<cells.length&&(columns[i].header||!csvHeaderKey(cells[index])));
  return [{...profile,positions,valid,duplicate,hits,coverage:hits/named.length}];
 });
 return headers.sort((a,b)=>Number(b.valid)-Number(a.valid)||b.coverage-a.coverage||b.hits-a.hits);
}
const unknown=v=>v==null||v===''||v==='-';
// https://encoding.spec.whatwg.org/index-windows-1252.txt
// Explicit C1 mapping avoids observed runtime variation (0x80 -> U+0080).
const cp1252C1=[0x20ac,0x81,0x201a,0x192,0x201e,0x2026,0x2020,0x2021,0x2c6,0x2030,0x160,0x2039,0x152,0x8d,0x17d,0x8f,0x90,0x2018,0x2019,0x201c,0x201d,0x2022,0x2013,0x2014,0x2dc,0x2122,0x161,0x203a,0x153,0x9d,0x17e,0x178];
function decodeCP1252(bytes){
 let result='';
 for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...Array.from(bytes.subarray(i,i+8192),b=>b>=128&&b<=159?cp1252C1[b-128]:b));
 return result;
}
export const looksLikeFlatexNativeCSV=lexed=>{
 const h=lexed?.records?.[0]?.cells?.map(v=>v.trim());
 return Boolean(h&&(matchesHeaders(FLATEX_ACCOUNT8_COLUMNS,h)||matchesHeaders(FLATEX_DEPOT13_COLUMNS,h)||h.includes('')&&['Buchtag','Valuta','Buchungsinformationen','TA-Nr.'].filter(k=>h.includes(k)).length>=3));
};
function sourceDate(s){
 const m=/^(\d\d)\.(\d\d)\.(\d{4})$/.exec(s);
 if(!m)throw Error();
 const iso=m[3]+'-'+m[2]+'-'+m[1],n=Date.parse(iso+'T12:00:00Z');
 if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==iso)throw Error();
 return iso;
}
function sourceNumber(s){
 if(s.length>100||!/^[-+]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(s))throw Error();
 return exact(units(s.replaceAll('.','').replace(',','.')));
}
export function canonicalFlatexDetails(details){
 return details.replace(/Ausf[ �]hrung/gi,'Ausführung').replace(/Verh[ �]ltnis/gi,'Verhältnis')
  .replace(/Ertr[ �]gnisaussch[ �]ttung/gi,'Erträgnisausschüttung');
}
export const isFlatexDistributionLot=row=>/^Erträgnisausschüttung\b/i.test(canonicalFlatexDetails(row.values.details));
function sourceKind({details,amountCurrency},type,dialect,amount){
 details=canonicalFlatexDetails(details);
 if(/storno/i.test(details))return /fusion/i.test(details)?'fusion-cancellation':'cancellation';
 // The account statement must name the tax itself. The fund event
 // alone proves neither a cash amount nor the sign of a tax payment.
 if(type==='account'&&!dialect&&amountCurrency==='EUR'&&amount?.startsWith('-')&&
  /^(?:Kapitalertragsteuer|KESt)\s+(?:auf\s+)?Thesaurierung(?:\s+[A-Z]{2}[A-Z0-9]{10})?$/i.test(details))return 'cash-tax';
 if(/thesaurier/i.test(details))return 'accumulation';
 if(/lagerstellenwechsel/i.test(details))return 'custody-change';
 if(/^ISIN-Wechsel(?:\s|$)/i.test(details))return 'isin-change';
 if(/split/i.test(details))return 'split';
 if(/fusion|asset.migration/i.test(details))return 'merger';
 if(type==='account'){
  if(/^(?:Kapitalertragsteuer|KESt)(?:\s|$)/i.test(details))return 'cash-tax';
  if(/^(?:Habenzinsen|Zinsgutschrift|Zinsabschluss|Zinsen)(?:\s|$)/i.test(details))return 'cash-interest';
  if(/^(?:Dividendengutschrift|Dividende|Ausschüttung)(?:\s|$)/i.test(details))return 'cash-dividend';
  if(!dialect&&amountCurrency==='EUR'&&amount&&amount!=='0'&&!amount.startsWith('-')&&
   /^Erträgnisausschüttung\s+\S/i.test(details))return 'cash-dividend';
  if(/^(?:Depotgebühr|Kontoführungsgebühr)(?:\s|$)/i.test(details))return 'cash-fee';
  if(!dialect&&amountCurrency==='EUR'&&amount&&amount!=='0'){
   if(!amount.startsWith('-')&&/^(?:Einzahlung|Überweisungseingang)(?:\s|$)/i.test(details))return 'cash-deposit';
   if(amount.startsWith('-')&&/^(?:Auszahlung|Überweisungsausgang)(?:\s|$)/i.test(details))return 'cash-withdraw';
  }
 }
 if(/(?:^|\W)ORDER\s+Kauf(?:\W|$)/i.test(details))return 'order-buy';
 if(/(?:^|\W)ORDER\s+Verkauf(?:\W|$)/i.test(details))return 'order-sell';
 return 'unclassified';
}
// A monetary signal is a veto, never a pairing key or a valuation.
export function flatexMixedActionReason(row){
 const corporate=['split','merger','isin-change'].includes(row.kind);
 const details=canonicalFlatexDetails(row.values.details);
 if(/bar[ -]?(?:ausgleich|abfindung|zuzahlung)|spitzen[ -]?(?:ausgleich|regulierung|verkauf)|cash[ -]in[ -]lieu|bruchst(?:ü|ue)ck(?:s)?(?:verkauf|ausgleich|abrechnung)/i.test(details)||
    corporate&&(row.numbers.amount!=null&&units(row.numbers.amount)!==0n||
     /gebühr|spesen|steuer|\bKESt\b|zu[ -]?zahlung|wechselkurs|devisenkurs/i.test(details)))
  return 'Möglicher Barausgleich zur Kapitalmaßnahme. Stückumstellung und Geldbeleg gemeinsam prüfen. Abzüge, gegebenenfalls Wechselkurs und verbleibende Kauflose belegen.';
 return '';
}

export function nativeFlatexIsinChange(row){
 if(row?.kind!=='isin-change')return null;
 const match=/^ISIN-Wechsel\s+(?:von\s+)?([A-Z]{2}[A-Z0-9]{10})\s*(?:->|→|auf|zu)\s*([A-Z]{2}[A-Z0-9]{10})$/i.exec(row.values.details);
 if(!match)return null;
 const oldIsin=match[1].toUpperCase(),newIsin=match[2].toUpperCase();
 return oldIsin!==newIsin&&row.values.isin===oldIsin?{oldIsin,newIsin}:null;
}
function project(input,encoding,header){
 if(typeof input!=='string'||input.includes('\u0000')||input.includes('\ufffd'))throw Error('Flatex: verlustfrei decodierten CSV-Text ohne NUL oder Ersatzzeichen verwenden.');
 const schemaError='Flatex: bestätigtes 12-/13-Spalten-Depot- oder 8-/10-Spalten-Kontoschema einschließlich Leerüberschriften erforderlich.';
 let records,headers,profile,headerLine=1;
 if(header){
  // Decode the untouched bytes before calculating character offsets.
  const located=readCSVRecords(input,{delimiter:header.delimiter,maxRecords:21,scan:true}).records.find(r=>r.line===header.line);
  if(!located)throw Error(schemaError);
  records=readCSVRecords(input,{delimiter:header.delimiter,offset:located.offset,startLine:located.line}).records;
  headers=records[0].cells;
  const matches=flatexCSVHeaders(headers);
  profile=matches[0];
  if(profile?.duplicate)throw Error('Flatex: doppelte Pflichtspalte.');
  if(!profile?.valid)throw Error(schemaError);
  if(matches.filter(candidate=>candidate.valid).length>1)throw Error('Flatex: Depot- und Kontoformat sind mehrdeutig.');
  headerLine=located.line;
 }else{
  ({records}=readCSVRecords(input,{delimiter:';'}));
  headers=records[0].cells.map(v=>v.trim());
  profile=dialects.find(p=>matchesHeaders(p.columns,headers));
  if(!profile)throw Error(schemaError);
  profile={...profile,positions:profile.columns.map(c=>c.index)};
 }
 if(records.length<2)throw Error('Flatex: mindestens eine Datenzeile erforderlich.');
 const {columns,type,dialect,positions}=profile;
 const rows=records.slice(1).map(record=>{
  if(record.cells.length!==headers.length)throw Object.assign(Error('Flatex: abweichende Spaltenanzahl im Originalformat.'),{line:record.line});
  if(headers.every((h,i)=>csvHeaderKey(h)===csvHeaderKey(record.cells[i])))throw Object.assign(Error('Flatex: wiederholter Header im Originalformat.'),{line:record.line});
  const fields=positions.map(index=>record.cells[index].trim());
  const values=Object.fromEntries(columns.map((c,i)=>[c.key,fields[i]])),numbers={},dates={},issues=[];
  for(const [key,v]of Object.entries(values))if(v.length>300||/[\u0000-\u001f\u007f-\u009f]/.test(v))issues.push(key+': ungewöhnliches oder langes Quellfeld.');
  for(const key of ['bookingDate','valueDate']){
   dates[key]=null;try{dates[key]=sourceDate(values[key]);}catch{issues.push(key+': Quelltag ungültig oder unbekannt.');}
  }
  for(const key of dialect==='depot13'?['nominal','rate','amount','fxRate']:type==='depot'?['nominal','rate']:['amount']){
   numbers[key]=null;
   if(unknown(values[key]))issues.push(key+': Quellzahl unbekannt, nicht als 0 ergänzt.');
   else try{numbers[key]=sourceNumber(values[key]);}catch{issues.push(key+': deutsche Quellzahl nicht exakt lesbar.');}
  }
  for(const key of dialect==='depot13'?['unit','priceCurrency','amountCurrency']:type==='depot'?['unit','priceCurrency']:['amountCurrency']){
   if(unknown(values[key]))issues.push(key+': Einheit/Währung unbekannt; keine Annahme.');
   else if(header&&!(key==='unit'?/^(?:Stk\.?|Stück|%|[A-Z]{3})$/i:/^(?:[A-Z]{3}|%)$/).test(values[key]))issues.push(key+': Einheit/Währung ungeklärt.');
  }
  if(dialect)issues.push(type==='depot'?FLATEX_MISSING_SCOPE:FLATEX_MISSING_SCOPE.replace('Depotkennung','Kontokennung'));
  let kind=sourceKind(values,type,dialect,numbers.amount);
  const details=canonicalFlatexDetails(values.details);
  const m=/(?:^|\s)ORDER\s+(Kauf|Verkauf)\s+([A-Z]{2}[A-Z0-9]{10})\s+(\d+)(?:\s+Ausführung\b.*)?\s*$/i.exec(details);
  const alt=m?null:/\b(?:ORDER\s+)?(Kauf|Verkauf)\s+([A-Z]{2}[A-Z0-9]{10})\s+(?:Ausführung\s+)?(\d{9})\b/i.exec(details);
  const orderMatch=m??alt;
  const order=orderMatch?Object.freeze({type:orderMatch[1].toLowerCase()==='kauf'?'buy':'sell',
   isin:orderMatch[2].toUpperCase(),reference:orderMatch[3]}):null;
  // Keep the textual reference for conflict checks. A credit cannot settle a purchase.
  if(order&&kind==='unclassified'){
   const credit=!dialect&&type==='account'&&order.type==='buy'&&values.amountCurrency==='EUR'&&
    numbers.amount!==null&&units(numbers.amount)>0n;
   kind=credit?'order-credit-review':'order-'+order.type;
  }
  if(kind==='unclassified')issues.push('Quellereignis ungeklärt; keine Buchungsannahme.');
  if(order&&type==='depot'&&order.isin!==values.isin.toUpperCase())issues.push('Ordertext-ISIN widerspricht Depot-ISIN; keine Zuordnung.');
  if(unknown(values.transactionReference))issues.push('Bank-Transaktionsreferenz fehlt; keine globale Identität belegt.');
  return {line:record.line,fields:Object.freeze(fields),values:Object.freeze(values),numbers:Object.freeze(numbers),dates:Object.freeze(dates),kind,order,issues};
 });
 if(type==='depot'){
  const distributions=new Map();
  for(const row of rows.filter(row=>isFlatexDistributionLot(row)&&row.numbers.nominal!==null)){
   const key=JSON.stringify([row.values.depot,row.values.isin,row.dates.bookingDate]);
   const group=distributions.get(key)??[];group.push(row);distributions.set(key,group);
  }
  for(const group of distributions.values()){
   if(group.reduce((sum,row)=>sum+units(row.numbers.nominal),0n)!==0n)continue;
   for(const row of group){
    row.kind='distribution-lots';
    row.issues=row.issues.filter(issue=>!issue.startsWith('Quellereignis ungeklärt'));
   }
  }
 }
 const refs=new Map();
 for(const r of rows)if(!unknown(r.values.transactionReference)){const ref=r.values.transactionReference,list=refs.get(ref)||[];list.push(r);refs.set(ref,list);}
 for(const list of refs.values())if(list.length>1){const same=new Set(list.map(r=>JSON.stringify(r.fields))).size===1;for(const r of list)r.issues.push(same?'Identische Bankreferenz-Zeilen; alle Zeilen bleiben erhalten.':'Widersprüchliche Bankreferenz-Zeilen; keine automatische Auflösung.');}
 return Object.freeze({kind:'flatex-native-document-preview',version:1,type,...(dialect?{dialect}:{}),encoding,columns,...(header?{headerLine,sourceHeaders:headers,sourceRows:records.slice(1)}:{}),rows:Object.freeze(rows.map(r=>Object.freeze({...r,issues:Object.freeze(r.issues)}))),ready:false,writeEnabled:false,
  reason:'Nur lokale Originalformatprüfung. Keine Buchungen, Gegenbeine, Gebühren, Steuern, Bestände oder externen Kapitalflüsse werden daraus erzeugt.'});
}
export function parseFlatexNativeCSV(input){
 if(typeof input!=='string'||new TextEncoder().encode(input).length>2_000_000)throw Error('Flatex: maximal 2 MB CSV-Text erlaubt.');
 return project(input,'text');
}
export function readFlatexNativeBytes(bytes,{header}={}){
 if(!(bytes instanceof Uint8Array)||bytes.length>2_000_000)throw Error('Flatex: maximal 2 MB Originalbytes als Uint8Array erlaubt.');
 if((bytes[0]===255&&bytes[1]===254)||(bytes[0]===254&&bytes[1]===255)||(bytes[0]===0&&bytes[1]===0))throw Error('Flatex: UTF-16/32 ist nicht als bestätigtes Originalencoding freigegeben.');
 let text,encoding='utf-8';
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{text=decodeCP1252(bytes);encoding='windows-1252';}
 return project(text,encoding,header);
}
