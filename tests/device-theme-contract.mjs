import assert from 'node:assert/strict';

// Exercise the actual settings controls against the priced portfolio from the UI suite.
export async function deviceThemeContract(page,nav,ready,engine,out){
 const mode=name=>page.locator('#deviceDisplay input[value='+name+']');
 const expectTheme=async(selection,theme)=>{
  await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
  assert.ok(await mode(selection).isChecked());
  assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),theme==='dark'?'#101319':'#f4f6fb');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),theme);
 };
 await page.setViewportSize({width:360,height:800});
 await page.emulateMedia({colorScheme:'light'});
 await nav('more');
 await page.locator('#sectionNav [data-section=moreAccounts]').click();
 assert.ok(await page.locator('#deviceDisplay').isVisible());
 await page.locator('#sectionNav [data-section=moreData]').click();
 await expectTheme('system','light');
 await page.evaluate(()=>{window.themeDocument=true;});
 const boxes=await page.locator('#deviceDisplay input').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
 assert.equal(boxes.length,3);
 assert.ok(boxes.every((r,i)=>r.width>=48&&r.height>=48&&(!i||boxes[i-1].right<=r.left+.01)),JSON.stringify(boxes));
 const fullscreen=page.locator('#toggleFullscreen');
 if(await fullscreen.isVisible()){
  const button=await fullscreen.boundingBox();
  assert.ok(button.x>=boxes[2].right&&Math.abs(button.y-boxes[0].top)<1);
 }
 await mode('system').focus();
 await page.keyboard.press('ArrowRight');
 await expectTheme('light','light');
 await page.emulateMedia({colorScheme:'dark'});
 await expectTheme('light','light');
 await mode('dark').click();
 await page.emulateMedia({colorScheme:'light'});
 await expectTheme('dark','dark');
 assert.ok(await page.evaluate(()=>window.themeDocument));
 // Observe the actual parsed shell, before DOMContentLoaded or app readiness
 // can mask a wrong initial theme on a device with the opposite OS preference.
 await page.addInitScript(()=>{
  const observer=new MutationObserver(()=>{
   if(!document.getElementById('appStartup'))return;
   observer.disconnect();
   window.themeAtStartup=[document.documentElement.dataset.theme,
    document.querySelector('meta[name=theme-color]')?.content,document.readyState];
  });
  observer.observe(document,{childList:true,subtree:true});
 });
 await page.reload();await ready();
 assert.deepEqual(await page.evaluate(()=>window.themeAtStartup),['dark','#101319','loading']);
 await expectTheme('dark','dark');
 await mode('system').click();
 await expectTheme('system','light');
 await nav('history');
 const plot=page.locator('#historyChart .chart-plot');
 await plot.waitFor();
 const series=plot.locator('.series-line,.series-dot').first();
 const line=async()=>series.evaluate(node=>[getComputedStyle(node).stroke,node.getAttribute('d')]);
 const [day,path]=await line();
 assert.ok(path&&await plot.isVisible());
 await page.emulateMedia({colorScheme:'dark'});
 await expectTheme('system','dark');
 const [night,after]=await line();
 assert.notEqual(night,day);
 assert.equal(after,path);
 await page.screenshot({path:out+'/'+engine+'-dark-chart.png'});
 await checkSticky(page);
 await nav('bookings');
 await page.setViewportSize({width:412,height:915});
 await page.locator('#addBooking').click();
 await page.locator('#bookingPriceWrap input').waitFor();
 await checkPlaceholder(page.locator('#bookingPriceWrap input'));
 await page.locator('#cancelDialog').click();
 await nav('more');
 for(const width of [360,412,768,1440]){
  await page.setViewportSize({width,height:width===360?800:900});
  const tabs=page.locator('#sectionNav a[data-section^=more]');
  assert.equal(await tabs.count(),4);
  assert.ok(await tabs.evaluateAll(links=>links.every(link=>{
   const r=link.getBoundingClientRect();
   return r.left>=0&&r.right<=innerWidth+.01&&r.height>=48&&link.scrollWidth<=link.clientWidth+1;
  })),engine+' More tabs '+width);
  await page.locator('#sectionNav [data-section=moreData]').click();
  const rows=page.locator(':is(#backupPasswordSetup,#dataImportTools,#googleDriveBackupSetup)>summary');
  const heights=await rows.evaluateAll(nodes=>nodes.map(n=>n.offsetHeight));
  assert.equal(heights.length,3);
  assert.ok(heights.every(h=>h>=48&&h===heights[0]),JSON.stringify(heights));
  await page.locator('#exportBackup').focus();
  await page.waitForFunction(()=>{
   const r=document.activeElement.getBoundingClientRect(),nav=document.getElementById('mobileNav');
   return document.activeElement.id==='exportBackup'&&r.top>=document.getElementById('sectionNav').getBoundingClientRect().bottom-1&&
    r.bottom<=(nav.offsetHeight?nav.getBoundingClientRect().top:innerHeight)+1;
  });
  if(width<=412){
   for(const section of ['moreData','moreSources']){
    if(section==='moreSources')await page.locator('#sectionNav [data-section=moreSources]').click();
    await checkSticky(page);
   }
   await page.locator('#catalogEntry>summary').click();
   const listings=page.locator('#securityCatalog .wizard-source-inline a');
   assert.ok(await listings.evaluateAll(links=>{
    const [xetra,nasdaq,other]=links.map(e=>e.getBoundingClientRect());
    return xetra.height>=48&&nasdaq.height>=48&&other.height>=48&&other.top>xetra.top&&
     (other.top===nasdaq.top||Math.abs(other.top-nasdaq.bottom-6)<.1);
   }));
   await page.locator('#catalogSheet [data-dialog-close]').click();
   await page.locator('#marketSettings>summary').click();
   for(const name of ['alphaVantageKey','marketstackKey']){
    const input=page.locator('#marketSettings input[name='+name+']');
    await checkPlaceholder(input);
    const eye=input.locator('..').locator('.credential-toggle');
    for(const type of ['password','text']){
     assert.equal(await input.getAttribute('type'),type);
     assert.ok(await input.evaluate(e=>{
      const s=getComputedStyle(e),eye=e.parentElement.querySelector('.credential-toggle').getBoundingClientRect();
      return eye.width>=48&&eye.height>=48&&e.getBoundingClientRect().right-parseFloat(s.paddingRight)<=eye.left-8;
     }));
     await eye.click();
    }
    assert.equal(await input.getAttribute('type'),'password');
   }
  }
  await page.locator('#sectionNav [data-section=moreAccounts]').click();
 }
 await page.emulateMedia({colorScheme:'light'});
 await expectTheme('system','light');
 console.log(engine+' · System/Hell/Dunkel, persistence, live SVG, focus and four More widths PASS');
}

