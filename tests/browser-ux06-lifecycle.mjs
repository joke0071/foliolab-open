import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {base,charts,cleanupEntries,localEntry,markers,model,monitor} from './ux06-start-fixture.mjs';

const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE,
 ignoreDefaultArgs:['--disable-back-forward-cache']});
try{
 for(const width of [390,1440]){
  const mobile=width===390,errors=[];
  const context=await browser.newContext({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const page=await context.newPage(),cdp=await context.newCDPSession(page);
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));

  await context.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base)||url.startsWith(base+'api/')){errors.push('unexpected request');return route.abort();}
   return route.continue();
  });
  const total=page.locator('#totalValue'),button=page.locator('#previewToggle');
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  await page.goto(base);await ready();
  await page.evaluate(async fixture=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(fixture);}finally{store.close();}
  },model);
  await page.addInitScript(monitor,{pattern:markers.source,charts});
  await page.reload();await ready();
  const original=await record(),normal=await total.innerText();
  assert.match(normal,markers);assert.equal(await button.count(),0);
  // Positive control. An unmodified first render must trip both detectors.
  await page.waitForFunction(()=>audit.leaks.includes('frame')&&audit.leaks.includes('mutation'));
  assert.match(JSON.stringify((await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored)),markers);
  console.log(width,'normal',normal,'revision',original.revision,'control detected');
  const check=async stage=>{
   await page.getByRole('button',{name:'Aufdecken',exact:true}).waitFor();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const audit=await page.evaluate(()=>window.audit);
   console.log(width,stage,'frames',audit.frames,'writes',audit.writes,'leaks',audit.leaks.slice(0,4),audit.events.map(([t])=>t).join('→'));
   assert.equal(audit.ready,1);
   assert.ok(audit.neutral&&audit.locked&&audit.frames>0);
   assert.deepEqual(audit.leaks,[]);assert.deepEqual(audit.writes,[]);
   assert.equal(await button.evaluate(b=>b===document.activeElement),true);
   const tree=(await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
   assert.doesNotMatch(JSON.stringify(tree),markers);
   assert.ok(tree.some(n=>n.role.value==='button'&&n.name.value==='Aufdecken'));
   assert.doesNotMatch(await page.content(),markers);
   assert.doesNotMatch(await page.locator('body').innerText(),markers);
   assert.doesNotMatch(await page.locator('input,textarea,select').evaluateAll(inputs=>inputs.map(i=>i.value).join(' ')),markers);
   assert.equal(await page.locator(charts).count(),0);
   assert.deepEqual(await record(),original);assert.deepEqual(errors,[]);
  };
  const unlock=async key=>{
   await page.keyboard.press(key);await ready();
   await page.locator('#miniChart [data-chart-points]').waitFor();
   assert.equal(await total.innerText(),normal);assert.deepEqual(await record(),original);
  };
  const url=localEntry(true);
  await page.goto(localEntry(false));await ready();
  assert.equal(await button.count(),0);assert.equal(await total.innerText(),normal);
  assert.equal(await page.evaluate(()=>audit.ready),1);
  await page.goto(url+'?page=positions');
  await check('direct positions');
  await page.keyboard.press('Enter');await page.locator('#positionsPage.active').waitFor();
  assert.match(await page.locator('#positionList').innerText(),markers);
  assert.deepEqual(await record(),original);
  for(const [label,path] of [['missing',localEntry()],['invalid',localEntry('false')],['enabled',url]]){
   await page.goto(path);await check(label);
  }
  const nav=key=>page.locator((mobile?'#mobileNav':'#sidebarNav')+' [data-page="'+key+'"]');
  for(const key of ['positions','history','bookings','more','dashboard']){
   await nav(key).click();
   assert.equal(await nav(key).getAttribute('aria-current'),'page');
   await page.locator('[data-masked-panel]:not([hidden]) h2').waitFor();
   assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-masked-panel] h2')));
   await button.focus();await check(key);
  }
  // Hold a real exclusive transaction using reads alone. Both new tabs must
  // wait for storage while the already initialized neutral tab remains usable.
  await page.evaluate(async()=>{
   const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
   let hold=true;
   window.releaseRead=()=>{hold=false;};
   tx.oncomplete=()=>db.close();
   await new Promise(resolve=>{
    function poll(){store.get('ux06-empty').onsuccess=()=>{resolve();if(hold)poll();};}
    poll();
   });
  });
  const delayed=[];
  try{
   for(const path of [base,url]){
    const tab=await context.newPage();delayed.push(tab);
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.addInitScript(monitor,{pattern:markers.source,charts});
    await tab.goto(path,{waitUntil:'commit'});
   }
   await Promise.all(delayed.map(tab=>tab.locator('#appStartup.startup-delayed').waitFor({timeout:19000})));
   for(const tab of delayed){
    assert.match(await tab.locator('#appStartupText').innerText(),/lokale Speicher ist noch nicht bereit/);
    assert.equal(await tab.evaluate(()=>audit.ready),0);
    assert.equal(await tab.locator('#previewToggle').count(),0);
    assert.deepEqual(await tab.evaluate(()=>audit.leaks),[]);
   }
   const elapsed=await page.evaluate(()=>Math.floor(performance.now()-audit.at));
   console.log(width,'neutral milliseconds',elapsed,'blocked tabs',delayed.length);
   assert.ok(elapsed>12000);
   assert.equal(await page.locator('#appStartup.startup-delayed,#appStartup.startup-failed').count(),0);
   assert.equal(await page.locator('#appStartupHelp').isVisible(),false);
  }finally{await page.evaluate(()=>releaseRead());}
  for(const tab of delayed){
   await tab.waitForFunction(()=>audit.ready===1);
   await tab.locator('#appStartup[hidden]').waitFor({state:'attached'});
   assert.deepEqual(await tab.evaluate(()=>audit.writes),[]);
  }
  assert.equal(await delayed[0].locator('#totalValue').innerText(),normal);
  assert.equal(await delayed[1].locator('[data-masked-panel]:visible').count(),1);
  assert.deepEqual(await delayed[1].evaluate(()=>audit.leaks),[]);
  for(const tab of delayed)await tab.close();
  await page.bringToFront();await button.focus();
  await check('ready >12s, only blocked starts warned');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(()=>!document.activeElement.closest('.page,dialog')));
  await button.focus();
  await page.keyboard.press('Shift+Tab');
  await button.focus();await page.keyboard.press('Escape');
  await button.evaluate(b=>b.click());
  await check('no implicit reveal');
  await unlock('Enter');
  await page.locator('#miniChart [data-chart-points]').focus();
  await page.locator('#miniChart .chart-tooltip').waitFor();
  await page.reload();await check('reload');
  await unlock('Space');
  await button.focus();await page.keyboard.press('Enter');await check('manual');
  await unlock('Space');
  await page.locator('#miniChart [data-chart-points]').focus();
  await page.locator('#miniChart .chart-tooltip').waitFor();
  await page.goto(base+'README.md');
  await page.goBack({waitUntil:'commit'});
  await check('back');
  const log=await page.evaluate(()=>audit.events);
  for(const type of ['pagehide','pageshow'])assert.ok(log.some(([t,,persisted,trusted,masked])=>t===type&&persisted&&trusted&&masked));
  for(const state of ['hidden','visible'])assert.ok(log.some(([t,s,,trusted,masked])=>t==='visibilitychange'&&s===state&&trusted&&masked));
  await unlock('Enter');
  await page.goForward({waitUntil:'commit'});
  await page.goBack({waitUntil:'commit'});
  await check('forward/back');
  assert.equal(await page.evaluate(()=>audit.events.filter(([t,,p])=>t==='pageshow'&&p).length),2);
  await unlock('Space');
  assert.deepEqual(await page.evaluate(()=>audit.writes),[]);assert.deepEqual(errors,[]);
  // Same-document Back and Forward must not dismiss the protection dialog.
  const positions=page.locator((mobile?'#mobileNav':'#sidebarNav')+' [data-page=positions]');
  await positions.click();
  if(mobile)await button.tap();else await button.click();
  await page.goBack({waitUntil:'commit'});await check('history back');
  assert.equal(page.url(),url);
  await page.goForward({waitUntil:'commit'});await check('history forward');
  assert.equal(page.url(),url+'?page=positions');
  await page.keyboard.press('Enter');
  await page.locator('#positionsPage.active').waitFor();
  assert.deepEqual(await record(),original);assert.deepEqual(errors,[]);
  assert.deepEqual(await page.evaluate(()=>audit.writes),[]);
  await context.close();
  await background(browser,width,url);
 }
}finally{await browser.close();cleanupEntries();}

