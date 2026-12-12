import test from 'node:test';
import assert from 'node:assert/strict';
import {parseKrakenLedgerCSV} from '../src/kraken-ledger.js';
import {parseKrakenLedgerResponse} from '../src/kraken-ledger-api.js';
import {reconcileKrakenTradesCSV,reconcileKrakenTradesResponse} from '../src/kraken-trades-api.js';
import {krakenCSV,nativeTradeLedger,nativeTradeTime,comparisonLedger,krakenTradesCSV,krakenLedgerResponse,krakenTradesResponse} from './kraken-ledger-fixture.mjs';

const ledger=(rows=comparisonLedger,options)=>parseKrakenLedgerResponse(JSON.stringify(krakenLedgerResponse(rows,options)));
const compare=(trades=krakenTradesResponse(),doc=ledger())=>reconcileKrakenTradesResponse(doc,JSON.stringify(trades));
const one=(fields={},doc)=>compare(krakenTradesResponse([['T-FILL',fields]]),doc).results[0];
const page=(cursor,next,trades)=>({cursor,response:krakenTradesResponse(trades,{count:0,cursor:next?{next}:undefined})});

test('explicit IDs and exact signed movements match without converting a fee deducted in the base asset',()=>{
 const row=one();
 assert.equal(row.status,'matched');
 assert.deepEqual(row.ledgerIds,['L-BASE','L-QUOTE']);
 assert.deepEqual(row.ledgerFees,[{id:'L-BASE',amount:'0.00001',asset:'XXBT'}]);
 assert.deepEqual(row.tradeFee,{amount:'0.30010',asset:'ZUSD'});
 const sell=ledger([
  ['L-BASE',{...comparisonLedger[0][1],amount:'-0.02',fee:'0'}],
  ['L-QUOTE',{...comparisonLedger[1][1],amount:'600.2',fee:'0.3001'}]
 ]);
 assert.equal(one({type:'sell'},sell).status,'matched');
 assert.equal(one({type:'sell',fee:'0'},sell).status,'conflict');
 const thirdFee=ledger([...comparisonLedger,['L-FEE',{refid:'T-FILL',type:'trade',asset:'ZEUR',amount:'0',fee:'0.1'}]]);
 assert.deepEqual(one({ledgers:['L-BASE','L-QUOTE','L-FEE']},thirdFee).ledgerFees,[
  {id:'L-BASE',amount:'0.00001',asset:'XXBT'},{id:'L-FEE',amount:'0.1',asset:'ZEUR'}
 ]);
 assert.equal(one({},thirdFee).status,'conflict');
});

test('matching amounts, time, order or parent ID cannot replace native ledger IDs',()=>{
 for(const ledgers of [undefined,[]])assert.equal(one({ledgers}).status,'unlinked');
 assert.equal(one({ledgers:['L-UNKNOWN','L-OTHER']}).status,'incomplete');
 assert.equal(one({ledgers:['L-BASE','L-UNKNOWN']}).status,'incomplete');
 const unrelated=ledger([...comparisonLedger,['L-WRONG',{...comparisonLedger[1][1],refid:'OTHER'}]]);
 assert.equal(one({ledgers:['L-BASE','L-WRONG']},unrelated).status,'conflict');
 assert.equal(one({ledgers:['L-QUOTE','L-QUOTE']}).status,'conflict');
 assert.equal(one({ledgers:'L-BASE,L-QUOTE'}).status,'conflict');
 assert.equal(one({cost:'600.20001'}).status,'conflict');
 assert.equal(one({vol:undefined}).status,'incomplete');
 assert.equal(one({pair:'UNRECOGNIZED'}).status,'unlinked');
 assert.equal(one({aclass:'futures_contract'}).status,'unlinked');
 assert.equal(one({margin:'1'}).status,'unlinked');
 assert.equal(one({},ledger([comparisonLedger[0]])).status,'incomplete');
 assert.equal(one({},ledger([])).status,'incomplete');
});

