import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
const widths=(process.env.AP07_WIDTHS||'390,1280').split(',').map(Number);
const tabs=['dashboard','history','positions','bookings','more'];
const entryCopy={
 dashboard:['#dashboardValueLabel','#totalValue'],
 history:['#historyEntry .main-header-title','#historyEntryPrompt'],
 positions:['.entry-title','.entry-prompt'],
 bookings:['.booking-scope','.booking-prompt'],
 more:['#systemTitle','#systemDescription']
};

for(const engine of (process.env.AP07_ENGINES||process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true,
  ...(engine==='chromium'&&process.env.AP07_CHROMIUM?{executablePath:process.env.AP07_CHROMIUM}:{})});
 try{
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
   const page=await context.newPage();
   page.setDefaultTimeout(12000);
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route(url=>url.origin!==new URL(base).origin,route=>route.abort());
   const shown=selector=>page.locator(selector).waitFor({state:'visible'});
   const hidden=selector=>page.locator(selector).waitFor({state:'hidden'});
   const nav=page.locator(width<=720?'#mobileNav':'#sidebarNav');
   const go=async tab=>{
    await nav.locator('[data-page='+tab+']').click();
    await shown('#'+tab+'Page');
   };
   const y=async locator=>{
    const box=await locator.boundingBox();
    assert.ok(box,await locator.evaluate(node=>node.id));
    return box.y;
   };
   async function ordered(card,heading,description,action){
    const text=await y(card.locator(description).last()),button=await y(card.locator(action).first());
    assert.ok(await y(card.locator(heading).first())<text&&text<button,await card.innerText());
   }
   const layout=async filled=>{
    const heights=[],positions=[],copyPositions=[];
    for(const tab of tabs){
     await go(tab);
     await page.evaluate(()=>scrollTo(0,0));
     const header=page.locator('#mobileHeader');
     const box=await header.boundingBox();
     assert.equal(await header.locator('#systemHeader').isVisible(),tab==='more');
     heights.push(box.height);
     positions.push(await y(nav));
     if(!filled){
      assert.ok(box.height>=110&&box.height<=130,JSON.stringify({engine,width,tab,height:box.height}));
      const [title,description]=await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).boundingBox()));
      assert.ok(title&&description,JSON.stringify({engine,width,tab}));
      assert.ok(title.y+title.height<=description.y+1,JSON.stringify({engine,width,tab,title,description}));
      copyPositions.push([title.x-box.x,title.y-box.y,description.x-box.x,description.y-box.y]);
     }
    }
    assert.ok(Math.max(...heights)-Math.min(...heights)<=1,JSON.stringify({engine,width,filled,heights}));
    assert.ok(Math.max(...positions)-Math.min(...positions)<=1,JSON.stringify({engine,width,filled,positions}));
    for(const position of copyPositions){
     assert.ok(position.every((value,index)=>Math.abs(value-copyPositions[0][index])<=1),
      JSON.stringify({engine,width,copyPositions}));
    }
    assert.equal(await page.locator('#systemTitle').innerText(),'System & Daten');
    assert.equal(await page.locator('#systemDescription').innerText(),'Konten, Backups, Quellen und Datenschutz');
    const actions=page.locator('.system-heading-actions');
    const box=await actions.boundingBox(),title=await page.locator('#systemTitle').boundingBox();
    assert.ok(box.x>=title.x+title.width-1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   };
   await page.goto(base);
   await page.waitForFunction(()=>!document.querySelector('.layout').inert);
   await page.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{};
    event.userChoice=Promise.resolve({outcome:'dismissed'});
    window.dispatchEvent(event);
   });
   await layout(false);
   if(width===390){
    await page.setViewportSize({width:320,height:900});
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    for(const tab of tabs){
     await go(tab);
     const header=page.locator('#mobileHeader');
     const box=await header.boundingBox();
     const [title,description]=await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).boundingBox()));
     assert.ok(title&&description&&title.y+title.height<=description.y+1&&description.y+description.height<=box.y+box.height,
      JSON.stringify({engine,tab,box,title,description}));
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),engine+' '+tab+' at 200% text size');
    }
    await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
    await page.setViewportSize({width,height:900});
   }
   await shown('#installButtonMobile');
   await ordered(page.locator('#accountSetupIntro'),'h2','ul li:last-child','#accountActions button');
   const accountButtons=page.locator('#accountActions button');
   assert.deepEqual(await accountButtons.allInnerTexts(),['+ Anbieter','+ Konto']);
   const [providerBox,accountBox]=await Promise.all([accountButtons.first().boundingBox(),accountButtons.last().boundingBox()]);
   assert.ok(providerBox&&accountBox&&Math.abs(accountBox.y-providerBox.y)<=1);
   assert.ok(providerBox.x+providerBox.width<=accountBox.x);
   await accountButtons.first().focus();
   await page.keyboard.press('Tab');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'addAccount');
   await page.locator('#sectionNav [data-section=moreData]').click();
   await ordered(page.locator('.panel:has(#moreData)'),'#localPortfolioTitle','#plainBackupHint','#exportBackup');
   const drive=page.locator('#googleDriveBackupSetup');
   await drive.locator(':scope > summary').click();
   assert.equal(await page.locator('#pageTitle').textContent(),'Google Drive Backup');
   assert.ok(await y(drive.locator('.drive-backup-actions p'))<await y(drive.locator('#driveSaveNow')));
   await page.locator('#sectionParent').click();
   await page.locator('#sectionNav [data-section=moreSources]').click();
   assert.equal(new URL(page.url()).hash,'#moreSources');
   const markets=page.locator('#marketSettings');
   await markets.locator(':scope > summary').click();
   assert.equal(await page.locator('#pageTitle').textContent(),'Automatische Kurse');
   assert.ok(await y(markets.locator('#marketDiagnosticStatus'))<await y(markets.locator('#checkMarketSources')));
   await go('dashboard');
   await ordered(page.locator('#onboarding'),'h2','p','#dashboardAddAsset');
   assert.deepEqual(await page.locator('#onboarding .toolbar-buttons button').allInnerTexts(),
    ['+ Erste Anlage','CSV importieren','Backup importieren','Drive verbinden']);
   await go('history');
   await hidden('#sectionNav');
   await shown('#historyEntryPrompt');
   await ordered(page.locator('#historyChart .portfolio-start-card'),'h2','ul li:last-child','button');
   await go('bookings');
   await hidden('#sectionNav');
   assert.equal(await page.locator('.booking-scope').innerText(),'Buchungen');
   await ordered(page.locator('#bookingList .portfolio-start-card'),'h2','.booking-csv-note','button');
   await go('positions');
   await hidden('#addWallet');
   assert.equal(await page.locator('#mobileContext .entry-title').innerText(),'Positionen');
   assert.equal(await page.getByRole('button',{name:'Wallet hinzufügen',exact:true}).count(),0);
   assert.equal(await page.locator('#addWallet').evaluate(el=>{el.focus();return document.activeElement===el;}),false);
   await ordered(page.locator('#positionList .portfolio-start-card'),'h2','ul li:last-child','#addWizard');

   await page.locator('#addWizard').click();
   await ordered(page.locator('#wizardDialog .wizard-group:has(#wizardScanWallet)'),'h3','p','#wizardScanWallet');
   await page.locator('#wizardScanWallet').press('Enter');
   await hidden('#wizardDialog');
   await shown('#editDialog');
   await page.locator('#closeDialog').click();
   await hidden('#addWallet');
   assert.equal(await page.locator('#addWizard').evaluate(el=>document.activeElement===el),true);

   // Exercise the real wizard, then check the original Wallet node's action.
   await page.locator('#addWizard').click();
   await page.locator('#wizardKind').selectOption('cash');
   await page.locator('#wizardProviderName').fill('Synthetic AP07 bank');
   await page.locator('#wizardAccountName').fill('Synthetic AP07 savings');
   await page.locator('#wizardQuantity').fill('1000');
   await page.locator('#wizardNext').click();
   await shown('.wizard-success');
   await page.locator('#wizardDialog').evaluate(dialog=>{
    dialog.addEventListener('close',()=>{window.__ap07WizardCloseFocus=document.activeElement?.id??'';},{once:true});
   });
   await page.locator('#wizardClose').click();
   await page.waitForFunction(()=>window.__ap07WizardCloseFocus!==undefined);
   assert.equal(await page.evaluate(()=>window.__ap07WizardCloseFocus),'addWizard');
   await shown('#addWallet');
   await page.locator('#addWallet').focus();
   await page.keyboard.press('Enter');
   await shown('#editDialog');
   await page.locator('#closeDialog').click();
   await page.locator('#addWallet').click();
   await shown('#editDialog');
   await page.locator('#closeDialog').click();
   await page.locator('#positionFilterPanel > summary').click();
   await page.locator('#positionSearch').fill('synthetic no match');
   await shown('#addWallet');
   await go('bookings');
   assert.deepEqual(await page.locator('#sectionNav a').allTextContents(),['Buchungen','Erträge','Transfers']);
   assert.equal(await page.locator('[data-action=booking-transfer]').count(),0,'cash opening is unavailable for transfer matching');
   await page.locator('#bookingSearch').fill('synthetic no match');
   await shown('text=Keine Buchungen für diese Auswahl');
   await page.getByRole('button',{name:'Alle Monate anzeigen'}).click();
   assert.equal(await page.locator('#bookingSearch').inputValue(),'');
   await go('history');
   assert.deepEqual(await page.locator('#sectionNav a').allTextContents(),['Verlauf','Rendite','Simulation']);
   await page.goto(new URL('?page=history#snapshotManager',base).href);
   await shown('#historyPage');
   await page.waitForFunction(()=>location.hash==='');
   await layout(true);
   await go('bookings');
   await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
   await page.locator('[data-booking-row-action=edit-direct]').click();
   await page.locator('#editorForm [name=quantity]').fill('900');
   await page.locator('#saveDialog').click();
   await hidden('#editDialog');
   await shown('#undoBookingAction');
   const beforeUpgrade=await page.evaluate(async()=>{
    const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB();
    try{
     const active=await readPortfolioRecord(db),undo=active.bookingUndo.entries.at(-1);
     const legacy=raw=>{
      const data=JSON.parse(raw);
      delete data.journalHistoryVersion;
      data.snapshots=[{id:'synthetic-old-total',date:'2026-01-01',total:1000}];
      return JSON.stringify(data);
     };
     await new Promise((resolve,reject)=>{
      const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
      store.put({...active,raw:legacy(active.raw)},'portfolio');
      const key='booking-undo/'+undo.id,previous=store.get(key);
      previous.onsuccess=()=>store.put({...previous.result,raw:legacy(previous.result.raw)},key);
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
     });
     return {revision:active.revision,id:undo.id};
    }finally{db.close();}
   });
   // Firefox network interception can precede the installed worker on an
   // offline reload. Observe the actual worker response without routing.
   await page.unrouteAll({behavior:'wait'});
   await context.setOffline(true);
   await page.reload({waitUntil:'domcontentloaded'});
   await shown('#undoBookingAction');
   const migration=await page.evaluate(async id=>{
    const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB();
    try{
     const record=await readPortfolioRecord(db);
     const read=key=>new Promise((resolve,reject)=>{
      const request=db.transaction('records').objectStore('records').get(key);
      request.onsuccess=()=>resolve(JSON.parse(request.result.raw));
      request.onerror=()=>reject(request.error);
     });
     const previous=await read('booking-undo/'+id),original=await read('journal-history-original');
     return {revision:record.revision,id:record.bookingUndo.entries.at(-1).id,
      counts:[JSON.parse(record.raw).snapshots.length,previous.snapshots.length,original.snapshots.length]};
    }finally{db.close();}
   },beforeUpgrade.id);
   assert.deepEqual(migration,{revision:beforeUpgrade.revision+1,id:beforeUpgrade.id,counts:[0,0,1]});
   await page.locator('#undoBookingAction').click();
   await hidden('#undoBookingAction');
   await go('dashboard');
   assert.match(await page.locator('#totalValue').innerText(),/1[.\s]000/);
   assert.deepEqual(errors,[]);
   console.log(engine+' '+width+'px AP07 Header, Leerkarten, Wallet, Filter und Altlink PASS');
   await context.close();
  }
 }finally{await browser.close();}
}
