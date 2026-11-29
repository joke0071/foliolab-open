import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const context=await browser.newContext({viewport:{width:390,height:850}});
  let p=await context.newPage();
  const ready=()=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  const navigate=tab=>p.locator('#mobileNav [data-page="'+tab+'"]').click();
  const section=async id=>{
   const tab=p.locator('#sectionNav [data-section="'+id+'"]');
   await tab.focus();await tab.press('Enter');
   await p.waitForURL(url=>url.hash==='#'+id);
  };
  const tabs=()=>p.locator('#sectionNav a').allTextContents();
  const fits=async(label)=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflows');
  const record=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();try{return await readPortfolioRecord(db);}finally{db.close();}
  });
  await p.goto(base);await ready();
  await navigate('more');assert.ok(await p.locator('#accountSetupIntro').isVisible());
  await p.evaluate(async()=>{
   const {blankModel,createProvider,createAccount,createPosition,snapshot}=await import('/src/model.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const m=blankModel();m.settings.autoRefresh=false;
   m.providers.push(createProvider({id:'synthetic',name:'Synthetischer Anbieter',type:'broker'}));
   for(const [id,name,type] of [['cash','Verrechnungskonto','checking'],['depot','Depot','securities']])
    m.accounts.push(createAccount({id,name,type,providerId:'synthetic'},m));
   m.positions.push(createPosition({id:'eur',kind:'cash',name:'Testguthaben',providerId:'synthetic',accountId:'cash',quantity:1000,price:1},m));
   m.positions.push(createPosition({id:'missing',kind:'etf',name:'Unbewerteter ETF',providerId:'synthetic',accountId:'depot',quantity:1,price:0},m));
   m.positions.push(createPosition({id:'priced',kind:'etf',symbol:'SYN',name:'ETF mit Kursbeleg',providerId:'synthetic',accountId:'depot',quantity:1,price:42,quoteAsOf:'2026-11-27',quoteQuality:'configured-listing',quoteSource:'Synthetische Quelle'},m));
   snapshot(m,'2025-01-01','Erster Stichtag',{manualTotalEUR:'900'});
   snapshot(m,'2025-06-01','',{manualTotalEUR:'970'});
   snapshot(m,'2025-12-01','',{manualTotalEUR:'1042'});
   const store=new PortfolioStorage();await store.initialize();await store.save(m);store.close();
  });
  await p.reload();await ready();const before=await record();
  for(const width of [320,390,430,1024,1440]){
   await p.setViewportSize({width,height:900});
   const go=tab=>p.locator('[data-page="'+tab+'"]:visible').click();
   await go('dashboard');
   const axis=id=>p.locator('#'+id+' .chart-y-labels span').allTextContents();
   await p.locator('[data-allocation-unit=percent]').click();
   const overviewPercent=await axis('miniChart');
   assert.ok(overviewPercent.length&&overviewPercent.every(label=>label.endsWith('%')));
   await go('history');await p.locator('[data-history-unit=percent]').click();
   assert.deepEqual(await axis('historyChart'),overviewPercent,'both charts use the same percent series');
   await p.locator('[data-history-unit=eur]').click();await go('dashboard');
   await p.locator('[data-allocation-unit=eur]').click();
   assert.ok((await axis('miniChart')).every(label=>label.endsWith('€')));
   await go('more');
   assert.equal(await p.locator('#systemTitle').innerText(),'System & Daten');
   assert.match(await p.locator('#systemHeader').innerText(),/1 Anbieter · 2 Konten/);
   const legend=p.locator('.system-legend a');
   assert.deepEqual(await legend.allTextContents(),['1 Anbieter · 2 Konten','Kurse 1/4','Lokal']);
   const targets=await legend.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
   assert.ok(targets.every((r,i)=>r.height>=38&&r.width>=44&&Math.abs(r.top-targets[0].top)<1&&r.right<=width&&(!i||r.left>=targets[i-1].right)));
   for(const [i,sectionId] of ['moreAccounts','moreSources','morePrivacy'].entries()){
    await legend.nth(i).click();assert.equal(new URL(p.url()).hash,'#'+sectionId);
   }
   await p.locator('.system-backup-banner').click();assert.equal(new URL(p.url()).hash,'#moreData');
   assert.equal(await p.locator('#morePage [data-header-status]').count(),0);
   await fits('System & Daten '+width);
   if(width<=720)continue;
   for(const tab of ['dashboard','history','positions','bookings','more']){
    await go(tab);await fits(tab+' at '+width);
    assert.ok(await p.locator('.workspace>#mobileHeader').isVisible());
    assert.equal(await p.locator('.sidebar-footer [data-header-status]:visible').count(),2);
    const header=await p.locator('#mobileHeader').boundingBox(),nav=await p.locator('#sectionNav').boundingBox();
    if(nav){
     const first=await p.locator('#sectionNav a').first().boundingBox(),last=await p.locator('#sectionNav a').last().boundingBox();
     assert.ok(nav.y>=header.y+header.height-1&&Math.abs(first.x-header.x)<2&&last.x+last.width<nav.x+nav.width-20);
    }
    if(tab==='positions'){
     const items=await Promise.all(['#positionFilterPanel>summary','#positionListHead button','#addWizard','#refreshAll','#addWallet'].map(selector=>p.locator(selector).boundingBox()));
     assert.ok(items.every((item,index)=>item&&Math.abs(item.y-items[0].y)<5&&(!index||item.x>=items[index-1].x+items[index-1].width)));
    }
   }
  }
  for(const width of [320,390,430]){
   // Each viewport has its own navigation history and the same real IndexedDB.
   await p.close();p=await context.newPage();await p.setViewportSize({width,height:850});
   await p.goto(base);await ready();
   await navigate('dashboard');
   const card=p.locator('[data-provider-id="synthetic"]');
   const cardSummary=card.locator(':scope > summary');
   const palette=el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor];
   const badge=cardSummary.locator('.provider-mark');
   assert.equal(await badge.getAttribute('data-asset-kind'),'cash');
   const cashPalette=await badge.evaluate(palette);
   if(!(await card.evaluate(el=>el.open)))await cardSummary.click();
   assert.equal(await cardSummary.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   const equityPalette=await card.locator('.provider-account-head .provider-mark[data-asset-kind=etf]').evaluate(palette);
   await navigate('positions');
   assert.deepEqual(await p.locator('#positionList [data-asset-kind=cash] .holding-mark').first().evaluate(palette),cashPalette);
   assert.deepEqual(await p.locator('#positionList [data-asset-kind=etf] .holding-mark').first().evaluate(palette),equityPalette);
   const review=p.locator('#mobileContext [data-filter=__review]');
   assert.ok(await review.isVisible());assert.equal(await p.locator('#positionFilters [data-filter=__review]').count(),0);
   await review.click();assert.ok(await p.locator('#qualityReviewHeading').isVisible());await review.click();
   const filter=await p.locator('#positionFilterPanel>summary').boundingBox(),actions=await p.locator('#addWizard').boundingBox();
   assert.ok(filter.x+filter.width<=actions.x&&Math.abs(filter.y-actions.y)<5,'shared toolbar at '+width);
   const manage=await p.locator('#positionListHead button').boundingBox();
   assert.ok(manage.x>=filter.x+filter.width-1&&manage.x+manage.width<=actions.x+1&&Math.abs(manage.y-filter.y)<5,'manage shares toolbar at '+width+' '+JSON.stringify({manage,filter,actions}));
   assert.equal(await p.locator('#positionListHead h3').count(),0);
   await fits('Positionen');
   await navigate('history');await section('historyDiagram');
   assert.deepEqual(await tabs(),['Verlauf','Rendite','Stichtage','Simulation']);
   assert.equal(await p.locator('#historyChart .series-observation-link').count(),1);
   assert.equal(await p.locator('#historyChart + .history-capital-comparison input').count(),1);
   assert.equal(await p.locator('#performanceDetails #compareCapital').count(),0);
   const heights=await p.locator('#chartPeriods > button:visible,#chartPeriods > .period-more > summary:visible').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
   assert.ok(heights.length>=6&&heights.every(h=>Math.abs(h-heights[0])<1&&h>=48),JSON.stringify({width,heights}));
   const firstPoint=await p.locator('#historyChart .chart-plot').evaluate(el=>JSON.parse(el.dataset.chartPoints)[0]);
   assert.equal(firstPoint.x,0);
   assert.match(await p.locator('#historyChart .chart-x-labels span').first().innerText(),/01\.01\.2025/);
   assert.equal(await p.locator('#historyCoverage').evaluate(el=>el.open),false);
   const max=await p.locator('#chartPeriods button[data-range=all]').evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el,'::before').top]);
   assert.deepEqual(max,['rgba(0, 0, 0, 0)','8px']);
   const setup=p.locator('#capitalCompareHelp');
   assert.ok(await setup.isHidden());
   await p.locator('#historyCoverage>summary').click();
   assert.ok(await setup.isVisible());await setup.click();assert.equal(new URL(p.url()).hash,'#performanceDetails');
   await section('historyDiagram');
   await fits('Verlauf');
   await section('performanceDetails');
   assert.match(await p.locator('#performanceInfo').innerText(),/IZF[\s\S]*TTWROR/);
   assert.ok(await p.locator('#startPerformance').isVisible());
   await fits('Rendite');
   await section('snapshotManager');
   const row=p.locator('#snapshotList .reference-row').first();
   assert.equal(await row.locator('.reference-value-line > *').count(),2);
   assert.equal(await row.locator('.reference-status').innerText(),'Beobachtet');
   assert.doesNotMatch(await p.locator('#snapshotList').innerText(),/Portfolio-Stand|Datum und Betrag geschützt/);
   await fits('Stichtage');
   await section('portfolioProjection');
   await p.waitForFunction(()=>document.querySelector('.projection-source').textContent.includes('Bekannte Teilwerte'));
   await p.locator('.projection-use-current').click();
   assert.ok(Number((await p.locator('#portfolioProjection [name=start]').inputValue()).replace(',','.'))>=1000);
   for(const selector of ['.projection-inputs .projection-amounts input','.projection-rates input']){
    const tops=await p.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
    assert.ok(tops.length>=2&&tops.every(y=>Math.abs(y-tops[0])<1));
   }
   await p.locator('.projection-actions button').click();
   await p.locator('.projection-results-grid').waitFor();
   assert.ok(await p.locator('.projection-results-grid').evaluate(el=>el.getBoundingClientRect().top<innerHeight));
   await fits('Simulation');
   await navigate('bookings');await section('bookingPanel');
   assert.deepEqual(await tabs(),['Buchungen','Erträge','Transfers']);
   assert.equal(await p.locator('#mobileContext .trade-summary,#mobileContext .booking-headline,#mobileContext .booking-activity').count(),0);
   assert.ok(await p.locator('.booking-header-actions #openCSVImport').isVisible());
   const startCard=p.locator('#bookingList>.booking-start-card');
   assert.ok(await startCard.isVisible());assert.equal(await startCard.locator('li').count(),3);
   assert.equal(await startCard.locator('button,a').count(),0);assert.match(await startCard.innerText(),/optionale Gebühren und Steuern/);
   await fits('Leere Buchungen');
   await section('internalTransfers');assert.ok(await p.locator('#bookingTransferAction').isDisabled());await fits('Transfers');
   await section('bookingIncomeDetails');
   assert.equal(await p.locator('#bookingIncomeDetails').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
   assert.equal(await p.locator('#bookingIncome').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
   assert.ok(await startCard.isHidden());
   assert.equal(await p.locator('[data-action="reset-income-filters"]').count(),0);
   const filters=await p.locator('.income-filters select').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
   assert.ok(Math.abs(filters[0].top-filters[1].top)<1&&Math.abs(filters[0].width-filters[1].width)<1);
   await p.locator('#incomeAccount').selectOption('cash');
   await p.locator('[data-action="reset-income-filters"]').click();
   assert.equal(await p.locator('[data-action="reset-income-filters"]').count(),0);
   assert.match(await p.locator('.income-totals').innerText(),/0,00\s+€/);
   await fits('Erträge');
   await navigate('more');await section('moreAccounts');
   assert.deepEqual(await tabs(),['Konten','Daten','Quellen','Datenschutz']);
   assert.equal(await p.locator('#sectionNav a > svg[aria-hidden=true]').count(),4);
   assert.ok(await p.locator('#morePage details > summary').evaluateAll(rows=>rows.every(row=>row.querySelector(':scope > .settings-glyph svg[aria-hidden=true]'))),'each menu row has a decorative icon');
   await p.locator('#mobileHeader [data-summary-route=moreSources]').click();
   assert.equal(new URL(p.url()).hash,'#moreSources');
   await section('moreData');
   for(const id of ['googleDriveBackupSetup','backupPasswordSetup']){
    const row=p.locator('#'+id+' > summary');await row.focus();await p.keyboard.press('Enter');
    assert.equal(new URL(p.url()).hash,'#'+id);
    await p.locator('#sectionParent').click();assert.equal(new URL(p.url()).hash,'#moreData');
    assert.ok(await row.evaluate(el=>el===document.activeElement));
   }
   await section('moreAccounts');
   assert.ok(await p.locator('#accountSetupIntro').isHidden());assert.match(await p.locator('#headBackup').innerText(),/Backup/);
   await section('morePrivacy');assert.ok(await p.getByRole('heading',{name:'Lokale Daten und Backups'}).isVisible());
   await fits('Datenschutz');
   await section('moreSources');
   assert.equal(await p.locator('#marketSettings').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
   assert.equal(await p.locator('#dataSourcesPanel').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
   const hintGap=await p.locator('#autoRefreshHelp').evaluate(el=>el.getBoundingClientRect().top-document.getElementById('autoRefresh').getBoundingClientRect().bottom);
   assert.ok(hintGap>=0&&hintGap<=8,'interval explanation gap '+hintGap);
   await section('moreAccounts');
   const provider=p.locator('[data-provider-settings="synthetic"]');
   const arrowRight=await provider.locator(':scope > summary').evaluate(el=>{
    const bounds=el.getBoundingClientRect(),arrow=getComputedStyle(el,'::after');
    return bounds.right-parseFloat(arrow.right)-parseFloat(arrow.width);
   });
   const editButton=p.locator('.settings-provider-actions [data-action=edit-provider]').first();
   await editButton.waitFor({state:'visible'});
   const edit=await editButton.boundingBox();
   assert.ok(arrowRight>=edit.x+edit.width,'arrow follows provider edit action');
   const remove=provider.locator('[data-action="delete-provider"]');
   if(await provider.getAttribute('open')!==null)await provider.locator('summary').first().click();
   assert.ok(await remove.isHidden());
   await provider.locator('summary').first().click();
   assert.ok(await remove.isVisible());await fits('Konten');
   await section('moreData');
   assert.equal(await p.locator('#backupPassword').count(),0);
   await p.locator('#backupPasswordSetup > summary').click();
   await p.locator('#backupPassword').waitFor();
   assert.equal(await p.locator('#backupPassword').getAttribute('autocomplete'),'new-password');
   const showPassword=p.locator('.credential-toggle[aria-controls="backupPassword"]');
   await showPassword.click();
   assert.equal(await p.locator('#backupPassword').getAttribute('type'),'text');
   await showPassword.click();
   assert.equal(await p.locator('#backupPassword').getAttribute('type'),'password');
   await fits('Backup-Passwort');
   await section('moreSources');
   await p.waitForFunction(()=>document.querySelector('#backupPassword')===null);
   assert.equal(await p.locator('#dataSourcesPanel > .body-copy').count(),0);
   const quotes=p.locator('#marketQuoteEvidence');
   assert.equal(await quotes.evaluate(el=>el.open),false);
   assert.deepEqual(await quotes.evaluate(el=>[getComputedStyle(el).borderTopWidth,getComputedStyle(el).borderBottomWidth]),['1px','0px']);
   assert.equal(await p.locator('#dataSourcesPanel').evaluate(el=>getComputedStyle(el).borderBottomWidth),'1px');
   await p.locator('#marketQuoteEvidence > summary').click();
   assert.match(await p.locator('#marketQuoteEvidence').innerText(),/27\.11\.2026/);
   await p.locator('#marketQuoteEvidence > summary').click();
   await fits('Quellen');
   assert.deepEqual(await record(),before);
   console.log(engine+' '+width+' px: Verlauf, Buchungen und Mehr bestanden');
  }
 }finally{await browser.close();}
}
