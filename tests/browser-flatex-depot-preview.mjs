// Run against the local app on port 4173 with Playwright.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {twoFixture} from './flatex-two-fill-fixture.mjs';

const browser=await chromium.launch();
const isin='IE00SYNTH001',start='1999-01-01',end='1999-01-03';
const config={method:'securities',start,end,opening:{[isin]:'1'},closing:{[isin]:{quantity:'3',price:'12'}},
 prices:{[isin]:[[start,10],['1999-01-02',11]]}};
const buy={5:'1',7:'Ausführung ORDER Kauf '+isin+' 123',8:'A',9:'10'};
const other={...buy,7:'Ausführung ORDER Kauf '+isin+' 124',8:'B'};
const csv=(name,rows)=>({name,mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('depot',rows))});
const a=csv('a.csv',Array(500).fill(buy)),b=csv('b.csv',[buy,other]);
try{
 for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const storage=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return [await readPortfolioRecord(db),{...localStorage}];}finally{db.close();}
  });
  const run=async(files,options=config)=>{
   await page.setInputFiles('#depotConfig',{name:'config.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(options))});
   await page.setInputFiles('#depotFiles',files);
   assert.equal(await page.locator('#depotResult .chart-plot').count(),0);
   await page.click('#depotCheck');
   await page.locator('#depotStatus').filter({hasText:/gestoppt|Kalendertage/}).waitFor();
   return page.innerText('#depotStatus');
  };
  await page.goto('http://127.0.0.1:4173/');
  await ready();
  await page.evaluate(async model=>{
   await navigator.serviceWorker.ready;
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const s=new PortfolioStorage();await s.initialize();await s.save(model);s.close();
  },twoFixture().model);
  await page.reload();await ready();
  const before=await storage();
  assert.ok(before[0]);
  await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
  assert.equal(await page.locator('#bookingsPage #openDepotPreview').count(),0);
  assert.equal(await page.getByRole('button',{name:'Flatex-Depot importieren',includeHidden:true}).count(),0);
  const csvImport=page.getByRole('button',{name:'CSV importieren',exact:true});
  const chooser=page.waitForEvent('filechooser');
  await csvImport.click();
  assert.equal(await page.innerText('#dialogTitle'),'CSV importieren');
  await (await chooser).setFiles(b);
  assert.match(await page.locator('[data-csv-summary]').innerText(),/Format erkannt · flatex/i);
  await page.click('#cancelDialog');
  assert.ok(await page.locator('#editDialog').isHidden());
  assert.deepEqual(await storage(),before);
  await page.locator('#mobileNav [data-page=more]:visible,#sidebarNav [data-page=more]:visible').click();
  await page.locator('#sectionNav [data-section=moreSources]').click();
  const requests=[];
  const track=r=>requests.push([r.method(),r.url()]);
  const entry=page.locator('#csvHistory > summary');
  const skip=page.locator('#csvHistory').getByRole('button',{name:'Überspringen',exact:true});
  const focused=locator=>locator.evaluate(el=>el===document.activeElement&&el.getClientRects().length>0);
  const backToSources=async()=>{
   await page.setInputFiles('#depotFiles',b);
   assert.equal(await page.locator('#depotFiles').evaluate(el=>el.files.length),1);
   await page.goBack();
   await page.waitForSelector('#depotPreview',{state:'detached',timeout:5000});
   assert.equal(new URL(page.url()).hash,'#moreSources');
   assert.ok(await page.locator('#editDialog').isHidden());
   const sources=page.locator('#sectionNav [data-section=moreSources][aria-current=page]');
   assert.ok(await sources.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const center=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    return el===document.activeElement&&rect.top>=0&&rect.bottom<=innerHeight&&el.contains(center);
   }),'Browser Back should focus the visible Quellen tab at '+width);
   assert.deepEqual(await storage(),before);
  };
  await entry.press('Enter');
  assert.match(await page.innerText('#csvHistory'),/Depot-CSV.*Konto-CSV ist optional.*Cash-Abgleich.*verarbeitet keine Konto-CSV/s);
  assert.match(await page.innerText('#csvHistory'),/keine Exporte von Kraken oder Bitpanda/);
  await skip.press('Enter');
  assert.ok(await focused(entry));
  assert.equal(await page.locator('#editDialog').isVisible(),false);
  assert.deepEqual(await storage(),before);
  await entry.press('Enter');
  const preview=page.locator('#csvHistory').getByRole('button',{name:'Flatex-Vorschau öffnen',exact:true});
  assert.equal(await page.locator('#openDepotPreview').count(),1);
  const open=async()=>{
   await entry.click();
   await preview.click();
  };
  // Let the new view render (including its favicon) before measuring dialog requests.
  await preview.scrollIntoViewIfNeeded();
  await preview.press('Enter');
  page.on('request',track);
  assert.ok(await focused(page.locator('#dialogTitle')));
  assert.match(await page.innerText('#depotPreview'),/verarbeitet keine Konto-CSV/);
  assert.ok(await page.locator('#saveDialog').isHidden());
  assert.deepEqual(await page.locator('#depotPreview input').evaluateAll(fields=>fields.map(f=>f.id)),['depotFiles','depotConfig']);
  await page.click('#depotCheck');
  assert.match(await page.innerText('#depotStatus'),/config.json/);
  assert.match(await run([a,b]),/3 Kalendertage/);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#depotPreview',{state:'detached'});
  assert.ok(await focused(preview));
  page.off('request',track);
  assert.deepEqual(await storage(),before);
  assert.deepEqual(requests,[]);
  await preview.press('Enter');
  await backToSources();
  await open();
  assert.equal(await page.locator('#depotFiles').evaluate(el=>el.files.length),0);
  await backToSources();
  await open();
  page.on('request',track);
  assert.match(await run([a]),/500 Zeilen.*gestoppt.*Bestandsabweichung/);
  for(const files of [[a,b],[b,a],[a,b,b]]){
   assert.match(await run(files),/3 Kalendertage/);
   assert.match(await page.innerText('#depotResult'),/36,00/);
   const plot=page.locator('#depotResult .chart-plot');
   await plot.press('ArrowLeft');
   assert.ok(await plot.locator('.chart-tooltip').isVisible());
   assert.ok(await page.locator('#editDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  assert.match(await run([b,csv('c.csv',[{...buy,9:'9'}])]),/TA-Nr/);
  assert.match(await run([b],{...config,prices:{}}),/Kurs fehlt/);
  assert.equal(await page.locator('#depotResult .chart-plot').count(),0);
  await page.click('#cancelDialog');
  await page.waitForSelector('#depotPreview',{state:'detached'});
  assert.ok(await focused(preview));
  page.off('request',track);
  assert.deepEqual(requests,[]);
  assert.deepEqual(await storage(),before);
  await preview.click();await run([a,b]);
  await page.reload();await ready();
  assert.deepEqual(await storage(),before);
  await page.close();
 }
}finally{await browser.close();}
