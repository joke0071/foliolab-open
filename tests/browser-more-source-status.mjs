import {assertCompactHoldingsHeader} from './material-mobile-contract.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const destinations=[
 ['marketSettings','Automatische Kurse','[name=securitySource]'],
 ['optionalConnections','Such- und Kurs-Worker (optional)','[name=publicInstrumentEndpoint]'],
 ['blockchainSettings','Blockchain-Verbindungen','[name=etherscanKey]'],
 ['refreshPreference','Aktualisierungsintervall','#autoRefresh']
];
const widths=[320,360,390,430,1024,1440];
const axeSource=readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8');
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
  await context.addInitScript({content:axeSource});
  const page=await context.newPage();
  const axe=async()=>assert.deepEqual(await page.evaluate(async()=>{
   const result=await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}});
   return result.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)}));
  }),[]);
  const ready=()=>page.waitForFunction(()=>document.getElementById('portfolioStorageState').textContent.includes('IndexedDB aktiv'));
  const badge=id=>page.locator(`.system-source-status a[data-summary-route="${id}"]`);
  const badges=page.locator('.system-source-status a');
  const infoToggle=page.getByRole('button',{name:'Quellenstatus erklären'});
  const info=page.getByRole('dialog',{name:'Quellen & Aktualisierung'});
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
  const setNativeInstall=available=>page.evaluate(available=>{
   if(available){
    delete document.documentElement.dataset.appInstalled;
    window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true}));
   }else window.dispatchEvent(new Event('appinstalled'));
  },available);
  const waitForBadge=(id,expected)=>page.waitForFunction(([id,text])=>document.getElementById(id).textContent===text,[id,expected]);
  const layout=()=>header.evaluate(el=>{
   const css=getComputedStyle(el);
   return {height:el.getBoundingClientRect().height,top:css.paddingTop,bottom:css.paddingBottom,gradient:getComputedStyle(document.body).backgroundImage};
  });
  const noFocusRing=async()=>assert.equal(await page.locator('#sectionNav a:focus-visible,#pageTitle:focus-visible').count(),0);
  const assertGeometry=async width=>{
   const geometry=await badges.evaluateAll(links=>links.map(link=>{
    const box=link.getBoundingClientRect(),label=link.lastElementChild,css=getComputedStyle(link);
    const icon=link.querySelector('svg'),symbol=icon.getBoundingClientRect(),text=label.getBoundingClientRect();
    return {left:box.left,right:box.right,top:box.top,width:box.width,height:box.height,
     fits:text.left>=box.left-.5&&text.right<=box.right+.5&&(!symbol.width||symbol.right<=text.left),
     symbol:[symbol.width,symbol.height],icon:icon.parentElement.dataset.summaryIcon,
     monochrome:getComputedStyle(icon).stroke===css.color&&parseFloat(getComputedStyle(icon).strokeWidth)===1.6,
     color:css.color,weight:css.fontWeight,state:link.dataset.state,
     plain:css.backgroundImage==='none'&&css.backgroundColor==='rgba(0, 0, 0, 0)'&&css.textDecorationLine==='none'};
   }));
   assert.ok(geometry.every((r,i)=>r.width>=44&&r.height>=24&&r.left>=0&&r.right<=width&&r.fits&&r.plain&&r.weight==='500'&&
    Math.abs(r.top-geometry[0].top)<1&&(!i||r.left>=geometry[i-1].right-.5)),JSON.stringify({width,geometry}));
   assert.ok(geometry.every(r=>Math.abs(r.width-geometry[0].width)<.5),'source targets share the row evenly');
   assert.ok(geometry.every(item=>item.monochrome));
   assert.deepEqual(geometry.map(item=>item.icon),['history','network','plug','refresh']);
   assert.deepEqual(geometry.map(item=>item.symbol),width<=350?[[0,0],[0,0],[0,0],[13,13]]:Array(4).fill([13,13]));
   const infoTarget=await infoToggle.boundingBox();
   assert.ok(infoTarget.x>=0&&infoTarget.width>=24&&infoTarget.height>=24&&
    infoTarget.x+infoTarget.width<=geometry[0].left&&Math.abs(infoTarget.y-geometry[0].top)<1);
   const heading=await page.locator('.system-heading').evaluate(el=>[...el.children].filter(node=>!node.hidden).map(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    const box=node.getBoundingClientRect(),content=range.getBoundingClientRect();
    return {...box.toJSON(),fits:content.left>=box.left-.5&&content.right<=box.right+.5};
   }));
   const strip=await page.locator('#systemBackupStrip').boundingBox();
   assert.ok(heading.every((r,i)=>r.left>=0&&r.right<=width&&r.bottom<=strip.y+.5&&r.fits&&
    Math.abs(r.top+r.height/2-heading[0].top-heading[0].height/2)<1&&
    (!i||r.height>=44&&r.width>=44&&r.left>=heading[i-1].right-.5)),JSON.stringify({width,heading,strip}));
   assert.ok(await page.locator('#systemBackupStrip').evaluate(el=>{
    const style=getComputedStyle(el);
    return style.borderRadius==='9999px'&&style.borderWidth==='1px'&&style.backgroundImage.startsWith('linear-gradient(');
   }));
   assert.match((await layout()).gradient,/linear-gradient.*320px/);
   assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   if(width<=720)assert.equal(await page.locator('#mobileNav').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   const storage=await stations.evaluateAll(links=>links.map(link=>{
    const box=link.getBoundingClientRect(),badge=link.querySelector('.system-storage-icon'),style=getComputedStyle(badge);
    const glyphs=[...badge.children].filter(glyph=>glyph.getClientRects().length).map(glyph=>glyph.dataset.summaryIcon);
    const bounds=badge.getBoundingClientRect();
    return {...box.toJSON(),glyphs,badge:[bounds.width,bounds.height,style.borderRadius],
     background:style.backgroundColor,opacity:getComputedStyle(badge.querySelector('svg')).opacity,weight:getComputedStyle(link).fontWeight,
     fits:link.scrollWidth<=link.clientWidth+1};
   }));
   assert.ok(storage.every((box,i)=>box.left>=strip.x-.5&&box.right<=strip.x+strip.width+.5&&box.height>=24&&box.width>=44&&box.fits&&
    Math.abs(box.top-storage[0].top)<1&&(!i||box.left>storage[i-1].right)),JSON.stringify({width,storage}));
   const states=await stationStates();
   const expected=states.map((state,i)=>{
    const glyphs=i===1?[state==='open'?'shield-alert':'shield']:[i===0?'database':'cloud'];
    return {glyphs,background:'rgba(0, 0, 0, 0)',opacity:state==='idle'?'0.6':'1',weight:state==='idle'?'400':'600'};
   });
   assert.deepEqual(storage.map(({glyphs,background,opacity,weight})=>({glyphs,background,opacity,weight})),expected);
   assert.deepEqual(storage.map(item=>item.badge),Array(3).fill([26,26,'0px']));
   const connectors=await page.locator('.system-storage-connector').evaluateAll(nodes=>nodes.map(node=>{
    const {width,height}=node.getBoundingClientRect(),style=getComputedStyle(node);
    return {width,height,color:style.backgroundColor,line:style.getPropertyValue('--line').trim()};
   }));
   assert.equal(connectors.length,2);
   assert.ok(connectors.every(connector=>connector.width>0&&connector.height===1));
   assert.deepEqual(connectors.map(connector=>[connector.color,connector.line]),Array(2).fill(['rgb(216, 223, 236)','#d8dfec']));
   assert.ok(await page.locator('#headDriveStorage [data-summary-icon=cloud] svg').evaluate(svg=>{
    const {x,y,width,height}=svg.querySelector('path').getBBox();
    const view=svg.viewBox.baseVal;
    return x>view.x+1&&y>view.y+1&&x+width<view.x+view.width-1&&y+height<view.y+view.height-1&&
     getComputedStyle(svg).overflow==='visible'&&getComputedStyle(svg.closest('.system-storage-icon')).overflow==='visible';
   }),'the cloud path and stroke fit inside the SVG');
   assert.equal(await page.locator('.system-source-status > :not(a,button)').count(),0);
   assert.equal(await page.locator('.system-source-status i,#systemBackupStrip i').count(),0);
   const [ink,muted]=await page.locator('#systemHeader,#systemAccountCount').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color));
   assert.ok(geometry.every(item=>item.color===(item.state==='default'?muted:ink)));
   const sourcesBelow=strip.y+strip.height<=geometry[0].top+.5;
   const sourcesBeside=width>720&&strip.x+strip.width<=infoTarget.x+.5;
   assert.ok(sourcesBelow||sourcesBeside,'storage and source targets do not overlap');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   // The separate, closed market dialog contains two local JSON file pickers and their consent controls.
   assert.equal(await page.locator('#systemHeader #deviceDisplay input[type=radio]').count(),3);
   assert.equal(await page.locator('#systemHeader :is(input,select,textarea,form):not(#deviceDisplay input)').count(),0);
   assert.deepEqual(await header.locator('input:not(#deviceDisplay input),select,textarea,form').evaluateAll(nodes=>nodes.map(node=>
    [node.closest('dialog')?.id,node.type,node.getClientRects().length])),
    ['checkbox','file','checkbox','file'].map(type=>['marketInfo',type,0]));
   const headerHTML=await header.innerHTML();
   for(const value of secrets)assert.ok(!headerHTML.includes(value));
   if(heights.has(width))assert.equal((await layout()).height,heights.get(width));
  };
  const checkFocus=async()=>{
   const actions=await page.locator('#systemHeader :is(button:enabled,a,input:checked):visible').all();
   await actions[1].focus();
   await page.keyboard.press('Shift+Tab');
   for(const action of actions){
    assert.ok(await action.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')&&getComputedStyle(el.matches('input')?el.nextElementSibling:el).outlineStyle!=='none'),
     'visible focus follows the four rows: '+await action.innerText());
    await page.keyboard.press('Tab');
   }
  };
  const checkSourceInfo=async(expected,width)=>{
   await infoToggle.focus();
   await infoToggle.press('Enter');
   await info.waitFor();
   assert.deepEqual(await info.locator('dt').allTextContents(),expected);
   if(width===320||width===1440)await axe();
   assert.equal(await info.locator('dd').count(),4);
   const bounds=await info.boundingBox();
   assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y>=0&&bounds.y+bounds.height<=850);
   await page.keyboard.press('Escape');
   await info.waitFor({state:'hidden'});
   assert.ok(await infoToggle.evaluate(button=>button===document.activeElement));
  };
  const checkWidths=async(expected,stage,storage,tone)=>{
   for(const width of widths){
    await page.setViewportSize({width,height:850});
    const layouts={};
    for(const tab of ['dashboard','history','positions','bookings','more']){
     await go(tab);
     layouts[tab]=await layout();
     if(tab==='positions'&&width<=430)await assertCompactHoldingsHeader(page);
     assert.match(layouts[tab].gradient,/gradient/);
     assert.equal(layouts[tab].top,layouts.dashboard.top,JSON.stringify({width,layouts,filled:await page.locator("#dashboardEntry").getAttribute("data-filled")}));
     await noFocusRing();
    }
    const {positions,bookings,more:system}=layouts;
    for(const key of ['height','top','bottom']){
     const aligned=key==='height'?system.height-48:system[key];
     if(key==='height'&&width<=430)assert.ok(positions.height<=aligned);
     else assert.equal(aligned,positions[key],JSON.stringify({width,stage,layouts}));
     assert.equal(aligned,bookings[key],JSON.stringify({width,stage,layouts}));
    }
    heights.set(width,system.height);
    assert.deepEqual(await badges.allTextContents(),expected);
    await checkSourceInfo(expected,width);
    if(width===320||width===1440)await axe();
    assert.deepEqual(await stationStates(),storage);
    assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),tone);
    for(const native of [true,false]){
     await setNativeInstall(native);
     const install=page.locator('#installButtonMobile');
     assert.equal(await install.isVisible(),!(native&&width>720));
     assert.equal(await page.locator('#sidebarInstallHint').isVisible(),native&&width>720);
     assert.equal(await install.getAttribute('aria-haspopup'),native?null:'dialog');
     await assertGeometry(width);
     await checkFocus();
     if(process.env.UI_MORE_SCREENSHOTS&&engine==='chromium')await header.screenshot({path:`${process.env.UI_MORE_SCREENSHOTS}/${stage}-${width}-${native?'install':'installed'}.png`});
     console.log(`${engine} · ${width} px · ${stage} · Installieren ${native?'nativ':'mit Hilfe'} · 4 Zeilen`);
    }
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
    console.log(`${engine} · ${width} px · ${stage} · ${system.height} px · Status und Darstellung · 5 Tabs`);
   }
  };
  await page.goto(base);await ready();
  assert.equal(await page.locator('#totalValue').isVisible(),false);
  await go('history');assert.equal(await page.locator('#historyEntry .main-header-title').innerText(),'Verlauf');
  await go('positions');assert.equal(await page.locator('#mobileContext .entry-title').innerText(),'0 Positionen');
  await go('bookings');assert.equal(await page.locator('.booking-scope').innerText(),'0 Buchungen');
  await more();
  for(const selector of ['#systemAccountCount','#systemBackupStrip','#systemSourceStatus']){
   assert.ok(await page.locator(selector).isHidden());
  }
  assert.equal(await page.locator('#systemBackupStrip').getAttribute('data-tone'),'neutral');
  assert.equal(await badge('marketSettings').getAttribute('data-state'),'partial');
  assert.match(await badge('blockchainSettings').getAttribute('aria-label'),/Solana-RPC \(öffentlich\)/);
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
  assert.doesNotMatch(await page.locator('#historyValueAmount').innerText(),/120,00/,'retired manual totals do not determine the history header');
  await go('positions');
  assert.equal(await page.locator('#mobileContext .summary-line strong').innerText(),'2 Positionen');
  const typography=el=>{const css=getComputedStyle(el);return [css.fontFamily,css.fontWeight];};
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
  await infoToggle.tap();
  await info.waitFor();
  await info.getByRole('button',{name:'Schließen',exact:true}).tap();
  await info.waitFor({state:'hidden'});
  await infoToggle.tap();
  await info.waitFor();
  await page.touchscreen.tap(2,2);
  await info.waitFor({state:'hidden'});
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
  await waitForBadge('headChains','Chains 2/3');
  await page.locator('#solanaRpcSetup > summary').click();
  await page.locator('#solanaRpc').fill('https://solana-rpc.publicnode.com/');
  await page.locator('#solanaRpc').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#solanaRpcTestStatus').textContent.startsWith('RPC-Adresse gespeichert.'));
  assert.equal(await page.locator('#headChains').innerText(),'Chains 2/3');
  assert.match(await badge('blockchainSettings').getAttribute('aria-label'),/Solana-RPC \(öffentlich\)/);
  await page.locator('#solanaRpc').fill(rpc);
  await page.locator('#solanaRpc').press('Tab');
  await page.waitForFunction(()=>document.querySelector('[data-summary-route=blockchainSettings]').getAttribute('aria-label').includes('Solana-RPC (eigener Zugang)'));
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
   window.FolioDriveBackup.getStatus=()=>({configured:true,vaultConfigured:true,connected:true,ready:status.connected!==false,...status});
   window.dispatchEvent(new Event('foliolab-drive-status'));
  },status);
  await showDrive({ready:false});
  assert.deepEqual(await stationStates(),['ok','open','idle']);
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
  const configured=['Kurse 4/4','Chains 2/3','Worker 2/2','30 Min.'];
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
  assert.equal(await page.locator('#installButtonMobile').getAttribute('aria-haspopup'),'dialog');
  await page.locator('#headLocalBackup').tap();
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
