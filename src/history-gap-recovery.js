import {alphaCache} from './alpha-vantage.js';
import {historyIdentity,retainedHistoryDraft} from './history-evidence-cache.js';
import {expectedSecurityTradingDays} from './security-trading-calendar.js';
import {fetchSecurityHistoryGap,securityHistoryGapSources} from './security-sources.js';
import {historicalExchangeRates} from './market.js';
import {validateImportedPriceHistory} from './historical-csv.js';
import {validCalendarDate} from './transactions.js';

const DAY=864e5;
const MAX_REQUESTS=12;
const MAX_INTERVAL_DAYS=180;
const changed=()=>Error('Portfolio geändert. Verlauf neu öffnen und erneut laden.');
const iso=ms=>new Date(ms).toISOString().slice(0,10);

export function historyGapRange(model,position,days,now=Date.now()){
 const to=iso(now-DAY);
 const localStart=model.priceHistories?.[position.id]?.points[0]?.date;
 const opening=model.openingPositions?.find(item=>item.positionId===position.id)?.asOf;
 const cutoff=iso(Date.parse(to)-((days??365)-1)*DAY);
 const floor=iso(Date.parse(to)-1825*DAY);
 const first=days===null&&localStart?(localStart<floor?floor:localStart):cutoff;
 const from=opening&&opening>first?opening:first;
 return {from:from>to?to:from,to};
}

export function historyGapCoverage(history,currency,dates){
 const prices=new Set(history?.points.map(point=>point.date));
 const fx=new Map(history?.fxPoints?.map(point=>[point.date,point]));
 return {
  prices:dates.filter(date=>!prices.has(date)),
  fx:currency==='EUR'?[]:dates.filter(date=>prices.has(date)&&!fx.get(date)?.referenceDate),
  protectedFX:currency==='EUR'?[]:dates.filter(date=>prices.has(date)&&fx.has(date)&&!fx.get(date).referenceDate),
 };
}
export function historyGapIntervals(dates,missing){
 const allowed=new Set(missing),result=[];
 let run=null;
 for(const date of dates){
  if(!allowed.has(date)){run=null;continue;}
  if(!run||(Date.parse(date)-Date.parse(run.from))/DAY>=MAX_INTERVAL_DAYS){
   run={from:date,to:date,dates:[]};result.push(run);
  }
  run.to=date;
  run.dates.push(date);
 }
 return result;
}

export function historyGapSource(position,settings,history){
 const sources=securityHistoryGapSources(position,settings);
 const provider=history?.provenance?.provider;
 if(history&&!provider)return {ready:false,reason:'Lokale CSV-Kurse bleiben geschützt. Kurslücken bitte in der geprüften CSV ergänzen.'};
 if(provider){
  const source=sources.find(item=>item.source===provider);
  return source?.ready?source:{ready:false,source:provider,reason:source?.reason||'Die gespeicherte Kursquelle ist derzeit nicht eingerichtet oder ausgewählt.'};
 }
 return sources.find(item=>item.ready)??{ready:false,reason:sources.map(item=>item.reason).filter(Boolean).join(' · ')||'Kein Kursanbieter für dieses Listing eingerichtet.'};
}

export function historyGapDraft(model,position,history,{source,points=[],fxPoints=[],rightsConfirmed}){
 if(!points.length&&!fxPoints.length)return model;
 if(!rightsConfirmed)throw Error('Nutzungs- und Speicherrecht für die Daten bestätigen.');
 if(history&&!history.provenance){
  const fx=new Map(history.fxPoints?.map(point=>[point.date,point]));
  for(const point of fxPoints)if(!fx.has(point.date))fx.set(point.date,point);
  const clean=validateImportedPriceHistory({...history,fxPoints:[...fx.values()].sort((a,b)=>a.date.localeCompare(b.date))},position);
  return {...model,priceHistories:{...model.priceHistories,[position.id]:clean}};
 }
 return retainedHistoryDraft(model,position.id,{
  source:source??history.source,currency:position.currency,
  points:points.length?points:history.points.slice(0,1),fxPoints
 },{rightsConfirmed,replace:false});
}

function abortableDelay(ms,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve();},ms);
  signal?.addEventListener('abort',cancel,{once:true});
 });
}

