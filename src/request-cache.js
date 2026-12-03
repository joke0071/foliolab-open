/**
 * Shared in-memory HTTP response cache. No persistent API tokens or wallet information.
 * Each fetch implementation gets its own cache (also isolates mocks in tests).
 */
export const TTL=Object.freeze({security:180000,crypto:120000,fx:21600000,history:86400000,catalog:86400000,wallet:15000});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const parseRetryAfter=(value,now)=>{if(value==null)return 0;const seconds=Number(value);if(Number.isFinite(seconds))return Math.max(0,seconds*1000);const stamp=Date.parse(value);return Number.isFinite(stamp)?Math.max(0,stamp-now):0;};
const safeNetworkDiagnostic=(error,url,headers)=>{
 // Inspect the complete diagnostic before truncating it: a boundary must not
 // turn a recognizable credential into a visible partial credential.
 const message=String(error?.message||'');
 const credentials=[];
 try{
  const address=new URL(String(url));
  for(const [name,value] of address.searchParams){
   if(/key|token|secret|password|auth|credential/i.test(name))credentials.push(value);
  }
 }catch{}
 for(const [name,value] of headers){
  if(/key|token|secret|password|auth|credential/i.test(name)){
   credentials.push(value);
   // Providers may echo only the token, without its authorization scheme.
   const token=/^(?:Bearer|Basic)\s+(.+)$/i.exec(value)?.[1];
   if(token)credentials.push(token);
  }
 }
 // Do not forward URLs, query parameters or recognized credentials in an exception.
 // Keep innocuous provider diagnostics to preserve meaningful fallback behavior.
 if(!message||message.includes('://')||credentials.some(v=>v&&message.includes(v)))
  return 'Failed to fetch (Netzwerk-/CORS-Fehler).';
 return message.slice(0,180);
};
export function createRequestCache({maxEntries=300,maxConcurrent=4,clock=()=>Date.now(),pause=delay,random=Math.random}={}){
 const entries=new Map(),pending=new Map();let active=0;const queue=[];
 const acquire=async()=>{if(active<maxConcurrent){active++;return;}await new Promise(resolve=>queue.push(resolve));};
 const release=()=>{active--;if(queue.length){active++;queue.shift()();}};
 const stats=()=>({entries:entries.size,pending:pending.size,active,queued:queue.length});
 function clear(){entries.clear();pending.clear();}
 async function request(url,{fetcher=globalThis.fetch,ttlMs=0,attempts=2,timeoutMs=13000,...options}={}){
   if(!/^https:\/\//.test(String(url)))throw Error('Nur sichere HTTPS-Datenquellen sind erlaubt.');
   const method=String(options.method||'GET').toUpperCase();
   const headers=options.headers||{};
   // Fetch accepts records, Headers and pair lists. Use the same canonical
   // entries for credential detection and cache isolation in every form.
   let headerEntries;
   try{headerEntries=[...new Headers(headers).entries()];}
   catch{throw Error('Ungültige HTTP-Header der Datenquelle.');}
   const requestHeaders=Object.fromEntries(headerEntries);
   // In-memory only: the key may contain user credentials; never log or persist it.
   const key=JSON.stringify([String(url),method,options.body||'',headerEntries]);
   const existing=entries.get(key);
   if(existing&&existing.expires>clock()){entries.delete(key);entries.set(key,existing);return structuredClone(existing.data);}
   if(existing)entries.delete(key);
   if(pending.has(key))return structuredClone(await pending.get(key));
   const job=(async()=>{
     await acquire();
     try{
       for(let attempt=0;attempt<attempts;attempt++){
         const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
         let response,requestError;
         try{response=await fetcher(url,{...options,headers:requestHeaders,signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});}
         catch(error){requestError=error;}
         finally{clearTimeout(timer);}
         if(requestError?.name==='AbortError')requestError=Error('Zeitüberschreitung beim Abruf.');
         const status=Number(response?.status??(response?.ok?200:0));
         const retryable=Boolean(requestError)||[408,429,500,502,503,504].includes(status);
         if(retryable&&attempt<attempts-1){
           const retryAfter=response?.headers?.get?.('Retry-After');
           const serverDelay=parseRetryAfter(retryAfter,clock());
           const wait=Math.max(serverDelay,Math.min(2000,250*2**attempt+random()*150));
           // Never violate a provider's Retry-After by silently truncating it.
           // A long cooldown should fail fast, not keep the interface busy for minutes.
           if(wait<=3500){await pause(wait);continue;}
         }
         // A browser/provider exception can include a full key-bearing request URL.
         // Never forward that untrusted diagnostic to UI, error history or logs.
         if(requestError)throw Error(safeNetworkDiagnostic(requestError,url,headerEntries));
         if(!response?.ok){
          let plan=status===402&&new URL(String(url)).hostname==='financialmodelingprep.com';
          if(status===404&&new URL(String(url)).hostname==='api.twelvedata.com'){
           try{const denied=await response.json();plan=Number(denied?.code)===404&&/available starting with.*(?:Grow|Venture).*plan/i.test(String(denied?.message||''));}catch{}
          }
          const error=Error(plan?`Anbietertarif deckt diese Abfrage nicht ab (HTTP ${status}).`:status===429?'Ratenlimit erreicht – später erneut versuchen.':`Abruf fehlgeschlagen (HTTP ${status||'unbekannt'})`);
          error.status=status;
          if(status===429)error.retryAfterMs=parseRetryAfter(response?.headers?.get?.('Retry-After'),clock());
          if(plan)error.code='provider-plan';
          throw error;
         }
         let data;
         try{data=await response.json();}catch{throw Error('API lieferte keine gültigen JSON-Daten.');}
         // Upstream messages sometimes echo credentials. Provide a stable, safe status.
         if(data?.status==='error'||data?.status==='ERROR')throw Error(Number.isInteger(Number(data.code))&&Number(data.code)>=400&&Number(data.code)<=599?'Datenanbieter meldet HTTP '+Number(data.code)+'. API-Zugang, Notierungsabdeckung und Tarif prüfen.':'Datenanbieter meldet einen Fehler. API-Zugang und Tarif prüfen.');
         if(ttlMs>0){entries.set(key,{data:structuredClone(data),expires:clock()+ttlMs});while(entries.size>maxEntries)entries.delete(entries.keys().next().value);}
         return data;
       }
       throw Error('Datenquelle nicht erreichbar.');
     }finally{release();}
   })();
   pending.set(key,job);
   try{return structuredClone(await job);}finally{pending.delete(key);}
 }
 return {request,stats,clear};
}
const pools=new WeakMap();
export async function requestJSON(url,{fetcher=globalThis.fetch,...options}={}){
 if(typeof fetcher!=='function')throw Error('Ungültige Datenquelle.');
 if(!pools.has(fetcher))pools.set(fetcher,createRequestCache());
 return pools.get(fetcher).request(url,{fetcher,...options});
}
