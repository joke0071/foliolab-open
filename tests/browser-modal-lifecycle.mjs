import assert from 'node:assert/strict';
import {chromium, firefox, webkit} from 'playwright';
import {clickDisclosed} from './browser-disclosures.mjs';
import {manageList} from './browser-management-mode.mjs';

const base = process.env.UI_QUALITY_BASE || 'http://127.0.0.1:4173/';
const engines = {chromium, firefox, webkit};
const names = (process.env.UI_QUALITY_ENGINES || 'chromium').split(',');

// Firefox returns fractional DOMRect coordinates separately. Adding y and height
// can differ from the pinned bottom by 0.0000305 CSS px, well below a layout unit.
const bottomAligned = (bottom,height) => Math.abs(bottom-height) <= 0.001;
assert.ok(bottomAligned(820.0000305175781,820));
assert.equal(bottomAligned(819,820),false,'one pixel gap');
assert.equal(bottomAligned(821,820),false,'one pixel overflow');

for (const name of names) {
 const browser = await engines[name].launch();
 try {
  const page = await browser.newPage({viewport:{width:390,height:820}});
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const agents = {
   android: ['Mozilla/5.0 (Linux; Android 16)', 'Linux armv8l', 5],
   ios: ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 'MacIntel', 5],
   desktop: ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0]
  };
  await page.addInitScript(agents => {
   for (const [index, property] of ['userAgent','platform','maxTouchPoints'].entries()) {
    Object.defineProperty(navigator,property,{get:()=>agents[window.syntheticPlatform || 'desktop'][index]});
   }
  }, agents);
  const ready = () => page.waitForFunction(() => document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  await page.goto(base);
  await ready();
  await page.evaluate(async () => {
   const {blankModel, createProvider, createAccount, createPosition} = await import('/src/model.js');
   const {executeTransaction} = await import('/src/transactions.js');
   const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
   const model = blankModel();
   model.settings.autoRefresh = false;
   model.providers.push(createProvider({id:'modal-provider',name:'Testanbieter'}));
   model.accounts.push(createAccount({id:'modal-account',providerId:'modal-provider',name:'Testdepot',type:'securities'},model));
   model.positions.push(createPosition({id:'modal-etf',providerId:'modal-provider',accountId:'modal-account',kind:'etf',name:'Testfonds',symbol:'TEST',price:100},model));
   model.positions.push(createPosition({id:'modal-wallet',providerId:'modal-provider',accountId:'modal-account',kind:'crypto',name:'Testwallet',symbol:'ETH',coinId:'ethereum',quantity:1,wallet:{enabled:true,chain:'evm',chainId:1,address:'0x1111111111111111111111111111111111111111'}},model));
   executeTransaction(model,{id:'modal-entry',positionId:'modal-etf',date:'2025-01-03',type:'buy',quantity:'1',unitPrice:'100'});
   model.priceHistories['modal-etf']={source:'CSV (selbst geprüft)',currency:'EUR',points:[{date:'2025-01-03',total:100},{date:'2025-01-04',total:110}]};
   const storage = new PortfolioStorage();
   await storage.initialize();
   await storage.save(model);
   storage.close();
  });
  await page.reload();
  await ready();
  const nav = tab => page.locator('#mobileNav [data-page="' + tab + '"]:visible,#sidebarNav [data-page="' + tab + '"]:visible').click();
  const closeAtBackdrop = () => page.mouse.click(2,2);
  const check = async (target, opener, {method = 'escape', verify = async () => {}} = {}) => {
   const modal = page.locator(target);
   await modal.waitFor();
   assert.equal(await page.locator('dialog[open]').count(),1,target);
   const {geometry, sheet, ...layout} = await modal.evaluate(dialog => {
    const box = dialog.getBoundingClientRect();
    const title = document.getElementById(dialog.getAttribute('aria-labelledby'));
    const close = dialog.querySelector('.dialog-head [data-dialog-close]').getBoundingClientRect();
    const zone = [...dialog.querySelectorAll('.dialog-body,.dialog-footer')].filter(el=>el.getClientRects().length).at(-1).getBoundingClientRect();
    const sheet = innerWidth<=720 && !dialog.matches('.history-calendar-panel');
    const style = getComputedStyle(dialog);
    return {
     geometry: {
      rect: box.toJSON(), viewport: [innerWidth,innerHeight],
      client: [document.documentElement.clientWidth,document.documentElement.clientHeight],
      widths: [dialog.clientWidth,dialog.scrollWidth], boxSizing: style.boxSizing,
      margin: style.margin, inset: style.inset, padding: style.padding
     },
     sheet,
     within: sheet ? box.left===0 && box.right===innerWidth && box.top>=15 :
      box.left >= 12 && box.right <= innerWidth - 12 && box.top >= 15 && box.bottom <= innerHeight - 15,
     space: box.bottom - zone.bottom,
     title: title === document.activeElement && title.tagName === 'H2',
     close: close.width >= (sheet?48:40) && close.height >= (sheet?48:40),
     lock: getComputedStyle(document.body).overflow === 'hidden',
     scrollbar: dialog.scrollWidth <= dialog.clientWidth + 1,
    };
   });
   if (sheet) layout.within = layout.within && bottomAligned(geometry.rect.bottom,geometry.viewport[1]);
   if (!layout.within || target==='#marketInfo') console.log('MODAL_BOUNDS',name,target,JSON.stringify(geometry));
   if (target==='#marketInfo' && geometry.viewport[0]===390) {
    assert.equal(geometry.boxSizing,'border-box');
    assert.equal(geometry.rect.width,geometry.client[0]);
   }
   assert.deepEqual({...layout,space:Math.round(layout.space)},{within:true,space:await page.evaluate(()=>innerWidth<=720?21:25),title:true,close:true,lock:true,scrollbar:true},target);
   assert.equal(await modal.getAttribute('role'),'dialog');
   assert.equal(await modal.getAttribute('aria-modal'),'true');
   await page.keyboard.press('Shift+Tab');
   assert.ok(await modal.evaluate(el=>el.contains(document.activeElement)),target);
   await page.keyboard.press('Tab');
   assert.ok(await modal.locator('.dialog-head [data-dialog-close]').evaluate(el=>el===document.activeElement),target);
   await verify(modal);
   if (method === 'backdrop') await closeAtBackdrop();
   else if (method === 'button') await modal.locator('.dialog-head [data-dialog-close]').click();
   else if (method === 'footer') await modal.locator('.dialog-footer [data-dialog-close]:visible').click();
   else await page.keyboard.press('Escape');
   await modal.waitFor({state:'hidden'});
   assert.ok(await opener.evaluate(el=>el===document.activeElement),target+' restores the exact opener');
   assert.ok(await page.evaluate(()=>getComputedStyle(document.body).overflow!=='hidden'),target+' releases page scroll');
  };

  for (const width of [390,1280]) {
   await page.setViewportSize({width,height:820});
   await nav('more');
   const install = page.locator('#installButtonMobile');
   for (const platform of ['android','ios','desktop']) {
    await page.evaluate(value=>{window.syntheticPlatform=value;},platform);
    await install.click();
    await check('#installHelpDialog',install,{
     method:platform==='android'?'footer':platform==='ios'?'backdrop':'escape',
     verify:async modal=>{
      assert.equal(await page.evaluate(async()=>{
       const {openModal}=await import('/src/modal.js');
       return openModal(document.getElementById('marketSheet'));
      }),false,'a second modal cannot open while the install help is active');
      const rows = modal.locator('[data-install-platform]');
      assert.equal(await rows.count(),3);
      assert.equal(await rows.first().getAttribute('data-install-platform'),platform);
      assert.equal(await rows.locator('svg').count(),3);
      assert.equal(await modal.locator('#installHelpSteps').textContent(),'Nutze FolioLab wie eine eigene App – direkt auf dem Startbildschirm und offline verfügbar.');
     }
    });
   }
   await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
   await install.click();
   await check('#installHelpDialog',install,{method:'button'});

   for (const id of ['addProvider','addAccount']) {
    const opener = page.locator('#'+id);
    await opener.click();
    await check('#editDialog',opener,{method:'footer'});
   }
   const storage = page.locator('[data-header-status=storage]');
   if(width===390)await page.locator('#sectionNav [data-section=moreData]').click();
   else{
    await storage.click();
    await page.locator('#sectionNav [data-section=moreData][aria-current]').waitFor();
   }
   if(width===390)await storage.evaluate(button=>button.click());else await storage.click();
   await check('#headerStatusDialog',width===390?page.locator('#headLocalStorage'):storage,{method:'footer'});

   await nav('dashboard');
   await page.locator('[data-overview-mode=market]').click();
   const climate = page.locator('#marketInfoToggle');
   await climate.click();
   await check('#marketInfo',climate,{method:'footer'});
   const indicator = page.locator('.market-cell').first();
   await indicator.click();
   await check('#marketSheet',indicator,{method:'backdrop'});
   await page.locator('[data-overview-mode=depot]').click();

   await nav('history');
   const ratio = page.locator('[data-history-unit=percent]');
   if(await ratio.isVisible())await ratio.click();
   const history = page.locator('#historyInfoToggle');
   await history.click();
   await check('#historyCardInfo',history,{method:'button'});
   const historyOptions = page.locator('#chartPeriods .history-period-options > summary');
   await historyOptions.click();
   await check('#historyOptionsPanel',historyOptions,{method:'footer'});
   const calendarTrigger = page.locator('#historyCalendarDisclosure > summary');
   if(width===390){
    await historyOptions.click();
    await page.locator('[data-open-history-calendar]').click();
   }else await calendarTrigger.click();
   await check('#historyCalendarPanel',width===390?historyOptions:calendarTrigger,{method:'backdrop'});
   await nav('dashboard');
   const holding = page.locator('#positionList [data-position-id=modal-etf] .holding-expand');
   const provider = page.locator('#providerOverview .provider-accordion').filter({has:page.locator('.asset-jump[data-position-id=modal-etf]')});
   if(!await provider.evaluate(el=>el.open))await provider.locator(':scope > summary').click();
   await page.locator('#providerOverview .asset-jump[data-position-id=modal-etf]').click();
   const positionTools = holding.locator('.position-period-more > summary');
   await positionTools.click();
   await check('#positionTools-modal-etf',positionTools,{method:'button'});

   await nav('positions');
   const wizard = page.locator('#addWizard');
   await wizard.click();
   await check('#wizardDialog',wizard,{method:'escape'});
   const wallet = page.locator('#addWallet');
   await wallet.click();
   await check('#editDialog',wallet,{method:'backdrop'});
   await manageList(page,'positions');
   for (const [action,id,dialog] of [
    ['booking-history','modal-etf','#bookingHistoryDialog'],
    ['wallet-history','modal-wallet','#walletHistoryDialog']
   ]) {
    const opener = page.locator('[data-action='+action+'][data-id='+id+']');
    await clickDisclosed(opener);
    await check(dialog,opener,{method:'button'});
   }

   await nav('bookings');
   const csv = page.locator('#openCSVImport');
   await csv.click();
   await check('#editDialog',csv,{method:'backdrop',verify:async modal=>{
    await modal.locator('#csvFile').dispatchEvent('cancel',{bubbles:true});
    assert.ok(await modal.isVisible(),'cancelling the file picker leaves its owning dialog open');
   }});
   const booking = page.locator('[data-booking-row-action=edit-direct][data-id=modal-entry]');
   await booking.click();
   await check('#editDialog',booking,{method:'footer'});
   await page.locator('[data-section=internalTransfers]').click();
   const transfer = page.locator('#bookingTransferAction');
   await transfer.click();
   await check('#transferMatchingDialog',transfer);

   await nav('more');
   await page.locator('[data-section=moreData]').click();
   const restore = page.locator('#importBackup');
   await restore.focus();
   const backup = await page.evaluate(async () => {
    const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
    const {backup} = await import('/src/model.js');
    const storage = new PortfolioStorage();
    const model = await storage.initialize();
    storage.close();
    const originalSave = PortfolioStorage.prototype.save;
    PortfolioStorage.prototype.save = async function(...args){
     await new Promise(resolve=>{window.finishSyntheticRestore=resolve;});
     PortfolioStorage.prototype.save=originalSave;
     return originalSave.apply(this,args);
    };
    return backup(model);
   });
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#backupFile').setInputFiles({name:'modal-restore.json',mimeType:'application/json',buffer:Buffer.from(backup)});
   const progress = page.locator('#restoreProgress');
   await progress.waitFor();
   await page.waitForFunction(()=>typeof window.finishSyntheticRestore==='function');
   assert.equal(await progress.getAttribute('aria-modal'),'true');
   assert.equal(await page.locator('#restoreProgressTitle').evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('Escape');
   await closeAtBackdrop();
   assert.ok(await progress.isVisible(),'restore progress stays modal during an active write');
   await page.evaluate(()=>window.finishSyntheticRestore());
   await progress.waitFor({state:'hidden'});
   assert.ok(await restore.evaluate(el=>el===document.activeElement));
   console.log(name+' '+width+'px: modal geometry, scroll lock, focus loop, dismissal and exact focus return PASS');
  }
  assert.deepEqual(errors,[]);
  await checkSourcesAndBackdrop(browser,name);
 } finally {
  await browser.close();
 }
}

