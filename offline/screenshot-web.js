// #707 / #710. No network default. Only the offline harness binds a dispatcher.
// The instance is pinned independently of the page, its base URL and the caller.
import {bindWebExchange} from '../src/screenshot-preview/transport.js';
import {hasFields} from '../src/screenshot-preview/contract.js';

const origin='https://folio.example.invalid';
const path='/api/v1/screenshots';
const url=origin+path;
const attemptId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Bind only at the pinned origin. Never expose a callable upload function to the app.
export function createWebService(dispatch){
 if(typeof dispatch!=='function' || globalThis.origin!==origin || location.origin!==origin)return null;
 return bindWebExchange(async(target,init)=>{
  const {request,receive}=planWebExchange(target,init);
  const response=await dispatch(request);
  return receive(response);
 });
}

// Only accept the existing wizard transport's serialized, credential-free envelope.
export function planWebExchange(target,init){
 if(globalThis.origin!==origin || location.origin!==origin || target!==path ||
    !hasFields(init,['method','mode','credentials','cache','redirect','referrerPolicy','headers','body','signal']))
  throw Error('invalid_request');
 const {method,mode,credentials,cache,redirect,referrerPolicy,headers,body,signal}=init;
 if(method!=='POST' || mode!=='same-origin' || credentials!=='omit' || cache!=='no-store' ||
    redirect!=='error' || referrerPolicy!=='no-referrer' || !(signal instanceof AbortSignal) ||
    !hasFields(headers,['Content-Type','X-FolioLab-Attempt']) || headers['Content-Type']!=='application/json' ||
    typeof body!=='string' || body.length>2_800_000)throw Error('invalid_request');
 signal.throwIfAborted();
 const attempt=headers['X-FolioLab-Attempt'];
 let input;
 try{input=JSON.parse(body);}catch{throw Error('invalid_request');}
 const {image,png}=input??{};
 // Exact serialization also excludes duplicate members and any non-v1 data.
 if(typeof attempt!=='string' || !attemptId.test(attempt) || !Number.isInteger(image) || image<1 || image>16 ||
    typeof png!=='string' || !png.startsWith('iVBORw0KGgo') || png.length>2_796_204 ||
    body!==JSON.stringify({version:1,image,png}))throw Error('invalid_request');
 const bytes=atob(png);
 if(bytes.length>2_097_152 || btoa(bytes)!==png)throw Error('invalid_request');

 const request=new Request(url,{method,mode,credentials:'same-origin',cache,redirect,referrerPolicy,body,signal,
  headers:{'Content-Type':'application/json','X-FolioLab-Attempt':attempt,'X-FolioLab-CSRF':'1'}});
 let pending=true;
 function receive(response){
  const first=pending;
  pending=false;
  if(!(response instanceof Response))throw Error('invalid_response');
  if(!first || signal.aborted || !response.body || response.bodyUsed || response.type!=='basic' ||
     response.redirected!==false || response.url!==url || response.headers.has('location') ||
     response.headers.get('referrer-policy')!=='no-referrer' ||
     response.headers.get('x-content-type-options')!=='nosniff'){
   response.body?.cancel().catch(()=>{});
   throw Error('invalid_response');
  }
  // Transfer the unconsumed stream only after checking its source. The unchanged
  // mock reader still checks headers, byte limits, UTF-8 and the full v1 answer.
  return new Response(response.body,{status:response.status,headers:response.headers});
 }
 return {request,receive};
}
