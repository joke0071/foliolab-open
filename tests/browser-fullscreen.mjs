import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const url=new URL('?page=more#deviceDisplay',base).href;
const fullscreenQuery='(display-mode: fullscreen)';

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const setup=async(fixture,width=390)=>{
   const context=await browser.newContext({hasTouch:true,viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'});
   if(fixture)await context.addInitScript(fixture,fullscreenQuery);
   const page=await context.newPage();
   await page.goto(url);
   await page.waitForFunction(()=>document.getElementById('appStartup').hidden);
   return {page,context,button:page.locator('#toggleFullscreen')};
  };
  const session=await setup(undefined,320);
  const {page,button}=session;
  const link=page.locator('head link[rel=manifest]');
  assert.equal(await link.getAttribute('crossorigin'),'use-credentials');
  const manifest=await (await page.request.get(await link.evaluate(el=>el.href))).json();
  assert.equal(manifest.display,'fullscreen');
  assert.deepEqual(manifest.display_override,['fullscreen','standalone']);
  assert.equal(manifest.start_url,'./');
  assert.equal(manifest.scope,'./');
  assert.equal(await page.locator('#systemHeader #toggleFullscreen').count(),1);
  assert.equal(await page.locator('#deviceDisplay #toggleFullscreen').count(),1);
  assert.equal(await page.locator('.panel:has(#moreAccounts) #toggleFullscreen').count(),0);
  assert.equal(await page.locator('#sectionNav [aria-current=page]').getAttribute('data-section'),'moreData');
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  if(await button.isVisible()){
   const before=await record();
   assert.equal(await button.innerText(),'');
   assert.equal(await button.getAttribute('title'),'Vollbild umschalten');
   assert.ok(await button.evaluate(el=>el.offsetWidth>=48&&el.offsetHeight>=48&&el.scrollWidth<=el.clientWidth));
   assert.equal(await button.getAttribute('aria-label'),'Vollbild umschalten');
   const corners=async active=>{
    assert.equal(await button.locator('.fullscreen-enter').isVisible(),!active);
    assert.equal(await button.locator('.fullscreen-exit').isVisible(),active);
   };
   await corners(false);
   await button.tap();
   await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
   await page.locator('#toggleFullscreen[aria-pressed=true]').waitFor();
   await corners(true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await button.press('Enter');
   await page.waitForFunction(()=>document.fullscreenElement===null);
   await page.locator('#toggleFullscreen[aria-pressed=false]').waitFor();
   await corners(false);
   await button.press('Enter');
   await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
   await page.evaluate(()=>document.exitFullscreen());
   await page.locator('#toggleFullscreen[aria-pressed=false]').waitFor();
   assert.deepEqual(await record(),before);
   console.log(engine+' · echte Fullscreen-API · Tap, Enter, externer Ausstieg · IndexedDB unverändert');
  }else{
   assert.ok(await page.evaluate(()=>!document.fullscreenEnabled||typeof document.documentElement.requestFullscreen!=='function'||typeof document.exitFullscreen!=='function'));
   console.log(engine+' · Fullscreen-API in dieser Browserumgebung nicht verfügbar');
  }
  await session.context.close();

  const native=await setup(query=>{
   const match=window.matchMedia.bind(window);
   window.matchMedia=value=>{
    const media=match(value);
    if(value===query)Object.defineProperty(media,'matches',{value:true});
    return media;
   };
  });
  assert.ok(await native.button.isHidden());
  assert.equal(await native.page.locator('#installButtonMobile').getAttribute('aria-haspopup'), 'dialog');
  assert.ok(await native.page.locator('#headBackup').isHidden());
  assert.ok(await native.page.locator('#systemBackupStrip').isHidden());
  assert.equal(await native.page.evaluate(()=>document.fullscreenElement),null,'manifest-driven fullscreen has no fullscreen DOM element');
  await native.context.close();

  const unsupported=await setup(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
  assert.ok(await unsupported.button.isHidden());
  await unsupported.context.close();
  console.log(engine+' · installierter Startmodus simuliert · kein Installationsangebot · Browser-Fallback geprüft');
 }finally{await browser.close();}
}
