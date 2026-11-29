// Exact computed font doubling; viewport compression is a separate test.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
import {seed,ready,nav} from '../docs/ui-copilot-2026-11-03/capture.mjs';
import {manageList} from './browser-management-mode.mjs';
const base=process.env.UI_BASE||'http://127.0.0.1:4173/';
const record=p=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('./src/atomic-storage.js');const db=await openPortfolioDB();try{return JSON.stringify(await readPortfolioRecord(db));}finally{db.close();}});
const results=[];mkdirSync('artifacts/gates/ui-textscale',{recursive:true});
for(const engine of (process.env.UI_ENGINES||'chromium').split(',')){
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});
 try{
  const p=await browser.newPage({serviceWorkers:'block'});await p.goto(base);await ready(p);await seed(p);await p.reload();await ready(p);const before=await record(p);
  for(const width of [320,768])for(const tab of ['positions','bookings','history','more']){
   await p.setViewportSize({width,height:900});await nav(p,tab);
   if(tab==='history'&&!await p.locator('#snapshotManager').evaluate(e=>e.open))await p.locator('[data-section="snapshotManager"]').click();
   const category={positions:'positions',bookings:'bookings',history:'references'}[tab];
   for(const mode of category?['normal','management']:['normal']){
    if(mode==='management')await manageList(p,category);
    const result=await p.evaluate(tab=>{
     const nodes=[...document.querySelectorAll('.heading-row *,'+'#'+tab+'Page *')];
     const fonts=nodes.map(e=>[e,e.style.fontSize,parseFloat(getComputedStyle(e).fontSize)]);
     for(const [e,,size] of fonts)e.style.fontSize=2*size+'px';
     const result={width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:nodes.filter(e=>e.getClientRects().length&&(e.getBoundingClientRect().right>innerWidth+1||e.scrollWidth>e.clientWidth+1)).slice(0,12).map(e=>({tag:e.tagName,id:e.id,className:e.className,right:e.getBoundingClientRect().right,client:e.clientWidth,scroll:e.scrollWidth,text:e.textContent.slice(0,70)}))};
     globalThis.__restoreFontScale=()=>{for(const [e,previous]of fonts)e.style.fontSize=previous;};return result;
    },tab);
    try{
     await p.screenshot({path:'artifacts/gates/ui-textscale/'+engine+'-'+width+'-'+tab+'-'+mode+'.png',fullPage:true});
     assert.ok(result.scroll<=width+1,engine+' '+tab+' '+mode+' 200% text: '+JSON.stringify(result));
     const detailTargets=await p.locator('#'+tab+'Page .detail-action-row:visible').evaluateAll(rows=>rows.flatMap(row=>{
      const summary=row.querySelector(':scope>details>summary'),edit=row.querySelector(':scope>.detail-edit');
      if(!summary||!edit)return [];
      const a=summary.getBoundingClientRect(),b=edit.getBoundingClientRect(),text=document.createRange();text.selectNodeContents(summary);
      return [{separate:a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top,textInside:[...text.getClientRects()].every(r=>r.left>=a.left-1&&r.right<=a.right+1),editInside:b.right<=row.getBoundingClientRect().right+1,usable:a.width>=44&&a.height>=44&&b.width>=44&&b.height>=44}];
     }));
     if(mode==='management'&&['positions','bookings'].includes(tab))assert.ok(detailTargets.length>0,'Enlarged management details and editors remain present');
     assert.ok(detailTargets.every(t=>t.separate&&t.textInside&&t.editInside&&t.usable),engine+' '+tab+' '+mode+' enlarged detail/edit targets and text remain separate: '+JSON.stringify(detailTargets));
     results.push({engine,width,tab,mode,result:'PASS'});
    }finally{await p.evaluate(()=>{globalThis.__restoreFontScale();delete globalThis.__restoreFontScale;});}
   }
   if(category){const done={positions:'#positionListHead [data-action=cancel-selection]',bookings:'#bookingListHead [data-booking-manage=cancel]',history:'#manageReferences'}[tab];await p.locator(done).click();}
  }
  // Every tab moves different summaries into the mobile header. Scale each
  // rendered header independently so a dashboard-only pass cannot hide a
  // history grid's min-content overflow (including the 390px boundary).
  for(const width of [320,390])for(const tab of ['dashboard','history','positions','bookings','more']){
   await p.setViewportSize({width,height:740});await nav(p,tab);
   await p.evaluate(()=>{
    const nodes=document.querySelectorAll('.mobile-header,.mobile-header *,#mobileNav,#mobileNav *');
    const fonts=Array.from(nodes,el=>[el,el.style.fontSize,parseFloat(getComputedStyle(el).fontSize)]);
    for(const [el,,size] of fonts)el.style.fontSize=2*size+'px';
    globalThis.__restoreHeaderFontScale=()=>{for(const [el,previous]of fonts)el.style.fontSize=previous;};
   });
   try{
    await p.waitForFunction(()=>parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)>=document.querySelector('#mobileNav').getBoundingClientRect().height);
    const mobileBars=await p.evaluate(()=>{
     const links=[...document.querySelectorAll('#mobileNav button')];
     const labelsFit=links.every(button=>{
      const bounds=button.getBoundingClientRect(),range=document.createRange();
      range.selectNodeContents(button.querySelector('span'));
      return bounds.width>=44 && bounds.height>=44 && [...range.getClientRects()].every(rect=>
       rect.left>=bounds.left-1 && rect.right<=bounds.right+1 && rect.top>=bounds.top-1 && rect.bottom<=bounds.bottom+1);
     });
     const header=document.querySelector('.mobile-header').getBoundingClientRect();
     const status=document.querySelector('#mobileHeader .mobile-status-actions').getBoundingClientRect();
     return {count:links.length,labelsFit,statusFits:status.right<=header.right+1 && status.bottom<=header.bottom+1,overflow:document.documentElement.scrollWidth>innerWidth+1};
    });
    await p.screenshot({path:'artifacts/gates/ui-textscale/'+engine+'-'+width+'-'+tab+'-mobile-header.png',fullPage:true});
    assert.deepEqual(mobileBars,{count:5,labelsFit:true,statusFits:true,overflow:false},engine+' '+width+' '+tab+' enlarged mobile header and navigation');
    results.push({engine,width,tab,mode:'mobile header and navigation',result:'PASS'});
   }finally{await p.evaluate(()=>{globalThis.__restoreHeaderFontScale();delete globalThis.__restoreHeaderFontScale;});}
  }
  assert.equal(await record(p),before,'text scaling/navigation/management preserve the exact persisted record');
  console.log(engine+': computed 200% text: lists at 320/768 and all five mobile headers at 320/390 PASS');
 }finally{await browser.close();}
}
writeFileSync('artifacts/gates/ui-textscale/report.json',JSON.stringify({scope:'Synthetic computed font-size doubling, not OS/physical hardware or browser zoom',results},null,2));
