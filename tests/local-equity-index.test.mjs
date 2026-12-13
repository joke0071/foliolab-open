import test from 'node:test';
import assert from 'node:assert/strict';
import {localIndex,localEquityIndex} from '../src/local-market-index.js';

const now=Date.parse('2040-03-01T12:00:00Z'),index=now-3600000;
const iso=t=>new Date(t).toISOString();
const sample=changes=>JSON.stringify({source:'CNN',indicator:'Fear & Greed Index',observedAt:iso(index),value:0,...changes});

test('private equity comparison keeps exact boundaries and decimals without manufacturing an API time',()=>{
 for(const value of [0,38.125,100]){
  const input=sample({value}),expected={value,index,loaded:now};
  assert.deepEqual(localEquityIndex(input,now),expected);
  assert.deepEqual(localEquityIndex(input,now,expected),expected);
  assert.throws(()=>localIndex(input,now));
 }
});
test('reject wrong sources, mixed payloads, duplicate keys, invalid or stale observations',()=>{
 const bad=[{source:'CoinMarketCap'},{indicator:'Crypto Fear & Greed'},{data:{}},
  ...[null,101,-1,true,'50'].map(value=>({value})),
  ...[null,undefined,'2040-02-30T12:00:00Z',iso(now+1),iso(now-48*3600000),iso(index).slice(0,-1)].map(observedAt=>({observedAt}))];
 for(const raw of ['null','{}',sample().replace('"value":0','"value":0,"v\\u0061lue":100'),...bad.map(sample)])
  assert.throws(()=>localEquityIndex(raw,now));
});
test('reject conflicting values and older records while accepting a new observation',()=>{
 const prior=localEquityIndex(sample(),now);
 assert.throws(()=>localEquityIndex(sample({value:2}),now,prior));
 assert.throws(()=>localEquityIndex(sample({observedAt:iso(index-1)}),now,prior));
 assert.equal(localEquityIndex(sample({observedAt:iso(index+1),value:100}),now,prior).value,100);
});
