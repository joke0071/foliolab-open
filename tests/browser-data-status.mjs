import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {blankModel,createPosition} from '../src/model.js';
import {captureOpenings} from '../src/transactions.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {fund,newIsin} from './w07-fixture.mjs';

const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 for(const width of [360,1280]){
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Europe/Vienna',offline:true,serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[],requests=[];
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   requests.push([url.pathname,req.resourceType()]);
   if(url.origin!==origin||url.pathname.startsWith('/api/')||req.method()!=='GET'){
    errors.push(url.pathname);return route.abort();
   }
   return route.fulfill({path:url.pathname==='/'?'index.html':url.pathname.slice(1)});
  });
  const p=await context.newPage();
  p.setDefaultTimeout(6000);
  p.on('pageerror',err=>errors.push(err.message));
  await p.clock.setFixedTime(new Date('2026-10-27T12:00Z'));
  const link=p.locator('#dataStatusLink'),status=p.locator('#dataStatus');
  const nav=page=>p.locator('[data-page='+page+']:visible').click();
  for(const filled of [false,true]){
   await p.goto(origin);await p.waitForLoadState('networkidle');await p.waitForSelector('.layout:not([inert])');
   await p.evaluate(()=>{
    // Chromium otherwise re-requests its tab icon on every pushState with the route cache disabled.
    document.querySelector('link[rel=icon]').href='data:,';
    window.writes=[];
    for(const [proto,keys] of [[Storage.prototype,['setItem','removeItem','clear']],[IDBObjectStore.prototype,['add','put','delete','clear']]]){
     for(const key of keys){
      const original=proto[key];
      proto[key]=function(...args){window.writes.push(key);return original.apply(this,args);};
     }
    }
   });
   for(const colorScheme of ['light','dark']){
    await p.emulateMedia({colorScheme});
    assert.equal(await link.count(),1);
    const logo=await p.locator('.mobile-brand:visible,.logo:visible').boundingBox(),box=await link.boundingBox();
    assert.ok(box.width>=44&&box.height>=44&&box.x>=logo.x+logo.width&&box.x+box.width<=width&&box.y<logo.y+logo.height);
    requests.length=0;
    if(colorScheme==='light')await link.press('Enter');else await link.click();
    assert.equal(new URL(p.url()).hash,'#moreAccounts');
    assert.equal(await p.locator(colorScheme==='light'?'#dataStatusTitle:focus-visible':'#dataStatusTitle:focus').count(),1);
    assert.ok(await status.isVisible());
    assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),colorScheme);
    assert.equal(await status.locator('a,button').count(),0);
    assert.equal(await status.locator('dl').isVisible(),filled);
    if(filled){
     assert.match(await status.innerText(),/Offline/);
     assert.match(await p.locator('#statusHoldings').innerText(),/01\.01\.2025/);
     assert.match(await p.locator('#statusQuotes').innerText(),/26\.10\.2026.*unbekannt.*1 ohne Kurs.*neuer als Bestandsnachweis.*Prüfung nötig/);
     assert.match(await p.locator('#statusWallets').innerText(),/Bitcoin · 25\.10\.2026.*Solana · Unbekannt/s);
     assert.match(await p.locator('#statusHistory').innerText(),/unbekannt/);
     if(colorScheme==='light')assert.match(await p.locator('#statusBackup').innerText(),/Zum Download erstellt am/);
     await p.evaluate(()=>{
      window.FolioDriveBackup.getStatus=()=>({configured:true,lastBackupFailed:true,offline:true,lastBackupAt:'2026-10-20T08:00:00Z',message:'PRIVATE'});
      window.dispatchEvent(new Event('foliolab-drive-status'));
     });
     assert.match(await p.locator('#statusBackup').innerText(),/fehlgeschlagen.*20\.10\.2026.*Zum Download erstellt/);
     assert.doesNotMatch(await status.evaluate(el=>el.outerHTML),/PRIVATE|Testfonds|A{15}|B{15}|XX000000|€|98765/);
     await p.keyboard.press('Tab');
     assert.equal(await p.locator('#moreDates>summary:focus-visible').count(),1);
    }else assert.match(await status.innerText(),/Noch keine lokalen Portfoliodaten/);
    assert.ok(await status.evaluate(el=>{
     const menu=document.querySelector('#mobileNav').getBoundingClientRect();
     return el.getBoundingClientRect().bottom<=(menu.height?menu.top:innerHeight)&&el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth;
    }));
    if(process.env.STATUS_SHOTS)await p.screenshot({path:process.env.STATUS_SHOTS+'/'+[width,colorScheme,filled].join('-')+'.png'});
    assert.deepEqual(requests,[]);
    assert.deepEqual(await p.evaluate(()=>window.writes),[]);
    await nav('dashboard');
   }
   if(filled)break;
   const {draft}=prepareHoldings(blankModel(),{date:'2025-01-01',rows:[fund,{...fund,name:'B',isin:newIsin}]});
   draft.settings.autoRefresh='off';
   Object.assign(draft.positions[0],{quoteSource:'PRIVATE',quoteAsOf:'2026-10-26',quoteQuality:'verified-listing'});
   Object.assign(draft.positions[1],{price:0,priceExact:'0',quoteSource:null});
   for(const chain of ['btc','sol']){
    const wallet={enabled:true,chain,address:chain==='btc'?'1'+'A'.repeat(32):'B'.repeat(32)};
    draft.positions.push(createPosition({name:'PRIVATE '+chain,kind:'crypto',providerId:draft.providers[0].id,wallet,
     quantity:98765,price:50,updatedAt:'2026-10-27T08:00Z',balanceObservedAt:chain==='btc'?'2026-10-25T09:00Z':null},draft));
   }
   captureOpenings(draft,{preserveExisting:true});
   await p.evaluate(async model=>{
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    localStorage.setItem('foliolab-open-last-backup-at','2026-10-19T10:00:00Z');
    const store=new PortfolioStorage();await store.initialize();await store.save(model);store.close();
   },draft);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium',browser.version(),width,'light/dark, empty/filled, focus, privacy, offline, zero status requests/writes');
  await context.close();
 }
}finally{await browser.close();}
