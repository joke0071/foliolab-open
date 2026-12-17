import {units,exact} from './decimal.js';
import {verifiedClose,performanceIssues,portfolioExternalFlows,portfolioTwrIndex} from './performance.js';
import {localComparisonCalendar,securityTradingVenue} from './security-trading-calendar.js';
import {benchmarkListingIssue,benchmarkTradingDays,localBenchmarkId,vwceReference} from './historical-csv.js';

export function historyCardSamples(samples){
 const dated=samples.filter(s=>{
  const raw=s.totalEURExact??s.total;
  return raw!=null&&String(raw).trim()!==''&&Number.isFinite(Number(raw));
 });
 return dated.sort((a,b)=>a.date.localeCompare(b.date));
}

export function overviewChartView(view){return view;}

// The starting valuation already includes that day's flows. Link adjacent returns
// for drawdown so an external withdrawal alone cannot create a new loss.
export function periodGain(model,samples,basis,flowOptions){
 const unavailable=reason=>({points:[],gain:null,net:null,rate:null,drawdown:null,reason});
 if(basis!=='reconstructed')return unavailable('Für die persönliche Rendite werden bestätigte Vermögensstände benötigt.');
 if(samples.length<2)return unavailable('Für den Vergleich fehlt ein zweiter bestätigter Bewertungstag.');
 const first=samples[0],last=samples.at(-1);
 const issue=performanceIssues(model,first.date,last.date,[first,last],flowOptions)[0];
 if(issue)return unavailable(issue+'.');
 if(samples.some((s,i)=>i&&s.date<=samples[i-1].date))return unavailable('Die Reihenfolge der Bewertungen ist nicht eindeutig.');
 // A missing intermediate quote cannot invalidate either closing value.
 samples=samples.filter(verifiedClose);
 const pathIssue=performanceIssues(model,first.date,last.date,samples,flowOptions)[0];
 const flows=portfolioExternalFlows(model,flowOptions).filter(f=>f.date>first.date&&f.date<=last.date).sort((a,b)=>a.date.localeCompare(b.date));
 const amount=s=>units(s.totalEURExact??s.total);
 const asNumber=v=>Number(exact(v));
 const initial=amount(first);
 let cursor=0,net=0n,index=1,peak=1,rate=null,gain=0,startDate=null,broken=false,estimated=false;
 const points=[];
 for(let i=0;i<samples.length;i++){
  const sample=samples[i],end=amount(sample);
  let interval=0n,weightedDays=0n;
  const prev=samples[i-1];
  while(cursor<flows.length&&flows[cursor].date<=sample.date){
   const flow=flows[cursor++],v=units(flow.amountExactEUR??flow.amountEUR);
   interval+=v;
   if(v!==0n){
    weightedDays+=v*BigInt((Date.parse(sample.date)-Date.parse(flow.date))/864e5);
    if(startDate)estimated=true;
   }
  }
  net+=interval;
  gain=asNumber(end-initial-net);
  if(!startDate){
   if(end<=0n)continue;
   startDate=sample.date;rate=0;
  }else{
   const opening=amount(prev);
   const days=BigInt((Date.parse(sample.date)-Date.parse(prev.date))/864e5);
   const capitalDays=opening*days+weightedDays;
   if(capitalDays<=0n||end<0n){broken=true;break;}
   const change=Number((end-opening-interval)*days)/Number(capitalDays);
   const factor=1+change;
   if(factor<0||!Number.isFinite(index*factor)){broken=true;break;}
   rate+=index*change;
   index*=factor;
   peak=Math.max(peak,index);
  }
  points.push({date:sample.date,total:100*rate,drawdown:index/peak-1,breakBefore:sample.breakBefore,evidenceKind:sample.evidenceKind});
 }
 // A nonpositive percentage denominator must never suppress a provable EUR gain.
 if(broken){
  for(;cursor<flows.length;cursor++)net+=units(flows[cursor].amountExactEUR??flows[cursor].amountEUR);
  gain=asNumber(amount(last)-initial-net);
 }
 const comparable=!pathIssue&&!broken&&points.length>=2;
 const incomingEstimated=flows.some(f=>f.status==='estimated');
 const bridge={start:first.date,end:last.date,opening:exact(initial),net:exact(net),result:exact(amount(last)-initial-net),closing:exact(amount(last))};
 return {points:comparable?points:[],bridge,gain,net:asNumber(net),startDate,estimated:estimated||incomingEstimated,rate:comparable?rate:null,
  ...(incomingEstimated?{incomingEstimated}:{}),drawdown:comparable?index/peak-1:null,reason:comparable?'':pathIssue||'Für die Rendite fehlen zwei vergleichbare Werte ab positiver Kapitalbasis.'};
}

