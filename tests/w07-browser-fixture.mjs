// Used by browser-screenshot-host.mjs with the same offline #727 chooser.
// Only synthetic screenshots and a fixed, independent local source mapping.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {journal,csv,proposal,isin,date,amount,start,end,next,fund,token,newIsin,withPrices} from './w07-fixture.mjs';
import {blankModel} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {replayJournalQuantities} from '../src/transactions.js';
import {portfolioTwr,portfolioXirr,portfolioExternalFlows} from '../src/performance.js';
import {historicalQuantityRows} from '../src/historical-position-value.js';
import {undoFromBookings} from './csv-format-browser-fixture.mjs';

function mixedSelection(fixture){
 const token={type:'crypto',account:'Wallet',symbol:'ABC',name:'Token',network:'Ethereum',quantity:'1',currency:'EUR'};
 const fixed={type:'fixed',account:'Vertrag A',quantity:'1200'};
 const model=prepareHoldings(blankModel(),{date:'2025-01-31',rows:[
  {type:'etf',name:'Testfonds',account:'Depot A',isin,currency:'EUR',price:'50',quantity:'10'},
  {...fixed,rate:'2.5'},{...fixed,account:'Vertrag B',maturityDate:'2025-12-31'},token,{...token,symbol:'XYZ'}
 ]}).draft;
 model.settings.autoRefresh='off';
 const {bindings}=proposal(model,[{},{index:1},{index:2},{index:3}]);
 bindings['2-1']=bindings['1-3'];delete bindings['1-3'];
 const first=structuredClone(fixture('newBalance')),second=structuredClone(first);
 first.rows.push(...fixture('mixed').rows.slice(2,4).map(row=>({...row,date})));
 second.rows.push({...second.rows[0],...token,provider:'Ledger',box:[10,300,900,450],isin:null,quantity:amount('2')});
 return {model,bindings,answers:[first,second]};
}

function reviewSelection(fixture,entry){
 const model=entry==='mixedSum'?withPrices(journal({settled:true})):
  entry==='sum'?journal():prepareHoldings(blankModel(),{date:start,rows:[entry==='token'?token:fund]}).draft;
 model.settings.autoRefresh='off';
 const {bindings}=proposal(model),answer=structuredClone(fixture('newBalance')),row=answer.rows[0];
 answer.coverage='complete';
 if(entry==='sum'||entry==='mixedSum'){
  if(entry==='mixedSum'){
   bindings['1-1']={...bindings['1-0'],positionId:null,isin:newIsin};
   answer.rows.push({...row,box:[10,245,980,450],isin:newIsin,name:'Zweiter Fonds',quantity:amount('2'),price:amount('51')});
  }
  row.price=amount('50');
  answer.rows.push({...fixture('mixed').rows[1],box:[10,455,980,530],date,reported:amount(entry==='sum'?'601':'703')});
 }else{
  bindings['1-0'].positionId=null;
  row.quantity=amount('2');
  if(entry==='scope'){
   withPrices(model);row.isin=bindings['1-0'].isin=newIsin;row.name='Zweiter Fonds';
  }else Object.assign(row,{type:'crypto',provider:'Ledger',account:token.account,name:'Token B',isin:null,symbol:'BBB',network:'Ethereum'});
 }
 return {model,bindings,answers:[answer]};
}

