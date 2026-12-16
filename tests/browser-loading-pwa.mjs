import assert from 'node:assert/strict';
import {clickDisclosed} from './browser-disclosures.mjs';
import {waitForStartupRevealWindow,verifyStartupTiming} from './browser-startup-timing.mjs';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
// Deliberately unresolved module keeps document load pending; no web fonts are used.
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
const base=process.env.LOADING_BASE||'http://127.0.0.1:4173/';
const proxy=base.startsWith('https:')&&process.env.HTTPS_PROXY;
const engines=(process.env.LOADING_ENGINES||'chromium').split(',');
mkdirSync('artifacts/gates/loading-pwa',{recursive:true});
for(const engine of engines){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const axe=readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8');
 const contexts=[];const fresh=async options=>{const c=await browser.newContext({viewport:{width:320,height:740},serviceWorkers:'block',ignoreHTTPSErrors:Boolean(proxy),...options});contexts.push(c);await c.addInitScript({content:axe});return c.newPage();};
 const interactive=p=>p.waitForFunction(()=>document.getElementById('appStartup').hidden&&!document.querySelector('.layout').inert);
 const record=p=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('./src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 try{
  // A slow module graph must never expose a writable empty portfolio.
  const p=await fresh();let release,started;const waiting=new Promise(r=>started=r),hold=new Promise(r=>release=r);
  await p.route('**/src/app.js',async route=>{started();await hold;await route.continue();});
  await p.clock.install();await p.goto(base,{waitUntil:'commit'});await waiting;await waitForStartupRevealWindow(p);
  assert.ok(await p.locator('#appStartup').isVisible());assert.ok(await p.locator('.layout').evaluate(e=>e.inert));
  const orbit=p.locator('#appStartup .portfolio-loader-orbit');
  assert.match(await orbit.evaluate(e=>getComputedStyle(e).backgroundImage),/conic-gradient/);
  const innerStyle=(page,property)=>page.locator('#appStartup .portfolio-loader').evaluate((loader,key)=>getComputedStyle(loader,'::before')[key],property);
  assert.match(await innerStyle(p,'backgroundImage'),/conic-gradient/);
  assert.equal(await innerStyle(p,'animationDirection'),'reverse');
  assert.equal(await orbit.evaluate(e=>getComputedStyle(e).animationDirection),'normal');
  // A background task can reject while the entry module is still pending.
  await p.evaluate(()=>{ Promise.reject(new Error('Synthetic background task')); });
  assert.equal(await orbit.evaluate(e=>getComputedStyle(e).animationIterationCount),'infinite');
  const frames=[];for(let i=0;i<3;i++){frames.push(await p.locator('.portfolio-loader-orbit').evaluate(e=>getComputedStyle(e).transform));await p.waitForTimeout(160);}
  assert.equal(new Set(frames).size,3,'gradient ring visibly rotates across separate frames');
  for(const width of [320,360,390,430,768,1024,1440]){await p.setViewportSize({width,height:900});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-donut-${width}.png`});}
  await p.setViewportSize({width:320,height:740});await p.locator('html').evaluate(e=>e.style.fontSize='200%');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-donut-200pct.png`});await p.locator('html').evaluate(e=>e.style.fontSize='');
  assert.deepEqual(await p.evaluate(async()=>(await axe.run('#appStartup',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations),[]);
  await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-startup-320.png`});
  // Timer does not reject/cancel IndexedDB or start a second initialization.
  await p.clock.runFor(12500);
  assert.ok(await p.locator('#appStartupHelp').isVisible());assert.equal(await p.locator('#appStartup .portfolio-loader-orbit').first().evaluate(e=>getComputedStyle(e).animationName),'portfolio-loader-turn','delay is still loading');
  const delayedFrames=[];for(let i=0;i<3;i++){delayedFrames.push(await p.locator('.portfolio-loader-orbit').evaluate(e=>getComputedStyle(e).transform));await p.waitForTimeout(160);}
  assert.equal(new Set(delayedFrames).size,3,'large loader keeps moving after watchdog timeout');
  await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-delayed-320.png`});
  const install=p.locator('#installButtonMobile');
  assert.equal(await p.evaluate(()=>!window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true}))),true);
  release();await interactive(p);await p.locator('#mobileNav [data-page=more]').click();
  assert.equal(await install.isVisible(),true,'browser offer survives slow startup');
  const before=await record(p);await p.reload();await interactive(p);assert.deepEqual(await record(p),before);
  assert.equal(await p.title(),'FolioLab');
  assert.ok(await p.evaluate(async()=>{const {setLoading}=await import('./src/loading-ui.js');const a=document.createElement('p'),b=document.createElement('p');a.textContent='Kurse werden aktualisiert …';b.textContent='Wallet wird geprüft …';document.body.append(a,b);setLoading(a,true);setLoading(a,true);setLoading(b,true);const valid=a.querySelectorAll('.portfolio-loader').length===1&&a.getAttribute('role')==='status'&&a.querySelector('.portfolio-loader').outerHTML===b.querySelector('.portfolio-loader').outerHTML&&a.querySelector('.portfolio-loader').outerHTML===document.querySelector('#appStartup .portfolio-loader').outerHTML&&a.querySelectorAll('[id]').length===0;setLoading(a,false);const ended=!a.querySelector('.portfolio-loader')&&a.textContent==='Kurse werden aktualisiert …';a.remove();b.remove();return valid&&ended;}));
  await p.locator('#mobileNav [data-page="more"]').click();
  assert.ok(await install.isVisible(),'mobile icon remains available without a browser offer');
  await install.click();await p.getByRole('dialog',{name:'FolioLab installieren'}).waitFor();
  await p.locator('#installHelpDialog').getByRole('button',{name:'Schließen',exact:true}).click();
  assert.ok(await p.evaluate(()=>{window.__prompts=0;const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{window.__prompts++;};e.userChoice=Promise.resolve({outcome:'dismissed'});window.dispatchEvent(e);return e.defaultPrevented;}));
  assert.equal(await p.evaluate(()=>window.__prompts),0,'prompt must wait for a user tap');
  assert.ok(await install.evaluate(e=>{
   const box=e.getBoundingClientRect();
   return e.closest('#systemHeader')!==null&&box.width>=44&&box.height>=44;
  }));assert.equal(await install.getAttribute('aria-label'),'FolioLab als App installieren');
  await install.focus();await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-install-320.png`});
  await p.setViewportSize({width:1440,height:900});const desktopInstall=p.locator('#systemHeader #installButtonMobile');await desktopInstall.waitFor({state:'hidden'});await p.locator('#sidebarInstallHint').waitFor({state:'visible'});assert.equal(await p.locator('[data-install-action]:visible').count(),1,'desktop offers one installation action');await p.locator('#dismissInstallHint').click();await desktopInstall.waitFor();assert.ok(await desktopInstall.evaluate(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44;}));await desktopInstall.focus();await p.screenshot({path:`artifacts/gates/loading-pwa/${engine}-install-1440.png`});await p.setViewportSize({width:320,height:740});
  await install.click();assert.equal(await p.evaluate(()=>window.__prompts),1);assert.ok(await install.isVisible(),'mobile help remains available after dismissal');
  await p.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));assert.equal(await p.locator('[data-install-action]:visible').count(),1,'appinstalled leaves only the manual help entry');
  await p.evaluate(()=>{delete document.documentElement.dataset.appInstalled;window.dispatchEvent(new Event('visibilitychange'));});
  await p.evaluate(()=>{Object.defineProperty(navigator,'standalone',{value:true,configurable:true});const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{};e.userChoice=new Promise(()=>{});window.dispatchEvent(e);});assert.equal(await p.locator('[data-install-action]:visible').count(),1,'standalone leaves only the manual help entry');
  await p.evaluate(()=>{delete navigator.standalone;});
  assert.deepEqual(await record(p),before,'decorative loading and installation states preserve exact portfolio bytes/revision');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const manifest=await p.evaluate(async()=>await(await fetch('./manifest.webmanifest')).json());
  assert.equal(manifest.name,'FolioLab');assert.equal(manifest.short_name,'FolioLab');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.display,'fullscreen');assert.equal(manifest.id,undefined);
  for(const icon of manifest.icons.filter(i=>i.type==='image/png')){const dimensions=await p.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight];},icon.src);assert.equal(dimensions.join('x'),icon.sizes);}
  assert.deepEqual(manifest.related_applications,[{platform:'webapp',url:'./manifest.webmanifest'}]);
  const mobile=await fresh({userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/147.0.0.0 Mobile Safari/537.36'});
  await mobile.addInitScript(()=>{
   window.__related='absent';
   Object.defineProperty(navigator,'getInstalledRelatedApps',{value:async()=>{
    if(window.__related==='unknown')throw new Error('Status unavailable');
    return window.__related==='installed'?[{platform:'webapp',url:new URL('./manifest.webmanifest',location.href).href}]:[];
   }});
  });
  await mobile.goto(base);await interactive(mobile);
  await mobile.locator('#mobileNav [data-page=more]').click();
  const mobileIcon=mobile.locator('#installButtonMobile'),help=mobile.locator('#installHelpDialog');
  await mobileIcon.click();assert.ok(await help.isVisible());
  await help.getByRole('button',{name:'Schließen',exact:true}).click();
  assert.ok(await mobileIcon.evaluate(el=>el===document.activeElement));
  const reportState=async state=>mobile.evaluate(state=>{window.__related=state;document.dispatchEvent(new Event('visibilitychange'));},state);
  for(const state of ['installed','absent','unknown','absent']){
   await reportState(state);await mobileIcon.waitFor({state:'visible'});
  }
  await mobileIcon.click();await mobile.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  await help.waitFor({state:'visible'});await help.getByRole('button',{name:'Verstanden'}).click();assert.equal(await mobileIcon.isVisible(),true);
  // A real refresh followed by failed persistence ends visibly; exact stored data survives.
  const quota=await fresh();await quota.route('https://api.coingecko.com/**',r=>r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({bitcoin:{eur:123,last_updated_at:Math.floor(Date.now()/1000)}})}));await quota.goto(base);await interactive(quota);
  await quota.evaluate(async()=>{const {blankModel,createProvider,createAccount,createPosition}=await import('./src/model.js'),{PortfolioStorage}=await import('./src/browser-portfolio-storage.js');const m=blankModel();m.providers.push(createProvider({id:'loading-p',name:'Synthetic loading provider'}));m.accounts.push(createAccount({id:'loading-a',providerId:'loading-p',name:'Synthetic loading account',type:'exchange'},m));m.positions.push(createPosition({id:'loading-btc',providerId:'loading-p',accountId:'loading-a',kind:'crypto',coinId:'bitcoin',symbol:'BTC',name:'Synthetic Bitcoin',currency:'EUR',quantity:'1',price:'100'},m));m.settings.autoRefresh=false;const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();});
  await quota.reload();await interactive(quota);const stored=await record(quota);await quota.evaluate(async()=>{const {PortfolioStorage}=await import('./src/browser-portfolio-storage.js');PortfolioStorage.prototype.save=async()=>{throw new DOMException('Synthetic quota','QuotaExceededError');};});
  await quota.locator('#mobileNav [data-page="positions"]').click();await quota.locator('#refreshAll').click();await quota.waitForFunction(()=>!document.getElementById('refreshAll').disabled);assert.match(await quota.locator('#priceInfo').innerText(),/Aktualisierung fehlgeschlagen/);assert.equal(await quota.locator('#priceInfo .portfolio-loader').count(),0);assert.deepEqual(await record(quota),stored);
  // The watchdog is optional for completion: its own failed download cannot trap a ready app.
  const watchdog=await fresh();await watchdog.route('**/src/startup.js',r=>r.abort());await watchdog.goto(base);await interactive(watchdog);assert.ok(await watchdog.locator('#mobileNav [data-page=positions]').isEnabled());
  // Module download failure gives actionable feedback without unlocking controls.
  const failed=await fresh();await failed.route('**/src/app.js',r=>r.abort());await failed.goto(base);await failed.locator('#appStartupHelp').waitFor();assert.match(await failed.locator('#appStartupText').innerText(),/nicht vollständig/);assert.ok(await failed.locator('.layout').evaluate(e=>e.inert));assert.equal(await failed.locator('.portfolio-loader-orbit').first().evaluate(e=>getComputedStyle(e).animationName),'none','actual error stops motion');
  const reduced=await fresh({reducedMotion:'reduce'});await reduced.route('**/src/app.js',r=>r.fulfill({contentType:'text/javascript',body:'await new Promise(()=>{});'}));await reduced.goto(base,{waitUntil:'commit'});await reduced.locator('#appStartup').waitFor();assert.equal(await reduced.locator('.portfolio-loader-orbit').first().evaluate(e=>getComputedStyle(e).animationName),'none');
  for(const stopped of [failed,reduced])assert.equal(await innerStyle(stopped,'animationName'),'none');
  // Delay inside actual initialization, after all app modules loaded.
  const dbSlow=await fresh();
  await dbSlow.route('**/src/browser-portfolio-storage.js',async route=>{
   const response=await route.fetch(),source=await response.text();
   const initialize=/async initialize\([^)]*\)\s*\{/;
   assert.match(source,initialize,'The storage delay must target the actual initializer');
   const body=source.replace(initialize,'$&performance.mark("test-storage-delay");await new Promise(resolve=>setTimeout(resolve,1200));');
   await route.fulfill({response,body});
  });
  // Commit precedes body parsing while the pre-paint theme script is pending.
  let releaseTheme;
  const themeGate=new Promise(resolve=>{releaseTheme=resolve;});
  await dbSlow.route('**/src/device-theme.js',async route=>{await themeGate;await route.continue();});
  await dbSlow.goto(base,{waitUntil:'commit'});
  const reading=()=>document.getElementById('appStartupText')?.textContent.includes('Lokale Daten');
  try{
   assert.equal(await dbSlow.evaluate(reading),undefined,'The startup message cannot precede the blocking head script');
  }finally{releaseTheme();}
  await dbSlow.waitForFunction(reading);
  assert.ok(await dbSlow.locator('.layout').evaluate(e=>e.inert));await dbSlow.waitForTimeout(350);assert.ok(await dbSlow.locator('#appStartup').isVisible());await interactive(dbSlow);
  assert.ok(await dbSlow.evaluate(()=>performance.getEntriesByName('test-storage-delay').length>0),'The delayed initializer ran');
  // Failed storage uses existing read-only recovery, never a blank writable model.
  const storage=await fresh();await storage.addInitScript(()=>{localStorage.setItem('foliolab-open-storage-mode','idb-v1');});await storage.goto(base);await interactive(storage);assert.match(await storage.locator('#notice').innerText(),/nicht lesbar/);assert.ok(await storage.locator('#addWizard').isDisabled());
  const timed=await fresh();await timed.goto(base);await interactive(timed);const coldMs=await timed.evaluate(()=>performance.getEntriesByName('foliolab-interactive')[0].startTime);await timed.reload();await interactive(timed);const warmMs=await timed.evaluate(()=>performance.getEntriesByName('foliolab-interactive')[0].startTime);await timed.evaluate(()=>{setTimeout(()=>{const d=document.createElement('details');d.id='loadingLateDisclosure';const s=document.createElement('summary');s.textContent='Synthetic late action';const b=document.createElement('button');b.dataset.loadingLate='true';b.textContent='Synthetic action';b.onclick=()=>b.dataset.clicked='true';d.append(s,b);document.getElementById('onboarding').append(d);},100);});await clickDisclosed(timed.locator('[data-loading-late]'));assert.equal(await timed.locator('[data-loading-late]').getAttribute('data-clicked'),'true');await timed.locator('#loadingLateDisclosure').evaluate(e=>e.remove());
  const startupTiming=await verifyStartupTiming(browser,base);
  writeFileSync(`artifacts/gates/loading-pwa/${engine}.json`,JSON.stringify({engine,result:'PASS',coldMs,warmMs,startupTiming,checks:['watchdog download failure','refresh persistence failure/exact record','delayed IndexedDB initialization','inline loader deduplication','slow module graph','300ms visibility','timeout keeps three animation frames then late completion; actual error stops','read-only module error','storage failure recovery','reduced motion','320px/axe','record-preserving reload','manifest identity/PNG dimensions','shared More installation entry and conditional dismissible desktop hint','three distinct animation frames','320–1440px and 200% text','identical ID-free startup and inline ring'],androidHardware:false}));
  console.log(engine+' loading/PWA PASS');
 }finally{await Promise.all(contexts.map(c=>c.close()));await browser.close();}
}

