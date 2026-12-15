import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

/** Real keyboard navigation; no app functions or storage paths are replaced. */
export async function navigationFocusBrowserContract({p,nav,record,engine}){
 const before=await record(),checks=[];
 for(const width of [320,390,768,1440]){
  await p.setViewportSize({width,height:800});await nav('dashboard');
  const menu=p.locator(await p.locator('#mobileNav').isVisible()?'#mobileNav':'#sidebarNav');
  const link=p.locator('#dashboardPage [data-go="history"]');
  await link.focus();await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'pageTitle','page-local navigation must focus its new heading');
  assert.equal(await p.locator('#pageTitle').innerText(),'Verlauf');
  assert.equal(await p.locator('#pageTitle').evaluate(e=>e.getBoundingClientRect().width>0),true);
  assert.equal(await p.locator('#pageTitle').getAttribute('tabindex'),'-1','heading is programmatically focusable without a new tab stop');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(()=>{const e=document.activeElement;return Boolean(e&&e.checkVisibility()&&e.closest('.page')?.id!=='dashboardPage');}),true,'next Tab reaches a visible control outside the previous page');
  const target=menu.locator('[data-page="bookings"]');await target.focus();await p.keyboard.press('Enter');
  assert.equal(await target.evaluate(e=>e===document.activeElement),true,'persistent navigation retains keyboard focus');
  assert.equal(await target.getAttribute('aria-current'),'page');
  const mobileMore=width<720;
  if(mobileMore){
   const more=menu.locator('[data-page="more"]');
   await p.keyboard.press('Tab');
   assert.equal(await more.evaluate(e=>e===document.activeElement),true,'Mehr follows Buchungen in the mobile navigation');
   await p.keyboard.press('Enter');
   assert.equal(await more.getAttribute('aria-current'),'page');
   const firstControl=p.locator('#sectionNav [data-section=moreAccounts]');
   await p.keyboard.press('Tab');
   assert.equal(await firstControl.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),true,'Tab from the final mobile navigation button reaches a visible keyboard focus in Mehr');
   await p.keyboard.press('Shift+Tab');
   assert.equal(await more.evaluate(e=>e===document.activeElement),true,'Shift+Tab from the first control returns to Mehr');
   await p.locator('#systemHeader :is(button:enabled,a):visible').first().focus();
   const actions=p.locator('#systemHeader :is(button:enabled,a):visible');
   assert.ok(await actions.count()>0,'Mehr exposes its status actions on mobile');
   for(const action of await actions.all()){
    assert.equal(await action.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),true,'Tab follows the visible order of the status actions');
    await p.keyboard.press('Tab');
   }
   assert.equal(await menu.locator('[data-page=dashboard]').evaluate(e=>e===document.activeElement),true,'Status actions precede the primary navigation');
   const account=p.locator('#addAccount'),provider=p.locator('#addProvider');
   await p.locator('#sectionNav a').last().focus();await p.keyboard.press('Tab');
   // The account commands now follow the existing providers, in visual order.
   const controls=p.locator('#providerSettings :is(summary,button:enabled):visible');
   assert.ok(await controls.count()>0);
   for(const control of await controls.all()){
    assert.ok(await control.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),'Tab visits each visible provider control');
    await p.keyboard.press('Tab');
   }
   assert.equal(await account.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),true,'Tab reaches the primary account action after the provider list');
   await p.keyboard.press('Tab');
   assert.equal(await provider.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),true,'Tab reaches the secondary provider action for this populated portfolio');
   await p.keyboard.press('Shift+Tab');
   assert.equal(await account.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),true,'Shift+Tab from the provider action returns to the account action');
   await p.locator('#sectionNav [data-section=moreData]').press('Enter');
   await p.locator('#sectionNav a').last().focus();await p.keyboard.press('Tab');
   const selected=p.locator('#deviceDisplay input:checked');
   assert.ok(await selected.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')&&
    getComputedStyle(e.nextElementSibling).outlineStyle==='solid'),'Tab reaches the selected theme with a visible ring');
   await p.keyboard.press('Tab');
   const fullscreen=p.locator('#toggleFullscreen');
   if(await fullscreen.isVisible()){
    assert.ok(await fullscreen.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')),'Fullscreen follows the theme when supported');
    await p.keyboard.press('Tab');
   }
   assert.ok(await p.locator('#exportBackup').evaluate(e=>e===document.activeElement),'Backup follows display controls');
  }
  assert.deepEqual(await record(),before,'navigation does not change canonical data or revision');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
  checks.push({width,pageActionFocus:'pageTitle',nextTabVisibleOutsidePreviousPage:true,navigationFocusRetained:true,...(mobileMore?{mobileMoreTabAndReverse:true}:{}),canonicalBytesAndRevisionUnchanged:true});
 }
 await nav('dashboard');
 const out='artifacts/gates/navigation-focus';await mkdir(out,{recursive:true});
 await writeFile(`${out}/${engine}.json`,JSON.stringify({engine,result:'PASS',checks,limits:['Automated browser keyboard test, not native TalkBack or physical Android']},null,2));
}