function checkMixedSum(before,after){
 const [fund,,added]=after.positions;
 assert.deepEqual(after.holdingObservations.map(r=>[r.positionId,r.instrument,r.asOf,r.quantityExact]),
  [[fund.id,isin,date,'12'],[added.id,newIsin,date,'2']]);
 for(const key of ['bookings','journalEntries','externalCashFlows','snapshots','priceHistories'])assert.deepEqual(after[key],before[key]);
 assert.deepEqual(after.positions.slice(0,-1),before.positions);
 assert.deepEqual([added.quantityExact,added.costBasisExact,added.priceExact,added.quoteAsOf],['0',null,'51',date]);
 assert.deepEqual(after.openingPositions.slice(0,-1),before.openingPositions);
 const opening=after.openingPositions.at(-1);
 assert.deepEqual([opening.positionId,opening.quantityExact,opening.asOf,opening.setupObservation],[added.id,'0',null,undefined]);
 assert.ok(historicalQuantityRows(after,added.id,[start,end,date,next]).every(r=>r.quantityExact===null));
 const {costs}=replayJournalQuantities(after,{includeCosts:true});
 assert.deepEqual(costs.get(fund.id),replayJournalQuantities(before,{includeCosts:true}).costs.get(fund.id));
 assert.deepEqual(costs.get(added.id).lots,[]);
 assert.deepEqual(portfolioExternalFlows(after),portfolioExternalFlows(before));
 const returns=m=>[portfolioTwr(m,start,end),portfolioXirr(m,start,end)];
 assert.deepEqual(returns(after),returns(before));
 assert.deepEqual([portfolioTwr(after,start,date),portfolioXirr(after,start,date)],[null,null]);
}

