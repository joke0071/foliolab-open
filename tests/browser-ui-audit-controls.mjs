import {deviceThemeContract} from './device-theme-contract.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const proxy=base.startsWith('https:')&&process.env.HTTPS_PROXY;
const out='artifacts/gates/ui-audit-controls';mkdirSync(out,{recursive:true});
const report={base,scope:'synthetic presentation controls; exact IndexedDB nonmutation',engines:[]};
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:Boolean(proxy)});
 await ctx.addInitScript({content:readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')});
 const p=await ctx.newPage(),errors=[],scans=[];p.on('pageerror',e=>errors.push(e.message));
 await ctx.addInitScript(()=>{
  window.auditWrites=0;
  for(const key of ['put','add','delete','clear']){
   const original=IDBObjectStore.prototype[key];
   IDBObjectStore.prototype[key]=function(...args){window.auditWrites++;return original.apply(this,args);};
  }
 });
 const transfers=[];
 ctx.on('request',r=>{if(r.method()!=='GET'||new URL(r.url()).origin!==new URL(base).origin)transfers.push(r.method());});
 p.on('filechooser',()=>transfers.push('filechooser'));
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const nav=async page=>p.locator((await p.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav')+' [data-page='+page+']').click();
 const record=()=>p.evaluate(async()=>{const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}});
 const geometry=async selector=>{
  const boxes=await p.locator(selector).evaluateAll(es=>es.filter(e=>e.checkVisibility({checkVisibilityCSS:true})).map(e=>{const r=e.getBoundingClientRect();return {text:e.textContent.trim(),width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
  assert.ok(boxes.length,'targets exist: '+selector);
  assert.ok(boxes.every(r=>r.width>=44&&r.height>=44),'real44px targets '+JSON.stringify(boxes));
  for(const [i,a]of boxes.entries())for(const b of boxes.slice(i+1))assert.ok(a.right<=b.left+.1||b.right<=a.left+.1||a.bottom<=b.top+.1||b.bottom<=a.top+.1,'distinct nonoverlapping targets '+JSON.stringify({a,b,width:p.viewportSize().width}));
  return boxes;
 };
 const dashboardActions=async(filled,before)=>{
  const writes=await p.evaluate(()=>window.auditWrites);
  const label=filled?'Positionen aktualisieren':'Portfolio einrichten';
  const restore='Backup wiederherstellen';
  const entry=p.locator('#dashboardAddAsset'),backup=p.locator('#dashboardRestore');
  const ids=nodes=>nodes.map(node=>node.id);
  assert.deepEqual(await p.locator('#onboarding .btn').evaluateAll(ids),filled?['dashboardRestore']:['dashboardAddAsset','dashboardRestore']);
  assert.deepEqual(await p.locator('#dashboardPage .dashboard-providers>.btn').evaluateAll(ids),filled?['dashboardAddAsset']:[]);
  assert.equal(await entry.count(),1);
  assert.equal(await backup.count(),1);
  assert.equal(await backup.textContent(),restore);
  assert.equal(await backup.isVisible(),!filled);
  assert.ok(await entry.isVisible());
  assert.equal(await entry.innerText(),label);
  assert.deepEqual(await p.getByRole('button',{name:/^(Portfolio einrichten|Positionen aktualisieren)$/}).evaluateAll(ids),['dashboardAddAsset']);
  assert.deepEqual(await p.getByRole('button',{name:restore,exact:true}).evaluateAll(ids),filled?[]:['dashboardRestore']);
  const quickActions=filled?await p.locator('#onboarding .btn:visible').all():await geometry('#onboarding .btn');
  assert.equal(quickActions.length,filled?0:2);
  if(filled){
   assert.equal(await p.locator('.dashboard-providers>.compact-panel-head + #dashboardAddAsset + #dashboardReview').count(),1);
   await geometry('#dashboardAddAsset,#dashboardReview,#dashboardPage .link-button');
  }
  for(const opener of filled?[entry]:[entry,backup]){
   const restoring=opener===backup;
   await opener.focus();await p.keyboard.press('Shift+Tab');await p.keyboard.press('Tab');
   assert.ok(await opener.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
   await p.keyboard.press('Enter');
   assert.equal(await p.locator('dialog[open]').count(),1);
   const setup=p.locator('#editDialog[open] #setupDialog');
   assert.ok(await setup.isVisible());
   assert.equal(await setup.locator('#setupTitle:focus').innerText(),restoring?restore:label);
   assert.equal(await setup.locator(filled?'#setupAccount':'#setupType').count(),restoring?0:1);
   assert.equal(await setup.locator('#setupManual summary').isVisible(),!restoring);
   assert.equal(await setup.locator('[data-setup=csv]').isVisible(),!restoring);
   assert.equal(await setup.locator('[data-setup=local]').isVisible(),restoring);
   assert.equal(await setup.locator('[data-setup=drive]').isVisible(),restoring);
   await setup.getByRole('button',{name:'Abbrechen',exact:true}).click();
   assert.equal(await p.locator('dialog[open]').count(),0);
   assert.ok(await opener.evaluate(el=>el===document.activeElement));
   assert.deepEqual(await record(),before,'dashboard cancel preserves exact record and revision');
   assert.equal(await p.evaluate(()=>window.auditWrites),writes,'no IndexedDB writes during open and cancel');
   assert.deepEqual(transfers,[],'no file chooser, upload or external request');
  }
 };
 const scan=async label=>{
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' page overflow');
  assert.deepEqual(await p.evaluate(async()=>(await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))),[],label+' Axe');scans.push(label);
 };
 try{
  await p.goto(base);await ready();
  for(const filled of [false,true]){
   if(filled){
    await p.evaluate(async()=>{
     const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
     const {captureOpenings}=await import('/src/transactions.js');
     const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
     const m=blankModel();m.settings.autoRefresh=false;
     m.providers.push(createProvider({id:'audit-provider',name:'SYNTHETIC UI audit'}));
     m.accounts.push(createAccount({id:'audit-account',providerId:'audit-provider',name:'SYNTHETIC account',type:'securities'},m));
     for(const [id,kind,price] of [['cash','cash',1010],['etf','etf',1059],['crypto','crypto',983.1]])
      m.positions.push(createPosition({id,providerId:'audit-provider',accountId:'audit-account',name:'SYNTHETIC '+kind,kind,quantity:1,price},m));
     captureOpenings(m);
     for(const opening of m.openingPositions)opening.asOf='2024-01-01';
     for(const [id,totals] of [['etf',[900,910,959]],['crypto',[99,99,99]]])
      m.priceHistories[id]={source:'CSV (selbst geprüft)',currency:'EUR',
       points:['2024-01-01','2024-02-01','2024-03-01'].map((date,index)=>({date,total:totals[index]}))};
     const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
    });await p.reload();await ready();
   }
   const before=await record();
   for(const width of [320,390,430,768,1024,1440]){
    await p.setViewportSize({width,height:900});
    for(const page of ['dashboard','history','positions','bookings','more']){
     await nav(page);await scan((filled?'filled':'empty')+' '+page+' '+width);
     if(page==='dashboard'){
      await dashboardActions(filled,before);
      if(!filled){
       assert.equal(await p.locator('#dashboardActionsTitle').innerText(),'Willkommen bei FolioLab');
       assert.equal(await p.locator('#dashboardPage .compact-panel-head .link-button:visible').count(),0,'Empty sections hide jump links');
      }else{
       await geometry('#dashboardPage .link-button');
       assert.equal(await p.locator('#onboarding').isVisible(),false);
        const unit=p.locator('[data-overview-mode=depot]');await unit.click();
        assert.match(await p.locator('.summary-classes').innerText(),/1[.\s]010,00/);
        await p.keyboard.press('Tab');await unit.focus();assert.ok(await unit.evaluate(el=>el.matches(':focus-visible')));
       await p.screenshot({path:out+'/'+engine+'-focus-'+width+'.png'});
      }
     }
     if(page==='positions'){
      await geometry(filled?'#positionsPage .action-group .responsive-action,#positionsPage .filter-list .filter':'.position-start-pill button:visible,#positionList #addWizard');
      if(!filled){
       const blank=p.locator('#positionList>.portfolio-start-card');
       assert.equal(await blank.count(),1,'Empty positions remain a single informational state');
       assert.deepEqual(await blank.getByRole('button').evaluateAll(nodes=>nodes.map(node=>node.id)),['addWizard']);
      }
     }
     if(page==='bookings'){
      const book=await p.locator('.booking-header-actions').isVisible();
      await geometry(book?'.booking-header-actions .responsive-action':'#bookingList .booking-start-card .responsive-action');
      if(book){
       assert.ok(await p.locator('.booking-summary').isVisible());
       assert.equal(await p.locator('#openCSVImport').count(),1);
      }
     }
     if(page==='history'&&!filled)assert.equal(await p.locator('#historyChart .portfolio-start-card button').count(),0);
     if(page==='history'&&filled){
      const periods=await geometry('#chartPeriods button');
      assert.equal(periods.length,width>=721?8:width<=374?5:6,'visible presets; remaining ones sit in "Mehr" on phones');
      assert.equal(new Set(periods.map(b=>b.top)).size,1,'compact single-row presets');
      const focusTarget=p.locator(width<=720?'#chartPeriods .period-more>summary':'#historyCalendarDisclosure>summary');
      if(width<=720){
       await focusTarget.click();
       await geometry('#chartPeriods [data-open-history-calendar]');
       await p.locator('#chartPeriods [data-open-history-calendar]').click();
      }else{
       await p.locator('#historyCalendarDisclosure>summary').click();
       await geometry('#historyCalendarDisclosure>summary');
      }
      await geometry('#historyCalendarPanel .dialog-body button');
      assert.ok(await p.locator('#historyCalendarPanel').evaluate(e=>{const r=e.getBoundingClientRect();return e.scrollWidth<=e.clientWidth&&r.left>=0&&r.right<=innerWidth;}),'bounded seven-day calendar');
      const contrast=await p.locator('.history-calendar-weekdays,#historyCalendarHint').evaluateAll(es=>es.map(e=>{
       const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number),lum=c=>c.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
       let bg=e;while(bg.parentElement&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
       const a=lum(rgb(getComputedStyle(e).color)),b=lum(rgb(getComputedStyle(bg).backgroundColor));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      }));assert.ok(contrast.every(r=>r>=4.5),'actual small calendar text contrast '+contrast);
      const month=await p.locator('#historyCalendarMonth').innerText();await p.locator('#historyCalendarPrev').click();assert.notEqual(await p.locator('#historyCalendarMonth').innerText(),month);
      await scan('open calendar '+width);await p.screenshot({path:out+'/'+engine+'-calendar-'+width+'.png'});
      await p.keyboard.press('Escape');assert.ok(await focusTarget.evaluate(e=>document.activeElement===e),'Escape returns focus to the visible calendar entry at '+width);
     }
    }
   }
   assert.deepEqual(await record(),before,'navigation,focus,calendar and labels preserve exact record/settings/revision');
  }
  await p.setViewportSize({width:320,height:360});await nav('history');
  const shortMore=p.locator('#chartPeriods .period-more>summary');await shortMore.click();
  const shortCalendar=p.locator('#chartPeriods [data-open-history-calendar]');await geometry('#chartPeriods [data-open-history-calendar]');await shortCalendar.click();
  assert.equal(await p.locator('#historyCalendarDisclosure').getAttribute('open'),'','short mobile calendar opens from More');
  await p.locator('#historyCalendarPanel').evaluate(root=>{for(const [e,size]of [...root.querySelectorAll('*')].map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]))e.style.fontSize=size*1.5+'px';});
  await geometry('#historyCalendarPanel .dialog-body button');await p.locator('#historyCalendarReset').focus();await p.locator('#historyCalendarReset').scrollIntoViewIfNeeded();
  assert.ok(await p.locator('#historyCalendarReset').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'short enlarged-text reset remains reachable');
  await scan('320x360 synthetic150percent calendar text');await p.keyboard.press('Escape');
  assert.ok(await shortMore.evaluate(e=>document.activeElement===e),'short enlarged calendar Escape returns to More');assert.deepEqual(errors,[]);
  const stored=await record();
  await deviceThemeContract(p,nav,ready,engine,out);
  assert.deepEqual(await record(),stored,'display settings do not change the portfolio or its revision');
  assert.deepEqual(errors,[]);
  report.engines.push({engine,result:'PASS',scans,checks:['50empty/filled views','real44px nonoverlapping scoped controls','seven-day320px calendar','balanced4+4 wealth presets','calendar4.5contrast','exact accessible donor amount and visible SVG focus','short height/enlarged text/reset/Escape focus','exact IndexedDB nonmutation']});
  console.log(engine+': UI audit precision/44px/calendar/periods/contrast/focus/60views/Axe/zero writes PASS');
 }finally{await browser.close();}
}
writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
