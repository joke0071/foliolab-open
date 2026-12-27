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
export async function navigateOffline(page,url){
 const context=page.context();
 await context.setOffline(false);
 try{
  if(url===undefined)await page.reload();
  else await page.goto(url);
 }finally{
  await context.setOffline(true);
 }
 assert.equal(await page.evaluate(()=>navigator.onLine),false);
}