test('empty pages, cursor continuity and replay preserve a unique fill and ledger claimant',()=>{
 assert.deepEqual(compare(krakenTradesResponse([])).results,[]);
 assert.deepEqual([...compare(krakenTradesResponse([])).byLedger.values()],['unlinked','unlinked']);
 const first=page(null,'next',[['T-FILL',{}]]);
 const second=page('next',null,[['T-FILL',{ledgers:['L-QUOTE','L-BASE']}]]);
 const ledgers=krakenLedgerResponse(comparisonLedger,{count:null,cursor:{next:'ledger-next'}});
 const repeatedLedger=parseKrakenLedgerResponse(JSON.stringify([
  {cursor:null,response:ledgers},
  {cursor:'ledger-next',response:krakenLedgerResponse(comparisonLedger,{count:null})}
 ]));
 const repeated=compare([first,second],repeatedLedger);
 assert.deepEqual(repeated.pagination,{pages:2,status:'chain-end'});
 assert.equal(repeated.repeated,1);
 assert.equal(repeated.results.length,1);
 assert.equal(repeated.results[0].status,'matched');
 assert.equal(repeated.results[0].ledgerFees.length,1);
 assert.equal(compare([first]).pagination.status,'has-next');
 assert.throws(()=>compare([first,{...second,cursor:'wrong'}]),/Cursor passt nicht/);
 assert.throws(()=>compare([first,page('next','next',[])]),/wiederholter Seiten-Cursor/);
 assert.throws(()=>compare([first,{...second,response:{error:['EGeneral:Invalid arguments']}}]),/Seite 2 enthält API-Fehlermeldungen/);
 assert.equal(compare([first,page('next',null,[['T-FILL',{cost:'9'}]])]).results[0].status,'conflict');
 const claimed=compare([first,page('next',null,[['T-WRONG',{}]])]);
 assert.deepEqual(claimed.results.map(row=>row.status),['conflict','conflict']);
 assert.ok(claimed.results.every(row=>row.ledgerFees===undefined));
 const conflictLedger=parseKrakenLedgerResponse(JSON.stringify([
  {cursor:null,response:ledgers},{cursor:'ledger-next',response:krakenLedgerResponse([
   ['L-BASE',{...comparisonLedger[0][1],fee:'0.01'}]
  ],{count:null})}
 ]));
 assert.equal(one({},conflictLedger).status,'conflict');
});

test('a captured REST response with omitted ledger IDs is valid and malformed response shapes fail closed',()=>{
 const valid=krakenTradesResponse([['T-FILL',{ledgers:undefined}]]);
 delete valid.result.count;
 assert.equal(compare(valid).results[0].status,'unlinked');
 assert.throws(()=>compare(krakenLedgerResponse()),/TradesHistory-Antwortformat/);
 assert.throws(()=>compare(krakenTradesResponse([['T-FILL',{apiKey:'not-a-key'}]])),/ungültiger TradesHistory-Beleg/);
 assert.throws(()=>reconcileKrakenTradesResponse(ledger(),JSON.stringify(valid).replace('"cost":','"cost":"0","cost":')),/Mehrdeutige JSON-Schlüssel/);
 assert.throws(()=>compare(krakenTradesResponse([], {count:null})),/TradesHistory-Antwortformat/);
});

