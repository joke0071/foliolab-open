// Stateless reconstruction. Products retain both fixed-point scales until display.
import {readFlatexNativeBytes,nativeFlatexScope,canonicalFlatexDetails} from './flatex-native.js';
import {validCalendarDate} from './transactions.js';
import {units,exact,SCALE} from './decimal.js';

const productScale=SCALE*SCALE;
const isinPattern=/^[A-Z]{2}[A-Z0-9]{10}$/;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function check(ok,message){if(!ok)throw Error(message);}
function decimal(value){
 check(['string','number'].includes(typeof value),'Dezimalwert in der Kursdatei prüfen.');
 return units(value);
}
function rounded(n,d=productScale){
 const abs=n<0n?-n:n;
 const hundredths=(abs*100n+d/2n)/d;
 return (n<0n&&hundredths?'-':'')+(hundredths/100n)+'.'+String(hundredths%100n).padStart(2,'0');
}
function productText(n){
 return (n/productScale)+'.'+String(n%productScale).padStart(36,'0');
}

function collect(files,{start,end},audit,parse){
 const seen=new Map(),conflicts=new Set(),dates=[];
 let scope;
 for(const [index,file] of files.entries()){
  const doc=parse(file);
  check(doc.type==='depot'&&!doc.dialect,'Nur klassische Flatex-Depotexporte mit Nummer und Depot auswählen. Konto-CSV entfernen.');
  audit.rows+=doc.rows.length;
  if(doc.rows.length===500)audit.warnings.push('Datei '+(index+1)+' enthält genau 500 Zeilen. Exportgrenze möglich. Zeitraum prüfen und ggf. Anschlussdatei gemeinsam auswählen.');
  for(const row of doc.rows){
   const {number,transactionReference:ta}=row.values,day=row.dates.bookingDate,depot=nativeFlatexScope(doc,row);
   const id=JSON.stringify([number,depot]);
   check([number,depot,ta].every(x=>x&&x!=='-')&&day,'Datei '+(index+1)+', Zeile '+row.line+': Nummer, Depot, TA-Nr. und Buchtag prüfen.');
   check(!scope||scope===id,'Depot oder Nummer wechselt. Nur Exporte desselben Depots wählen.');
   scope=id;
   if(day<start||day>end){audit.outside++;continue;}
   dates.push(day);
   if(!seen.has(ta))seen.set(ta,row);
   else if(JSON.stringify(seen.get(ta).fields)===JSON.stringify(row.fields))audit.duplicates++;
   else conflicts.add(ta);
  }
 }
 dates.sort();
 audit.first=dates[0];audit.last=dates.at(-1);
 audit.conflicts=conflicts.size;
 check(!conflicts.size,'Widersprüchliche TA-Nr. '+[...conflicts].slice(0,3).join(', ')+'. Originalzeilen vergleichen und korrigierten Export wählen.');
 check(seen.size,'Keine Buchungen im Zeitraum. Stichtage und Exporte abgleichen.');
 return seen.values();
}

function reconcile(rows,{start,opening,closing},audit){
 const holdings=new Map(),ending=new Map(),net=new Map(),orders=new Set(),byDay=new Map();
 for(const [isin,value] of Object.entries(opening)){
  check(isinPattern.test(isin)&&decimal(value)>=0n,'ISIN und Anfangsmenge im Auszug prüfen.');
  holdings.set(isin,decimal(value));
 }
 for(const [isin,p] of Object.entries(closing)){
  check(isinPattern.test(isin)&&record(p)&&decimal(p.quantity)>0n,'ISIN und Schlussmenge prüfen. Verkaufte Positionen im Schlussbestand weglassen.');
  ending.set(isin,decimal(p.quantity));
 }
 for(const row of rows){
  const {isin,unit,priceCurrency}=row.values,date=row.dates.bookingDate;
  const details=canonicalFlatexDetails(row.values.details),at=isin+' am '+date;
  check(isinPattern.test(isin)&&unit==='Stk.'&&row.numbers.nominal!=null,'ISIN und Stückzahl prüfen für '+at);
  const delta=units(row.numbers.nominal);
  const day=byDay.get(date)??{orders:[],lots:new Map()};
  byDay.set(date,day);
  if(row.kind==='accumulation'&&details==='Thesaurierung transparenter Fonds '+isin){
   const lot=day.lots.get(isin)??{isin,date,sum:0n,positive:0n,count:0};
   lot.sum+=delta;lot.count++;
   if(delta>0n)lot.positive+=delta;
   day.lots.set(isin,lot);
   continue;
  }
  check(row.order?.isin===isin&&/^Ausführung ORDER (Kauf|Verkauf) [A-Z]{2}[A-Z0-9]{10} \d+$/.test(details),
   'Unklare Buchung für '+at+'. Storno, Ausschüttung oder Sonderfall mit dem Original prüfen. Dafür ggf. den regulären CSV-Import nutzen.');
  check(date>start,'Order am Starttag. Einen früheren belegten Stichtag mit Kursen wählen.');
  check(!orders.has(row.order.reference),'Mehrere Ausführungen derselben Order für '+at+'. Teilfüllungen im regulären Import prüfen.');
  orders.add(row.order.reference);
  check(priceCurrency==='EUR'&&row.numbers.rate!=null&&units(row.numbers.rate)>0n&&(row.order.type==='buy'?delta>0n:delta<0n),
   'Orderrichtung, Stückzahl und EUR-Ausführungskurs prüfen für '+at);
  day.orders.push({isin,delta,flow:delta*units(row.numbers.rate)});
  net.set(isin,(net.get(isin)??0n)+delta);
 }
 audit.orders=orders.size;
 for(const isin of [...new Set([...holdings.keys(),...ending.keys(),...net.keys()])].sort()){
  const initial=holdings.get(isin)??0n,final=ending.get(isin)??0n;
  holdings.set(isin,initial);
  const diff=initial+(net.get(isin)??0n)-final;
  audit.balances.push({isin,start:exact(initial),end:exact(final),startDiff:exact(-diff),endDiff:exact(diff)});
 }
 for(const [date,day] of [...byDay].sort(([a],[b])=>a.localeCompare(b))){
  for(const lot of day.lots.values()){
   const balance=day.orders.reduce((v,o)=>v+(o.isin===lot.isin?o.delta:0n),holdings.get(lot.isin)??0n);
   audit.groups.push({date,isin:lot.isin,count:lot.count,ok:lot.sum===0n&&lot.positive>0n&&lot.positive===balance});
  }
  for(const o of day.orders)holdings.set(o.isin,holdings.get(o.isin)+o.delta);
 }
 check(audit.balances.every(b=>b.endDiff==='0'),'Bestandsabweichung. Alle Anschlussdateien gemeinsam auswählen und beide Stichtage je ISIN kontrollieren.');
 check(audit.groups.every(g=>g.ok),'Thesaurierung unvollständig oder Stückzahl abweichend. Beide Seiten der markierten Gruppe im Depotexport prüfen.');
 check(orders.size,'Keine belegten Orders. Zeitraum und Depotexport prüfen.');
 return byDay;
}

