import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,totalEUR} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
const plan=(files,m=blankModel())=>planBookingFileSelection(m,rd6Documents(files),{accounts:{},transfers:{}});
import {resolveCSVInstrument,loadCSVValuations} from '../src/csv-valuation.js';
import {bittr,independentWalletFile,bitpanda} from './p0-multi-csv-fixture.mjs';
import {historicalWealthView} from '../src/historical-portfolio-value.js';

test('exact reference identity, local directory WKN, ambiguity, currency and staking asset separation',()=>{
 const stock={kind:'stock',isin:'IE00BK5BQT80',symbol:'IE00BK5BQT80',currency:'EUR'};
 const exact=resolveCSVInstrument(stock);
 assert.equal(exact.symbol,'VWCE');assert.equal(exact.mic,'XETR');
 for(const change of [{currency:'USD'},{mic:'XLON'},{symbol:'VWRL'},{isin:''}])
  assert.equal(resolveCSVInstrument({...stock,...change}),null);
 const row={kind:'etf',wkn:'AB1234',name:'Synthetic',symbol:'ABC',isin:'IE00SYNTH001',currency:'EUR',mic:'XETR'};
 const directory={entries:[row],importedAt:new Date().toISOString()};
 const byWKN={kind:'stock',wkn:row.wkn,currency:'EUR'};
 assert.equal(resolveCSVInstrument(byWKN,[directory]).symbol,row.symbol);
 assert.equal(resolveCSVInstrument(byWKN,[{...directory,entries:[row,{...row,symbol:'DEF'}]}]),null);
 assert.equal(resolveCSVInstrument(byWKN,[{...directory,importedAt:'2000-01-01'}]),null);
 const coin=(symbol,name=symbol,coinId='')=>resolveCSVInstrument({kind:'crypto',symbol,name,coinId,currency:'EUR'});
 assert.equal(coin('STETH').coinId,'staked-ether');
 assert.equal(coin('SAVAX').coinId,'benqi-liquid-staked-avax');
 assert.equal(coin('S','Sonic').coinId,'sonic-3');
 assert.equal(coin('S'),null);
 assert.equal(coin('ETH','ETH','bitcoin'),null);
 assert.equal(coin('ZZZZ'),null);
});

test('current + dated provider evidence only in the read view, public IDs only, offline/off and stale replies',async()=>{
 const m=plan([bitpanda]).draft,raw=JSON.stringify(m);
 const requests=[],day=86400000,today=Math.floor(Date.now()/day)*day;
 const fetcher=async url=>{
  requests.push(String(url));
  return Response.json(String(url).includes('market_chart')?{prices:[[today-day,1000],[today,1100],[today+123,4000]]}:
   {ethereum:{eur:1200,last_updated_at:Math.floor(Date.now()/1000)}});
 };
 for(const options of [{online:false},{enabled:false},{isCurrent:()=>false}]){
  const result=await loadCSVValuations(m,{...options,fetcher,directories:[]});
  assert.equal(requests.length,0);
  assert.equal(result?.view.positions[0].price??0,0);
 }
 const result=await loadCSVValuations(m,{fetcher,directories:[]});
 assert.equal(JSON.stringify(m),raw);
 assert.equal(result.view.positions[0].coinId,'ethereum');
 assert.equal(totalEUR(result.view),150);
 assert.equal(requests.length,2);
 assert.ok(requests.every(url=>new URL(url).host==='api.coingecko.com'&&!/SYN|PANDA|csv|0\.125/i.test(url)));
 const days=historicalWealthView(result.view).samples;
 assert.equal(days.at(-1).totalEURExact,'137.5');
 assert.equal(days.at(-1).date,new Date(today-day).toISOString().slice(0,10));
 assert.equal(plan([bitpanda],m).count,0);
 const stale=await loadCSVValuations(m,{directories:[],fetcher:async()=>Response.json({ethereum:{eur:1,last_updated_at:10}})});
 assert.equal(stale.current,0);assert.equal(stale.histories,0);
 let active=true;
 assert.equal(await loadCSVValuations(m,{directories:[],isCurrent:()=>active,fetcher:async url=>{active=false;return fetcher(url);}}),null);
});

