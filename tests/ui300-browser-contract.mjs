import assert from 'node:assert/strict';
import {navigationFocusBrowserContract} from './navigation-focus-browser-contract.mjs';
import {pwaUpdateDraftBrowserContract} from './pwa-update-draft-browser-contract.mjs';
import {settingsReplacementBrowserContract} from './settings-replacement-browser-contract.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
/** Presentation contract shared with the existing mandatory delivered UI suite. */
export async function ui300BrowserContract({p,nav,record,scan,engine,scans}){
 await pwaUpdateDraftBrowserContract({p,engine});
 await settingsReplacementBrowserContract({p,engine});
 const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const dates=await p.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition}=await import('/src/model.js');
  const {executeTransaction}=await import('/src/transactions.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'ui300-p',name:'SYNTHETIC UI300'}));m.accounts.push(createAccount({id:'ui300-a',providerId:'ui300-p',name:'SYNTHETIC Account',type:'checking'},m));
  m.positions.push(createPosition({id:'ui300-cash',providerId:'ui300-p',accountId:'ui300-a',kind:'cash',name:'SYNTHETIC Cash',quantity:0,price:1},m));
  const dates=[40,3,0].map(offset=>new Date(Date.now()-offset*864e5).toISOString().slice(0,10));
  for(const [i,quantity] of ['100','20','10'].entries())executeTransaction(m,{type:'deposit',positionId:'ui300-cash',date:dates[i],quantity});
  const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();return dates;
 });
 await p.reload();await ready();await nav('dashboard');const before=await record();
 await navigationFocusBrowserContract({p,nav,record,engine});
 assert.equal(await p.locator('#sidebarPortfolioStatus').getAttribute('hidden'),'','healthy sidebar has no permanent success card');
 assert.equal(await p.locator('.sidebar-bottom:visible').count(),0,'no visible success replacement');
 assert.equal(await p.getByText('Unabhängig · Ohne Benutzerkonto',{exact:true}).count(),0,'redundant account subtitle removed');
 const compactTitles=['Vermögensverlauf','Meine Konten und Depots'];
 const out='artifacts/gates/ui300';await mkdir(out,{recursive:true});
 for(const width of [320,360,390,412,430,768,1440]){
  await p.setViewportSize({width,height:800});await nav('dashboard');
  assert.equal(await p.locator('.hero,#summaryStats').count(),0);
  if(width<=720){
   const overview=p.locator('#mobileNav').getByRole('button',{name:'Übersicht',exact:true});
   const icon=overview.locator('svg.nav-overview-icon');
   assert.equal(await overview.locator('img,image,use').count(),0,'overview icon contains its own geometry');
   assert.equal(await overview.getByText('FolioLab.',{exact:true}).count(),0);
   assert.equal(await icon.getAttribute('aria-hidden'),'true','the visible button label names the decorative icon');
   const label=overview.getByText('Übersicht',{exact:true});
   assert.ok(await label.isVisible());
   assert.ok(await label.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.ok(await icon.evaluate(el=>{
    const style=getComputedStyle(el),rect=el.getBoundingClientRect(),button=el.closest('button').getBoundingClientRect();
    return parseFloat(style.width)>=23&&parseFloat(style.height)>=23&&
     rect.left>=button.left&&rect.right<=button.right&&rect.top>=button.top&&rect.bottom<=button.bottom;
   }),'overview icon keeps its full size inside the button');
   const tiles=icon.locator('rect');
   assert.deepEqual(await tiles.evaluateAll(nodes=>nodes.map(tile=>['x','y','width','height','rx'].map(attr=>Number(tile.getAttribute(attr))))),
    [[3,3,7,7,1],[14,3,7,7,1],[14,14,7,7,1],[3,14,7,7,1]],'four rounded tiles retain the 2×2 geometry');
   assert.equal(await overview.getAttribute('aria-current'),'page');
   const gradients=await tiles.evaluateAll(nodes=>nodes.map(tile=>{
    const id=tile.getAttribute('fill')?.match(/^url\(#([^)]*)\)$/)?.[1];
    const gradient=id&&tile.ownerSVGElement.querySelector('#'+id);
    if(!gradient||!getComputedStyle(tile).fill.includes('#'+id))return [];
    return [...gradient.querySelectorAll('stop')].map(stop=>getComputedStyle(stop).stopColor);
   }));
   assert.ok(gradients.every(stops=>stops.length===2&&stops[0]!==stops[1]),'active tiles use visible local gradients');
   assert.equal(new Set(gradients.map(stops=>stops[0])).size,4,'active tiles use four distinct colors');
   await nav('history');
   assert.equal(await overview.getAttribute('aria-current'),'false');
   assert.ok(await tiles.evaluateAll(nodes=>nodes.every(tile=>{
    const style=getComputedStyle(tile);
    return style.fill==='none'&&style.stroke===getComputedStyle(tile.closest('button')).color&&parseFloat(style.strokeWidth)>0;
   })),'inactive tiles are visible in the navigation text color');
   // Enter the keyboard modality before focusing the button, after the pointer-driven route change.
   await p.keyboard.press('Tab');await overview.focus();
   assert.ok(await overview.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
   await p.keyboard.press('Enter');
   assert.ok(await p.locator('#dashboardPage').isVisible());
   assert.equal(await overview.getAttribute('aria-current'),'page');
   assert.ok(await overview.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
  }else{
   const brand=p.locator('.logo:visible'),flask=brand.locator('img');
   await flask.evaluate(img=>img.decode());
   assert.equal(await flask.getAttribute('src'),'./icons/flask.svg');
   assert.equal(await flask.getAttribute('alt'),'');
   assert.equal(await brand.getByText('FolioLab.',{exact:true}).count(),1);
   assert.ok(await flask.evaluate(img=>img.naturalWidth>0&&img.getBoundingClientRect().width>=23));
  }
  assert.equal(await p.locator('#dashboardReview').isVisible(),false,'zero review groups means no chip');
  assert.equal(await p.locator('#pageKicker').isVisible(),false);
  assert.equal(await p.locator('[data-mini-range]').count(),0);
  assert.match(await p.locator('#totalValue').innerText(),/130,00/);
  assert.match(await p.locator('#dashboardChange').innerText(),/\+.*30,00/,'whole selected period, not last two observations');
  const label=day=>new Intl.DateTimeFormat('de-AT',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
  assert.equal(await p.locator('#dashboardChangeHint').innerText(),label(dates[0])+' – '+label(dates[2])+' · inkl. Geldflüsse · keine Rendite');
  await nav('history');await p.locator('[data-range=week]').click();assert.ok(await p.locator('#historyValueAmount').isVisible());await nav('dashboard');
  assert.match(await p.locator('#dashboardChange').innerText(),/\+.*30,00/);
  assert.equal(await p.locator('#dashboardChangeHint').innerText(),label(dates[0])+' – '+label(dates[2])+' · inkl. Geldflüsse · keine Rendite');
  const menu=p.locator(width<=720?'#mobileNav':'#sidebarNav');assert.equal(await menu.locator('button').count(),5);
  assert.equal(await menu.locator('[aria-current=page]').count(),1);
  assert.equal(await menu.locator('button').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44)),true);
  if(width<=720){
   assert.equal(await menu.evaluate(el=>parseFloat(getComputedStyle(el).borderTopWidth)),0);
   assert.equal(await menu.locator('.active').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
   await menu.locator('[data-page=history]').focus();await p.keyboard.press('Enter');assert.ok(await p.locator('#historyPage').isVisible());await nav('dashboard');
  }
  const headings=p.locator('#dashboardPage .compact-panel-head');assert.equal(await headings.count(),compactTitles.length);
  assert.equal(await headings.locator('.panel-kicker').count(),0);
  assert.deepEqual(await headings.locator('h2').allTextContents(),compactTitles);
  assert.equal(await headings.locator('h2').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)),true,'main headings reflow without clipping');
  assert.equal(await p.locator('#sidebarPortfolioStatus').isVisible(),false,'no permanent success card at any width');
  await nav('more');
  const sources=p.locator('[data-section="moreSources"]');
  await sources.click();
  assert.equal(await sources.getAttribute('aria-current'),'page');
  assert.equal(await sources.innerText(),'Quellen');
  assert.equal(await p.locator('#dataSourcesPanel>.compact-panel-head').isVisible(),false);
  await scan('UI300 compact settings '+width);await p.screenshot({path:`${out}/${engine}-settings-${width}.png`,fullPage:true});await nav('dashboard');
  await scan('UI300 compact dashboard/navigation '+width);scans.push({page:'UI300',width,height:800});
  await p.screenshot({path:`${out}/${engine}-${width}.png`,fullPage:true});
 }
 await p.setViewportSize({width:390,height:400});
 // Engine-independent 200% text stress, plus the mandatory 320px reflow above.
 await p.evaluate(()=>{document.getElementById('dashboardPage').style.fontSize='200%';for(const e of document.querySelectorAll('.dashboard-metrics strong,.dashboard-metric-label,.dashboard-metrics .small-help'))e.style.fontSize=(parseFloat(getComputedStyle(e).fontSize)*2)+'px';});
 await scan('UI300 200% text/short viewport');await p.screenshot({path:`${out}/${engine}-text200-short.png`,fullPage:true});
 await p.evaluate(()=>{document.getElementById('dashboardPage').style.removeProperty('font-size');for(const e of document.querySelectorAll('.dashboard-metrics strong,.dashboard-metric-label,.dashboard-metrics .small-help'))e.style.removeProperty('font-size');});
 // Double the actual text on every changed heading, rather than relying on inherited pixel styles.
 for(const page of ['dashboard','more']){await nav(page);await p.evaluate(()=>{for(const e of document.querySelectorAll('.page.active .compact-panel-head h2')){e.dataset.ui300Font=e.style.fontSize;e.style.fontSize=(parseFloat(getComputedStyle(e).fontSize)*2)+'px';}});
  assert.equal(await p.locator('.page.active .compact-panel-head h2').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)),true);await scan('UI300 compact headings 200% '+page);await p.screenshot({path:`${out}/${engine}-${page}-headings-text200.png`,fullPage:true});
  await p.evaluate(()=>{for(const e of document.querySelectorAll('[data-ui300-font]')){e.style.fontSize=e.dataset.ui300Font;delete e.dataset.ui300Font;}});}
 await nav('more');assert.equal(await p.locator('#pageKicker').isVisible(),false);
 await nav('dashboard');await p.context().setOffline(true);await p.reload();await ready();assert.match(await p.locator('#totalValue').innerText(),/130,00/);await p.context().setOffline(false);assert.equal(await p.locator('#sidebarPortfolioStatus').getAttribute('hidden'),'','offline reload retains local success without a sidebar card');
 assert.deepEqual(await record(),before,'period, navigation, reflow, keyboard and offline reload preserve exact canonical bytes and revision');
 await p.setViewportSize({width:390,height:900});
 // A recorded position with an undated quote leaves the journal valuation open.
 await p.evaluate(async()=>{
  const {createPosition}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js');
  const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();
  m.positions.push(createPosition({id:'ui300-undated',providerId:'ui300-p',accountId:'ui300-a',kind:'etf',name:'SYNTHETIC undated',quantity:0,price:20},m));
  executeTransaction(m,{type:'deliver_in',positionId:'ui300-undated',date:new Date().toISOString().slice(0,10),quantity:'1',opening:{boundary:'start'}});
  m.openingPositions.find(row=>row.positionId==='ui300-undated').asOf=m.bookings.map(b=>b.date).sort()[0];
  await s.save(m);s.close();
 });await p.reload();await ready();await nav('dashboard');const partialBefore=await record();
 assert.equal(JSON.parse(partialBefore.raw).snapshots.length,0);
 assert.equal(await p.locator('#dashboardChange').innerText(),'–');assert.match(await p.locator('#dashboardChangeHint').innerText(),/unvollständig bewerteten Bewertungstag/);
 await nav('history');await p.locator('#historyCoverage>summary').click();
 assert.match(await p.locator('#historySourceStatus').innerText(),/Bewertungslücken/);
 await p.locator('#historyCoverage>summary').click();
 await nav('positions');await p.locator('[data-filter=__review]').click();assert.ok(await p.locator('#qualityReviewPanel').isVisible());await p.locator('[data-action=close-quality-review]').click();assert.deepEqual(await record(),partialBefore,'review leaves the journal with incomplete valuation byte exact');
 await nav('dashboard');await scan('UI300 journal valuation gap');await p.screenshot({path:`${out}/${engine}-partial-observation.png`,fullPage:true});
 await writeFile(`${out}/report-${engine}.json`,JSON.stringify({engine,result:'PASS',base:p.url().split('?')[0],checks:['7 widths/44px/Axe; four targeted compact headings, 200% text and no clipping','healthy and offline sidebar success fully hidden; meaningful status paths retained','desktop brand, four inline overview tiles and five semantic navigation destinations','zero group chip hidden','exact selected-period endpoints; explicit cashflow scope','200% text stress/short viewport (not physical zoom or hardware)','offline actual reload; exact canonical bytes/revision','historical valuation remains unavailable without a dated quote or extra writes']},null,2));
}

