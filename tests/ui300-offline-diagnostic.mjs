import {writeFile} from 'node:fs/promises';

const trackedScripts=new Set(['/src/startup.js','/src/app.js','/src/app-entry.js',
 '/src/atomic-storage.js','/src/browser-portfolio-storage.js','/sw.js']);
const safeError=name=>typeof name==='string'&&/^[A-Za-z]{1,40}Error$/.test(name)?name:'Error';
const elapsed=start=>Math.round(performance.now()-start);

export async function observeUI300OfflineReload(page,output){
 const origin='http://127.0.0.1:4173';
 const safeURL=value=>{
  const url=new URL(value);
  if(url.origin!==origin)return url.protocol==='chrome-error:'?'chrome-error:':'outside-loopback';
  if(url.pathname==='/'||url.pathname==='/index.html'||url.pathname==='/sw.js'||/^\/src\/[\w/-]+\.js$/.test(url.pathname))
   return origin+url.pathname;
  return origin+'/[other-path]';
 };
 let trace,start;
 const limit=96;
 function network(entry){
  if(trace.network.length<limit)trace.network.push({ms:elapsed(start),...entry});
  else trace.omittedNetworkEvents++;
 }
 const responseFacts=response=>({url:safeURL(response.url()),status:response.status(),fromServiceWorker:response.fromServiceWorker()});
 page.on('response',response=>{
  if(!trace)return;
  const request=response.request();
  if(request.resourceType()==='script')trace.scriptResponses++;
  if(request.isNavigationRequest()||response.status()>=400||trackedScripts.has(new URL(response.url()).pathname))
   network({kind:'response',resource:request.resourceType(),...responseFacts(response)});
 });
 page.on('requestfailed',request=>{
  if(!trace)return;
  const reason=request.failure()?.errorText??'';
  network({kind:'request-failed',resource:request.resourceType(),url:safeURL(request.url()),
   reason:/^(?:net::)?ERR_[A-Z0-9_]{1,64}$/.test(reason)?reason:'other'});
 });
 page.on('framenavigated',frame=>{
  if(trace&&frame===page.mainFrame())network({kind:'main-frame-navigation',url:safeURL(frame.url())});
 });
 page.on('pageerror',error=>{if(trace)network({kind:'page-error',name:safeError(error.name)});});

 // Observe native operations with their original receiver, return value, and listeners intact.
 // Event names and timings contain no keys, record data, inputs, or error messages.
 await page.addInitScript(()=>{
  if(location.origin!=='http://127.0.0.1:4173'||window!==window.top)return;
  const events=[];
  window.__ui300OfflineEvents=events;
  const mark=(name,detail)=>{
   if(events.length===128)events.shift();
   events.push({ms:Math.round(performance.now()),name,...detail});
  };
  for(const name of ['DOMContentLoaded','load','foliolab:ready','foliolab:startup-error'])
   window.addEventListener(name,()=>mark(name));
  navigator.serviceWorker.addEventListener('controllerchange',()=>mark('controllerchange',{
   state:navigator.serviceWorker.controller?.state??null,
  }));
  const open=IDBFactory.prototype.open;
  IDBFactory.prototype.open=function(...args){
   const request=Reflect.apply(open,this,args);
   const database=args[0]==='foliolab-open-portfolio'?'portfolio':'other';
   mark('idb-open',{database});
   for(const name of ['blocked','upgradeneeded','success','error'])
    request.addEventListener(name,()=>mark('idb-open-'+name,{database}),{once:true});
   return request;
  };
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args){
   const tx=Reflect.apply(transaction,this,args);
   const database=this.name==='foliolab-open-portfolio'?'portfolio':'other';
   const mode=tx.mode;
   mark('idb-transaction',{database,mode});
   for(const name of ['complete','abort','error'])
    tx.addEventListener(name,()=>mark('idb-transaction-'+name,{database,mode}),{once:true});
   return tx;
  };
 });

 async function snapshot(){
  let timer;
  try{
   trace.dom=await Promise.race([
    page.evaluate(()=>{
     const observedText=(id,known)=>{
      const el=document.getElementById(id);
      return !el?null:known.includes(el.textContent)?el.textContent:'other';
     };
     const nav=performance.getEntriesByType('navigation')[0];
     return {timeOrigin:performance.timeOrigin,readyState:document.readyState,
      online:navigator.onLine,visibility:document.visibilityState,
      controller:navigator.serviceWorker?.controller?.state??null,
      navigation:nav?{type:nav.type,workerStart:nav.workerStart,loadEventEnd:nav.loadEventEnd}:null,
      storage:observedText('portfolioStorageState',['Browser-Speicher wird geprüft.',
       'Transaktionale IndexedDB aktiv','Bisheriger Browser-Speicher aktiv',
       'Speicher nicht verfügbar. Keine Änderungen gespeichert.','Datenstand veraltet. Bitte neu laden.']),
      startup:observedText('appStartupText',['Lokale Daten werden vorbereitet …',
       'FolioLab konnte nicht vollständig gestartet werden.',
       'Der Start dauert ungewöhnlich lange. Der lokale Speicher ist noch nicht bereit.']),
      events:window.__ui300OfflineEvents??[]};
    }),
    new Promise(resolve=>{timer=setTimeout(()=>resolve({snapshot:'timed-out'}),3500);}),
   ]);
  }catch(error){trace.dom={snapshot:'unavailable',name:safeError(error.name)};}
  finally{clearTimeout(timer);}
  trace.finalURL=safeURL(page.url());
 }

 return {
  begin(){
   start=performance.now();
   trace={commit:process.env.GITHUB_SHA??null,chromium:page.context().browser().version(),
    urlBefore:safeURL(page.url()),network:[],omittedNetworkEvents:0,scriptResponses:0,phase:'offline-switch'};
  },
  reloading(){trace.phase='reload';trace.reloadStartedMs=elapsed(start);},
  reloaded(response){
   trace.phase='readiness';trace.reloadReturnedMs=elapsed(start);
   trace.reloadResponse=response?responseFacts(response):null;
  },
  async ready(){trace.readyMs=elapsed(start);trace.phase='offline-state-assertions';await snapshot();},
  async finish(error){
   if(error){trace.error={name:safeError(error.name),phase:trace.phase,ms:elapsed(start)};await snapshot();}
   else trace.canonicalStateAssertion='passed';
   trace.result=error?'failed':'passed';
   try{await writeFile(output,JSON.stringify(trace,null,2)+'\n');}
   catch{console.error('UI300 diagnostic artifact could not be written.');}
   trace=undefined;
  },
 };
}
