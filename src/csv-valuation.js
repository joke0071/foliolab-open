// Read-only enrichment. The journal, asset keys, imported lots and Undo owner
// always refer to the canonical portfolio, never to this short-lived view.
import {csvAssetIdentity} from './import-identity.js';
import {loadAllCrypto} from './instrument-catalog.js';
import {registryCoin,registryCoins,compatibleReference} from './asset-registry.js';
import {referenceSearch} from './reference-listings.js';
import {directoryAge,loadSecurityDirectories,searchSecurityDirectories} from './security-catalog.js';
import {cryptoPrices,coinQuoteFreshness,exchangeRateQuote,historicalExchangeRates} from './market.js';
import {alphaCache,alphaListing,parseAlphaDaily} from './alpha-vantage.js';
import {marketstackListing,parseMarketstackDaily,expectedMarketstackDate} from './marketstack.js';
import {refreshScope,REFRESH_INTERVALS,refreshFrequency} from './refresh-frequency.js';
import {fetchSecurityQuote,marketSourceOptions} from './security-sources.js';
import {marketHistoryCapability,fetchPositionMarketHistory} from './position-history.js';
import {positionFX} from './fx-state.js';
import {historyIdentity} from './history-evidence-cache.js';
import {localHistoricalPrices,historicalJournalReplay,historicalQuantityRows,historicalFxIndex} from './historical-position-value.js';
import {priceQuality} from './quote-quality.js';
import {units} from './decimal.js';
import {importedPositions} from './csv-holdings.js';
const securities=['stock','fund','etf'];
const needsFX=p=>p.kind==='cash'&&p.currency!=='EUR'&&!p.cashOpenFrom;
export function hasCSVMarketPositions(model){
 return importedPositions(model).some(p=>p.kind==='crypto'||securities.includes(p.kind)||needsFX(p));
}

// The budget is separate from financial data. Use one opaque digest, not a
// portfolio, source list or credential, under the existing market-cache reset.
export async function csvRefreshDue(model,{store=alphaCache(),now=Date.now()}={}){
 const interval=REFRESH_INTERVALS[refreshFrequency(model.settings.autoRefresh)];
 if(!interval)return false;
 const scope=await refreshScope(model);
 let due=false;
 await store.update('csv-valuation-v1',previous=>{
  if(previous?.scope===scope&&now-previous.at<interval)return previous;
  due=true;return {scope,at:now};
 });
 return due;
}
export function resolveCSVInstrument(p,directories=[],catalog=[]){
 if(p.currency!=='EUR'||p.wallet?.enabled)return null;
 const symbol=p.symbol?.trim().toUpperCase();
 if(p.kind==='crypto'){
  if(!symbol)return null;
  const known=registryCoin(p);
  if(known)return {...p,coinId:known.id};
  // A rejected reference must never be revived by a weaker catalog search.
  if(p.chain||p.contract||registryCoins.some(c=>c.symbol===symbol))return null;
  const name=(p.name||symbol).trim().toUpperCase();
  const exact=catalog.filter(c=>c.symbol===symbol&&/^[a-z0-9-]{2,100}$/.test(c.id)&&
    (p.coinId?c.id===p.coinId:name!==symbol&&c.name.toUpperCase()===name));
  return exact.length===1?{...p,coinId:exact[0].id}:null;
 }
 if(!securities.includes(p.kind))return null;
 const fresh=directories.filter(d=>!directoryAge(d).stale);
 const entries=p.wkn?[...fresh.flatMap(d=>d.entries),...referenceSearch(p.wkn)]:[];
 const identity=csvAssetIdentity(p,entries);
 if(p.wkn&&csvAssetIdentity({...p,isin:''},entries)?.[1]!==identity?.[1])return null;
 if(identity?.[0]!=='isin')return null;
 const isin=identity[1];
 const choices=securities.map(kind=>searchSecurityDirectories(isin,kind,fresh));
 if(choices.some(c=>c.total>c.results.length))return null;
 const listings=new Map();
 for(const row of [...choices.flatMap(c=>c.results),...referenceSearch(isin)]){
  if(row.isin!==isin||!row.symbol||!row.mic||row.currency!==p.currency||
    symbol&&symbol!==isin&&symbol!==row.symbol||p.mic&&row.mic!==p.mic||
    p.exchange&&![row.exchange,row.mic].some(v=>v?.toUpperCase()===p.exchange.toUpperCase())||
    p.eodhdSymbol&&p.eodhdSymbol!==row.eodhdSymbol)continue;
  if(!compatibleReference(row))return null;
  listings.set([row.symbol,row.mic,row.currency].join('|'),row);
 }
 if(listings.size!==1)return null;
 const [hit]=listings.values();
 return {...p,isin,kind:hit.kind,symbol:hit.symbol,mic:hit.mic,exchange:hit.exchange,
  eodhdSymbol:hit.eodhdSymbol||'',listingSource:hit.source};
}

