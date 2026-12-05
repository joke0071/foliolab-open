import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import assert from 'node:assert/strict';
// The native Ledger read-only preview shares this CSV regression gate in all three engines.
import './browser-ledger-live.mjs';
import {readFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.FLH03_BASE_URL||'http://127.0.0.1:4173/';
const live=base.startsWith('https:'),useProxy=live&&Boolean(process.env.HTTPS_PROXY);
const engines={chromium,firefox,webkit};
for(const engine of (process.env.FLH03_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(useProxy?['--ignore-certificate-errors']:[])]:[],...(useProxy?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:844},ignoreHTTPSErrors:live}),p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 // No real financial/account data or external market services in this test.
 await ctx.route('**/*',route=>route.request().url().startsWith(base)||route.request().url().startsWith('blob:')?route.continue():route.abort());
 try{
  if(!live)await p.goto(base+'tests/storage-origin.html');
  await p.goto(base);
  await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await p.evaluate(async()=>{
   const root=new URL('.',location.href),{PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',root)),{blankModel,createProvider,createAccount,createPosition}=await import(new URL('src/model.js',root));
   const m=blankModel(),provider=createProvider({name:'Synthetic FLH03',type:'broker'});m.settings.autoRefresh=false;m.providers.push(provider);
   const account=createAccount({providerId:provider.id,name:'Test account',type:'checking'},m);m.accounts.push(account);
   m.positions.push(createPosition({providerId:provider.id,accountId:account.id,name:'Synthetic Cash',symbol:'A',kind:'cash',quantity:0,price:1},m));
   const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
  });
  await p.reload();
  const read=()=>p.evaluate(async()=>{const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',location.href));const s=new PortfolioStorage();try{const m=await s.initialize();return {m,revision:s.revision};}finally{s.close();}});
  const before=await read();
  const nav=()=>p.locator('#mobileNav [data-page="bookings"]').click();await nav();
  const row=(id,amount)=>({4:'Einzahlung Girokonto',5:id,6:amount});
  const rows=[row('A','10'),row('B','20'),row('C','60,12')];
  const files=[rows.slice(0,2),rows.slice(1)].map((entries,i)=>({name:'flatex-'+i+'.csv',mimeType:'text/csv',buffer:Buffer.from(nativeFlatexCSV('account',entries))}));
  const choose=async()=>{await p.locator('#openCSVImport').click();await p.locator('#csvFile').setInputFiles(files);await p.getByRole('button',{name:'Import übernehmen',exact:true}).waitFor();};
  await choose();
  assert.match(await p.locator('#csvReview').innerText(),/flatex/i);
  assert.deepEqual(await read(),before,'Preview never writes');
  await p.evaluate(readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')); 
  for(const width of [320,390,430,768,1024,1440]){
   await p.setViewportSize({width,height:900});
   const violations=await p.evaluate(async()=> (await axe.run(document.querySelector('#editDialog'))).violations);
   assert.deepEqual(violations,[],width+' axe');
   assert.ok(await p.evaluate(()=>document.querySelector('#editDialog').scrollWidth<=document.querySelector('#editDialog').clientWidth+1),width+' dialog overflow');
  }
  await p.setViewportSize({width:390,height:844});
  if(process.env.FLH03_SCREENSHOT)await p.screenshot({path:process.env.FLH03_SCREENSHOT,fullPage:true});
  await p.locator('#saveDialog').click();await p.waitForFunction(()=>!document.getElementById('editDialog').open);
  const committed=await read();assert.equal(committed.revision,before.revision+1);assert.equal(committed.m.bookings.length,3);assert.equal(committed.m.positions.find(pos=>pos.quantityExact==='90.12')?.quantityExact,'90.12');
  await p.locator('#undoBookingAction').click();await p.locator('#bookingUndo').waitFor({state:'hidden'});
  const undone=await read();assert.deepEqual(undone.m,before.m);assert.equal(undone.revision,committed.revision+1);
  await choose();await p.locator('#saveDialog').click();await p.waitForFunction(()=>!document.getElementById('editDialog').open);
  await p.reload();await nav();assert.equal(await p.locator('#undoBookingAction').isVisible(),true,'Durable rollback survives reload');
  const beforeReplay=await read();
  await p.locator('#openCSVImport').click();await p.locator('#csvFile').setInputFiles([...files].reverse());await p.locator('#bookingImportResult').getByText('Alles bereits importiert · 0 Änderungen').waitFor();
  const afterReplay=await read();assert.equal(afterReplay.revision,undone.revision+1);
  assert.deepEqual(afterReplay,beforeReplay);
  const delta=nativeFlatexCSV('account',[row('D','5')]);
  const atomic=await p.evaluate(async csv=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {inspectCSVBytes}=await import('/src/csv-intake.js');
   const {planBookingFileSelection}=await import('/src/shared-import.js');
   const doc=inspectCSVBytes(new TextEncoder().encode(csv),{name:'delta.csv'});
   const stores=[new PortfolioStorage(),new PortfolioStorage()];
   try{
    const models=await Promise.all(stores.map(store=>store.initialize()));
    const results=await Promise.allSettled(stores.map((store,i)=>store.save(planBookingFileSelection(models[i],[doc],{}).draft)));
    return results.filter(r=>r.status==='fulfilled').length;
   }finally{stores.forEach(store=>store.close());}
  },delta);
  assert.equal(atomic,1);const afterRace=await read();assert.equal(afterRace.m.bookings.length,4);assert.ok(afterRace.m.positions.some(pos=>pos.quantityExact==='95.12'));
  assert.deepEqual(errors,[]);console.log(engine+': FLH03 batch preview/6 widths/a11y/atomic commit/cancel/undo/reload/replay/CAS PASS'+(live?' (actual Pages; TLS inspection exception enabled)':''));
 }finally{await ctx.close();await browser.close();}
}

if(!live&&(process.env.FLH03_ENGINES||'chromium').split(',').includes('chromium'))await import('./browser-booking-quick-import.mjs');

if(!live){
 process.env.AP02_INTAKE_ONLY='1';
 process.env.UI_QUALITY_BASE=base;
 process.env.UI_QUALITY_ENGINES=process.env.FLH03_ENGINES||'chromium';
 await import('./browser-shared-import.mjs');
}
