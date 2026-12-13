import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchEthereumHistory} from '../src/ethereum-history.js';
import {validateHistoryEvent,dedupeHistoryEvents} from '../src/wallet-history-core.js';
import {historyPreview,validateHistorySession} from '../src/wallet-history-state.js';
import {address,contract,card26Provider} from './card26-wallet-fixture.mjs';
import {C,H} from './ethereum-history-fixtures.mjs';

async function scan({edit=()=>{},previousSession,protocol=true}={}){
 const provider=card26Provider({protocol});
 const fetcher=async(url,opts)=>{
  const response=await provider.fetcher(url,opts),body=await response.json();
  const request=opts.body?JSON.parse(opts.body):{};
  if(request.method==='eth_getBlockByNumber')edit(body.result,null,request.params[0]);
  if(url.endsWith('/withdrawals'))edit(null,body,new URL(url).pathname.split('/').at(-2));
  return {...response,json:async()=>body};
 };
 return fetchEthereumHistory({wallets:[{accountId:'own',address}],tokens:[{contract,decimals:24}],
  observedAt:'2025-01-02T12:00:00.000Z',compareRange:true,fetcher,previousSession});
}
const session=r=>historyPreview(r,{chain:'eth',walletKey:'wallet',id:'scan',walletScopeDigest:'a'.repeat(64)});
test('a protocol withdrawal has no transaction and never increases the fee or implies complete ETH coverage',async()=>{
 const result=await scan();
 assert.deepEqual(result.withdrawals,{from:'8',to:'11',status:'matched',count:1});
 const s=session(result),event=s.events.at(-1);
 assert.equal(event.type,'protocol_withdrawal');
 assert.equal(event.txid,null);
 assert.equal(event.txIndex,null);
 assert.equal(event.recipient,address);
 assert.equal(event.blockHash,H(11));
 assert.deepEqual(event.locator,{kind:'withdrawal',index:'81',subindex:'55'});
 assert.equal(event.quantityBaseUnits,'2000000000');
 assert.deepEqual(s.events.filter(e=>e.type==='fee').map(e=>e.quantityBaseUnits),['-6']);
 assert.deepEqual(result.range.rows[0],{contract:null,start:'0',end:'2000000209',delta:'2000000209',difference:'0'});
 assert.equal(result.coverage,'partial');
 assert.equal(session(await scan({previousSession:s})).events.length,6);
 assert.equal(dedupeHistoryEvents([event,{...event,source:'another'}]).events.length,1);
 const conflicting={...event,id:undefined,blockHash:H(42)};
 assert.equal(dedupeHistoryEvents([event,conflicting]).conflicts.length,1);
 for(const patch of [{recipient:C},{blockHash:H(90)},{quantityBaseUnits:'1000000000'},{id:null}]){
  assert.throws(()=>validateHistorySession({...s,events:[{...event,...patch}]}));
 }
 for(const patch of [{txid:H(1)},{type:'staking_reward'},{quantityBaseUnits:'1'},{quantityBaseUnits:'0'},{contract},{network:'other'}])
  assert.throws(()=>validateHistoryEvent({...event,id:undefined,...patch}));
});

test('unavailable data never proves zero. Complete empty or unrelated lists do',async()=>{
 for(const edit of [
  (block,page)=>{if(page)page.next_page_params={index:1};},
  block=>{if(block)delete block.withdrawals;},
  (block,page,n)=>{if(page&&n==='10')throw Error('timeout');}
 ]){
  const r=await scan({edit});
  assert.equal(r.withdrawals.status,'unavailable');
  assert.equal(r.withdrawals.count,null);
  assert.ok(r.issues.includes('withdrawals-unavailable'));
  assert.equal(r.events.length,5);
 }
 for(const empty of [false,true]){
  const r=await scan({edit:(block,page)=>{
   if(block?.withdrawals?.length){if(empty)block.withdrawals=[];else block.withdrawals[0].address=C;}
   if(page?.items.length){if(empty)page.items=[];else page.items[0].receiver.hash=C;}
  }});
  assert.deepEqual(r.withdrawals,{status:'matched',from:'8',to:'11',count:0});
  assert.equal(r.coverage,'partial');
 }
});

test('source disagreement, missing rows, forks, duplicate indices and invalid amounts block acceptance',async()=>{
 for(const edit of [
  (block,page)=>{if(page?.items.length)page.items.push(page.items[0]);},
  (block,page)=>{if(page?.items.length)page.items[0].amount='2';},
  (block,page)=>{if(page?.items.length)page.items[0].receiver.hash=C;},
  (block,page)=>{if(page?.items.length)page.items[0].validator_index++;},
  (block,page)=>{if(page)page.items=[];},
  block=>{if(block?.withdrawals?.length)block.withdrawals.push(block.withdrawals[0]);},
  block=>{if(block?.withdrawals?.length)block.withdrawals[0].amount='0x10000000000000000';},
  (block,page,n)=>{if(n==='0xa')block.hash=H(99);},
  (block,page,n)=>{if(n==='0xb')block.withdrawals=[];}
 ]){
  const result=await scan({edit});
  assert.equal(result.replay,null,JSON.stringify(result.issues));
  assert.match(result.issues[0],/reorg|withdrawal-conflict/);
 }
});

test('a fresh matching empty range cannot silently erase an accepted withdrawal',async()=>{
 const previousSession=session(await scan());
 const result=await scan({previousSession,edit:(block,page)=>{
  if(block)block.withdrawals=[];
  if(page)page.items=[];
 }});
 assert.deepEqual(result.issues,['withdrawal-conflict']);
 assert.equal(result.replay,null);
 const unavailable=await scan({previousSession,protocol:false});
 assert.equal(unavailable.withdrawals.status,'unavailable');
 assert.equal(unavailable.events.filter(e=>e.locator.kind==='withdrawal').length,1);
});

test('large Gwei remain exact in Wei and two indices in a single block are separate',async()=>{
 const r=await scan({edit:(block,page)=>{
  if(block?.withdrawals?.length){
   const entry=block.withdrawals[0];
   block.withdrawals.push({...entry,index:'0x52',amount:'0x20000000000001'});
  }
  if(page?.items.length)page.items.unshift({...page.items[0],index:82,amount:'9007199254740993000000000'});
 }});
 assert.deepEqual(r.events.filter(e=>e.type==='protocol_withdrawal').map(e=>e.quantityBaseUnits),
  ['2000000000','9007199254740993000000000']);
 assert.equal(r.coverage,'partial');
});