const freshQuote=q=>q?.price>0&&Number.isFinite(q.price)&&Date.parse(q.asOf)<=Date.now()&&
 Date.now()-Date.parse(q.asOf)<=7*86400000;
function quoteFields(q){
 return {price:q.price,priceExact:String(q.price),quoteAsOf:q.asOf,quoteSource:q.source,
  quoteQuality:q.quality,quoteFetchedAt:new Date().toISOString(),priceStatus:null};
}
function compatibleHistory(history,p){
 if(history?.currency!==p.currency||!Array.isArray(history.points))return false;
 const points=history.points.filter(point=>point.valuationDate!==null);
 return points.length>=2&&points.every((point,i)=>{
  const day=point.valuationDate??point.date;
  return Number.isFinite(Number(point.total))&&Number(point.total)>0&&Date.parse(day)<=Date.now()&&
   (!i||day>(points[i-1].valuationDate??points[i-1].date));
 });
}

// Reuse the same validated public bars after reload. Never call a remote
// provider, reserve quota, or persist a new series from this read path.
async function cachedBars(p,settings,today,store){
 for(const provider of marketSourceOptions(p,settings)){
  try{
   if(provider==='alpha'){
    const symbol=alphaListing(p),record=await store.read('daily:'+symbol);
    if(record?.day===today)return parseAlphaDaily(record.data,symbol);
   }else if(provider==='marketstack'){
    const {symbol}=marketstackListing(p);
    const record=await store.read('daily:marketstack:'+symbol);
    if(!record?.data)continue;
    const bars=parseMarketstackDaily(record.data,p);
    const expected=expectedMarketstackDate(Date.now());
    if(record.target===expected||bars.points.at(-1).date>=expected)return bars;
   }
  }catch{/* a missing or mismatched local series is not a price */}
 }
 return null;
}

