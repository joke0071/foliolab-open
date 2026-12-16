import {openPositionFilters} from './browser-disclosures.mjs';
import {manageList} from './browser-management-mode.mjs';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {transferFixture} from './transfer-matching-fixture.mjs';
/** Display-only contract against delivered modules and real canonical IndexedDB. */
export async function localeDisplayBrowserContract({p,nav,record,scan,engine,scans=[]}){
 await p.evaluate(async m=>{
  const {createPosition}=await import('/src/model.js'),{executeTransaction}=await import('/src/transactions.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
  const cash=m.positions[0];
  // The USD trade exercises exact quantities and localized booking actions together.
  m.positions.push(createPosition({id:'locale-tiny',providerId:cash.providerId,accountId:cash.accountId,name:'SYNTHETIC winziger Bestand',kind:'etf',symbol:'TINY',currency:'USD',quantity:0,price:100},m));
  executeTransaction(m,{id:'locale-buy',type:'buy',date:'2024-02-29',positionId:'locale-tiny',quantity:'0.000000000000000001',unitPrice:100,fxRate:'0.9'});
  executeTransaction(m,{id:'locale-fraction',type:'withdraw',date:'2026-03-29',positionId:cash.id,quantity:'0.123456789012345678'});
  const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
 },transferFixture());
 await p.reload();await p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));const before=await record();
 assert.equal(JSON.parse(before.raw).positions.find(x=>x.id==='locale-tiny').quantityExact,'0.000000000000000001');
 mkdirSync('artifacts/gates/locale-display',{recursive:true});
 for(const width of [320,360,390,412,430,1440]){
  await p.setViewportSize({width,height:900});await nav('bookings');
  if(width<=720)await p.locator('#summaryMonth').selectOption('');
  await p.locator('#bookingSearch').fill('');
  const buy=p.locator('[data-booking-id="locale-buy"]'),fraction=p.locator('[data-booking-id="locale-fraction"]');
  assert.equal(await buy.locator('time').getAttribute('datetime'),'2024-02-29');assert.equal(await buy.locator('time').innerText(),'29.02.2024');assert.equal(await buy.locator('.quantity-display').innerText(),'+0,000000000000000001');
  assert.equal(await fraction.locator('time').innerText(),'29.03.2026');assert.equal(await fraction.locator('.quantity-display').innerText(),'-0,123456789012345678');
  const directDelete=buy.getByRole('button',{name:/Löschen · 29\.02\.2024/});
  assert.ok(await directDelete.isEnabled(),'the USD booking has an active delete action');
  assert.ok(await directDelete.evaluate(el=>el.getBoundingClientRect().height>=44),'delete has a 44px touch target');
  await manageList(p,'bookings');
  const details=buy.locator('.booking-meta'),summary=details.locator('summary');
  assert.equal(await details.evaluate(el=>el.open),false,'booking details start compact');
  assert.ok(await summary.evaluate(el=>el.getBoundingClientRect().height>=44),'booking details have a 44px touch target');
  assert.match(await summary.getAttribute('aria-label'),/29\.02\.2024/);
  await summary.press('Enter');assert.equal(await details.evaluate(el=>el.open),true);
  await scan('expanded booking details '+width);
  await summary.click();assert.equal(await details.evaluate(el=>el.open),false);
  const selected=buy.getByRole('checkbox',{name:/29\.02\.2024/});
  await selected.check();await p.locator('[data-booking-manage=remove]').press('Enter');
  const preview=p.getByRole('dialog',{name:'Buchung löschen'});
  await preview.waitFor();
  assert.ok(await preview.getByRole('button',{name:'Löschen',exact:true}).isEnabled());
  await scan('localized deletion preview '+width);
  await p.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
  await selected.uncheck();await scan('localized bookings '+width);
  await buy.scrollIntoViewIfNeeded();await p.screenshot({path:'artifacts/gates/locale-display/'+engine+'-bookings-'+width+'.png'});await manageList(p,'bookings');await buy.locator('.booking-meta>summary').click();
  for(const term of ['29.02.2024','2024-02-29']){await p.locator('#bookingSearch').fill(term);assert.equal(await p.locator('.booking-management-row').count(),1,'localized and original ISO dates remain searchable');}
  await p.locator('#bookingSearch').fill('');await fraction.locator('.booking-meta>summary').click();await fraction.locator('[data-action=booking-transfer]').click();
  const dialog=p.locator('#transferMatchingDialog');assert.match(await dialog.locator('[data-transfer=out] option:checked').innerText(),/29\.03\.2026.*0,123456789012345678/);await scan('localized transfer '+width);await p.keyboard.press('Escape');
  await p.locator('#bookingListHead [data-booking-manage=cancel]').click();
  await nav('positions');await openPositionFilters(p);await p.locator('#positionSearch').fill('SYNTHETIC winziger Bestand');
  await manageList(p,'positions');const detail=p.locator('.position-entry .holding-expand');await detail.locator('summary').click();
  const fact=detail.locator('.holding-facts>div').filter({has:p.locator('dt', {hasText:/^Bestand$/})});assert.equal(await fact.locator('dd').innerText(),'0,000000000000000001');await scan('localized tiny position '+width);await detail.scrollIntoViewIfNeeded();await p.screenshot({path:'artifacts/gates/locale-display/'+engine+'-positions-'+width+'.png'});
  await detail.locator('summary').click();await p.locator('#positionSearch').fill('');
  // The native provider details use the same delivered formatters; reading the
  // generated timeline does not need an external market-history request.
  const timeline=await p.evaluate(async()=>{const {positionDetailMarkup}=await import('/src/position-detail-ui.js'),{escapeHTML,money,quant,valueEUR}=await import('/src/model.js'),{PortfolioStorage}=await import('/src/browser-portfolio-storage.js');const s=new PortfolioStorage(),m=await s.initialize();s.close();const host=document.createElement('div');host.innerHTML=positionDetailMarkup(m.positions.find(x=>x.id==='locale-tiny'),m,{esc:escapeHTML,money,quant,valueEUR});const summary=host.querySelector('.position-booking-history>summary');return {summary:summary.textContent,text:host.querySelector('.position-booking-history').textContent};});
  assert.match(timeline.summary,/Gebuchte Vorgänge \(1\)/);assert.match(timeline.text,/29\.02\.2024/);assert.match(timeline.text,/0,000000000000000001/);
  assert.deepEqual(await record(),before,'display/search/previews preserve exact IndexedDB record');scans.push({page:'locale-display',width,height:900});
 }
 console.log(engine+': de-AT dates/exact decimal quantities/tiny nonzero holdings,6 widths/Axe/transfer/ISO search/unchanged canonical record PASS');
}
