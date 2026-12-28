import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

// Use the checkout job's pinned browser. SETUP_BINARY is only a local Chromium override.
export async function launchScreenshotBrowser(){
 const engine=process.env.SETUP_ENGINE??'chromium';
 const browsers={chromium,firefox,webkit};
 if(!Object.hasOwn(browsers,engine))throw Error('Unknown SETUP_ENGINE: '+engine);
 console.log('Screenshot wizard · '+engine);
 return browsers[engine].launch(engine==='chromium'?{
  executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
 }:{});
}

// Install the deny-by-default route first. Firefox blocks even fulfilled
// document navigations in offline mode. Keep the route in force across reloads.
export async function navigateOffline(page,url,fixture='wizard'){
 const context=page.context();
 await context.setOffline(false);
 try{
  if(url===undefined)await page.reload();
  else await page.goto(url);
  // These routed documents have no service worker. Warm their module map,
  // not the PWA cache. Firefox blocks new module requests once offline.
  await page.evaluate(async fixture=>{
   if(fixture==='transport'){
    await Promise.all([import('/src/screenshot-preview/transport.js'),import('/src/model.js'),
     import('/src/setup-holdings.js'),import('/src/screenshot-preview/contract.js')]);
    return;
   }
   if(fixture==='seed'){await import('/src/browser-portfolio-storage.js');return;}
   // app.js already imports both storage modules. Only the synthetic web
   // service needs the extra fixture dependency outside the shipped cache.
   await import('/src/screenshot-preview/adapter.js');
   if(fixture==='web')await import('/offline/screenshot-web.js');
   // Fetch without evaluating service.js or installing its simulated onLine.
   await new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    if(!link.relList.supports('modulepreload'))throw Error('modulepreload unavailable');
    link.rel='modulepreload';
    link.href='/src/screenshot-preview/service.js';
    link.onload=()=>resolve();
    link.onerror=()=>reject(Error('Failed to preload screenshot service'));
    document.head.append(link);
   });
  },fixture);
 }finally{
  await context.setOffline(true);
 }
 assert.equal(await page.evaluate(()=>Object.hasOwn(navigator,'onLine')),false);
 assert.equal(await page.evaluate(()=>navigator.onLine),false);
}

// The CSV module worker has its own module map. Keep the restrictive routes
// installed, with the checkout server as the origin for worker subimports.
export const csvOrigin='http://127.0.0.1:4173';
export async function selectLocalCSV(page,chooser,file){
 assert.equal(new URL(page.url()).origin,csvOrigin);
 assert.equal(await page.evaluate(()=>navigator.onLine),false);
 const context=page.context();
 // WebKit can expose File.arrayBuffer() as a browser-local blob read.
 // Permit one read for this chooser only. HTTP paths still hit the original guard.
 const prefix='blob:'+csvOrigin+'/';
 const csvBlob=url=>url.href.startsWith(prefix)&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(url.href.slice(prefix.length));
 const read=(route,request)=>request.method()==='GET'&&request.postDataBuffer()===null&&
  !request.isNavigationRequest()&&request.frame()===page.mainFrame()?route.continue():route.fallback();
 await context.route(csvBlob,read,{times:1});
 try{
  await context.setOffline(false);
  await chooser.setFiles(file);
  await page.locator('[data-csv-summary]').waitFor();
 }finally{
  try{await context.setOffline(true);}finally{await context.unroute(csvBlob,read);}
 }
 assert.equal(await page.evaluate(()=>navigator.onLine),false);
}
