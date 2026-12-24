import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';globalThis.crypto??=webcrypto;
import {fetchSecurityQuote,fetchSecurityHistory,marketSourceOptions,marketSourcePlan} from '../src/security-sources.js';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport} from '../src/model.js';
import {referenceSearch} from '../src/reference-listings.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
const today=new Date().toISOString().slice(0,10);
const yday=new Date(Date.now()-86400000).toISOString().slice(0,10);
const older=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
const ok=body=>({ok:true,status:200,headers:{get:()=>null},json:async()=>body});
function position(extra={}){return {kind:'etf',name:'Vanguard FTSE All-World',symbol:'VWCE',isin:'IE00BK5BQT80',exchange:'Xetra',mic:'XETR',currency:'EUR',...extra};}
test('An external TradingView chart API is not exposed; quote sources remain strictly configured',async()=>{
 const sources=await import('../src/security-sources.js');
 assert.equal(Object.hasOwn(sources,'tradingViewIdentifier'),false);
 assert.deepEqual(marketSourceOptions(position(),{}),[]);
 assert.throws(()=>marketSourceOptions(position({mic:'',exchange:'',name:'unconfirmed',isin:''}),{eodhdKey:'SYNTHETIC'}),/Handelsplatz/);
});
test('FMP and EODHD provider identifiers survive backups, secret API keys never exported',()=>{
 const m=blankModel(),provider=createProvider({name:'Broker'});m.providers.push(provider);
 const account=createAccount({name:'Depot',providerId:provider.id},m);m.accounts.push(account);
 const p=createPosition({...position(),providerId:provider.id,accountId:account.id,quantity:'3',price:'100',eodhdSymbol:'VWCE.XETRA',fmpSymbol:'VWCE.DE',tradingViewSymbol:'XETR:VWCE'},m);
 m.positions.push(p);m.settings.fmpKey='SECRET';m.settings.eodhdKey='SECRET2';
 const raw=backup(m);assert.ok(!raw.includes('SECRET'));
 const decoded=safeImport(JSON.parse(raw));
 assert.equal(decoded.positions[0].eodhdSymbol,'VWCE.XETRA');
 assert.equal(decoded.positions[0].fmpSymbol,'VWCE.DE');
 assert.equal(decoded.positions[0].tradingViewSymbol,'XETR:VWCE');
});

test('Optional authenticated EODHD worker is a safe first-class market source without local EODHD key',async()=>{
 const token='SYNTHETIC_WORKER_ACCESS_TOKEN_123456789012';
 const settings={eodhdWorkerEndpoint:'https://my-worker.workers.dev',eodhdWorkerAccessToken:token,securitySource:'eodhd'};
 assert.deepEqual(marketSourceOptions(position(),settings),['eodhd']);
 const visited=[];
 const fetcher=async(url,options={})=>{
  visited.push({url,options});
  assert.equal(url,'https://my-worker.workers.dev/api/market/eodhd');
  assert.equal(options.method,'POST');
  assert.equal(options.headers.authorization,'Bearer '+token);
  const request=JSON.parse(options.body);
  assert.equal(request.symbol,'VWCE.XETRA');
  assert.equal(request.api_token,undefined,'Worker requests must never include an EODHD token');
  return ok({schemaVersion:1,status:'ok',symbol:'VWCE.XETRA',points:[{date:older,close:101.25},{date:yday,close:102.75}]});
 };
 const quote=await fetchSecurityQuote(position(),settings,fetcher);
 assert.equal(quote.price,102.75);
 assert.equal(quote.asOf,yday);
 const chart=await fetchSecurityHistory(position(),settings,30,fetcher);
 assert.deepEqual(chart.points.map(p=>p.total),[101.25,102.75]);
 assert.match(chart.source,/eigener Worker/);
 assert.equal(visited.length,2);
});
test('Auto stops at the first successful Xetra source and never uses a retired direct key',async t=>{
 const original=globalThis.indexedDB;
 t.after(()=>{globalThis.indexedDB=original;});
 const direct={securitySource:'auto',alphaVantageKey:'SYNTHETIC_ALPHA',marketstackKey:'SYNTHETIC_MARKETSTACK',eodhdKey:'SYNTHETIC_RETIRED'};
 const worker={eodhdWorkerEndpoint:'https://own.workers.dev',eodhdWorkerAccessToken:'SYNTHETIC_WORKER_ACCESS_TOKEN'};
 for(const symbol of ['VWCE','XDEM','XDEQ','5MVL']){
  const p=referenceSearch(symbol).find(item=>item.symbol===symbol);
  for(const [withWorker,expected,source,price] of [
   [true,['alpha'],'Alpha Vantage · Xetra EOD',101],
   [true,['alpha','marketstack'],'Marketstack · Xetra EOD',102],
   [true,['alpha','marketstack','worker'],'EODHD · eigener Worker',103],
   [false,['alpha','marketstack'],'Marketstack · Xetra EOD',102],
   [false,['alpha','marketstack'],null]
  ]){
   // Isolate each cold cache and budget. Record calls outside the fallback catch.
   globalThis.indexedDB=dbMock().indexedDB;
   const settings=withWorker?{...direct,...worker}:direct,calls=[];
   let leaked=false;
   const fetcher=async(url,options)=>{
    calls.push('unexpected');
    const u=new URL(url);
    leaked ||= JSON.stringify([url,[...new Headers(options.headers)],options.body]).includes(direct.eodhdKey);
    if(u.hostname==='www.alphavantage.co'&&u.searchParams.get('symbol')===symbol+'.DEX'){
     calls[calls.length-1]='alpha';
     if(source?.startsWith('Alpha'))return ok({'Meta Data':{'2. Symbol':symbol+'.DEX','3. Last Refreshed':yday},
      'Time Series (Daily)':{[yday]:{'4. close':'101'}}});
    }else if(u.hostname==='api.marketstack.com'&&u.searchParams.get('symbols')===symbol+'.DE'){
     calls[calls.length-1]='marketstack';
     if(source?.startsWith('Marketstack'))return ok({data:[{symbol:symbol+'.DE',name:p.name,exchange:'XETR',price_currency:'EUR',date:yday,close:102}]});
    }else if(url===worker.eodhdWorkerEndpoint+'/api/market/eodhd'&&JSON.parse(options.body).symbol===symbol+'.XETRA'){
     calls[calls.length-1]='worker';
     return ok({schemaVersion:1,status:'ok',symbol:symbol+'.XETRA',points:[{date:yday,close:103}]});
    }
    return {ok:false,status:503};
   };
   const quote=fetchSecurityQuote(p,settings,fetcher);
   if(source){
    const q=await quote;
    assert.equal(q.source,source);
    assert.equal(q.asOf,yday);
    assert.equal(q.price,price);
   }else await assert.rejects(quote,e=>/alpha:.*marketstack:/i.test(e.message)&&!/EODHD|Worker|SYNTHETIC/i.test(e.message));
   assert.deepEqual(calls,expected,symbol);
   assert.equal(leaked,false);
  }
 }
});