test('native Trades CSV compares explicit ledger IDs and preserves open evidence',()=>{
 const compareCSV=(rows,doc=ledger())=>reconcileKrakenTradesCSV(doc,krakenTradesCSV(rows));
 const repeated=compareCSV([{}, {ledgers:'L-QUOTE,L-BASE'}]);
 assert.equal(repeated.repeated,1);
 assert.equal(repeated.results[0].status,'matched');
 assert.deepEqual(repeated.results[0].ledgerFees,one().ledgerFees);
 assert.equal(compareCSV([]).results.length,0);
 for(const [fields,status] of [
  [{ledgers:''},'unlinked'],[{ledgers:'L-BASE,L-OTHER'},'incomplete'],[{ledgers:'L-BASE,L-BASE'},'conflict'],
  [{type:'sell'},'conflict'],[{price:'1'},'incomplete'],[{'order-type':'liquidation market'},'unlinked'],[{cost:'600.200000000000000001'},'conflict'],[{time:''},'incomplete'],
  [{time:'2023-07-04 19:46:40.18'},'matched'],[{time:'2023-07-04 19:46:40.19'},'conflict'],
  [{margin:'2'},'unlinked'],[{misc:'closing'},'unlinked'],[{pair:'BTC/GBP'},'unlinked']
 ])assert.equal(compareCSV([fields]).results[0].status,status);
 assert.equal(compareCSV([{}, {fee:'1'}]).results[0].status,'conflict');
 assert.deepEqual(compareCSV([{}, {txid:'T-OTHER'}]).results.map(r=>r.status),['conflict','conflict']);
 const sell=ledger([
  ['L-BASE',{...comparisonLedger[0][1],asset:'XETH',amount:'-0.02',fee:'0'}],
  ['L-QUOTE',{...comparisonLedger[1][1],amount:'600.2',fee:'0.3001'}]
 ]);
 assert.equal(compareCSV([{pair:'ETH/USD',type:'sell'}],sell).results[0].status,'matched');
 assert.equal(compareCSV([{pair:'ETH/USD',type:'sell',fee:'0'}],sell).results[0].status,'conflict');
});

test('native ledger CSV preserves the document scope, identity and original fee denomination',()=>{
 const compareNative=(rows,trade={})=>reconcileKrakenTradesCSV(parseKrakenLedgerCSV(krakenCSV(rows)),
  krakenTradesCSV([{time:nativeTradeTime,...trade}])).results[0];
 const [base,quote]=nativeTradeLedger;
 const exact=compareNative([base,quote,base]);
 assert.equal(exact.status,'matched');
 assert.deepEqual(exact.ledgerFees,[{id:'L-BASE',amount:'0.00001',asset:'BTC'}]);
 for(const [change,status] of [
  [{wallet:''},'unlinked'],[{wallet:'earn / liquid'},'unlinked'],[{asset:'XXBT'},'unlinked'],
  [{subclass:'fiat'},'unlinked'],[{aclass:'other'},'unlinked'],[{feecurrency:''},'incomplete'],
  [{time:nativeTradeTime.replace(' ','T')},'conflict'],[{feecurrency:'USD'},'incomplete'],[{fee:'-1'},'incomplete'],[{refid:'OTHER'},'conflict'],
  [{txid:'OTHER'},'incomplete'],[{refid:''},'incomplete'],[{amount:''},'incomplete'],
  [{amount:'-0.02'},'conflict'],[{amount:'0.020000001'},'conflict']
 ])assert.equal(compareNative([{...base,...change},quote]).status,status);
 assert.equal(compareNative([base,quote,{...base,wallet:'other'}]).status,'conflict');
 assert.equal(compareNative([base,quote],{ledgers:''}).status,'unlinked');
 assert.equal(compareNative([base,quote],{time:nativeTradeTime+'.0001'}).status,'incomplete');
 const eth={...base,asset:'ETH',feecurrency:'ETH',amount:'-0.02',fee:'0'};
 const usd={...quote,amount:'600.2',fee:'0.3001'};
 assert.equal(compareNative([eth,usd],{pair:'ETH/USD',type:'sell'}).status,'matched');
 assert.equal(compareNative([eth,{...usd,amount:'600.1'}],{pair:'ETH/USD',type:'sell'}).status,'conflict');
 assert.equal(compareNative([eth,{...usd,fee:'0'}],{pair:'ETH/USD',type:'sell'}).status,'conflict');
 assert.throws(()=>compare(krakenTradesResponse(),parseKrakenLedgerCSV(krakenCSV(nativeTradeLedger))),/Ledgers-JSON/);
});

