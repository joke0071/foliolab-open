import {positionQualityReview} from './position-quality-review.js';
import {validCalendarDate} from './transactions.js';
import {priceQuality} from './quote-quality.js';
import {observedHoldings} from './holding-observations.js';
import {calendarDateLabel,quoteDateLabel} from './format.js';

// A confirmed CSV export covers just its source view. Keep gaps and distinct views.
export function confirmedCSVExportPeriods(model){
 const accounts=new Set((model.accounts||[]).map(a=>a.id)),periods=new Map();
 for(const link of model.csvSourceState?.links??[]){
  if(link.complete!==true||!link.coverage||!accounts.has(link.accountId))continue;
  const {accountId,scope,view,coverage:{from,to}}=link;
  if(typeof view!=='string'||!view||!scope||!validCalendarDate(from)||!validCalendarDate(to)||from>to)continue;
  periods.set(JSON.stringify([accountId,scope,view,from,to]),{accountId,scope,view,coverage:{from,to}});
 }
 return [...periods.values()];
}

// Sort only the account display, leaving the annual view in its original order.
function csvFacts(sources){
 if(!sources)return [];
 return [...sources.keys()].sort().flatMap((key,index)=>{
  const suffix=sources.size>1?' · Quelle '+(index+1):'';
  return sources.get(key).sort((a,b)=>a.from.localeCompare(b.from)||a.to.localeCompare(b.to))
   .map(({from,to})=>'Beim Import bestätigter CSV-Exportzeitraum · '+calendarDateLabel(from)+' bis '+calendarDateLabel(to)+suffix);
 });
}

// Compare the displayed calendar days, never a fetch time or an account-wide date.
function holdingFact(p,opening,now,today,localDay){
 const setup=opening?.setupObservation===true;
 const initial=setup?opening.asOf:p.depotStatement?.date;
 const facts=[];
 let day='';
 if(validCalendarDate(initial)&&initial<=today){
  day=initial;
  facts.push((setup?'Bestandsstichtag bei Einrichtung ':'Bestätigter Depotauszug ')+calendarDateLabel(day));
 }
 const latest=p.observation;
 if(latest&&validCalendarDate(latest.asOf)&&latest.asOf>day&&latest.asOf<=today){
  day=latest.asOf;
  facts.push('Letzter bestätigter Bestand '+calendarDateLabel(day)+' · '+latest.quantityExact);
 }
 const quality=priceQuality(p,now);
 if(quality.state==='ignored')return facts.length?[p.name,...facts].join(' · '):'';
 const date=quality.state==='missing'?'':quoteDateLabel(p.quoteAsOf);
 if(!facts.length){
  if(!date||p.wallet?.enabled)return '';
  facts.push('Bestandsbestätigung unbekannt');
 }
 facts.push('Kursstand '+(date||'unbekannt'));
 let label=quality.label;
 if(day&&date&&quality.state==='confirmed'){
  const instant=p.quoteAsOf.length===10?null:new Date(p.quoteAsOf);
  const newer=instant?instant<=now&&localDay.format(instant)>day:p.quoteAsOf<=today&&p.quoteAsOf>day;
  if(newer)label='Anbieterkurs neuer als Bestandsnachweis';
 }
 if(date||['missing','derived','review'].includes(quality.state))facts.push(label);
 return [p.name,...facts].join(' · ');
}
/** Read-only inventory of evidence, never a completeness score or a bank balance.
 * Existing quality rules remain the sole source of price/history findings.
 */
export function accountEvidenceRows(model,now=Date.now()){
 const localDay=new Intl.DateTimeFormat('sv-SE'),today=localDay.format(now);
 // Filter before selecting the last observation: the local day can move backwards.
 const holdingObservations=model.holdingObservations?.filter(row=>validCalendarDate(row.asOf)&&row.asOf<=today);
 const holdings=holdingObservations?.length?observedHoldings({...model,holdingObservations}):model;
 const quality=new Map(positionQualityReview(holdings,now).map(row=>[row.id,row]));
 const positions=new Map(),bookings=new Map(),openings=new Map(),csvByAccount=new Map();
 for(const {accountId,scope,view,coverage} of confirmedCSVExportPeriods(model)){
  const sources=csvByAccount.get(accountId)||new Map(),key=JSON.stringify([view,scope]);
  const periods=sources.get(key)||[];
  periods.push(coverage);
  sources.set(key,periods);
  csvByAccount.set(accountId,sources);
 }
 for(const p of holdings.positions||[]){const rows=positions.get(p.accountId)||[];rows.push(p);positions.set(p.accountId,rows);}
 for(const b of model.bookings||[]){const rows=bookings.get(b.positionId)||[];rows.push(b);bookings.set(b.positionId,rows);}
 for(const o of model.openingPositions||[])openings.set(o.positionId,o);
 return (model.accounts||[]).map(account=>{
  // A position attached to a different provider is not evidence for this account.
  const owned=(positions.get(account.id)||[]).filter(p=>p.providerId===account.providerId);
  const entries=owned.flatMap(p=>bookings.get(p.id)||[]);
  const findings=owned.map(p=>quality.get(p.id)).filter(Boolean);
  return {accountId:account.id,providerId:account.providerId,positions:owned.length,
   setupFacts:owned.map(p=>holdingFact(p,openings.get(p.id),now,today,localDay)).filter(Boolean),
   csvFacts:csvFacts(csvByAccount.get(account.id)),
   archived:owned.filter(p=>p.archived===true).length,cash:owned.filter(p=>p.kind==='cash').length,
   quoteReview:findings.filter(r=>r.issues.some(i=>i.category==='quote')).length,
   historyReview:findings.filter(r=>r.issues.some(i=>i.category==='history')).length,
   openingUndated:owned.filter(p=>openings.has(p.id)&&!openings.get(p.id).asOf).length,
   openingAbsent:owned.filter(p=>!openings.has(p.id)).length,
   tradeCostsUnknown:entries.filter(b=>['buy','sell'].includes(b.type)&&(b.costsVerified===false||b.feeEUR==null||b.taxEUR==null)).length,
   imported:entries.filter(b=>b.importSource?.version===1&&b.importSource.accountId===account.id).length,
   unmatchedCashMovements:entries.filter(b=>['deposit','withdraw'].includes(b.type)&&!b.opening&&!b.transferMatch).length};
 });
}
