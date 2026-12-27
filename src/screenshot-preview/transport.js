// Shared v1 reader. No endpoint, credentials or network default.
import {mountWebSelection} from './web-selection.js';
import {readAnswer} from './contract.js';

const limit=65_536;
async function readReply(response,signal){
 const {headers,body,status}=response;
 const reader=body.getReader();
 const cancel=()=>{reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  const length=headers.get('content-length');
  if(signal.aborted || response.redirected || response.url ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers.get('content-type')) ||
    headers.has('content-encoding') || headers.get('cache-control')!=='no-store' ||
    (length!==null && (!/^\d+$/.test(length) || Number(length)>limit)))throw Error();
  const bytes=new Uint8Array(limit);
  let size=0;
  while(true){
   const {value,done}=await reader.read();
   if(signal.aborted)throw Error();
   if(done)break;
   if(!(value instanceof Uint8Array) || size+value.length>limit)throw Error();
   bytes.set(value,size);
   size+=value.length;
  }
  if(length!==null && Number(length)!==size)throw Error();
  return {status,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size))};
 }catch{
  cancel();
  throw Error('invalid_response');
 }finally{
  signal.removeEventListener('abort',cancel);
  reader.releaseLock();
 }
}

// Keep the exchange private. The service handle can only mount the existing chooser.
const webExchanges=new WeakMap();
export function bindWebExchange(exchange){
 if(typeof exchange!=='function'||exchange===globalThis.fetch)throw TypeError('Invalid exchange');
 const service=Object.freeze({});
 webExchanges.set(service,exchange);
 return service;
}

// The selection UI is the only submission path. Its controller owns
// notice consumption, serialization, fresh manual attempts and stop/continue.
// No caller can submit a string, supply an attempt ID or skip normalization.
export function mountSyntheticTransport(root,{getModel,getRevision,fetchMock,
 onDraft,onDiscard,onStart,beforeSelect,online=()=>true,timeoutMs=30_000,onStatus=()=>{}}={}){
 const web=webExchanges.has(fetchMock);
 const send=web?webExchanges.get(fetchMock):fetchMock;
 if(typeof send!=='function' || send===globalThis.fetch){
  onStatus({code:'unavailable'});
  return {status:'unavailable',close(){}};
 }
 if(!Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>30_000)throw RangeError('timeoutMs');

 async function simulate({version,image,png},{attempt,signal}){
  const revision=getRevision();
  let code='interrupted';
  const local=new AbortController();
  const abort=()=>local.abort('aborted');
  const timer=setTimeout(()=>local.abort('timeout'),timeoutMs);
  signal.addEventListener('abort',abort,{once:true});
  try{
   if(signal.aborted)abort();
   if(!online() || (web&&!navigator.onLine)){code='offline';throw Error();}
   const stopped=new Promise((_,reject)=>{
    local.signal.addEventListener('abort',()=>reject(Error()),{once:true});
   });
   async function exchange(){
    const body=JSON.stringify({version,image,png});
    if(body.length>2_800_000 || local.signal.aborted)throw Error();
    const response=await send('/api/v1/screenshots',{
     method:'POST',mode:'same-origin',credentials:'omit',cache:'no-store',
     redirect:'error',referrerPolicy:'no-referrer',signal:local.signal,body,
     headers:{'Content-Type':'application/json','X-FolioLab-Attempt':attempt}
    });
    code='invalid_response';
    return readReply(response,local.signal);
   }
   const reply=await Promise.race([exchange(),stopped]);
   if(local.signal.aborted)throw Error();
   if(!root.isConnected || revision!==getRevision()){code='stale';throw Error();}
   // Report only validated codes. Pass the original text to #711's independent
   // validator so duplicate keys cannot be lost through reserialization.
   const answer=readAnswer(reply,image);
   onStatus({image,code:answer.error??'ok'});
   return reply;
  }catch{
   const failure=local.signal.aborted?local.signal.reason:code;
   onStatus({image,code:failure});
   throw Object.assign(Error('Bildversuch beendet.'),{code:failure});
  }finally{
   clearTimeout(timer);
   signal.removeEventListener('abort',abort);
  }
 }
 return mountWebSelection(root,{getModel,getRevision,simulate,web,onDraft,onDiscard,onStart,beforeSelect});
}
