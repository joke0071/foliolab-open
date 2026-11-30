import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const widths=[320,390,430,1024,1440];
const engines={chromium,firefox,webkit};
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true});
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const visible=selector=>page.locator(selector).waitFor({state:'visible'});
  const hidden=selector=>page.locator(selector).waitFor({state:'hidden'});
  const go=async tab=>{
   await page.locator('#mobileNav [data-page='+tab+']:visible,#sidebarNav [data-page='+tab+']:visible').click();
   await visible('#'+tab+'Page');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),tab+' overflows');
  };
  const chooser=async selector=>{
   const event=page.waitForEvent('filechooser');
   await page.locator(selector).click();
   return (await event).element();
  };
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#appStartup').hidden);
  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await go('dashboard');
   assert.match(await page.locator('#totalValue').textContent(),/0,00\s*€|€\s*0,00/);
   for(const action of ['start-wizard','start-csv-import','start-import'])await visible('#onboarding [data-action='+action+']');
   await hidden('.dashboard-history [data-go="history"]');
   await hidden('.dashboard-providers [data-go="positions"]');
   const note=page.locator('#providerOverview > .provider-empty-note');
   assert.match(await note.textContent(),/sobald du eine Anlage erfasst oder Daten importierst/);
   assert.equal(await note.evaluate(element=>getComputedStyle(element).borderTopWidth),'0px');
   assert.equal(await page.locator('#providerOverview > .empty').count(),0);

   await go('history');
   await visible('#historyChart .portfolio-start-card [data-action=start-wizard]');
   await visible('#historyChart .portfolio-start-card [data-action=start-csv-import]');
   assert.match(await page.locator('#historyChart').innerText(),/Anlagen, Buchungen und importierten CSV-Historien/);

   await go('positions');
   await visible('#positionList .portfolio-start-card .btn.tonal[data-action=start-import]');

   await go('bookings');
   await visible('#bookingList .portfolio-start-card');
   await visible('#openCSVImport');

   await go('more');
   await visible('#installButtonMobile');
   await hidden('#systemEmptyLabel');
   await hidden('#headBackup');
   assert.equal(await page.locator('#systemAccountCount').innerText(),'0 Anbieter · 0 Konten');
   assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),'neutral');
   assert.deepEqual(await page.locator('#systemBackupStrip a').evaluateAll(nodes=>nodes.map(node=>node.dataset.state)),['idle','idle','idle']);
   assert.equal(await page.locator('#systemBackupStrip [data-summary-icon="shield-alert"]').isVisible(),false);
   assert.ok(await page.locator('#addProvider').evaluate(element=>element.matches('.btn.tonal')));
   assert.ok(await page.locator('#addAccount').evaluate(element=>element.matches('.btn.outline')));
   const fullscreenSupported=await page.evaluate(()=>document.fullscreenEnabled&&
    typeof document.documentElement.requestFullscreen==='function'&&typeof document.exitFullscreen==='function');
   const button=page.locator('.system-heading #toggleFullscreen');
   assert.equal(await button.isVisible(),fullscreenSupported);
   if(fullscreenSupported){
    const size=await button.boundingBox();
    assert.deepEqual([size.width,size.height],[28,28]);
    assert.equal(await button.getAttribute('aria-label'),'Vollbild umschalten');
    assert.equal((await button.textContent()).trim(),'');
   }
   assert.ok(await page.locator('.system-heading').evaluate(element=>{
    const line=element.getBoundingClientRect();
    return [...element.querySelectorAll('h2, a, button, #systemEmptyLabel')]
     .filter(node=>node.getClientRects().length)
     .every(node=>{const rect=node.getBoundingClientRect();return rect.left>=line.left&&rect.right<=line.right+1&&Math.abs((rect.top+rect.bottom-line.top-line.bottom)/2)<2;});
   }),engine+' width '+width+' More header fits one line');
  }
  for(const [tab,selector] of [['dashboard','#onboarding'],['history','#historyChart']]){
   await go(tab);
   const input=await chooser(selector+' [data-action=start-csv-import]');
   assert.equal(await input.getAttribute('id'),'csvFile');
   await page.locator('#cancelDialog').click();
  }
  for(const [tab,selector] of [['dashboard','#onboarding'],['positions','#positionList']]){
   await go(tab);
   const input=await chooser(selector+' [data-action=start-import]');
   assert.equal(await input.getAttribute('id'),'backupFile');
  }
  await context.close();
  const installed=await browser.newContext({viewport:{width:320,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  await installed.addInitScript(()=>{
   const original=window.matchMedia.bind(window);
   window.matchMedia=query=>original(query==='(display-mode: standalone)'?'(min-width: 0px)':query);
  });
  const installedPage=await installed.newPage();
  await installedPage.goto(new URL('?page=more',base).href);
  await installedPage.locator('#systemEmptyLabel').waitFor({state:'visible'});
  assert.equal(await installedPage.locator('#systemEmptyLabel').innerText(),'Keine Daten');
  assert.ok(await installedPage.locator('#headBackup').isHidden());
  assert.ok(await installedPage.locator('#installButtonMobile').isHidden());
  await installed.close();
  console.log(engine+': MD3 empty states · 5 tabs × 5 widths · visible actions, file pickers, neutral storage and fullscreen icon PASS');
 }finally{await browser.close();}
}
