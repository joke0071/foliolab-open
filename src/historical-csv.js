import {expectedSecurityTradingDays,localComparisonCalendar,securityTradingVenue,xetraWhitMonday2021} from './security-trading-calendar.js';
import {units} from './decimal.js';
import {historyIdentity} from './history-evidence-cache.js';
/** Strict, offline historical closing-price CSV import; never reads or changes holdings. */
const MAX_BYTES=1500000,MAX_POINTS=6500;
const MAX_BENCHMARK_POINTS=2500;
const benchmarkValue=value=>typeof value==='number'&&value>=1e-12&&value<=1e9;
const ISO=/^\d{4}-\d{2}-\d{2}$/;
const dateOK=d=>ISO.test(d)&&!Number.isNaN(Date.parse(d))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d&&d<=new Date().toISOString().slice(0,10);
const header=x=>String(x??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function rowsCSV(text,delimiter){
 const rows=[];let cells=[],field='',quotes=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){
   if(quotes&&text[i+1]==='"'){field+='"';i++;}
   else if(!quotes&&field.trim()==='')quotes=true;
   else if(quotes)quotes=false;
   else throw Error('Fehlerhaftes CSV-Anführungszeichen.');
  }else if(c===delimiter&&!quotes){cells.push(field.trim());field='';}
  else if((c==='\r'||c==='\n')&&!quotes){
   cells.push(field.trim());field='';if(cells.some(Boolean))rows.push(cells);
   cells=[];if(c==='\r'&&text[i+1]==='\n')i++;
   if(rows.length>MAX_POINTS+40)throw Error('Zu viele CSV-Zeilen.');
  }else field+=c;
 }
 if(quotes)throw Error('CSV-Datei enthält unvollständige Anführungszeichen.');
 cells.push(field.trim());if(cells.some(Boolean))rows.push(cells);
 return rows;
}
function parseDate(raw){
 let s=String(raw??'').trim();
 if(/^\d{4}-\d{2}-\d{2}T/.test(s))s=s.slice(0,10);
 if(/^\d{1,2}[./]\d{1,2}[./]\d{4}$/.test(s)){
  const [day,month,year]=s.split(/[./]/);s=year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0');
 }
 if(!dateOK(s))throw Error('Ungültiges oder zukünftiges Kursdatum: '+s.slice(0,24));
 return s;
}
function parseNumber(raw){
 let s=String(raw??'').trim().replace(/\s/g,'').replace(/[€$£]/g,'');
 if(!s||/[a-z]/i.test(s)||s.includes('%'))throw Error('Kurswert fehlt oder ist ungültig.');
 if(s.includes(',')&&s.includes('.')){
  if(s.lastIndexOf(',')>s.lastIndexOf('.'))s=s.replace(/\./g,'').replace(',','.');
  else s=s.replace(/,/g,'');
 }else if(s.includes(','))s=s.replace(',','.');
 if(!/^\d+(?:\.\d+)?$/.test(s))throw Error('Ungültiges Kurszahlenformat.');
 const n=Number(s);if(!Number.isFinite(n)||n<=0||n>1000000000)throw Error('Kurs muss größer als null und plausibel sein.');
 return n;
}
function matchColumn(cols,exact,partial=[]){
 for(const word of exact){const idx=cols.indexOf(word);if(idx>=0)return idx;}
 for(const word of partial){const idx=cols.findIndex(x=>x.startsWith(word));if(idx>=0)return idx;}
 return -1;
}
function historyCSVRows(text){
 if(typeof text!=='string'||text.length>MAX_BYTES||text.length<12)throw Error('CSV fehlt oder ist zu groß (max. 1,5 MB).');
 const input=text.replace(/^\uFEFF/,'');
 const first=input.split(/\r?\n/,1)[0];
 const candidate=[',',';','\t'].map(d=>[d,rowsCSV(first,d)[0]?.length||0]).sort((a,b)=>b[1]-a[1])[0];
 const delimiter=candidate?.[1]>=2?candidate[0]:null;
 if(!delimiter)throw Error('CSV benötigt getrennte Spalten (Komma, Semikolon oder Tab).');
 return rowsCSV(input,delimiter);
}
export function parseHistoricalPriceCSV(text,position){
 const rows=historyCSVRows(text);
 if(rows.length<3)throw Error('Mindestens zwei Kursdaten und eine Kopfzeile erforderlich.');
 const h=rows[0].map(header);
 const date=matchColumn(h,['datum','date','datetime','tradingdate','handelsdatum','zeitstempel','timestamp']);
 const price=matchColumn(h,['schlusskurs','schluss','close','closingprice','kurs','price','last','wert']);
 const curr=matchColumn(h,['currency','wahrung','kurswahrung','waehrung']);
 const symbol=matchColumn(h,['ticker','symbol','borsenkurzel','boersenkurzel']);
 const isin=matchColumn(h,['isin']);
 if(price<0&&h.some(x=>['adjclose','adjustedclose','schlusskursbereinigt'].includes(x)))throw Error('Bereinigte Kurse sind keine damaligen Depotwerte. Bitte rohe Schlusskurse (Close) importieren.');
 if(date<0||price<0||date===price)throw Error('Spalten „Datum/Date“ und „Schlusskurs/Close“ fehlen.');
 const requestedCurrency=String(position.currency||'EUR').toUpperCase();
 const points=new Map();
 for(let i=1;i<rows.length;i++){
  const r=rows[i];if(r.length!==h.length)throw Error('CSV hat in Zeile '+(i+1)+' eine abweichende Spaltenzahl.');
  const d=parseDate(r[date]),v=parseNumber(r[price]);
  if(curr>=0&&String(r[curr]).trim().toUpperCase()!==requestedCurrency)throw Error('CSV-Kurswährung weicht von der Position ab (Zeile '+(i+1)+').');
  if(symbol>=0&&position.symbol&&String(r[symbol]).trim().toUpperCase()!==String(position.symbol).trim().toUpperCase())throw Error('CSV-Ticker passt nicht zur gewählten Position.');
  if(isin>=0&&position.isin&&String(r[isin]).trim().toUpperCase()!==String(position.isin).trim().toUpperCase())throw Error('CSV-ISIN passt nicht zur gewählten Position.');
  if(points.has(d)&&points.get(d)!==v)throw Error('Widersprüchliche CSV-Kurse am '+d+'.');
  points.set(d,v);
 }
 if(points.size<2)throw Error('Mindestens zwei unterschiedliche Kurstage erforderlich.');
 const ordered=[...points].sort(([a],[b])=>a.localeCompare(b)).map(([date,total])=>({date,total}));
 return validateImportedPriceHistory({currency:requestedCurrency,source:'CSV (selbst geprüft)',points:ordered},position);
}
export function validateImportedPriceHistory(history,position){
 const retained=history?.provenance;
 if(!history||typeof history!=='object'||Array.isArray(history)||history.source!=='CSV (selbst geprüft)'&&!retained)throw Error('Ungültige CSV-Kurshistorie.');
 const currency=String(history.currency||'').toUpperCase();
 if(!/^[A-Z]{3}$/.test(currency)||(position&&currency!==String(position.currency||'EUR').toUpperCase()&&!(retained&&position.kind==='crypto'&&currency==='EUR')))throw Error('Kurshistorie und Position haben unterschiedliche Währungen.');
 if(!Array.isArray(history.points)||history.points.length<(retained&&position?.kind!=='crypto'?1:2)||history.points.length>MAX_POINTS)throw Error('Historische Kurse überschreiten die Datenlimits.');
 let last='';
 const points=history.points.map(row=>{
  const d=String(row?.date||''),n=Number(row?.total);
  if(!dateOK(d)||d<=last||!Number.isFinite(n)||n<=0||n>1000000000)throw Error('Beschädigte oder unsortierte historische Kurse.');
  last=d;
  if(retained&&Object.hasOwn(row,'valuationDate')){if(row.valuationDate!==null&&!dateOK(row.valuationDate))throw Error('Krypto-Bewertungszeitpunkt ungültig.');return {date:d,total:n,valuationDate:row.valuationDate};}return {date:d,total:n};
 });
 const fxPoints=(history.fxPoints||[]).map(r=>{if(!dateOK(r.date)||r.currency!==currency||r.source!=='Frankfurter'||!(Number(r.rate)>0)||!Number.isFinite(Number(r.rate)))throw Error('Historische FX-Daten beschädigt.');if(r.referenceDate&&(!dateOK(r.referenceDate)||r.referenceDate>r.date||(Date.parse(r.date)-Date.parse(r.referenceDate))/864e5>7))throw Error('Historischer FX-Zeitbezug ungültig.');return {date:r.date,currency,rate:String(r.rate),source:'Frankfurter',...(r.referenceDate?{referenceDate:r.referenceDate}:{})};});
 if(fxPoints.length>6500||new Set(fxPoints.map(r=>r.date)).size!==fxPoints.length)throw Error('FX-Datenlimit oder doppelte Tage.');
 if(!retained)return {currency,source:'CSV (selbst geprüft)',points,...(fxPoints.length?{fxPoints}:{})};
 const names={alpha:/^Alpha Vantage/,marketstack:/^Marketstack/,eodhd:/^EODHD/,twelve:/^Twelve Data/,fmp:/^Financial Modeling Prep/,coingecko:/^CoinGecko/,coinpaprika:/^CoinPaprika/};
 if(retained.schema!==1||retained.retention!=='user-confirmed'||!names[retained.provider]?.test(history.source)||history.source.length>180||/[\u0000-\u001f]/.test(history.source)||!position||retained.identity!==historyIdentity(position)||history.priceType!==(position.kind==='crypto'?'crypto-daily':'close'))throw Error('Kursquelle, Kursart oder Positionsbindung nicht bestätigt.');

 return {currency,source:history.source,points,priceType:history.priceType,fxPoints,provenance:{schema:1,provider:retained.provider,identity:retained.identity,retention:'user-confirmed'}};
}
export function importedHistoryForPeriod(model,position,days=30,now=Date.now()){
 const data=model.priceHistories?.[position.id];
 if(!data)return null;
 const valid=validateImportedPriceHistory(data,position);
 if(![7,30,90,180,365,1096,1826,'max'].includes(days))throw Error('Unbekannter Diagrammzeitraum.');
 const start=days==='max'?'0000-01-01':new Date(now-(days-1)*86400000).toISOString().slice(0,10),end=new Date(now).toISOString().slice(0,10);
 return {kind:'market',source:valid.source,currency:valid.currency,...(valid.fxPoints?{fxPoints:valid.fxPoints}:{}),
  points:valid.points.filter(p=>p.date>=start&&p.date<=end)};
}

