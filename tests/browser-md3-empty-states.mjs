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
   assert.deepEqual(await buttons.allTextContents(),[firstLabel,'Backup wiederherstellen']);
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
   assert.ok(links.every(box=>box.y>=first.y+first.h||box.x>=first.x+first.w),JSON.stringify(boxes));
   for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))
    assert.ok(a.x+a.w<=b.x+.1||a.y+a.h<=b.y+.1,JSON.stringify(boxes));
   if(page.viewportSize().width<=720){
    assert.ok(Math.abs(first.x-(await grid.boundingBox()).x)<1);
    assert.ok(links.every(link=>link.y>=first.y+first.h&&link.y===links[0].y&&Math.abs(link.w-links[0].w)<1));
   }
  };
  const assertMoreHeader=async(width,filled)=>{
   const header=page.locator('#systemHeader');
   await visible('#systemTitle');
   assert.ok(await page.locator('#systemSourceStatus').isHidden());
   for(const selector of ['#systemAccountCount','#systemBackupStrip']){
    assert.equal(await page.locator(selector).isVisible(),filled,selector);
   }
   assert.equal(await page.locator('#headLocalBackup #headBackup').isVisible(),filled);
   const install=header.locator('#installButtonMobile');
   assert.equal(await install.innerText(),'Installieren');
   await install.waitFor({state:'visible'});
   const {width:targetWidth,height:targetHeight}=await install.boundingBox();
   assert.ok(targetWidth>=43.99&&targetHeight>=43.99,JSON.stringify({engine,width,filled,targetWidth,targetHeight}));
   assert.deepEqual(await install.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.borderTopWidth,style.borderRadius,style.backgroundColor!=='rgba(0, 0, 0, 0)',style.whiteSpace,getComputedStyle(el,'::before').content];
   }),['8px','9999px',true,'nowrap','none']);
   await visible('#deviceDisplay');
   await page.locator('#sectionNav [data-section=moreData]').click();
   await visible('#deviceDisplay');
   assert.equal(await page.locator('#toggleFullscreen').count(),0);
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
   if(!filled)assert.ok(await cash.evaluate(e=>e.closest('#accountSetupIntro')?.querySelector('ul').getBoundingClientRect().top>=e.getBoundingClientRect().bottom));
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
    const count=await header.locator('#systemAccountCount').boundingBox(),action=await install.boundingBox();
    assert.ok(Math.abs(count.y+count.height/2-action.y-action.height/2)<1&&action.x>=count.x+count.width&&action.x-count.x-count.width<=13);
    const strip=header.locator('#systemBackupStrip');
    assert.deepEqual(await strip.locator('a').allInnerTexts(),['Lokal','Backup offen','Drive']);
    assert.ok(await strip.evaluate(el=>getComputedStyle(el).gap==='8px'&&[...el.querySelectorAll('a')].every(link=>{
     const station=getComputedStyle(link);
     return station.borderRadius==='9999px'&&station.backgroundColor!=='rgba(0, 0, 0, 0)'&&link.offsetHeight-2*parseFloat(station.borderTopWidth)===32;
    })));
   }
   assert.equal(await header.locator('#systemDescription').innerText(),'Konten, Backups und Quellen');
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
   await assertQuickActions('Portfolio einrichten');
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
    nodes.map(node=>getComputedStyle(node).borderRadius)),Array(3).fill('9999px'));

   await go('more');
   await visible('#accountSetupTitle');
   assert.equal(await page.locator('#accountSetupTitle').textContent(),'Mit Konten & Anbietern starten');
   assert.deepEqual(await page.locator('#accountSetupIntro li strong').allTextContents(),['Broker & Banken','Krypto-Börsen & Wallets','Getrennte Bestände & Verrechnungskonten']);
   await assertMoreHeader(width,false);
  }
  for(const [tab,selector] of [['dashboard','#onboarding']]){
   await go(tab);
   await page.locator(selector+' #dashboardAddAsset').click();
   const input=await chooser('#setupDialog [data-setup=csv]');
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
  await page.locator('#dashboardRestore').click();
  assert.equal(await (await chooser('#setupDialog [data-setup=local]')).getAttribute('id'),'backupFile');
  await go('dashboard');
  await page.locator('#dashboardRestore').click();
  await page.locator('#setupDialog [data-setup=drive]').click();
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
   await hidden('#onboarding');
   await assertMobileContentWidth('.dashboard-overview');
   await visible('#miniReview');
  }
  await go('positions');await page.locator('#addWizard').click();
  await visible('#wizardDialog');
  await page.keyboard.press('Escape');
  await hidden('#wizardDialog');

  await page.setViewportSize({width:390,height:900});
  await go('positions');
  await visible('#allocationPlan[open] #editAllocationPlan');
  await page.locator('#positionList .holding-expand>summary').click();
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
  // A separate synthetic portfolio must not inherit the previous download marker.
  const fresh=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block',hasTouch:true});
  await fresh.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  await checkProviders(fresh,engine);
  await fresh.close();
  await materialMobileContract(browser,base);
  console.log(engine+': MD3 empty and filled states · 5 tabs × 5 widths · 16px empty entry cards · reopen · allocation plan hidden/open/hidden · filtered journal, first asset and booking, Drive route and file pickers PASS');
 }finally{await browser.close();}
}