export async function verifyW07(browser,{inputs,origin,types,fixture,observedSetup}){
 for(const [width,entry] of [[390,'scope'],[390,'token'],[390,'sum'],[390,'mixedSum'],[768,'mixed'],[1280,'more'],[390,'positions'],[320,'dashboard']]){
  const context=await browser.newContext({viewport:{width,height:840},hasTouch:true,offline:true,serviceWorkers:'block'});
  const mixed=entry==='mixed',seed=journal();
  const reviewCase=['scope','token','sum','mixedSum'].includes(entry);
  const {model,bindings,answers}=reviewCase?reviewSelection(fixture,entry):mixed?mixedSelection(fixture):{model:seed,...proposal(seed)};
  if(!reviewCase)bindings['2-0']=bindings['1-0'];
  const errors=[],password='synthetic-w07-password';
  await context.route('**/*',route=>{
   const request=route.request(),u=new URL(request.url()),path=u.pathname.slice(1)||'index.html';
   if(u.origin===origin&&request.method()==='GET'&&!request.postData()){
    const js={contentType:types.js};
    if(path==='seed')return route.fulfill({contentType:types.html,body:'<!doctype html>'});
    if(path==='src/setup-ui.js')return route.fulfill(u.search==='?original'?{...js,body:observedSetup}:{...js,path:'tests/screenshot-host-fixture.mjs'});
    if(path==='w07-etf-proof.js')return route.fulfill({...js,path:'tests/w07-etf-proof.mjs'});
    if(path==='fixture-source.js')return route.fulfill({...js,body:'export default '+JSON.stringify({bindings})});
    if(inputs.has(path))return route.fulfill({...js,body:inputs.get(path)});
    if(/^(index\.html|styles\.css|manifest\.webmanifest|src\/[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
     return route.fulfill({path,contentType:types[path.split('.').at(-1)]});
   }
   errors.push(request.method()+' '+u.pathname);return route.abort();
  });
  await context.addInitScript(({answer,answers})=>{
   window.probe={answer,answers,revision:0,calls:[],selections:[],events:[],attempts:[],replies:0};
   const put=IDBObjectStore.prototype.put,transactions=new Map();
   window.writes=[];
   IDBObjectStore.prototype.put=function(value,key){
    if(this.name==='records'){
     if(!transactions.has(this.transaction))transactions.set(this.transaction,transactions.size+1);
     window.writes.push([transactions.get(this.transaction),key.split('/')[0]]);
     if(key==='portfolio'&&window.failOnce){window.failOnce=false;this.transaction.abort();throw Error('Speicherfehler');}
    }
    return put.apply(this,arguments);
   };
  },{answer:fixture('newBalance'),answers});
  const ready=p=>p.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length>0);
  const page=async()=>{
   const p=await context.newPage();p.setDefaultTimeout(7500);
   p.on('pageerror',e=>errors.push(e.message));return p;
  };
  const p=await page(),el=s=>p.locator(s);
  const nav=(p,key)=>p.locator('#mobileNav [data-page='+key+']:visible,#sidebarNav [data-page='+key+']:visible').tap();
  const read=()=>p.evaluate(async()=>{
   const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{
    const req=db.transaction('records').objectStore('records').get('portfolio');
    const record=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
    return {...record,data:JSON.parse(record.raw)};
   }finally{db.close();}
  });
  const start=async p=>{await p.goto(origin+'/');await ready(p);};
  const action=(p,key)=>p.locator('[data-setup='+key+']');
  const closed=p=>p.locator('#editDialog').waitFor({state:'hidden'});
  const fit=p=>p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#setupDialog')].every(x=>x.scrollWidth<=x.clientWidth+1));
  try{
   await p.goto(origin+'/seed');
   await p.evaluate(async m=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();await s.initialize({deferNew:true});await s.save(m);s.close();
   },model);
   await start(p);
   const before=await read();
   const picture=async w=>({name:'synthetic.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await p.evaluate(async w=>{
    const c=new OffscreenCanvas(w,24);c.getContext('2d').fillRect(0,0,w,24);
    return [...new Uint8Array(await (await c.convertToBlob({type:'image/jpeg'})).arrayBuffer())];
   },w))});
   const files=[await picture(200),await picture(180)];
   async function choose(p,selected){
    const panel=p.locator('[data-offline-selection]');
    const button=name=>panel.getByRole('button',{name,exact:true});
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),button('Bilder auswählen').tap()]);
    const count=()=>p.evaluate(()=>probe.calls.length),initial=await count();
    await chooser.setFiles(selected);await button('Mit OpenAI auslesen').waitFor();assert.equal(await count(),initial);
    await button('Mit OpenAI auslesen').press('Enter');
    const summary=p.locator('#setupComparison');
    await summary.locator('details').first().waitFor();
    assert.equal(await count(),initial+selected.length);
    return summary;
   }
   async function review(p,from='dashboard',repeat=false){
    if(from==='dashboard'||from==='mixed')await p.getByRole('button',{name:'Positionen aktualisieren',exact:true}).tap();
    if(from==='positions'){
     await nav(p,'positions');await p.locator('#addWizard').tap();await p.locator('#wizardHoldings').tap();
    }
    if(from==='more'){
     await nav(p,'more');await p.locator('#sectionNav [data-section=moreAccounts]').click();
     const button=p.locator('#providerSettings [data-action=add-holdings]').first();
     for(const selector of ['[data-provider-settings]','[data-account-evidence]']){
      const group=p.locator('#providerSettings '+selector).first();
      if(await group.getAttribute('open')===null)await group.locator('summary').first().tap();
     }
     await button.tap();
    }
    const summary=await choose(p,files);
    await summary.getByText('Überschneidung · nur einmal gezählt.').waitFor();
    if(repeat){
     assert.match(await summary.innerText(),/Bereits bestätigt/);
     assert.equal(await summary.locator('input').count(),mixed?1:0);
     if(!mixed)assert.equal(await action(p,'review').count(),0);
     return;
    }
    if(mixed){
     assert.equal(await summary.locator('input:checked').count(),4);
     await summary.locator('[name=update-1]').uncheck();
     assert.match(await summary.innerText(),/Vertrag A.*Vertrag B.*Ledger.*1 → 2.*1 unverändert/s);
    }
    assert.match(await summary.innerText(),/Teilbild.*10 → 12 · Differenz \+2/s);
    assert.ok(await fit(p));await action(p,'review').tap();
    await p.locator('[name=approved]').check();assert.ok(await fit(p));
   }
   const cancel=async p=>{p.once('dialog',d=>d.accept());await action(p,'cancel').tap();await closed(p);};
   if(reviewCase){
    async function submit(pattern){
     await p.getByRole('button',{name:'Positionen aktualisieren',exact:true}).tap();
     const summary=await choose(p,files.slice(0,1));
     if(!pattern){
      assert.equal(await action(p,'review').count(),0);
      assert.equal(await summary.locator('input').count(),0);
      await cancel(p);return;
     }
     assert.match(await summary.innerText(),pattern);
     await action(p,'review').tap();
     if(entry==='mixedSum')assert.deepEqual(await read(),before);
     await el('[name=approved]').check();
     await action(p,'depot').click();await closed(p);
    }
    if(entry==='sum'||entry==='mixedSum'){
     await submit(null);assert.deepEqual(await read(),before);
     await p.evaluate(value=>{probe.answers[0].rows.at(-1).reported=value;},amount(entry==='sum'?'600':'702'));
    }
    if(entry==='sum'){
     await submit(/10 → 12/);
     assert.equal((await read()).data.holdingObservations[0].quantityExact,'12');
     assert.deepEqual((await read()).data.journalEntries,before.data.journalEntries);
     console.log('PASS W07 #727 exact 600 accepted, 601 blocked, journal unchanged');
    }else{
     await submit(entry==='mixedSum'?/10 → 12.*Neue Position.*Neu · 2/s:/Neue Position/);
     const saved=await read();
     if(entry==='mixedSum'){
      assert.equal(saved.revision,before.revision+1);
      const writes=await p.evaluate(()=>window.writes);
      assert.deepEqual(writes.filter(([,key])=>['portfolio','booking-undo'].includes(key)).sort(),[[1,'booking-undo'],[1,'portfolio']]);
      checkMixedSum(before.data,saved.data);
     }
     await nav(p,'more');await el('#sectionNav [data-section=moreData]').click();
     const [d]=await Promise.all([p.waitForEvent('download'),el('#exportBackup').click()]);
     const file={name:d.suggestedFilename(),mimeType:'application/json',buffer:await readFile(await d.path())};
     await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
     assert.deepEqual((await read()).data,before.data);
     await nav(p,'more');await el('#sectionNav [data-section=moreData]').click();
     const [open]=await Promise.all([p.waitForEvent('filechooser'),el('#importBackup').click()]);
     p.once('dialog',d=>d.accept());await open.setFiles(file);
     await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('wiederhergestellt'));
     assert.deepEqual((await read()).data,saved.data);
     // Bind to the restored local ID, independently of the mocked picture.
     if(entry!=='mixedSum')bindings['1-0'].positionId=saved.data.positions[1].id;
     await start(p);
     if(entry==='scope'||entry==='mixedSum'){
      assert.match(await el('#miniScope').innerText(),/Teilbestand.*Gesamtportfolio offen/);
      await nav(p,'history');
      await el('#historyValueLabel').waitFor();
      await el('#historyCoverage > summary').click();
      await el('#historySourceStatus').waitFor();
      assert.match(await el('#historySourceStatus').innerText(),/Teilbestand.*Gesamtportfolio offen/);
      assert.match(await el('#historyValueLabel').innerText(),/Teilbestand/);
      assert.match(await el('#performanceSummary').textContent(),entry==='scope'?/Teilbestand.*TTWROR 10,00/:/Teilbestand.*TTWROR 5,00/);
      assert.match(await el('#performancePeriod').textContent(),/08.01.2025.*01.03.2025.*Teilbestand/);
      console.log(entry==='scope'?'PASS W07 #727 new ETF, export, undo, restore, dashboard + history scoped, TTWROR 10.00%':
       'PASS W07 #727 mixed ETF 702 accepted, 703 blocked, journal + FIFO + flows unchanged, export, undo, restore, scoped TTWROR 5.00%');
     }else{
      await p.evaluate(values=>Object.assign(probe.answers[0].rows[0],values),{date:next,quantity:amount('3'),network:'Solana'});
      await submit(null);assert.deepEqual((await read()).data,saved.data);
      await p.evaluate(()=>{probe.answers[0].rows[0].network='Ethereum';});
      await submit(/2025-03-31.*2 → 3/s);
      assert.deepEqual((await read()).data.holdingObservations.map(r=>[r.asOf,r.quantityExact]),[[date,'2'],[next,'3']]);
      console.log('PASS W07 #727 new BBB, export, undo, restore, wrong network blocked, Ethereum 2 → 3');
     }
    }
    assert.deepEqual(errors,[]);continue;
   }
   await review(p,entry);
   await action(p,'back').tap();assert.ok(await el('[name=update-0]').isChecked());
   if(entry==='dashboard'){
    await el('#setupManual summary').tap();
    const select=()=>el('#setupAccount').selectOption(model.positions[0].accountId);
    for(const trigger of [select,()=>action(p,'csv').tap()]){
     const prompt=p.waitForEvent('dialog').then(async d=>{await d.dismiss();return d.message();});
     await trigger();assert.match(await prompt,/Eingaben verwerfen/);
     assert.equal(await el('#setupAccount').inputValue(),'');
     assert.ok(await el('[name=update-0]').isChecked());
    }
    await action(p,'review').tap();await action(p,'back').tap();
    await el('#setupManual summary').tap();
    p.once('dialog',d=>d.accept());await select();
    assert.equal(await el('[data-offline-selection],#setupComparison').count(),0);
    await el('#setupDialog [name=date]').fill(date);
    await el('#setupDialog [name=name]').fill('Ergänzung');
    await el('#setupDialog [name=quantity]').fill('3');
    await action(p,'review').tap();
    assert.ok(await el('[name=approved]').isEnabled());
    assert.equal(await el('dialog[open]').count(),1);
    assert.deepEqual(await p.evaluate(()=>window.writes),[]);
   }
   await cancel(p);assert.deepEqual(await read(),before);
   const stale=entry==='dashboard'?await page():null;
   if(stale){
    await start(stale);await review(stale);
    await review(p);await p.evaluate(()=>{window.failOnce=true;});
    await action(p,'depot').click();await el('#setupDialog [role=alert]').filter({hasText:/Speicher/}).waitFor();
    assert.deepEqual(await read(),before);
    await cancel(p);await start(p);
   }
   await review(p,entry);
   assert.deepEqual(await read(),before);
   await action(p,'depot').evaluate(b=>{b.click();b.click();});await closed(p);
   const saved=await read(),writes=await p.evaluate(()=>window.writes);
   assert.equal(saved.revision,before.revision+1);
   assert.deepEqual(writes.filter(([,key])=>['portfolio','booking-undo'].includes(key)).sort(),[[1,'booking-undo'],[1,'portfolio']]);
   assert.equal(saved.data.version,8);assert.equal(saved.data.holdingObservations.length,mixed?3:1);
   if(mixed)assert.deepEqual(saved.data.holdingObservations.map(r=>[r.positionId,r.quantityExact]),[
    [model.positions[0].id,'12'],[model.positions[2].id,'1250'],[model.positions[3].id,'2']]);
   assert.equal(saved.data.holdingObservations[0].quantityExact,'12');
   for(const k of ['bookings','journalEntries','openingPositions','externalCashFlows','positions'])assert.deepEqual(saved.data[k],before.data[k]);
   if(stale){
    await action(stale,'depot').click();
    await stale.locator('#setupDialog [role=alert]').filter({hasText:/anderen Tab|geändert/}).waitFor();
    assert.deepEqual(await read(),saved);await stale.close();
   }
   async function checkDisplay(){
    await start(p);
    await el('#providerOverview summary.provider-row').filter({hasText:'Flatex'}).first().tap();
    assert.match(await el('#providerOverview').innerText(),/12 Stk.*Historie und Einstand offen/s);
    await nav(p,'positions');
    const card=el('.position-entry').filter({hasText:'Testfonds'}).first();
    await card.locator('.holding-expand > summary').tap();
    await el('.position-detail-note').filter({hasText:/Bestandsnachweis.*12.*Journal 10/}).waitFor();
    assert.match(await card.locator('.holding-quantity').innerText(),/12 Stk/);
    await nav(p,'dashboard');
   }
   await checkDisplay();await review(p,'dashboard',true);await cancel(p);
   assert.deepEqual(await read(),saved);
   const undo=async()=>{
    await undoFromBookings(p);await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('rückgängig gemacht'));
   };
   if(stale){
    await nav(p,'more');await el('#sectionNav [data-section=moreData]').click();
    // Ordinary saves cannot use a valid pre-observation draft to erase evidence.
    const rejected=await p.evaluate(async data=>{
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const store=new PortfolioStorage();
     try{await store.initialize();await store.save(data);}
     catch(error){return error.message;}
     finally{store.close();}
    },before.data);
    assert.match(rejected,/Bestandsnachweise/);
    const [older]=await Promise.all([p.waitForEvent('filechooser'),el('#importBackup').click()]);
    const warning=p.waitForEvent('dialog').then(async d=>{const message=d.message();await d.dismiss();return message;});
    await older.setFiles({name:'earlier.json',mimeType:'application/json',buffer:Buffer.from(before.raw)});
    assert.match(await warning,/Bestandsnachweise/);
    assert.deepEqual(await read(),saved);
    const download=async selector=>{
     const [d]=await Promise.all([p.waitForEvent('download'),el(selector).click()]);
     return {name:d.suggestedFilename(),mimeType:'application/json',buffer:await readFile(await d.path())};
    };
    const plain=await download('#exportBackup');assert.equal(JSON.parse(plain.buffer).version,8);
    await el('#backupPasswordSetup > summary').click();
    for(const id of ['#backupPassword','#backupPasswordConfirm'])await el(id).fill(password);
    await el('#saveBackupPassword').click();const encrypted=await download('#exportEncryptedBackup');
    assert.ok(!encrypted.buffer.includes('holdingObservations'));
    for(const file of [plain,encrypted]){
     await undo();assert.equal((await read()).data.holdingObservations,undefined);
     await nav(p,'more');await el('#sectionNav [data-section=moreData]').click();
     const prompts=[];
     const respond=d=>{prompts.push(d.type());return d.type()==='prompt'?d.accept(password):d.accept();};
     p.on('dialog',respond);
     const [chooser]=await Promise.all([p.waitForEvent('filechooser'),el('#importBackup').click()]);
     await chooser.setFiles(file);
     await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('wiederhergestellt'));
     p.off('dialog',respond);assert.ok(prompts.includes('confirm'));
     if(file===encrypted)assert.ok(prompts.includes('prompt'));
     await checkDisplay();assert.deepEqual((await read()).data,saved.data);
    }
    await nav(p,'bookings');
    const [choose]=await Promise.all([p.waitForEvent('filechooser'),el('#openCSVImport').tap()]);
    await choose.setFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv())});
    await el('#saveDialog:enabled').click();await closed(p);
    const after=await read();
    assert.deepEqual(after.data.positions.map(x=>x.quantityExact),['12']);
    assert.equal(after.data.observationBaseVersion,6);
    await start(p);await nav(p,'positions');assert.match(await el('.holding-quantity').innerText(),/12 Stk/);
    await undo();await checkDisplay();
   }
   await undo();assert.deepEqual((await read()).data,before.data);
   assert.deepEqual(errors,[]);
   console.log('PASS W07',width,entry,'two files, cancel, review, atomic commit, repeat, reload, undo',
    stale?'aborted transaction, stale tab, old draft refused, older restore cancelled, plain + encrypted downloads and restores, CSV and undo':'');
  }catch(error){
   console.error(entry,errors,(await el('dialog[open],#toast').allInnerTexts()).join(' ').slice(0,550));
   throw error;
  }finally{await context.close();}
 }
}