/** Summarize observed peaks on the existing linked return index. Raw wealth has no index. */
export function drawdownHistory(gain){
 if(gain.raw||gain.rate==null||gain.points.length<2)return null;
 let peak=gain.points[0].date,worst=null,recovered=null,gaps=false;
 const points=gain.points.map((point,i)=>{
  // Round-off from linking identical endpoint values must not prolong an episode.
  const drop=Math.abs(point.drawdown)<=4*Number.EPSILON?0:point.drawdown;
  if(i&&point.breakBefore)gaps=true;
  if(drop===0){
   if(worst&&!recovered)recovered=point.date;
   peak=point.date;
  }else if(!worst||drop<worst.drop){
   worst={peak,trough:point.date,drop};recovered=null;
  }
  return {date:point.date,total:100*drop,breakBefore:point.breakBefore};
 });
 const last=points.at(-1),days=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000;
 return {points,worst,recovered,gaps,current:last.total/100,lastDate:last.date,
  underwaterDays:gaps?null:days(peak,last.date),
  recoveryDays:!gaps&&recovered?days(worst.peak,recovered):null};
}

// Keep the measured change distinct from investment performance and its cash flows.
export function historyPeriodSummary(model,samples,basis,flowOptions){
 const result=periodGain(model,samples,basis,flowOptions);
 if(result.gain!==null||samples.length<2||basis!=='reconstructed')return result;
 const first=samples[0],last=samples.at(-1);
 if(first.date===last.date)return result;
 const value=s=>units(s.totalEURExact??s.total);
 const opening=value(first),end=value(last),difference=n=>Number(exact(n-opening));
 const ratio=n=>difference(n)/Number(exact(opening));
 const points=opening>0n?samples.map(s=>({date:s.date,total:100*ratio(value(s)),breakBefore:s.breakBefore,evidenceKind:s.evidenceKind})):[];
 const peak=samples.reduce((high,s)=>{const n=value(s);return n>high?n:high;},opening);
 const issues=performanceIssues(model,first.date,last.date,samples,flowOptions);
 const flowsOpen=issues.length>0;
 return {...result,raw:true,flowsOpen,change:difference(end),rate:points.length?ratio(end):null,points,
  drawdown:peak>0n?Number(exact(end-peak))/Number(exact(peak)):null,startDate:first.date};
}

// Income evidence is shared with the income tab. Each posting counts once,
// even when several filtered bookings reference the same journal entry.
export function filteredBookingNet(rows,incomeRecords){
 const ids=new Set(rows.map(row=>row.id));
 const journals=new Set(rows.map(row=>row.journalEntryId||row.id));
 let invested=0n,income=0n;
 for(const row of rows){
  if(row.type!=='buy'&&row.type!=='sell')continue;
  if(row.tradeExactEUR==null){invested=null;break;}
  const gross=units(row.tradeExactEUR);
  invested+=row.type==='buy'?gross:-gross;
 }
 for(const record of incomeRecords){
  const included=record.bookingIds.length?record.bookingIds.some(id=>ids.has(id)):journals.has(record.journalId);
  if(!included)continue;
  if(record.amountExactEUR==null){income=null;break;}
  const amount=units(record.amountExactEUR);
  income+=record.kind==='fee'||record.kind==='tax'?-amount:amount;
 }
 return {invested,income};
}

export function selectedLocalBenchmark(series,selection){
 if(selection!==null)return series.find(row=>localBenchmarkId(row)===selection)??null;
 const matches=series.filter(row=>row.symbol===vwceReference.symbol&&row.mic===vwceReference.mic&&
  !benchmarkListingIssue(row)&&row.priceType!=='priceReturn');
 return matches.length===1?matches[0]:null;
}

