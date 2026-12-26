import assert from 'node:assert/strict';

export async function openCSVFromBookings(page){
 const open=page.locator('#openCSVImport');
 if(!await open.isVisible())await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 await open.click();
}

export async function undoFromBookings(page){
 const undo=page.locator('#undoBookingAction');
 if(!await undo.isVisible())await page.locator('#mobileNav [data-page=bookings]:visible,#sidebarNav [data-page=bookings]:visible').click();
 await undo.click();
}

export async function selectCSVFormat(page,format){
 if(!await page.locator('#csvSource').count()){
  await page.locator('#closeDialog').click();
  await page.locator('#mobileNav [data-page=more]:visible,#sidebarNav [data-page=more]:visible').click();
  await page.locator('#sectionNav [data-section=moreData]').click();
  const tools=page.locator('#dataImportTools');
  if(await tools.getAttribute('open')===null)await tools.locator('summary').click();
  await page.locator('#detailedCSVReview').click();
 }
 const advanced=page.locator('#csvFormatControls');
 if(await advanced.getAttribute('open')===null)await advanced.locator(':scope > summary').click();
 await page.locator('#csvSource').selectOption(format);
}

export async function reconcileOriginals(page,files){
 await selectCSVFormat(page,'preview');
 await page.locator('#csvFile').setInputFiles(files);
 const action=page.locator('#csvReconcile'),host=page.locator('#sharedImportHost:visible');
 await action.or(host).waitFor();
 if(await action.isVisible())await action.click();
 await host.waitFor();
}

export async function dismissDuplicateDepotReview(page){
 await page.locator('#csvDepotReview #depotPreview > summary').waitFor();
 assert.match(await page.locator('#csvAnalysisStatus').innerText(),/Alles bereits importiert · 0 Änderungen/);
 assert.match(await page.locator('[data-csv-summary]').innerText(),/0 Buchungen neu/);
 assert.ok(await page.locator('#saveDialog').isHidden()&&await page.locator('#saveDialog').isDisabled());
 await page.keyboard.press('Escape');
 await page.locator('#editDialog').waitFor({state:'hidden'});
}
