import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {blankModel,createAccount,backup} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {depot,flatexCash} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
const file={name:'Test-EUR.csv',mimeType:'text/csv',buffer:Buffer.from(krakenCSV([{type:'deposit',subtype:'',time:'2025-05-01 01:00:00',asset:'EUR',subclass:'fiat',amount:'100',fee:'0',feecurrency:'EUR',balance:'100',amountusd:'',feeusd:'0',balanceusd:''}]))};

const base='http://127.0.0.1:4173',b=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
async function test(width,scenario,flatex=false){
 const dashboard=scenario==='dashboard';
 const empty=scenario==='empty', twins=scenario==='twins', savings=scenario==='savings',checking=scenario==='checking',filtered=!empty&&!twins;
 const {draft:m}=prepareHoldings(blankModel(),{date:'2025-04-10',rows:['A','B'].map(x=>({type:'etf',account:'Depot '+x,name:'Fund '+x,quantity:'1',price:'10',currency:'EUR'}))});
 if(twins)m.accounts.forEach(a=>a.name='Depot');
 m.settings.lastAccountId=m.accounts[0].id;m.settings.autoRefresh=false;
 if(savings||checking)m.accounts.push(createAccount({id:'testbank',name:savings?'Test Tagesgeld':'Test Giro',providerId:m.providers[0].id,type:scenario,currency:'EUR'},m));
 const fixture={schemaVersion:1,revision:7,raw:backup(m),settings:m.settings,deleted:false,confirmedActive:true};
 const storageState={cookies:[],origins:[{origin:base,localStorage:[{name:'foliolab-open-storage-mode',value:'idb-v1'}],indexedDB:[{name:'foliolab-open-portfolio',version:1,stores:[{name:'records',autoIncrement:false,indexes:[],records:[{key:'portfolio',value:fixture}]}]}]}]};
 const c=await b.newContext({viewport:{width,height:width===320?568:844},hasTouch:width<720,isMobile:width<720,locale:'de-AT',serviceWorkers:'block',...(!empty?{storageState}:{})});
 const errors=[],prompts=[],pickers=[];
 await c.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url()),path=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(dashboard&&u.origin===base&&req.method()==='GET'&&path==='src/screenshot-preview/service.js')
   return route.fulfill({contentType:'text/javascript',path:'tests/screenshot-synthetic.mjs'});
  if(u.origin===base&&req.method()==='GET'&&/^(src\/|icons\/|index\.html$|styles\.css$|manifest\.webmanifest$)/.test(path)&&existsSync(path))return route.fulfill({path});
  errors.push(path);return route.abort();
 });
 const p=await c.newPage(),el=s=>p.locator(s),tap=s=>width<720?el(s).tap():el(s).click(),field=n=>el('#setupDialog [name='+n+']');
 const csv='#setupDialog [data-setup=csv]',cancel='#setupDialog [data-setup=cancel]';
 const focus=s=>p.waitForFunction(selector=>document.activeElement===document.querySelector(selector),s);
 let discard=false;
 p.setDefaultTimeout(6000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('filechooser',f=>pickers.push(f));
 p.on('dialog',d=>{prompts.push(d.message());return discard?d.accept():d.dismiss();});
 await p.addInitScript(()=>{
  window.writes=0;window.writeTransactions=0;
  for(const key of ['put','add','delete','clear']){
   const op=IDBObjectStore.prototype[key];
   IDBObjectStore.prototype[key]=function(...args){window.writes++;return op.apply(this,args);};
  }
  const tx=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode){
   if(mode==='readwrite')window.writeTransactions++;
   return tx.apply(this,arguments);
  };
 });
 const disk=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
  try{return await readPortfolioRecord(db);}finally{db.close();}
 });
 const fit=async()=>assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
  'dialog[open],dialog[open] #setupDialog,dialog[open] #dialogFields,#setupCSVHint,#addWizard,#addWizard .action-label')]
  .every(n=>n.scrollWidth<=n.clientWidth+1)));
 const open=async()=>{await tap('#addWizard');await focus('#wizardTitle');await fit();};
 const checkDepot=async()=>{
  assert.match(await el('#csvReviewStatus').textContent(),/1 offene Prüfgruppe · 1 offener Einzelbefund/);
  await tap('[data-import-details]>summary');
  await tap('[data-import-case]:has([data-import-account])>summary');
  const select=el('select[data-import-account]');
  const labels=twins?['Flatex · Depot · Depot 1 von 2','Flatex · Depot · Depot 2 von 2']:['Flatex · Depot A','Flatex · Depot B'];
  assert.deepEqual(await select.evaluate(s=>Array.from(s.options,o=>[o.value,o.text,o.selected])),
   [['','Offenlassen',true],...m.accounts.map((a,i)=>[a.id,labels[i],false])]);
  await fit();
  const index=width===320?1:0;
  assert.deepEqual(await select.selectOption({label:labels[index]}),[m.accounts[index].id]);
  await focus('#csvReviewHeading');await fit();
  assert.equal(await select.count(),0);
  const impact=el('#csvReview li').filter({hasText:'+2 IE00SYNTH001 (Stück)'}).locator('strong');
  assert.equal(await impact.innerText(),labels[index]);
  assert.match(await el('#csvReviewStatus').textContent(),/3 neue Buchungen .*0 offene Prüfgruppen · 0 offene Einzelbefunde/);
 };
 const preview=async trigger=>{
  const count=pickers.length;
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),tap(trigger)]);
  assert.equal(await picker.element().getAttribute('id'),'csvFile');
  assert.equal(await el('dialog[open] input[type=file]').count(),1);
  await picker.setFiles(flatex?[depot,flatexCash]:file);await focus('#csvReviewHeading');await fit();
  assert.equal(pickers.length,count+1);assert.equal(await el('dialog[open]').count(),1);
  assert.equal(await el('[data-csv-summary]').count(),1);assert.equal(await el('#setupDialog').innerHTML(),'');
  if(flatex)await checkDepot();
  const status=await el('#csvReviewStatus').textContent();
  if(!flatex)assert.match(status,/1 neue Buchung .*0 offene Prüfgruppen · 0 offene Einzelbefunde/);
  const result=[status,await el('#csvReview').textContent(),await el('#saveDialog').isEnabled()];
  await tap('#cancelDialog');await focus(trigger===csv?(dashboard?'#dashboardAddAsset':'#addWizard'):trigger);
  return result;
 };
 try{
  await p.goto(base);await p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  // Existing portfolio startup checks can open readwrite transactions without editing a record.
  const startup=await p.evaluate(()=>window.writeTransactions);
  const before=await disk();assert.equal(before?.revision??null,empty?null:7);
  if(dashboard){
   const update=p.getByRole('button',{name:'Positionen aktualisieren',exact:true});
   const manual=async()=>{
    await tap('#dashboardAddAsset');await focus('#setupTitle');await fit();
    assert.equal(await el('dialog[open]').count(),1);
    assert.ok(await el(csv).isVisible());
    await el('[data-screenshot-selection]').getByText('Bilder auswählen').waitFor();
    await tap('#setupManual summary');
    await el('#setupAccount').selectOption(m.accounts[1].id);await focus('#setupType');
    assert.equal(await field('account').inputValue(),'Depot B');
    assert.equal(await field('date').inputValue(),'2025-04-10');
    assert.ok(!await field('account').isEditable()&&!await field('date').isEditable());
    await field('name').fill('Neuer Fonds');await field('quantity').fill('8');await fit();
   };
   const review=async()=>{
    await tap('[data-setup=review]');await focus('#setupTitle');await fit();
    assert.match(await el('#setupDialog').innerText(),/Depot B · Neuer Fonds.*Manuelle Eingabe.*8 ×/s);
    assert.equal(await el('[data-setup=sources]').count(),0);
   };
   assert.ok(await update.isVisible());
   await manual();discard=true;await tap(cancel);discard=false;await focus('#dashboardAddAsset');
   assert.equal(prompts.length,1);assert.deepEqual(await disk(),before);
   await manual();await review();
   await tap('[data-setup=depot]');assert.match(await el('#setupDialog [role=alert]').innerText(),/ausdrücklich bestätigen/);
   await tap('[data-setup=back]');await p.keyboard.press('Escape');
   await tap(csv);await focus(csv);assert.equal(pickers.length,0);
   assert.equal(await field('quantity').inputValue(),'8');
   discard=true;const fromDashboard=await preview(csv);discard=false;
   assert.equal(prompts.length,4);assert.ok(prompts.every(msg=>/Eingaben verwerfen/.test(msg)));
   const nav=page=>tap('#'+(width<720?'mobileNav':'sidebarNav')+' [data-page='+page+']');
   await nav('bookings');assert.deepEqual(await preview('#openCSVImport'),fromDashboard);
   await nav('dashboard');await manual();await review();
   assert.deepEqual(await disk(),before);assert.equal(await p.evaluate(()=>window.writes),0);
   await field('approved').check();await tap('[data-setup=depot]');await focus('#totalValue');
   assert.equal(await el('dialog[open]').count(),0);assert.ok(await update.isVisible());
   const saved=await disk(),data=JSON.parse(saved.raw);
   assert.equal(saved.revision,before.revision+1);assert.equal(data.positions.length,3);
   assert.equal(data.positions[2].accountId,m.accounts[1].id);assert.equal(data.positions[2].quantityExact,'8');
   for(const k of ['journalEntries','bookings','externalCashFlows'])assert.deepEqual(data[k],JSON.parse(before.raw)[k]);
   assert.deepEqual(errors,[]);console.log('PASS',width,'dashboard manual, CSV, discard and focus');return;
  }
  if(filtered){
   await tap('#providerOverview summary.provider-row');
   await tap('#providerOverview [data-action=view-account][data-id="'+m.accounts.at(-1).id+'"]');
  }else await tap('#mobileNav [data-page=positions]');
  const filter=()=>el('#positionFilters .active').innerText(),prior=filtered?await filter():null;
  assert.equal(await p.getByRole('button',{name:'Ergänzen',exact:true}).count(),1);
  assert.equal(await el('#addWizard').innerText(),'Ergänzen');
  assert.ok(await el('#addWizard').evaluate(b=>b.parentElement.scrollWidth<=b.parentElement.clientWidth+1&&
   [...b.parentElement.children].every(n=>n.getBoundingClientRect().right<=innerWidth)));
  await open();
  if(twins){
   assert.equal(await el('#wizardHoldings').count(),0);assert.match(await el('#wizardAccount').innerText(),/Depot 1 von 2.*Depot 2 von 2/s);
   if(flatex)assert.deepEqual(await el('#wizardAccount option').evaluateAll((opts,ids)=>opts.filter(o=>ids.includes(o.value)).map(o=>o.text),m.accounts.map(a=>a.id)),
    ['Flatex · Depot · Depot 1 von 2 · EUR','Flatex · Depot · Depot 2 von 2 · EUR']);
   await el('#wizardAccount').selectOption(m.accounts[1].id);
  }
  if(checking){
   assert.equal(await el('#wizardCategory').inputValue(),'cash');assert.equal(await el('#wizardHoldings').count(),0);
   assert.equal(await el('dialog[open] [data-setup=csv]').count(),0);await tap('#wizardPrev');await focus('#addWizard');
   assert.equal(await filter(),prior);assert.equal(prompts.length,0);
  }else{
   if(empty){
    await el('#wizardQuery').fill('SYNTHESE');await tap('#wizardHoldings');await focus('#setupTitle');
    await tap(cancel);await focus('#addWizard');assert.equal(prompts.length,0);await open();
   }
   const security=empty||scenario==='depot';
   if(security){
    await tap('#wizardManual');await el('#wizardName').fill('Test');await el('#wizardQuantity').fill('11');
    assert.equal(await el('#wizardNext').innerText(),'Einlieferung buchen');await tap('#wizardHoldings');
    await focus('#wizardHoldings');assert.equal(prompts.length,1);
    assert.equal(await el('#wizardName').inputValue(),'Test');assert.equal(await el('#wizardQuantity').inputValue(),'11');
   }
   discard=true;await tap('#wizardHoldings');await focus('#setupTitle');discard=false;
   const n=security?2:0;
   assert.equal(prompts.length,n);assert.equal(await el('dialog[open]').count(),1);
   assert.equal(await field('images').count(),0);
   assert.deepEqual(await el('#setupType option:not([disabled])').evaluateAll(opts=>opts.map(o=>o.value)),
    empty?['etf','crypto','flex','fixed']:[savings?'flex':'etf']);
   await el('#setupType').selectOption(savings?'flex':'etf');
   if(empty)await field('date').fill('2025-04-10');
   else{
    assert.ok(!await field('date').isEditable()&&!await field('account').isEditable());
    assert.equal(await field('account').inputValue(),m.accounts.at(-1).name);
    if(twins)assert.match(await el('#setupDialog').innerText(),/Depot 2 von 2/);
   }
   await field('quantity').fill('8');await fit();
   assert.equal(await el(csv).getAttribute('aria-describedby'),'setupCSVHint');
   assert.match(await el('#setupCSVHint').innerText(),/Positionsfilter legt das Importziel nicht fest/);
   assert.ok(await el(csv).evaluate(b=>document.querySelector('#setupCSVHint').getBoundingClientRect().bottom<=b.getBoundingClientRect().top));
   await p.keyboard.press('Escape');assert.equal(prompts.length,n+1);
   await tap(csv);await focus(csv);assert.equal(prompts.length,n+2);assert.equal(pickers.length,0);
   assert.equal(await field('quantity').inputValue(),'8');assert.equal(await field('date').inputValue(),'2025-04-10');
   if(!empty)assert.equal(await field('account').inputValue(),m.accounts.at(-1).name);
   discard=true;const fromPositions=await preview(csv);discard=false;
   assert.equal(prompts.length,n+3);assert.ok(prompts.every(msg=>/Eingaben verwerfen/.test(msg)));
   if(filtered)assert.equal(await filter(),prior);
   if(security){
    await open();await el('[name=wizardMode][value=buy]').check();
    assert.equal(await el('#wizardNext').innerText(),'Kauf buchen');
    assert.equal(await el('#wizardHoldings').count(),0);assert.ok(await el('#wizardUnitPrice').isVisible());
    discard=true;await tap('#wizardPrev');await focus('#addWizard');discard=false;
   }
   await tap('#mobileNav [data-page=bookings]');assert.deepEqual(await preview('#openCSVImport'),fromPositions);
   if(empty){
    await tap('#mobileNav [data-page=dashboard]');await tap('#dashboardAddAsset');
    assert.ok(await el(csv).isVisible());
    assert.match(await el('[data-screenshot-selection]').innerText(),/nicht freigeschaltet/);
    assert.equal(await field('images').count(),0);assert.equal(await el('#setupCSVHint').count(),0);
    await tap(cancel);await tap('#mobileNav [data-page=more]');await tap('#accountSetupIntro [data-action=add-holdings]');
   }else if(savings){
    await tap('#mobileNav [data-page=more]');await tap('[data-action=capture-cash]');
    if(await el('#wizardStorageEdit').isVisible())await tap('#wizardStorageEdit');
    await el('#wizardAccount').selectOption('testbank');await tap('#wizardHoldings');
   }else{
    await tap('#mobileNav [data-page=dashboard]');
    const button='#providerOverview [data-action=add-holdings][data-id="'+m.accounts[1].id+'"]';
    if(!await el(button).isVisible())await tap('#providerOverview summary.provider-row');
    await tap(button);
   }
   await focus('#setupTitle');assert.equal(await el(csv).count(),0);assert.equal(await el('#setupCSVHint').count(),0);
   await tap(cancel);assert.equal(prompts.length,n+3+Number(security));
  }
  assert.equal(pickers.length,checking?0:2);assert.equal(await p.evaluate(()=>window.writes),0);
  assert.equal(await p.evaluate(()=>window.writeTransactions),startup);
  assert.deepEqual(await disk(),before);assert.deepEqual(errors,[]);
  console.log('PASS',width,scenario,flatex?'Flatex':'Standard');
 }finally{await c.close();}
}
try{
 for(const width of [320,390,1280])await test(width,'dashboard');
 for(const width of [320,390]){
  for(const s of ['empty','depot','twins','savings','checking'])await test(width,s);
  for(const s of ['depot','twins'])await test(width,s,true);
 }
}
finally{await b.close();}