import {kraken,depot,flatexCash,bitpandaDependentPurchase,bitpandaCreditRow,bitpandaCreditFile} from './p0-multi-csv-fixture.mjs';

test('public WKN and ISIN must agree; ticker and chain collisions stay unpriced',()=>{
 const p={kind:'stock',currency:'EUR',wkn:'A2PKXG'};
 assert.equal(resolveCSVInstrument(p).symbol,'VWCE');
 assert.equal(resolveCSVInstrument({...p,isin:'IE00BL25JP72'}),null);
 for(const change of [{chain:'bitcoin'},{contract:'unknown'},{name:'Ethereum Classic'}])
  assert.equal(resolveCSVInstrument({kind:'crypto',name:'ETH',symbol:'ETH',currency:'EUR',...change}),null);
});

test('one public currency lookup, transaction FX untouched and dated rates never copied from today',async()=>{
 const m=plan([kraken(true,'USD'),bitpanda]).draft,raw=JSON.stringify(m),requests=[];
 const today=new Date().toISOString().slice(0,10),day=new Date(Date.now()-86400000).toISOString().slice(0,10);
 const result=await loadCSVValuations(m,{directories:[],fetcher:async url=>{
  const {hostname,pathname}=new URL(url);requests.push(hostname+pathname);
  if(hostname==='api.frankfurter.dev')return Response.json({base:'USD',date:today,rates:pathname.endsWith('latest')?{EUR:0.9}:{[day]:{EUR:0.8}}});
  return Response.json({});
 }});
 assert.equal(JSON.stringify(m),raw);
 assert.equal(result.view.positions.find(p=>p.kind==='cash').fxRate,0.9);
 assert.equal(result.view.csvSessionFX.USD.find(p=>p.date===day).rate,'0.8');
 assert.equal(requests.filter(s=>s.includes('simple/price')).length,1);
 assert.ok(requests.every(x=>/^(api.coingecko.com|api.frankfurter.dev)\//.test(x)));
 assert.equal(plan([bitpanda,kraken(true,'USD')],m).count,0);
});

test('a closed instrument with overnight exposure requests only dated prices in its supported holding period',async()=>{
 const iso=offset=>new Date(Date.now()-offset*864e5).toISOString().slice(0,10);
 const row=(base,offset)=>({...base,Timestamp:iso(offset)+'T05:00:00Z'});
 const file=bitpandaCreditFile([row({...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'},5),
  row(bitpandaDependentPurchase,4),row({...bitpandaDependentPurchase,'Transaction ID':'SALE','Transaction Type':'sell','In/Out':'incoming'},2)]);
 const m=plan([file]).draft,requests=[],id=m.positions.find(p=>p.kind==='crypto').id;
 assert.equal(m.positions.find(p=>p.id===id).quantityExact,'0');
 const result=await loadCSVValuations(m,{directories:[],fetcher:async url=>{
  requests.push(String(url));return Response.json({prices:[5,4,3,2,1,0].map(n=>[Date.parse(iso(n)),100])});
 }});
 assert.equal(requests.length,1);assert.match(requests[0],/market_chart/);
 assert.equal(result.total,0);
 assert.deepEqual(result.view.csvSessionHistories[id].points.map(p=>p.valuationDate),[iso(4),iso(3)]);
});

import {csvRefreshDue} from '../src/csv-valuation.js';
import {referenceRegistry} from '../src/asset-registry.js';
test('public registry round-trips, explicit token identity and unique directory proof only',()=>{
 for(const entry of referenceRegistry()){
  const hit=resolveCSVInstrument({kind:entry.isin?'etf':'crypto',currency:'EUR',symbol:entry.canonicalSymbol,
   name:entry.displayName,wkn:entry.wkn,isin:entry.isin,chain:entry.chain,contract:entry.contract});
  assert.ok(hit);assert.equal(hit.coinId,entry.providerIds.coingecko);
 }
 const asset={kind:'crypto',currency:'EUR',name:'Synthetic Example',symbol:'SYN'};
 const coin={id:'test-instrument',name:asset.name,symbol:asset.symbol};
 assert.equal(resolveCSVInstrument(asset,[],[coin]).coinId,coin.id);
 assert.equal(resolveCSVInstrument({...asset,name:'SYN'},[],[coin]),null);
 assert.equal(resolveCSVInstrument(asset,[],[coin,{...coin,id:'other-example'}]),null);
 assert.equal(resolveCSVInstrument({...asset,symbol:'SAVAX',chain:'ethereum'},[],[{...coin,symbol:'SAVAX'}]),null);
});

test('automatic market requests are paced across reloads without persisting accounts or credentials',async()=>{
 const m=plan([bitpanda]).draft;
 let record;
 const store={async update(key,change){record=change(record);}};
 const call=now=>csvRefreshDue(m,{now,store});
 assert.equal(await call(100),true);
 assert.equal(await call(101),false);
 assert.equal(await call(86400100),true);
 assert.deepEqual(Object.keys(record).sort(),['at','scope']);
 assert.match(record.scope,/^[0-9a-f]{64}$/);
 m.settings.autoRefresh='off';assert.equal(await call(2e8),false);
});

test('a supplied price series and a manual spot price survive provider refresh',async()=>{
 const m=plan([bitpanda]).draft,p=m.positions[0];
 p.price=137;p.priceExact='137';
 m.priceHistories[p.id]={source:'CSV (selbst geprüft)',currency:'EUR',
  points:[{date:'2025-02-01',total:800},{date:'2025-02-02',total:810}]};
 const requests=[],result=await loadCSVValuations(m,{directories:[],fetcher:async url=>{
  requests.push(url);return Response.json({ethereum:{eur:1400,last_updated_at:Math.floor(Date.now()/1000)}});
 }});
 assert.equal(requests.length,1);
 assert.equal(result.view.positions[0].priceExact,'137');
 assert.equal(result.histories,0);
 assert.equal(historicalWealthView(result.view).samples.at(-1).totalEURExact,'101.25');
});

import {retainedHistoryDraft} from '../src/history-evidence-cache.js';
test('local rights-confirmed series remains usable offline under its original identity',async()=>{
 const m=plan([bitpanda]).draft,p=m.positions[0];
 const d=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);
 const local=retainedHistoryDraft(m,p.id,{currency:'EUR',source:'CoinGecko',points:[
  {date:d(2),total:900,valuationDate:d(3)},{date:d(1),total:1000,valuationDate:d(2)}]},{rightsConfirmed:true});
 const result=await loadCSVValuations(local,{online:false});
 assert.equal(result.view.positions[0].coinId,p.coinId);
 assert.equal(result.view.positions[0].price,1000);
 assert.equal(result.view.positions[0].quoteAsOf,d(2));
 assert.equal(historicalWealthView(result.view).samples.at(-1).totalEURExact,'125');
 assert.equal(local.positions[0].price,0);
});

test('local provider cache verifies identity and age before restoring a price without a network request',async()=>{
 const files=[depot,flatexCash].map(f=>({...f,buffer:Buffer.from(f.buffer.toString().replaceAll('IE00SYNTH001','IE00BK5BQT80'))}));
 const m=plan(files).draft;
 m.settings.alphaVantageKey='synthetic';
 const date=offset=>new Date(Date.now()-offset*864e5).toISOString().slice(0,10);
 let requests=0;
 for(const [symbol,age,currency,accepted] of [['VWCE.DEX',0,'EUR',true],['XDEM.DEX',0,'EUR',false],['VWCE.DEX',3,'EUR',false],['VWCE.DEX',0,'USD',false]]){
  const store={async read(key){
   if(key!=='daily:VWCE.DEX')return null;
   return {day:date(age),data:{'Meta Data':{'2. Symbol':symbol,'3. Last Refreshed':date(0),currency},
    'Time Series (Daily)':{[date(1)]:{'4. close':'130'},[date(0)]:{'4. close':'140'}}}};
  }};
  const r=await loadCSVValuations(m,{directories:[],online:false,store,fetcher:()=>{requests++;throw Error();}});
  assert.equal(r.histories,accepted?1:0);
  assert.equal(r.view.positions.find(p=>p.isin).price,accepted?140:0);
 }
 assert.equal(requests,0);
});

// Public listing references, no account data.
// https://live.deutsche-boerse.com/en/etf/ishares-core-msci-em-imi-ucits-etf-usd-acc?mic=XETR
// https://live.deutsche-boerse.com/en/etf/ishares-edge-msci-em-value-factor-ucits-etf-usd-acc?mic=XETR
test('Xetra IS3N and 5MVL cannot borrow each other’s quote identity, even with a mislabeled directory',async()=>{
 const listing={kind:'etf',currency:'EUR',exchange:'Xetra',mic:'XETR'};
 const core={...listing,symbol:'IS3N',name:'iShares Core MSCI EM IMI',isin:'IE00BKM4GZ66',wkn:'A111X9'};
 const value={...listing,symbol:'5MVL',name:'iShares Edge MSCI EM Value Factor',isin:'IE00BG0SKF03',wkn:'A2JJAQ'};
 const directory=entries=>[{importedAt:new Date().toISOString(),entries}];
 const both=directory([core,value]);
 assert.equal(resolveCSVInstrument(core,both).symbol,'IS3N');
 assert.equal(resolveCSVInstrument(value,both).symbol,'5MVL');
 assert.equal(resolveCSVInstrument({...value,symbol:core.symbol},both),null);
 const conflict={...core,symbol:value.symbol};
 for(const directories of [[],both,directory([conflict])]){
  assert.equal(resolveCSVInstrument(conflict,directories),null);
  const m=plan([depot,flatexCash]).draft;
  Object.assign(m.positions.find(p=>p.isin),conflict);
  const before=JSON.stringify(m),requests=[];
  const result=await loadCSVValuations(m,{directories,fetcher:async url=>{requests.push(url);throw Error('unexpected lookup');}});
  assert.equal(result.mapped,0);assert.equal(result.current,0);assert.equal(result.histories,0);
  assert.deepEqual(requests,[]);
  assert.equal(JSON.stringify(m),before);
 }
});

test('USD ETF with its own local closes needs dated FX without a USD account or a USD trade',async()=>{
 // The execution is in EUR. The subsequent local listing and its price series
 // are in USD. The current reference is deliberately different from both days.
 const settled={...flatexCash,buffer:Buffer.from(flatexCash.buffer.toString().replace(';100;EUR',';21,75000001;EUR'))};
 const m=plan([depot,settled]).draft,p=m.positions.find(p=>p.isin);
 assert.deepEqual(m.positions.filter(p=>p.kind==='cash').map(p=>[p.currency,p.quantityExact]),[['EUR','0']]);
 Object.assign(p,{kind:'etf',currency:'USD',fxRate:null,fxRateExact:'UNKNOWN'});
 const date=n=>new Date(Date.now()-864e5*n).toISOString().slice(0,10);
 const points=[3,2,1].map((n,i)=>({date:date(n),total:100+10*i}));
 m.priceHistories[p.id]={source:'CSV (selbst geprüft)',currency:'USD',points};
 const before=JSON.stringify(m),requests=[];
 const fetcher=async input=>{
  const url=new URL(input);requests.push(url);
  return Response.json({base:'USD',date:date(0),rates:url.pathname.endsWith('/latest')?
   {EUR:0.95}:{[date(3)]:{EUR:0.8},[date(1)]:{EUR:0.9}}});
 };
 const values=result=>historicalWealthView(result.view,'auto',{today:date(0)}).projection.days.slice(-4).map(d=>d.totalEURExact);
 const off=await loadCSVValuations(m,{directories:[],enabled:false,fetcher});
 assert.deepEqual(values(off),[null,null,null,null]);
 assert.equal(off.fxOpen,1);
 assert.equal(requests.length,0);
 const result=await loadCSVValuations(m,{directories:[],fetcher});
 assert.deepEqual(values(result),['160',null,'216',null]);
 assert.equal(result.fxOpen,0);
 assert.equal(requests.length,2);
 assert.ok(requests.every(u=>u.hostname==='api.frankfurter.dev'&&u.search==='?base=USD&symbols=EUR'));
 assert.equal(result.view.positions[0].fxRate,0.95);
 assert.equal(result.view.positions[0].fxRateDate,date(0));
 assert.equal(JSON.stringify(m),before);
});