function valueDays(byDay,{start,end,prices,closing},audit){
 const holdings=new Map(),quotes=new Map(),days=[];
 for(const {isin,start:initial} of audit.balances){
  holdings.set(isin,units(initial));
  const series=new Map();
  check(Array.isArray(prices[isin]??[]),'Kursreihe prüfen für '+isin);
  for(const pair of prices[isin]??[]){
   check(Array.isArray(pair)&&pair.length===2,'Kurszeile prüfen für '+isin);
   const [day,quote]=pair;
   check(validCalendarDate(day)&&day>=start&&day<end&&!series.has(day)&&decimal(quote)>0n,
    'Kursdatum, Dublette oder Preis prüfen für '+isin+' am '+day);
   series.set(day,decimal(quote));
  }
  if(closing[isin]){
   check(closing[isin].price!=null&&decimal(closing[isin].price)>0n,'Schlusskurs ergänzen für '+isin+' am '+end);
   series.set(end,decimal(closing[isin].price));
  }
  quotes.set(isin,series);
 }
 // Keep the chained return as a rational number, including through weekends.
 let numerator=1n,denominator=1n,first,previous,flows=0n;
 for(let ms=Date.parse(start);ms<=Date.parse(end);ms+=86400000){
  const date=new Date(ms).toISOString().slice(0,10);
  let total=0n,flow=0n;
  for(const o of byDay.get(date)?.orders??[]){
   holdings.set(o.isin,holdings.get(o.isin)+o.delta);
   flow+=o.flow;
  }
  for(const [isin,q] of holdings){
   check(q>=0n,'Negativbestand für '+isin+' am '+date+'. Frühere Käufe und Anfangsmenge prüfen.');
   if(!q)continue;
   const price=quotes.get(isin).get(date);
   check(price,'EUR-Kurs fehlt für '+isin+' am '+date+'. Tageskurs in der Kursdatei ergänzen.');
   total+=q*price;
  }
  if(previous===undefined)first=total;
  else if(denominator){
   numerator*=total-flow;
   denominator*=previous;
  }
  flows+=flow;
  days.push({date,totalEURExact:productText(total)});
  previous=total;
 }
 return {days,value:rounded(previous),result:rounded(previous-first-flows),flow:rounded(flows),
  percent:denominator?rounded((numerator-denominator)*100n,denominator):null};
}

export function previewDepot(files,config){
 return compute(files,config,readFlatexNativeBytes);
}

// Only the read-only report accepts the immutable parser output from CSV intake.
// The original byte entry point and the journal planner retain their own guards.
export function previewParsedDepot(documents,config){
 return compute(documents,config,doc=>{
  check(doc&&Object.isFrozen(doc)&&Object.isFrozen(doc.rows)&&Array.isArray(doc.rows),'Depotexport erneut einlesen.');
  return doc;
 });
}

function compute(files,config,parse){
 const audit={rows:0,outside:0,duplicates:0,conflicts:0,warnings:[],groups:[],balances:[]};
 try{
  const {start,end,opening,closing,prices,method}=config??{};
  check(method==='securities'&&validCalendarDate(start)&&validCalendarDate(end)&&start<end&&Date.parse(end)-Date.parse(start)<=86400000*10000,
   'config.json mit Methode securities und gültigem Zeitraum bis 10.001 Tage wählen.');
  check(record(opening)&&Object.keys(opening).length&&record(closing)&&record(prices),'Anfangsbestand, Schlussbestand und EUR-Kursreihen in config.json ergänzen.');
  audit.start=start;audit.end=end;
  const events=reconcile(collect(files,config,audit,parse),config,audit);
  return {audit,...valueDays(events,config,audit)};
 }catch(error){return {audit,error:error.message};}
}
