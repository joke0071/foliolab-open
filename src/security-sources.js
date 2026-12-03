/**
 * Privacy-first, provider-specific market data. No silent ticker guessing, no
 * cross-currency substitution, no proxy scraping or third-party shared keys.
 * EODHD: confirmed SYMBOL.EXCHANGE, EOD close; FMP: explicit feed symbol and
 * matching exchange; Twelve Data: existing strict listing verification.
 */
import {marketstackBars,marketstackQuoteBars,marketstackListing,marketstackInterval} from './marketstack.js';
import {enhanceKnownReferenceListing,knownReferenceListing,referenceSearch} from './reference-listings.js';
import {configuredMarketWorker,fetchWorkerEodhdBars} from './eodhd-worker-client.js';
import {alphaVantageBars,alphaListing} from './alpha-vantage.js';
import {units} from './decimal.js';

const symbolPattern=/^[A-Z0-9^._/-]{1,45}$/i;
const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
const micForExchange=Object.freeze({XETR:'XETRA',XETRA:'XETRA',XFRA:'F',FRANKFURT:'F',XNAS:'US',XNYS:'US'});
const futureLimitMs=864e5;
function cleanSymbol(value){const s=String(value||'').trim().toUpperCase();return symbolPattern.test(s)?s:null;}
function dateString(value){
 if(typeof value==='number'&&Number.isFinite(value)){const ms=value<1e12?value*1000:value;return new Date(ms).toISOString().slice(0,10);}
 const text=String(value||'');
 const valueDate=/^\d{4}-\d{2}-\d{2}/.test(text)?text.slice(0,10):null;
 return valueDate&&dayPattern.test(valueDate)&&!Number.isNaN(Date.parse(valueDate))&&new Date(valueDate+'T12:00:00Z').toISOString().slice(0,10)===valueDate?valueDate:null;
}
function verifiedDate(value,now=Date.now()){
 const date=dateString(value);
 if(!date)throw Error('Kursquelle lieferte kein verwertbares Kursdatum.');
 const ts=Date.parse(date+'T12:00:00Z');
 if(ts>now+futureLimitMs||now-ts>8*864e5)throw Error('Kursdatum '+date+' ist nicht aktuell genug – Bestand unverändert.');
 return date;
}
function priceNumber(v){
 const n=['number','string'].includes(typeof v)&&String(v).trim()!==''?Number(v):NaN;
 try{if(!Number.isFinite(n)||n<=0||n>1e9||units(n)<=0n)throw Error();}
 catch{throw Error('Ungültiger, unplausibler oder nicht exakt speicherbarer Börsenkurs.');}
 return n;
}
function listingInfo(p){
 const symbol=cleanSymbol(p?.symbol),currency=String(p?.currency||'').trim().toUpperCase();
 const exchange=String(p?.exchange||'').trim().toUpperCase(),mic=String(p?.mic||'').trim().toUpperCase();
 if(!symbol||!/^[A-Z]{3}$/.test(currency)||(!exchange&&!mic))throw Error('Ticker, bestätigter Handelsplatz und Kurswährung fehlen.');
 const xetra=value=>['XETR','XETRA'].includes(value);
 if(mic&&exchange&&xetra(mic)!==xetra(exchange))throw Error('Handelsplatz und Börsen-MIC widersprechen sich.');
 const reference=currency==='EUR'&&(xetra(mic)||xetra(exchange))&&p.kind==='etf'?referenceSearch(symbol).find(x=>x.symbol===symbol):null;
 if(reference&&p.isin&&String(p.isin).trim().toUpperCase()!==reference.isin)throw Error('ISIN widerspricht der bestätigten Xetra-Referenznotierung.');
 return {symbol,currency,exchange,mic};
}
function configuredEodhd(p){
 const l=listingInfo(p),manual=cleanSymbol(p.eodhdSymbol);
 if(p.eodhdSymbol&&!manual)throw Error('EODHD-Symbol ungültig.');
 if(manual&&!manual.includes('.'))throw Error('EODHD benötigt SYMBOL.BÖRSE (z. B. VWCE.XETRA).');
 if(manual&&manual.split('.')[0]!==l.symbol)throw Error('EODHD-Ticker weicht vom Positionsticker ab.');
 if(manual)return manual;
 const exchangeSuffix=micForExchange[l.mic]||micForExchange[l.exchange];
 return exchangeSuffix?l.symbol+'.'+exchangeSuffix:null;
}
/** Read-only provider plan: every configured source has an explicit outcome. */
export function marketSourcePlan(position,settings={}){
 const p=enhanceKnownReferenceListing(position);listingInfo(p);
 const plan=[];
 if(settings.alphaVantageKey){
  let reason='';try{alphaListing(p);}catch(e){reason=e.message;}
  plan.push({source:'alpha',ready:!reason,reason});
 }
 if(settings.marketstackKey){
  let reason='';try{marketstackListing(p);}catch(e){reason=e.message;}
  plan.push({source:'marketstack',ready:!reason,reason});
 }
 if(settings.eodhdWorkerEndpoint||settings.eodhdWorkerAccessToken){
  let reason='';try{
   if(!configuredMarketWorker(settings))reason='Direkter EODHD-Abruf deaktiviert (Browser/CORS). Optional eigenen Worker einrichten oder Alpha Vantage/Marketstack verwenden.';
   else if(!configuredEodhd(p))reason='EODHD-Börsenzuordnung fehlt.';
  }catch(e){reason=e.message;}
  plan.push({source:'eodhd',ready:!reason,reason});
 }
 const preferred=String(settings.securitySource||'auto');
 if(preferred==='auto')return plan;
 if(!['alpha','marketstack','eodhd'].includes(preferred))throw Error('Ungültige Wertpapier-Datenquelle.');
 return plan.filter(x=>x.source===preferred);
}
export function marketSourceOptions(p,settings={}){return marketSourcePlan(p,settings).filter(x=>x.ready).map(x=>x.source);}
function initialFailures(p,settings){return marketSourcePlan(p,settings).filter(x=>!x.ready).map(x=>x.source+': nicht versucht – '+x.reason);}
const exchangeIdentity=value=>{const text=String(value||'').trim().toUpperCase();return ['XETR','XETRA'].includes(text)?'XETR':text;};
function validateCurrency(data,expected){
 if(data?.currency&&String(data.currency).toUpperCase()!==expected)throw Error('Währung des Kurses stimmt nicht mit der Position überein.');
}
function validateIdentity(symbol,requested){if(String(symbol||'').toUpperCase()!==requested)throw Error('API-Symbol stimmt nicht mit der gewählten Notierung überein.');}
async function eodhdBars(p,settings,days,fetcher){
 const sym=configuredEodhd(p);
 if(!sym)throw Error('EODHD-Börsencode fehlt; bitte Xetra/MIC bestätigen oder EODHD-Symbol eintragen.');
 const to=new Date().toISOString().slice(0,10);
 const from=new Date(Date.now()-(days+12)*864e5).toISOString().slice(0,10);
 // No direct browser fallback: a configured, user-owned worker is optional.
 if(!configuredMarketWorker(settings))throw Error('EODHD benötigt den optionalen eigenen Worker.');
 const res=await fetchWorkerEodhdBars(sym,from,to,settings,fetcher);
 const source='EODHD · eigener Worker';
 if(!Array.isArray(res)||res.length===0)throw Error('EODHD liefert keine Börsenkurse für '+sym+'.');
 const points=parseBars(res,p.currency);
 return {points,source,verifiedSymbol:sym,quality:'configured-listing'};
}
function parseBars(input,currency,expectedSymbol=null){
 const dates=new Map();
 for(const row of input){
  if(expectedSymbol&&row?.symbol)validateIdentity(row.symbol,expectedSymbol);
  validateCurrency(row,currency);
  const date=dateString(row?.date),price=Number(row?.close);
  if(!date||!Number.isFinite(price)||price<=0||price>1e9)continue;
  if(dates.has(date)&&dates.get(date)!==price)throw Error('Widersprüchliche Schlusskurse am '+date+'.');
  dates.set(date,price);
 }
 const points=[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,total])=>({date,total}));
 if(!points.length)throw Error('Keine gültigen Schlusskurse der konfigurierten Notierung.');
 return points;
}
export function securityHistoryGapSources(position,settings={}){
 if(!['etf','stock','fund'].includes(position.kind)||!(position.listingSource||knownReferenceListing(position)))
  throw Error('Börsennotierung für das Nachladen bestätigen.');
 const p=enhanceKnownReferenceListing(position),listing=listingInfo(p);
 return marketSourcePlan(p,settings).map(plan=>{
  const mode=plan.source==='alpha'?'window':'interval';
  if(plan.source==='eodhd'&&plan.ready){
   const suffix=micForExchange[listing.mic||listing.exchange];
   if(!suffix||configuredEodhd(p)!==listing.symbol+'.'+suffix)
    return {...plan,mode,ready:false,reason:'EODHD-Symbol stimmt nicht mit dem bestätigten Handelsplatz überein.'};
  }
  return {...plan,mode};
 });
}
export async function fetchSecurityHistoryGap(position,settings,provider,range,fetcher=globalThis.fetch){
 const plan=securityHistoryGapSources(position,settings).find(item=>item.source===provider);
 if(!plan?.ready)throw Error(plan?.reason||'Kursanbieter für diese Notierung nicht verfügbar.');
 const p=enhanceKnownReferenceListing(position);
 if(provider==='alpha')return alphaVantageBars(p,settings.alphaVantageKey,fetcher,{gaps:true});
 if(provider==='marketstack')return marketstackInterval(p,settings.marketstackKey,range,fetcher);
 const rows=await fetchWorkerEodhdBars(configuredEodhd(p),range.from,range.to,settings,fetcher);
 return {points:rows.length?parseBars(rows,p.currency):[],source:'EODHD · eigener Worker'};
}
export async function fetchSecurityHistory(p,settings={},days=30,fetcher=globalThis.fetch){
 if(![7,30,90,180,365,1096,1826].includes(days))throw Error('Ungültiger Börsenkurszeitraum.');
 p=enhanceKnownReferenceListing(p);
 const providers=marketSourceOptions(p,settings);
 if(!providers.length)throw Error('Keine konfigurierte historische Kurs-API. Lokaler CSV-Kursverlauf kann importiert werden. '+initialFailures(p,settings).join(' · '));
 const failures=[];
 for(const source of providers){
  try{
   return await (async()=>{
   let r;
   if(source==='alpha')r=await alphaVantageBars(p,settings.alphaVantageKey,fetcher);
   else if(source==='marketstack')r=await marketstackBars(p,settings.marketstackKey,fetcher);
   else if(source==='eodhd')r=await eodhdBars(p,settings,days,fetcher);
   else throw Error('Nicht unterstützte Kursquelle.');
   const from=new Date(Date.now()-(days+5)*864e5).toISOString().slice(0,10);
   const points=r.points.filter(item=>item.date>=from&&item.date<=new Date().toISOString().slice(0,10));
   if(points.length<2)throw Error('Zu wenige historische Kursdaten.');
   return {...r,kind:'market',currency:p.currency,priceType:'close',points,coverage:{from:points[0].date,to:points.at(-1).date,requestedDays:days}};
   })();
  }catch(e){failures.push(source+': '+String(e.message).slice(0,100));}
 }
 throw Error('Historische Börsenkurse nicht abrufbar: '+failures.concat(initialFailures(p,settings)).join(' · '));
}
export async function fetchSecurityQuote(p,settings={},fetcher=globalThis.fetch){
 p=enhanceKnownReferenceListing(p);
 const providers=marketSourceOptions(p,settings);
 if(!providers.length)throw Error('Kein konfigurierter Kursanbieter mit gültiger Börsenzuordnung. '+initialFailures(p,settings).join(' · '));
 const failures=[];
 for(const source of providers){
  try{
   return await (async()=>{
   const l=listingInfo(p);
   if(source==='alpha'||source==='marketstack'){
    const result=await (source==='alpha'?alphaVantageBars(p,settings.alphaVantageKey,fetcher):marketstackQuoteBars(p,settings.marketstackKey,fetcher)),last=result.points.at(-1);
    return {price:priceNumber(last.total),asOf:verifiedDate(last.date),source:result.source,quality:result.quality,cached:result.cached};
   }
   if(source==='eodhd'){
    const result=await eodhdBars(p,settings,12,fetcher),last=result.points.at(-1);
    return {price:priceNumber(last.total),asOf:verifiedDate(last.date),source:result.source,quality:'configured-listing'};
   }
   throw Error('Nicht unterstützte Kursquelle.');
   })();
  }catch(e){failures.push(source+': '+String(e.message).slice(0,120));}
 }
 throw Error('Kein sicher zuordenbarer aktueller Börsenkurs: '+failures.concat(initialFailures(p,settings)).join(' · '));
}
