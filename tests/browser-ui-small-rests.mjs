import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',proxy=base.startsWith('https:')&&process.env.HTTPS_PROXY;
const axeSource=readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8');
mkdirSync('artifacts/gates/ui-small-rests',{recursive:true});
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const contexts=[],errors=[];
 const fresh=async()=>{const c=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:Boolean(proxy)});contexts.push(c);await c.addInitScript({content:axeSource});const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));return p;};
 const record=p=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const nav=(p,key)=>p.locator('#mobileNav [data-page="'+key+'"]:visible,#sidebarNav [data-page="'+key+'"]:visible').click();
 const scan=async(p,scope)=>{await p.evaluate(async()=>{for(let i=0;i<3;i++){const a=document.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime));if(!a.length)break;await Promise.all(a.map(a=>a.finished.catch(()=>{})));}await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});const v=await p.evaluate(async scope=>(await axe.run(scope,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,html:n.html,summary:n.failureSummary}))})),scope);assert.deepEqual(v,[],engine+' '+scope+' '+p.viewportSize().width);const geometry=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.body.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left< -1||r.right>innerWidth+1);}).slice(0,18).map(e=>({tag:e.tagName,id:e.id,class:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,display:getComputedStyle(e).display,minWidth:getComputedStyle(e).minWidth}))}));if(geometry.scroll>geometry.width+1)await p.screenshot({path:'artifacts/gates/ui-small-rests/'+engine+'-overflow-'+p.viewportSize().width+'.png'});assert.ok(geometry.scroll<=geometry.width+1,engine+' '+scope+' '+JSON.stringify(geometry));};
 const periodTargets=async(p,id)=>assert.ok(await p.locator('#'+id).evaluate(group=>{const r=group.getBoundingClientRect();return [...group.querySelectorAll('button,summary')].filter(b=>b.checkVisibility({checkVisibilityCSS:true})).every(b=>{const t=b.getBoundingClientRect();return t.width>=44&&t.height>=44&&t.left>=r.left-1&&t.right<=r.right+1&&t.top>=r.top-1&&t.bottom<=r.bottom+1;});}),engine+' '+id+' wrapped presets stay inside 44px touch controls');
 const cancelDirty=async p=>{const accept=d=>d.accept();p.on('dialog',accept);try{await p.locator('#cancelDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});}finally{p.off('dialog',accept);}};
 try{
  const p=await fresh();assert.match(await p.locator('#onboarding').innerText(),/Willkommen bei FolioLab/);await nav(p,'more');const baseline=await record(p);
  // Prerequisite cancellation never creates a provider/account or stale continuation.
  await p.locator('#addAccount').click();assert.equal(await p.locator('#dialogTitle').innerText(),'Anbieter hinzufügen');await p.keyboard.press('Escape');await p.locator('#editDialog').waitFor({state:'hidden'});assert.deepEqual(await record(p),baseline);assert.ok(await p.locator('#addAccount').evaluate(b=>b===document.activeElement));
  await p.locator('#addAccount').click();await p.locator('#providerName').fill('Synthetic discarded prerequisite');
  const dismiss=d=>d.dismiss();p.on('dialog',dismiss);await p.locator('#cancelDialog').click();p.off('dialog',dismiss);assert.ok(await p.locator('#editDialog').isVisible());assert.equal(await p.locator('#providerName').inputValue(),'Synthetic discarded prerequisite');await cancelDirty(p);assert.deepEqual(await record(p),baseline);
  // A real failing IDB write cannot schedule the account continuation.
  await p.locator('#addAccount').click();await p.locator('#providerName').fill('Synthetic failed prerequisite');
  await p.evaluate(()=>{window.__smallRestPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='records'&&args[1]==='portfolio')throw new DOMException('Synthetic quota','QuotaExceededError');return window.__smallRestPut.apply(this,args);};});
  await p.locator('#saveDialog').click();await p.locator('#dialogError:not(.hidden)').waitFor();assert.deepEqual(await record(p),baseline);assert.equal(await p.locator('#accountProvider').count(),0);
  await p.evaluate(()=>{IDBObjectStore.prototype.put=window.__smallRestPut;delete window.__smallRestPut;});await cancelDirty(p);assert.deepEqual(await record(p),baseline);
  await p.locator('#addAccount').click();await p.locator('#providerName').fill('Synthetic prerequisite broker');await p.locator('#saveDialog').click();await p.locator('#accountProvider').waitFor();
  const saved=await record(p),model=JSON.parse(saved.raw);assert.equal(model.providers.length,1);assert.equal(model.accounts.length,0);assert.equal(saved.revision,baseline.revision+1);assert.equal(await p.locator('#accountProvider').inputValue(),model.providers[0].id);assert.equal(await p.locator('#dialogTitle').innerText(),'Konto hinzufügen');
  for(const width of [320,390,430,768,1440]){await p.setViewportSize({width,height:900});await p.locator('#saveDialog').scrollIntoViewIfNeeded();await scan(p,'#editDialog');assert.ok(await p.locator('#saveDialog').evaluate(b=>{const r=b.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth;}));await p.screenshot({path:'artifacts/gates/ui-small-rests/'+engine+'-continued-account-'+width+'.png'});}
  await p.keyboard.press('Escape');await p.locator('#editDialog').waitFor({state:'hidden'});assert.deepEqual(await record(p),saved);assert.ok(await p.locator('#addAccount').evaluate(b=>b===document.activeElement));
  await p.locator('#addProvider').click();await p.locator('#providerName').fill('Synthetic independent provider');await p.locator('#saveDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});assert.equal(await p.locator('#accountProvider').count(),0,'continuation is consumed and absent for normal provider creation');assert.equal(JSON.parse((await record(p)).raw).accounts.length,0);
  // Fresh positive path: explicit saves create exactly the selected provider and account.
  const q=await fresh();await nav(q,'more');const clean=await record(q);await q.locator('#addAccount').click();await q.locator('#providerName').fill('Synthetic direct account provider');await q.locator('#saveDialog').click();await q.locator('#accountProvider').waitFor();const provider=JSON.parse((await record(q)).raw).providers[0];await q.locator('#accountName').fill('Synthetic continued depot');await q.locator('#saveDialog').click();await q.locator('#editDialog').waitFor({state:'hidden'});const accountRecord=await record(q),accountModel=JSON.parse(accountRecord.raw);assert.equal(accountRecord.revision,clean.revision+2);assert.equal(accountModel.providers.length,1);assert.equal(accountModel.accounts.length,1);assert.equal(accountModel.accounts[0].providerId,provider.id);assert.equal(accountModel.accounts[0].name,'Synthetic continued depot');assert.equal(accountModel.positions.length,0);
  // Four priced journal points: day-7 is out, day-6/day-2/today are in.
  const setup=async partial=>q.evaluate(async partial=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
   const {captureOpenings}=await import('/src/transactions.js');
   const m=blankModel();m.settings.autoRefresh=false;
   const now=Date.now(),date=ago=>new Date(now-ago*864e5).toISOString().slice(0,10);
   m.providers.push(createProvider({id:'period-provider',name:'Synthetic period broker'}));
   m.accounts.push(createAccount({id:'period-account',providerId:'period-provider',name:'Synthetic period account',type:'securities'},m));
   const position=(id,kind,quantity,price)=>createPosition({id,providerId:'period-provider',accountId:'period-account',
    name:'Synthetic '+id,kind,quantity,price},m);
   if(partial)m.positions.push(position('cash','cash',100,1),position('unknown','etf',1,0));
   else{
    m.positions.push(position('priced','etf',1,140));
    m.priceHistories.priced={source:'CSV (selbst geprüft)',currency:'EUR',
     points:[[7,100],[6,110],[2,130],[0,140]].map(([ago,total])=>({date:date(ago),total}))};
   }
   captureOpenings(m);
   for(const opening of m.openingPositions)opening.asOf=date(opening.positionId==='unknown'?0:7);
   const storage=new PortfolioStorage();await storage.initialize();await storage.save(m);storage.close();
  },partial);
  const points=(p,id)=>p.locator('#'+id+' [data-chart-points]').evaluate(e=>JSON.parse(e.dataset.chartPoints).map(({date,value})=>({date,value})));
  await setup(false);await q.reload();await q.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));const chartBefore=await record(q);
  for(const width of [320,390,430,768,1440]){
   await q.setViewportSize({width,height:900});await nav(q,'dashboard');const mini=await points(q,'miniChart');assert.equal(mini.length,4);for(const [i,value]of ['100','110','130','140'].entries())assert.match(mini[i].value,new RegExp(value+',00'));await scan(q,'#dashboardPage');await q.screenshot({path:'artifacts/gates/ui-small-rests/'+engine+'-week-dashboard-'+width+'.png'});
   await nav(q,'history');await q.locator('[data-range="week"]').click();assert.equal(await q.locator('[data-range="week"]').getAttribute('aria-pressed'),'true');assert.deepEqual(await points(q,'historyChart'),mini.slice(1));await scan(q,'#historyPage');await periodTargets(q,'chartPeriods');await q.locator('#chartPeriods').scrollIntoViewIfNeeded();await q.screenshot({path:'artifacts/gates/ui-small-rests/'+engine+'-week-history-'+width+'.png'});
  }
  assert.deepEqual(await record(q),chartBefore,'both view filters are transient and preserve all observations');
  await setup(true);await q.reload();await q.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));const partialBefore=await record(q);assert.equal(JSON.parse(partialBefore.raw).openingPositions.length,2,'partial fixture contains explicit dated synthetic openings');await nav(q,'history');await q.locator('#historyCoverage>summary').click();await q.locator('#chartPeriods .period-more>summary').click();await q.locator('#historyBasis').selectOption('partial');await q.keyboard.press('Escape');assert.match(await q.locator('#historySourceStatus').innerText(),/Bekannte Teilsumme/);await q.locator('[data-range="week"]').click();const partialPoints=await points(q,'historyChart');assert.equal(partialPoints.length,7);for(const p of partialPoints)assert.match(p.value,/100,00/);assert.match(await q.locator('#historySourceStatus').innerText(),/Bekannte Teilsumme/);await nav(q,'dashboard');assert.ok((await points(q,'miniChart')).length>=partialPoints.length);assert.deepEqual(await record(q),partialBefore);
  // Empty coverage stays empty; the new shortcut cannot fabricate a curve.
  await q.evaluate(async()=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js'),{blankModel}=await import('/src/model.js');const s=new PortfolioStorage();await s.initialize();const m=blankModel();m.settings.autoRefresh=false;await s.save(m);s.close();});await q.reload();await q.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));const empty=await record(q);assert.equal(await q.locator('[data-mini-range]').count(),0);assert.equal(await q.locator('#miniChart [data-chart-points]').count(),0);await nav(q,'history');assert.ok(await q.locator('#chartPeriods').isHidden());assert.equal(await q.locator('#historyChart [data-chart-points]').count(),0);assert.deepEqual(await record(q),empty);
  assert.deepEqual(errors,[]);console.log(engine+': UI small rests provider/account success/cancel/discard/quota/focus,5 widths/Axe,7-day independent boundaries/shared views/partial/empty/zero writes PASS');
 }finally{for(const c of contexts)await c.close();await browser.close();}
}
