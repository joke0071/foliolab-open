export async function selectCSVFormat(page,format){
 if(!await page.locator('#csvSource').count()){
  await page.locator('#closeDialog').click();
  await page.goto(new URL('?page=more#moreData',page.url()).href);
  const tools=page.locator('#dataImportTools');
  if(await tools.getAttribute('open')===null)await tools.locator('summary').click();
  await page.locator('#detailedCSVReview').click();
 }
 const advanced=page.locator('#csvFormatControls');
 if(await advanced.getAttribute('open')===null)await advanced.locator(':scope > summary').click();
 await page.locator('#csvSource').selectOption(format);
}
