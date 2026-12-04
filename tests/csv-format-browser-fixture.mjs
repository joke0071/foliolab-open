export async function selectCSVFormat(page,format){
 const advanced=page.locator('#csvFormatControls');
 if(await advanced.getAttribute('open')===null)await advanced.locator(':scope > summary').click();
 await page.locator('#csvSource').selectOption(format);
}
