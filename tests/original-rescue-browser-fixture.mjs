import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ORIGINAL_RESCUE_FORMAT,readOriginalRescue} from '../src/original-rescue.js';

// Observe the committed record independently of both the app controller and
// the archive reader. The damaged raw string is never interpreted as JSON.
async function snapshot(page){
 return page.evaluate(async()=>{
  const {openPortfolioDB,readUnverifiedRecord}=await import(new URL('./src/atomic-storage.js',document.baseURI));
  const db=await openPortfolioDB();
  try{
   return {record:await readUnverifiedRecord(db),mode:localStorage.getItem('foliolab-open-storage-mode'),
    legacy:localStorage.getItem('foliolab-open-v1')};
  }finally{db.close();}
 });
}

export async function downloadOriginal(page,path){
 const password='synthetic-rescue-passphrase',before=await snapshot(page);
 const open=page.locator('#downloadRaw'),recover=page.locator('#recoverBackup'),dialog=page.locator('#rescueDialog');
 const downloads=[],observe=d=>downloads.push(d.suggestedFilename());
 page.on('download',observe);
 try{
  assert.ok(await recover.isDisabled());
  await open.click();
  await page.locator('#rescuePassword').fill(password);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(downloads,[]);
  assert.ok(await recover.isDisabled());
  assert.deepEqual(await snapshot(page),before);

  await open.click();
  assert.equal(await page.locator('#rescuePassword').inputValue(),'');
  await page.locator('#rescuePassword').fill(password);
  await page.locator('#rescueConfirm').fill(password);
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#rescueSubmit').click()]);
  assert.equal(download.suggestedFilename(),'foliolab-rettungsarchiv-damaged-idb.json');
  if(path)await download.saveAs(path);
  const text=await readFile(path??await download.path(),'utf8');
  assert.equal(JSON.parse(text).format,ORIGINAL_RESCUE_FORMAT);
  assert.ok(!text.includes(password)&&!text.includes(before.record.raw));
  await assert.rejects(readOriginalRescue(text,password+'-wrong'));
  const {source,original}=await readOriginalRescue(text,password);
  assert.equal(source,'damaged-idb');
  assert.deepEqual(original,before.record);
  assert.deepEqual(Buffer.from(original.raw,'utf16le'),Buffer.from(before.record.raw,'utf16le'));
  assert.ok(await recover.isDisabled());
  assert.deepEqual(await snapshot(page),before);
  await page.locator('#rescueSaved').click();
  assert.ok(await recover.isEnabled());
  assert.deepEqual(await snapshot(page),before);
  assert.equal(downloads.length,1);
  return original;
 }finally{page.off('download',observe);}
}
