import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {delegationCase} from './card25-avax-delegation-fixture.mjs';
// CB58 computed independently from the synthetic transaction with Python hashlib.
const txID='2nbww4wugxTPRGoMsp72kL5fxi7DG7JsAynd6bq5zqLwLQqhNW';
const e=delegationCase(),cAddress='0x'+e.scope.cOwnerId,pAddress=e.scope.pAddress;
const request={txID,cAddress,pAddress};
const wire=value=>value+createHash('sha256').update(Buffer.from(value.slice(2),'hex')).digest('hex').slice(-8);
function fixture(change=()=>{}){
 const results=[
  {status:'Committed'},{tx:wire(e.stake.signedHex),encoding:'hex'},
  {height:'100100'},{block:wire('0x000000000020'+'15'.repeat(32)+'0000000000018704'),encoding:'hex'},
  {block:{height:100100,txs:[]},encoding:'json'},{timestamp:'2027-01-15T08:00:01Z'},
  {encoding:'hex',numFetched:'3',utxos:[...e.snapshot.utxos,...e.reward.utxos].map(wire)},
  {height:'100100'}
 ];
 change(results);
 const methods=['getTxStatus','getTx','getHeight','getBlockByHeight','getBlock','getTimestamp','getUTXOs','getHeight'];
 if(results.length===9)methods.splice(7,0,'getRewardUTXOs');
 return async(url,options)=>{
  assert.equal(url,'https://api.avax.network/ext/bc/P');
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  assert.ok(!options.body.includes(cAddress));
  const {method,params,id}=JSON.parse(options.body);
  assert.equal(method,'platform.'+methods[id-1]);
  if(method==='platform.getRewardUTXOs')assert.deepEqual(params,{txID,encoding:'hex'});
  if(id<=2)assert.equal(params.txID,txID);
  if(id===7)assert.deepEqual(params,{addresses:[pAddress],limit:1024,encoding:'hex'});
  return Response.json({jsonrpc:'2.0',id,result:results[id-1]});
 };
}
export {request,fixture,wire};
