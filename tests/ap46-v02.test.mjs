import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedSecurityTradingDays} from '../src/security-trading-calendar.js';
import {historyGapCoverage,historyGapIntervals,historyGapSource,recoverHistoryGaps} from '../src/history-gap-recovery.js';
import {retainedHistoryDraft} from '../src/history-evidence-cache.js';
import {referenceSearch} from '../src/reference-listings.js';
import {createPosition} from '../src/model.js';
import {v01Model} from './ap46-v01-fixture.mjs';

const days=['2026-11-30','2026-12-01','2026-12-02'];
const range={from:days[0],to:days[2]};
const quote=(date,total=10)=>({date,total});
const rate=(date,value='0.90',referenceDate=date)=>({date,rate:value,referenceDate,currency:'USD',source:'Frankfurter'});
const worker={securitySource:'eodhd',eodhdWorkerEndpoint:'https://test.workers.dev',eodhdWorkerAccessToken:'synthetic-local-test-token'};
function seed(window=false){
 const model=v01Model();
 if(window){
  model.positions[0]=createPosition({...referenceSearch('VWCE')[0],listingSource:'local-reference',id:'usd',providerId:'broker'},model);
  model.settings={...model.settings,securitySource:'alpha',alphaVantageKey:'synthetic'};
 }else model.settings={...model.settings,...worker};
 return retainedHistoryDraft(model,'usd',{currency:window?'EUR':'USD',source:window?'Alpha Vantage':'EODHD',
  points:[quote(days[0],9),quote(days[2],11)],fxPoints:window?[]:[rate(days[0])]}, {rightsConfirmed:true});
}
function harness(model,overrides={}){
 let state={model,revision:1},now=1000;
 const calls=[],storage=new Map(),progress=[];
 const args={positionId:'usd',range,rightsConfirmed:true,read:()=>state,clock:()=>now,online:()=>true,
  pause:async ms=>{now+=ms;},onProgress:status=>progress.push(status),
  store:{read:async key=>storage.get(key),update:async(key,fn)=>storage.set(key,fn(storage.get(key)))},
  prices:async(_p,_s,provider,{from,to})=>{
   calls.push([provider,from,to]);
   return {source:provider==='alpha'?'Alpha Vantage':'EODHD',points:days.map(date=>quote(date,99))};
  },
  fx:async(_currency,from,to)=>{
   calls.push(['fx',from,to]);return days.map(date=>rate(date,'0.81'));
  },
  commit:async draft=>{state={model:draft,revision:state.revision+1};},...overrides};
 return {args,calls,progress,read:args.read,jump:ms=>{now+=ms;},run:options=>recoverHistoryGaps({...args,...options})};
}

test('calendar, rights, provider binding and adjacent trading-day intervals',async()=>{
 assert.deepEqual(expectedSecurityTradingDays({mic:'XETR'},'2026-04-02','2026-04-07'),['2026-04-02','2026-04-07']);
 assert.deepEqual(expectedSecurityTradingDays({mic:'XETR'},'2026-05-01','2026-05-05'),['2026-05-04','2026-05-05']);
 assert.deepEqual(expectedSecurityTradingDays({mic:'XNYS'},'2025-01-08','2025-01-10'),['2025-01-08','2025-01-10']);
 assert.deepEqual(expectedSecurityTradingDays({mic:'XNAS'},'2026-11-25','2026-11-29'),['2026-11-25','2026-11-27']);
 assert.throws(()=>expectedSecurityTradingDays({mic:'XLON'},...Object.values(range)),/kein bestätigter Handelskalender/);
 assert.deepEqual(historyGapIntervals(days,[days[0],days[2]]),[
  {from:days[0],to:days[0],dates:[days[0]]},{from:days[2],to:days[2],dates:[days[2]]}
 ]);
 const model=seed(),p=model.positions[0],h=harness(model);
 assert.throws(()=>historyGapSource({...p,listingSource:undefined},model.settings),/Börsennotierung/);
 assert.equal(historyGapSource({...p,eodhdSymbol:'SYN.XETRA'},model.settings).ready,false);
 assert.equal(historyGapSource(p,{securitySource:'alpha'},model.priceHistories.usd).ready,false);
 assert.match((await h.run({rightsConfirmed:false})).message,/Speicherrecht/);
 assert.equal(h.calls.length,0);
 assert.equal(h.read().revision,1);
});

