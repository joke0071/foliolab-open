import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {ready,seed} from '../docs/ui-copilot-2026-11-03/capture.mjs';

const base=process.env.UI_QUALITY_BASE||'http://127.0.0.1:4173/';
const targets={
 dashboard:['#overviewMode button:visible','#providerOverview .provider-row:visible'],
 history:['#chartPeriods button:enabled:visible','#historyCoverage>summary:visible'],
 positions:['#positionFilterPanel>summary:visible','#positionSearch:visible','#positionValueFilter:visible'],
 bookings:['#bookingSearch:visible','#bookingFilterType:visible'],
 more:['#systemAccountCount:visible','#sectionNav a:visible','[name=eodhdWorkerEndpoint]:visible','[name=eodhdWorkerAccessToken]:visible']
};

function focusAppearance(el){
 const indicator=el.matches('#mobileNav button')?el.querySelector('svg,img'):el;
 const css=getComputedStyle(indicator);
 const field=el.matches('input:not([type=button],[type=checkbox],[type=radio]),select,textarea');
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 canvas.width=canvas.height=1;
 const luminance=color=>{
  ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
  const channels=[...ctx.getImageData(0,0,1,1).data].slice(0,3).map(value=>{
   const srgb=value/255;return srgb<=.04045?srgb/12.92:((srgb+.055)/1.055)**2.4;
  });
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
 };
 const ring=luminance(css.outlineColor);
 const contrast=['--canvas','--surface','--tonal'].map(name=>{
  const surface=luminance(css.getPropertyValue(name).trim());
  return (Math.max(ring,surface)+.05)/(Math.min(ring,surface)+.05);
 });
 return {active:el===document.activeElement,visible:el.matches(':focus-visible'),
  style:css.outlineStyle,width:css.outlineWidth,offset:css.outlineOffset,radius:css.borderRadius,shadow:css.boxShadow,
  border:css.borderTopColor,background:css.backgroundColor,tag:el.localName,
  contrast:Math.min(...contrast),primary:css.getPropertyValue('--primary').trim(),field};
}

for(const engine of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try{
  const context=await browser.newContext({hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(base);await ready(page);await seed(page);
  let lowestContrast=Infinity;
  const tabRoundTrip=async control=>{
   const label=await control.evaluate(el=>[el.id,el.textContent.trim().slice(0,96),el.tabIndex]);
   await control.focus();
   assert.ok(await control.evaluate(el=>el===document.activeElement),JSON.stringify({label,step:'initial focus'}));
   await page.keyboard.press('Shift+Tab');
   assert.ok(await control.evaluate(el=>el!==document.activeElement),JSON.stringify({label,step:'Shift+Tab leaves control'}));
   await page.keyboard.press('Tab');
   const actual=await page.evaluate(()=>[document.activeElement?.id,document.activeElement?.textContent.trim().slice(0,96)]);
   assert.ok(await control.evaluate(el=>el===document.activeElement),JSON.stringify({label,step:'Tab returns to control',actual}));
  };
  const assertKeyboard=async(control,context,navigate=false)=>{
   const resting=await control.evaluate(focusAppearance);
   if(navigate)await tabRoundTrip(control);
   else{await page.keyboard.press('Tab');await control.focus();}
   const focused=await control.evaluate(focusAppearance);
   const message=JSON.stringify({context,focused});
   assert.ok(focused.active&&focused.visible&&focused.style==='solid'&&focused.width==='2px'&&focused.contrast>=3,message);
   lowestContrast=Math.min(lowestContrast,focused.contrast);
   assert.equal(focused.radius,resting.radius,message);
   if(focused.tag==='select')assert.ok(focused.shadow!=='none'||focused.background!==resting.background,message);
   else assert.notEqual(focused.shadow,'none',message);
   if(focused.field){
    assert.equal(focused.offset,'-2px',message);
    assert.equal(focused.border,'rgba(0, 0, 0, 0)',message);
    if(focused.shadow!=='none')assert.match(focused.shadow,/4px/,message);
   }
   return focused;
  };
  const assertPointer=async(control,method,context)=>{
   await control[method]({timeout:10000});
   assert.equal(await page.locator('html').getAttribute('data-focus-pointer'),'');
   const state=await control.evaluate(focusAppearance);
   assert.equal(state.style,'none',JSON.stringify({context,method,state}));
  };

  for(const width of [320,390,430,1024,1440]){
   await page.setViewportSize({width,height:900});
   const primary=new Set();
   for(const [tab,selectors] of Object.entries(targets)){
    await page.goto(new URL(`?page=${tab}${tab==='more'?'#optionalConnections':''}`,base).href);await ready(page);
    const nav=page.locator(`#mobileNav [data-page=${tab}]:visible,#sidebarNav [data-page=${tab}]:visible`);
    const summary=page.locator('#positionFilterPanel>summary:visible');
    if(tab==='positions'&&!await page.locator('#positionSearch').isVisible())await summary.click();
    const navFocus=await assertKeyboard(nav,{engine,width,tab,control:'Navigation'},true);
    primary.add(navFocus.primary);
    for(const selector of selectors){
     const control=page.locator(selector).first();
     await assertKeyboard(control,{engine,width,tab,control:selector});
     if(await control.evaluate(el=>el.matches('input')))await assertPointer(control,'click',{engine,width,tab,selector});
    }
    await assertKeyboard(nav,{engine,width,tab,control:'Navigation vor Tap'},true);
    await assertPointer(nav,'tap',{engine,width,tab});
    await assertKeyboard(nav,{engine,width,tab,control:'Navigation nach Tap'});
    console.log(`${engine} · ${width} px · ${tab} · Tab, Shift+Tab und Zeiger bestanden`);
   }
   assert.equal(primary.size,5,'each navigation target has its own accent');
  }
  await page.goto(new URL('?page=more#googleDriveBackupSetup',base).href);await ready(page);
  const retention=page.locator('#driveRetention:visible');
  await assertKeyboard(retention,{engine,control:'Anzahl der Drive-Backups'});
  await assertPointer(retention,'tap',{engine,control:'Anzahl der Drive-Backups'});
  if(engine==='chromium'){
   await page.emulateMedia({forcedColors:'active',reducedMotion:'no-preference'});
   await tabRoundTrip(page.locator('#sidebarNav [data-page=more]'));
   assert.ok(await page.locator('#sidebarNav [data-page=more]').evaluate(el=>getComputedStyle(el).outlineWidth==='2px'));
  }
  console.log(`${engine} · niedrigster gemessener Fokuskontrast ${lowestContrast.toFixed(2)}:1`);
  await context.close();
 }finally{await browser.close();}
}
