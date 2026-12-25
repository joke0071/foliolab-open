import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {base,charts,cleanupEntries,localEntry,markers,model,monitor} from './ux06-start-fixture.mjs';

// Checkout only. Ordinary viewports work in all three engines without mobile emulation.
const engines={chromium,firefox,webkit};
const selected=(process.env.LOADING_ENGINES??'chromium').split(',').map(name=>name.trim());
for(const name of selected)assert.ok(Object.hasOwn(engines,name),'Unknown LOADING_ENGINES entry: '+name);

async function check(browser,engine,viewport,entry){
 const context=await browser.newContext({viewport,serviceWorkers:'block'});
 const errors=[];
 try{
  const page=await context.newPage(),body=page.locator('body'),total=page.locator('#totalValue');
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base)&&!url.startsWith(base+'api/'))return route.continue();
   errors.push('unexpected request');return route.abort();
  });
  await page.addInitScript(monitor,{pattern:markers.source,charts});
  const open=async url=>{
   await page.goto(url);
   await page.waitForFunction(()=>window.audit.ready>0&&document.getElementById('appStartup').hidden);
   assert.equal(await page.evaluate(()=>audit.ready),1);
   assert.equal(await page.locator('.startup-failed,.startup-delayed').count(),0);
  };
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  await open(base);
  await page.evaluate(async fixture=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),store=new PortfolioStorage();
   try{await store.initialize();await store.save(fixture);}finally{store.close();}
  },model);
  const saved=await record();

  // Positive control with the original entry and the same committed record.
  await open(base);
  const normal=await total.innerText();
  assert.match(normal,markers);
  assert.match(await body.ariaSnapshot(),markers);
  assert.match(await page.content(),/TEST-8462/);
  assert.equal(await page.locator('#previewToggle').count(),0);
  assert.deepEqual(await record(),saved);

  await open(entry);
  const reveal=page.getByRole('button',{name:'Aufdecken',exact:true});
  await reveal.waitFor();
  assert.ok(await reveal.evaluate(node=>node===document.activeElement));
  assert.ok(await page.locator('#maskedDashboard').isVisible());
  const snapshot=await body.ariaSnapshot();
  assert.match(snapshot,/button "Aufdecken"/);
  assert.doesNotMatch(snapshot,markers);
  assert.doesNotMatch(await body.innerText(),markers);
  assert.doesNotMatch(await page.content(),markers);
  assert.doesNotMatch(await page.locator('input,select,textarea').evaluateAll(nodes=>nodes.map(n=>n.value).join(' ')),markers);
  assert.equal(await page.locator(charts).count(),0);
  const audit=await page.evaluate(()=>window.audit);
  assert.ok(audit.neutral&&audit.locked&&audit.frames>0);
  assert.deepEqual(audit.leaks,[]);
  assert.deepEqual(await record(),saved);

  await page.keyboard.press('Enter');
  await total.waitFor();
  assert.equal(await total.innerText(),normal);
  assert.match(await body.ariaSnapshot(),markers);
  assert.match(await page.content(),/TEST-8462/);
  assert.deepEqual(await record(),saved);
  assert.deepEqual(await page.evaluate(()=>[audit.ready,audit.locked,audit.writes]),[1,false,[]]);
  assert.deepEqual(errors,[]);
  console.log(engine,browser.version(),viewport.width,'normal → neutral ready → Enter',normal,'revision',saved.revision);
 }finally{await context.close();}
}

try{
 const entry=localEntry(true);
 for(const engine of selected){
  const browser=await engines[engine].launch(engine==='chromium'?{executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE}:{});
  try{
   for(const viewport of [{width:390,height:844},{width:1440,height:900}])await check(browser,engine,viewport,entry);
  }finally{await browser.close();}
 }
}finally{cleanupEntries();}
