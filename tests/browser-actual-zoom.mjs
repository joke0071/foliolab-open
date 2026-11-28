// QA-only harness. Serve git archive of applicationCommit on loopback, never production.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {ready,seed,nav} from '../docs/ui-copilot-2026-11-03/capture.mjs';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const applicationCommit='ae8b7517f71c51ae71687fb802832e587012fec0';
const base=new URL(process.env.UI_BASE||'http://127.0.0.1:4175/');
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname),'UI_BASE must be an HTTP loopback origin');
assert.ok(base.pathname==='/'&&!base.username&&!base.password&&!base.search&&!base.hash,'UI_BASE must be the credential-free loopback root');
if(process.env.EXPECTED_APPLICATION_COMMIT)assert.equal(process.env.EXPECTED_APPLICATION_COMMIT,applicationCommit);
const out='artifacts/gates/actual-zoom';mkdirSync(out,{recursive:true});
const scratch=mkdtempSync(join(tmpdir(),'foliolab-actual-zoom-'));
const extension=join(scratch,'extension');mkdirSync(extension);
writeFileSync(join(extension,'manifest.json'),JSON.stringify({manifest_version:3,name:'Disposable FolioLab zoom qualification',version:'1.0',permissions:['tabs'],background:{service_worker:'background.js'}}));
writeFileSync(join(extension,'background.js'),'chrome.runtime.onInstalled.addListener(()=>{});\n');
const report={startedUTC:new Date().toISOString(),applicationCommit,harnessCommit:process.env.GITHUB_SHA||null,scope:'Synthetic local Chromium browser zoom; not production, native Android or Safari',method:'Official chrome.tabs.setZoom/getZoom; no CSS font-size/zoom, device-scale or CDP page-scale overrides',widthMeaning:'Actual CSS innerWidth at zoom 2; render viewport configured at twice that width',sources:['https://playwright.dev/docs/chrome-extensions','https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoom','https://developer.chrome.com/docs/extensions/reference/api/tabs#method-getZoom'],phase:'launch',emptyBookingRows:[],rows:[],errors:[],actualBrowserZoomObserved:false,canonicalRecordUnchanged:false,passed:false};
let context,page,syntheticLoaded=false;
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const metrics=()=>page.evaluate(()=>({innerWidth,innerHeight,outerWidth,outerHeight,devicePixelRatio,visualViewportScale:visualViewport.scale,scrollWidth:document.documentElement.scrollWidth,rootZoom:getComputedStyle(document.documentElement).zoom}));
const record=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return JSON.stringify(await readPortfolioRecord(db));}finally{db.close();}});
const hash=value=>createHash('sha256').update(value).digest('hex');
try{
 context=await chromium.launchPersistentContext(join(scratch,'profile'),{channel:'chromium',headless:true,args:['--no-sandbox','--disable-extensions-except='+extension,'--load-extension='+extension],viewport:{width:1440,height:900}});
 context.setDefaultTimeout(15000);
 let worker=context.serviceWorkers().find(w=>w.url().startsWith('chrome-extension://'));
 if(!worker)worker=await context.waitForEvent('serviceworker',{predicate:w=>w.url().startsWith('chrome-extension://'),timeout:15000});
 report.phase='first-run application';page=await context.newPage();page.on('pageerror',error=>report.errors.push(error.message));
 // Only an untouched disposable app, then synthetic fixture data; no credentials or remote writes.
 // Block all external transports to keep this isolated synthetic qualification.
 await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
 await page.goto(base.href);await ready(page);syntheticLoaded=true;
 report.browserVersion=context.browser()?.version()||await page.evaluate(()=>navigator.userAgent);
 const tabId=await worker.evaluate(async origin=>{const tabs=await chrome.tabs.query({});const tab=tabs.find(t=>t.url?.startsWith(origin+'/'));if(!tab)throw Error('Synthetic application tab not found');return tab.id;},base.origin);
 const zoom=async factor=>worker.evaluate(async({tabId,factor})=>{await chrome.tabs.setZoom(tabId,factor);return chrome.tabs.getZoom(tabId);},{tabId,factor});
 const zoomReadback=()=>worker.evaluate(id=>chrome.tabs.getZoom(id),tabId);
 report.phase='zoom capability';assert.equal(await zoom(1),1);report.capabilityBefore=await metrics();
 assert.equal(await zoom(2),2);await page.waitForFunction(()=>innerWidth===720&&devicePixelRatio===2);report.capabilityAfter=await metrics();
 assert.equal(report.capabilityAfter.visualViewportScale,1);assert.equal(report.capabilityAfter.rootZoom,'1');report.actualBrowserZoomObserved=true;
 // Qualify the untouched first-run state before importing the synthetic model.
 // Page-level overflow alone misses labels painted outside compact buttons.
 report.phase='empty booking actions';
 const emptyBefore=await record();report.emptyRecordSHA256=hash(emptyBefore);report.emptyRevision=JSON.parse(emptyBefore)?.revision??null;
 for(const width of [320,390,768,1440]){
  await zoom(1);await page.setViewportSize({width:2*width,height:1800});await zoom(2);await page.waitForFunction(w=>innerWidth===w,width);
  await nav(page,'bookings');await frame();
  const m=await metrics(),getZoom=await zoomReadback();
  const empty=await page.evaluate(()=>{
   const panel=document.getElementById('bookingPanel');
   const rect=r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height});
   const buttons=[...panel.querySelectorAll('.panel-actions .responsive-action')].map(button=>{
    const label=button.querySelector('.action-label'),range=document.createRange();range.selectNodeContents(label);
    return {id:button.id,button:rect(button.getBoundingClientRect()),label:rect(label.getBoundingClientRect()),labelText:label.textContent.trim(),labelVisible:getComputedStyle(label).display!=='none'&&getComputedStyle(label).visibility!=='hidden',textBounds:[...range.getClientRects()].map(rect)};
   });
   return {emptyLedger:panel.classList.contains('empty-ledger'),bookingCount:document.querySelectorAll('#bookingList [data-booking-id]').length,buttons};
  });
  const row={...m,getZoom,requestedCSSWidth:width,configuredRenderWidth:2*width,...empty};report.emptyBookingRows.push(row);
  assert.equal(getZoom,2);assert.equal(m.innerWidth,width);assert.equal(m.devicePixelRatio,2);assert.equal(m.visualViewportScale,1);assert.equal(m.rootZoom,'1');assert.ok(m.scrollWidth<=width+1,'Empty booking page overflow');
  assert.equal(empty.emptyLedger,true);assert.equal(empty.bookingCount,0);assert.deepEqual(empty.buttons.map(button=>button.id),['openCSVImport','addBooking']);assert.deepEqual(empty.buttons.map(button=>button.labelText),['CSV-Import','Buchung']);
  for(const target of empty.buttons){
   const b=target.button;
   assert.ok(b.width>=44&&b.height>=44,'Empty booking action below 44px: '+JSON.stringify(target));
   assert.ok(b.left>=-1&&b.right<=width+1,'Empty booking action outside viewport');
   assert.ok(target.labelVisible&&target.textBounds.length>0,'Both empty booking labels must remain visible');
   assert.ok([target.label,...target.textBounds].every(r=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1),'Empty booking label exceeds its own button: '+JSON.stringify(target));
  }
  const [a,b]=empty.buttons.map(target=>target.button);
  assert.ok(a.right<=b.left+.1||b.right<=a.left+.1||a.bottom<=b.top+.1||b.bottom<=a.top+.1,'Empty booking actions overlap');
  assert.equal(await record(),emptyBefore,'Empty-state navigation/zoom must preserve the exact canonical record');
  await page.screenshot({path:join(out,`${width}-empty-bookings-zoom200.png`)});row.passed=true;
 }
 report.emptyCanonicalRecordUnchanged=true;
 report.phase='synthetic fixture';await zoom(1);await seed(page);await page.reload();await ready(page);
 const before=await record();report.initialRecordSHA256=hash(before);report.initialRevision=JSON.parse(before).revision;
 report.phase='20 views';
 for(const width of [320,390,768,1440]){
  await zoom(1);await page.setViewportSize({width:2*width,height:1800});await zoom(2);await page.waitForFunction(w=>innerWidth===w,width);
  for(const tab of ['dashboard','history','positions','bookings','more']){
   await nav(page,tab);await frame();
   const m=await metrics(),getZoom=await zoomReadback();
   const row={...m,getZoom,tab,requestedCSSWidth:width,configuredRenderWidth:2*width,overflow:m.scrollWidth>width+1};report.rows.push(row);
   assert.equal(getZoom,2);assert.equal(m.innerWidth,width);assert.equal(m.devicePixelRatio,2);assert.equal(m.visualViewportScale,1);assert.equal(m.rootZoom,'1');assert.equal(row.overflow,false,'Page overflow: '+JSON.stringify(row));
   if(width<=720){
    await page.evaluate(()=>scrollTo(0,700));await frame();row.scrollY=await page.evaluate(()=>scrollY);row.navAfterScroll=await page.locator('#mobileNav').boundingBox();
    assert.ok(row.navAfterScroll&&row.navAfterScroll.y>=-1&&row.navAfterScroll.y+row.navAfterScroll.height<=m.innerHeight+1,'Main navigation remains in the viewport');
    await page.evaluate(()=>scrollTo(0,0));
   }
   if(tab==='dashboard'){
    const total=await page.locator('#totalValue').innerText();
    if(width<=720){await page.locator('[data-dashboard-gain-unit=percent]:visible').click();assert.equal(await page.locator('#totalValue').innerText(),total);await page.locator('[data-dashboard-gain-unit=eur]:visible').click();}
   }
   if(tab==='history'){
    const total=await page.locator('#historyValueAmount').innerText();await page.locator('[data-history-unit=percent]:visible').click();assert.equal(await page.locator('#historyValueAmount').innerText(),total);await page.locator('[data-history-unit=eur]:visible').click();
   }
   if(tab==='bookings')await page.locator('#summaryMonth').selectOption('');
   assert.equal(await zoomReadback(),2);assert.equal(await record(),before,'Navigation and presentation changes must preserve the exact canonical record');
   await page.screenshot({path:join(out,`${width}-${tab}-zoom200.png`)});row.passed=true;
  }
 }
 report.phase='desktop reflow';await zoom(1);await page.setViewportSize({width:1440,height:900});await nav(page,'history');const beforeReflow=await metrics();assert.equal(beforeReflow.innerWidth,1440);
 await zoom(2);await page.waitForFunction(()=>innerWidth===720);const afterReflow=await metrics();assert.equal(await zoomReadback(),2);assert.equal(afterReflow.devicePixelRatio,2);assert.equal(afterReflow.visualViewportScale,1);assert.equal(afterReflow.rootZoom,'1');assert.ok(afterReflow.scrollWidth<=721);
 report.desktopReflow1440to720={before:beforeReflow,after:afterReflow,getZoom:await zoomReadback()};await page.screenshot({path:join(out,'desktop1440-to720-zoom200.png')});
 await zoom(1);const after=await record();assert.equal(after,before);report.finalRecordSHA256=hash(after);report.finalRevision=JSON.parse(after).revision;report.canonicalRecordUnchanged=true;
 assert.deepEqual(report.errors,[],'Application page errors');assert.equal(report.emptyBookingRows.filter(row=>row.passed).length,4);assert.equal(report.rows.filter(row=>row.passed).length,20);report.phase='complete';report.passed=true;
}catch(error){
 report.failure=error.stack||String(error);
 if(page){try{report.failureMetrics=await metrics();if(syntheticLoaded)await page.screenshot({path:join(out,'failure-synthetic.png')});}catch{/* Browser may have failed before an app page exists. */}}
}finally{
 if(context){try{await context.close();}catch(error){report.cleanupError=String(error);report.passed=false;}}
 try{rmSync(scratch,{recursive:true,force:true});}catch(error){report.cleanupError=String(error);report.passed=false;}report.finishedUTC=new Date().toISOString();writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
if(!report.passed)process.exitCode=1;
