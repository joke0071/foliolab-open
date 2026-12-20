import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel,createProvider} from '../src/model.js';

const base='http://127.0.0.1:4173/',failures=[];
const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE});
try{
 for(const width of [390,1440]){
  const mobile=width===390,context=await browser.newContext({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  context.setDefaultTimeout(5000);
  context.on('page',tab=>tab.on('pageerror',e=>failures.push(width+' '+e.message)));
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base)&&!url.startsWith(base+'api/'))return route.continue();
   failures.push('unexpected network request');return route.abort();
  });
  const writer=await context.newPage();
  const ready=tab=>tab.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await writer.goto(base);await ready(writer);
  const save=async marker=>{
   const model=blankModel();
   model.settings.autoRefresh='off';
   model.providers.push(createProvider({id:'synthetic-54321',name:'Testbank-'+marker}));
   await writer.evaluate(async fixture=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const store=new PortfolioStorage();
    try{await store.initialize();await store.save(fixture);}finally{store.close();}
   },model);
  };
  await save('initial');
  const page=await context.newPage(),button=page.locator('[data-header-status=storage]');
  // Mobile normally links to privacy settings. Exercise the hidden sidebar handler without adding a public control.
  const click=()=>mobile?button.evaluate(b=>b.click()):button.click();
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  for(const scenario of ['saved','conflict','saved-early','conflict-early','detached']){
   const conflict=scenario.startsWith('conflict'),early=scenario.endsWith('early'),detached=scenario==='detached';
   await page.goto(base+(detached?'?page=more#moreData':''));await ready(page);
   const before=await record();
   await page.evaluate(async()=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const proto=PortfolioStorage.prototype,check=proto.assertCurrent;
    // Delay one invocation, then use the actual store, IDB and revision comparison.
    window.delayCheck=gate=>{
     proto.assertCurrent=async function(){
      proto.assertCurrent=check;
      await new Promise(resolve=>gate.release=resolve);
      try{return await check.call(this);}finally{gate.finished=true;}
     };
    };
    delayCheck(window.firstCheck={});
    window.mask=(await import('/src/app.js')).setDashboardAmountsHidden;
    window.calls=[];
    const show=HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal=function(){
     calls.push(this.isConnected?'dialog':'detached dialog');return show.call(this);
    };
    for(const [target,methods] of [[IDBObjectStore.prototype,['add','put','delete','clear']],[Storage.prototype,['setItem','removeItem','clear']]]){
     for(const key of methods){
      const original=target[key];
      target[key]=function(...args){calls.push(key);return original.apply(this,args);};
     }
    }
   });
   await click();await page.waitForFunction(()=>typeof window.firstCheck.release==='function');
   await page.evaluate(({early,detached})=>{
    if(detached)document.getElementById('headerStatusDialog').remove();
    else{
     mask(true);
     if(early){mask(false);mask(true);mask(false);mask(true);mask(false);}
    }
   },{early,detached});
   const overlap=scenario==='saved-early';
   if(overlap){
    await page.evaluate(()=>delayCheck(window.nextCheck={}));
    await click();await page.waitForFunction(()=>typeof window.nextCheck.release==='function');
   }
   await page.evaluate(()=>{
    window.anchor={url:location.href,focus:document.activeElement,active:document.querySelector('.page.active')};
   });
   if(conflict)await save(scenario);
   const expected=await record();
   if(conflict){
    assert.equal(expected.revision,before.revision+1);
    assert.ok(expected.raw.includes('Testbank-'+scenario));
    assert.equal(await page.locator('body.portfolio-conflict').count(),0);
   }else assert.deepEqual(expected,before);
   await page.evaluate(()=>window.firstCheck.release());
   await page.waitForFunction(()=>window.firstCheck.finished);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const result=await page.evaluate(()=>({
    stable:anchor.url===location.href&&anchor.focus===document.activeElement&&anchor.active===document.querySelector('.page.active'),
    calls:[...calls],route:location.search+location.hash
   }));
   if(!early&&!detached)await page.evaluate(()=>mask(false));
   const state=await button.getAttribute('data-state'),want=conflict?'conflict':'saved';
   console.log(width,scenario,before.revision,expected.revision,state,result);
   if(!result.stable||result.calls.length||state!==want){failures.push(width+' '+scenario);continue;}
   assert.equal(await page.locator('#systemHeader').getAttribute('data-storage'),want);
   if(conflict){
    assert.match(await page.locator('#headLocalStorage').getAttribute('aria-label'),/Speicherkonflikt/);
    assert.match(await page.locator('#mobilePortfolioStatus').textContent(),/Datenstand veraltet/);
   }
   assert.match(await button.getAttribute('aria-label'),conflict?/Datenkonflikt/:/IndexedDB gespeichert/);
   assert.deepEqual(await record(),expected);
   if(detached)continue;
   assert.equal(page.url(),base);
   assert.deepEqual(await page.evaluate(()=>calls),[]);
   // Only a fresh action may navigate or open a status dialog.
   if(overlap)await page.evaluate(()=>window.nextCheck.release());
   else await click();
   if(!conflict){
    await page.waitForURL(base+'?page=more#moreData');
    await click();
   }
   await page.locator('#headerStatusDialog[open]').waitFor();
   assert.match(await page.locator('#headerStatusBody').innerText(),conflict?/Datenkonflikt/:/IndexedDB gespeichert/);
   if(conflict)await page.getByRole('button',{name:'Neu laden',exact:true}).waitFor();
   await page.keyboard.press('Escape');
   await page.locator('#headerStatusDialog').waitFor({state:'hidden'});
   assert.deepEqual(await page.evaluate(()=>calls),['dialog']);
   if(mobile&&scenario==='saved'){
    await page.locator('#headLocalStorage').tap();
    await page.waitForURL(base+'?page=more#morePrivacy');
   }
   assert.deepEqual(await record(),expected);
  }
  await context.close();
 }
 assert.deepEqual(failures,[]);
}finally{await browser.close();}
