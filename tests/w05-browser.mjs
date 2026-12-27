import {chromium,firefox,webkit} from 'playwright';

export async function launchWalletBrowser(executablePath=process.env.CHROMIUM_PATH){
 const engine=process.env.W05_ENGINE||'chromium';
 const type={chromium,firefox,webkit}[engine];
 if(!type?.launch)throw Error('Unknown W05 engine: '+engine);
 const browser=await type.launch(type===chromium?{
  executablePath,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
 }:{});
 console.log('W05',engine,browser.version());
 return browser;
}
