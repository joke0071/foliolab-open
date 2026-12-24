import {openPositionFilters} from './browser-disclosures.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {manageList} from './browser-management-mode.mjs';
const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/',proxy=base.startsWith('https:')&&process.env.HTTPS_PROXY;
const report={base,scope:'P1A presentation contract; synthetic canonical IDB fixtures',engines:[]},out='artifacts/gates/management-parity';mkdirSync(out,{recursive:true});
const categories=[{name:'positions',page:'positions',list:'#positionList',row:'.position-entry',edit:'[data-action=edit-position]',check:'[data-position-select]',view:'#positionArchiveFilter',master:'#positionSelectFiltered',finish:'[data-action=cancel-selection]',clear:'[data-action=clear-position-selection]',status:'#positionSelectionStatus'}, {name:'bookings',page:'bookings',list:'#bookingList',row:'[data-booking-id]',edit:'[data-booking-row-action=edit]',check:'[data-booking-select]',view:'#bookingArchiveFilter',master:'#bookingSelectFiltered',finish:'[data-booking-manage=cancel]',clear:'[data-booking-manage=clear]',status:'#bookingSelectionStatus'}];
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true,...(proxy?{proxy:{server:proxy}}:{})}),context=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:Boolean(proxy)}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await context.addInitScript({content:readFileSync('node_modules/axe-core/axe.min.js','utf8')});
 const startedAt=performance.now(), timings={seedAndOpen:[],responsiveChecks:[],screenshots:[]};
 const measure=async(phase,operation)=>{
  const start=performance.now();
  const result=await operation();
  timings[phase].push(performance.now()-start);
  return result;
 };
 const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const record=()=>page.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 const scan=async(label,managing)=>{
  // Selection focuses a replacement checkbox and can scroll the list. Measure
  // from the top only after that interaction and the finite transitions settle.
  const bookings=await page.locator('#bookingsPage.active').count();
  if(bookings&&managing)await page.locator('#bookingSelectFiltered:focus').waitFor();
  await page.evaluate(async()=>{
   await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));
   window.scrollTo({top:0,behavior:'instant'});
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  if(bookings){
   const state=await page.locator('.booking-header-actions button').evaluateAll(buttons=>({
    scrollY,innerWidth,innerHeight,focus:document.activeElement.id,
    actions:buttons.map(button=>({id:button.id,...button.getBoundingClientRect().toJSON()}))
   }));
   if(state.innerWidth===320)console.log(engine,label,JSON.stringify(state));
   assert.ok(state.scrollY===0&&state.actions.length===2&&state.actions.every(r=>
    r.width>=44&&r.height>=44&&r.top>=0&&r.bottom<=state.innerHeight),
    label+' primary actions visible in journal header '+JSON.stringify(state));
  }
  assert.deepEqual(await page.evaluate(async()=>(await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))),[],label);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow');};
 try{
  await page.goto(base);await ready();
  for(const category of categories)for(const count of [0,1,100,101]){
   await measure('seedAndOpen',async()=>{await page.evaluate(async({name,count})=>{
    const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js'),{prepareBookingArchive}=await import('/src/booking-management.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');let m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'p',name:'SYNTHETIC parity provider'}));m.accounts.push(createAccount({id:'a',providerId:'p',name:'SYNTHETIC account',type:'checking'},m));
    const position=id=>createPosition({id,providerId:'p',accountId:'a',name:'SYNTHETIC long readable position '+id,kind:'cash',quantity:100,price:1},m);
    if(name==='positions')for(let i=0;i<count;i++){const p=position('p'+i);if(i%2)p.archived=true;m.positions.push(p);}
    else{
     m.positions.push(position('cash'));
     for(let i=0;i<count;i++){
      const date=new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10);
      executeTransaction(m,{id:'b'+i,positionId:'cash',date,type:'deposit',quantity:1,unitPrice:1,notes:'SYNTHETIC parity '+i});
     }
     const ids=m.bookings.filter((_,i)=>i%2).map(row=>row.id);
     if(ids.length)m=prepareBookingArchive(m,{ids,archived:true},{expectedModel:JSON.stringify(m),confirmed:true}).candidate;
    }
    const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
   },{name:category.name,count});await page.reload();await ready();await page.locator('#mobileNav [data-page="'+category.page+'"]:visible,#sidebarNav [data-page="'+category.page+'"]:visible').click();if(category.name==='positions'&&count>0)await openPositionFilters(page);});
   if(category.name==='bookings'&&await page.locator('#summaryMonth').isVisible())await page.locator('#summaryMonth').selectOption('');
   const before=await record(),list=page.locator(category.list);
   if(count===0){
    const filters=category.name==='positions'?['#positionFilters','#positionFilterPanel','#refreshAll']:['#bookingSearch','#summaryMonth','#bookingFilterType'];
    for(const selector of [...filters,category.view])assert.equal(await page.locator(selector).isVisible(),false,'empty list hides unused controls');
    assert.equal(await list.locator(category.row).count(),0,'empty list has no rows');
    assert.equal(await list.locator(category.edit).count(),0,'empty ledger has no edit actions');
    assert.deepEqual(await record(),before,'empty ledger presentation preserves exact record/settings/revision');
    continue;
   }
   for(const view of ['active','archived','all']){
    await page.locator(category.view).selectOption(view);const expected=view==='all'?count:view==='active'?Math.ceil(count/2):Math.floor(count/2);
    assert.equal(await list.locator(category.row).count(),Math.min(100,expected),category.name+' '+count+' '+view);assert.equal(await list.locator(category.edit).count(),0,'normal edit hidden');
    if(count){await manageList(page,category.name);assert.equal(await page.locator(category.view).inputValue(),view);assert.equal(await list.locator(category.check).count(),Math.min(100,expected));assert.equal(await list.locator(category.edit).count(),Math.min(100,expected),'checkbox and edit coexist');await page.locator(category.finish).click();assert.equal(await list.locator(category.edit).count(),0);assert.equal(await list.locator(category.check).count(),0);assert.equal(await page.locator(category.view).inputValue(),view);}
    assert.deepEqual(await record(),before,'all presentation modes preserve exact record/settings/revision');
   }
   if(count===1){
    const positions=category.name==='positions',remove=page.locator(positions?'[data-action=preview-removal]':'[data-booking-manage=remove]');
    await manageList(page,category.name);
    await list.locator(category.check).check();
    await page.locator(category.view).selectOption('archived');
    assert.equal(await list.locator(category.check).count(),0);
    await remove.press('Enter');
    assert.match(await page.locator('#dialogFields').innerText(),/1 außerhalb des aktuellen Filters/);
    assert.match(await page.locator('#positionRemovalItems li').innerText(),positions?/ausgeblendet · ID p0$/:/ausgeblendet · ID b0$/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement?.matches('[data-action=preview-removal],[data-booking-manage=remove]'));
    await page.locator(category.finish).click();
    assert.deepEqual(await record(),before,'hidden selection, removal preview and cancellation preserve exact record');
   }
   if(count===101){
    await page.locator(category.view).selectOption('all');await manageList(page,category.name);await page.locator(category.master).click();assert.match(await page.locator(category.status).innerText(),/100 ausgewählt/);await page.locator(category.master).click();assert.match(await page.locator(category.status).innerText(),/101 ausgewählt/);assert.ok(await page.locator({positions:'[data-action=archive-selected]',bookings:'[data-booking-manage=archive]'}[category.name]).isDisabled(),'mixed statuses require a deliberate homogeneous archive selection');await page.locator(category.view).selectOption('archived');assert.match(await page.locator(category.status).innerText(),/101 ausgewählt/);assert.match(await page.locator(category.status).innerText(),/51 ausgeblendet/);await page.locator(category.clear).click();assert.match(await page.locator(category.status).innerText(),/0 ausgewählt/);await page.locator(category.view).selectOption('all');await page.locator(category.finish).click();
    for(const width of [320,360,390,412,430,768,1440])for(const managing of [false,true]){
     await page.setViewportSize({width,height:900});if(managing)await manageList(page,category.name);await measure('responsiveChecks',async()=>{await scan(category.name+' '+width+' '+managing,managing);if(category.name==='positions')assert.ok(await list.locator('.holding-row').evaluateAll(rows=>rows.every(row=>Math.abs(row.getBoundingClientRect().right-row.querySelector('.holding-money').getBoundingClientRect().right)<=1)),'position values use the same trailing alignment as bookings');for(const control of [page.locator(category.view),...(managing?[list.locator(category.edit).first(),list.locator(category.check).first().locator('..')]:[])])assert.ok(await control.evaluate(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44;}),'44px targets');});await measure('screenshots',async()=>{await page.locator(category.view).scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+engine+'-'+category.name+'-'+width+'-'+(managing?'manage':'normal')+'.png'});await list.locator(category.row).first().evaluate(e=>window.scrollTo({top:Math.max(0,e.getBoundingClientRect().top+scrollY-80),behavior:'instant'}));await page.screenshot({path:out+'/'+engine+'-'+category.name+'-'+width+'-'+(managing?'manage':'normal')+'-rows.png'});});if(managing)await page.locator(category.finish).click();
    }
    assert.deepEqual(await record(),before,'selection/filter/responsive matrix is read-only');await page.setViewportSize({width:390,height:900});
   }
  }
  assert.deepEqual(errors,[]);
  const timing={totalMs:Math.round(performance.now()-startedAt),phases:{}};
  for(const [phase,durations] of Object.entries(timings)){
   timing.phases[phase]={samples:durations.length,totalMs:Math.round(durations.reduce((sum,ms)=>sum+ms,0))};
  }
  report.engines.push({engine,result:'PASS',counts:[0,1,100,101],views:['active','archived','all'],emptyBookingLedger:'hidden filters, zero rows, exact record preserved; populated ledgers retain all three interactive views',
   widths:[320,360,390,412,430,768,1440],timing});
  console.log(engine+': P1A two lists/0-1-100-101/three views/two modes/stable page+filter selection/7 widths/Axe/exact records PASS');
  console.log('P1A timing '+JSON.stringify({engine,...timing}));
 }finally{await browser.close();writeFileSync(out+'/report.json',JSON.stringify(report,null,2));}
}