async function checkSourcesAndBackdrop(browser,name){
 const page=await browser.newPage({reducedMotion:'reduce',serviceWorkers:'block'});
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
 await page.goto(new URL('?page=more#moreSources',base).href);
 await page.waitForFunction(()=>!document.querySelector('.layout').inert);
 await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
 const shot=async id=>{
  if(process.env.UI_MORE_SCREENSHOTS)await page.screenshot({path:process.env.UI_MORE_SCREENSHOTS+'/'+name+'-'+id+'.png'});
 };
 const modes=page.locator('#deviceDisplay');
 const nav=key=>page.locator('[data-page='+key+']:visible').click();
 for(const [width,height] of [[360,800],[412,915],[1440,900]]){
  await page.setViewportSize({width,height});
  for(const mode of ['light','dark']){
   const key=width+'-'+mode;
   await modes.locator('input[value='+mode+']').click();
   await page.locator('[data-section=moreSources]').press('Enter');
   const links=page.locator('#sourceOverview #systemSourceStatus a');
   assert.deepEqual(await links.allInnerTexts(),['Kurse 1/4','Chains 1/3','Worker 0/2','Täglich']);
   assert.equal(await page.locator('#systemSourceStatus').count(),1);
   assert.ok(await links.evaluateAll(nodes=>nodes.every(el=>{
    const r=el.getBoundingClientRect();
    return r.width>=48&&r.height>=48&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
   })),key);
   assert.match(await page.locator('#headChains').locator('..').getAttribute('title'),/BscScan/);
   await shot(key+'-sources');
   for(const id of ['catalogEntry','marketSettings','blockchainSettings','optionalConnections']){
    const item=page.locator('#'+id+'>summary');
    await item.press('Enter');
    assert.equal(new URL(page.url()).hash,'#'+id);
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'pageTitle');
    assert.equal(await page.locator('#pageTitle').innerText(),await page.locator('#'+id).getAttribute('data-view-title'));
    assert.equal(await page.locator('#sectionParent').innerText(),'‹ Quellen');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),key+id);
    if(id==='catalogEntry'){
     assert.equal(await page.locator('#securityCatalog a[href]:visible').count(),3);
     await page.locator('#wizardDirectoryStatus').getByText(/Noch kein Wertpapierkatalog/).waitFor();
     await shot(key+'-catalog');
    }
    await page.locator('#sectionParent').press('Enter');
    assert.equal(new URL(page.url()).hash,'#moreSources');
    assert.ok(await item.evaluate(el=>document.activeElement===el));
   }
   for(const [opener,id] of [['installButtonMobile','installHelpDialog'],['openCSVImport','editDialog']]){
    if(id==='editDialog')await nav('bookings');
    const button=page.locator('#'+opener),dialog=page.locator('#'+id);
    await button.press('Enter');
    await dialog.waitFor();
    for(const h of [height,390,height]){
     await page.setViewportSize({width,height:h});
     const evidence=await dialog.evaluate(async el=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const s=getComputedStyle(el,'::backdrop'),body=el.querySelector('.dialog-body');
      body.scrollTop=body.scrollHeight;
      const points=[[2,2],[innerWidth-2,2],[2,innerHeight-2],[innerWidth-2,innerHeight-2]];
      return {modal:el.matches(':modal'),locked:getComputedStyle(document.body).overflow==='hidden',
       fits:el.getBoundingClientRect().bottom<=innerHeight+.001,scroll:body.scrollHeight<=body.clientHeight+1||body.scrollTop>0,
       corners:points.every(([x,y])=>el.contains(document.elementFromPoint(x,y))),
       fixed:s.position==='fixed',paint:s.backgroundColor!=='rgba(0, 0, 0, 0)'};
     });
     assert.ok(Object.values(evidence).every(Boolean),JSON.stringify({name,key,id,h,evidence}));
     if(h===390)await shot(key+'-'+id);
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.ok(await button.evaluate(el=>el===document.activeElement&&!document.documentElement.classList.contains('dialog-open')));
   }
   await nav('more');
  }
 }
 await page.close();
}
