import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
import {plainBackupBoundaryFixture} from './plain-backup-fixture.mjs';
import {LOCAL_BACKUP_FILE_BYTES} from '../src/backup-limits.js';
const base=process.env.RECOVERY_BASE||'http://127.0.0.1:4173/';
const fixture=plainBackupBoundaryFixture();
assert.ok(fixture.compactBytes<=LOCAL_BACKUP_FILE_BYTES&&fixture.prettyBytes>LOCAL_BACKUP_FILE_BYTES);
const hash=v=>createHash('sha256').update(v).digest('hex'),report={base,inputBytes:fixture.compactBytes,prettyBytes:fixture.prettyBytes,engines:[]};
mkdirSync('artifacts/gates/plain-backup-limits',{recursive:true});
for(const engine of (process.env.RECOVERY_ENGINES||'chromium').split(',')){
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox']:[]}),context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const ready=p=>p.waitForFunction(()=>document.getElementById('portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 const read=p=>p.evaluate(async()=>{const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');const db=await openPortfolioDB();try{const r=await readPortfolioRecord(db),digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(r.raw));return {revision:r.revision,hash:[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')};}finally{db.close();}});
 try{
  await page.goto(base);await ready(page);page.on('dialog',d=>d.accept());
  // This is an actual accepted file, not a forged record or bypass of reader limits.
  await page.locator('#backupFile').setInputFiles({name:'synthetic-legacy-revision.json',mimeType:'application/json',buffer:Buffer.from(fixture.compact)});
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('1 früherer Gesamtwert wurde übersprungen'));
  assert.match(await page.locator('#toast').innerText(),/Das Backup enthält keine Buchungen oder Anlagen für einen Verlauf/);
  const before=await read(page);await page.locator('#mobileNav [data-page="more"]').click();
  const download=page.waitForEvent('download');await page.locator('[data-section="moreData"]').click();await page.locator('#exportBackup').click();
  const bytes=readFileSync(await(await download).path());
  assert.deepEqual(await read(page),before,'export does not write canonical bytes/revision');
  assert.ok(bytes.length<=LOCAL_BACKUP_FILE_BYTES,'every advertised plain backup fits the unchanged reader');
  const exported=JSON.parse(bytes);
  for(const key of ['snapshots','checkpoints','stichtage'])assert.equal(Object.hasOwn(exported,key),false);
  assert.equal(exported.journalHistoryVersion,1);
  assert.deepEqual(exported.journalEntries,[]);
  const fresh=await browser.newContext({viewport:{width:390,height:844}}),restored=await fresh.newPage();
  try{
   await restored.goto(base);await ready(restored);restored.on('dialog',d=>d.accept());
   await restored.locator('#backupFile').setInputFiles({name:'synthetic-compact-export.json',mimeType:'application/json',buffer:bytes});
   await restored.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('Backup wiederhergestellt'));
   assert.deepEqual(await read(restored),before,'fresh UI restore retains full canonical data and revision');
  }finally{await fresh.close();}
  // The byte limit applies before legacy totals are parsed or discarded.
  await page.locator('#backupFile').setInputFiles({name:'synthetic-oversized-legacy.json',mimeType:'application/json',buffer:Buffer.from(fixture.pretty)});
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('max. 20 MB'));
  assert.deepEqual(await read(page),before,'rejected file does not create a revision');
  await page.reload();await ready(page);assert.deepEqual(await read(page),before);
  await page.locator('#mobileNav [data-page="history"]').click();
  assert.equal(await page.locator('#snapshotManager,#historyChart [data-chart-points]').count(),0);
  assert.deepEqual(errors,[]);
  report.engines.push({engine,status:'PASS',canonicalHash:before.hash,downloadBytes:bytes.length,downloadSha256:hash(bytes),
   checks:['compact legacy file accepted and one total reported','new backup omits retired totals','fresh restore is identical','20 MB checked before migration','rejected file leaves canonical record unchanged','legacy totals create no history']});
  console.log(engine+': PLAIN BACKUP legacy limit/one skipped total/portable fresh restore/oversize rejection/exact IDB PASS');
 }finally{writeFileSync('artifacts/gates/plain-backup-limits/'+engine+'.json',JSON.stringify(report,null,2));await context.close();await browser.close();}
}