export const benchmarkPriceTypes={
 totalReturn:'Total Return (reinvestierte Erträge)',
 adjustedTotalReturn:'Adjustierter Schlusskurs (reinvestierte Erträge)',
 priceReturn:'Price Return (ohne reinvestierte Erträge)'
};
export const vwceReference=Object.freeze({symbol:'VWCE',mic:'XETR',isin:'IE00BK5BQT80',currency:'EUR',fundBaseCurrency:'USD',firstTradingDate:'2019-07-25'});
export function benchmarkListingIssue({symbol,mic,isin,currency}){
 if(securityTradingVenue({mic})!==vwceReference.mic||(symbol!==vwceReference.symbol&&isin!==vwceReference.isin))return '';
 if(symbol===vwceReference.symbol&&isin===vwceReference.isin&&currency===vwceReference.currency)return '';
 return 'Die Xetra-Referenz für VWCE benötigt Ticker VWCE, ISIN IE00BK5BQT80 und Handelswährung EUR.';
}
export function localBenchmarkId({name,symbol,mic,isin,currency,priceType}){
 return JSON.stringify([symbol,mic,isin,currency,priceType,name]);
}
export function benchmarkTradingDays(series,from,to){
 if(securityTradingVenue(series)!==vwceReference.mic||series.symbol!==vwceReference.symbol||benchmarkListingIssue(series))
  return new Set(expectedSecurityTradingDays(series,from,to));
 const calendar=localComparisonCalendar(series,from,to);
 if(!calendar||from<vwceReference.firstTradingDate||calendar.first!==from||calendar.last!==to)
  throw Error('VWCE-Referenz außerhalb des unterstützten Zeitraums (25.07.2019 bis 31.12.2028).');
 return calendar.sessions;
}
export function validateLocalBenchmark(series,{stored=false}={}){
 const {name,symbol,mic,isin,currency,priceType,points}=series??{};
 if(typeof name!=='string'||!name.trim()||name.length>120||/[\u0000-\u001f]/.test(name)||
    typeof symbol!=='string'||!/^[A-Z0-9._-]{1,32}$/.test(symbol)||
    typeof isin!=='string'||isin!==''&&!/^[A-Z]{2}[A-Z0-9]{10}$/.test(isin)||
    typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency)||!Object.hasOwn(benchmarkPriceTypes,priceType))
  throw Error('Name, Ticker, Handelsplatz, Währung oder Kursart der Referenz sind ungültig.');
 if(!Array.isArray(points)||points.length<2)
  throw Error('Die Referenz braucht mindestens zwei unterschiedliche Kurstage.');
 if(points.length>MAX_BENCHMARK_POINTS)throw Error('Die Referenz erlaubt höchstens '+MAX_BENCHMARK_POINTS+' Kurszeilen.');
 const start=points[0]?.date,end=points.at(-1)?.date;
 const calendar=benchmarkTradingDays({symbol,mic,isin,currency},start,end);
 let last='';
 const checked=points.map(point=>{
  const {date,total,rate,referenceDate}=point??{};
  // Keep older saved portfolios readable. The comparison reports the invalid
  // observation until the user replaces the reference with a corrected CSV.
  const legacyClosure=stored&&date===xetraWhitMonday2021&&start>='2021-01-01'&&Date.parse(end)-Date.parse(start)<1826*864e5;
  if(!dateOK(date)||(!calendar.has(date)&&!legacyClosure)||date<=last||!benchmarkValue(total))
   throw Error('Referenzkurs ungültig, doppelt, unsortiert oder außerhalb der Handelszeiten: '+date+'.');
  last=date;
  if(currency==='EUR'&&(rate!=null||referenceDate!=null))
   throw Error('EUR-Referenz benötigt keinen Wechselkurs.');
  if(rate==null&&referenceDate==null)return {date,total};
  if(!benchmarkValue(rate)||typeof referenceDate!=='string'||
     !dateOK(referenceDate)||referenceDate>date||Date.parse(date)-Date.parse(referenceDate)>7*864e5)
   throw Error('Datierter EUR-Wechselkursbeleg der Referenz ungültig: '+date+'.');
  return {date,total,rate,referenceDate};
 });
 return {name,symbol,mic,isin,currency,priceType,points:checked};
}
// The second series is transient. Equal prices do not establish independent provenance.
export function parseLocalBenchmarkCSV(text,{control}={}){
 if(control===undefined)return parseBenchmark(text,false);
 const primary=parseBenchmark(text,true),other=parseBenchmark(control,true);
 const label=s=>s.name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
 if(label(primary)===label(other))throw Error('Verwende unterschiedliche Quellennamen in der Spalte Name.');
 const start=vwceReference.firstTradingDate;
 const end=[primary,other].map(s=>s.points.at(-1).date).sort().at(-1);
 const sessions=benchmarkTradingDays(primary,start,end);
 let i=0;
 for(const date of sessions){
  const a=primary.points[i],b=other.points[i];
  if(a?.date!==date||b?.date!==date){
   const missing=a?.date===date?'der Prüfdatei':b?.date===date?'der Referenz':'beiden Dateien';
   throw Error('VWCE-Abgleich am '+date+': Schlusskurs fehlt in '+missing+'.');
  }
  if(a.total!==b.total)throw Error('VWCE-Abgleich am '+date+': adjustierte Schlusskurse weichen ab.');
  i++;
 }
 return primary;
}
function parseBenchmark(text,paired){
 const [first,...rows]=historyCSVRows(text);
 if(!first||rows.length<2)throw Error('Referenz-CSV benötigt eine Kopfzeile und mindestens zwei Kurstage.');
 if(rows.length>MAX_BENCHMARK_POINTS)throw Error('Die Referenz erlaubt höchstens '+MAX_BENCHMARK_POINTS+' Kurszeilen.');
 const columns=first.map(header);
 const column=key=>columns.indexOf(key);
 const priceTypes=Object.keys(benchmarkPriceTypes).filter(key=>column(key.toLowerCase())>=0);
 if(!priceTypes.length&&columns.some(key=>['nav','netassetvalue','fondsnav'].includes(key)))
  throw Error('Ein Fonds-NAV ist kein Börsenkurs. Verwende eine belegte Reihe der gewählten Notierung.');
 if(priceTypes.length!==1||new Set(columns).size!==columns.length||
    ['date','name','ticker','mic','currency'].some(key=>column(key)<0))
  throw Error('Referenz-CSV benötigt Date, Name, Ticker, MIC, Currency und genau eine Kursart: TotalReturn, AdjustedTotalReturn oder PriceReturn.');
 const [priceType]=priceTypes;
 if(paired&&(priceType!=='adjustedTotalReturn'||columns.length!==7||column('isin')<0))
  throw Error('VWCE-Abgleich benötigt Date, AdjustedTotalReturn, Name, Ticker, MIC, ISIN und Currency.');
 let listing;
 const points=rows.map((row,i)=>{
  if(row.length!==columns.length)throw Error('Abweichende Spaltenzahl in Zeile '+(i+2)+'.');
  const get=key=>row[column(key)]??'';
  const identity={name:get('name'),symbol:get('ticker').toUpperCase(),mic:get('mic').toUpperCase(),
   isin:get('isin').toUpperCase(),currency:get('currency').toUpperCase(),priceType};
  listing??=identity;
  if(localBenchmarkId(listing)!==localBenchmarkId(identity))throw Error('Listing oder Name wechseln in Zeile '+(i+2)+'.');
  const rawDate=get('date'),rawValue=get(priceType.toLowerCase());
  if(/^\d{4}-\d{2}-\d{2}T/i.test(rawDate))
   throw Error('Date benötigt das Handelsdatum am Börsenplatz ohne Uhrzeit (Zeile '+(i+2)+').');
  if(identity.currency==='EUR'&&/[$£]/.test(rawValue))
   throw Error('Währungssymbol widerspricht EUR. Currency enthält die Handelswährung (Zeile '+(i+2)+').');
  const date=parseDate(rawDate);
  const total=parseNumber(rawValue);
  if(paired){
   // Never accept distinct decimal inputs just because Number rounded them alike.
   if(!/^\d{1,10}(?:[.,]\d{1,18})?$/.test(rawValue)||units(rawValue)!==units(total))
    throw Error('VWCE-Abgleich am '+date+': Kurs nicht eindeutig und verlustfrei als Dezimalzahl lesbar.');
  }
  const rate=get('eurperunit'),referenceDate=get('fxdate');
  return {date,total,...(rate||referenceDate?{rate:parseNumber(rate),referenceDate:parseDate(referenceDate)}:{})};
 });
 const listingIssue=benchmarkListingIssue(listing);
 if(listingIssue)throw Error(listingIssue);
 if(paired&&['symbol','mic','isin','currency'].some(key=>listing[key]!==vwceReference[key]))
  throw Error('VWCE-Abgleich nur für VWCE, XETR, IE00BK5BQT80 und EUR.');
 return validateLocalBenchmark({...listing,points:points.sort((a,b)=>a.date.localeCompare(b.date))});
}
export function validateLocalBenchmarks(series){
 if(!Array.isArray(series)||series.length>10)throw Error('Bis zu zehn lokale Referenzen sind möglich.');
 const checked=series.map(reference=>validateLocalBenchmark(reference,{stored:true}));
 if(new Set(checked.map(localBenchmarkId)).size!==checked.length)throw Error('Doppelte lokale Referenz im Datenstand.');
 return checked;
}
