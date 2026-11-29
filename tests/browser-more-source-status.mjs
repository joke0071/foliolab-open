import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const destinations=[
 ['marketSettings','Automatische Kurse','[name=securitySource]'],
 ['optionalConnections','Such- und Kurs-Worker (optional)','[name=publicInstrumentEndpoint]'],
 ['blockchainSettings','Blockchain-Verbindungen','[name=etherscanKey]'],
 ['refreshPreference','Aktualisierungsintervall','#autoRefresh']
];
const widths=[320,390,430,1024,1440];
const searchEndpoint='https://suche.example.invalid';
const quoteEndpoint='https://kurse.example.invalid';
const workerToken='FoliolabSyntheticToken_0000';
const chainKey='synthetischer-etherscan-testwert';
const rpc='https://rpc.example.invalid/?api-key=test-rpc';
const alphaKey='test-alpha-credential',marketstackKey='test-marketstack-credential';
const secrets=[searchEndpoint,quoteEndpoint,workerToken,chainKey,rpc,alphaKey,marketstackKey];

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block',hasTouch:true});
  await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  const page=await context.newPage();
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  const badge=id=>page.locator(`.system-source-status a[data-summary-route="${id}"]`);
  const badges=page.locator('.system-source-status a');
  const header=page.locator('#mobileHeader');
  const go=async tab=>{
   await page.locator(`[data-page=${tab}]:visible`).tap();
   await page.locator(`#mobileHeader[data-section=${tab}]`).waitFor({state:'visible'});
  };
  const more=()=>go('more');
  const statusLinks=[
   ['#systemAccountCount','moreAccounts','moreAccounts'],
   ['#headLocalStorage','morePrivacy','morePrivacy'],
   ['#headLocalBackup','moreData','moreData'],
   ['#headDriveStorage','googleDriveBackupSetup','moreData']
  ];
  const stations=page.locator('#systemBackupStrip a');
  const stationStates=()=>stations.evaluateAll(links=>links.map(link=>link.dataset.state));
  const heights=new Map();
  const waitForBadge=(id,expected)=>page.waitForFunction(([id,text])=>document.getElementById(id).textContent===text,[id,expected]);
  const layout=()=>header.evaluate(el=>{
   const css=getComputedStyle(el);
   return {height:el.getBoundingClientRect().height,top:css.paddingTop,bottom:css.paddingBottom,gradient:css.backgroundImage};
  });
  const noFocusRing=async()=>assert.equal(await page.locator('#sectionNav a:focus-visible,#pageTitle:focus-visible').count(),0);
  const assertGeometry=async width=>{
   const geometry=await badges.evaluateAll(links=>links.map(link=>{
    const box=link.getBoundingClientRect(),label=link.querySelector('span'),css=getComputedStyle(link);
    return {left:box.left,right:box.right,top:box.top,width:box.width,fits:label.scrollWidth<=label.clientWidth+1,
     plain:css.backgroundImage==='none'&&css.backgroundColor==='rgba(0, 0, 0, 0)'&&css.textDecorationLine==='none'};
   }));
   assert.ok(geometry.every((r,i)=>r.width>=44&&r.left>=0&&r.right<=width&&r.fits&&r.plain&&
    Math.abs(r.top-geometry[0].top)<1&&(!i||r.left>=geometry[i-1].right-.5)),JSON.stringify({width,geometry}));
   const heading=await page.locator('.system-heading').evaluate(el=>[...el.children].filter(node=>!node.hidden).map(node=>node.getBoundingClientRect().toJSON()));
   const strip=await page.locator('#systemBackupStrip').boundingBox();
   assert.ok(heading.every((r,i)=>r.left>=0&&r.right<=width&&r.bottom<=strip.y+.5&&(!i||r.left>=heading[i-1].right-.5)),JSON.stringify({width,heading,strip}));
   assert.equal(strip.height,30);
   const storage=await stations.evaluateAll(links=>links.map(link=>{
    const box=link.getBoundingClientRect();
    return {left:box.left,right:box.right,top:box.top,height:box.height,
     stroke:getComputedStyle(link.querySelector('svg')).strokeWidth,fits:link.scrollWidth<=link.clientWidth+1};
   }));
   assert.ok(storage.every((box,i)=>box.left>=strip.x&&box.right<=strip.x+strip.width&&box.height===30&&box.stroke==='1.5px'&&box.fits&&
    Math.abs(box.top-storage[0].top)<1&&(!i||box.left>storage[i-1].right)),JSON.stringify({width,storage}));
   assert.ok(strip.y+strip.height<=geometry[0].top+.5);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.equal(await header.locator('input,select,textarea,form').count(),0);
   const headerHTML=await header.innerHTML();
   for(const value of secrets)assert.ok(!headerHTML.includes(value));
   if(heights.has(width))assert.equal((await layout()).height,heights.get(width));
  };
  const checkWidths=async(expected,stage,storage,tone)=>{
   for(const width of widths){
    await page.setViewportSize({width,height:850});
    const layouts={};
    for(const tab of ['dashboard','history','positions','bookings','more']){
     await go(tab);
     layouts[tab]=await layout();
     assert.match(layouts[tab].gradient,/gradient/);
     assert.equal(layouts[tab].top,layouts.dashboard.top);
     await noFocusRing();
    }
    const {positions,bookings,more:system}=layouts;
    for(const key of ['height','top','bottom']){
     assert.equal(system[key],positions[key],JSON.stringify({width,stage,layouts}));
     assert.equal(system[key],bookings[key],JSON.stringify({width,stage,layouts}));
    }
    heights.set(width,system.height);
    assert.deepEqual(await badges.allTextContents(),expected);
    await assertGeometry(width);
    assert.deepEqual(await stationStates(),storage);
    assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),tone);
    for(const [selector,id,section] of statusLinks){
     await page.locator(selector).tap();
     assert.equal(new URL(page.url()).hash,'#'+id);
     assert.equal(await page.locator(selector).getAttribute('aria-current'),'location');
     assert.equal(await page.locator('#sectionNav [aria-current]').getAttribute('data-section'),section);
     if(id==='googleDriveBackupSetup')assert.ok(await page.locator('#googleDriveBackupSetup').evaluate(el=>el.open));
     await noFocusRing();
    }
    for(const [id,title,field] of destinations){
     await badge(id).tap();
     assert.equal(new URL(page.url()).hash,'#'+id);
     assert.equal(await badge(id).getAttribute('aria-current'),'location');
     assert.equal(await page.locator('#sectionNav [aria-current]').getAttribute('data-section'),'moreSources');
     assert.equal(await page.locator('#pageTitle').innerText(),title);
     assert.ok(await page.locator(`#dataSourcesPanel #${id} ${field}`).isVisible());
     await noFocusRing();
    }
    await page.locator('#sectionNav [data-section=moreData]').tap();
    await noFocusRing();
    if(process.env.UI_MORE_SCREENSHOTS&&engine==='chromium')await header.screenshot({path:`${process.env.UI_MORE_SCREENSHOTS}/${stage}-${width}.png`});
    console.log(`${engine} · ${width} px · ${stage} · ${system.height} px · 8 Ziele · 5 Tabs`);
   }
  };
  await page.goto(base);await ready();
  assert.match(await page.locator('#totalValue').textContent(),/0,00/);
  await go('history');assert.equal(await page.locator('#historyEntry .entry-title').innerText(),'0 Stichtage');
  await go('positions');assert.equal(await page.locator('#mobileContext .entry-title').innerText(),'0 Positionen');
  await go('bookings');assert.equal(await page.locator('.booking-scope').innerText(),'0 Buchungen');
  await more();assert.equal(await page.locator('#systemAccountCount').innerText(),'0 Anbieter · 0 Konten');
  assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),'attention');
  assert.equal(await badge('marketSettings').getAttribute('data-state'),'partial');
  await checkWidths(['Kurse 1/4','Worker 0/2','Chains 0/3','Täglich'],'leer',['idle','open','idle'],'attention');
  await page.evaluate(async({alphaKey,marketstackKey})=>{
   const {blankModel,createProvider,createAccount,createPosition,snapshot}=await import('/src/model.js');
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {executeTransaction}=await import('/src/transactions.js');
   const model=blankModel();
   Object.assign(model.settings,{alphaVantageKey:alphaKey,marketstackKey});
   for(const id of ['bank','broker','wallet']){
    model.providers.push(createProvider({id,name:id}));
    for(const n of [1,2])model.accounts.push(createAccount({id:id+n,providerId:id,name:id+' '+n},model));
   }
   const stock=createPosition({id:'stock',providerId:'broker',accountId:'broker1',name:'Test ETF',kind:'etf',symbol:'SYN',quantity:10,price:2},model);
   model.positions.push(stock,createPosition({id:'cash',providerId:'bank',accountId:'bank1',name:'Testguthaben',kind:'cash',quantity:100,price:1},model));
   model.bookings=[
    {id:'buy',positionId:stock.id,positionName:stock.name,type:'buy',date:'2026-10-20',quantity:5,amountEUR:10},
    {id:'sell',positionId:stock.id,positionName:stock.name,type:'sell',date:'2026-09-19',quantity:2,amountEUR:4}
   ];
   executeTransaction(model,{type:'interest',positionId:'cash',date:'2026-11-10',quantity:'5',unitPrice:'1'});
   snapshot(model,'2025-12-01','',{manualTotalEUR:'80'});
   snapshot(model,'2026-01-01','',{manualTotalEUR:'120'});
   const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
  },{alphaKey,marketstackKey});
  await page.reload();await ready();
  await go('dashboard');
  assert.match(await page.locator('#totalValue').innerText(),/125,00/);
  assert.deepEqual(await page.locator('#allocationHead .summary-classes b').allTextContents().then(values=>values.map(v=>v.replace(/\s/g,''))),['20,00€','105,00€']);
  await go('history');
  assert.match(await page.locator('#historyValueAmount').innerText(),/120,00/);
  await go('positions');
  assert.equal(await page.locator('#mobileContext .summary-line strong').innerText(),'2 Positionen');
  const typography=el=>{const css=getComputedStyle(el);return [css.fontFamily,css.fontSize,css.fontWeight,css.lineHeight];};
  const positionTitle=await page.locator('#mobileContext .summary-line strong').evaluate(typography);
  assert.deepEqual(await page.locator('.position-legend button').allTextContents(),['1 ETF','1 Guthaben']);
  await page.locator('.position-legend button').first().tap();
  assert.equal(await page.locator('.position-legend button').first().getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#positionList .position-entry').count(),1);
  await page.locator('.position-legend button').first().tap();
  await go('bookings');
  assert.equal(await page.locator('.booking-scope').innerText(),'3 Buchungen · Alle');
  assert.match(await page.locator('[data-booking-net=invested]').innerText(),/6,00/);
  assert.equal(await page.locator('[data-booking-net=income]').innerText(),'–');
  await page.locator('#summaryMonth').selectOption('2026-10');
  assert.equal(await page.locator('.booking-scope').innerText(),'1 Buchung · Okt. 2026');
  assert.match(await page.locator('[data-booking-net=invested]').innerText(),/10,00/);
  await page.locator('#summaryMonth').selectOption('2026-11');
  assert.equal(await page.locator('.booking-scope').innerText(),'1 Buchung · Nov. 2026');
  assert.match(await page.locator('[data-booking-net=income]').innerText(),/5,00/);
  await page.locator('#summaryMonth').selectOption('');
  await more();
  assert.deepEqual(await page.locator('#systemTitle').evaluate(typography),positionTitle);
  assert.equal(await page.locator('#systemAccountCount').innerText(),'3 Anbieter · 6 Konten');
  await badge('optionalConnections').focus();await badge('optionalConnections').press('Enter');
  assert.equal(new URL(page.url()).hash,'#optionalConnections');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'pageTitle');
  assert.ok(await page.locator('#pageTitle:focus-visible').count());
  await page.locator('[name=publicInstrumentEndpoint]').fill(searchEndpoint);
  await page.getByRole('button',{name:'Verbindungen speichern',exact:true}).click();
  await waitForBadge('headWorkers','Worker 1/2');
  await page.locator('[name=eodhdWorkerEndpoint]').fill(quoteEndpoint);
  await page.locator('[name=eodhdWorkerAccessToken]').fill(workerToken);
  await page.getByRole('button',{name:'Verbindungen speichern',exact:true}).click();
  await waitForBadge('headWorkers','Worker 2/2');
  await waitForBadge('headSources','Kurse 4/4');
  assert.equal(await badge('marketSettings').getAttribute('data-state'),'configured');
  await badge('blockchainSettings').click();
  await page.locator('[name=etherscanKey]').fill(chainKey);
  await page.getByRole('button',{name:'Blockchain-Zugänge speichern',exact:true}).click();
  await waitForBadge('headChains','Chains 1/3');
  await page.locator('#solanaRpcSetup > summary').click();
  await page.locator('#solanaRpc').fill('https://solana-rpc.publicnode.com/');
  await page.locator('#solanaRpc').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#solanaRpcTestStatus').textContent.startsWith('RPC-Adresse gespeichert.'));
  assert.equal(await page.locator('#headChains').innerText(),'Chains 1/3');
  await page.locator('#solanaRpc').fill(rpc);
  await page.locator('#solanaRpc').press('Tab');
  await waitForBadge('headChains','Chains 2/3');
  await badge('refreshPreference').click();
  for(const [frequency,label] of [['off','Manuell'],['6h','6 Std.'],['30m','30 Min.']]){
   await page.locator('#autoRefresh').selectOption(frequency);
   await waitForBadge('headRefreshInterval',label);
   await assertGeometry(1440);
  }
  await page.reload();await ready();
  assert.equal(new URL(page.url()).hash,'#refreshPreference');
  assert.equal(await page.locator('#autoRefresh').inputValue(),'30m');
  const showDrive=async status=>page.evaluate(status=>{
   window.FolioDriveBackup.getStatus=()=>({configured:true,vaultConfigured:true,connected:true,...status});
   window.dispatchEvent(new Event('foliolab-drive-status'));
  },status);
  await showDrive({});
  assert.deepEqual(await stationStates(),['ok','open','ok']);
  assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),'attention');
  assert.equal(await page.locator('#systemHeader').getAttribute('data-backup'),'open','Drive alone does not prove a backup');
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  assert.equal(await page.locator('#headBackup').innerText(),'⚠ Backup offen');
  for(const width of widths){
   await page.setViewportSize({width,height:850});
   await assertGeometry(width);
  }
  await page.locator('#headLocalBackup').tap();
  const downloadPromise=page.waitForEvent('download');
  await page.locator('#exportBackup').click();
  const download=await downloadPromise;
  assert.match(download.suggestedFilename(),/^foliolab-backup-/);
  await download.delete();
  await showDrive({connected:false});
  assert.equal(await page.locator('#headBackup').innerText(),'✓ Gesichert');
  const configured=['Kurse 4/4','Worker 2/2','Chains 2/3','30 Min.'];
  await checkWidths(configured,'lokal',['ok','ok','idle'],'attention');
  // Each scenario gets a new document so rapid synthetic navigation stays
  // within WebKit's pushState limit while using the actual persisted backup.
  await page.reload();await ready();
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  const lastBackupAt=new Date().toISOString();
  await showDrive({lastBackupAt,due:true});
  assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),'attention');
  await showDrive({lastBackupAt});
  assert.match(await page.locator('#headDriveStorage').getAttribute('aria-label'),/aktuell gesichert/);
  assert.ok(await page.locator('#installButtonMobile').isHidden());
  await page.locator('#headBackup').tap();
  assert.equal(new URL(page.url()).hash,'#moreData');
  await checkWidths(configured,'lokal-drive',['ok','ok','ok'],'positive');
  await page.goBack();
  assert.equal(new URL(page.url()).hash,'#refreshPreference');
  await page.goBack();
  assert.equal(new URL(page.url()).hash,'#blockchainSettings');
  await page.locator('#blockchainSettings [name=etherscanKey]').waitFor();
  await page.goForward();
  assert.equal(new URL(page.url()).hash,'#refreshPreference');
  await page.locator('#sectionParent').click();
  assert.equal(new URL(page.url()).hash,'#moreSources');
  assert.ok(await page.locator('#marketSettings > summary').isVisible());
  await context.close();
 }finally{await browser.close();}
}
