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
