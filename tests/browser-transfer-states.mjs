import {bookingTransferBrowserContract} from './booking-transfer-browser-contract.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction,previewTransferMatch,confirmTransferMatch} from '../src/transactions.js';
import {setArchivePresentation} from '../src/booking-history.js';
import {transferFixture} from './transfer-matching-fixture.mjs';
const base=process.env.TRANSFER_STATE_BASE||'http://127.0.0.1:4173/',live=base.startsWith('https:'),proxy=live&&process.env.HTTPS_PROXY;
const report={base,scope:'C1 transfer choice and empty states; financial matching unchanged',engines:[]};mkdirSync('artifacts/gates',{recursive:true});
function cashModel({out=false,incoming=false,currency='EUR',date='2026-01-02'}={}){
 const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'p',name:'Synthetic bank'}));
 for(const [id,c]of [['a','EUR'],['b',currency]]){m.accounts.push(createAccount({id,providerId:'p',name:'Konto '+id,type:'savings',currency:c},m));m.positions.push(createPosition({id:'cash-'+id,providerId:'p',accountId:id,name:'Guthaben '+id,kind:'cash',currency:c,quantity:id==='a'?1000:0,price:1,fxRate:0.9},m));}
 if(out)executeTransaction(m,{id:'out',positionId:'cash-a',type:'withdraw',date:'2026-01-01',quantity:100,feeEUR:0,taxEUR:0});
 if(incoming)executeTransaction(m,{id:'in',positionId:'cash-b',type:'deposit',date,quantity:100,fxRate:0.9,feeEUR:0,taxEUR:0});return m;
}
for(const engine of (process.env.TRANSFER_STATE_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:560},ignoreHTTPSErrors:live}),p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await ctx.addInitScript({content:readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')});
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const record=()=>p.evaluate(async()=>{const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}});
 const seed=async m=>{m.settings.autoRefresh=false;await p.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},m);await p.reload();await ready();};
 const bookings=async()=>p.locator((await p.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav')+' [data-page=bookings]').click();
 const open=async()=>{await bookings();await clickDisclosed(p.locator('[data-action=transfer-matching]'));await p.locator('#transferMatchingDialog[open]').waitFor();};
 const d=p.locator('#transferMatchingDialog'),el=k=>d.locator('[data-transfer="'+k+'"]');
 const scan=async label=>{await p.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));});assert.deepEqual(await p.evaluate(async()=>(await axe.run(document.getElementById('transferMatchingDialog'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))),[],label);assert.equal(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,label+' dialog overflow');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));};
 try{
  await p.goto(base);await ready();const scans=[];
  const blankBefore=await record();
  for(const width of [320,390,430,768,1440]){
   await p.setViewportSize({width,height:560});await bookings();
   assert.equal(await p.locator('#sectionNav').isVisible(),false,'no booking subtabs before the first entry');
   assert.equal(await p.locator('#bookingTransferAction').isVisible(),false);
   assert.ok(await p.locator('#bookingList #addBooking').isVisible());
   assert.equal(await d.isVisible(),false);
  }
  assert.deepEqual(await record(),blankBefore);
  const securitiesOnly=blankModel();
  securitiesOnly.providers.push(createProvider({id:'p',name:'Synthetic broker',type:'broker'}));
  securitiesOnly.accounts.push(createAccount({id:'depot',providerId:'p',name:'Synthetic depot',type:'securities'},securitiesOnly));
  securitiesOnly.positions.push(createPosition({id:'etf',providerId:'p',accountId:'depot',name:'Synthetic ETF',kind:'etf',quantity:0,price:100},securitiesOnly));
  executeTransaction(securitiesOnly,{positionId:'etf',type:'deliver_in',date:'2026-01-02',quantity:1});
  for(const [label,m]of [['no cash account',securitiesOnly],['cash without outgoing',cashModel({incoming:true})]]){
   await seed(m);const before=await record();
   for(const width of [320,390,430,768,1440]){await p.setViewportSize({width,height:560});await open();assert.equal(await el('form').isVisible(),false);assert.equal(await el('approval').isVisible(),false);assert.equal(await el('footer').isVisible(),false);assert.equal(await el('confirmed-section').isVisible(),false);assert.doesNotMatch(await el('empty-message').innerText(),/unten einsehbar/,'never reference a nonexistent confirmed section');assert.equal(await el('create').isVisible(),true);assert.ok(await d.evaluate(e=>e.getBoundingClientRect().height<=380),'compact empty height');await scan(label+width);scans.push({label,width,height:560});if(width===390&&engine==='chromium')await p.screenshot({path:'artifacts/gates/c1-'+label.replaceAll(' ','-')+'.png'});await p.keyboard.press('Escape');assert.equal(await p.locator('[data-action=transfer-matching]').evaluate(e=>e===document.activeElement),true);assert.deepEqual(await record(),before);}
   await p.setViewportSize({width:320,height:360});await open();await el('close').focus();assert.equal(await el('close').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),true);await scan(label+' short');await p.keyboard.press('Escape');
   if(label==='cash without outgoing'){await open();await p.locator('#addBooking').evaluate(e=>e.disabled=true);await el('create').click();assert.equal(await d.isVisible(),true);assert.equal(await el('create').isDisabled(),true);assert.match(await el('status').innerText(),/nicht schreibbar/);assert.equal(await p.locator('#editDialog[open],#wizardDialog[open]').count(),0);assert.deepEqual(await record(),before);await p.locator('#addBooking').evaluate(e=>e.disabled=false);await p.keyboard.press('Escape');}
   await open();await el('create').click();assert.equal(await d.isVisible(),false,'old modal closes first');const next=p.locator(label==='no cash account'?'#wizardDialog':'#editDialog');await next.waitFor();assert.equal(await p.locator('dialog[open]').count(),1);if(label==='no cash account')assert.equal(await p.locator('#wizardCategory').inputValue(),'cash');await p.keyboard.press('Escape');await next.waitFor({state:'hidden'});assert.deepEqual(await record(),before,'entry/cancel never creates records');
  }
  await p.setViewportSize({width:390,height:560});
  for(const [label,m]of [['no counterpart',cashModel({out:true})],['different currency',cashModel({out:true,incoming:true,currency:'USD'})],['outside seven days',cashModel({out:true,incoming:true,date:'2026-01-09'})]]){
   await seed(m);const before=await record();await open();assert.equal(await el('out').isVisible(),true);assert.equal(await el('approval').isVisible(),false);assert.equal(await el('create').isVisible(),false,'choose available outgoing before a secondary action');await el('out').selectOption('out');assert.equal(await el('approval').isVisible(),false);assert.equal(await el('footer').isVisible(),false);assert.match(await el('empty-message').innerText(),/derselben Währung.*sieben Tagen/);assert.equal(await d.locator('[data-transfer-in]').count(),0);assert.equal(await el('create').isVisible(),true);await scan(label);await p.keyboard.press('Escape');assert.deepEqual(await record(),before);
  }
  const confirmed=transferFixture();confirmTransferMatch(confirmed,{...previewTransferMatch(confirmed,'out',['in','in2']),reference:'Synthetic confirmed group',confirmed:true});await seed(confirmed);const matchedBefore=await record();await open();assert.equal(await el('form').isVisible(),false);assert.equal(await el('confirmed-section').isVisible(),true);await el('confirmed-section').locator('summary').click();assert.match(await el('confirmed').innerText(),/Synthetic confirmed group/);assert.equal(await d.locator('[data-transfer-undo]').count(),1);await scan('confirmed retained');await p.keyboard.press('Escape');assert.deepEqual(await record(),matchedBefore);
  setArchivePresentation(confirmed,{bookingIds:['in2']});
  await seed(confirmed);const linkedBefore=await record();
  await p.setViewportSize({width:320,height:640});await bookings();
  const bookingRow=id=>p.locator('[data-booking-id="'+id+'"]');
  const summary=id=>bookingRow(id).locator('.booking-meta > summary');
  const counterpart=(from,to)=>bookingRow(from).locator('a[href="?page=bookings#booking-detail='+to+'"]');
  await p.locator('#sectionNav [data-section="bookingPanel"]').click();
  await summary('out').click();
  assert.match(await bookingRow('out').innerText(),/Ausgang · Konto 0.*diese Buchung/);
  assert.equal(await bookingRow('in2').count(),0);
  assert.equal(await bookingRow('out').getByRole('link').count(),2);
  const archivedLink=counterpart('out','in2');
  assert.match(await archivedLink.innerText(),/Eingang · Konto 2.*archiviert/);
  await archivedLink.focus();await p.keyboard.press('Enter');
  const focused=id=>p.waitForFunction(id=>document.activeElement?.closest('[data-booking-id]')?.dataset.bookingId===id&&document.activeElement.matches('.booking-meta > summary'),id);
  await focused('in2');assert.equal(new URL(p.url()).hash,'#booking-detail=in2');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.reload();await ready();await focused('in2');
  await counterpart('in2','out').click();await focused('out');
  assert.deepEqual(await record(),linkedBefore,'round trip and reload preserve the full IndexedDB record');
  await seed(transferFixture());const before=await record();await open();await el('out').selectOption('out');assert.equal(await d.locator('[data-transfer-in]:checked').count(),0,'no automatic amount pairing');assert.equal(await el('approval').isVisible(),true);await d.locator('[data-transfer-in][value=in]').check();assert.equal(await el('accept').isDisabled(),true);await d.locator('[data-transfer-in][value=in2]').check();assert.match(await el('preview').innerText(),/Mengen stimmen überein/);await el('reference').fill('Synthetic checked split');assert.equal(await el('accept').isDisabled(),true);await el('consent').check();assert.equal(await el('accept').isEnabled(),true);await scan('valid split retains explicit proof and consent');await p.keyboard.press('Escape');assert.deepEqual(await record(),before);
  await bookingTransferBrowserContract({p,engine,record,scan,base});
  // Existing Recovery state must block the entry point, including programmatic dispatch.
  await p.evaluate(async()=>{const {openPortfolioDB}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();await new Promise((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put({schemaVersion:1,revision:77,raw:'{synthetic-corrupt',settings:{},deleted:false},'portfolio');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();});await p.reload();await p.locator('#downloadRaw').waitFor();const damaged=await record();await p.locator((await p.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav')+' [data-page=bookings]').click();assert.equal(await p.locator('#bookingTransferDetails').count(),0,'unreadable portfolio does not show an empty transfer section');assert.match(await p.locator('#bookingsPage .portfolio-unavailable-message').innerText(),/nicht lesbar/,'existing recovery message explains the hidden portfolio');const recoveryTrigger=p.locator('[data-action=transfer-matching]');assert.equal(await recoveryTrigger.isDisabled(),true);await recoveryTrigger.evaluate(e=>e.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(await p.locator('#transferMatchingDialog[open],#wizardDialog[open],#editDialog[open]').count(),0,'existing capture guard denies programmatic Recovery bypass');assert.deepEqual(await record(),damaged);
  assert.deepEqual(errors,[]);report.engines.push({engine,status:'PASS',scans,checks:['integrated booking row contexts/filter/search/counterparts/explicit proof/CAS/Undo/6 widths','compact no-cash/no-outgoing and short heights','correct existing wizard/booking entry without nested modals and zero writes','same-currency/other-account/seven-day choices','confirmed group/Undo retained','no automatic amount pairing','unchanged split proof/reference/consent','Recovery shortcut disabled and programmatic bypass denied','exact records unchanged']});console.log(engine+': transfer empty/choose/missing/confirmed/split states,5widths/short/Axe/focus,existing actions,Recovery and zero writes PASS');
 }finally{writeFileSync('artifacts/gates/transfer-states.json',JSON.stringify(report,null,2)+'\n');await ctx.close();await browser.close();}
}