test('one-day interval and separate FX gap, no write or request when complete',async()=>{
 const h=harness(seed());
 assert.deepEqual(historyGapCoverage(h.read().model.priceHistories.usd,'USD',days),{prices:[days[1]],fx:[days[2]],protectedFX:[]});
 assert.equal((await h.run()).writes,2);
 assert.deepEqual(h.calls,[['eodhd',days[1],days[1]],['fx',days[1],days[2]]]);
 assert.deepEqual(h.read().model.priceHistories.usd.points,[quote(days[0],9),quote(days[1],99),quote(days[2],11)]);
 assert.deepEqual(h.read().model.priceHistories.usd.fxPoints,[rate(days[0]),rate(days[1],'0.81'),rate(days[2],'0.81')]);
 const before=h.read();
 assert.deepEqual(await h.run(),{prices:[],fx:[],protectedFX:[],total:3,requests:0,writes:0,message:'Alle erwarteten Kurs- und FX-Beobachtungen sind gespeichert.'});
 assert.equal(h.read(),before);
});

test('window overlaps, CSV evidence is protected and FX-only never calls a course adapter',async()=>{
 const h=harness(seed(true));
 assert.equal((await h.run()).writes,1);
 assert.deepEqual(h.calls,[['alpha',days[0],days[2]]]);
 assert.deepEqual(h.read().model.priceHistories.usd.points,[quote(days[0],9),quote(days[1],99),quote(days[2],11)]);
 const model=seed();
 model.priceHistories.usd={currency:'USD',source:'CSV (selbst geprüft)',points:[quote(days[0]),quote(days[2])],
  fxPoints:[{date:days[0],rate:'0.92',currency:'USD',source:'Frankfurter'}]};
 const csv=harness(model);
 const result=await csv.run();
 assert.deepEqual(csv.calls,[['fx',days[2],days[2]]]);
 assert.deepEqual(result.prices,[days[1]]);
 assert.deepEqual(result.protectedFX,[days[0]]);
 assert.deepEqual(csv.read().model.priceHistories.usd.points,model.priceHistories.usd.points);
 assert.deepEqual(csv.read().model.priceHistories.usd.fxPoints[0],model.priceHistories.usd.fxPoints[0]);
});

test('Retry-After cooldown survives restart, short waits retry at most once, offline does no work',async()=>{
 const h=harness(seed());
 const limited=ms=>Object.assign(Error('quota'),{status:429,retryAfterMs:ms});
 let calls=0;
 const short=async()=>{calls++;throw limited(1500);};
 const stopped=await h.run({prices:short});
 assert.equal(calls,2);
 assert.match(stopped.message,/Anbieterlimit erreicht/);
 assert.equal((await h.run({prices:short})).requests,0);
 h.jump(1501);
 const long=async()=>{calls++;throw limited(120000);};
 assert.match((await h.run({prices:long})).message,/Anbieterlimit erreicht/);
 assert.equal(calls,3);
 assert.equal((await h.run()).requests,0);
 assert.match((await h.run({online:()=>false})).message,/Offline/);
 h.jump(120001);
 const complete=await h.run();
 assert.deepEqual(h.calls,[['fx',days[2],days[2]],['eodhd',days[1],days[1]],['fx',days[1],days[1]]]);
 assert.equal(complete.prices.length+complete.fx.length,0);
});

test('late response after abort, provider change, listing change or new revision is discarded; quota preserves checkpoint',async()=>{
 for(const change of ['abort','provider','listing','revision','quota']){
  const h=harness(seed()),token=new AbortController(),initial=h.read();
  let active=initial;
  const prices=async()=>{
   if(change==='abort')token.abort();
   if(change==='provider')active.model.settings.securitySource='alpha';
   if(change==='listing')active.model.positions[0].mic='XNAS';
   if(change==='revision')active={...initial,revision:2};
   return {source:'EODHD',points:[quote(days[1])]};
  };
  let commits=0;
  await assert.rejects(h.run({signal:token.signal,read:()=>active,prices,commit:async()=>{
   commits++;throw new DOMException('Storage quota','QuotaExceededError');
  }}),change==='quota'?{name:'QuotaExceededError'}:change==='abort'?{name:'AbortError'}:/Portfolio geändert/);
  assert.equal(commits,change==='quota'?1:0);
  assert.deepEqual(h.read().model.priceHistories.usd.points,[quote(days[0],9),quote(days[2],11)]);
 }
});