export async function loadCSVValuations(model,{directories,enabled=true,online=true,fetcher=globalThis.fetch,store=alphaCache(),
 isCurrent=()=>true,progress=()=>{}}={}){
 if(!isCurrent())return null;
 const eligible=importedPositions(model).filter(p=>p.valuationMode!=='excluded'&&p.quantityExact!=null&&units(p.quantityExact)>=0n);
 const cash=eligible.filter(needsFX),active=p=>units(p.quantityExact)>0n;
 const selected=eligible.filter(p=>p.kind==='crypto'||securities.includes(p.kind));
 if(!selected.length&&!cash.length)return null;
 const replay=historicalJournalReplay(model);
 const held=(p,dates)=>new Set(historicalQuantityRows(model,p.id,dates,replay)
  .filter(row=>row.quantityExact!==null&&units(row.quantityExact)>0n).map(row=>row.date));
 const today=new Date().toISOString().slice(0,10);
 const first=new Date(Date.parse(today)-365*864e5).toISOString().slice(0,10);
 function withinWindow(p){
  if(!replay?.ok)return false;
  const series=replay.timeline.get(p.id);
  const dates=[first,...(series?.days??[]).map(d=>d.date).filter(d=>d>=first&&d<=today)];
  return held(p,dates).size>0;
 }
 if(!directories&&selected.some(p=>securities.includes(p.kind))){
  try{directories=await loadSecurityDirectories();}catch{directories=[];}
 }
 if(!isCurrent())return null;
 let catalog=[];
 if(enabled&&online&&selected.some(p=>p.kind==='crypto'&&!p.contract&&!p.chain&&p.symbol&&
    p.name?.toUpperCase()!==p.symbol&&!registryCoins.some(c=>c.symbol===p.symbol))){
  try{catalog=await loadAllCrypto({key:model.settings.coinGeckoKey,fetcher});}catch{/* keep explicit assignment available */}
 }
 if(!isCurrent())return null;
 const fx=Object.create(null),converted=new Map(),fxPositions=[...cash];
 const mapped=new Map(),pending=new Map(),histories=Object.create(null);
 for(const original of selected){
  const p=resolveCSVInstrument(original,directories,catalog);
  const history=model.priceHistories?.[original.id];
  const identityMismatch=history?.provenance&&p&&history.provenance.identity!==historyIdentity(p);
  if(history){
   const local={...original};
   try{
    const h=localHistoricalPrices(model,original);
    const point=h.points.filter(q=>q.valuationDate!==null).at(-1);
    if(point&&h.currency===original.currency){
     // A confirmed local listing may be denominated differently from the
     // execution. Its currency needs evidence even without a cash account.
     if(securities.includes(original.kind)&&h.currency!=='EUR')fxPositions.push(local);
     update([local],{price:point.total,asOf:point.valuationDate??point.date,source:h.source,
      quality:h.provenance?'provider-timestamp':'local-csv'});
    }
   }catch{/* invalid local evidence never supplies a price */}
   if(!p||identityMismatch){mapped.set(local.id,local);continue;}
   if(local.quoteAsOf!==original.quoteAsOf)Object.assign(p,quoteFields({price:local.price,
    asOf:local.quoteAsOf,source:local.quoteSource,quality:local.quoteQuality}));
  }
  if(!p)continue;
  const id=p.kind==='crypto'?'coin:'+p.coinId:[p.isin,p.symbol,p.mic,p.currency].join('|');
  mapped.set(p.id,p);
  const group=pending.get(id)??[];
  group.push(p);pending.set(id,group);
 }
 function update(group,q){
  if(!freshQuote(q))return;
  for(const p of group){
   if(!active(p))continue;
   if(p.quoteAsOf&&Date.parse(p.quoteAsOf)>=Date.parse(q.asOf))continue;
   if(p.price>0&&(!p.quoteAsOf||/manuell|manual/i.test(p.quoteSource)))continue; // no silent replacement of manual values
   Object.assign(p,quoteFields(q));
  }
 }
 function result(loading=false){
  const view={...model,positions:model.positions.map(p=>converted.get(p.id)??(mapped.has(p.id)?{...mapped.get(p.id)}:p)),csvSessionHistories:{...histories},csvSessionFX:{...fx}};
  const current=selected.filter(active).filter(p=>priceQuality(mapped.get(p.id)??p).state==='confirmed').length;
  const missingIds=selected.filter(p=>active(p)&&!mapped.has(p.id)&&priceQuality(p).state!=='confirmed').map(p=>p.id);
  const fxOpen=fxPositions.filter(p=>active(p)&&positionFX(converted.get(p.id)??p).state!=='known').length;
  return {view,loading,current,missingIds,fxOpen,total:selected.filter(active).length,
   mapped:[...mapped.values()].filter(active).length,histories:Object.keys(histories).length};
 }
 const groups=[...pending.values()];
 for(const group of groups){
  const local=group.filter(p=>priceQuality(p).state==='confirmed').sort((a,b)=>Date.parse(b.quoteAsOf)-Date.parse(a.quoteAsOf));
  const q=local[0];
  if(q&&!local.some(p=>p.quoteAsOf===q.quoteAsOf&&p.priceExact!==q.priceExact))
   update(group,{price:q.price,asOf:q.quoteAsOf,source:q.quoteSource,quality:q.quoteQuality});
 }
 function addHistory(h,p,targets){
  if(!compatibleHistory(h,p))return;
  const observations=h.points.filter(pt=>pt.valuationDate!==null);
  for(const item of targets){
   const days=held(item,observations.map(pt=>pt.valuationDate??pt.date));
   const points=observations.filter(pt=>days.has(pt.valuationDate??pt.date));
   if(points.length)histories[item.id]={...h,points,priceType:p.kind==='crypto'?'crypto-daily':'close'};
  }
 }
 if(!enabled||!online){
  for(const group of groups){
   if(!isCurrent())return null;
   const [p]=group;
   if(p.kind==='crypto'||!marketHistoryCapability(p,model.settings))continue;
   const bars=await cachedBars(p,model.settings,today,store);
   if(!bars||!isCurrent())continue;
   const last=bars.points.at(-1);
   update(group,{price:last.total,asOf:last.date,source:bars.source,quality:bars.quality});
   addHistory({...bars,currency:p.currency,kind:'market'},p,group.filter(x=>!model.priceHistories?.[x.id]&&withinWindow(x)));
  }
  return isCurrent()?result():null;
 }
 await progress(result(true));
 if(!isCurrent())return null;
 const live=groups.filter(g=>g.some(active));
 const crypto=live.filter(([p])=>p.kind==='crypto');
 let cryptoBlocked=false;
 if(crypto.length){
  try{
   const quotes=await cryptoPrices(crypto.map(([p])=>p.coinId),model.settings.coinGeckoKey,fetcher);
   if(!isCurrent())return null;
   for(const group of crypto){
    const row=quotes[group[0].coinId],fresh=coinQuoteFreshness(row);
    if(fresh.ok&&fresh.dated)update(group,{price:row.eur,asOf:new Date(row.last_updated_at*1000).toISOString(),
     source:'CoinGecko',quality:'provider-timestamp'});
   }
  }catch{cryptoBlocked=true;}
 }
 if(!isCurrent())return null;
 if(crypto.length)await progress(result(true));
 for(const group of live){
  const [p]=group;
  if(p.kind==='crypto'||!marketHistoryCapability(p,model.settings))continue;
  if(!isCurrent())return null;
  try{update(group,await fetchSecurityQuote(p,model.settings,fetcher));}catch{/* no safe listing quote */}
 }
 if(!isCurrent())return null;
 // Request fixed public windows. Do not encode trade dates or balances in URLs.
 for(const currency of new Set(fxPositions.map(p=>p.currency))){
  if(!isCurrent())return null;
  const rows=fxPositions.filter(p=>p.currency===currency);
  if(rows.some(withinWindow))try{
   const points=await historicalExchangeRates(currency,first,today,fetcher,{attempts:1});
   fx[currency]=points.filter(r=>r.date===r.referenceDate);
  }catch{/* FX gaps stay open. */}
  if(!isCurrent())return null;
  if(!rows.some(active))continue;
  try{
   const q=await exchangeRateQuote(currency,'',fetcher);
   const index=historicalFxIndex(model,{fxByCurrency:fx}).get(currency);
   if(index?.conflicts.has(q.date)||index?.fx.has(q.date)&&Number(index.fx.get(q.date))!==q.rate)continue;
   for(const p of rows)if(active(p)&&positionFX(p).state==='unknown')
    converted.set(p.id,{...p,fxRate:q.rate,fxRateExact:String(q.rate),fxSource:q.source,fxRateDate:q.date});
  }catch{/* Never substitute a current rate for a dated journal rate. */}
 }
 if(!isCurrent())return null;
 if(crypto.length<live.length||fxPositions.length)await progress(result(true));
 // Existing cache and provider coordinator pace requests. No automatic
 // retention of provider data or replacement of an imported local series.
 let lastReport=Date.now();
 for(const group of groups){
  const [p]=group;
  if(!isCurrent())return null;
  if(Date.now()-lastReport>=25000){
   await progress(result(true));lastReport=Date.now();
   if(!isCurrent())return null;
  }
  if(p.kind==='crypto'&&cryptoBlocked)continue;
  const targets=group.filter(x=>!model.priceHistories?.[x.id]&&withinWindow(x));
  if(!targets.length||!marketHistoryCapability(p,model.settings))continue;
  try{
   const h=await fetchPositionMarketHistory(p,model.settings,365,fetcher,{allowFallback:false});
   if(!isCurrent())return null;
   addHistory(h,p,targets);
  }catch(error){
   if(p.kind==='crypto'&&/429|40[13]|rate limit|Ratenlimit|CORS|Netzwerk|Zeitüberschreitung/i.test(error.message))cryptoBlocked=true;
  }
 }
 return isCurrent()?result():null;
}
