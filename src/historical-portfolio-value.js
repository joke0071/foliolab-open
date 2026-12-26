import {dailyJournalMetrics} from './csv-daily.js';
import {importedPositions} from './csv-holdings.js';
/** Read-only aggregation of journal quantities and dated price evidence. */
import {historicalFxIndex,historicalJournalReplay,projectHistoricalPosition} from './historical-position-value.js';
import {units,exact} from './decimal.js';
import {valueSign} from './defi.js';
import {calendarDateLabel} from './format.js';
import {validateHoldingObservations} from './holding-observations.js';

// Only W07 identities with no dated inventory or movements can be outside
// the earlier scope. A backfilled journal takes precedence over that shortcut.
function earlierScope(model,replay){
 if(!model.holdingObservations||!replay?.ok)return;
 validateHoldingObservations(model);
 const ids=new Set();
 let cutoff;
 for(const {positionId,asOf} of model.holdingObservations){
  const line=replay.timeline.get(positionId),opening=line?.opening;
  if(!opening||opening.asOf||opening.setupObservation||opening.quantityExact!=='0'||
     line.days.length||line.undatedOpening||line.missingBookingJournal)continue;
  ids.add(positionId);
  if(!cutoff||asOf<cutoff)cutoff=asOf;
 }
 if(ids.size)return {ids,cutoff};
}

// Opt in only for the historical chart and returns. Keep the aggregate,
// its missing quantities and all later valuation gaps intact.
export function evidencedClose(day){
 if(!day.priorScope)return day;
 return {...day,portfolioCoverage:day.coverage,coverage:'reconstructed',totalEURExact:day.priorScope.totalEURExact,
  scopeLabel:'Belegter Teilbestand vor dem '+calendarDateLabel(day.priorScope.before)+' · Gesamtportfolio offen',missing:[]};
}

export function projectHistoricalPortfolio(model,{dates=null,histories={},fxByCurrency={},dailyThrough=null}={}){
 const sources=[...Object.values(model.priceHistories??{}),...Object.values(histories)];
 const evidenceDays=[
  ...sources.flatMap(h=>[...(h.points??[]).map(p=>Object.hasOwn(p,'valuationDate')?p.valuationDate:p.date),
   ...(h.fxPoints??[]).map(p=>p.date)]),
  ...Object.values(fxByCurrency).flatMap(points=>points.map(point=>point.date)),
  ...(model.walletHistory?.sessions||[]).filter(s=>s.chain!=='cosmos').flatMap(s=>[
   ...(s.quotes||[]).map(q=>q.date),...s.events.map(e=>e.timestamp?.slice(0,10))]),
  ...(model.journalEntries??[]).filter(e=>e.type!=='booking-management-audit').map(e=>e.date),
  ...(model.openingPositions??[]).map(o=>o.asOf),
 ].filter(Boolean).sort();
 const calendar=dates?[...new Set(dates)].sort():[];
 if(!dates&&evidenceDays.length){
  const first=Date.parse(evidenceDays[0]),last=Date.parse(dailyThrough??evidenceDays.at(-1));
  if((last-first)/86400000>=15000)throw Error('Bewertungszeitraum zu groß.');
  for(let day=first;day<=last;day+=86400000)calendar.push(new Date(day).toISOString().slice(0,10));
 }
 if(calendar.length>15000)throw Error('Bewertungszeitraum zu groß.');
 const positions=new Map(model.positions.map(p=>[p.id,p])),orphaned=new Set();
 const unknownAccounts=model.accounts.filter(a=>!a.type&&!model.positions.some(p=>p.accountId===a.id));
 for(const e of model.journalEntries??[])for(const p of e.postings)if(p.positionId&&!positions.has(p.positionId))orphaned.add(p.positionId);
 if(calendar.length*model.positions.length>2000000)throw Error('Historie zu groß für eine direkte Übersicht. Zeitraum oder Portfolioumfang eingrenzen.');
 // Position metadata is stable during this synchronous pure projection. Only
 // quantity equality and dated valuation remain inside the daily loop.
 const walletSignatures=new Map(model.positions.filter(p=>p.wallet?.enabled).map(p=>[p,JSON.stringify([p.wallet.chain,p.wallet.chainId,p.wallet.contract||''])]));
 const walletRules=new Map(model.positions.map(p=>{
  const target=p.valuationMode==='excluded'?model.positions.find(x=>x.id===p.representedByPositionId):null;
  const alias=Boolean(p.wallet?.enabled&&target?.wallet?.enabled&&p.accountId===target.accountId&&walletSignatures.get(p)===walletSignatures.get(target));
  const overlap=Boolean(p.wallet?.enabled&&model.positions.some(other=>other.id!==p.id&&other.valuationMode!=='excluded'&&other.accountId===p.accountId&&other.wallet?.enabled&&walletSignatures.get(other)===walletSignatures.get(p)));
  return [p,{target,alias,overlap}];
 }));
 const walletDaysCache=new Map(),fxIndex=historicalFxIndex(model,{histories,fxByCurrency});
 const metrics=dailyThrough&&calendar.length?dailyJournalMetrics(model,calendar):null;
 const quantityReplay=metrics?metrics.replay:model.positions.some(p=>!p.wallet?.enabled)?historicalJournalReplay(model):null;
 const earlier=earlierScope(model,quantityReplay);
 const projections=new Map(model.positions.map(p=>[p.id,projectHistoricalPosition(model,p.id,{
  dates:calendar,marketHistory:histories[p.id]??null,fxIndex,walletDaysCache,quantityReplay,
 }).rows]));
 // This index belongs to this pure projection only; dated eligibility and all journal validation remain unchanged.
 const unresolvedClearing=(model.journalEntries||[]).filter(e=>e.status==='unresolved-clearing');
 const days=calendar.map((date,index)=>{
  let sum=0n;const missing=[...orphaned].map(id=>({positionId:id,reason:'Historische Positionsidentität fehlt.'}));
  missing.push(...unknownAccounts.map(account=>({accountId:account.id,reason:'Historischer Kontoumfang nicht belegt.'})));
  const components=[];
  for(const p of model.positions){
   const row=projections.get(p.id)[index];
   // Wallet facts and staking/LST accounting need their explicit ownership
   // contract before inclusion. Do not fall back to a second journal balance.
   if(p.valuationMode==='excluded'){const rule=walletRules.get(p),other=rule.target&&projections.get(rule.target.id)?.[index];const alias=rule.alias&&row.quantityExact!==null&&row.quantityExact===other?.quantityExact;if(alias||row?.quantityExact==='0')continue;missing.push({positionId:p.id,reason:'Historischer Umfang der wirtschaftlichen Repräsentation nicht belegt. Keine doppelte oder rückwirkende Anrechnung.'});continue;}
   if(walletRules.get(p).overlap){missing.push({positionId:p.id,reason:'Überlappende Wallet-Positionen: Eigentümer-/Assetzuordnung prüfen.'});continue;}

   if(row?.valueEURExact===null||!row){missing.push({positionId:p.id,reason:row?.reason||'Historische Bewertung fehlt.',valuation:row});continue;}
   const signed=units(row.valueEURExact)*BigInt(valueSign(p));sum+=signed;components.push({...row,valueEURExact:exact(signed)});
  }
  if(unresolvedClearing.some(e=>e.date<=date)&&!missing.some(x=>x.reason==='Historisches Verrechnungskonto fehlt.'))missing.push({reason:'Historisches Verrechnungskonto fehlt.'});
  const complete=model.positions.length>0&&missing.length===0;
  // A collection of closed positions is not a zero valuation of the
  // remaining holdings when every real exposure is unpriced.
  const known=components.length&&(!metrics||complete||components.some(c=>c.quantityExact!=='0'));
  const scoped=earlier&&date<earlier.cutoff&&known&&missing.length===earlier.ids.size&&
   missing.every(x=>earlier.ids.has(x.positionId)&&x.valuation?.quantityExact===null);
  return {date,...metrics?.at(date,complete,components),
   ...(scoped?{priorScope:{before:earlier.cutoff,totalEURExact:exact(sum)}}:{}),totalEURExact:complete?exact(sum):null,
   partialEURExact:known?exact(sum):null,coverage:complete?'reconstructed':'partial',components,missing};
 });
 return {days};
}