test('EUR spot pair aliases require the native IDs, EUR movement and exact quote fee',()=>{
 const eurLedger=[
  ['L-BASE',{...comparisonLedger[0][1],fee:'0'}],
  ['L-QUOTE',{...comparisonLedger[1][1],asset:'ZEUR',fee:'0.3001'}]
 ];
 const btc=ledger(eurLedger);
 for(const pair of ['XXBTZEUR','XBTEUR','XBT/EUR','BTC/EUR']){
  const result=one({pair},btc);
  assert.equal(result.status,'matched');
  assert.deepEqual(result.tradeFee,{amount:'0.30010',asset:'ZEUR'});
  assert.deepEqual(result.ledgerFees,[{id:'L-QUOTE',amount:'0.3001',asset:'ZEUR'}]);
 }
 const ethSell=ledger([
  ['L-BASE',{...eurLedger[0][1],asset:'XETH',amount:'-0.02'}],
  ['L-QUOTE',{...eurLedger[1][1],amount:'600.2'}]
 ]);
 for(const pair of ['XETHZEUR','ETHEUR','ETH/EUR'])
  assert.equal(one({pair,type:'sell'},ethSell).status,'matched');
 for(const [fields,doc,status] of [
  [{pair:'BTC/USD'},btc,'conflict'],
  [{pair:'BTC/EUR'},ledger(),'conflict'],
  [{pair:'BTC/EUR',type:'sell'},btc,'conflict'],
  [{pair:'BTC/EUR',cost:'600.21'},btc,'conflict'],
  [{pair:'BTC/EUR',fee:'0.3002'},btc,'conflict'],
  [{pair:'BTC/EUR',ledgers:['L-BASE','L-BASE']},btc,'conflict'],
  [{pair:'BTC/EUR',ledgers:undefined},btc,'unlinked']
 ])assert.equal(one(fields,doc).status,status);
 const usdFee=ledger([...eurLedger,['L-FEE',{refid:'T-FILL',type:'trade',asset:'ZUSD',amount:'0',fee:'0.1'}]]);
 assert.equal(one({pair:'BTC/EUR',ledgers:['L-BASE','L-QUOTE','L-FEE']},usdFee).status,'unlinked');
 const hybrid=reconcileKrakenTradesCSV(btc,krakenTradesCSV([{pair:'BTC/EUR'}]));
 assert.equal(hybrid.results[0].status,'matched');
});

test('EUR native CSV compares spot movements and keeps fees in their original asset',()=>{
 const [base,quote]=nativeTradeLedger;
 const eur={...quote,asset:'EUR',feecurrency:'EUR'};
 const compareNative=(rows,trade)=>reconcileKrakenTradesCSV(parseKrakenLedgerCSV(krakenCSV(rows)),
  krakenTradesCSV([{time:nativeTradeTime,pair:'BTC/EUR',...trade}])).results[0];
 const result=compareNative([base,eur,base]);
 assert.equal(result.status,'matched');
 assert.deepEqual(result.tradeFee,{amount:'0.30010',asset:'EUR'});
 assert.deepEqual(result.ledgerFees,[{id:'L-BASE',amount:'0.00001',asset:'BTC'}]);
 assert.equal(compareNative([{...base,wallet:'earn / liquid'},eur]).status,'unlinked');
 assert.equal(compareNative([base,{...eur,feecurrency:'USD'}]).status,'incomplete');
 assert.equal(compareNative([base,eur,{...eur,fee:'1'}]).status,'conflict');
 const sell={pair:'ETH/EUR',type:'sell'};
 const eth={...base,asset:'ETH',feecurrency:'ETH',amount:'-0.02',fee:'0'};
 const proceeds={...eur,amount:'600.2',fee:'0.3001'};
 assert.equal(compareNative([eth,proceeds],sell).status,'matched');
 assert.equal(compareNative([eth,{...proceeds,asset:'USD',feecurrency:'USD'}],sell).status,'conflict');
});