async function checkPlaceholder(input){
 const metrics=await input.evaluate(e=>{
  const style=getComputedStyle(e),hint=getComputedStyle(e,'::placeholder');
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font=hint.fontWeight+' '+hint.fontSize+' '+hint.fontFamily;
  return {width:ctx.measureText(e.placeholder).width,space:e.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)};
 });
 assert.ok(metrics.width>0&&metrics.width<=metrics.space+1,JSON.stringify(metrics));
}

export async function checkSticky(page){
  const immediate=await page.evaluate(()=>{
   const nav=document.getElementById('sectionNav');
   window.scrollTo({top:Math.ceil(scrollY+nav.getBoundingClientRect().top)+1,behavior:'instant'});
   // The sticky edge can paint before the passive scroll handler runs.
   return getComputedStyle(nav).backgroundColor;
  });
  assert.match(immediate,/^rgb\(/,'opaque even on the first scroll frame');
  await page.waitForFunction(()=>{
   const nav=document.getElementById('sectionNav'),r=nav.getBoundingClientRect();
   return scrollY>0&&Math.abs(r.top)<1&&document.elementFromPoint(innerWidth/2,r.bottom-2)===nav;
  });
  assert.ok(await page.locator('#sectionNav').evaluate(n=>{
   const style=getComputedStyle(n);
   return parseFloat(style.paddingBottom)>=6&&style.borderBottomWidth==='0px'&&style.backgroundColor.startsWith('rgb(');
  }));
}
