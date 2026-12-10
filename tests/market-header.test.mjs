import assert from 'node:assert/strict';
import test from 'node:test';
import {marketResponse,observation} from '../functions/api/market.js';
import {displayValue,indicators,validObservation,marketClimate} from '../src/market-indicators.js';

import {usEquitySentiment,sentimentLabel} from '../worker/src/us-equity-sentiment.js';

function tradingRows(count){
 const rows=[];
 for(let time=Date.UTC(2024,0,1);rows.length<count;time+=86400000){
  const date=new Date(time),weekday=date.getUTCDay();
  if(weekday!==0&&weekday!==6)rows.push({date:date.toISOString().slice(0,10),value:100});
 }
 return rows;
}

const now=Date.UTC(2026,10,29,14),day=86400000;
function feed(url){
 if(url.includes('fredgraph')){
  const id=new URL(url).searchParams.get('id');
  if(id==='SP500')return new Response('observation_date,SP500\n'+tradingRows(650).map(row=>row.date+','+row.value).join('\n'));
  return new Response('observation_date,'+id+'\n2016-11-28,0\n2026-11-26,.\n2026-11-28,4.2');
 }
 if(url.includes('sp500-pe-ratio'))return new Response('date,pe_ratio\n2016-10-01,20\n2026-10-01,22.5\n2026-11-01,0');
 if(url.includes('gold-prices'))return new Response('Date,Price\n2016-10,1200\n2026-10,4123.5');
 if(url.includes('coingecko'))return Response.json({prices:[[Date.UTC(2025,10,29),500000],[Date.UTC(2025,11,1),100000],[Date.UTC(2026,10,29),104300],[now,100500]]});
 if(url.includes('alternative.me'))return Response.json({data:[{value:'0',value_classification:'Extreme Fear',timestamp:Math.floor((now-100000)/1000),time_until_update:'3600'}]});
 throw Error('Unexpected upstream');
}
test('market observations preserve source dates, sentiment zero, trailing P/E and daily BTC samples',async()=>{
 const get=id=>observation(id,{},feed,now);
 assert.equal((await get('pe')).value,22.5);assert.equal((await get('pe')).observed,'2026-10-01');
 assert.equal((await get('gold')).value,4123.5);assert.equal((await get('usd')).range.low,0);
 assert.equal((await get('btc')).range.high,104300);assert.equal(displayValue((await get('btc')).value,'btc',true),'104,3k');
 const mood=await get('fng');assert.equal(mood.value,0);assert.equal(mood.classification,'Extreme Angst');assert.equal(mood.expires,now+3600000);
 assert.ok(validObservation(mood));
});
test('edge cache isolates upstream failures and caches calculated sentiment',async()=>{
 const cacheData=new Map(),cache={match:async k=>cacheData.get(k)?.clone(),put:async(k,r)=>cacheData.set(k,r)};
 const ctx={request:new Request('https://foliolab.pages.dev/api/market',{headers:{'Cf-Access-Jwt-Assertion':'synthetic'}}),env:{},waitUntil:p=>p};
 let requests=[];
 async function load(time,broken=false){
  return (await marketResponse(ctx,cache,async url=>{
   requests.push(url);if(broken&&url.includes('alternative.me'))throw Error('timeout');return feed(url);
  },time)).json();
 }
 const first=await load(now);assert.equal(requests.length,7);assert.equal(first.rows[0].value,50);assert.equal(first.rows[0].classification,'Neutral');
 assert.ok(first.rows.every(row=>validObservation(row)));
 requests=[];await load(now+60);assert.deepEqual(requests,[]);
 const stale=await load(now+86400001,true);const row=stale.rows.find(r=>r.id==='fng');
 assert.equal(row.state,'cached');assert.equal(row.value,0);assert.equal(row.fetched,first.rows.at(-1).fetched);
 assert.ok(stale.rows.find(r=>r.id==='fed').value>0);
 assert.ok(requests.every(url=>!url.includes('VIX')));
});
test('US sentiment uses 504 comparable observations including today and average ranks for ties',()=>{
 const rows=tradingRows(628);
 assert.throws(()=>usEquitySentiment(rows.slice(1)),/Insufficient/);
 const flat=usEquitySentiment(rows);
 assert.equal(flat.value,50);assert.equal(flat.volatility,0);assert.equal(flat.momentum,0);
 rows.at(-1).value=80;
 const shock=usEquitySentiment(rows),sma=(124*100+80)/125;
 assert.equal(shock.value,0);assert.equal(shock.classification,'Angst');
 assert.ok(Math.abs(shock.momentum-(80-sma)/sma)<1e-12);
 assert.ok(Math.abs(shock.volatility-Math.abs(Math.log(.8))*Math.sqrt(252/30))<1e-12);
 // Independent reference (sample stdev): momentum rank 271, volatility rank 38 of 0–503.
 const varied=tradingRows(650).map((row,i)=>({...row,value:100+i/20+3*Math.sin(i/17)+Math.cos(i/3)}));
 const measured=usEquitySentiment(varied);
 assert.equal(measured.value,73);
 assert.ok(Math.abs(measured.momentum-.027487187019358927)<1e-12);
 assert.ok(Math.abs(measured.volatility-.02881740747831997)<1e-12);
 assert.deepEqual([0,24,25,44,45,55,56,74,75,100].map(sentimentLabel),
 ['Angst','Angst','Vorsichtig','Vorsichtig','Neutral','Neutral','Optimistisch','Optimistisch','Euphorie','Euphorie']);
});
test('US sentiment rejects insufficient, conflicting and interrupted data without replacing a good score',async()=>{
 const rows=tradingRows(650),lines=rows.map(r=>r.date+','+r.value);
 const read=lines=>observation('usMood',{},async()=>new Response('observation_date,SP500\n'+lines.join('\n')),now);
 const baseline=await read(lines);
 const noisy=await read([...[...lines].reverse(),lines[500],'2026-11-26,.','2099-10-05,8']);
 assert.deepEqual(noisy,baseline);
 await assert.rejects(read([...lines,rows[500].date+',5']),/Widersprüchlicher Schlusskurs/);
 await assert.rejects(read([...lines.slice(0,400),...lines.slice(410)]),/Lücke/);
 await assert.rejects(read(lines.slice(-627)),/Zu wenige/);
});

