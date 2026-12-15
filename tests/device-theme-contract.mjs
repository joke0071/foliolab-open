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
 await expectTheme('system','light');
 await page.evaluate(()=>{window.themeDocument=true;});
 const boxes=await page.locator('#deviceDisplay input').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
 assert.equal(boxes.length,3);
 assert.ok(boxes.every((r,i)=>r.width>=48&&r.height>=48&&(!i||boxes[i-1].right<=r.left+.01)),JSON.stringify(boxes));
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
  await page.locator('#exportBackup').focus();
  await page.waitForFunction(()=>{
   const r=document.activeElement.getBoundingClientRect(),nav=document.getElementById('mobileNav');
   return document.activeElement.id==='exportBackup'&&r.top>=document.getElementById('sectionNav').getBoundingClientRect().bottom-1&&
    r.bottom<=(nav.offsetHeight?nav.getBoundingClientRect().top:innerHeight)+1;
  });
  await page.locator('#sectionNav [data-section=moreAccounts]').click();
 }
 await page.emulateMedia({colorScheme:'light'});
 await expectTheme('system','light');
 console.log(engine+' · System/Hell/Dunkel, persistence, live SVG, focus and four More widths PASS');
}
