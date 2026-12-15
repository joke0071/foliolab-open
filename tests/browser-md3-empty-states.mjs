import {checkSticky} from './device-theme-contract.mjs';
import {materialMobileContract} from './material-mobile-contract.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const widths=[320,390,430,1024,1440];
const engines={chromium,firefox,webkit};
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true});
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  let page=await context.newPage();
  page.setDefaultTimeout(12000);
  const visible=selector=>page.locator(selector).waitFor({state:'visible'});
  const hidden=selector=>page.locator(selector).waitFor({state:'hidden'});
  const go=async tab=>{
   await page.locator('#mobileNav [data-page='+tab+']:visible,#sidebarNav [data-page='+tab+']:visible').click();
   await visible('#'+tab+'Page');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),tab+' overflows');
  };
  const assertMobileEntryCard=async selector=>{
   if(!await page.locator('#mobileNav').isVisible())return;
   const box=await page.locator(selector).boundingBox();
   const menu=await page.locator('#mobileHeader').boundingBox();
   assert.ok(await page.locator('#mobileNav').evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-innerHeight)<=1));
   const gap=box.y-menu.y-menu.height;
   assert.ok(Math.abs(gap-16)<1,`${selector} at ${page.viewportSize().width}px: expected 16px below header, got ${gap}px`);
   return [box.x,box.width];
  };
  const assertMobileContentWidth=async selector=>{
   if(!await page.locator('#mobileNav').isVisible())return;
   const box=await page.locator(selector).boundingBox();
   const content=await page.locator('.page.active').boundingBox();
   assert.deepEqual([box.x,box.width],[content.x,content.width],selector);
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
   const boxes=await buttons.evaluateAll(nodes=>nodes.map(node=>{
    const box=node.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(node);
    const lines=[...range.getClientRects()];
    return {x:box.x,y:box.y,w:box.width,h:box.height,primary:node.classList.contains('primary'),
     fits:lines.length>0&&lines.every(line=>line.left>=box.left-0.5&&line.right<=box.right+0.5&&line.top>=box.top&&line.bottom<=box.bottom)};
   }));
   const [first,...links]=boxes;
   assert.ok(boxes.every(box=>box.fits&&box.h>=48&&box.w>=48),JSON.stringify(boxes));
   assert.ok(first.primary&&links.every(box=>!box.primary));
   assert.ok(links.every(box=>box.y>=first.y+first.h&&box.h===links[0].h),JSON.stringify(boxes));
   for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))
    assert.ok(a.x+a.w<=b.x+.1||a.y+a.h<=b.y+.1,JSON.stringify(boxes));
   if(page.viewportSize().width<=720){
    assert.ok(Math.abs(first.w-(await grid.boundingBox()).width)<1);
    assert.ok(links.every(link=>link.y>=first.y+first.h&&link.y===links[0].y&&Math.abs(link.w-links[0].w)<1));
   }
  };
  const assertMoreHeader=async(width,filled)=>{
   const header=page.locator('#systemHeader');
   await visible('#systemTitle');
   for(const selector of ['#systemAccountCount','#systemBackupStrip','#systemSourceStatus']){
    assert.equal(await page.locator(selector).isVisible(),filled,selector);
   }
   await hidden('#headBackup');
   const install=header.locator('#installButtonMobile');
   assert.equal(await install.innerText(),'Installieren');
   await install.waitFor({state:'visible'});
   const {width:targetWidth,height:targetHeight}=await install.boundingBox();
   assert.ok(targetWidth>=43.99&&targetHeight>=43.99,JSON.stringify({engine,width,filled,targetWidth,targetHeight}));
   assert.deepEqual(await install.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.borderWidth,style.backgroundColor,style.whiteSpace,getComputedStyle(el,'::before').content];
   }),['0px','rgba(0, 0, 0, 0)','nowrap','none']);
   await hidden('#deviceDisplay');
   await page.locator('#sectionNav [data-section=moreData]').click();
   await visible('#deviceDisplay');
   const fullscreenSupported=await page.evaluate(()=>document.fullscreenEnabled&&
    typeof document.documentElement.requestFullscreen==='function'&&typeof document.exitFullscreen==='function');
   assert.equal(await header.locator('#toggleFullscreen').count(),0);
   const fullscreen=page.locator('#deviceDisplay #toggleFullscreen');
   assert.equal(await fullscreen.isVisible(),fullscreenSupported);
   if(fullscreenSupported){
    // Read the rendered dimensions directly. Firefox boundingBox subtracts
    // rounded quad endpoints, losing precision at fractional scroll offsets.
    const size=await fullscreen.evaluate(el=>el.getBoundingClientRect().toJSON());
    assert.ok(size.width>=48&&size.height>=48,JSON.stringify({engine,width,filled,size}));
    assert.equal(await fullscreen.getAttribute('aria-pressed'),'false');
    assert.equal(await fullscreen.locator('.fullscreen-enter').isVisible(),true);
    assert.equal(await fullscreen.locator('.fullscreen-exit').isVisible(),false);
   }
   await page.locator('#sectionNav [data-section=moreAccounts]').click();
   const geometry=await header.locator('.system-heading').evaluate(element=>{
    const line=element.getBoundingClientRect();
    const boxes=[...element.querySelectorAll('h2, a, button')]
     .filter(node=>node.getClientRects().length).map(node=>{
      const range=document.createRange();range.selectNodeContents(node);
      return {id:node.id,box:node.getBoundingClientRect().toJSON(),content:range.getBoundingClientRect().toJSON()};
     });
    return {line:line.toJSON(),boxes};
   });
   const {line,boxes}=geometry;
   assert.ok(boxes.every(({box,content},index)=>box.left>=line.left&&box.right<=line.right+1&&
     Math.abs((box.top+box.bottom-line.top-line.bottom)/2)<2&&
     content.left>=box.left-.5&&content.right<=box.right+.5&&
     (!index||box.left>=boxes[index-1].box.right-.5)),
    engine+' width '+width+' More header fits one line '+JSON.stringify(geometry));
   const cash=page.locator('#accountCommands [data-action=capture-cash]');
   assert.ok(await cash.isVisible());
   if(!filled)assert.ok(await cash.evaluate(e=>e.closest('#accountSetupIntro')?.querySelector('ul').getBoundingClientRect().bottom<=e.getBoundingClientRect().top));
   const actions=page.locator("#accountActions > button:visible");
   assert.deepEqual(await actions.allInnerTexts(),filled?['+ Konto','+ Anbieter']:['+ Konto oder Depot einrichten']);
   assert.equal(await page.locator('#addAccount.btn.primary').isVisible(),true);
   if(filled){
    const providerBox=await page.locator('#addProvider.btn.outline').boundingBox();
    const accountBox=await page.locator('#addAccount').boundingBox();
    assert.ok(accountBox.x+accountBox.width<=providerBox.x&&Math.abs(providerBox.y-accountBox.y)<1);
   }
   if(filled){
    assert.equal(await page.locator('#systemAccountCount').innerText(),'1 Anbieter · 1 Konto');
    const strip=header.locator('#systemBackupStrip');
    assert.deepEqual(await strip.locator('a').allInnerTexts(),['Lokal','Backup','Drive']);
    const css=await strip.evaluate(el=>{
     const style=getComputedStyle(el);
     return {radius:style.borderRadius,border:style.borderWidth,background:style.backgroundImage,
      stations:[...el.querySelectorAll('a')].map(link=>{
       const station=getComputedStyle(link);
       return [station.borderWidth,station.backgroundColor];
      })};
    });
    assert.equal(css.radius,'9999px');
    assert.equal(css.border,'1px');
    assert.match(css.background,/^linear-gradient/);
    assert.deepEqual(css.stations,Array(3).fill(['0px','rgba(0, 0, 0, 0)']));
   }
   assert.equal(await header.locator('#systemDescription').innerText(),'Konten, Backups, Quellen und Datenschutz');
   if(process.env.UI_MORE_SCREENSHOTS){
    await page.locator('#mobileHeader').screenshot({path:`${process.env.UI_MORE_SCREENSHOTS}/${engine}-${filled?'filled':'empty'}-${width}.png`});
   }
  };
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#appStartup').hidden);
  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await go('dashboard');
   await visible('#dashboardEntry h2');
   await hidden('#totalValue');
   await assertQuickActions('+ Erste Position');
   const entryBounds=await assertMobileEntryCard('#onboarding');
   await hidden('.dashboard-history [data-go="history"]');
   await hidden('.dashboard-providers [data-go="positions"]');
   const note=page.locator('#providerOverview > .portfolio-start-card > p');
   assert.match(await note.textContent(),/sobald du eine Position erfasst oder Daten importierst/);
   assert.equal(await note.evaluate(element=>getComputedStyle(element).borderTopWidth),'0px');
   assert.equal(await page.locator('#providerOverview > .empty').count(),0);
   const chartNote=page.locator('#miniChart > .portfolio-start-card > p');
   assert.equal(await chartNote.textContent(),'Sobald deine erste Position erfasst ist oder Daten importiert sind, entsteht hier automatisch dein Vermögensverlauf.');
   for(const [selector,titles] of [
    ['#miniChart',['Vermögensentwicklung','Wertveränderung','Vermögensaufteilung']],
    ['#providerOverview',['Anbieter & Konten','Positionen und Bestände','Aktuelle Bewertung']]
   ]){
    const card=page.locator(selector+' > .portfolio-start-card');
    assert.deepEqual(await card.locator('ul > li > div > strong').allInnerTexts(),titles);
    assert.doesNotMatch(await card.innerText(),/stichtag/i);
    assert.equal(await card.getByRole('button').count(),0);
    const icons=card.locator('ul > li > svg[aria-hidden=true]');
    assert.equal(await icons.count(),3);
    for(const icon of await icons.all()){
     const box=await icon.boundingBox();
     assert.ok(box&&Math.abs(box.width-18)<.1&&Math.abs(box.height-18)<.1&&box.x>=0&&box.x+box.width<=width,
      JSON.stringify({engine,width,selector,box}));
    }
   }
   const paddings=await page.locator('.dashboard-history,.dashboard-providers').evaluateAll(nodes=>nodes.map(node=>{
    const css=getComputedStyle(node);
    return [css.paddingTop,css.paddingBottom];
   }));
   assert.deepEqual(paddings[0],paddings[1]);

   await go('history');
   assert.deepEqual(await assertMobileEntryCard('#historyOverview'),entryBounds);
   const historyActions=page.locator('#historyChart .portfolio-start-card button');
   assert.equal(await historyActions.count(),0);
   assert.equal(await page.locator('#historyChart a[data-go=bookings]').innerText(),'Zu den Buchungen');
   assert.equal(await page.locator('#headerAddSnapshot,#snapshotManager').count(),0);
   await visible('#historyEntryPrompt');
   await hidden('#sectionNav');
   assert.match(await page.locator('#historyEntryPrompt').innerText(),/deinen Positionen und Buchungen/);
   assert.doesNotMatch(await page.locator('#historyChart').innerText(),/entsteht automatisch/);
   assert.deepEqual(await page.locator('#historyChart .portfolio-start-card li strong').allTextContents(),['Tagesverlauf','Rendite','Simulation','Benchmark']);
   assert.equal(await page.locator('#historyOverview').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
   assert.equal(await page.locator('#historyChart .portfolio-start-card').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');

   await go('positions');
   await visible('#positionList .portfolio-start-card #addWizard.btn.primary');
   await hidden('#allocationPlan');
   assert.equal(await page.locator('#allocationPlan').boundingBox(),null);
   assert.deepEqual(await assertMobileEntryCard('#positionList .portfolio-start-card'),entryBounds);
   assert.equal(await page.locator('#positionList .portfolio-start-card button').count(),1);
   assert.deepEqual(await page.locator('.position-start-pill button:visible').evaluateAll(nodes=>nodes.map(node=>node.id)),[]);

   await go('bookings');
   await visible('#bookingList .portfolio-start-card');
   assert.deepEqual(await assertMobileEntryCard('#bookingList .portfolio-start-card'),entryBounds);
   await visible('#bookingList .portfolio-start-card #addBooking.btn.outline');
   await visible('#bookingList .portfolio-start-card #openCSVImport.btn.primary');
   await hidden('.booking-header-actions');
   assert.deepEqual(await page.locator('#bookingList .portfolio-start-card button .action-label').allInnerTexts(),['CSV importieren','Buchung']);
   assert.deepEqual(await page.locator('#bookingList .portfolio-start-card button,#positionList #addWizard').evaluateAll(nodes=>
    nodes.map(node=>getComputedStyle(node).borderRadius)),width<=720?['18px','999px','18px']:['999px','999px','999px']);

   await go('more');
   await visible('#accountSetupTitle');
   assert.equal(await page.locator('#accountSetupTitle').textContent(),'Mit Konten & Anbietern starten');
   assert.deepEqual(await page.locator('#accountSetupIntro li strong').allTextContents(),['Broker & Banken','Krypto-Börsen & Wallets','Getrennte Bestände & Verrechnungskonten']);
   await assertMoreHeader(width,false);
  }
  for(const [tab,selector] of [['dashboard','#onboarding']]){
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
  await hidden('#sectionNav');
  assert.equal(await page.locator('#headerAddSnapshot').count(),0);
  await go('dashboard');
  assert.equal(await (await chooser('#onboarding [data-action=start-import]')).getAttribute('id'),'backupFile');
  await go('dashboard');
  await page.getByRole('button',{name:'Drive verbinden',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#googleDriveBackupSetup');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'pageTitle');
  await visible('#googleDriveBackupSetup #driveConnect');
  await hidden('#driveRestoreSection');
  assert.equal(await (await chooser('#driveRestoreLocal')).getAttribute('id'),'backupFile');

  // Exercise the same Drive screen after an explicit connection and verified folder.
  // Simulate only Google OAuth and the three read-only Drive requests.
  const folderId='syntheticMd3Folder',backupId='syntheticMd3Backup';
  await page.evaluate(({folderId,backupId})=>{
   window.google={accounts:{oauth2:{
    initTokenClient({callback}){return {requestAccessToken(){callback({access_token:'synthetic-md3-token',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.file'});}};}
   }}};
   const fetchApp=window.fetch.bind(window);
   const folder={id:folderId,name:'Synthetischer Backup-Ordner',mimeType:'application/vnd.google-apps.folder',
    capabilities:{canAddChildren:true,canListChildren:true}};
   window.fetch=(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input,location.href);
    if(url.origin!=='https://www.googleapis.com')return fetchApp(input,options);
    if((options.method||'GET')!=='GET')throw Error('Unexpected synthetic Drive write');
    const query=url.searchParams.get('q')||'';
    if(url.pathname==='/drive/v3/files/'+folderId)return Promise.resolve(Response.json(folder));
    if(query.includes('mimeType'))return Promise.resolve(Response.json({files:[folder]}));
    if(query.includes("'"+folderId+"' in parents"))return Promise.resolve(Response.json({files:[{
     id:backupId,name:'FolioLab-2026-12-01T12-00-00-000Z.encrypted.json',capabilities:{canDownload:true}
    }]}));
    throw Error('Unexpected synthetic Drive request '+url.pathname);
   };
  },{folderId,backupId});
  await page.locator('#driveClientId').fill('synthetic-md3.apps.googleusercontent.com');
  await page.locator('#driveClientId').blur();
  await page.locator('#driveConnect').click();
  await page.waitForFunction(()=>document.activeElement.id==='openDriveFolderDialog');
  await hidden('#driveRestoreSection');
  await visible('#driveRestoreLocal');
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.activeElement.id==='driveFolderSelect');
  await page.locator('#driveFolderSelect').selectOption(folderId);
  await page.waitForFunction(()=>document.activeElement.id==='openDriveFolderDialog');
  const encryption=await page.locator('#driveEncryptionHint').boundingBox();
  const save=await page.locator('#driveSaveNow').boundingBox();
  assert.ok(encryption&&save&&encryption.y+encryption.height<=save.y,'Encryption guidance precedes the backup action');
  const restore=page.locator('#driveRestoreSection');
  await restore.waitFor({state:'visible'});
  assert.equal(await restore.getByRole('combobox',{name:'Sichtbare Drive-Sicherungen'}).inputValue(),backupId);
  const password=restore.getByLabel('Backup-Passwort zur Wiederherstellung',{exact:true});
  assert.equal(await password.getAttribute('type'),'password');
  assert.equal(await password.isEnabled(),true);
  assert.match(await restore.getByText(/lokale Rückfallsicherung/).innerText(),/vor der Wiederherstellung/);
  const preview=restore.getByRole('button',{name:'Vorschau und Wiederherstellung',exact:true});
  assert.equal(await preview.isEnabled(),true);
  await preview.focus();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'driveRestore');
  await page.locator('#driveDisconnect').click();
  await hidden('#driveRestoreSection');
  await visible('#driveRestoreLocal');
  await page.locator('#driveClientId').fill('');
  await page.locator('#driveClientId').blur();

  await go('positions');
  await page.locator('#positionList #addWizard').click();
  await page.locator('#wizardCategory').selectOption('cash');
  await page.locator('#wizardProviderName').fill('Synthetische Bank');
  await page.locator('#wizardAccountName').fill('Synthetisches Tagesgeld');
  await page.locator('#wizardQuantity').fill('0');
  await page.locator('#wizardNext').click();
  await page.waitForFunction(()=>document.getElementById('wizardTitle')?.textContent==='Konto und Guthabenposition gespeichert');
  await page.locator('#wizardPortfolio').click();
  await go('positions');
  await visible('#positionOverview>.toolbar #addWizard');
  await hidden('#positionStartTitle');
  await page.locator('#allocationPlan > summary').click();
  await visible('#allocationPlan[open] #editAllocationPlan');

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

  await page.close();
  page=await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#appStartup').hidden);
  await go('positions');
  await visible('#allocationPlan > summary');
  await page.locator('#allocationPlan > summary').click();
  await visible('#allocationPlan[open] #editAllocationPlan');

  for(const width of widths){
   await page.setViewportSize({width,height:900});
   await go('bookings');
   await visible('#bookingList [data-booking-id]');
   await assertMobileContentWidth('#bookingPanel');
   if(width===390){
    await page.setViewportSize({width,height:700});
    await checkSticky(page);
    await page.setViewportSize({width,height:900});
   }
   const month=page.locator('#summaryMonth');
   await month.selectOption({index:1});
   await page.locator('#bookingSearch').fill('Kein passender Beleg');
   assert.equal(await page.locator('.booking-filter-empty p').innerText(),'Keine Buchungen für diese Auswahl');
   await visible('.booking-header-actions #addBooking');
   await visible('.booking-header-actions #openCSVImport');
   await hidden('#bookingStartTitle');
   await page.getByRole('button',{name:'Alle Monate anzeigen',exact:true}).click();
   assert.equal(await month.inputValue(),'');
   assert.equal(await page.locator('#bookingSearch').inputValue(),'');
   await visible('#bookingList [data-booking-id]');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

   await go('history');
   await visible('#historyOverview');
   await assertMobileContentWidth('#historyOverview');
   await go('positions');
   await visible('#allocationPlan[open] #editAllocationPlan');
   await assertMobileContentWidth('#positionOverview');
   await go('more');
   await assertMoreHeader(width,true);
   await go('dashboard');
   await assertQuickActions('+ Position');
   await assertMobileContentWidth('#onboarding');
  }
  await page.getByRole('button',{name:'+ Position',exact:true}).click();
  await visible('#wizardDialog');
  await page.keyboard.press('Escape');
  await hidden('#wizardDialog');

  await page.setViewportSize({width:390,height:900});
  await go('positions');
  await visible('#allocationPlan[open] #editAllocationPlan');
  await page.locator('#positionList [data-action="delete-position"]').click();
  await visible('#positionRemovalItems');
  await page.locator('#saveDialog').click();
  await hidden('#editDialog');
  await visible('#positionStartTitle');
  await hidden('#allocationPlan');
  assert.equal(await page.locator('#allocationPlan').boundingBox(),null);
  await visible('#positionUndo button');

  await context.close();
  const installed=await browser.newContext({viewport:{width:320,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  await installed.addInitScript(()=>{
   const original=window.matchMedia.bind(window);
   window.matchMedia=query=>original(query==='(display-mode: standalone)'?'(min-width: 0px)':query);
  });
  const installedPage=await installed.newPage();
  await installedPage.goto(new URL('?page=more',base).href);
  await installedPage.locator('#systemTitle').waitFor({state:'visible'});
  for(const selector of ['#systemAccountCount','#systemBackupStrip','#systemSourceStatus','#headBackup']){
   assert.ok(await installedPage.locator(selector).isHidden());
  }
  assert.equal(await installedPage.locator('#installButtonMobile').getAttribute('aria-haspopup'),'dialog');
  await installed.close();
  await materialMobileContract(browser,base);
  console.log(engine+': MD3 empty and filled states · 5 tabs × 5 widths · 16px empty entry cards · reopen · allocation plan hidden/open/hidden · filtered journal, first asset and booking, Drive route and file pickers PASS');
 }finally{await browser.close();}
}