test('private US sentiment skips both cache and source on public origins or anonymous Pages requests',async()=>{
 for(const [host,headers] of [['example.test',{'Cf-Access-Jwt-Assertion':'synthetic'}],['foliolab.pages.dev',{}]]){
  const keys=[],urls=[];
  const cache={match:async k=>{keys.push(k);},put:async()=>{}};
  const ctx={request:new Request('https://'+host+'/api/market',{headers}),waitUntil:p=>p};
  const data=await (await marketResponse(ctx,cache,async url=>{urls.push(url);return feed(url);},now)).json();
  assert.match(data.rows.find(row=>row.id==='usMood').upstreamNote,/Access/);
  assert.equal(data.rows.find(row=>row.id==='usMood').state,'unavailable');
  assert.ok(keys.every(k=>!k.includes('usMood')));
  assert.ok(urls.every(url=>!url.includes('id=SP500')));
  assert.equal(urls.length,6);
 }
});
test('rate-limited BTC switches to completed Kraken USD candles and keeps CoinGecko credentials private',async()=>{
 const close=Date.UTC(2026,10,29)/1000;
 const candles=Array.from({length:365},(_,i)=>[close-(364-i)*86400,0,0,0,String(i===364?999999:i+100)]);
 const row=await observation('btc',{COINGECKO_DEMO_KEY:'synthetic'},async(url,opts)=>{
  assert.match(opts.headers['User-Agent'],/FolioLab/);
  if(url.includes('coingecko'))return new Response(null,{status:429});
  assert.equal(new URL(url).hostname,'api.kraken.com');assert.equal(opts.headers['x-cg-demo-api-key'],undefined);
  return Response.json({error:[],result:{XXBTZUSD:candles,last:close}});
 },now);
 assert.equal(row.provider,'kraken');assert.match(row.upstreamNote,/CoinGecko · HTTP 429/);
 assert.equal(row.observed,'2026-11-28');assert.equal(row.value,463);assert.equal(row.range.low,100);assert.equal(row.range.short,false);
});