/** Compare one continuous, jointly evidenced interval in EUR. */
export function localBenchmarkComparison(model,days,series){
 const priceReturn=series.priceType==='priceReturn';
 const empty=reason=>({portfolio:[],reference:[],spread:null,reason});
 const listingIssue=benchmarkListingIssue(series);
 if(listingIssue)return empty(listingIssue);
 if(!days.length)return empty('Im Zeitraum fehlen belegte Portfoliobewertungen.');
 const first=days[0].date,last=days.at(-1).date;
 const from=first>series.points[0].date?first:series.points[0].date;
 const to=last<series.points.at(-1).date?last:series.points.at(-1).date;
 if(from>to)return empty('Portfolio und Referenz haben im Zeitraum keine gemeinsamen Kurstage.');
 const sessions=benchmarkTradingDays(series,from,to);
 const invalid=series.points.find(point=>point.date>=from&&point.date<=to&&!sessions.has(point.date));
 if(invalid)return empty(invalid.date+': Die gespeicherte Referenz enthält einen Kurs an einem handelsfreien Tag. Prüfe die CSV und importiere die korrigierte Reihe.');
 const referenceByDate=new Map(series.points.map(point=>[point.date,point]));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const portfolioCalendars=new Map();
 const calendarFor=position=>{
  if(!position||position.kind==='crypto'||position.kind==='cash')return null;
  const venue=securityTradingVenue(position);
  if(!portfolioCalendars.has(venue))portfolioCalendars.set(venue,localComparisonCalendar(position,from,to));
  return portfolioCalendars.get(venue);
 };
 const tradingStatus=(position,date)=>{
  const calendar=calendarFor(position);
  if(calendar&&date>=calendar.first&&date<=calendar.last)return calendar.sessions.has(date);
  return undefined;
 };
 const pricedOn=(position,date)=>{
  if(position?.kind==='crypto'||!position)return true;
  return tradingStatus(position,date)??![0,6].includes(new Date(date).getUTCDay());
 };
 const journalDates=new Set((model.journalEntries??[]).filter(entry=>entry.type!=='booking-management-audit').map(entry=>entry.date));
 const flowDates=new Set(portfolioExternalFlows(model).map(flow=>flow.date));
 const fxDates=new Map(Object.entries(model.priceHistories??{}).map(([id,history])=>[id,new Set(
  (history.fxPoints??[]).filter(point=>point.referenceDate).map(point=>point.date))]));
 const portfolioIssue=day=>{
  if(day.coverage!=='reconstructed'||day.totalEURExact==null)return day.missing?.[0]?.reason??'Vollständiger Portfoliowert fehlt.';
  for(const component of day.components){
   const id=component.positionId,position=positions.get(id);
   const currency=model.priceHistories?.[id]?.currency??(component.priceType==='crypto-daily'?'EUR':position?.currency);
   if(component.quantityExact!=='0'&&currency!=='EUR'&&!fxDates.get(id)?.has(day.date))
    return 'Datierter EUR-Wechselkursbeleg für '+(position?.name??id)+' fehlt.';
  }
  return '';
 };
 const candidates=[],referenceValues=new Map();
 const referenceStart=from>first?'Die lokale Referenzreihe beginnt am '+from+'.':'';
 let beforeStart='',gap='',flowGap=false;
 for(const day of days){
  const {date}=day;
  if(date<from||date>to)continue;
  const tradeDay=sessions.has(date),point=referenceByDate.get(date),flow=flowDates.has(date);
  const journalDay=flow||journalDates.has(date);
  const referenceIssue=!tradeDay?'':!point?'Schlusswert der Referenz fehlt.':
   series.currency!=='EUR'&&!point.rate?'Datierter EUR-Wechselkursbeleg der Referenz fehlt.':'';
  // A known market closure supplies no portfolio close for this comparison.
  const closed=day.missing?.length&&day.missing.every(item=>
   item.reason?.startsWith('Historischer Schlusskurs fehlt')&&tradingStatus(positions.get(item.positionId),date)===false);
  if(closed&&!journalDay&&!referenceIssue)continue;
  const required=tradeDay||journalDay||day.missing?.some(item=>pricedOn(positions.get(item.positionId),date));
  if(!required||(!candidates.length&&!tradeDay))continue;
  const valuationIssue=closed&&!journalDay?'':portfolioIssue(day);
  const issue=valuationIssue||referenceIssue||
   (!candidates.length&&Number(day.totalEURExact)<=0?'Positive Kapitalbasis fehlt.':'');
  if(issue){
   const missingBoundary=flow&&Boolean(valuationIssue);
   const reason=date+': '+(missingBoundary?'Bewertung an einer Geldflussgrenze unvollständig. ':'')+issue;
   if(candidates.length){gap=reason;flowGap=missingBoundary;break;}
   beforeStart ||= reason;
   continue;
  }
  candidates.push(day);
  if(tradeDay)referenceValues.set(date,point.total*(point.rate??1));
 }
 const startReason=[referenceStart,beforeStart].filter(Boolean).join(' ');
 if(!candidates.length)return empty(startReason||'Im Zeitraum fehlt ein gemeinsamer belegter Starttag.');
 const index=portfolioTwrIndex(model,candidates);
 const portfolio=index.points.filter(point=>referenceValues.has(point.date));
 if(portfolio.length<2)return empty(gap||index.reason||startReason||'Im Zeitraum fehlt ein zweiter gemeinsamer belegter Tag.');
 const reason=[startReason,index.reason||gap||(to<last?'Nach '+to+' endet die lokale Referenzreihe.':'')].filter(Boolean).join(' ');
 if(priceReturn)return {...empty(reason),period:{start:portfolio[0].date,end:portfolio.at(-1).date}};
 const base=referenceValues.get(portfolio[0].date);
 const reference=portfolio.map(({date})=>({date,total:referenceValues.get(date)/base*100}));
 const difference=portfolio.at(-1).total-reference.at(-1).total;
 return {portfolio,reference,spread:index.flowGap||flowGap?null:Math.abs(difference)<1e-10?0:difference,reason};
}