test('Worker endpoint and access key must be an explicitly configured HTTPS pair',async()=>{
 const p=position();
 const onlyUrl={eodhdWorkerEndpoint:'https://my-worker.workers.dev'};
 assert.deepEqual(marketSourceOptions(p,onlyUrl),[]);
 const onlyToken={eodhdWorkerAccessToken:'SYNTHETIC_WORKER_ACCESS_TOKEN_123456789012'};
 assert.deepEqual(marketSourceOptions(p,onlyToken),[]);
 assert.match(marketSourcePlan(p,{eodhdWorkerEndpoint:'http://insecure.example',eodhdWorkerAccessToken:'SYNTHETIC_WORKER_ACCESS_TOKEN_123456789012'})[0].reason,/HTTPS/);
 assert.match(marketSourcePlan(p,{eodhdWorkerEndpoint:'https://my-worker.workers.dev/path',eodhdWorkerAccessToken:'SYNTHETIC_WORKER_ACCESS_TOKEN_123456789012'})[0].reason,/Basisadresse/);
 assert.match(marketSourcePlan(p,{eodhdWorkerEndpoint:'https://my-worker.workers.dev',eodhdWorkerAccessToken:'short'})[0].reason,/Zugriffsschlüssel/);
});
test('No worker secrets can escape an unencrypted portfolio backup',()=>{
 const m=blankModel();
 m.settings.eodhdWorkerEndpoint='https://my-worker.workers.dev';
 m.settings.eodhdWorkerAccessToken='SYNTHETIC_WORKER_ACCESS_TOKEN_123456789012';
 assert.doesNotMatch(backup(m),/my-worker|SYNTHETIC_WORKER/);
});

test('five year EODHD chart extends real upstream date boundaries without inventing observations',async()=>{
 const p=position(),calls=[];
 const mock=async (url,options)=>{calls.push(JSON.parse(options.body));return ok({schemaVersion:1,status:'ok',symbol:'VWCE.XETRA',points:[{date:older,close:102},{date:yday,close:105}]});};
 const result=await fetchSecurityHistory(p,{eodhdWorkerEndpoint:'https://own.workers.dev',eodhdWorkerAccessToken:'SYNTHETIC_WORKER_ACCESS_TOKEN_12345'},1826,mock);
 assert.equal(result.points.length,2);
 assert.ok(Date.parse(calls[0].from)<Date.now()-1700*864e5);
 assert.equal(result.points[0].date,older);
});

test('Explicit provider mapping cannot override conflicting Xetra venue or curated ISIN',async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error('must not request');};
 for(const patch of [{exchange:'NYSE'},{exchange:'Frankfurt'},{mic:'XNYS'},{isin:'IE0000000000'}])
  await assert.rejects(()=>fetchSecurityQuote(position({fmpSymbol:'VWCE.DE',...patch}),{alphaVantageKey:'SYNTHETIC'},fetcher),/widerspr/);
 assert.equal(calls,0);
});
