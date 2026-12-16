import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:680},serviceWorkers:'block'});
  const errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/coinmarketcap|cnn\.com/i.test(r.url()))external.push(r.url());});
  await page.route('**/api/market',route=>route.fulfill({json:{version:1,rows:[]}}));
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return await readUnverifiedRecord(db);}finally{db.close();}
  });
  const panel=page.locator('#localIndex'),consent=panel.getByRole('checkbox'),output=panel.getByRole('status');
  const choose=panel.getByRole('button'),file=panel.locator('[type=file]');
  const open=async()=>{
   await page.locator('#marketInfoToggle').click();
   await panel.locator('summary').press('Enter');
   await consent.waitFor();
   assert.equal(await choose.isDisabled(),true);
   assert.equal(await output.textContent(),'');
  };
  await page.goto(process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/');
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.locator('[data-overview-mode=market]').click();
  await open();
  const before=await record(),now=Date.now();
  assert.equal(before,null,'Opening the local index must not create a portfolio');
  const upload=buffer=>file.setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer});
  const sample=value=>Buffer.from(JSON.stringify({
   data:{value,value_classification:'Synthetic',update_time:new Date(now-60000).toISOString()},
   status:{timestamp:new Date(now-1000).toISOString(),error_code:'0'}
  }));
  await page.context().setOffline(true);
  await consent.press('Space');
  const picker=page.waitForEvent('filechooser');
  await choose.press('Enter');
  await (await picker).setFiles({name:'synthetic.json',mimeType:'application/json',buffer:sample(0)});
  await output.getByText('CoinMarketCap · 0 / 100').waitFor();
  assert.equal(await output.locator('time').count(),3);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await upload(sample(100));
  await output.getByText(/widersprüchlich/).waitFor();
  assert.equal(await output.locator('time').count(),0);
  await upload(Buffer.alloc(16385));
  await output.getByText(/größer/).waitFor();
  await consent.uncheck();
  assert.equal(await output.textContent(),'');
  await consent.check();
  await upload(sample(100));
  await output.getByText('CoinMarketCap · 100 / 100').waitFor();
  const equity=page.locator('#localEquityIndex'),points=equity.getByRole('status');
  const mood=page.locator('#marketGrid'),original=await mood.innerText();
  const compare=buffer=>equity.locator('[type=file]').setInputFiles({name:'local.json',mimeType:'application/json',buffer});
  const equityData=value=>Buffer.from(JSON.stringify({source:'CNN',indicator:'Fear & Greed Index',
   observedAt:new Date(now-120000).toISOString(),value}));
  await equity.locator('summary').press('Enter');
  assert.ok(await equity.getByRole('button').isDisabled());
  await equity.getByRole('checkbox').press('Space');
  await compare(sample(0));
  await points.getByText(/ungültig/).waitFor();
  await compare(equityData(0));
  await points.getByText('CNN · eigene Angabe · 0 / 100').waitFor();
  assert.equal(await points.locator('time').count(),2);
  assert.equal(await points.locator('time').nth(0).getAttribute('datetime'),new Date(now-120000).toISOString());
  assert.ok(await equity.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await compare(equityData(100));
  await points.getByText(/widersprüchlich/).waitFor();
  assert.equal(await points.locator('time').count(),0);
  await equity.getByRole('checkbox').uncheck();
  assert.equal(await points.textContent(),'');
  await equity.getByRole('checkbox').check();
  await compare(equityData(100));
  await points.getByText('CNN · eigene Angabe · 100 / 100').waitFor();
  assert.equal(await mood.innerText(),original);
  assert.equal(await output.locator('strong').textContent(),'CoinMarketCap · 100 / 100');
  // Hold the actual File read until after revocation. A late result must stay invisible.
  await page.evaluate(()=>{
   const read=File.prototype.arrayBuffer;
   File.prototype.arrayBuffer=function(){
    File.prototype.arrayBuffer=read;
    const bytes=read.call(this);
    return new Promise(resolve=>{window.finishRead=async()=>{resolve(await bytes);await Promise.resolve();};});
   };
  });
  await upload(sample(100));
  await page.waitForFunction(()=>typeof window.finishRead==='function');
  await consent.uncheck();
  await consent.check();
  await page.evaluate(()=>window.finishRead());
  assert.equal(await output.textContent(),'');
  await page.keyboard.press('Escape');
  await page.locator('#marketInfo').waitFor({state:'hidden'});
  await panel.locator('summary').waitFor({state:'hidden'});
  await open();
  assert.equal(await equity.locator('[role=status]').textContent(),'');
  assert.equal(await equity.locator('[type=checkbox]').isChecked(),false);
  assert.deepEqual(await record(),before);
  await page.context().setOffline(false);
  await page.reload();
  await page.locator('[data-overview-mode=market]').click();
  await open();
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log(engine+' local index offline and reset PASS');
 }finally{await browser.close();}
}
