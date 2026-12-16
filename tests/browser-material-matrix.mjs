import {readFile} from 'node:fs/promises';
import {assertCompactHoldingsHeader} from './material-mobile-contract.mjs';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const luminance=color=>{
 assert.match(color,/^rgb\(/,'Controls need opaque colors');
 const linear=color.match(/\d+/g).map(n=>Number(n)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
 return linear[0]*0.2126+linear[1]*0.7152+linear[2]*0.0722;
};

async function checkSegment(track){
 const info=await track.evaluate(group=>{
  const active=group.querySelector('[aria-pressed=true],input:checked+span');
  const t=group.getBoundingClientRect(),r=active.getBoundingClientRect(),style=getComputedStyle(active);
  const border=parseFloat(style.borderTopWidth);
  return {top:r.top-t.top+border,bottom:t.bottom-r.bottom+border,
   radius:parseFloat(getComputedStyle(group).borderRadius)-parseFloat(style.borderRadius)+border,
   clip:style.backgroundClip,color:style.color,bg:style.backgroundColor};
 });
 assert.deepEqual([info.top,info.bottom,info.radius,info.clip],[4,4,4,'padding-box']);
 const a=luminance(info.color),b=luminance(info.bg);
 assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,JSON.stringify(info));
}

async function checkSettings(page,width,capture){
 const section=name=>page.locator('#sectionNav [data-section=more'+name+']').click();
 await section('Accounts');
 assert.equal(await page.locator('#deviceDisplay').count(),1);
 for(const name of ['Accounts','Privacy','Sources','Data']){
  await section(name);
  const radios=page.locator('#systemHeader #deviceDisplay input');
  assert.deepEqual(await radios.evaluateAll(nodes=>nodes.map(e=>e.getAttribute('aria-label'))),['System','Hell','Dunkel']);
  assert.ok(await radios.evaluateAll(nodes=>nodes.every(e=>e.offsetWidth>=48&&e.offsetHeight>=48&&e.closest('label').title===e.getAttribute('aria-label'))));
 }
 await section('Data');
 await checkSegment(page.locator('.theme-options'));
 await capture('display-'+width);
 const summary=page.locator('#dataImportTools>summary');
 await summary.click();
 assert.ok(await page.locator('#dataImportTools[open]').evaluate(panel=>{
  const previous=panel.previousElementSibling,next=panel.nextElementSibling;
  const rect=e=>e.getBoundingClientRect();
  const buttons=[...panel.querySelectorAll('.settings-actions .btn')];
  return rect(panel).top-rect(previous).bottom===8&&rect(next).top-rect(panel).bottom===8&&
   buttons.length===2&&rect(buttons[0]).top>=rect(panel.querySelector('summary')).bottom+4&&
   buttons.every(b=>rect(b).height>=48&&getComputedStyle(b).borderTopWidth==='4px');
 }));
 await page.locator('#dataImportTools').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
 await capture('import-open-'+width);
 await summary.click();
 await section('Sources');
 const trigger=page.locator('#catalogEntry>summary');
 assert.ok(await page.locator('#catalogSheet').isHidden());
 await capture('sources-'+width);
 await trigger.press('Enter');
 await page.locator('#catalogSheet[open]').waitFor();
 await capture('catalog-'+width);
 const links=page.locator('#securityCatalog .wizard-source-inline a[href]');
 assert.equal(await links.count(),3);
 assert.ok(await links.evaluateAll((nodes,width)=>{
  const boxes=nodes.map(n=>n.getBoundingClientRect()),last=boxes[2];
  const button=document.getElementById('wizardDirectoryImport').getBoundingClientRect();
  return (width>412||last.top>boxes[0].top)&&button.top>=last.bottom&&button.top-last.bottom<=1&&
   boxes.every((r,i)=>r.height>=48&&(!i||Math.abs((r.top===boxes[i-1].top?
    r.left-boxes[i-1].right:r.top-boxes[i-1].bottom)-6)<.1));
 },width),String(width));
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>document.activeElement===document.querySelector('#catalogEntry>summary'));
 await section('Accounts');
}

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const out=process.env.MATERIAL_SCREENSHOTS||(process.env.UI_QUALITY_SCREENSHOTS?'artifacts/gates/material':null);
for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  for(const colorScheme of ['dark','light']){
   const context=await browser.newContext({colorScheme,reducedMotion:'reduce',serviceWorkers:'block'});
   const page=await context.newPage();
   await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
   const ready=()=>page.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
   const stored=()=>page.evaluate(async()=>{
    const {openPortfolioDB,readUnverifiedRecord}=await import('/src/atomic-storage.js');
    const db=await openPortfolioDB();
    try{return await readUnverifiedRecord(db);}finally{db.close();}
   });
   const sizes=[[320,640],[360,800],[412,915],[768,1024],[1440,900],[1920,1080]];
   const capture=async id=>{
    if(out)await page.screenshot({path:out+'/'+engine+'-'+colorScheme+'-'+id+'.png',animations:'disabled'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),id);
   };
   const entry='**/src/app.js';
   let resume;
   const gate=new Promise(resolve=>{resume=resolve;});
   await page.route(entry,async route=>{await gate;await route.continue();},{times:1});
   const opening=page.goto(base);
   try{
    await page.locator('#appStartup').waitFor();
    for(const [width,height] of sizes){
     await page.setViewportSize({width,height});
     await capture('loading-'+width);
    }
   }finally{resume();await opening;}
   await ready();
   for(const state of ['empty','filled']){
    if(state==='filled'){
     await page.evaluate(async()=>{
      const {blankModel,createProvider,createAccount,createPosition}=await import('./src/model.js');
      const m=blankModel(),provider=createProvider({name:'Testbank'});
      m.providers.push(provider);
      const account=createAccount({name:'Depot Nord',providerId:provider.id},m);
      m.accounts.push(account);
      for(const [name,kind,quantity,price] of [['Global Index','etf',0,114],['Guthaben','cash',1,1500],['Bitcoin','crypto',0.06,70000]])
       m.positions.push(createPosition({name,kind,quantity,price,providerId:provider.id,accountId:account.id},m));
      const {executeTransaction}=await import('./src/transactions.js');
      const {PortfolioStorage}=await import('./src/browser-portfolio-storage.js');
      m.settings.autoRefresh=false;
      executeTransaction(m,{positionId:m.positions[0].id,date:'2025-01-03',type:'buy',quantity:24,unitPrice:108});
      const storage=new PortfolioStorage();
      await storage.initialize();
      try{await storage.save(m);}finally{storage.close();}
     });
     await page.goto(base);
     await ready();
     await page.locator('#allocationHead .summary-classes b').first().waitFor();
    }
    for(const [width,height] of sizes){
     await page.setViewportSize({width,height});
     const nav=page.locator(width<=720?'#mobileNav':'#sidebarNav');
     for(const tab of ['dashboard','history','positions','bookings','more']){
      await nav.locator('[data-page='+tab+']').click();
      await page.locator('#'+tab+'Page').waitFor();
      await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:0,behavior:'instant'});});
      const id=[state,width,tab].join('-');
      if(state==='empty')assert.equal(await page.locator('#toast').isVisible(),false,id+' inherited a previous notice');
      await capture(id);
      assert.equal(await page.locator('#deviceDisplay').isVisible(),tab==='more');
      if(state==='empty'){
       const card=page.locator(tab==='dashboard'?'#onboarding':'.page.active .portfolio-start-card:visible').first();
       const actions=card.locator('.btn:visible');
       assert.ok(await actions.count()>0,id);
       assert.ok(await actions.evaluateAll(nodes=>nodes.every(e=>{
        const r=e.getBoundingClientRect(),card=e.closest('.portfolio-start-card,#onboarding');
        const list=card.querySelector('ul'),nav=document.querySelector('#mobileNav');
        return r.height===56&&r.top>=card.querySelector('p').getBoundingClientRect().bottom-1&&
         (!list||r.bottom<=list.getBoundingClientRect().top+1)&&r.bottom<=(nav.offsetHeight?nav.getBoundingClientRect().top:innerHeight)&&
         getComputedStyle(e).borderRadius==='9999px';
       })),id);
      }
      if(tab==='dashboard'){
       await checkSegment(page.locator('#overviewMode'));
       if(width>=768){
        const status=page.locator('.sidebar-footer [data-header-status]');
        assert.deepEqual(await status.locator('.sidebar-status-label').allTextContents(),['Lokal','Drive']);
        assert.ok(await status.evaluateAll(nodes=>nodes.every(n=>{
         const r=n.getBoundingClientRect(),t=n.querySelector('.sidebar-status-label').getBoundingClientRect();
         return t.width>0&&r.left<=t.left&&t.right<=r.right&&r.height>=48;
        })));
       }
       const onboarding=page.locator('#onboarding');
       assert.ok(await onboarding.isVisible());
       const depotBox=await onboarding.boundingBox();
       await page.locator('[data-overview-mode=market]').click();
       assert.equal(await onboarding.isVisible(),state==='filled');
       await page.locator('#marketPanel .market-cell').first().waitFor();
       await checkSegment(page.locator('#overviewMode'));
       await capture(id+'-market');
       const bounds=await page.evaluate(()=>{
        const rect=id=>document.getElementById(id).getBoundingClientRect();
        const header=rect('mobileHeader'),card=document.querySelector('#dashboardPage .dashboard-overview').getBoundingClientRect(),market=rect('marketPanel');
        const workspace=document.querySelector('.workspace').getBoundingClientRect();
        return {head:header.width,body:card.width,offset:card.left+card.right-workspace.left-workspace.right,
         inside:market.width>0&&market.left>=header.left-1&&market.right<=header.right+1};
       });
       assert.ok(bounds.inside,JSON.stringify(bounds));
       if(width>=1440){
        assert.ok(Math.abs(depotBox.width-bounds.body)<=1,JSON.stringify({depotBox,bounds}));
        assert.ok(Math.abs(bounds.offset)<=2&&Math.abs(bounds.head-bounds.body)<=1,JSON.stringify(bounds));
        assert.ok(state==='empty'?Math.abs(bounds.body-1040)<=1:bounds.body>1040,JSON.stringify(bounds));
       }
       await page.locator('[data-overview-mode=depot]').click();
       assert.ok(await onboarding.isVisible());
       assert.equal(await page.locator('#dashboardActionsIntro').isVisible(),state==='empty');
      }
      if(tab==='more'&&state==='empty')await checkSettings(page,width,capture);
      if(tab==='history'&&state==='empty'){
       await page.evaluate(()=>{window.historyEntryDocument=true;});
       await page.getByRole('link',{name:'Zu den Buchungen'}).click();
       await page.locator('#bookingsPage.active').waitFor();
       assert.ok(await page.evaluate(()=>window.historyEntryDocument));
      }
      if(tab==='bookings'){
       const group=state==='filled'?'.booking-header-actions':'.booking-start-card .action-group';
       const actions=await page.locator(group+' button').evaluateAll(buttons=>buttons.map(button=>{
        const css=getComputedStyle(button);
        const label=[...button.querySelectorAll('.booking-short-label,.action-label')].find(el=>el.getClientRects().length);
        return {id:button.id,width:button.offsetWidth,height:button.offsetHeight,
         text:getComputedStyle(label).color,background:css.backgroundColor};
       }));
       assert.equal(actions.length,2);
       if(state==='empty'){
        assert.deepEqual(actions.map(a=>a.id),['openCSVImport','addBooking']);
        assert.ok(await page.locator(group).evaluate(el=>{
         const box=n=>n.getBoundingClientRect(),r=box(el);
         const bottom=document.querySelector('#mobileNav').offsetHeight?box(document.querySelector('#mobileNav')).top:innerHeight;
         return el.previousElementSibling.matches('p')&&el.nextElementSibling.matches('h3')&&
          r.top>=box(el.previousElementSibling).bottom&&r.bottom<=box(el.nextElementSibling).top&&
          r.top>=0&&r.bottom<=bottom;
        }),id+' entry actions above fold');
        const [red,,blue]=actions[1].background.match(/\d+/g).map(Number);
        assert.ok(red>blue,id+' warm secondary action');
       }
       for(const action of actions){
        assert.ok(action.width>=48&&action.height>=48,JSON.stringify({id,action}));
        const a=luminance(action.text),b=luminance(action.background);
        assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,JSON.stringify({id,action}));
       }
      }
      if(state==='filled'&&tab==='positions'&&width<=430)await assertCompactHoldingsHeader(page);
      assert.equal(await page.locator('.mobile-brand:visible,.sidebar .logo>span:visible').innerText(),'FolioLab.');
      assert.ok(await nav.locator('button.active').evaluate(b=>b.offsetWidth>=48&&b.offsetHeight>=48),id);
      if(width<=720){
       const small=await page.evaluate(()=>[...document.querySelectorAll('.workspace button,.workspace a[href],.workspace summary,.workspace select')]
        .filter(e=>e.getClientRects().length&&e.offsetHeight&&e.offsetWidth&&(e.offsetHeight<48||e.offsetWidth<48))
        .map(e=>[e.id||e.className||e.tagName,e.offsetWidth,e.offsetHeight]));
       assert.deepEqual(small,[],id+' touch');
      }
      if(state==='filled'&&[360,1440].includes(width)){
       const links=page.locator('#sectionNav a[data-section]:visible');
       const keys=await links.evaluateAll(nodes=>nodes.map(node=>node.dataset.section));
       for(const key of keys.slice(1)){
        const link=page.locator('#sectionNav a[data-section="'+key+'"]');
        await link.click();
        await page.locator('#sectionNav a[aria-current=page][data-section="'+key+'"]').waitFor();
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await capture('section-'+width+'-'+key);
       }
      }
     }
     if(state==='empty'){
      const before=await stored();
      await page.locator('#addAccount').click();
      await page.locator('#editDialog').waitFor();
      await capture('dialog-'+width);
      await page.locator('#providerName').fill('Beispielbank');
      await page.evaluate(()=>{
       const put=IDBObjectStore.prototype.put;
       IDBObjectStore.prototype.put=function(...args){
        if(this.name==='records'&&args[1]==='portfolio'){
         IDBObjectStore.prototype.put=put;
         throw new DOMException('Synthetic quota','QuotaExceededError');
        }
        return put.apply(this,args);
       };
      });
      await page.locator('#saveDialog').click();
      await page.locator('#dialogError:not(.hidden)').waitFor();
      await capture('error-'+width);
      page.once('dialog',dialog=>dialog.accept());
      await page.keyboard.press('Escape');
      await page.locator('#editDialog').waitFor({state:'hidden'});
      assert.deepEqual(await stored(),before,'failed save must leave the original record intact');
      // Each empty viewport starts independently of the preceding quota error.
      await page.reload();await ready();
      assert.deepEqual(await stored(),before,'reopening after quota failure must preserve the original record');
     }
    }
   }
   if(colorScheme==='light'){
    // The portable backup must not transfer a device's explicit override.
    const more=key=>page.locator('#sectionNav a[data-section=more'+key+']').click();
    const select=value=>page.locator('#deviceDisplay input[value='+value+']').click();
    await more('Data');await select('dark');
    const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#exportBackup').click()]);
    const contents=await readFile(await file.path());
    assert.doesNotMatch(contents.toString(),/foliolab-device-theme|deviceTheme/);
    await select('light');
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#backupFile').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:contents});
    await page.locator('#toast').getByText(/Backup wiederhergestellt/).waitFor();
    await page.locator('#restoreProgress').waitFor({state:'hidden'});
    await page.emulateMedia({colorScheme:'dark'});
    await page.reload();await ready();
    assert.ok(await page.locator('#deviceDisplay input[value=light]').isChecked());
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
   }
   await context.close();
  }
  console.log(engine,'material matrix PASS');
 }finally{await browser.close();}
}
