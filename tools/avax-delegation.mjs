// Opt-in read-only acquisition. Only the public stake ID and P-address go to Avalanche.
// The C-address is local routing context only. Never send a private key or seed.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {decodeStake,previewDelegation} from '../src/avalanche-delegation-evidence.js';
import {decodePchainAddress} from '../src/pchain-identity.js';
import {decodePchainUTXO} from '../src/pchain-evidence.js';

const P='0'.repeat(64),alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const endpoint='https://api.avax.network/ext/bc/P';
const sha=bytes=>createHash('sha256').update(bytes).digest();
const requireFact=(ok,code)=>{if(!ok)throw Error(code);};
function cb58(bytes){
 const full=Buffer.concat([bytes,sha(bytes).subarray(-4)]);
 let v=BigInt('0x'+full.toString('hex')),id='';
 for(;v;v/=58n)id=alphabet[Number(v%58n)]+id;
 for(const b of full){if(b)break;id='1'+id;}
 return id;
}
function checksummedHex(s){
 requireFact(typeof s==='string'&&/^0x(?:[0-9a-fA-F]{2}){5,}$/.test(s),'encoding');
 const bytes=Buffer.from(s.slice(2),'hex'),body=bytes.subarray(0,-4);
 requireFact(sha(body).subarray(-4).equals(bytes.subarray(-4)),'checksum');
 return body;
}
const decimal=s=>typeof s==='string'&&/^(0|[1-9]\d{0,19})$/.test(s);

export async function acquireDelegation({txID,pAddress,cAddress,includeReward=false},fetchImpl=fetch){
 requireFact(typeof txID==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,50}$/.test(txID)&&
  typeof cAddress==='string'&&/^0x[0-9a-fA-F]{40}$/.test(cAddress),'input');
 let decoded=0n;
 for(const ch of txID)decoded=decoded*58n+BigInt(alphabet.indexOf(ch));
 const rawID=Buffer.from(decoded.toString(16).padStart(72,'0'),'hex');
 requireFact(rawID.length===36&&cb58(rawID.subarray(0,32))===txID,'invalid-cb58');
 const owner=decodePchainAddress(pAddress,{networkID:'1'}).ownerId;
 let id=0;
 async function call(name,params={}){
  const request={jsonrpc:'2.0',method:'platform.'+name,params,id:++id};
  const res=await fetchImpl(endpoint,{method:'POST',redirect:'error',credentials:'omit',
   headers:{'content-type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(15000)});
  requireFact(res.ok,'rpc-unavailable');
  const raw=await res.text();
  requireFact(raw.length<=8000000,'response-limit');
  const reply=parseUnambiguousJSON(raw,()=>Error('ambiguous'));
  requireFact(reply?.jsonrpc==='2.0'&&reply.id===request.id&&!('error' in reply)&&reply.result,'rpc-response');
  return reply.result;
 }
 const status=await call('getTxStatus',{txID});
 requireFact(status.status==='Committed','not-committed');
 const tx=await call('getTx',{txID,encoding:'hex'});
 requireFact(tx.encoding==='hex','encoding');
 const signed=checksummedHex(tx.tx),digest=sha(signed);
 requireFact(cb58(digest)===txID,'transaction-id');
 const stake={networkID:'1',chainId:P,method:'platform.getTxStatus',status:status.status,
  txid:digest.toString('hex'),signedHex:'0x'+signed.toString('hex')};
 const {baseCount,lots}=await decodeStake(stake,owner);

 // getUTXOs has no historical height selector. Reject a moving tip and a full
 // page rather than combining potentially inconsistent pages or inferring a spend.
 const {height}=await call('getHeight');
 requireFact(decimal(height)&&Number.isSafeInteger(Number(height))&&Number(height)>0,'height');
 const block=await call('getBlockByHeight',{height:Number(height),encoding:'hex'});
 requireFact(block.encoding==='hex','block');
 const blockID=sha(checksummedHex(block.block));
 const byID=await call('getBlock',{blockID:cb58(blockID),encoding:'json'});
 requireFact(byID.encoding==='json'&&byID.block?.height===Number(height),'block-height');
 const {timestamp}=await call('getTimestamp');
 requireFact(typeof timestamp==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:\d\d)$/.test(timestamp)&&
  Number.isSafeInteger(Date.parse(timestamp)/1000),'chain-time');
 const page=await call('getUTXOs',{addresses:[pAddress],limit:1024,encoding:'hex'});
 // Deprecated and optional. An empty observation cannot prove a zero reward.
 const rewards=includeReward===true?await call('getRewardUTXOs',{txID,encoding:'hex'}):undefined;
 const after=await call('getHeight');
 requireFact(after.height===height,'tip-changed');
 requireFact(page.encoding==='hex'&&Array.isArray(page.utxos)&&page.numFetched===String(page.utxos.length)&&
  page.utxos.length<1024,'incomplete-page');
 const utxos=[],seen=new Map();
 for(const raw of page.utxos){
  const bytes=checksummedHex(raw),value='0x'+bytes.toString('hex');
  const u=await decodePchainUTXO(value,{encoding:'hexnc'});
  const key=u.transactionId+':'+u.outputIndex;
  requireFact(!seen.has(key),'duplicate-output');seen.set(key,value);
  if(u.transactionId===stake.txid&&u.outputIndex>=baseCount&&u.outputIndex<baseCount+lots.length)utxos.push(value);
 }
 const evidence={kind:'p-delegation',scope:{networkID:'1',pAddress,cOwnerId:cAddress.slice(2).toLowerCase()},stake,
  snapshot:{networkID:'1',chainId:P,sourceChainId:P,method:'platform.getUTXOs',blockHeight:height,heightAfter:after.height,
   blockHash:blockID.toString('hex'),timestamp:String(Date.parse(timestamp)/1000),finality:'finalized',utxos}};
 if(rewards!==undefined){
  requireFact(rewards.encoding==='hex'&&Array.isArray(rewards.utxos)&&rewards.utxos.length<=1&&
   [rewards.utxos.length,String(rewards.utxos.length)].includes(rewards.numFetched),'reward-response');
  if(rewards.utxos.length){
   const raw='0x'+checksummedHex(rewards.utxos[0]).toString('hex');
   const current=seen.get(stake.txid+':'+(baseCount+lots.length));
   requireFact(!current||current===raw,'reward-conflict');
   evidence.reward={method:'platform.getRewardUTXOs',networkID:'1',chainId:P,txid:stake.txid,utxos:[raw]};
  }
 }
 requireFact((await previewDelegation(evidence)).status==='matched','unproven-return');
 return {version:1,kind:'avalanche',evidence};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  requireFact((process.argv.length===3||(process.argv.length===4&&process.argv[3]==='--reward'))&&process.argv[2]==='--live'&&!process.stdout.isTTY,'explicit-output');
  let input='';
  for await(const chunk of process.stdin){input+=chunk;requireFact(input.length<512,'input');}
  const [txID,pAddress,cAddress,...extra]=input.trim().split(/\s+/);
  requireFact(!extra.length,'input');
  const packet=await acquireDelegation({txID,pAddress,cAddress,includeReward:process.argv[3]==='--reward'});
  process.stdout.write(JSON.stringify(packet)+'\n');
 }catch{
  console.error('Kein vollständiger aktueller P-Chain-Nachweis. Mit --live öffentliche TX-ID, P-Adresse und C-Adresse über stdin angeben. Ausgabe nur privat umleiten.');
  process.exitCode=1;
 }
}