export async function recoverHistoryGaps({
 positionId,range,rightsConfirmed,read,assertCurrent,commit,signal,onProgress=()=>{},
 online=()=>globalThis.navigator?.onLine!==false,clock=()=>Date.now(),pause=abortableDelay,store=alphaCache(),
 fetcher=globalThis.fetch,prices=fetchSecurityHistoryGap,fx=historicalExchangeRates
}){
 let snapshot=read();
 const position=snapshot.model.positions.find(item=>item.id===positionId);
 if(!position)throw changed();
 const listingKey=p=>JSON.stringify([historyIdentity(p),p.listingSource]);
 const identity=listingKey(position),settings=snapshot.model.settings,settingsKey=JSON.stringify(settings);
 const dates=expectedSecurityTradingDays(position,range.from,range.to);
 const getHistory=()=>snapshot.model.priceHistories?.[positionId];
 const provider=historyGapSource(position,settings,getHistory());
 const coverage=()=>historyGapCoverage(getHistory(),position.currency,dates);
 const report=(message='')=>{const state={...coverage(),total:dates.length,requests,writes,message};onProgress(state);return state;};
 let requests=0,writes=0;
 const validate=()=>{
  signal?.throwIfAborted();
  const current=read(),listing=current.model.positions.find(item=>item.id===positionId);
  if(current.model!==snapshot.model||current.revision!==snapshot.revision||!listing||
     listingKey(listing)!==identity||JSON.stringify(current.model.settings)!==settingsKey)throw changed();
 };
 const check=async()=>{
  validate();
  await assertCurrent?.();
  validate();
 };
 const transport=(url,options)=>{
  signal?.throwIfAborted();
  return fetcher(url,{...options,signal:signal&&options.signal?AbortSignal.any([signal,options.signal]):signal??options.signal});
 };
 const save=async additions=>{
  await check();
  const draft=historyGapDraft(snapshot.model,position,getHistory(),{...additions,rightsConfirmed});
  if(draft===snapshot.model)return;
  await commit(draft,snapshot);
  snapshot=read();
  if(snapshot.model!==draft)throw changed();
  writes++;
  report();
 };
 const ask=async (source,load)=>{
  const key='history-429:'+source;
  for(let attempt=0;attempt<2;attempt++){
   await check();
   if(!online())throw Error('Offline. Der gespeicherte Zwischenstand ist verfügbar.');
   const until=await store.read(key);
   validate();
   const limitError=stamp=>Object.assign(Error('Anbieterlimit erreicht · '+source+' · erneut ab '+new Date(stamp).toLocaleString('de-AT')+'.'),{status:429});
   if(until>clock())throw limitError(until);
   if(requests>=MAX_REQUESTS)return null;
   requests++;report('Lädt '+source+' …');
   try{return await load();}
   catch(error){
    signal?.throwIfAborted();
    if(error.status!==429)throw error;
    const wait=Math.max(500,error.retryAfterMs||60000),resumeAt=clock()+wait;
    await store.update(key,old=>Math.max(old||0,resumeAt));
    if(attempt||wait>2000||requests>=MAX_REQUESTS)
     throw limitError(resumeAt);
    await pause(wait,signal);
   }
  }
 };

 const initial=report();
 if(!initial.prices.length&&!initial.fx.length)return report('Alle erwarteten Kurs- und FX-Beobachtungen sind gespeichert.');
 if(!rightsConfirmed)return report('Nutzungs- und Speicherrecht für die Daten bestätigen.');
 if(!online())return report('Offline. Der gespeicherte Zwischenstand ist verfügbar.');
 const notes=[];
 if(initial.prices.length&&provider.ready){
  const ranges=provider.mode==='window'?[{...range,dates:initial.prices}]:historyGapIntervals(dates,initial.prices);
  for(const interval of ranges){
   let data;
   try{data=await ask(provider.source,()=>prices(position,settings,provider.source,interval,transport));}
   catch(error){
    if(signal?.aborted||!online()||!error.status&&!(error.alpha||error.marketstack))throw error;
    notes.push(error.message);break;
   }
   if(!data)break;
   const missing=new Set(interval.dates);
   const points=data.points.filter(point=>missing.has(point.date));
   await save({source:data.source,points});
  }
 }else if(initial.prices.length)notes.push(provider.reason);
 const afterPrices=coverage();
 const blocked=new Set(afterPrices.protectedFX);
 if(blocked.size)notes.push('Ältere EUR-FX-Belege ohne Referenzdatum bleiben geschützt.');
 for(const interval of historyGapIntervals(dates,afterPrices.fx.filter(date=>!blocked.has(date)))){
  const data=await ask('Frankfurter',()=>fx(position.currency,interval.from,interval.to,transport,{attempts:1}));
  if(!data)break;
  const missing=new Set(interval.dates);
  await save({fxPoints:data.filter(point=>missing.has(point.date)&&validCalendarDate(point.referenceDate))});
 }
 const remaining=coverage();
 if(requests>=MAX_REQUESTS&&(remaining.prices.length||remaining.fx.length))notes.push('Abrufgrenze erreicht. Zum Fortsetzen erneut starten.');
 if(remaining.prices.length||remaining.fx.length)notes.push('Offene Tage ohne belegte Anbieterwerte bleiben sichtbar.');
 return report(notes.filter(Boolean).join(' ')||'Alle erwarteten Kurs- und FX-Beobachtungen sind gespeichert.');
}
