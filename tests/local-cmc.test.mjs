import test from 'node:test';
import assert from 'node:assert/strict';
import {localIndex} from '../src/local-market-index.js';

const index=Date.parse('2040-02-01T12:00:00Z'),now=index+3600000;
const iso=ms=>new Date(ms).toISOString();
function sample(value,update_time=iso(index),timestamp=iso(now-500),error_code='0',value_classification='Synthetic'){
 return JSON.stringify({data:{value,update_time,value_classification},status:{timestamp,error_code}});
}
test('local comparison retains only points and distinct clocks',()=>{
 for(const value of [0,100]){
  const expected={value,index,response:now-500,loaded:now};
  assert.deepEqual(localIndex(sample(value),now),expected);
  assert.deepEqual(localIndex(sample(value),now,expected),expected);
 }
});
test('local comparison rejects duplicate keys, bad status, stale, malformed or inconsistent dates and values',()=>{
 for(const raw of ['{}','null','[',sample(0).replace('"value":0','"v\\u0061lue":1,"value":0'),
  sample(5,undefined,undefined,429),sample(5,undefined,undefined,0,' '),
  sample(5,'2040-01-32T12:00:00Z'),sample(5,iso(now)),sample(5,iso(index),iso(now+60001)),
  sample(5,iso(now-48*3600000)),...[-1,101,4.5,'5',null,false].map(v=>sample(v))])
  assert.throws(()=>localIndex(raw,now));
});
test('a repeated comparison cannot silently replace the same index or rewind either clock',()=>{
 const prior=localIndex(sample(0),now);
 for(const raw of [sample(1),sample(0,iso(index-1)),sample(1,iso(index+1),iso(now-501))])
  assert.throws(()=>localIndex(raw,now,prior));
 assert.equal(localIndex(sample(100,iso(index+1),iso(now)),now,prior).value,100);
});
