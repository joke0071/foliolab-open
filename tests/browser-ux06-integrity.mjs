import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';

const base='http://127.0.0.1:4173/',fixture=blankModel(),providerId='broker-87313';
fixture.settings.autoRefresh='off';
fixture.providers.push(createProvider({id:providerId,name:'Testbank-87313'}));
for(const [id,count,day] of [['simple',1,17],['group',2,18],['empty',0,19]]){
 fixture.accounts.push(createAccount({id,providerId,name:'Festgeld-62914-'+id,type:'savings',
  cashTerms:{version:1,status:'bound',fixedTerm:true,startDate:'2021-08-13',maturityDate:'2041-09-'+day,outcome:'unconfirmed'}},fixture));
 for(let i=0;i<count;i++)fixture.positions.push(createPosition({id:id+i,providerId,accountId:id,name:'Einlage-92178-'+i,
  kind:'cash',quantity:6543.21,price:1,updatedAt:'2024-11-23T17:43:00Z'},fixture));
}
const draft='https://example.invalid/Entwurf-S94381';
const markers=/87313|62914|92178|6[.\s]?543[,.]21|2041|2024|17:43|Vertrag läuft|Gebunden|liquidity-(?:bound|note)|Letzte Aktualisierung einer Position|Entwurf-S94381/i;
const browser=await chromium.launch({executablePath:process.env.SHARED_CHROMIUM_EXECUTABLE});
const failures=[];
try{
 for(const width of [390,1440]){
  const mobile=width===390,context=await browser.newContext({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,timezoneId:'UTC',serviceWorkers:'block'});
  const page=await context.newPage(),cdp=await context.newCDPSession(page);
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>failures.push(error.message));
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base)&&!url.startsWith(base+'api/'))return route.continue();
   failures.push('unexpected network request');return route.abort();
  });
  await page.goto(base);
  await page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await page.evaluate(async model=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const store=new PortfolioStorage();
   try{await store.initialize();await store.save(model);}finally{store.close();}
  },fixture);
  await page.reload();
  const nav=key=>page.locator((mobile?'#mobileNav':'#sidebarNav')+' [data-page="'+key+'"]');
  const record=()=>page.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  const mask=flag=>page.evaluate(async value=>(await import('/src/app.js')).setDashboardAmountsHidden(value),flag);
  const check=async stage=>{
   const tree=(await cdp.send('Accessibility.getFullAXTree')).nodes.filter(node=>!node.ignored);
   const fields=await page.locator('input,select,textarea').evaluateAll(nodes=>nodes.map(el=>el.value).join(' '));
   const selection=await page.evaluate(()=>{
    const sel=getSelection();sel.selectAllChildren(document.body);
    const text=sel.toString();sel.removeAllRanges();return text;
   });
   const leaks=[];
   for(const [name,value] of Object.entries({DOM:await page.content(),text:await page.locator('body').innerText(),AX:JSON.stringify(tree),selection,fields})){
    const hits=[...new Set(value.match(new RegExp(markers,'gi')))];if(hits.length)leaks.push(name+'='+hits.join('/'));
   }
   console.log(width,stage,leaks.join(' ')||'clear');
   if(leaks.length)failures.push(stage+' '+leaks.join(' '));
  };
  await page.locator('#providerOverview .provider-accordion > summary').click();
  await page.locator('#cashTermsOverview > summary').click();
  const overview=page.locator('#providerOverview,#liquidityOverview');
  const original=await overview.allInnerTexts();
  for(const marker of ['17.09.2041','18.09.2041','19.09.2041','17:43','Vertrag läuft'])assert.ok(original[0].includes(marker),marker);
  const before=await record();
  await mask(true);
  await check('dashboard');
  await nav('positions').click();
  await check('inactive dashboard');
  await nav('dashboard').click();
  await mask(false);
  assert.deepEqual(await overview.allInnerTexts(),original);
  assert.deepEqual(await record(),before);

  for(const mode of ['direct','pointer']){
   if(mode==='pointer')await page.reload();
   await page.goto(base+'?page=more#blockchainSettings');
   await page.locator('#solanaRpcSetup > summary').click();
   const field=page.locator('#solanaRpc'),toggle=page.locator('#testMask');
   await page.evaluate(async()=>{
    const button=document.createElement('button');
    button.id='testMask';button.textContent='Test';
    button.style.cssText='position:fixed;top:0;right:0;z-index:99999;padding:12px';
    document.body.append(button);
    window.trace=[];
    window.writes=[];
    for(const [proto,methods] of [[IDBObjectStore.prototype,['add','put','delete','clear']],[Storage.prototype,['setItem','removeItem','clear']]]){
     for(const method of methods){
      const original=proto[method];
      proto[method]=function(...args){writes.push(method);return original.apply(this,args);};
     }
    }
    for(const type of ['pointerdown','change','blur','click'])window.addEventListener(type,e=>{
     if(e.target===button||e.target.id==='solanaRpc')trace.push(type);
    },true);
    const app=await import('/src/app.js');
    app.bindDashboardMaskPreview(button);
   });
   const initial=await record();
   await field.fill(draft);
   const activate=()=>mobile?toggle.tap():toggle.click();
   if(mode==='pointer')await activate();else await mask(true);
   await page.locator('#maskedMore').waitFor();
   await check(mode+' masked');
   const masked=await record();
   await nav('dashboard').click();
   await check(mode+' switched');
   if(mode==='pointer')await activate();else await mask(false);
   const revealed=await record();
   await nav('more').click();
   await page.locator('#sectionNav [data-section=moreSources]').click();
   await page.locator('#blockchainSettings > summary').click();
   if(!await field.isVisible())await page.locator('#solanaRpcSetup > summary').click();
   const restored=await record(),retained=await field.inputValue()===draft;
   const writes=await page.evaluate(()=>window.writes.slice());
   console.log(width,mode,await page.evaluate(()=>trace.join('→')),initial.revision,masked.revision,revealed.revision,restored.revision,'draft',retained,'writes',writes);
   if(writes.length||!retained||[masked,revealed,restored].some(value=>JSON.stringify(value)!==JSON.stringify(initial)))failures.push(mode+' draft or revision');
   if(mode==='pointer'){
    await field.fill(draft+'-B');await field.press('Tab');
    await page.waitForFunction(()=>document.getElementById('solanaRpcTestStatus').textContent.includes('RPC-Adresse gespeichert'));
    const edited=await record();
    console.log(width,'explicit edit',edited.revision);
    assert.equal(edited.revision,restored.revision+1);
    await page.reload();await page.locator('#solanaRpcSetup > summary').click();
    assert.equal(await field.inputValue(),draft+'-B');
    // No preview switch is mounted after reload. Native change still saves.
    await field.fill(draft+'-C');await field.press('Tab');
    await page.waitForFunction(()=>document.getElementById('solanaRpcTestStatus').textContent.includes('RPC-Adresse gespeichert'));
    const normal=await record();
    assert.equal(normal.revision,edited.revision+1);
    assert.ok(JSON.stringify(normal).includes(draft+'-C'));
    console.log(width,'normal edit',normal.revision);
   }
  }
  await context.close();
 }
 assert.deepEqual(failures,[]);
}finally{await browser.close();}