async function checkProviders(context,engine){
 const page=await context.newPage();
 await page.goto(base);
 await page.waitForFunction(()=>!document.querySelector('.layout').inert);
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {sharedSourceKey}=await import('/src/shared-import.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const m=blankModel();
  for(const [key,name] of [['bittr','Bittr'],['kraken','Import umbenannt'],['ledger','Ledger Live'],['flatex','Flatex AT'],['bitpanda','Bitpanda'],['custom','Kein Kraken']]){
   const id=key==='kraken'?'csv-p-'+sharedSourceKey(key):key;
   m.providers.push(createProvider({id,name,type:key==='bitpanda'?'broker':'other'}));
   if(key==='ledger')m.accounts.push(createAccount({providerId:id,name:'Wallet',type:'wallet'},m));
   if(key==='bittr')for(const [name,type] of [['Bittr','exchange'],['Spot','exchange'],['Fiatkonto EUR','checking'],['Earn','exchange']]){
    const account=createAccount({providerId:id,name,type},m);
    m.accounts.push(account);
    if(type==='checking')m.positions.push(createPosition({accountId:account.id,providerId:id,name:'Test',kind:'cash',currency:'EUR',quantity:10,price:1},m));
   }
  }
  const storage=new PortfolioStorage();await storage.initialize();
  try{await storage.save(m);}finally{storage.close();}
 });
 await page.goto(new URL('?page=more',base).href);
 await page.locator('#providerSettings summary').first().waitFor();
 await page.waitForFunction(()=>!document.querySelector('.layout').inert&&document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
 const skip=page.locator('.skip-to-content');
 await page.keyboard.press('Tab');
 assert.ok(await skip.evaluate(e=>e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle!=='none'&&e.getBoundingClientRect().top>=0));
 await page.keyboard.press('Enter');
 assert.ok(await page.locator('#mainContent').evaluate(e=>e===document.activeElement&&getComputedStyle(e).outlineStyle!=='none'));
 const providers=page.locator('[data-provider-settings]');
 assert.deepEqual(await providers.locator(':scope>summary small').evaluateAll(ns=>ns.map(e=>e.textContent.split(' · ')[0])),
  ['Krypto-Börse','Krypto-Börse','Wallet-Anbieter','Broker','Krypto-Börse','Sonstiges']);
 const group=providers.first();
 await group.locator(':scope>summary').press('Enter');
 const children=group.locator('[data-account-evidence]>summary');
 assert.equal(await children.count(),4);
 assert.deepEqual(await children.locator('small').allTextContents(),['Kryptobörsenkonto','Kryptobörsenkonto','Giro- oder Verrechnungskonto · EUR','Kryptobörsenkonto']);
 const edit=page.locator('[data-action=edit-provider]').first();
 await edit.press('Enter');await page.locator('#editDialog').waitFor();
 assert.ok(await group.locator(':scope>summary').evaluate(async summary=>{
  const dialog=document.getElementById('editDialog');
  const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  // Move focus after cancellation, before the queued native close event.
  document.getElementById('cancelDialog').click();
  summary.focus();
  await closed;
  return document.activeElement===summary;
 }),'Provider summary keeps focus after the queued close event');
 for(const color of ['dark','light']){
  await page.locator('#deviceDisplay input[value='+color+']').click();
  for(const width of [360,412,1440]){
   await page.setViewportSize({width,height:900});
   for(const connected of [false,true]){
    await page.evaluate(connected=>{
     window.FolioDriveBackup.getStatus=()=>({configured:true,vaultConfigured:true,ready:connected,connected});
     window.dispatchEvent(new Event('foliolab-drive-status'));
    },connected);
    assert.equal(await page.locator('#headDriveStorage').getAttribute('data-state'),connected?'ok':'idle');
    assert.equal(await page.locator('#headBackup').innerText(),'Backup offen');
    assert.ok(await page.locator('#systemHeader .system-status-row').evaluate(row=>{
     return row.childElementCount===1&&row.querySelector('nav').offsetHeight===48&&
      [...row.querySelectorAll('a')].every(el=>el.offsetHeight===48&&el.scrollWidth<=el.clientWidth+1);
    }));
   }
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
   assert.ok(await children.evaluateAll(nodes=>nodes.every(el=>{
    const rect=el.getBoundingClientRect(),icon=el.querySelector('.settings-glyph').getBoundingClientRect();
    return rect.left>=el.closest('[data-provider-settings]').getBoundingClientRect().left+28&&
     icon.width===28&&icon.height===28&&rect.height>=48&&el.scrollWidth<=el.clientWidth+1;
   })));
   assert.ok(await group.locator('.provider-footer').evaluate(e=>getComputedStyle(e).borderTopWidth==='1px'&&getComputedStyle(e).justifyContent==='flex-end'));
   assert.equal(await page.locator('#accountCommands').evaluate(e=>getComputedStyle(e).marginTop),'16px');
   assert.ok(await skip.evaluate(e=>getComputedStyle(e).clipPath!=='none'&&!e.matches(':focus-visible')));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(process.env.UI_MORE_SCREENSHOTS)await page.screenshot({path:process.env.UI_MORE_SCREENSHOTS+'/'+engine+'-'+color+'-'+width+'-providers.png'});
   const nav=tab=>page.locator('[data-page='+tab+']:visible').click();
   for(const tab of ['Data','Privacy','Sources','Accounts']){
    await page.locator('[data-section=more'+tab+']').press('Enter');
    assert.equal(await page.locator('#systemSourceStatus').isVisible(),tab==='Sources');
    assert.ok(await page.evaluate(()=>{
     const title=document.querySelector('#systemTitle').getBoundingClientRect();
     const line=document.querySelector('.system-heading').getBoundingClientRect();
     const theme=document.querySelector('#deviceDisplay fieldset').getBoundingClientRect();
     return !document.querySelector('#toggleFullscreen')&&Math.abs(theme.right-line.right)<1&&
      title.right<=theme.left&&title.bottom>theme.top&&title.top<theme.bottom&&
      getComputedStyle(document.querySelector('#morePage')).paddingTop==='12px'&&document.documentElement.scrollWidth<=innerWidth;
    }),tab+' theme alignment and content gutter '+width);
    if(tab==='Sources'){
     assert.deepEqual(await page.locator('#dataSourcesPanel .data-source-groups>[data-view-title]').evaluateAll(cards=>cards.map(card=>card.id)),
      ['csvHistory','catalogEntry','marketSettings','blockchainSettings','refreshPreference','optionalConnections'],'source card IDs '+width);
     assert.ok(await page.locator('#dataSourcesPanel').evaluate(el=>{
      const cards=[...el.querySelectorAll('.data-source-groups>[data-view-title]')];
      return getComputedStyle(el).borderTopWidth==='0px'&&cards.length===6&&cards.every((card,i)=>{
       const s=getComputedStyle(card),box=card.getBoundingClientRect(),icon=card.querySelector(':scope>summary .settings-glyph');
       return s.borderRadius==='16px'&&s.backgroundColor!=='rgba(0, 0, 0, 0)'&&
        (!i||Math.abs(box.top-cards[i-1].getBoundingClientRect().bottom-12)<1)&&
        (!icon||getComputedStyle(icon).backgroundImage==='none');
      });
     }),'six source cards '+width);
    }
    const active=page.locator('#sectionNav a[aria-current] span');
    assert.ok(await active.evaluate(el=>{
     const box=el.getBoundingClientRect(),a=el.parentElement.getBoundingClientRect(),line=getComputedStyle(el,'::after');
     return Math.abs(box.left+box.right-a.left-a.right)<2&&line.height==='2px'&&
      Math.abs(parseFloat(line.width)-box.width)<1&&line.borderRadius==='2px 2px 0px 0px';
    }),tab+' centered indicator '+width);
   }
   assert.ok(await edit.evaluate(el=>el.offsetHeight>=48&&el.offsetWidth>=48&&getComputedStyle(el).borderRadius==='50%'));
   await edit.press('Enter');await page.locator('#editDialog').waitFor();await page.keyboard.press('Escape');
   await page.locator('#editDialog').waitFor({state:'hidden'});
   assert.ok(await edit.evaluate(el=>document.activeElement===el),'Escape restores provider edit focus');
   for(const provider of await providers.all()){
    const trigger=provider.locator(':scope > summary');
    if(await provider.evaluate(el=>el.open))await trigger.press('Enter');
    await trigger.press('Enter');assert.ok(await provider.evaluate(el=>el.open));
    if(await provider.getAttribute('data-provider-settings')==='ledger'){
     assert.ok(await provider.locator('.wallet-glyph').evaluate(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'&&el.querySelector('svg').getBoundingClientRect().width===14));
    }
    if(await provider.getAttribute('data-provider-settings')==='custom'){
     const confirm=page.waitForEvent('dialog').then(async d=>{const message=d.message();await d.dismiss();return message;});
     await provider.locator('[data-action=delete-provider]').click();
     assert.equal(await confirm,'Anbieter wirklich löschen?');
    }
    await trigger.press('Enter');assert.ok(await provider.evaluate(el=>!el.open));
   }
   await nav('dashboard');
   const cards=page.locator('#providerOverview .provider-accordion');
   assert.equal(await cards.count(),6);
   for(const card of await cards.all()){
    const trigger=card.locator(':scope > summary');
    await trigger.hover();await trigger.focus();
    const checkColor=async()=>assert.ok(await trigger.evaluate(el=>{
     const css=getComputedStyle(el),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
     const lum=color=>{
      ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      const [r,g,b]=[...ctx.getImageData(0,0,1,1).data].map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      return .2126*r+.7152*g+.0722*b;
     };
     const bg=lum(css.backgroundColor),fg=lum(getComputedStyle(el.querySelector('.provider-name')).color);
     const contrast=(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
     return contrast>=4.5&&bg===lum(css.getPropertyValue('--surface-high').trim())&&
      (document.documentElement.dataset.theme!=='dark'||lum(getComputedStyle(el.querySelector('.provider-mark')).backgroundColor)<.4);
    }),engine+' '+color+' provider contrast '+width);
    await checkColor();
    await trigger.press('Enter');assert.ok(await card.evaluate(el=>el.open));
    await page.mouse.move(1,1);await checkColor();
    if(await card.getAttribute('data-provider-id')==='bittr'){
     const badge=card.locator('.liquidity-unknown');
     await badge.waitFor();
     assert.ok(await badge.evaluate(el=>{
      const css=getComputedStyle(el);
      if(document.documentElement.dataset.theme!=='dark')return css.backgroundColor!=='rgba(0, 0, 0, 0)';
      const probe=document.createElement('span');
      probe.style.color='var(--on-surface-variant)';probe.style.backgroundColor='var(--surface-container-highest)';
      el.append(probe);
      const matches=css.color===getComputedStyle(probe).color&&css.backgroundColor===getComputedStyle(probe).backgroundColor;
      probe.remove();return matches;
     }));
     await trigger.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
     if(process.env.UI_MORE_SCREENSHOTS)await page.screenshot({path:process.env.UI_MORE_SCREENSHOTS+'/'+engine+'-'+color+'-'+width+'-dashboard.png'});
    }
    await trigger.press('Enter');assert.ok(await card.evaluate(el=>!el.open));
   }
   await nav('more');await page.locator('[data-section=moreAccounts]').click();
   await group.locator(':scope>summary').press('Enter');
  }
 }
 await page.close();
}
