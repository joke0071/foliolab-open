import {selectCSVFormat} from './csv-format-browser-fixture.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:844}});
const ISIN='IE00BK5BQT80';
const depotCSV=[
 'Buchtag;Valuta;ISIN;Bezeichnung;Nominal;Buchungsinformationen;TA-Nr.;Kurs;Depot',
 '20.10.2026;21.10.2026;'+ISIN+';ETF;2;ORDER Kauf;4711;100,25;123'
].join('\n');
const accountCSV=[
 'Buchungstag;Valuta;Zahlungspfl.;Buchungsinformationen;TA.Nr.;Betrag',
 '20.10.2026;21.10.2026;AT123;ORDER Kauf '+ISIN+';4711;-201,50'
].join('\n');
const files=[
 {name:'depot.csv',mimeType:'text/csv',buffer:Buffer.from(depotCSV)},
 {name:'konto.csv',mimeType:'text/csv',buffer:Buffer.from(accountCSV)}
];
try{
 await page.goto('http://127.0.0.1:4173/');
 const ids=await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel();
  const f=createProvider({name:'Flatex Österreich'}),o=createProvider({name:'Anderer Broker'});
  m.providers.push(f,o);
  const fdep=createAccount({providerId:f.id,name:'Wertpapierdepot',type:'securities'},m);
  const odep=createAccount({providerId:o.id,name:'Anderes Depot',type:'securities'},m);
  m.accounts.push(fdep,odep);
  const p=createPosition({providerId:f.id,accountId:fdep.id,kind:'etf',name:'VWCE',isin:'IE00BK5BQT80',quantity:0,price:100},m);
  const q=createPosition({providerId:o.id,accountId:odep.id,kind:'etf',name:'VWCE anderer Broker',isin:'IE00BK5BQT80',quantity:0,price:100},m);
  m.positions.push(p,q);persist(m);
  return {fdep:fdep.id,p:p.id,q:q.id};
 });
 await page.reload();
 const nav=await page.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav';
 await page.locator(nav+' [data-page="bookings"]').click();
 await page.locator('#openCSVImport').click();await selectCSVFormat(page,'flatex');
 await page.locator('#csvFile').setInputFiles(files);
 await page.locator('#csvBrokerAccount').waitFor();
 await page.locator('#csvDownloadAudit').waitFor({state:'visible'});
 const downloadAwait=page.waitForEvent('download');
 await page.locator('#csvDownloadAudit').click();
 const auditFile=await downloadAwait;
 assert.equal(auditFile.suggestedFilename(),'FolioLab-Flatex-Pruefbericht.csv');
 await page.locator('#csvBrokerAccount').selectOption(ids.fdep);
 await page.locator('#csvBrokerSettlement details').first().waitFor();
 const beforeEUR=await page.locator('#csvBrokerSettlement').textContent();
 assert.match(beforeEUR,/Währung der Kontoumsätze/);
 assert.doesNotMatch(beforeEUR,/Differenz -1 EUR/);
 await page.locator('#csvBrokerAmountsEUR').check();
 const confirmed=await page.locator('#csvBrokerSettlement').textContent();
 assert.match(confirmed,/Differenz -1 EUR/);
 assert.match(confirmed,/nicht aufteilbar/);
 assert.match(confirmed,/Kontoumsätze nach CSV-Kontoreferenz/);
 assert.match(confirmed,/AT123/);
 assert.match(confirmed,/Abflüsse 201.5 EUR/);
 assert.match(confirmed,/wird keinem FolioLab-Guthaben automatisch zugeordnet/);
 await page.locator('#csvBrokerConfirm').check();
 await page.waitForFunction(()=>document.querySelector('#csvReview')?.textContent.includes('1 bereit'));
 assert.equal(await page.locator('#saveDialog').isDisabled(),true,'Flatex Beta requires a local backup before save');
 const backupDownload=page.waitForEvent('download');
 await page.locator('#csvBackupNow').click();
 const backupFile=await backupDownload;
 assert.match(backupFile.suggestedFilename(),/^FolioLab-Backup-vor-Flatex-\d{4}-\d{2}-\d{2}\.json$/);
 assert.match(await page.locator('#csvReview').textContent(),/depot\.csv, Zeile 2/);
 assert.equal(await page.locator('#saveDialog').isDisabled(),false);
 await page.locator('#saveDialog').click();await page.waitForFunction(()=>!document.getElementById('saveDialog').disabled);
 await page.waitForFunction(id=>{const m=JSON.parse(localStorage.getItem('foliolab-open-v1')||'{}');return m.positions?.find(x=>x.id===id)?.quantityExact==='2';},ids.p);
 const m=await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')));
 assert.equal(m.positions.find(x=>x.id===ids.p).quantityExact,'2');
 assert.equal(m.positions.find(x=>x.id===ids.p).costBasisExact,null,'Missing documented charges cannot yield a trusted tax basis');
 assert.equal(m.positions.find(x=>x.id===ids.q).quantityExact,'0');
 assert.equal(m.bookings.length,1);
 assert.equal(m.externalCashFlows.length,0);
 await page.locator('#openCSVImport').click();await selectCSVFormat(page,'flatex');
 await page.locator('#csvFile').setInputFiles(files);
 await page.locator('#csvBrokerAccount').selectOption(ids.fdep);
 await page.locator('#csvBrokerConfirm').check();
 await page.waitForFunction(()=>document.querySelector('#csvReview')?.textContent.includes('1 bereits vorhanden'));
 assert.equal(await page.locator('#saveDialog').isDisabled(),true);
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#cancelDialog').click();
 console.log('Flatex mobile browser: custody scope, statement quarantine, atomic import, repeated import PASS');
}finally{await browser.close();}