test('market climate uses both sentiment scores and both macro percentiles, with strict thresholds',()=>{
 function rows(sentiment,valuation,macro){
  const rows=new Map();
  for(const [id,value] of [['usMood',sentiment],['fng',sentiment],['pe',20+valuation],['fed',10+macro],['usd',100+macro],['btc',70],['gold',80]]){
   const low={pe:20,fed:10,usd:100}[id]??0;
   const [provider,series]=indicators.find(spec=>spec.id===id).primary;
   rows.set(id,{id,provider,series,value,observed:'2026-01-02',fetched:'2026-01-02',expires:0,momentum:0,volatility:0,range:{low,high:low+100}});
  }
  return rows;
 }
 for(const [s,v,m,level] of [[81,81,0,'red'],[80,81,0,'orange'],[81,80,0,'orange'],[14,99,81,'red'],[15,99,81,'orange'],[14,0,80,'blue'],[66,0,0,'orange'],[65,70,66,'mint'],[40,71,66,'orange'],[40,71,65,'mint'],[29,49,0,'blue'],[30,49,0,'mint'],[29,50,0,'mint']]){
  assert.equal(marketClimate(rows(s,v,m)).level,level,'at '+[s,v,m].join('/'));
 }
 const subset=rows(5,32,80);
 subset.get('fng').value=12;subset.get('usd').value=166;
 const sample=marketClimate(subset);
 assert.deepEqual([sample.sentiment,sample.valuationPct,sample.macroPct,sample.level],[8.5,32,73,'blue']);
 subset.delete('pe');assert.equal(marketClimate(subset).level,'gray');
 const partial=rows(90,90,10);partial.delete('fed');partial.delete('usd');partial.delete('btc');
 assert.equal(marketClimate(partial).level,'red');partial.delete('gold');assert.equal(marketClimate(partial).level,'gray');
 const noRange=rows(10,10,90);
 noRange.get('fed').range.short=true;noRange.get('pe').range={low:30,high:30};
 const missing=marketClimate(noRange);assert.deepEqual([missing.valuationPct,missing.macroPct,missing.level],[null,null,'gray']);
});

test('edge cache rejects fresh entries for a foreign provider or series before applying retry or expiry',async()=>{
 const entries=new Map(),cache={match:async k=>entries.get(k)?.clone(),put:async(k,r)=>entries.set(k,r)};
 const ctx={request:new Request('https://foliolab.pages.dev/api/market',{headers:{'Cf-Access-Jwt-Assertion':'synthetic'}}),waitUntil:p=>p};
 const read=async(fetcher,time)=>(await marketResponse(ctx,cache,fetcher,time)).json();
 await read(feed,now);
 const fngKey=[...entries.keys()].find(k=>new URL(k).searchParams.get('series')==='fng/alternative-me/crypto-fng');
 const moodKey=[...entries.keys()].find(k=>new URL(k).searchParams.get('series')==='usMood/fred/SP500:foliolab-mood-v1');
 assert.ok(fngKey&&moodKey);
 const fng=await entries.get(fngKey).json(),mood=await entries.get(moodKey).json();
 entries.set(fngKey,Response.json({...fng,provider:'retired-provider',retryAfter:now+day}));
 entries.set(moodKey,Response.json({...mood,series:'DFF',retryAfter:now+day}));
 const requests=[];
 const report=await read(url=>{
  requests.push(url);
  if(url.includes('alternative.me')||url.includes('id=SP500'))return new Response(null,{status:503});
  return feed(url);
 },now+1);
 assert.equal(requests.length,2);
 for(const row of [report.rows.find(r=>r.id==='fng'),report.rows.find(r=>r.id==='usMood')]){
  assert.equal(row.state,'unavailable');
  assert.equal(row.value,undefined);
  assert.equal(row.observed,undefined);
  assert.match(row.upstreamNote,/HTTP 503/);
 }
 const recovered=await read(feed,now+120002);
 assert.ok(recovered.rows.every(row=>validObservation(row)));
 assert.equal(recovered.rows.find(r=>r.id==='fng').value,0);
});

test('edge cache accepts a source change independently of the previous source timestamp',async()=>{
 const entries=new Map(),cache={match:async k=>entries.get(k)?.clone(),put:async(k,r)=>entries.set(k,r)};
 const ctx={request:new Request('https://example.test/api/market'),waitUntil:p=>p};
 const read=async(fetcher,time)=>(await (await marketResponse(ctx,cache,fetcher,time)).json()).rows.find(r=>r.id==='fed');
 const first=await read(feed,now);
 const fallback=await read(url=>{
  if(url.includes('id=DFF'))return new Response(null,{status:503});
  if(url.includes('newyorkfed'))return Response.json({refRates:[{type:'EFFR',effectiveDate:'2026-11-27',percentRate:3.1}]});
  return feed(url);
 },first.expires+1);
 assert.deepEqual([fallback.provider,fallback.series,fallback.value],['nyfed','EFFR',3.1]);
 assert.ok(fallback.observed<first.observed);
 assert.deepEqual(await read(()=>assert.fail('Fresh fallback should be read from cache'),first.expires+2),fallback);
 const restored=await read(feed,fallback.expires+1);
 assert.deepEqual([restored.provider,restored.series,restored.value],['fred','DFF',4.2]);
});
