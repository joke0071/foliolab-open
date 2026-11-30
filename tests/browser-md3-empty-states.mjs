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
  const assertQuickActions=async firstLabel=>{
   const grid=page.locator('#onboarding > .toolbar-buttons');
   const buttons=grid.getByRole('button');
   assert.deepEqual(await buttons.allTextContents(),[firstLabel,'CSV importieren','Backup importieren','Drive verbinden']);
   assert.equal(await grid.evaluate(el=>getComputedStyle(el).gap),'10px');
   const boxes=await buttons.evaluateAll(nodes=>nodes.map(node=>{
    const box=node.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(node);
    const lines=[...range.getClientRects()];
    return {x:box.x,y:box.y,w:box.width,h:box.height,fits:lines.length===1&&lines[0].left>=box.left&&lines[0].right<=box.right};
   }));
   const [first,second,third,fourth]=boxes;
   assert.ok(boxes.every(box=>box.fits&&box.h>=44&&Math.abs(box.w-first.w)<1),JSON.stringify(boxes));
   assert.equal(first.x,third.x);
   assert.equal(second.x,fourth.x);
   assert.equal(first.y,second.y);
   assert.equal(third.y,fourth.y);
   assert.ok(Math.abs(second.x-first.x-first.w-10)<1&&Math.abs(third.y-first.y-first.h-10)<1);
  };
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#appStartup').hidden);
  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await go('dashboard');
   assert.match(await page.locator('#totalValue').textContent(),/0,00\s*€|€\s*0,00/);
   await assertQuickActions('+ Erste Anlage');
   await hidden('.dashboard-history [data-go="history"]');
   await hidden('.dashboard-providers [data-go="positions"]');
   const note=page.locator('#providerOverview > .provider-empty-note');
   assert.match(await note.textContent(),/sobald du eine Anlage erfasst oder Daten importierst/);
   assert.equal(await note.evaluate(element=>getComputedStyle(element).borderTopWidth),'0px');
   assert.equal(await page.locator('#providerOverview > .empty').count(),0);
   const chartNote=page.locator('#miniChart > .empty-note');
   assert.equal(await chartNote.textContent(),'Sobald deine erste Anlage erfasst ist oder Daten importiert sind, entsteht hier automatisch dein Vermögensverlauf.');
   assert.equal(await chartNote.evaluate(el=>getComputedStyle(el).textAlign),'left');
   const paddings=await page.locator('.dashboard-history,.dashboard-providers').evaluateAll(nodes=>nodes.map(node=>{
    const css=getComputedStyle(node);
    return [css.paddingTop,css.paddingBottom];
   }));
   assert.deepEqual(paddings[0],paddings[1]);

   await go('history');
   const historyActions=page.locator('#historyChart .portfolio-start-card button');
   assert.deepEqual(await historyActions.allInnerTexts(),['CSV importieren']);
   await visible('#historyChart .portfolio-start-card .btn.tonal[data-action=start-csv-import]');
   await visible('#headerAddSnapshot');
   assert.match(await page.locator('#historyChart').innerText(),/Anlagen, Buchungen und importierten CSV-Historien/);
   assert.deepEqual(await page.locator('#historyChart .portfolio-start-card li strong').allTextContents(),['Tagesverlauf & Stichtage','Rendite (IZF & TTWROR)','Simulation']);
   assert.equal(await page.locator('#historyOverview').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
   assert.equal(await page.locator('#historyChart .portfolio-start-card').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');

   await go('positions');
   await visible('#positionList .portfolio-start-card #addWizard.btn.primary');
   assert.equal(await page.locator('#positionList .portfolio-start-card button').count(),1);
   assert.deepEqual(await page.locator('.position-start-pill button:visible').evaluateAll(nodes=>nodes.map(node=>node.id)),['addWallet']);

   await go('bookings');
   await visible('#bookingList .portfolio-start-card');
   await visible('#bookingList .portfolio-start-card #addBooking.btn.primary');
   await visible('#bookingList .portfolio-start-card #openCSVImport.btn.tonal');
   await hidden('.booking-header-actions');
   assert.deepEqual(await page.locator('#bookingList .portfolio-start-card button .action-label').allInnerTexts(),['Buchung','CSV importieren']);
   assert.deepEqual(await page.locator('#bookingList .portfolio-start-card button,#positionList #addWizard').evaluateAll(nodes=>
    nodes.map(node=>getComputedStyle(node).borderRadius)),['999px','999px','999px']);

   await go('more');
   await visible('#accountSetupTitle');
   assert.equal(await page.locator('#accountSetupTitle').textContent(),'Mit Konten & Anbietern starten');
   assert.deepEqual(await page.locator('#accountSetupIntro li strong').allTextContents(),['Broker & Banken','Krypto-Börsen & Wallets','Getrennte Bestände & Verrechnungskonten']);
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
  await go('bookings');
  await page.locator('#bookingList #addBooking').click();
  await visible('#wizardDialog');
  await page.keyboard.press('Escape');
  await hidden('#wizardDialog');
  assert.equal(await (await chooser('#bookingList #openCSVImport')).getAttribute('id'),'csvFile');
  await page.locator('#cancelDialog').click();
  await go('history');
  await page.locator('#headerAddSnapshot').click();
  await visible('#editDialog');
  await page.locator('#cancelDialog').click();
  await go('dashboard');
  assert.equal(await (await chooser('#onboarding [data-action=start-import]')).getAttribute('id'),'backupFile');
  await go('dashboard');
  await page.getByRole('button',{name:'Drive verbinden',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#googleDriveBackupSetup');
  await visible('#googleDriveBackupSetup #driveConnect');
  await page.locator('#driveRestoreSection > summary').click();
  await visible('#googleDriveBackupSetup #driveRestore');

  await go('positions');
  await page.locator('#positionList #addWizard').click();
  await page.locator('#wizardKind').selectOption('cash');
  await page.locator('#wizardProviderName').fill('Synthetische Bank');
  await page.locator('#wizardAccountName').fill('Synthetisches Tagesgeld');
  await page.locator('#wizardQuantity').fill('100');
  await page.locator('#wizardNext').click();
  await page.waitForFunction(()=>document.getElementById('wizardTitle')?.textContent==='Konto hinzugefügt');
  await page.locator('#wizardPortfolio').click();
  await go('positions');
  await visible('#positionOverview>.toolbar #addWizard');
  await hidden('#positionStartTitle');

  await go('bookings');
  await page.locator('#bookingList #addBooking').click();
  assert.ok(await page.locator('#bookingPosition').inputValue(),'the only available cash position is selected');
  await page.locator('#bookingType').selectOption('deposit');
  await page.locator('#bookingQuantityWrap [name=quantity]').fill('15');
  await page.locator('#saveDialog').click();
  await hidden('#editDialog');
  await visible('.booking-header-actions #addBooking');
  await visible('.booking-header-actions #openCSVImport');
  await hidden('#bookingStartTitle');

  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await go('bookings');
   const month=page.locator('#summaryMonth');
   await month.selectOption({index:1});
   await page.locator('#bookingSearch').fill('Kein passender Beleg');
   assert.equal(await page.locator('.booking-filter-empty p').innerText(),'Keine Buchungen für diese Auswahl');
   await visible('.booking-header-actions #addBooking');
   await visible('.booking-header-actions #openCSVImport');
   await hidden('#bookingStartTitle');
   await page.getByRole('button',{name:'Filter zurücksetzen',exact:true}).click();
   assert.equal(await month.inputValue(),'');
   assert.equal(await page.locator('#bookingSearch').inputValue(),'');
   await visible('#bookingList [data-booking-id]');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

   await go('dashboard');
   await assertQuickActions('+ Weitere Anlage');
  }
  await page.getByRole('button',{name:'+ Weitere Anlage',exact:true}).click();
  await visible('#wizardDialog');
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
  console.log(engine+': MD3 empty states · 5 tabs × 5 widths · filtered journal, first asset and booking, Drive route and file pickers PASS');
 }finally{await browser.close();}
}
