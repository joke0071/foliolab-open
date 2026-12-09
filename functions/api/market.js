import {compareObservations,indicators,sameMarketSeries,validMarketFailure,validObservation} from '../../src/market-indicators.js';

import {usEquitySentiment} from '../../worker/src/us-equity-sentiment.js';

const day=86400000;
const csvURL=id=>'https://fred.stlouisfed.org/graph/fredgraph.csv?id='+id;
const userAgent='FolioLab/1.0 (+https://foliolab.pages.dev)';
const series={fed:'DFF',usd:'DTWEXBGS',usMood:'SP500'};
// These identify the producer's actual datasets. The browser contract independently
// checks whether each dataset still belongs to the configured indicator.
const primaryIdentity={
 usMood:['fred',series.usMood+':foliolab-mood-v1'],
 fed:['fred',series.fed],usd:['fred',series.usd],
 pe:['eco3min','SP500:pe_ratio'],gold:['datahub','gold:USD:monthly'],
 btc:['coingecko','bitcoin:USD:daily'],fng:['alternative-me','crypto-fng']
};
const files={
 pe:'https://eco3min.fr/dataset/sp500-pe-ratio.csv',
 gold:'https://datahub.io/core/gold-prices/_r/-/data/monthly.csv'
};
const moods={'Extreme Fear':'Extreme Angst',Fear:'Angst',Neutral:'Neutral',Greed:'Gier','Extreme Greed':'Extreme Gier'};
const dateKey=ms=>new Date(ms).toISOString().slice(0,10);
function tenYearsBefore(dayKey){
 const start=new Date(dayKey);start.setUTCFullYear(start.getUTCFullYear()-10);return dateKey(start);
}
function measure(raw){
 if(raw==null||typeof raw==='boolean'||String(raw).trim()==='')return NaN;
 return Number(raw);
}
function cleanDate(raw){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw)))return null;
 return dateKey(raw)===raw?raw:null;
}
function rangeRow(id,history,now){
 const today=dateKey(now);
 const sorted=history.filter(p=>cleanDate(p.date)&&p.date<=today&&Number.isFinite(p.value)).sort((a,b)=>a.date.localeCompare(b.date));
 const last=sorted.at(-1);
 if(!last)throw Error('Missing observations');
 const from=id==='btc'?dateKey(Date.parse(last.date)-363*day):tenYearsBefore(last.date);
 const rows=sorted.filter(p=>p.date>=from);
 const low=rows.reduce((a,b)=>a.value<b.value?a:b),high=rows.reduce((a,b)=>a.value>b.value?a:b);
 const staleCoverage=Date.parse(rows[0].date)-Date.parse(from)>(['gold','pe'].includes(id)?32:id==='btc'?0:7)*day;
 return {value:last.value,observed:last.date,range:rows.length<2?null:{low:low.value,high:high.value,lowDate:low.date,highDate:high.date,from:rows[0].date,short:staleCoverage}};
}
function csvHistory(id,raw){
 // The selected CSV columns contain plain dates and numbers; quoted column titles are accepted.
 const [header,...lines]=raw.trim().replace(/^\uFEFF/,'').split(/\r?\n/);
 const cells=line=>line.split(',').map(v=>v.trim().replace(/^"|"$/g,''));
 const titles=cells(header);
 const valueColumn=titles.indexOf(series[id]??(id==='gold'?'Price':'pe_ratio'));
 if(valueColumn<0)throw Error('Invalid source columns');
 return lines.map(line=>{
  const row=cells(line),date=row[0].length===7?row[0]+'-01':row[0];
  let value=measure(row[valueColumn]);
  if((id==='pe'||id==='gold')&&value<=0)value=NaN;
  return {date,value};
 });
}
function expiresAt(id,now,seconds){
 const date=new Date(now);date.setUTCHours(0,0,0,0);
 if(id==='fng')return now+Math.max(60,Math.min(seconds||86400,86400))*1000;
 if(id==='btc')return date.getTime()+day+(now-date.getTime()<3600000?-day:0)+3600000;
 if(id==='usd'){
  date.setUTCDate(date.getUTCDate()+(8-date.getUTCDay())%7);date.setUTCHours(22);
  if(+date<=now)date.setUTCDate(date.getUTCDate()+7);
  return +date;
 }
 if(id==='gold'||id==='pe'){
  // Monthly publications often arrive in the first week. Check pending releases daily.
  if(date.getUTCDate()<=8)return +date+day;
  return Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);
 }
 date.setUTCHours(id==='usMood'?23:21);if(+date<=now)date.setUTCDate(date.getUTCDate()+1);
 while(date.getUTCDay()===0||date.getUTCDay()===6)date.setUTCDate(date.getUTCDate()+1);
 return +date;
}
class MarketSourceError extends Error {}
async function requestBody(fetcher,url,source,format,headers={}){
 try{
  const response=await fetcher(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':userAgent,Accept:format==='text'?'text/csv':'application/json',...headers}});
  if(!response.ok)throw new MarketSourceError(source+' · HTTP '+response.status);
  return await response[format]();
 }catch(error){
  if(error instanceof MarketSourceError)throw error;
  const status=['TimeoutError','AbortError'].includes(error.name)?'Zeitüberschreitung':error instanceof SyntaxError?'Ungültiges Datenformat':'Verbindung fehlgeschlagen';
  throw new MarketSourceError(source+' · '+status);
 }
}
async function backup(primary,secondary){
 try{return await primary();}catch(first){
  try{return {...await secondary(),upstreamNote:first.message};}
  catch(second){throw new MarketSourceError(first.message+'; '+(second instanceof MarketSourceError?second.message:'Ersatzquelle · Ungültige Zeitreihe'));}
 }
}
async function krakenDaily(fetcher,now){
 const body=await requestBody(fetcher,'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440','Kraken','json');
 const candles=body?.result?.XXBTZUSD;
 if(!Array.isArray(candles)||body.error?.length)throw new MarketSourceError('Kraken · Tageskerzen fehlen');
 const rows=candles.slice(0,-1).filter(c=>Number.isSafeInteger(c[0])&&c[0]>0&&c[0]%86400===0&&c[0]*1000+day<=now&&measure(c[4])>0)
  .map(c=>({date:dateKey(c[0]*1000),value:measure(c[4])}));
 const data=rangeRow('btc',rows,now);
 return {...data,provider:'kraken',series:'XBTUSD:daily',observedAt:new Date(Date.parse(data.observed)+day-1).toISOString()};
}
async function fedFunds(fetcher,now){
 const url='https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate='+tenYearsBefore(dateKey(now-14*day))+'&endDate='+dateKey(now);
 const data=await requestBody(fetcher,url,'New York Fed','json');
 const rows=(data.refRates||[]).filter(r=>r.type==='EFFR').map(r=>({date:r.effectiveDate,value:measure(r.percentRate)}));
 return {...rangeRow('fed',rows,now),provider:'nyfed',series:'EFFR'};
}
export async function observation(id,env,fetcher,now){
 const headers={};
 let url=files[id],seconds,data;
 if(series[id])url=csvURL(series[id]);
 if(id==='btc'){
  const base=env.COINGECKO_PRO_KEY?'https://pro-api.coingecko.com':'https://api.coingecko.com';
  url=base+'/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365';
  if(env.COINGECKO_PRO_KEY)headers['x-cg-pro-api-key']=env.COINGECKO_PRO_KEY;
  else if(env.COINGECKO_DEMO_KEY)headers['x-cg-demo-api-key']=env.COINGECKO_DEMO_KEY;
 }
 if(id==='fng')url='https://api.alternative.me/fng/?limit=1';
 const source=series[id]?'FRED '+series[id]:{btc:'CoinGecko',pe:'Eco3min',gold:'DataHub',fng:'Alternative.me'}[id];
 const primary=async()=>{
  const body=await requestBody(fetcher,url,source,id==='btc'||id==='fng'?'json':'text',headers);
  try{
  if(id==='fng'){
   const entry=body.data?.[0],value=measure(entry?.value),time=measure(entry?.timestamp)*1000;
   if(!Number.isInteger(value)||value<0||value>100||!(time>0&&time<=now))throw Error('Invalid sentiment');
   seconds=measure(entry.time_until_update);
   data={value,observed:dateKey(time),observedAt:new Date(time).toISOString(),classification:moods[entry.value_classification]||'',range:{low:0,high:100}};
  }else if(id==='btc'){
   const prices=body.prices;
   // CoinGecko appends an intraday quote to its midnight UTC history.
   data=rangeRow(id,prices.filter(([time,price])=>Number.isSafeInteger(time)&&time>0&&time<=now&&time%day===0&&Number.isFinite(price)&&price>0).map(([time,value])=>({date:dateKey(time),value})),now);
   data.observedAt=data.observed+'T00:00:00.000Z';
  }else if(id==='usMood'){
   const prices=new Map();
   const today=dateKey(now);
   for(const {date,value} of csvHistory(id,body)){
    if(!cleanDate(date)||date>today||!Number.isFinite(value))continue;
    if(value<=0||(prices.has(date)&&prices.get(date)!==value))throw Error('Invalid closing price');
    prices.set(date,value);
   }
   const history=Array.from(prices,([date,value])=>({date,value})).sort((a,b)=>a.date.localeCompare(b.date));
   data=usEquitySentiment(history);
  }else data=rangeRow(id,csvHistory(id,body),now);
  return data;
  }catch(error){
   const reasons={'Invalid closing price':'Widersprüchlicher Schlusskurs','Insufficient closing history':'Zu wenige Schlusskurse','Gap in closing history':'Lücke in der Kurshistorie','Invalid source columns':'Unerwartete CSV-Spalten','Missing observations':'Keine Beobachtungen'};
   throw new MarketSourceError(source+' · '+(reasons[error.message]||'Ungültige Zeitreihe'));
  }
 };
 data=id==='btc'?await backup(primary,()=>krakenDaily(fetcher,now)):id==='fed'?await backup(primary,()=>fedFunds(fetcher,now)):await primary();
 const [provider,seriesId]=primaryIdentity[id];
 return {id,provider,series:seriesId,...data,fetched:new Date(now).toISOString(),expires:expiresAt(id,now,seconds)};
}
const json=(value,cacheControl)=>Response.json(value,{headers:{'Cache-Control':cacheControl,'X-Content-Type-Options':'nosniff'}});
export async function marketResponse(context,cache,fetcher=fetch,now=Date.now()){
 const {request,env={}}=context;
 if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
 const {origin,hostname}=new URL(request.url);
 // Only the Access-protected Pages project serves the private derived indicator.
 const privatePagesRequest=/^(?:[a-z0-9-]+\.)?foliolab\.pages\.dev$/.test(hostname)
  && Boolean(request.headers.get('Cf-Access-Jwt-Assertion'));
 async function one(spec){
  const {id,primary:[provider,series]}=spec;
  if(id==='usMood'&&!privatePagesRequest)return {id,state:'unavailable',upstreamNote:'Cloudflare Access · Anmeldung erforderlich'};
  const key=origin+'/api/market?cacheVersion=2&series='+encodeURIComponent([id,provider,series].join('/'));
  const stored=await cache.match(key).then(r=>r?.json()).catch(()=>null);
  const validPrevious=validObservation(stored,spec);
  const previous=validPrevious||validMarketFailure(spec,stored)?stored:null;
  if(previous?.retryAfter>now||validPrevious&&previous.expires>now)return previous;
  let row;
  try{
   row=await observation(id,env,fetcher,now);
   if(!validObservation(row,spec))throw Error('Unexpected market series');
   if(validPrevious&&sameMarketSeries(previous,row)&&compareObservations(row,previous)<0)throw Error('Older source release');
  }
  catch(error){
   row={...(validPrevious?previous:{id,provider,series}),
    upstreamNote:error instanceof MarketSourceError?error.message:'Kein neuer gültiger Datenstand',
    state:validPrevious?'cached':'unavailable',retryAfter:now+120000};
  }
  context.waitUntil(cache.put(key,json(row,'public, max-age='+(row.observed?45*86400:120))).catch(()=>{}));
  return row;
 }
 const rows=await Promise.all(indicators.map(one));
 return json({version:1,rows},'no-store');
}
export function onRequest(context){return marketResponse(context,caches.default);}
