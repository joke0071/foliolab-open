// Same synthetic originals, different tasks. Stop before any confirmation or backup.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {depot,flatexCash,bittr,ledger} from './p0-multi-csv-fixture.mjs';

const files=[depot,flatexCash,bittr,ledger('Ledger.csv',[{'Operation Amount':'0.0248'}])];
const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
async function run(width,detail){
 const context=await browser.newContext({viewport:{width,height:width===320?568:844},isMobile:true,hasTouch:true,locale:'de-AT',serviceWorkers:'block'});
 const errors=[],pickers=[];
 await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(url.origin===origin&&req.method()==='GET'&&/^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)&&existsSync(path))return route.fulfill({path});
  errors.push(path);return route.abort();
 });
 const page=await context.newPage(),el=s=>page.locator(s),tap=s=>el(s).tap();
 page.setDefaultTimeout(8000);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('filechooser',f=>pickers.push(f));
 page.on('download',()=>errors.push('unexpected download'));
 await page.addInitScript(()=>{
  window.writes=0;
  const tx=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode){
   if(mode==='readwrite')window.writes++;
   return tx.apply(this,arguments);
  };
 });
 const pristine=async()=>assert.deepEqual(await page.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{return [await readPortfolioRecord(db),window.writes];}finally{db.close();}
 }),[null,0]);
 const fits=async()=>assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#dialogFields')]
  .every(n=>n.scrollWidth<=n.clientWidth+1)));
 try{
  await page.goto(origin);
  await page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await pristine();
  const opener=detail?'#detailedCSVReview':'#dashboardAddAsset';
  if(detail){
   await tap('#mobileNav [data-page=more]');await tap('#sectionNav [data-section=moreData]');await tap('#dataImportTools>summary');
   assert.match(await el(opener).innerText(),/bestehende Konten und Wallets/);await fits();
  }
  await tap(opener);
  if(detail){
   assert.equal(await el('#dialogTitle').innerText(),'Belege zuordnen');
   assert.equal(await el('#saveDialog').innerText(),'Übernehmen');assert.ok(await el('#saveDialog').isDisabled());
   const intro=el('#dialogFields>.dialog-intro');
   assert.match(await intro.innerText(),/bestehende Konten und Depots.*verifizierte Wallet.*Erstimport.*Buchungen.*CSV importieren/);
   assert.ok(await intro.evaluate(p=>p.getBoundingClientRect().bottom<=document.querySelector('#csvFile').getBoundingClientRect().top));
   assert.equal(await el('#csvSource').inputValue(),'preview');await fits();
  }
  assert.equal(pickers.length,0);
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),tap(detail?'#csvFile':'#setupDialog [data-setup=csv]')]);
  assert.equal(await picker.element().getAttribute('id'),'csvFile');await picker.setFiles(files);
  if(detail){
   await el('#flatexNativeBindings>summary').waitFor();
   assert.match(await el('#csvAnalysisStatus').innerText(),/4 von 4 Dateien erkannt · 6 Quellzeilen/);
   assert.match(await el('[data-shared=bitcoin]').innerText(),/keine Bitcoin-Wallet/);
   assert.match(await el('[data-shared=flatex]').innerText(),/fehlt ein passendes Flatex-Depot.*fehlt ein passendes Flatex-Konto/s);
   assert.match(await el('#flatexNativeBindings>summary').innerText(),/0 von 2 bestätigt/);
   assert.equal(await el('[data-shared-btc=wallet] option').count(),1);
   assert.deepEqual(await el('[data-flatex-binding-account]').evaluateAll(list=>list.map(e=>e.options.length)),[1,1]);
   const backup=el('[data-shared=backup]');
   assert.ok(await backup.isDisabled()&&await el('#saveDialog').isDisabled());
   await page.evaluate(()=>document.fonts.ready);await fits();
   assert.ok(await backup.evaluate(b=>b.offsetWidth>0&&b.scrollWidth<=b.clientWidth+1&&b.scrollHeight<=b.clientHeight+1));
   console.log(width,'Dialog und Backup-Button (px)',await backup.evaluate(b=>[b.closest('#dialogFields').clientWidth,b.closest('#dialogFields').scrollWidth,b.offsetWidth]));
   await tap('[data-shared=simulate]');
   await el('[data-shared=status]').filter({hasText:'Keine Übernahme: Eine konfigurierte Bitcoin-Wallet auswählen.'}).waitFor();
   assert.ok(await backup.isDisabled()&&await el('[data-shared=approve]').isDisabled()&&await el('#saveDialog').isDisabled());
   assert.equal(await el('[data-csv-summary]').count(),0);
  }else{
   await el('[data-csv-summary]').waitFor();
   assert.equal(await el('[data-csv-summary]').count(),1);
   assert.match(await el('#csvReviewStatus').textContent(),/10 neue Buchungen · 1 ergänzter Gegenbeleg · 1 verknüpfter Transfer · 0 offene Prüfgruppen · 0 offene Einzelbefunde/);
   assert.ok(await el('#sharedImportHost').isHidden()&&await el('#saveDialog').isEnabled());
  }
  assert.equal(await el('dialog[open]').count(),1);await fits();await pristine();
  if(detail)page.once('dialog',async d=>{if(!/verwerfen/i.test(d.message()))errors.push(d.message());await d.accept();});
  await tap('#cancelDialog');await el('#editDialog').waitFor({state:'hidden'});
  await page.waitForFunction(selector=>document.activeElement===document.querySelector(selector),opener);
  await pristine();assert.equal(pickers.length,1);assert.deepEqual(errors,[]);
  console.log('PASS',width,detail?'Belegzuordnung':'Erstimport');
 }finally{await context.close();}
}
try{for(const width of [320,390])for(const detail of [false,true])await run(width,detail);}
finally{await browser.close();}
