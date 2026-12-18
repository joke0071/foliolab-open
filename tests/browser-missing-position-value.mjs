import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {blankModel,createProvider,createAccount,createPosition,money} from '../src/model.js';
const out='artifacts/gates/missing-position-value';mkdirSync(out,{recursive:true});
const report={engines:[]};const axe=readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8');
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true}),context=await browser.newContext(),p=await context.newPage();
 await p.addInitScript({content:axe});
 const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'p',name:'SYNTHETIC missing quote'}));m.accounts.push(createAccount({id:'a',providerId:'p',name:'SYNTHETIC depot',type:'securities'},m));
 for(const [id,kind,quantity,price,quoteSource] of [['missing-etf','etf',2.5,0,null],['missing-crypto','crypto',3,0,null],['zero-holding','etf',0,0,null],['sourced-zero','etf',2,0,'SYNTHETIC source'],['positive','cash',3,1,null]])m.positions.push(createPosition({id,providerId:'p',accountId:'a',name:'SYNTHETIC '+id,kind,quantity,price,quoteSource},m));
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const nav=tab=>p.locator('#mobileNav [data-page="'+tab+'"]:visible,#sidebarNav [data-page="'+tab+'"]:visible').click();
 const state=()=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}});
 try{
  await p.goto(process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/');await ready();await p.evaluate(async m=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();},m);await p.reload();await ready();const before=await state();
  for(const width of [320,360,390,412,430,768,1440]){
   await p.setViewportSize({width,height:900});await nav('positions');
   for(const id of ['missing-etf','missing-crypto','zero-holding','sourced-zero','positive']){
    const row=p.locator('.position-entry[data-position-id="'+id+'"]');
    assert.equal(await row.locator('.holding-money').innerText(),id.startsWith('missing-')?'Nicht bewertet':money(id==='positive'?3:0));
   }
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.screenshot({path:`${out}/${engine}-${width}-positions.png`,fullPage:true});
   await nav('dashboard');
   assert.match(await p.locator('#dashboardValueLabel').innerText(),/Bekannte Teilsumme/);assert.equal(await p.locator('#totalValue').innerText(),money(3));
   assert.equal(await p.locator('#totalHint').innerText(),'2 Positionen ohne Kurs');assert.doesNotMatch(await p.locator('#allocationHead').innerText(),/Anteile der bekannten Werte/);
   assert.equal(await p.locator('#totalValue').getAttribute('aria-describedby'),'totalHint');if(width<=720)await nav('positions');await p.locator(width<=720?'[data-filter=__review]':'#dashboardReview').click();assert.ok(await p.locator('#qualityReviewPanel').isVisible());await p.locator('[data-action=close-quality-review]').click();await nav('dashboard');
   await p.locator('[data-provider-id="p"]>summary').click();
   for(const id of ['missing-etf','missing-crypto','zero-holding','sourced-zero','positive'])assert.equal(await p.locator('[data-position-id="'+id+'"] .provider-holding-right strong').innerText(),id.startsWith('missing-')?'Nicht bewertet':money(id==='positive'?3:0));
   assert.match(await p.locator('.aggregate-provider-note').innerText(),/Bekannte Teilsumme · 2 Positionen ohne Kurs/);
   assert.match(await p.locator('.account-allocation-note').innerText(),/Gewichtung unvollständig/);
   assert.equal(await p.locator('.aggregate-account-note').count(),0,'the provider summary already shows the valuation warning for the only depot');
   // The provider disclosure above scrolls the page. Exercise the period control's
   // real keyboard focus before scanning it, so its target is in the viewport
   // rather than incidentally cut by the sticky header at this scroll offset.
   const period=p.locator('#miniReview');await period.focus();
   await p.keyboard.press('Shift+Tab');await p.keyboard.press('Tab');
   assert.equal(await period.evaluate(e=>e===document.activeElement),true,JSON.stringify({engine,width,focus:await p.evaluate(()=>({active:document.activeElement?.outerHTML,scrollY}))}));
   const periodVisible=await period.evaluate(e=>{const r=e.getBoundingClientRect(),h=document.querySelector('#sectionNav'),n=document.querySelector('#mobileNav'),top=Math.max(0,h.getBoundingClientRect().bottom),bottom=n.getBoundingClientRect().top||innerHeight;return r.top>=top&&r.bottom<=bottom&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
   if(!periodVisible){
    const geometry=await period.evaluate(e=>{const r=e.getBoundingClientRect(),h=document.querySelector('#sectionNav'),n=document.querySelector('#mobileNav');return{viewport:{width:innerWidth,height:innerHeight,scrollY},target:{top:r.top,bottom:r.bottom,left:r.left,right:r.right},header:{visible:h.checkVisibility(),bottom:h.getBoundingClientRect().bottom},nav:{visible:n.checkVisibility(),top:n.getBoundingClientRect().top},hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML?.slice(0,1200)};});
    writeFileSync(`${out}/${engine}-${width}-period-focus-failure.json`,JSON.stringify({engine,result:'FAIL',geometry},null,2));await p.screenshot({path:`${out}/${engine}-${width}-period-focus-failure.png`});
   }
   assert.equal(periodVisible,true,'keyboard-focused period is fully visible and hit-testable between sticky bars');
   assert.deepEqual(await p.evaluate(async()=>(await axe.run('#dashboardPage',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))),[]);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.ok(await p.locator('.dashboard-history').isHidden());
   assert.match(await p.locator('#allocationHead').innerText(),/€/);
   await p.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});await p.screenshot({path:`${out}/${engine}-${width}-dashboard.png`,fullPage:true});await p.locator('[data-provider-id="p"]>summary').click();
  }
  assert.deepEqual(await state(),before,'presentation and navigation preserve the exact IndexedDB record/revision');const missingOnly=structuredClone(m);missingOnly.positions=missingOnly.positions.filter(p=>p.id.startsWith('missing-'));
  for(const sourced of [false,true]){
   const fixture=structuredClone(missingOnly);if(sourced)for(const position of fixture.positions)position.quoteSource='SYNTHETIC proven zero';
   await p.evaluate(async fixture=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(fixture);s.close();},fixture);await p.reload();await ready();const unchanged=await state();
   assert.equal(await p.locator('#dashboardEntry[data-filled] h2').isVisible(),true);
   assert.equal(await p.locator('#totalValue').isVisible(),true);
   assert.equal(await p.locator('#totalValue').innerText(),sourced?money(0):'Nicht bewertet');
   assert.match(await p.locator('#dashboardValueLabel').innerText(),sourced?/Gesamtvermögen/:/Vermögen nicht bewertet/);
   assert.equal(await p.locator('.provider-total').innerText(),sourced?money(0):'Nicht bewertet');
   await p.locator('[data-provider-id="p"]>summary').click();
   assert.equal(await p.locator('.aggregate-account-value').count(),0,'the provider summary already shows the value for the only depot');
   assert.equal(await p.locator('.aggregate-provider-note').count(),sourced?0:1);
   assert.deepEqual(await state(),unchanged,'unknown vs sourced zero display leaves record and revision exact');
   await p.setViewportSize({width:320,height:900});await p.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});await p.screenshot({path:`${out}/${engine}-320-${sourced?'sourced-zero':'all-unknown'}.png`,fullPage:true});
  }
  const multiple=structuredClone(m);multiple.positions.push(createPosition({id:'known-etf',providerId:'p',accountId:'a',name:'SYNTHETIC known ETF',kind:'etf',quantity:1,price:5,quoteSource:'SYNTHETIC'},multiple));
  await p.evaluate(async fixture=>{const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage();await s.initialize();await s.save(fixture);s.close();},multiple);await p.reload();await ready();const unchangedMultiple=await state();
  for(const width of [320,390,1440]){
   await p.setViewportSize({width,height:900});
   assert.deepEqual(await p.locator('.summary-classes small:last-child').allTextContents(),['–','–']);
   assert.doesNotMatch(await p.locator('#allocationHead').innerText(),/Anteile der bekannten Werte/);
   assert.equal(await p.locator('#allocationHead .summary-classes b').count(),2);
  }
  assert.deepEqual(await state(),unchangedMultiple,'displaying incomplete shares preserves all financial bytes and revision');
  const sample=structuredClone(m);
  sample.positions.push(createPosition({id:'pending',providerId:'p',accountId:'a',name:'Offen',kind:'cash',quantity:0,price:1,cashOpenFrom:'unknown'},sample));
  for(let i=0;i<6;i++){
   const providerId='test'+i,accountId='depot'+i;
   sample.providers.push(createProvider({id:providerId,name:'Testanbieter '+i}));
   sample.accounts.push(createAccount({id:accountId,providerId,name:'Testdepot '+i,type:'securities'},sample));
   sample.positions.push(createPosition({id:'cash'+i,accountId,providerId,name:'Testbetrag '+i,kind:'cash',quantity:1,price:1},sample));
  }
  for(const partial of [true,false]){
   if(!partial)sample.positions=sample.positions.filter(row=>row.id!=='pending'&&!row.id.startsWith('missing-'));
   await p.evaluate(async fixture=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const s=new PortfolioStorage();await s.initialize();await s.save(fixture);s.close();
   },sample);
   await p.reload();await ready();const snapshot=await state();
   for(const colorScheme of ['light','dark'])for(const width of [360,412,1440]){
    await p.emulateMedia({colorScheme});await p.setViewportSize({width,height:850});await nav('dashboard');
    const label=partial?'Bekannte Teilsumme':'Gesamtvermögen';
    assert.equal(await p.locator('#dashboardValueLabel').innerText(),label);
    assert.equal(await p.locator('#totalValue').getAttribute('aria-labelledby'),'dashboardValueLabel totalValue');
    assert.equal(await p.locator('#totalHint').textContent(),partial?'Kontostand offen · Kontoauszug prüfen · 2 Positionen ohne Kurs':'');
    assert.equal(await p.locator('#totalValue').innerText(),money(9));
    if(partial)await p.screenshot({path:out+'/'+engine+'-'+width+'-'+colorScheme+'-partial.png'});
    await nav('positions');
    const strip=p.locator('#positionFilters'),all=strip.locator('[data-filter="all"]'),last=strip.locator('[data-filter="test5"]');
    await all.focus();
    for(let i=0;i<7;i++)await p.keyboard.press('Tab');
    assert.ok(await last.evaluate(el=>el===document.activeElement));
    await p.keyboard.press('Enter');
    assert.equal(await last.getAttribute('aria-pressed'),'true');
    assert.equal(await all.getAttribute('aria-pressed'),'false');
    assert.equal(await p.locator('.position-entry[data-position-id]').count(),1);
    await p.waitForFunction(()=>{const el=document.querySelector('#positionFilters .active'),r=el.getBoundingClientRect(),box=el.parentElement.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1;});
    assert.ok(await strip.evaluate(el=>{
     const items=[...el.children];
     return document.documentElement.scrollWidth<=innerWidth+1&&items.every(b=>b.offsetTop===items[0].offsetTop)&&
      (innerWidth>720||el.scrollWidth>el.clientWidth&&el.scrollLeft>0&&items.every(b=>b.offsetHeight>=48));
    }),engine+' '+width);
    assert.ok(await last.evaluate(el=>el===document.activeElement));
    if(partial)await p.screenshot({path:out+'/'+engine+'-'+width+'-'+colorScheme+'-row.png'});
    await all.click();assert.equal(await all.getAttribute('aria-pressed'),'true');
    assert.equal(await last.getAttribute('aria-pressed'),'false');
   }
   assert.deepEqual(await state(),snapshot);
  }
  report.engines.push({engine,status:'PASS'});
 }catch(error){report.engines.push({engine,status:'FAIL',error:String(error)});throw error;}finally{writeFileSync(out+'/report.json',JSON.stringify(report,null,2));await context.close();await browser.close();}
}
