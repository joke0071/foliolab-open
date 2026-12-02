/** Open the same scanner through the wallet action available in this state. */
export async function openWalletEntry(page){
 const header=page.locator('#addWallet');
 if(await header.isVisible()){
  await header.click();
  return header;
 }
 await page.locator('#positionStartTitle').waitFor();
 const opener=page.locator('#addWizard');
 await opener.click();
 await page.locator('#wizardCategory').selectOption('crypto');
 await page.locator('#wizardScanWallet').click();
 await page.locator('#wizardDialog').waitFor({state:'hidden'});
 await page.locator('#editDialog').waitFor();
 return opener;
}
