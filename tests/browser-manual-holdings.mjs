// Synthetic positions only. No remote catalogs, wallet lookups or file uploads.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {undoFromBookings} from './csv-format-browser-fixture.mjs';

const base='http://127.0.0.1:4173/',date='2025-04-10';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
const ready=p=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
 try{
  const store=db.transaction('records').objectStore('records');
  const get=req=>new Promise((res,rej)=>{req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error);});
  const [keys,values]=await Promise.all([get(store.getAllKeys()),get(store.getAll())]);
  return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
 }finally{db.close();}
});
const effects=m=>m.positions.map(p=>[m.providers.find(x=>x.id===p.providerId).name,
 m.accounts.find(x=>x.id===p.accountId).name,p.kind,p.name,p.quantityExact,p.priceExact,p.costBasisExact,
 m.openingPositions.find(x=>x.positionId===p.id)?.asOf]);
let reference;
const savings=new Map(),isin='XX0000000002';
async function run(width,entry){
 const context=await browser.newContext({viewport:{width,height:820},hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 await context.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin===new URL(base).origin&&r.method()==='GET'&&!u.pathname.startsWith('/api/'))return route.continue();
  errors.push(u.pathname);return route.abort();
 });
 await context.addInitScript(()=>{
  window.writes=[];
  for(const key of ['put','add','delete','clear']){
   const fn=IDBObjectStore.prototype[key];
   IDBObjectStore.prototype[key]=function(...args){
    if(this.name==='records')window.writes.push(key==='put'?args[1].split('/')[0]:key);
    return fn.apply(this,args);
   };
  }
 });
 const p=await context.newPage(),el=s=>p.locator(s),field=name=>el('#setupDialog [name='+name+']');
 const action=k=>el('[data-setup="'+k+'"]'),writes=()=>p.evaluate(()=>window.writes);
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
 const fit=async()=>assert.ok(await el('dialog[open]').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
 const open=async()=>{
  if(entry==='more'){
   await el('#mobileNav [data-page=more]').tap();await el('#accountSetupIntro [data-action=add-holdings]').tap();
  }else if(entry==='setup'||entry==='dashboard'){
   await el('#dashboardAddAsset').tap();await el('#setupManual summary').tap();
  }else{
   await el('#addWizard').tap();await fit();
   assert.ok(await el('#wizardCatalogManage').isVisible());
   await el('#wizardHoldings').tap();
  }
  await el('#setupType').waitFor();await fit();
 };
 const etf=async(name,account)=>{
  await el('#setupType').selectOption('etf');
  if(account)await field('account').fill(account);
  await field('name').fill(name);await field('price').fill('25');await field('quantity').fill('1,25');
 };
 const sample=async()=>{
  await field('isin').fill(isin);await field('quantity').fill('10');await field('price').fill('50');
 };
 const approve=async()=>{
  await action('review').tap();await field('approved').waitFor();await fit();await field('approved').check();
 };
 const commit=async()=>{
  await action('depot').evaluate(b=>{b.click();b.click();});await el('#editDialog').waitFor({state:'hidden'});
  return read(p);
 };
 // Keep the same depot draft open in a second tab across the actual commit.
 const staleDraft=async button=>{
  const stale=await context.newPage();stale.setDefaultTimeout(8000);stale.on('pageerror',e=>errors.push(e.message));
  await stale.goto(base);await ready(stale);
  await stale.locator('#providerOverview summary.provider-row').first().tap();
  await stale.locator(button+':visible').tap();await stale.locator('#setupType').selectOption('etf');
  const cutoff=stale.locator('#setupDialog [name=date]');
  if(await cutoff.isEditable())await cutoff.fill(date);
  await stale.locator('#setupDialog [name=name]').fill('Stale ETF');await stale.locator('#setupDialog [name=quantity]').fill('1');
  await stale.locator('[data-setup=review]').tap();await stale.locator('#setupDialog [name=approved]').check();
  return async winner=>{
   await stale.locator('[data-setup=depot]').evaluate(b=>{b.click();b.click();});
   await stale.locator('#setupDialog [role=alert]').filter({hasText:/Tab|Datenstand/}).waitFor();
   assert.deepEqual(await read(stale),winner);assert.deepEqual(await stale.evaluate(()=>window.writes),[]);await stale.close();
  };
 };
 const reload=async()=>{await p.reload();await ready(p);await p.evaluate(()=>window.writes=[]);};
 try{
  await p.goto(base);await ready(p);assert.deepEqual(await read(p),{});
  if(['twins','providers','populated'].includes(entry)){
   const filled=entry==='populated',providers=entry==='providers',kind=providers?'Anbieter':'Depot';
   await p.evaluate(async({filled,providers,date})=>{
    const {createProvider,createAccount,backup,safeImport}=await import('/src/model.js');
    const {buildAssetWizardDraft}=await import('/src/asset-wizard-core.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage(),m=await s.initialize({deferNew:true});
    for(let i=0;i<2;i++){
     if(!i||providers)m.providers.push(createProvider({name:'Flatex',type:'broker'}));
     m.accounts.push(createAccount({name:'Depot',providerId:m.providers.at(-1).id,type:'securities'},m));
    }
    const first=m.accounts[0];
    const seed=filled?buildAssetWizardDraft(m,{providerId:first.providerId,accountId:first.id,kind:'etf',
     name:'Earlier fund',symbol:'SYN',quantity:'2',currentPrice:'7',currency:'EUR',mode:'opening',date}).draft:m;
    seed.settings.lastAccountId=first.id;
    await s.save(safeImport(JSON.parse(backup(seed,{includeHistory:true}))));s.close();
   },{filled,providers,date});
   await reload();const before=await read(p),m=JSON.parse(before.portfolio.raw),second=m.accounts[1];
   const choice=el('[data-depot-choice] select'),suffix=kind+' 2 von 2';
   if(filled){
    assert.equal(m.bookings[0].type,'deliver_in');assert.equal(m.externalCashFlows[0].amountEUR,null);
    await el('#mobileNav [data-page=positions]').tap();await el('#addWizard').tap();
    assert.equal(await el('#wizardHoldings').count(),0);
    assert.match(await el('#wizardAccount').innerText(),/Depot 1 von 2.*Depot 2 von 2/s);
    await el('#wizardAccount').selectOption(second.id);await el('#wizardHoldings').tap();await el('#setupType').waitFor();
    assert.ok((await el('#setupDialog').innerText()).includes(suffix));await action('cancel').tap();
    await el('#mobileNav [data-page=dashboard]').tap();await el('#providerOverview summary.provider-row').tap();
    const buttons=el('#providerOverview [data-action=add-holdings]');
    assert.deepEqual(await buttons.allTextContents(),['Bestand ergänzen · Depot 1 von 2','Bestand ergänzen · Depot 2 von 2']);
    await buttons.nth(1).tap();await etf('New fund');await field('date').fill(date);
    assert.equal(await choice.count(),0);assert.ok(!await field('account').isEditable());
    p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');await el('#editDialog').waitFor({state:'hidden'});
    assert.ok(await buttons.nth(1).evaluate(b=>document.activeElement===b));
    await buttons.nth(1).tap();await etf('New fund');await field('date').fill(date);
   }else{
    await el('#dashboardAddAsset').tap();await el('#setupManual summary').tap();
    await field('date').fill(date);await etf('New fund');
    assert.equal(await choice.inputValue(),'');await fit();
    await action('review').tap();await el('#setupDialog [role=alert]').filter({hasText:'nicht eindeutig'}).waitFor();
    assert.equal(await field('approved').count(),0);
    await choice.selectOption({index:1});await field('account').fill('Other');assert.equal(await choice.count(),0);
    await field('account').fill('Depot');assert.equal(await choice.inputValue(),'');
    await choice.evaluate(s=>{
     s.add(s.options[2].cloneNode(true));s.selectedIndex=3;s.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await action('review').tap();assert.equal(await field('approved').count(),0);
    await choice.selectOption({index:2});
   }
   await action('review').tap();await field('approved').waitFor();await fit();
   const preview=await el('#setupDialog .setup-body').innerText();
   assert.ok(preview.includes('Depot · '+suffix));assert.ok(!m.accounts.some(a=>preview.includes(a.id)));
   await action('depot').evaluate(b=>b.click());assert.deepEqual(await read(p),before);assert.deepEqual(await writes(),[]);
   await field('approved').check();
   const checkStale=filled?await staleDraft('[data-action=add-holdings][data-id="'+second.id+'"]'):null;
   const stored=await commit(),after=JSON.parse(stored.portfolio.raw);
   if(checkStale)await checkStale(stored);
   assert.equal(stored.portfolio.revision,before.portfolio.revision+1);
   assert.equal((await writes()).filter(k=>k==='portfolio').length,1);
   assert.equal(after.positions.at(-1).accountId,second.id);assert.equal(after.positions.at(-1).providerId,second.providerId);
   assert.deepEqual(after.positions.slice(0,-1),m.positions);
   for(const key of ['accounts','providers','bookings','journalEntries','externalCashFlows'])assert.deepEqual(after[key],m[key]);
   await reload();assert.deepEqual(await read(p),stored);await undoFromBookings(p);
   await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
   assert.equal((await read(p)).portfolio.raw,before.portfolio.raw);
   assert.deepEqual(errors,[]);console.log('PASS',width,entry,'restore, unambiguous review, second depot, reload, undo');return;
  }
  if(entry==='cashPositions'||entry==='cashMore'){
   const prompts=[];
   let discard=false;
   p.on('dialog',d=>{prompts.push(d.message());return discard?d.accept():d.dismiss();});
   const wizard=async()=>{
    if(entry==='cashMore'){
     await el('#mobileNav [data-page=more]').tap();await el('[data-action=capture-cash]').tap();
    }else{
     await el('#mobileNav [data-page=positions]').tap();await el('#addWizard').tap();
     await el('#wizardCategory').selectOption('cash');
    }
    await fit();
   };
   const enter=async(type,accountId)=>{
    await wizard();
    if(accountId){
     if(await el('#wizardStorageEdit').isVisible())await el('#wizardStorageEdit').tap();
     await el('#wizardAccount').selectOption(accountId);
    }
    const count=prompts.length;
    await el('#wizardHoldings').tap();await el('#setupType').waitFor();
    assert.equal(prompts.length,count,'choosing the account alone transfers it without discarding input');
    await el('#setupType').selectOption(type);await fit();
    if(accountId){
     assert.equal(await field('account').inputValue(),accountId);
     assert.ok(!await field('account').isEditable()&&!await field('date').isEditable());
     assert.equal(await field('date').inputValue(),date);
     assert.equal(await field('rate').count(),0);assert.equal(await action('another').count(),0);
    }else await field('date').fill(date);
    await field('quantity').fill('500');
   };
   const saveBalance=async(key,before)=>{
    const preview=await el('#setupDialog .setup-body').innerText();
    assert.deepEqual(await read(p),before);assert.deepEqual(await writes(),[]);
    const stored=await commit(),model=JSON.parse(stored.portfolio.raw);
    assert.equal(stored.portfolio.revision,(before.portfolio?.revision||0)+1);
    assert.equal((await writes()).filter(k=>k==='portfolio').length,1);
    assert.equal(stored.portfolio.bookingUndo.entries.at(-1).count,0);
    assert.deepEqual([model.bookings,model.journalEntries,model.externalCashFlows,model.snapshots],[[],[],[],[]]);
    assert.ok(model.openingPositions.every(o=>o.setupObservation&&o.asOf===date));
    const result={preview,positions:effects(model),terms:model.accounts.map(a=>a.cashTerms)};
    if(!savings.has(key))savings.set(key,result);assert.deepEqual(result,savings.get(key));
    await reload();assert.deepEqual(await read(p),stored);
    return model;
   };
   await enter('fixed');
   await action('another').tap();await el('#setupType').selectOption('flex');await field('quantity').fill('20');
   await approve();
   const first=await saveBalance('empty',{});
   assert.equal(first.accounts[0].cashTerms.startDate,null);assert.equal(first.accounts[0].cashTerms.maturityDate,null);
   // Keep the two real observations and add empty contract records without funding them.
   await p.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{createAccount,createProvider}=await import('/src/model.js');
    const s=new PortfolioStorage(),m=await s.initialize(),providerId=m.accounts[0].providerId;
    const terms={...m.accounts[0].cashTerms,startDate:'2025-01-01'};
    m.providers.push(createProvider({id:'other',name:'Other bank',type:'bank'}));
    for(const [id,name,bank,cashTerms] of [['other-fixed','Contract B','other',terms],['Contract B','Contract B',providerId,terms],['Savings B','Savings B',providerId,null]])
     m.accounts.push(createAccount({id,name,providerId:bank,type:'savings',currency:'EUR',cashTerms},m));
    await s.save(m);s.close();
   });
   await reload();const baseline=await read(p),prior=JSON.parse(baseline.portfolio.raw);
   await enter('fixed','Contract B');await approve();
   assert.equal(await field('startDate').inputValue(),'2025-01-01');assert.ok(!await field('startDate').isEditable());
   await field('maturityDate').fill('2026-04-10');assert.ok(!await field('approved').isChecked());
   await field('maturityDate').focus();await p.keyboard.press('Escape');
   assert.equal(prompts.length,1);assert.match(prompts[0],/verwerfen/);
   assert.equal(await field('maturityDate').inputValue(),'2026-04-10');
   discard=true;
   await p.keyboard.press('Escape');await el('#editDialog').waitFor({state:'hidden'});
   assert.deepEqual(await read(p),baseline);assert.deepEqual(await writes(),[]);
   for(const [type,id] of [['fixed','Contract B'],['flex','Savings B']]){
    await enter(type,id);await approve();
    if(type==='fixed'){
     await field('maturityDate').fill('2026-04-10');await field('approved').check();
    }
    const before=await read(p),after=await saveBalance(type,before);
    assert.deepEqual(after.positions.slice(0,2),prior.positions);
    assert.deepEqual(after.openingPositions.slice(0,2),prior.openingPositions);
    assert.equal(after.positions.at(-1).accountId,id);assert.equal(after.positions.at(-1).providerId,prior.accounts[0].providerId);
    assert.deepEqual(after.accounts.filter(a=>a.id!==id),prior.accounts.filter(a=>a.id!==id));
    if(type==='fixed')assert.deepEqual(after.accounts[3].cashTerms,{...prior.accounts[3].cashTerms,maturityDate:'2026-04-10'});
    else assert.deepEqual(after.accounts,prior.accounts);
    await wizard();await el('#wizardAccount').selectOption(id);
    assert.equal(await el('#wizardHoldings').count(),0);assert.ok(await el('#wizardExistingCash').isVisible());
    await p.keyboard.press('Escape');await el('#wizardDialog').waitFor({state:'hidden'});
    assert.deepEqual(await writes(),[]);
    await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
    await reload();assert.equal((await read(p)).portfolio.raw,baseline.portfolio.raw);
   }
   await wizard();await el('#wizardAccount').selectOption('Savings B');
   await el('#wizardQuantity').fill('33');discard=false;
   assert.equal(await el('#wizardNext').innerText(),'Einzahlung buchen');
   const previousPrompts=prompts.length;
   await el('#wizardHoldings').tap();
   assert.equal(prompts.length,previousPrompts+1);assert.equal(await el('#wizardQuantity').inputValue(),'33');
   discard=true;await p.keyboard.press('Escape');await el('#wizardDialog').waitFor({state:'hidden'});
   await enter('flex','Savings B');await approve();
   assert.deepEqual(await writes(),[]);
   const tab=await context.newPage();await tab.goto(base);await ready(tab);
   await tab.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage(),m=await s.initialize();m.settings.showSmall=!m.settings.showSmall;await s.save(m);s.close();
   });
   const winner=await read(tab);await tab.close();
   await action('depot').tap();await el('#setupDialog [role=alert]').filter({hasText:/Tab|Datenstand/}).waitFor();
   assert.deepEqual(await read(p),winner);assert.deepEqual(await writes(),[]);
   assert.deepEqual(errors,[]);console.log('PASS',width,entry,'empty, fixed + flex, account ID, cancel, CAS, duplicate, reload, undo');return;
  }
  if(entry==='delivery'||entry==='deposit'){
   const cash=entry==='deposit';
   if(cash){
    await el('#mobileNav [data-page=more]').tap();await el('[data-action=capture-cash]').tap();
    await el('#wizardProviderName').fill('Synthetic bank');await el('#wizardAccountName').fill('Savings');
    await el('#wizardQuantity').fill('500');await el('#wizardDate').fill(date);
   }else{
    await el('#mobileNav [data-page=positions]').tap();await el('#addWizard').tap();
    assert.ok(await el('#wizardHoldings').isVisible());
    assert.doesNotMatch(await el('#wizardFields').innerText(),/Anfangsbestand erfassen/);
    await el('#wizardManual').tap();await el('#wizardName').fill('ETF A');await el('#wizardIsin').fill(isin);
    await el('#wizardProviderName').fill('Flatex');await el('#wizardAccountName').fill('Depot A');
    await el('[name=wizardMode][value=buy]').check();assert.equal(await el('#wizardNext').innerText(),'Kauf buchen');
    await p.getByRole('radio',{name:'Einlieferung'}).check();
    await el('#wizardQuantity').fill('10');await el('#wizardCurrentPrice').fill('50');await el('#wizardDate').fill(date);
    await el('#wizardAdvanced > summary').tap();await el('#wizardOpeningMarket').fill('500');
   }
   assert.equal(await el('#wizardNext').innerText(),cash?'Einzahlung buchen':'Einlieferung buchen');await fit();
   assert.deepEqual(await read(p),{});assert.deepEqual(await writes(),[]);
   await el('#wizardNext').evaluate(b=>{b.click();b.click();});await el('#wizardPortfolio').waitFor();
   const stored=await read(p),m=JSON.parse(stored.portfolio.raw);
   assert.equal(stored.portfolio.revision,1);assert.deepEqual(m.bookings.map(b=>b.type),[cash?'deposit':'deliver_in']);
   assert.equal(m.journalEntries.length,1);assert.deepEqual(m.externalCashFlows,[{id:m.bookings[0].id,date,amountExactEUR:'500',amountEUR:500}]);
   if(!cash){assert.equal(m.positions[0].isin,isin);assert.equal(m.positions[0].costBasisEUR,null);}
   assert.ok(!m.openingPositions.some(o=>o.setupObservation));await reload();assert.deepEqual(await read(p),stored);
   assert.deepEqual(errors,[]);console.log('PASS',width,entry,'explicit booking, evidenced external flow, reload');return;
  }
  if(entry==='booking'){
   await el('#mobileNav [data-page=positions]').tap();await open();
   await field('date').fill(date);await etf('Losing ETF','Depot');await approve();
   const b=await context.newPage(),ui=id=>b.locator('#'+id);
   b.setDefaultTimeout(8000);b.on('pageerror',e=>errors.push(e.message));
   await b.goto(base+'?page=bookings');await ready(b);await ui('addBooking').tap();
   assert.equal(await ui('wizardHoldings').count(),0);
   assert.equal(await ui('wizardBookingType').inputValue(),'');
   await ui('wizardBookingType').selectOption('buy');await ui('wizardManual').tap();
   await ui('wizardName').fill('Synthetic purchase');await ui('wizardSymbol').fill('SYN');
   await ui('wizardProviderName').fill('Synthetic broker');await ui('wizardQuantity').fill('2');
   await ui('wizardUnitPrice').fill('100');await ui('wizardFee').fill('5');
   assert.deepEqual(await read(b),{});assert.deepEqual(await b.evaluate(()=>window.writes),[]);
   await ui('wizardNext').evaluate(button=>{button.click();button.click();});await ui('wizardPortfolio').waitFor();
   const winner=await read(b),buy=JSON.parse(winner.portfolio.raw);
   assert.equal(winner.portfolio.revision,1);assert.deepEqual(buy.bookings.map(x=>x.type),['buy']);
   assert.equal(buy.journalEntries.length,1);assert.equal(buy.positions[0].costBasisExact,'205');
   assert.ok(!buy.openingPositions.some(x=>x.setupObservation));await b.close();
   await action('depot').tap();await el('#setupDialog [role=alert]').filter({hasText:/Tab|Datenstand/}).waitFor();
   assert.deepEqual(await read(p),winner);assert.deepEqual(await writes(),[]);
   p.once('dialog',d=>d.accept());await action('cancel').tap();await reload();assert.deepEqual(await read(p),winner);
   // A different ETF may be recorded in that exact account, without redating the purchase.
   await el('#mobileNav [data-page=positions]').tap();await open();
   await field('date').fill(date);await etf('Synthetic observation');await approve();
   assert.deepEqual(await writes(),[]);
   const added=await commit(),after=JSON.parse(added.portfolio.raw);
   assert.equal(added.portfolio.revision,2);assert.equal(after.positions[1].accountId,buy.positions[0].accountId);
   assert.deepEqual(after.positions[0],buy.positions[0]);assert.deepEqual(after.openingPositions.slice(0,-1),buy.openingPositions);
   for(const k of ['providers','accounts','bookings','journalEntries','externalCashFlows'])assert.deepEqual(after[k],buy[k]);
   await reload();assert.deepEqual(await read(p),added);
   await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
   assert.equal((await read(p)).portfolio.raw,winner.portfolio.raw);
   assert.deepEqual(errors,[]);console.log('PASS',width,'first buy, stale observation rejected, additional ETF, undo');return;
  }
  if(entry==='positions'){
   await el('#mobileNav [data-page=positions]').tap();await el('#addWizard').tap();
   await el('#wizardQuantity').fill('11');
   p.once('dialog',d=>d.dismiss());await el('#wizardHoldings').tap();
   assert.equal(await el('#wizardQuantity').inputValue(),'11');
   p.once('dialog',d=>d.accept());await el('#wizardHoldings').tap();
   await el('#setupType').waitFor();await action('cancel').tap();
  }
  await open();await field('date').fill(date);await etf('ETF A','Depot A');await sample();
  await action('another').tap();await etf('ETF B','Depot B');
  await action('another').tap();await el('#setupType').selectOption('fixed');await field('quantity').fill('500');
  await approve();await field('maturityDate').fill('2026-04-10');
  assert.ok(!await field('approved').isChecked());await field('approved').check();
  const review=await el('#setupDialog .setup-body').innerText();
  assert.deepEqual(await read(p),{});assert.deepEqual(await writes(),[]);
  const first=await commit(),m=JSON.parse(first.portfolio.raw);
  assert.equal(first.portfolio.revision,1);assert.equal(first.portfolio.bookingUndo.entries.length,1);
  assert.equal((await writes()).filter(k=>k==='portfolio').length,1);
  assert.equal(m.accounts[2].cashTerms.maturityDate,'2026-04-10');
  assert.equal(m.accounts[2].cashTerms.startDate,null);
  assert.deepEqual([m.bookings,m.journalEntries,m.externalCashFlows],[[],[],[]]);
  assert.ok(m.openingPositions.every(o=>o.setupObservation&&o.asOf===date));
  assert.equal(m.positions[0].isin,isin);assert.equal(m.positions[0].costBasisEUR,null);
  assert.deepEqual(effects(m)[0].slice(1,6),['Depot A','etf','ETF A','10','50']);
  const result={review,positions:effects(m)};
  if(!reference)reference=result;
  assert.deepEqual(result,reference);
  await reload();assert.deepEqual(await read(p),first);
  if(entry!=='setup'){
   const depot=m.accounts[1],button='[data-action=add-holdings][data-id="'+depot.id+'"]';
   const enter=async()=>{
    if(entry==='positions')return open();
    await el(button+':visible').tap();await el('#setupType').waitFor();await fit();
   };
   if(entry==='more'){
    await el('#mobileNav [data-page=more]').tap();
    await el('[data-provider-settings="'+depot.providerId+'"] > summary').tap();
    await el('[data-account-evidence="'+depot.id+'"] > summary').tap();
   }else{
    await el('#providerOverview summary.provider-row').first().tap();
    if(entry==='positions')await el('#providerOverview [data-action=view-account][data-id="'+depot.id+'"]').tap();
   }
   await enter();await etf('ETF B');
   assert.equal(await field('account').inputValue(),'Depot B');assert.equal(await field('date').inputValue(),date);
   assert.ok(!await field('account').isEditable()&&!await field('date').isEditable());
   await action('review').tap();await el('#setupDialog [role=alert]').filter({hasText:'Überschneidung'}).waitFor();
   await field('name').fill('ETF A');await sample();await approve();
   p.once('dialog',d=>d.dismiss());await p.keyboard.press('Escape');assert.ok(await field('approved').isChecked());
   p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');await el('#editDialog').waitFor({state:'hidden'});
   assert.deepEqual(await read(p),first);assert.deepEqual(await writes(),[]);
   if(entry!=='positions')assert.ok(await el(button+':visible').evaluate(b=>document.activeElement===b));
   await enter();await etf('ETF A');await sample();await approve();
   assert.deepEqual(await read(p),first);assert.deepEqual(await writes(),[]);
   const checkStale=entry==='dashboard'?await staleDraft(button):null;
   const second=await commit(),next=JSON.parse(second.portfolio.raw);
   if(checkStale)await checkStale(second);
   assert.equal(second.portfolio.revision,2);assert.equal(second.portfolio.bookingUndo.entries.length,2);
   assert.equal(next.positions[3].accountId,m.accounts[1].id);
   assert.deepEqual(effects(next)[3],[effects(m)[0][0],'Depot B',...effects(m)[0].slice(2)]);
   assert.equal(next.positions[3].isin,isin);assert.equal(next.positions[3].costBasisEUR,null);
   assert.equal(next.openingPositions[3].setupObservation,true);
   assert.equal((await writes()).filter(k=>k==='portfolio').length,1);
   assert.deepEqual(next.positions.slice(0,3),m.positions);
   assert.deepEqual(next.openingPositions.slice(0,3),m.openingPositions);
   for(const k of ['providers','accounts','bookings','journalEntries','externalCashFlows'])assert.deepEqual(next[k],m[k]);
   await reload();assert.deepEqual(await read(p),second);
   await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
   const restored=await read(p);
   assert.equal(restored.portfolio.raw,first.portfolio.raw);assert.equal(restored.portfolio.revision,3);
   assert.deepEqual(restored.portfolio.bookingUndo.entries,first.portfolio.bookingUndo.entries);
   await reload();
  }
  await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
  assert.deepEqual(JSON.parse((await read(p)).portfolio.raw).positions,[]);
  assert.deepEqual(errors,[]);console.log('PASS',width,entry,'manual observations, single commit, reload, undo');
 }catch(err){
  console.error(width,entry,errors,await el('#setupDialog [role=alert],#wizardError,#toast').allTextContents(),await writes());throw err;
 }finally{await context.close();}
}
try{
 for(const width of [320,390])for(const entry of ['twins','providers','populated','deposit','delivery','setup','dashboard','more','positions','cashPositions','cashMore','booking'])await run(width,entry);
}finally{await browser.close();}
