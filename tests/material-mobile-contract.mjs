import assert from 'node:assert/strict';

export async function materialMobileContract(browser,base){
 for(const colorScheme of ['light','dark']){
  const page=await browser.newPage({colorScheme,reducedMotion:'reduce',hasTouch:true,serviceWorkers:'block'});
  try{
   await page.goto(base);
   const nav=page.locator('#mobileNav'),sheet=page.locator('#wizardDialog'),add=page.locator('#addWizard');
   const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
   for(const width of [360,390,412]){
    await page.setViewportSize({width,height:800});
    await nav.locator('[data-page=dashboard]').waitFor();
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),colorScheme);
    assert.equal(await nav.locator('button').count(),5);
    for(const button of await nav.locator('button').all()){
     await button.tap();
     assert.ok(await button.evaluate(el=>el.classList.contains('active')&&el.offsetWidth>=48&&el.offsetHeight>=48));
     assert.equal(await button.locator('svg').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
     assert.ok(await fits(),colorScheme+' overflow at '+width);
     await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
     assert.ok(await nav.evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-innerHeight)<1));
    }
    await nav.locator('[data-page=positions]').tap();
    assert.ok(await add.evaluate(el=>el.offsetHeight>=56&&el.offsetWidth>=56));
    await add.tap();
    await sheet.waitFor();
    assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&Math.abs(el.getBoundingClientRect().bottom-innerHeight)<1));
    const close=sheet.locator('#wizardClose');
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    assert.ok(await sheet.evaluate(el=>el.contains(document.activeElement)&&document.activeElement.id!=='wizardClose'));
    await page.keyboard.press('Tab');
    assert.ok(await close.evaluate(el=>el===document.activeElement&&el.offsetHeight>=48&&el.offsetWidth>=48));
    await page.setViewportSize({width,height:350});
    await sheet.locator('#wizardNext').scrollIntoViewIfNeeded();
    assert.ok(await sheet.locator('#wizardNext').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    assert.ok(await add.evaluate(el=>el===document.activeElement));
    await page.setViewportSize({width,height:800});
    await add.tap();
    const rect=await sheet.locator('.dialog-head').boundingBox();
    const x=rect.x+rect.width/2;
    await page.mouse.move(x,rect.y+2);
    await page.mouse.down();
    await page.mouse.move(x,rect.y+90,{steps:5});
    await page.mouse.up();
    await sheet.waitFor({state:'hidden'});
    assert.ok(await add.evaluate(el=>el===document.activeElement));
    await page.locator('#toast').evaluate(el=>{
     el.classList.remove('hidden');
     el.innerHTML='<button class="toast-undo">Rückgängig</button>';
    });
    assert.ok(await page.locator('.toast-undo').evaluate(el=>el.offsetHeight>=48&&el.getBoundingClientRect().bottom<=document.getElementById('mobileNav').getBoundingClientRect().top));
    await page.locator('#toast').evaluate(el=>{el.replaceChildren();el.classList.add('hidden');});
   }
   await page.setViewportSize({width:1280,height:800});
   assert.ok(await nav.isHidden()&&await fits());
   await page.locator('#sidebarNav [data-page=dashboard]').press('Enter');
   assert.ok(await page.locator('#dashboardPage').isVisible());
  }finally{await page.close();}
 }
}

// The populated holdings header filters the list directly. It fits the three
// rows of controls instead of reserving the height of a monetary summary.
export async function assertCompactHoldingsHeader(page){
 const layout=await page.evaluate(()=>{
  const rect=selector=>document.querySelector(selector).getBoundingClientRect();
  const head=rect('#mobileHeader'),css=getComputedStyle(document.querySelector('#mobileHeader'));
  const top=rect('#mobileContext .summary-line'),bar=rect('#mobileContext .position-count-bar');
  const legend=rect('#mobileContext .position-legend'),nav=rect('#mobileNav');
  return {
   insetTop:top.top-head.top-parseFloat(css.paddingTop),
   insetBottom:head.bottom-legend.bottom-parseFloat(css.paddingBottom),
   ordered:top.height>0&&top.bottom<=bar.top&&bar.height>0&&bar.bottom<=legend.top&&legend.height>0,
   inside:[top,bar,legend].every(row=>row.left>=head.left-1&&row.right<=head.right+1),
   clear:head.top>=0&&head.bottom<=rect('#mainContent').top+1&&head.bottom<nav.top,
   fixed:getComputedStyle(document.querySelector('#mobileNav')).position==='fixed'&&
    nav.height>=48&&Math.abs(nav.bottom-innerHeight)<=1,
   overflow:document.documentElement.scrollWidth-innerWidth
  };
 });
 assert.ok(Math.abs(layout.insetTop)<=1&&Math.abs(layout.insetBottom)<=1&&layout.ordered&&
  layout.inside&&layout.clear&&layout.fixed&&layout.overflow<=1,JSON.stringify(layout));
}
