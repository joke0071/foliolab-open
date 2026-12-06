/** Documentary native CSV projection only. No portfolio, network, storage or import API. */
import {csvHeaderKey,indexCSVHeader,readCSVRecords} from './csv-records.js';
import {units,exact} from './decimal.js';
export const BITPANDA_HEADERS=Object.freeze(['Transaction ID','Timestamp','Transaction Type','In/Out','Amount Fiat','Fiat','Amount Asset','Asset','Asset market price','Asset market price currency','Asset class','Product ID','Fee','Fee asset','Fee percent','Spread','Spread Currency','Tax Fiat']);
export const BITPANDA_SIGNATURE=['Transaction ID','Timestamp','Transaction Type','In/Out','Amount Fiat','Fee asset'];
const headerLike=(cells,signature=BITPANDA_SIGNATURE)=>signature.filter(h=>cells.includes(h)).length>=3;
export const looksLikeBitpandaCSV=lexed=>Boolean(lexed?.records?.slice(0,21).some(r=>headerLike(r.cells.map(v=>v.trim()))));
// Exact, observed dialect aliases only. Keep the original spelling in values.
const shortTypes=new Set(['reward','transfer (stake)','transfer (unstake)','transfer(stake)','transfer(unstake)']);
export const canonicalBitpandaType=type=>type==='transfer(stake)'?'transfer (stake)':type==='transfer(unstake)'?'transfer (unstake)':type;
const types=new Set(['swap','buy','sell','deposit','withdrawal','transfer',...shortTypes]);
const numeric=['Amount Fiat','Amount Asset','Asset market price','Fee','Fee percent','Spread','Tax Fiat'];
const unknown=v=>v==null||v===''||v==='-';
const currencyCode=/^[a-z0-9][a-z0-9._-]{0,19}$/i;
export const isBitpandaAssetCode=value=>currencyCode.test(value??'');
const currencyPairs=[['Amount Fiat','Fiat'],['Amount Asset','Asset'],
 ['Asset market price','Asset market price currency'],['Fee','Fee asset'],['Spread','Spread Currency']];

// Market price, spread and the Fiat countervalue of a crypto movement are references.
function currencyRole(type,values,amountField,amount){
 if(amountField==='Fee')return units(amount)>0n?'fee':null;
 const fiat=values['Asset class']==='Fiat';
 if(amountField==='Amount Fiat')return fiat||type==='buy'||type==='sell'?'principal':'reference';
 if(amountField==='Amount Asset')return fiat?'reference':'principal';
 return 'reference';
}

