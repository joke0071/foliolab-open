import {assertCompactHoldingsHeader} from './material-mobile-contract.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const engines={chromium,firefox,webkit};
const widths=(process.env.AP07_WIDTHS||'390,1280').split(',').map(Number);
const tabs=['dashboard','history','positions','bookings','more'];
const entryCopy={
 dashboard:['#dashboardEntry .main-header-title','#dashboardEntry .main-header-subtitle'],
 history:['#historyEntry .main-header-title','#historyEntryPrompt'],
 positions:['.entry-title','.entry-prompt'],
 bookings:['.booking-scope','.booking-prompt'],
 more:['#systemTitle','#systemDescription']
};
const expectedCopy={
 dashboard:['Übersicht','Dein Vermögen, deine Konten und Depots auf einen Blick.'],
 history:['Verlauf','Dein Vermögensverlauf entsteht automatisch aus deinen Positionen und Buchungen.'],
 positions:['0 Positionen','Bereit für deine ersten Positionen'],
 bookings:['0 Buchungen','Bereit für CSV-Import oder Eintrag'],
 more:['System & Daten','Konten, Backups und Quellen']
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
   // Engine diagnostics are distinct from uncaught page exceptions. Keep
   // catalogue/network failures actionable and report CSS diagnostics separately.
   const networkErrors=[],diagnostics={viewport:0,inlineStyle:0,other:0};
   page.on('console',message=>{
    if(message.type()!=='error')return;
    const text=message.text();
    if(/api\.coingecko\.com|\/api\/market\b|access control checks|\bCORS\b|failed to fetch|failed to load resource/i.test(text))
     networkErrors.push(text);
    else if(text.includes('interactive-widget'))diagnostics.viewport++;
    else if(text.includes('Refused to apply a stylesheet')&&text.includes('style-src'))diagnostics.inlineStyle++;
    else diagnostics.other++;
   });
   const externalRequests=[];
   await context.route(url=>url.origin!==new URL(base).origin,route=>{
    externalRequests.push(route.request().url());
    return route.abort();
   });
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
    const text=await y(card.locator(description).last()),button=action?await y(card.locator(action).first()):Infinity;
    assert.ok(await y(card.locator(heading).first())<text&&text<button,await card.innerText());
   }
   const layout=async filled=>{
    const heights=[],positions=[],copyPositions=[],copyStyles=[],measurements=[];
    for(const tab of tabs){
     await go(tab);
     await page.evaluate(()=>scrollTo(0,0));
     const header=page.locator('#mobileHeader');
     const box=await header.boundingBox();
     assert.equal(await header.locator('#systemHeader').isVisible(),tab==='more');
     if(filled&&tab==='dashboard')assert.ok(box.height>=120&&await header.locator('#totalValue').isVisible());
     else if(filled&&tab==='positions'&&width<=430)await assertCompactHoldingsHeader(page);
     else if(tab==='more')assert.ok(box.height<=(filled?204:148)&&box.height>=90,JSON.stringify({width,filled,box}));
     else heights.push(box.height);
     positions.push(await y(nav));
     if(!filled){
      if(tab!=='more')assert.ok(Math.abs(box.height-120)<=1,JSON.stringify({engine,width,tab,height:box.height}));
      const [title,description]=await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).boundingBox()));
      if(tab==='dashboard'&&width<=720){
       assert.ok(title&&!description);
       assert.equal(await header.locator(entryCopy.dashboard[0]).innerText(),'Übersicht');
       continue;
      }
      assert.ok(title&&description,JSON.stringify({engine,width,tab}));
      assert.ok(title.y+title.height<=description.y+1,JSON.stringify({engine,width,tab,title,description}));
      const copy=await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).innerText()));
      assert.deepEqual(copy,expectedCopy[tab]);
      copyStyles.push(await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).evaluate(node=>{
       const css=getComputedStyle(node);
       return [css.fontSize,css.fontWeight,css.lineHeight,css.color];
      }))));
      copyPositions.push([title.x-box.x,title.y-box.y,description.x-box.x,description.y-box.y]);
      measurements.push({tab,copy,height:box.height,navY:positions.at(-1)});
     }
     assert.equal(await header.locator(entryCopy.dashboard[0]).isVisible(),tab==='dashboard');
    }
    assert.ok(Math.max(...heights)-Math.min(...heights)<=1,JSON.stringify({engine,width,filled,heights}));
    assert.ok(Math.max(...positions)-Math.min(...positions)<=1,JSON.stringify({engine,width,filled,positions}));
    for(const position of copyPositions){
     assert.ok(position.every((value,index)=>Math.abs(value-copyPositions[0][index])<=1),
      JSON.stringify({engine,width,copyPositions}));
    }
    for(const style of copyStyles)assert.deepEqual(style,copyStyles[0]);
    if(!filled)console.log('AP07_EMPTY_HEADER '+JSON.stringify({engine,width,measurements,copyPositions}));
    assert.equal(await page.locator('#systemTitle').innerText(),'System & Daten');
    assert.equal(await page.locator('#systemDescription').innerText(),'Konten, Backups und Quellen');
    const actions=page.locator('#deviceDisplay');
    const box=await actions.boundingBox(),title=await page.locator('#systemTitle').boundingBox();
    assert.ok(box.x>=title.x+title.width-1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   };
   await page.goto(width===390?new URL('?page=dashboard',base).href:base);
   await page.waitForFunction(()=>!document.querySelector('.layout').inert);
   await page.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{};
    event.userChoice=Promise.resolve({outcome:'dismissed'});
    window.dispatchEvent(event);
   });
   assert.ok(await page.evaluate(()=>Array.from(document.styleSheets).some(sheet=>
    sheet.href===new URL('./styles.css',document.baseURI).href&&!sheet.disabled&&sheet.cssRules.length>0)));
   await layout(false);
   await go('dashboard');
   await hidden('#totalValue');
   assert.doesNotMatch(await page.locator('#mobileHeader').innerText(),/0,00/);
   const depotMode=page.locator('#overviewMode [data-overview-mode=depot]');
   const marketMode=page.locator('#overviewMode [data-overview-mode=market]');
   assert.equal(await depotMode.getAttribute('aria-pressed'),'true');
   // Inject at loadTopCrypto's fetch boundary in this document only. WebKit
   // can reject a cross-origin route.fulfill before the wizard sees its JSON.
   const catalog='https://api.coingecko.com/api/v3/coins/markets?vs_currency=eur&order=market_cap_desc&per_page=100&page=1&sparkline=false';
   await page.evaluate(url=>{
    const original=window.fetch,requests=[];
    window.fetch=async(input,init)=>{
     const request=new Request(input,init);
     // The static release package has no market backend. Exercise its empty report.
     if(request.url===location.origin+'/api/market'&&request.method==='GET')
      return new Response('{"version":1,"rows":[]}',{headers:{'Content-Type':'application/json'}});
     if(request.url!==url||request.method!=='GET')return original.call(window,input,init);
     requests.push([request.method,request.url]);
     return new Response(JSON.stringify([{id:'ap07-fixture',name:'AP07 Testcoin',symbol:'AP07',market_cap_rank:1}]),
      {headers:{'Content-Type':'application/json'}});
    };
    window.__ap07RestoreCatalog=()=>{
     window.fetch=original;
     delete window.__ap07RestoreCatalog;
     return requests;
    };
   },catalog);
   await marketMode.click();
   assert.equal(await marketMode.getAttribute('aria-pressed'),'true');
   await shown('#marketHeading');
   await shown(entryCopy.dashboard[0]);
   await hidden('#totalValue');
   await hidden('#onboarding');
   await shown('#miniChart .portfolio-start-card ul');
   await shown('#providerOverview .portfolio-start-card ul');
   await depotMode.click();
   assert.equal(await depotMode.getAttribute('aria-pressed'),'true');
   await shown(entryCopy.dashboard[0]);
   await hidden('#marketHeading');
   await shown('#miniChart .portfolio-start-card ul');
   await shown('#providerOverview .portfolio-start-card ul');
   await go('more');
   if([320,390,1280].includes(width)){
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    const expandedHeights=[],expandedNav=[];
    for(const tab of tabs){
     await go(tab);
     await page.evaluate(()=>scrollTo(0,0));
     const header=page.locator('#mobileHeader');
     const box=await header.boundingBox();
     const [title,description]=await Promise.all(entryCopy[tab].map(selector=>header.locator(selector).boundingBox()));
     if(tab==='dashboard'&&width<=720)assert.ok(title&&!description);
     else assert.ok(title&&description&&title.y+title.height<=description.y+1&&description.y+description.height<=box.y+box.height,
      JSON.stringify({engine,tab,box,title,description}));
     if(tab==='dashboard'){
      const switches=await page.locator('#overviewMode').boundingBox();
      assert.ok(switches&&(title.x+title.width<=switches.x||title.y+title.height<=switches.y)&&switches.y+switches.height<=(description?.y??box.y+box.height)+1);
      if(width===320)assert.ok(box.height>120);
     }
     // More uses the actual metadata row, with no reserved space for a second status group.
     if(tab==='more'){
      const actions=await page.locator('#systemHeader .system-heading-actions').boundingBox();
      assert.ok(!actions||actions.y>=description.y+description.height-1&&actions.y+actions.height<=box.y+box.height+1);
      assert.ok(box.height<=expandedHeights[0]+52,JSON.stringify({width,box,actions}));
     }
     expandedHeights.push(box.height);
     expandedNav.push(await y(nav));
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),engine+' '+tab+' at 200% text size');
    }
    const compareOtherTabs=values=>{
     // The complete history introduction may take one more line at 200%.
     const otherTabs=values.filter((_,index)=>tabs[index]!=='history'&&(values===expandedNav||tabs[index]!=='more'));
     return Math.max(...otherTabs)-Math.min(...otherTabs)<=1;
    };
    assert.ok(compareOtherTabs(expandedHeights),JSON.stringify({engine,width,expandedHeights}));
    assert.ok(compareOtherTabs(expandedNav),JSON.stringify({engine,width,expandedNav}));
    await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
   }
   const offer=page.locator('[data-install-action]:visible');
   assert.equal(await offer.count(),1);
   if(width>720){
    await shown('#sidebarInstallHint [data-install-action]');
    assert.ok(await page.locator('#installButtonMobile').isHidden());
    await page.locator('#dismissInstallHint').click();
    assert.ok(await page.locator('#sidebarInstallHint').isHidden());
   }
   await shown('#installButtonMobile');
   assert.equal(await offer.count(),1);
   await ordered(page.locator('#accountSetupIntro'),'h2','p','#accountActions button');
   const accountButtons=page.locator('#accountActions button:visible');
   assert.deepEqual(await accountButtons.allInnerTexts(),['+ Konto oder Depot einrichten']);
   assert.ok(await accountButtons.first().boundingBox());
   await accountButtons.first().focus();
   await page.keyboard.press('Tab');
   assert.notEqual(await page.evaluate(()=>document.activeElement.id),'addProvider');
   await page.locator('#sectionNav [data-section=moreData]').click();
   await ordered(page.locator('.panel:has(#moreData)'),'#localPortfolioTitle','#plainBackupHint','#exportBackup');
   const drive=page.locator('#googleDriveBackupSetup');
   await drive.locator(':scope > summary').click();
   assert.equal(await page.locator('#pageTitle').textContent(),'Google Drive Backup');
   const encryption=drive.locator('#driveEncryptionHint');
   assert.match(await encryption.innerText(),/mit deinem Backup-Passwort verschlüsselt/);
   assert.ok(await y(encryption)<await y(drive.locator('#driveConnect')));
   await hidden('#driveSaveNow');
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
    ['+ Erste Position','CSV importieren','Backup importieren','Drive verbinden']);
   await go('history');
   await hidden('#sectionNav');
   await shown('#historyEntryPrompt');
   await ordered(page.locator('#historyChart .portfolio-start-card'),'h2','p','a.btn');
   assert.equal(await page.locator('#historyChart .portfolio-start-card button').count(),0);
   await go('bookings');
   await hidden('#sectionNav');
   assert.equal(await page.locator('.booking-scope').innerText(),'0 Buchungen');
   const entry=page.locator('#bookingList .portfolio-start-card');
   await ordered(entry,'h2','p:first-of-type','#openCSVImport');
   await ordered(entry,'#addBooking','h3','.booking-csv-note');
   await go('positions');
   await hidden('#addWallet');
   assert.equal(await page.locator('#mobileContext .entry-title').innerText(),'0 Positionen');
   assert.equal(await page.getByRole('button',{name:'Wallet scannen',exact:true}).count(),0);
   assert.equal(await page.locator('#addWallet').evaluate(el=>{el.focus();return document.activeElement===el;}),false);
   await ordered(page.locator('#positionList .portfolio-start-card'),'h2','p','#addWizard');

   await page.locator('#addWizard').click();
   await page.locator('#wizardCategory').selectOption('crypto');
   await page.locator('#wizardMatches [data-wizard-pick]').getByText('AP07 Testcoin',{exact:true}).waitFor({state:'visible'});
   assert.deepEqual(await page.evaluate(()=>window.__ap07RestoreCatalog()),[['GET',catalog]]);
   await ordered(page.locator('#wizardDialog .wizard-group:has(#wizardScanWallet)'),'h3','#wizardQuery','#wizardScanWallet');
   await page.locator('#wizardScanWallet').press('Enter');
   await hidden('#wizardDialog');
   await shown('#editDialog');
   await page.locator('#closeDialog').click();
   await hidden('#addWallet');
   assert.equal(await page.locator('#addWizard').evaluate(el=>document.activeElement===el),true);

   // Exercise the real wizard, then check the original Wallet node's action.
   await page.locator('#addWizard').click();
   await page.locator('#wizardCategory').selectOption('cash');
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
   assert.deepEqual(await page.locator('#sectionNav a').allTextContents(),['Tagesverlauf','Rendite','Simulation','Benchmark']);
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
   await context.unrouteAll({behavior:'wait'});
   assert.deepEqual(externalRequests,[]);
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
   await shown('#totalValue');
   assert.equal(await page.locator('#dashboardValueLabel').innerText(),'Gesamtvermögen');
   assert.match(await page.locator('#totalValue').innerText(),/1[.\s]000/);
   console.log('AP07_CONSOLE '+JSON.stringify({engine,width,...diagnostics}));
   assert.deepEqual(errors,[]);
   assert.deepEqual(networkErrors,[]);
   console.log(engine+' '+width+'px AP07 Header, Leerkarten, Wallet, Filter und Altlink PASS');
   await context.close();
  }
 }finally{await browser.close();}
}
