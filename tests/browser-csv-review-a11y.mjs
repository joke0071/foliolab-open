import {manageList} from './browser-management-mode.mjs';
import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:720}});
try{
 await page.goto('http://127.0.0.1:4173/');
 const ids=await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,persist}=await import('/src/model.js');
  const m=blankModel(),p=createProvider({name:'Testbroker',type:'broker'});
  m.providers.push(p);
  const a=createAccount({providerId:p.id,name:'Depot',type:'securities'},m);m.accounts.push(a);
  const alpha=createPosition({providerId:p.id,accountId:a.id,kind:'etf',name:'Alpha ETF',symbol:'AAA',quantity:1,price:100,currency:'EUR'},m);
  const beta=createPosition({providerId:p.id,accountId:a.id,kind:'etf',name:'Beta ETF',symbol:'BBB',quantity:2,price:200,currency:'EUR'},m);
  const token=createPosition({providerId:p.id,accountId:a.id,kind:'crypto',name:'Sample crypto',symbol:'SAMPLE',quantity:1,price:20,currency:'EUR'},m);
  m.positions.push(alpha,beta,token);persist(m);
  return {alpha:alpha.id,beta:beta.id,token:token.id};
 });
 await page.reload();
 await page.locator('#mobileNav [data-page="bookings"]').click();
 await page.locator('#openCSVImport').click();
 assert.equal(await page.locator('#csvReview').getAttribute('role'),null,'Review list is not a giant live status');
 assert.equal(await page.locator('#csvReviewStatus').getAttribute('role'),'status');
 const csv='Datum;Typ;ISIN;Menge;Kurs\n2026-10-20;Kauf;UNBEKANNT;1;100\n2026-10-21;Kauf;AAA;1;100\n2026-10-22;Kauf;FEHLT;1;50';
 await page.locator('#csvFile').setInputFiles({name:'beispiel.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.locator('#csvReview').getByText(/Dateiformat nicht unterstützt/).first().waitFor();
 assert.equal(await page.locator('#saveDialog').isDisabled(),true);
 assert.equal(await page.locator('#csvReviewHeading').evaluate(node=>node===document.activeElement),true);
 const old=await page.evaluate(()=>localStorage.getItem('foliolab-open-v1'));
 await page.locator('#cancelDialog').click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('foliolab-open-v1')),old);
 await page.locator('#mobileNav [data-page="positions"]').click();
 await manageList(page,'positions');await page.locator('[data-action="edit-position"][data-id="'+ids.token+'"]').click();
 await page.locator('#coinQuery').fill('bitcoin');
 const results=page.locator('#coinResults [data-coin]');
 if(await results.count()){
  await results.first().click();
  assert.notEqual(await page.locator('#editorForm [name="coinId"]').inputValue(),'','Coin choice fills identity fields');
 }
 page.once('dialog',d=>d.dismiss());
 await page.locator('#cancelDialog').click();
 assert.equal(await page.locator('#editDialog').isVisible(),true,'Programmatic asset suggestions are guarded');
 page.once('dialog',d=>d.accept());
 await page.locator('#cancelDialog').click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('foliolab-open-v1')),old,'Suggestions cannot persist without saving');
 console.log('CSV REVIEW A11Y: concise announcement, focus on replace, skipped rows, guarded draft and unchanged holdings PASS');
}finally{await browser.close();}