// Playwright forces ordinary pages to stay visible. Use a separate Chromium
// context without focus emulation to test real background tabs independently
// of pagehide, including a native freeze/resume cycle.
async function background(browser,width,url){
 const root=await browser.newBrowserCDPSession();
 const {browserContextId}=await root.send('Target.createBrowserContext',{disposeOnDetach:true});
 const open=()=>root.send('Target.createTarget',{browserContextId,url:'about:blank'});
 const {targetId}=await open(),other=await open();
 const {sessionId}=await root.send('Target.attachToTarget',{targetId});
 const waiting=new Map(),errors=[];
 let seq=0;
 const send=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++seq;
  waiting.set(id,msg=>msg.error?reject(Error(msg.error.message)):resolve(msg.result));
  root.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({method,params,id})}).catch(reject);
 });
 root.on('Target.receivedMessageFromTarget',e=>{
  if(e.sessionId!==sessionId)return;
  const msg=JSON.parse(e.message);
  if(msg.id){waiting.get(msg.id)(msg);waiting.delete(msg.id);return;}
  if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text);
  if(msg.method!=='Fetch.requestPaused')return;
  const {requestId,request:{url}}=msg.params;
  if(!url.startsWith(base)||url.startsWith(base+'api/')){
   errors.push('unexpected request');return send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
  }
  return send('Fetch.continueRequest',{requestId});
 });
 const evaluate=async expression=>{
  const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  assert.equal(exceptionDetails,undefined,exceptionDetails?.exception?.description);
  return result.value;
 };
 const wait=async expression=>{
  const end=Date.now()+5000;
  while(!await evaluate(expression)){
   assert.ok(Date.now()<end,expression);await new Promise(resolve=>setTimeout(resolve,25));
  }
 };
 const enter=async()=>{
  for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',text:type==='keyDown'?'\r':'',windowsVirtualKeyCode:13});
  await wait("document.getElementById('totalValue')?.innerText.includes('97.777,35')");
 };
 try{
  await root.send('Target.activateTarget',{targetId});
  await send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:900,mobile:width===390,deviceScaleFactor:1});
  await send('Page.enable');await send('Runtime.enable');await send('Fetch.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:
   "if(navigator.serviceWorker)navigator.serviceWorker.register=()=>new Promise(()=>{});"+
   '('+monitor+')('+JSON.stringify({pattern:markers.source,charts})+');'});
  await send('Page.navigate',{url});
  await wait("!!document.querySelector('#previewToggle')");
  // Seed only the isolated fixture, then cold-load the same protected module.
  await evaluate(`(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();try{await store.initialize();await store.save(${JSON.stringify(model)});}finally{store.close();}})()`);
  await evaluate('window.oldDocument=true');
  await send('Page.reload');
  await wait("!window.oldDocument&&document.activeElement?.id==='previewToggle'");
  const record=()=>evaluate(`(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}})()`);
  const original=await record();
  await enter();
  for(const freeze of [false,true]){
   await root.send('Target.activateTarget',{targetId:other.targetId});
   await wait("document.hidden&&!!document.querySelector('dialog[open] #previewToggle')");
   const hiddenTree=await send('Accessibility.getFullAXTree');
   assert.doesNotMatch(JSON.stringify(hiddenTree.nodes.filter(n=>!n.ignored)),markers);
   if(freeze){
    await send('Page.setWebLifecycleState',{state:'frozen'});
    await send('Page.setWebLifecycleState',{state:'active'});
   }
   await root.send('Target.activateTarget',{targetId});
   await wait("!document.hidden&&document.activeElement?.id==='previewToggle'");
   const audit=await evaluate('window.audit');
   assert.deepEqual(audit.events.map(([t])=>t),freeze?['visibilitychange','freeze','resume','visibilitychange']:['visibilitychange','visibilitychange']);
   assert.equal(audit.events[0][1],'hidden');assert.equal(audit.events.at(-1)[1],'visible');
   assert.ok(audit.events.every(([,,,trusted,locked])=>trusted&&locked));
   assert.deepEqual(audit.writes,[]);assert.deepEqual(audit.leaks,[]);assert.deepEqual(errors,[]);
   assert.doesNotMatch(JSON.stringify((await send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored)),markers);
   console.log(width,'background',audit.events.map(([type,state])=>type+' '+state).join(' → '));
   await evaluate('audit.events.length=0');
   await enter();assert.deepEqual(await record(),original);
   assert.deepEqual(await evaluate('audit.writes'),[]);assert.deepEqual(errors,[]);
  }
 }finally{await root.detach();}
}
