import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 // Empty catalogs must not show four historical examples as suggestions.
 await page.locator('#wizardQuery').fill('Wor');
 assert.equal(await page.locator('#wizardMatches [data-wizard-pick]').count(),0);
 assert.match(await page.locator('#wizardMatches').innerText(),/Kein lokaler Katalog vorhanden/);
 await page.locator('#wizardCatalogManage').click();
 await page.locator('#securityCatalog').waitFor();
 assert.equal(await page.locator('#wizardDirectoryImport').isVisible(),true);

 // Mirror the actual T7 CSV layout (two-field metadata rows and 153 columns)
 // without committing an exchange-licensed production download to GitHub.
 const headers=Array.from({length:153},(_,i)=>'Field '+i);
 for(const [at,key] of [[0,'Product Status'],[1,'Instrument Status'],[2,'Instrument'],[3,'ISIN'],[7,'Mnemonic'],[8,'MIC Code'],[18,'Instrument Type'],[67,'Settlement Currency'],[129,'Currency']])headers[at]=key;
 const record=(name,isin,symbol,kind)=>{
  const cells=Array(153).fill('');
  cells[0]='Active';cells[1]='Active';cells[2]=name;cells[3]=isin;cells[7]=symbol;
  cells[8]='XETR';cells[18]=kind;cells[67]='EUR';cells[129]='EUR';
  return cells.join(';');
 };
 const rows=['Market:;XETR','Date Last Update:;22.10.2026',headers.join(';')];
 rows.push(record('Vanguard FTSE All-World UCITS ETF','IE00BK5BQT80','VWCE','ETF'));
 for(let i=0;i<6000;i++)rows.push(record('Example European Stock '+String(i).padStart(5,'0'),'DE'+String(1000000000+i),'ST'+i,'CS'));
 assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await page.locator('#pageTitle').innerText(),'Wertpapierkatalog');
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#wizardDirectoryImport').click()]);
 await chooser.setFiles({name:'t7-xetr-allTradableInstruments.csv',mimeType:'text/csv',buffer:Buffer.from(rows.join('\n'))});
 await page.waitForFunction(()=>document.querySelector('#wizardDirectoryStatus')?.textContent.includes('6'));
 await page.locator('#sectionParent').click();
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 await page.locator('#wizardQuery').fill('Wor');
 await page.locator('#wizardMatches [data-wizard-pick]').first().waitFor();
 assert.equal(await page.locator('#wizardMatches [data-wizard-pick]').count(),1);
 assert.match(await page.locator('#wizardMatches').innerText(),/Vanguard FTSE All-World/);
 await page.locator('#wizardQuery').fill('Example European Stock 01234');
 await page.locator('#wizardQuery').fill('Example European Stock 01234');
 await page.locator('#wizardMatches [data-wizard-pick="0"]').waitFor();
 assert.match(await page.locator('#wizardMatches').innerText(),/Example European Stock 01234/);
 await page.locator('#wizardMatches [data-wizard-pick="0"]').click();
 await page.locator('#wizardManual').click();
 assert.equal(await page.locator('#wizardCurrency').inputValue(),'EUR');
 assert.equal(await page.locator('#wizardSymbol').inputValue(),'ST1234');
 page.once('dialog',d=>d.accept()); // Discard unsaved selected listing.
 await page.locator('#wizardClose').click();
 await page.reload();
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 await page.locator('#wizardQuery').fill('ST5678');
 await page.locator('#wizardMatches [data-wizard-pick="0"]').waitFor();
 assert.match(await page.locator('#wizardMatches').innerText(),/Example European Stock 05678/);
 // Verify another source can be added without silently removing the Xetra catalogue.
 await page.locator('#wizardClose').click();
 await page.locator('#mobileNav [data-page="more"]').click();
 await page.locator('[data-section="moreSources"]').click();
 await page.locator('#catalogEntry>summary').click();
 await page.locator('#wizardDirectoryFile').setInputFiles({name:'nasdaqlisted.txt',mimeType:'text/plain',
 buffer:Buffer.from('Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares\n'+
  'AAPL|Apple Inc. Common Stock|Q|N|N|100|N|N\nQQQM|Invesco Nasdaq 100 ETF|Q|N|N|100|Y|N\n')});
 await page.locator('#wizardDirectoryStatus').getByText(/nasdaq/i).waitFor();
 await page.locator('#sectionParent').click();
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 await page.locator('#wizardQuery').fill('AAPL');
 await page.locator('#wizardMatches [data-wizard-pick="0"]').waitFor();
 assert.match(await page.locator('#wizardMatches').innerText(),/Apple Inc/);
 await page.locator('#wizardMatches [data-wizard-pick="0"]').click();
 assert.equal(await page.locator('#wizardCurrency').inputValue(),'','No imaginary currency from Nasdaq directory');
 page.once('dialog',d=>d.accept()); // Discard unsaved selected listing.
 await page.locator('#wizardClose').click();
 await page.reload();
 await page.locator('#mobileNav [data-page="positions"]').click();
 await page.locator('#addWizard').click();
 await page.locator('#wizardQuery').fill('ST5678');
 await page.locator('#wizardMatches [data-wizard-pick="0"]').waitFor();
 assert.match(await page.locator('#wizardMatches').innerText(),/Stock 05678/);
 const catalogs=await page.evaluate(()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('foliolab-open-reference-catalog-v1');
  req.onsuccess=()=>{
   const db=req.result,g=db.transaction('catalogs').objectStore('catalogs').getAll();
   g.onsuccess=()=>{resolve(g.result.filter(c=>c.format==='security-directory-v1').map(c=>c.entries.length));db.close();};
   g.onerror=()=>reject(g.error);
  };req.onerror=()=>reject(req.error);
 }));
 assert.deepEqual(catalogs.sort((a,b)=>a-b),[2,6001]);
 const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1'))||{positions:[]});
 assert.equal(state.positions.length,0);
 for(const width of [320,390,430,768,1024,1280,1440]){
  await page.setViewportSize({width,height:830});
  const over=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  assert.ok(over<=1,'Horizontal page overflow at '+width+': '+over);
 }
 await page.goto('http://127.0.0.1:4173/?page=more#securityCatalogHeading');
 await page.locator('#catalogEntry.section-current[open]').waitFor();
 assert.equal(await page.locator('#sectionNav [aria-current=location]').getAttribute('data-section'),'moreSources');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'pageTitle');
 await page.locator('#wizardDirectoryFile').setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
 await page.locator('#wizardDirectoryStatus').getByText(/Katalogimport:/).waitFor();
 await page.locator('#sectionParent').press('Enter');
 await page.waitForFunction(()=>document.activeElement===document.querySelector('#catalogEntry>summary'));
 console.log('SECURITY CATALOG: 6001 Xetra rows, Nasdaq TXT, currency provenance, persistence and 320-1440px PASS');
}finally{await browser.close();}