export function bitpandaBookingIssues(row){
 const references=new Set((row.fieldFindings??[]).filter(f=>f.role==='reference').map(f=>f.message));
 return row.issues.filter(message=>!references.has(message)&&!message.includes('Wert unbekannt')&&
  !message.startsWith('Tax Fiat fehlt')&&!message.startsWith('Identische ID-Wiederholung')&&
  !/^(Asset market price|Spread|Fee percent): Zahl nicht exakt lesbar\.$/.test(message)&&
  !(['Amount Fiat','Amount Asset'].some(field=>message===field+': Zahl nicht exakt lesbar.'&&
    currencyRole(row.values['Transaction Type'],row.values,field,'0')==='reference')));
}
function sourceTime(value){
 const m=/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(\.\d{1,3})?(Z|[+-](\d\d):(\d\d))$/.exec(value);
 if(!m)return false;
 const local=m[1]+'T'+m[2]+(m[3]||'')+'Z',n=Date.parse(local);
 if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,19)!==m[1]+'T'+m[2])return false;
 return m[4]==='Z'||(Number(m[5])<=14&&Number(m[6])<60&&(Number(m[5])!==14||m[6]==='00'));
}
export function parseBitpandaCSV(input,bound){
 if(!bound&&(typeof input!=='string'||new TextEncoder().encode(input).length>2_000_000))throw Error('Bitpanda: maximal 2 MB UTF-8-Text erlaubt.');
 const records=bound?null:readCSVRecords(input,{delimiter:',',maxRecords:5021}).records;
 const header=bound?bound.index:records.findIndex(r=>headerLike(r.cells.map(v=>v.trim())));
 if(header<0||header>20)throw Error('Bitpanda: eindeutiger Header nach maximal 20 Vorspannrecords erforderlich.');
 const headers=(bound?.record??records[header]).cells.map(v=>v.trim());
 const {indexes,duplicates}=indexCSVHeader(headers);
 const optional=['txhash','tx_hash','transaction_hash','transaction hash','blockchain transaction id'];
 const hashColumn=optional.find(key=>indexes.has(key));
 const keys=BITPANDA_HEADERS.map(csvHeaderKey),positions=keys.map(key=>indexes.get(key));
 if(keys.some(key=>duplicates.has(key)))throw Error('Bitpanda: doppelte Pflichtspalte.');
 if(positions.includes(undefined)||!bound&&(headers.length!==18+Number(Boolean(hashColumn))||headers.slice(0,18).some((v,i)=>v!==BITPANDA_HEADERS[i])))throw Error('Bitpanda: das bestätigte 18-Spalten-Headerschema wird benötigt.');
 const data=bound?.records??records.slice(header+1);
 if(!data.length||data.length>5000)throw Error('Bitpanda: 1 bis 5.000 Datenzeilen erforderlich.');
 const rows=data.map(record=>{
  const cells=record.cells.map(v=>v.trim()),type=cells[positions[2]],omitted=cells.length===headers.length-1;
  const invalid=message=>Object.assign(Error(message),{line:record.line});
  if(headerLike(cells.map(csvHeaderKey),BITPANDA_SIGNATURE.map(csvHeaderKey)))throw invalid('Bitpanda: wiederholter oder gemischter Header.');
  if(cells.length!==headers.length&&!(omitted&&positions.at(-1)===headers.length-1&&shortTypes.has(type)))throw invalid('Bitpanda: abweichende Spaltenanzahl; nur bestätigte 17-Feld-Staking-/Rewardzeilen zulässig.');
  const values=Object.fromEntries(BITPANDA_HEADERS.map((h,i)=>[h,cells[positions[i]]??null])),numbers={},issues=[],fieldFindings=[];
  if(omitted)issues.push('Tax Fiat fehlt als Quellfeld; unbekannt, niemals als 0 ergänzt.');
  for(const [key,value]of Object.entries(values))if(value!==null&&(value.length>300||/[\u0000-\u001f]/.test(value)))issues.push(key+': ungewöhnliches oder langes Quellfeld.');
  for(const key of numeric){
   const v=values[key];numbers[key]=null;
   if(unknown(v)){issues.push(key+': Wert unbekannt, nicht nullgesetzt.');continue;}
   try{if(v.length>100||!/^[-+]?\d+(?:\.\d+)?$/.test(v))throw Error();numbers[key]=exact(units(v));}catch{issues.push(key+': Zahl nicht exakt lesbar.');}
  }
  if(!sourceTime(values.Timestamp))issues.push('Timestamp: Kalender, Uhrzeit oder expliziter Zeitoffset ungeklärt.');
  if(!types.has(type))issues.push('Unbekannter Transaktionstyp; keine Buchungsannahme.');
  if(!['incoming','outgoing'].includes(values['In/Out']))issues.push('Richtung ungeklärt; keine Vorzeichen- oder Cashflowannahme.');
  if(unknown(values['Transaction ID']))issues.push('Transaction ID fehlt; keine globale Identität belegt.');
  for(const [amountField,currencyField]of currencyPairs){
   const amount=numbers[amountField];
   if(amount===null||isBitpandaAssetCode(values[currencyField]))continue;
   const role=currencyRole(type,values,amountField,amount);
   if(!role)continue;
   const message=currencyField+': Währung/Asset zur Quellzahl ungeklärt.';
   issues.push(message);
   fieldFindings.push(Object.freeze({line:record.line,role,
    code:role==='reference'?'optional-reference-currency-missing':role==='fee'?'positive-fee-currency-missing':'principal-currency-missing',
    amountField,currencyField,amountColumn:indexes.get(csvHeaderKey(amountField))+1,
    currencyColumn:indexes.get(csvHeaderKey(currencyField))+1,message}));
  }
  const transferHash=hashColumn?cells[indexes.get(hashColumn)]:undefined;
  return {line:record.line,fieldCount:cells.length,values:Object.freeze(values),numbers:Object.freeze(numbers),issues,
   fieldFindings:Object.freeze(fieldFindings),
   ...(transferHash?{transferHash}:{})};
 });
 const ids=new Map();
 for(const row of rows){const id=row.values['Transaction ID'];if(!unknown(id)){const key=row.values['Transaction Type']==='swap'?JSON.stringify([id,row.values['In/Out']]):id;const list=ids.get(key)||[];list.push(row);ids.set(key,list);}}
 for(const list of ids.values())if(list.length>1){const same=new Set(list.map(r=>JSON.stringify(r.values))).size===1;for(const row of list)row.issues.push(same?'Identische ID-Wiederholung; alle Zeilen bleiben erhalten.':'Widersprüchliche ID-Zeilen; keine automatische Auflösung.');}
 return Object.freeze({kind:'bitpanda-document-preview',version:1,dialect:'bitpanda-18-v2',writeEnabled:false,ready:false,preambleRecords:header,
  rows:Object.freeze(rows.map(r=>Object.freeze({...r,issues:Object.freeze(r.issues)}))),
  reason:'Nur lokale Formatprüfung. Keine Buchungen, Bestände, Cashflows, Einstandswerte oder Steuerwerte werden übernommen. Unabhängige Bewertungen und vollständige Historie bleiben gesondert zu belegen.'});
}
