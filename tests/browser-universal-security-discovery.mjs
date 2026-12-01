import {legacyPage} from './legacy-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await legacyPage(browser,{viewport:{width:390,height:850}});
try{
 await page.goto('http://127.0.0.1:4173/');
 await page.evaluate(async()=>{
  const {blankModel,createProvider,createAccount,createPosition,snapshot,persist}=await import('/src/model.js');
  const m=blankModel(),p=createProvider({name:'Random community broker'});m.providers.push(p);
  const a=createAccount({name:'Investment account',providerId:p.id,type:'securities'},m);m.accounts.push(a);
  m.settings.autoRefresh=false;m.settings.alphaVantageKey='test-key';
  m.positions.push(createPosition({id:'etf-new',kind:'etf',symbol:'GLBL',name:'Global Dividend ETF',
    quantity:'123.456789',price:99,currency:'EUR',tradingViewSymbol:'XETR:GLBL',quoteSource:'Historic backup',quoteAsOf:'2026-10-20',
    providerId:p.id,accountId:a.id},m));
  m.positions.push(createPosition({id:'etf-other',kind:'etf',symbol:'QQQ',name:'Other ETF',
    isin:'US0000000001',quantity:1,price:200,currency:'USD',providerId:p.id,accountId:a.id},m));
  m.priceHistories['etf-other']={currency:'USD',source:'CSV (selbst geprüft)',
   points:[{date:'2026-10-19',total:198},{date:'2026-10-20',total:200}]};
  snapshot(m,'2026-10-21','Reference total',{manualTotalEUR:'9999'});
  persist(m);
 });
 await page.route('https://www.alphavantage.co/query**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({bestMatches:[
 {'1. symbol':'GLBL.DEX','2. name':'Global Dividend ETF UCITS','3. type':'ETF','4. region':'XETRA','8. currency':'EUR'},
 {'1. symbol':'GLBL.DEX','2. name':'Global Dividend ETF UCITS','3. type':'ETF','4. region':'XETRA','8. currency':'GBP'}]})}));
 await page.reload();
 await page.locator('#mobileNav [data-page="positions"]').click();
 const review=page.locator('#resolveListings');
 await review.waitFor({state:'visible'});
 assert.match(await review.innerText(),/Positionen ansehen \(2\)/);
 await review.click();
 assert.equal(await page.locator('#editDialog').isVisible(),false,'Review opens overview instead of an arbitrary editor');
 await page.locator('#listingReviewPanel [data-action="edit-position"][data-id="etf-new"]').click();
 await page.locator('#securityGroup > summary').click();
 await page.locator('#securityQuery').fill('GLBL');
 await page.locator('#securitySearch').click();
 await page.locator('#securityResults [data-security]').first().waitFor();
 const choices=page.locator('#securityResults [data-security]');
 assert.equal(await choices.count(),2);
 const gbpChoice=page.locator('#securityResults [data-security]').filter({hasText:'GBP'});
 assert.equal(await gbpChoice.isDisabled(),true,'GBP listing cannot silently alter EUR quoted holdings');
 assert.match(await choices.first().innerText(),/XETR/);
 page.once('dialog',dialog=>{assert.match(dialog.message(),/ISIN/);return dialog.accept();});
 await choices.first().click();
 assert.equal(await page.locator('#editorForm [name="symbol"]').inputValue(),'GLBL');
 assert.equal(await page.locator('#editorForm [name="isin"]').inputValue(),'');
 await page.locator('#editorForm [name="isin"]').fill('IE00A1234567');
 assert.equal(await page.locator('#editorForm [name="eodhdSymbol"]').inputValue(),'GLBL.XETRA');
 assert.equal(await page.locator('#editorForm [name="tradingViewSymbol"]').count(),0,'deprecated TradingView editor field is absent');
 await page.locator('#saveDialog').click();await page.waitForFunction(()=>!document.getElementById('saveDialog').disabled);
 const m=await page.evaluate(()=>JSON.parse(localStorage.getItem('foliolab-open-v1')));
 assert.equal(m.positions.find(p=>p.id==='etf-new').quantityExact,'123.456789');
 assert.equal(m.positions.find(p=>p.id==='etf-new').tradingViewSymbol,'XETR:GLBL','hidden legacy symbol survives normal editor save and listing confirmation');
 assert.equal(m.positions.find(p=>p.id==='etf-new').priceExact,'99');
 assert.equal(m.positions.find(p=>p.id==='etf-new').isin,'IE00A1234567');
 assert.equal(m.positions.find(p=>p.id==='etf-new').quoteSource,null);
 assert.match(m.positions.find(p=>p.id==='etf-new').priceStatus,/Kurs prüfen/);
 assert.deepEqual(m.snapshots,[],'the obsolete aggregate is removed during migration');
 assert.deepEqual(m.priceHistories['etf-other'].points,[{date:'2026-10-19',total:198},{date:'2026-10-20',total:200}]);
 assert.match(await page.locator('#listingReviewIntro').innerText(),/1 Wertpapierposition mit fehlenden Angaben/);
 assert.match(await review.innerText(),/Übersicht schließen|Positionen ansehen \(1\)/);
 for(const width of [320,360,390,430,768,1024,1440]){
  await page.setViewportSize({width,height:850});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=1,'Horizontal overflow at '+width);
 }
 console.log('UNIVERSAL SECURITY LOOKUP: arbitrary ETF, ISIN + venue selection, currency safety, dated price evidence and 7 responsive widths PASS');
}finally{await browser.close();}