export function historicalWealthView(model,basis='auto',{today=new Date().toISOString().slice(0,10)}={}){
 let projection;
 try{
  const native=model.bookings?.length&&importedPositions(model).length>0;
  projection=projectHistoricalPortfolio(model,{histories:model.csvSessionHistories,fxByCurrency:model.csvSessionFX,
   dailyThrough:native?today:null});
 }
 catch(error){return {samples:[],label:'Bewertung offen',basis:'unavailable',projection:{days:[]},reason:error.message};}
 const complete=projection.days.map(evidencedClose).filter(day=>day.totalEURExact!==null);
 const partial=projection.days.filter(day=>day.partialEURExact!==null);
 const usePartial=basis==='partial'||!complete.length;
 const rows=usePartial?partial:complete;
 const indexes=new Map(projection.days.map((row,index)=>[row.date,index]));
 const scope=row=>row.components.map(component=>component.positionId).join('|');
 const samples=rows.map((row,index)=>({
  ...row,
  totalEURExact:usePartial?row.partialEURExact:row.totalEURExact,
  breakBefore:index>0&&(indexes.get(row.date)!==indexes.get(rows[index-1].date)+1||
   usePartial&&(scope(row)!==scope(rows[index-1])||row.coverage==='partial'||rows[index-1].coverage==='partial')),
  detail:usePartial?'Bekannte Teilsumme · '+row.missing.map(item=>item.reason).slice(0,3).join(' · '):
   row.scopeLabel||'Bewertet aus belegten Beständen und Kursen',
 }));
 return {samples,label:!samples.length?'Bewertung offen':usePartial?'Bekannte Teilsumme':samples[0].scopeLabel||'Belegte Bestände und Kurse',
  basis:!samples.length?'unavailable':usePartial?'partial':'reconstructed',projection,
  reason:projection.days.flatMap(day=>day.missing)[0]?.reason??''};
}
