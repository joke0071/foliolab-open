import assert from 'node:assert/strict';

export async function activeMinimumBrowser(browser,base){
 const context=await browser.newContext({viewport:{width:360,height:800}});
 try{
  const p=await context.newPage();
  p.setDefaultTimeout(15000);
  await p.goto(new URL('?page=positions',base).href);
  await p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await p.locator('#addWizard').click();
  await p.locator('#wizardProvider').selectOption('__new__');
  await p.locator('#wizardProviderName').fill('Example Broker');
  await p.locator('#wizardAccountName').fill('Depot');
  await p.locator('#wizardManual').click();
  await p.locator('#wizardName').fill('Synthetic Fraction');
  await p.locator('#wizardSymbol').fill('SYNT');
  await p.locator('#wizardQuantity').fill('0.25');
  await p.locator('#wizardCurrentPrice').fill('2');
  await p.locator('#wizardNext').click();
  await p.locator('.wizard-success').filter({hasText:'Unter der Anzeigegrenze'}).waitFor();
  await p.locator('#wizardPortfolio').click();
  await p.reload();
  await p.locator('#mobileContext').filter({hasText:'0 Positionen'}).waitFor();
  await p.locator('#positionFilterPanel > summary').click();
  await p.locator('#positionArchiveFilter').selectOption('all');
  await p.locator('#mobileContext').filter({hasText:'1 Position'}).waitFor();
  assert.match(await p.locator('#positionList').innerText(),/Synthetic Fraction/);
 }finally{await context.close();}
}
