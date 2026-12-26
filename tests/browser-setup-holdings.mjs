import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {clickDisclosed} from './browser-disclosures.mjs';

const base='http://127.0.0.1:4173/';
for(const engine of (process.env.SETUP_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({executablePath:engine==='chromium'?process.env.SETUP_BINARY:undefined});
 try{
  const p=await browser.newPage({hasTouch:true,viewport:{width:390,height:850},serviceWorkers:'block'});
  const errors=[],unexpected=[],choosers=[];
  p.on('filechooser',chooser=>choosers.push(chooser));
  p.setDefaultTimeout(10000);
  await p.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  const audit=async selector=>{
   const rules=await p.evaluate(async sel=>(await window.axe.run(sel,{runOnly:{
    type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']
   }})).violations.map(x=>x.id),selector);
   assert.deepEqual(rules,[]);
  };
  p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==new URL(base).origin||req.method()!=='GET'||url.pathname.startsWith('/api/')||url.search){
    unexpected.push(url.pathname);return route.abort();
   }
   return route.continue();
  });
  const el=s=>p.locator(s),action=key=>el('#setupDialog [data-setup="'+key+'"]');
  const field=name=>el('#setupDialog [name='+name+']');
  const manual=el('#setupManual summary'),typeSelect=p.getByRole('combobox',{name:'Positionsart'});
  const cancel=el('#setupDialog .dialog-head').getByRole('button',{name:'Abbrechen'});
  const rejectDiscard=async trigger=>{
   const prompt=p.waitForEvent('dialog').then(async d=>{const message=d.message();await d.dismiss();return message;});
   await trigger();
   assert.match(await prompt,/verwerfen/);
   assert.equal(await typeSelect.inputValue(),'fixed');
   assert.equal(await field('quantity').inputValue(),'2000');
   assert.equal(await read(),null);
  };
  await p.addInitScript(()=>{
   window.portfolioWrites=0;
   for(const key of ['put','add','delete','clear']){
    const fn=IDBObjectStore.prototype[key];
    IDBObjectStore.prototype[key]=function(...args){
     if(this.name==='records'&&(key==='clear'||(key==='delete'?args[0]:args[1])==='portfolio'))window.portfolioWrites++;
     return fn.apply(this,args);
    };
   }
  });
  const read=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return (await readPortfolioRecord(db))||null;}finally{db.close();}
  });
  const fits=async()=>{
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
    [...document.querySelectorAll('#setupDialog:not([hidden]),#editDialog[open],#onboarding:not(.hidden)')].every(x=>x.scrollWidth<=x.clientWidth+1)));
  };
  await p.goto(base);await el('#dashboardAddAsset').waitFor();
  for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:850});
   assert.equal(await el('#setupMarket').isVisible(),width>720);
   assert.equal(await el('#setupMarket .market-cell:visible').count(),width>720?7:0);await fits();
   if(width===320)await audit('#onboarding');
   await el('#dashboardAddAsset').focus();await p.keyboard.press('Enter');
   assert.ok(await el('#setupTitle').evaluate(x=>x===document.activeElement));
   assert.equal(await el('#setupDialog [data-setup^="add-"]').count(),0);
   assert.ok(await typeSelect.isHidden());await fits();
   if(width===1440){
    await p.keyboard.press('Tab');assert.ok(await cancel.evaluate(x=>x===document.activeElement));
    await manual.focus();await p.keyboard.press('Enter');await p.keyboard.press('Tab');
    assert.ok(await typeSelect.evaluate(x=>x===document.activeElement));
    await p.keyboard.press('End');
   }else{
    await manual.tap();await typeSelect.selectOption('fixed');
   }
   assert.equal(await typeSelect.inputValue(),'fixed');await fits();
   if(width===320)await audit('#setupDialog');
   await field('date').fill('2025-04-10');
   await field('quantity').fill('2000');
   await manual.click();assert.ok(await field('quantity').isHidden());await manual.click();
   await rejectDiscard(()=>typeSelect.selectOption('crypto'));
   await rejectDiscard(()=>cancel.click());
   await rejectDiscard(()=>p.keyboard.press('Escape'));
   await rejectDiscard(()=>p.mouse.click(2,2));
   await rejectDiscard(()=>action('csv').click());
   assert.equal(choosers.length,0);
   await action('review').click();await fits();
   if(width===320)await audit('#setupDialog');
   await p.evaluate(()=>document.documentElement.style.fontSize='200%');await fits();
   await p.evaluate(()=>document.documentElement.style.fontSize='');
   await action('depot').click();
   assert.match(await el('#setupDialog [role=alert]').innerText(),/bestätigen/);
   assert.equal(await read(),null);
   p.once('dialog',d=>d.accept());await action('cancel').click();
   await el('#setupDialog').waitFor({state:'hidden'});
   assert.equal(await read(),null);
   assert.ok(await el('#dashboardAddAsset').evaluate(x=>x===document.activeElement));
   assert.equal(await p.evaluate(()=>window.portfolioWrites),0);
  }
  await p.setViewportSize({width:390,height:850});
  await el('#dashboardAddAsset').click();await manual.tap();
  await field('date').fill('2025-04-10');
  await typeSelect.selectOption('flex');await field('quantity').fill('25');
  p.once('dialog',d=>d.accept());await typeSelect.selectOption('etf');
  assert.equal(await field('quantity').inputValue(),'');
  assert.equal(await field('rate').count(),0);
  await field('name').fill('Test ETF');await field('quantity').fill('2');
  await field('currency').selectOption('USD');await field('fx').fill('0,90');
  await field('price').fill('50');await field('depotTotal').fill('90');
  await action('another').click();await typeSelect.selectOption('crypto');
  assert.equal(await field('isin').count(),0);
  await field('name').fill('Test Token');await field('symbol').fill('TEST');
  await field('network').fill('Testnetz');await field('quantity').fill('0,25');
  await field('partial').check();await fits();await action('review').click();
  assert.match(await el('#setupDialog').innerText(),/Test ETF.*TEST · Testnetz.*Teilbestand/s);
  await action('edit').first().click();
  assert.equal(await typeSelect.inputValue(),'etf');
  assert.equal(await field('fx').inputValue(),'0,90');
  assert.equal(await field('depotTotal').inputValue(),'90');
  await action('edit').click();assert.equal(await field('network').inputValue(),'Testnetz');
  p.once('dialog',d=>d.accept());
  const [alternative]=await Promise.all([p.waitForEvent('filechooser'),action('csv').click()]);
  assert.equal(await alternative.element().getAttribute('id'),'csvFile');await el('#cancelDialog').click();
  assert.equal(await read(),null);assert.equal(await p.evaluate(()=>window.portfolioWrites),0);
  await el('#dashboardRestore').click();
  const [file]=await Promise.all([p.waitForEvent('filechooser'),action('local').click()]);
  assert.equal(await file.element().getAttribute('id'),'backupFile');
  await el('#dashboardAddAsset').click();
  const [csv]=await Promise.all([p.waitForEvent('filechooser'),action('csv').click()]);
  assert.equal(await csv.element().getAttribute('id'),'csvFile');await el('#cancelDialog').click();
  await el('#dashboardAddAsset').click();
  await field('date').fill('2025-04-10');
  await manual.tap();
  for(const type of ['fixed','fixed','flex']){
   if(await action('another').isVisible())await action('another').click();
   await typeSelect.selectOption(type);
   await field('quantity').last().fill(type==='fixed'?'1.000,00':'100');
   await field('rate').last().fill('2,5');
  }
  await action('review').click();
  assert.equal(await field('startDate').count(),2);
  await field('startDate').first().fill('2025-03-01');
  await field('maturityDate').first().fill('2025-03-01');
  await field('approved').check();await action('depot').click();
  assert.equal(await read(),null);
  assert.match(await el('#setupDialog [role=alert]').innerText(),/Fälligkeit/);
  await field('maturityDate').first().fill('');
  assert.equal(await field('approved').isChecked(),false);
  await field('maturityDate').last().fill('2026-04-10');
  await action('edit').first().click();
  assert.equal(await field('account').inputValue(),'Festgeld 1');
  await action('review').click();
  assert.equal(await field('startDate').first().inputValue(),'2025-03-01');
  assert.equal(await field('maturityDate').last().inputValue(),'2026-04-10');
  assert.equal(await p.evaluate(()=>window.portfolioWrites),0);
  await field('approved').check();
  // Abort the first actual IndexedDB write, then retry the same reviewed draft.
  await p.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    const req=put.apply(this,arguments);
    if(this.name==='records'&&key==='portfolio'){
     IDBObjectStore.prototype.put=put;
     this.transaction.abort();
    }
    return req;
   };
  });
  await action('depot').click();
  await p.waitForFunction(()=>!document.querySelector('#setupDialog').hasAttribute('aria-busy'));
  assert.ok(await el('#setupDialog').isVisible());
  assert.equal(await read(),null);
  await action('depot').dblclick();
  await el('#setupDialog').waitFor({state:'hidden'});
  await el('#totalValue').waitFor({state:'visible'});
  assert.ok(await el('#totalValue').evaluate(x=>{
   const rect=x.getBoundingClientRect();
   return x===document.activeElement&&rect.top>=0&&rect.bottom<=innerHeight&&rect.width>1&&rect.height>1;
  }),'visible focus on totalValue');
  const record=await read(),model=JSON.parse(record.raw);
  assert.equal(record.revision,1);
  assert.equal(model.version,7);
  assert.equal(new Set(model.accounts.map(a=>a.id)).size,3);
  assert.deepEqual(model.openingPositions.map(o=>[o.quantityExact,o.asOf]),['1000','1000','100'].map(q=>[q,'2025-04-10']));
  for(const name of ['bookings','externalCashFlows','journalEntries'])assert.deepEqual(model[name],[]);
  assert.equal(model.accounts[2].cashTerms,undefined);
  assert.equal(model.accounts[0].cashTerms.maturityDate,null);
  assert.equal(model.accounts[1].cashTerms.startDate,null);
  assert.equal(model.accounts[0].cashTerms.startDate,'2025-03-01');
  assert.equal(model.accounts[1].cashTerms.maturityDate,'2026-04-10');
  await el('#mobileNav [data-page=bookings]').click();
  await el('#addBooking').click();
  const labels=['Klarna · Festgeld 1 · Festgeld','Klarna · Festgeld 2 · Festgeld'];
  for(const select of ['bookingPosition','bookingTarget']){
   assert.deepEqual((await el('#'+select+' option[value]:not([value=""])').allTextContents()).slice(0,2),labels);
  }
  await el('#bookingPosition').selectOption({label:labels[1]});
  await el('#bookingType').selectOption('deposit');
  await el('#editorForm [name=quantity]').fill('7');
  for(const day of ['2025-04-09','2025-04-10']){
   await el('#editorForm [name=date]').fill(day);
   await el('#saveDialog').click();
   await el('#dialogError').waitFor();
   assert.match(await el('#dialogError').innerText(),/Bestandsnachweis/);
   assert.equal((await read()).raw,record.raw);
  }
  p.once('dialog',d=>d.accept());await el('#cancelDialog').click();
  await el('#mobileNav [data-page=dashboard]').click();
  await p.reload();await el('#totalValue').waitFor();
  assert.equal(await read().then(r=>r.raw),record.raw);
  assert.ok(await el('#onboarding').isHidden());
  await p.getByRole('button',{name:'Positionen aktualisieren',exact:true}).tap();await manual.tap();
  assert.match(await el('#setupManual').innerText(),/leeres EUR-Sparkonto/);
  assert.ok(await action('csv').isVisible());await cancel.tap();
  assert.equal(await p.evaluate(()=>window.portfolioWrites),0);
  assert.equal(await el('.market-cell:visible').count(),0);
  await el('#mobileNav [data-page=positions]').click();
  await el('#addWizard').click();await el('#wizardDialog').waitFor();
  assert.ok(await el('#setupDialog').isHidden());
  await p.keyboard.press('Escape');await el('#wizardDialog').waitFor({state:'hidden'});
  assert.deepEqual(await read(),record);
  await el('#mobileNav [data-page=more]').click();
  const first=model.accounts[0];
  await el('[data-provider-settings="'+first.providerId+'"]').evaluate(e=>e.open=true);
  const edit=el('#providerSettings [data-action=edit-account][data-id="'+first.id+'"]');
  for(const [start,end] of [['2025-03-01','2026-03-01'],['2025-02-01','2026-02-01'],['','2026-02-01'],['','']]){
   await clickDisclosed(edit);
   await el('#cashTermsDisclosure').evaluate(e=>e.open=true);
   for(const [id,value] of [['termStartDate',start],['termMaturityDate',end]]){
    const input=el('#'+id);
    await input.fill(value);
    const actual=await input.evaluate(x=>({value:x.value,valid:x.checkValidity(),message:x.validationMessage}));
    assert.deepEqual(actual,{value,valid:true,message:''},engine+' · '+id+' · '+(value||'remove date'));
   }
   await el('#saveDialog').click();
   try{await el('#editDialog').waitFor({state:'hidden'});}
   catch(error){
    const detail=await el('#editorForm').evaluate(form=>({
     message:form.querySelector('#dialogError')?.textContent,
     invalid:[...form.querySelectorAll('input:invalid')].map(x=>[x.id,x.validationMessage])
    }));
    throw Error(engine+' · contract edit '+start+' / '+end+' · '+JSON.stringify(detail),{cause:error});
   }
   const after=JSON.parse((await read()).raw);
   assert.deepEqual(after.accounts.map(a=>a.id),model.accounts.map(a=>a.id));
   assert.deepEqual(after.accounts.slice(1),model.accounts.slice(1));
   assert.equal(after.accounts[0].cashTerms.startDate,start||null);
   assert.equal(after.accounts[0].cashTerms.maturityDate,end||null);
   for(const key of ['positions','openingPositions','bookings','journalEntries','externalCashFlows'])assert.deepEqual(after[key],model[key]);
  }
  await el('[data-section="moreData"]').click();
  assert.match(await el('#backupStatus').innerText(),/Datenversion 7/);
  const download=p.waitForEvent('download');
  await el('#exportBackup').click();
  const bytes=readFileSync(await (await download).path());
  assert.equal(JSON.parse(bytes).version,7);
  const restored=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:850}});
  restored.setDefaultTimeout(12000);
  await restored.goto(base);
  await restored.locator('#dashboardRestore').click();
  const chooser=restored.waitForEvent('filechooser');
  await restored.locator('#setupDialog [data-setup=local]').click();
  restored.once('dialog',d=>d.accept());
  await (await chooser).setFiles({name:'synthetic.json',mimeType:'application/json',buffer:bytes});
  await restored.locator('#onboarding').waitFor({state:'hidden'});
  await restored.reload();
  await restored.locator('#mobileNav [data-page=bookings]').click();
  await restored.locator('#addBooking').click();
  await restored.locator('#bookingPosition').selectOption({label:labels[0]});
  await restored.locator('#bookingType').selectOption('deposit');
  await restored.locator('#editorForm [name=quantity]').fill('7');
  await restored.locator('#editorForm [name=date]').fill('2025-04-10');
  await restored.locator('#saveDialog').click();
  await restored.locator('#dialogError').waitFor();
  assert.match(await restored.locator('#dialogError').innerText(),/Bestandsnachweis/);
  await restored.close();

  // More → Accounts: an older setup observation, a missing quote and an undated opening share a depot.
  await p.evaluate(async()=>{
   const {prepareHoldings}=await import('/src/setup-holdings.js');
   const {blankModel}=await import('/src/model.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const rows=['ETF <A>','ETF B','ETF C'].map((name,i)=>({type:'etf',account:'Testdepot',name,
    quantity:'1',currency:'EUR',price:i===1?'':'50'}));
   const {draft}=prepareHoldings(blankModel(),{date:'2025-04-10',rows});
   draft.settings.autoRefresh='off';
   for(const i of [0,2])Object.assign(draft.positions[i],{quoteAsOf:'2026-01-15',quoteSource:'Test',quoteQuality:'verified-listing'});
   delete draft.openingPositions[2].setupObservation;
   draft.openingPositions[2].asOf=null;
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(draft);}finally{store.close();}
   history.replaceState(null,'','/');
  });
  await p.clock.setFixedTime(new Date('2026-01-16T12:00:00Z'));
  await p.setViewportSize({width:320,height:850});await p.reload();
  await el('#totalValue').waitFor();
  const baseline=await read();
  await el('#mobileNav [data-page=more]').click();
  await el('#providerSettings [data-provider-settings]>summary').click();
  await el('#providerSettings [data-account-evidence]>summary').click();
  const details=el('.account-evidence-body');
  const dates=details.locator('li').filter({hasText:'Bestandsstichtag'});
  assert.equal(await dates.count(),2);
  assert.match(await dates.first().innerText(),/^ETF <A> · Bestandsstichtag bei Einrichtung 10\.04\.2025 · Kursstand 15\.01\.2026/);
  assert.match(await dates.last().innerText(),/^ETF B · Bestandsstichtag bei Einrichtung 10\.04\.2025 · Kursstand unbekannt · Kein Kurs$/);
  assert.match(await dates.first().innerText(),/ · Anbieterkurs neuer als Bestandsnachweis$/);
  assert.equal(await details.locator('li').filter({hasText:'ETF C'}).innerText(),'ETF C · Bestandsbestätigung unbekannt · Kursstand 15.01.2026 · Datierter Anbieterkurs');
  assert.match(await details.innerText(),/Eröffnungen ohne eigenes Datum: 1/);
  for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:850});
   assert.ok(await details.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.deepEqual(await read(),baseline);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);

  // A second tab committing while the review is open must win unchanged.
  const other=await browser.newContext({serviceWorkers:'block'});
  const a=await other.newPage(),b=await other.newPage();
  for(const tab of [a,b]){
   tab.setDefaultTimeout(9000);
   await tab.goto(base);
   await tab.locator('#dashboardAddAsset').click();
   await tab.locator('#setupManual summary').click();
   await tab.getByRole('combobox',{name:'Positionsart'}).selectOption('flex');
   await tab.locator('#setupDialog [name=date]').fill('2025-04-10');
   await tab.locator('#setupDialog [name=quantity]').fill(tab===a?'10':'20');
   await tab.locator('[data-setup=review]').click();
   await tab.locator('#setupDialog [name=approved]').check();
  }
  await b.locator('[data-setup=depot]').click();
  await b.locator('#setupDialog').waitFor({state:'hidden'});
  await a.locator('[data-setup=depot]').click();
  await a.locator('#setupDialog [role=alert]').waitFor();
  await b.reload();await b.locator('#totalValue').waitFor();
  assert.match(await b.locator('#totalValue').innerText(),/20,00/);
  await other.close();
  console.log(engine+' · setup, cancellation, explicit confirmation, reload, contract edits and protected JSON restore passed');
 }finally{await browser.close();}
 if(engine==='chromium')await import('./browser-holdings-reminder.mjs');
}
