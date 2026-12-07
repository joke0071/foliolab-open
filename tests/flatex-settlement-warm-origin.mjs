import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {waitForAsyncReadiness} from './browser-async-readiness.mjs';

const baseSha='34987763443bb19096b83eb5e92e52635fbafa3f';
const cacheName=sw=>/const CACHE='([^']+)'/.exec(sw.toString())[1];
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const mime={css:'text/css',html:'text/html',js:'text/javascript',png:'image/png',
 svg:'image/svg+xml',webmanifest:'application/manifest+json',woff2:'font/woff2'};

export async function flatexSettlementWarmOrigin(){
 const previous=path=>execFileSync('git',['show',baseSha+':'+path]);
 const [oldWorker,newWorker]=[previous('sw.js'),await readFile('sw.js')];
 const [oldCache,newCache]=[cacheName(oldWorker),cacheName(newWorker)];
 assert.equal(oldCache,'foliolab-open-v478');
 assert.notEqual(newCache,oldCache);
 const assets=worker=>JSON.parse(/const ASSETS=(\[[^\n]+\]);/.exec(worker.toString())[1].replaceAll("'",'"'));
 const order=assets(newWorker);
 assert.deepEqual(order,assets(oldWorker),'the candidate preserves the SW478 precache manifest');
 const pathFor=asset=>asset==='./'?'index.html':asset.slice(2);
 const paths=[...new Set(['sw.js',...order.map(pathFor)])];
 const oldFiles=new Map(paths.map(path=>[path,previous(path)]));
 const newFiles=new Map(await Promise.all(paths.map(async path=>[path,await readFile(path)])));
 const changed=paths.filter(path=>path!=='sw.js'&&!oldFiles.get(path).equals(newFiles.get(path)));
 assert.deepEqual(changed.sort(),[
  'src/atomic-storage.js','src/flatex-journal-import.js','src/flatex-native-ui.js',
  'src/flatex-net-settlement.js','src/import-identity.js','src/market-diagnostics.js',
 ]);
 const newMarker='SW'+newCache.match(/\d+$/)[0];
 assert.ok(newFiles.get('src/market-diagnostics.js').toString().includes("const reportVersion='"+newMarker+"';"));
 let phase='previous';
 const requests=[];
 const server=createServer((request,response)=>{
  const {pathname}=new URL(request.url,'http://127.0.0.1');
  const path=pathname==='/'?'index.html':pathname.slice(1);
  requests.push({phase,pathname});
  if(phase==='offline'){
   response.destroy();
   return;
  }
  const bytes=(phase==='previous'?oldFiles:newFiles).get(path);
  if(pathname==='/index.html'){
   // Model the Pages in-scope redirect and keep the exact old/new app bytes.
   response.writeHead(308,{Location:'/', 'Cache-Control':'no-store'});
   response.end();
  }else if(bytes){
   response.writeHead(200,{'Content-Type':mime[path.split('.').at(-1)]??'text/plain',
    'Cache-Control':path==='sw.js'?'no-store':'public, max-age=3600'});
   response.end(bytes);
  }else{
   response.writeHead(404);
   response.end();
  }
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));

 async function assertWorker(page,cache,files){
  await waitForAsyncReadiness(page,async name=>{
   const registration=await navigator.serviceWorker.getRegistration();
   return registration?.active?.state==='activated'&&navigator.serviceWorker.controller===registration.active&&
    JSON.stringify((await caches.keys()).filter(key=>key.startsWith('foliolab-open-')))===JSON.stringify([name]);
  },cache);
  const actual=await page.evaluate(async({cache,changed,assetCount})=>{
   const stored=await caches.open(cache);
   async function hash(response){
    const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
    return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
   }
   const keys=new Map((await stored.keys()).map(request=>[new URL(request.url).pathname,request]));
   if(keys.size!==assetCount)throw Error('Incomplete precache '+cache+' ('+keys.size+' paths)');
   return Promise.all(changed.map(async path=>{
    const url='/'+path,request=keys.get(url);
    if(!request)throw Error('Missing cached asset '+url+' in '+cache+' ('+keys.size+' cached paths)');
    return [await hash(await stored.match(request)),await hash(await fetch(url))];
   }));
  },{cache,changed,assetCount:order.length});
  assert.deepEqual(actual,changed.map(path=>{
   const digest=sha256(files.get(path));
   return [digest,digest];
  }));
 }

 const base=new URL('http://127.0.0.1:'+server.address().port+'/');
 return {
  base,
  previous(){phase='previous';requests.length=0;},
  async assertPrevious(page){await assertWorker(page,oldCache,oldFiles);},
  async upgrade(page){
   const since=requests.length;
   const oldOrigin=await page.evaluate(()=>performance.timeOrigin);
   phase='candidate';
   // Allow the application's real controllerchange event to navigate away.
   await page.evaluate(()=>{
    setTimeout(()=>navigator.serviceWorker.getRegistration().then(registration=>registration.update()),0);
   });
   await page.waitForFunction(origin=>performance.timeOrigin!==origin,oldOrigin);
   await assertWorker(page,newCache,newFiles);
   const candidateRequests=requests.slice(since).filter(request=>request.phase==='candidate');
   assert.ok(candidateRequests.some(request=>request.pathname==='/sw.js'),'candidate worker came from the origin');
   for(const path of changed)
    assert.ok(candidateRequests.some(request=>request.pathname==='/'+path),'precache re-fetched '+path);
  },
  async assertOfflineCandidate(page){await assertWorker(page,newCache,newFiles);},
  async takeOffline(){
   // Chromium can still try to revalidate sw.js outside a page's offline
   // emulation. Cut the fixture origin as well so it can serve no bytes.
   phase='offline';
   await assert.rejects(fetch(base));
  },
  version:newMarker,
  close(){return new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));},
 };
}
