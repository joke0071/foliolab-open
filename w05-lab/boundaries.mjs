// Run one case per process. All files and the vault live only in memory.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {plainBackupBoundaryFixture} from '../tests/plain-backup-fixture.mjs';
import {dbMock} from '../tests/backup-vault-db-fixture.mjs';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {assertLocalBackupFileSize,assertDriveBackupTextSize,LOCAL_BACKUP_FILE_BYTES as LOCAL,
  DRIVE_BACKUP_FILE_CHARS as DRIVE,PASSWORD_BACKUP_CIPHER_BYTES as CIPHER,
  LEGACY_BACKUP_DATA_CHARS as V1} from '../src/backup-limits.js';
import {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup} from '../src/backup-vault.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {createCompleteBackup,unpackCompleteBackup} from '../src/complete-backup.js';
import {safeImport} from '../src/model.js';
import {readDrive,readLocal,readV2Payload} from './iterative.mjs';

const kind=process.argv[2], pw='synthetic-w05-only', start=performance.now();
const report={kind};
const bytes=s=>Buffer.byteLength(s,'utf8');
const ms=t=>+(performance.now()-t).toFixed(1);
// Same synthetic bytes, fresh Node processes. Separate the local outer read
// from fixture creation, decryption, comparisons and the regex probe.
if (kind==='outer') {
  const file=new File([readFileSync(0)],'synthetic.json');
  const t=performance.now();
  if (process.argv[3]==='lab') await readLocal(file);
  else { assertLocalBackupFileSize(file.size); JSON.parse(await file.text()); }
  console.log(JSON.stringify({ms:ms(t),peakKiB:process.resourceUsage().maxRSS}));
  process.exit(0);
}
async function timed(label,fn) {
  const t=performance.now();
  const result=await fn();
  report[label+'Ms']=ms(t);
  return result;
}
function probe(label,s) {
  const t=performance.now();
  try {
    assert.deepEqual(parseUnambiguousJSON(s,()=>Error('ambiguous')),JSON.parse(s));
    report[label]='OK, overflow not reproduced';
  } catch (e) {
    if (!(e instanceof RangeError) || !e.stack.includes('RegExpStringIterator.next')) throw e;
    report[label]=e.name+': '+e.message+' at RegExpStringIterator.next';
  }
  report[label+'Ms']=ms(t);
}
const note=m=>m.snapshots[0].revisions[0].note;
async function compare(s, model, drive=false, plain=null) {
  const f=new File([s],'synthetic.json');
  report.fileBytes=f.size;
  report.chars=s.length;
  const native=async()=>{
    if (drive) { assertDriveBackupTextSize(s); return JSON.parse(s); }
    assertLocalBackupFileSize(f.size);
    return JSON.parse(await f.text());
  };
  const expected=await timed('nativeOuter',native);
  const got=await timed('labOuter',()=>drive ? readDrive(s) : readLocal(f));
  assert.deepEqual(got,expected);
  if (kind==='v2' || kind==='v3' || kind==='v2-local') {
    for (const mode of ['native','lab']) {
      const child=spawnSync(process.execPath,[process.argv[1],'outer',mode],{input:s,encoding:'utf8'});
      assert.equal(child.status,0,child.stderr);
      report[mode+'OuterIsolated']=JSON.parse(child.stdout);
    }
  }
  let a=expected, b=got;
  if (plain!==null) {
    report.clearBytes=bytes(plain);
    report.clearChars=plain.length;
    report.cipherBytes=Buffer.from(got.data,'base64').length;
    let decrypted;
    a=await timed('nativeDecryptAndParse',async()=>{
      decrypted=await decryptPasswordBackup(expected,pw);
      return JSON.parse(decrypted);
    });
    assert.ok(decrypted===plain);
    b=await timed('labDecryptAndParse',()=>readV2Payload(got,pw));
    assert.deepEqual(b,a);
    if (kind==='v2') probe('oldStrictClear',decrypted);
    a=unpackCompleteBackup(a).data;
    b=unpackCompleteBackup(b).data;
  }
  const saved=safeImport(a), checked=safeImport(b);
  assert.equal(checked.version,3);
  assert.deepEqual(checked,saved);
  assert.ok(note(checked)===note(model));
  report.noteChars=note(checked).length;
  if (kind==='v2' || kind==='v3') probe('oldStrictOuter',s);
}

if (kind==='late') {
  const tail=String.raw`","accountId":"B","acc\u006funtId":"A"}`;
  const head='{"pad":"';
  const s=head+'x'.repeat(LOCAL-head.length-tail.length)+tail;
  assert.equal(bytes(s),LOCAL);
  assert.equal(JSON.parse(s).accountId,'A');
  await assert.rejects(readLocal(new Blob([s])),/Duplicate JSON member/);
  await assert.rejects(readLocal(new Blob([s.slice(0,-tail.length)+'",]'])),SyntaxError);
  const hugeKey='k'.repeat(9000000);
  await assert.rejects(readLocal(new Blob(['{"'+hugeKey+'":1,"'+hugeKey+'":2}'])),/Duplicate JSON member/);
  report.rejected=['20 MB late duplicate','late syntax error','two 9 MB keys'];
} else if (kind==='v1') {
  // Standalone legacy module only. No new v1 restore path in the application.
  const text=JSON.stringify('x'.repeat(3*(V1/4)-16-2));
  const box=await readLocal(new Blob([await encryptBackup(text,pw)]));
  assert.equal(box.data.length,V1);
  assert.ok(await decryptBackup(box,pw)===text);
  await assert.rejects(decryptBackup({...box,data:box.data+'A'},pw),/zu groß/);
  report.base64Chars=box.data.length;
} else {
  const {compact,model}=plainBackupBoundaryFixture();
  const revision=model.snapshots[0].revisions[0];
  if (kind==='v3') {
    assert.equal(bytes(compact),19999828);
    await compare(compact,model);
  } else if (kind==='v3-local') {
    revision.note='';
    const n=LOCAL-bytes(JSON.stringify(model));
    revision.note='😀'.repeat(Math.floor(n/4))+'x'.repeat(n%4);
    const s=JSON.stringify(model);
    assert.equal(bytes(s),LOCAL);
    await compare(s,model);
    await assert.rejects(readLocal(new Blob([s+' '])),/20 MB/);
  } else {
    assert.ok(['v2','v2-drive','v2-local','v2-cipher'].includes(kind));
    const db=dbMock();
    globalThis.indexedDB=db.indexedDB;
    await configureBackupPassword(pw,pw);
    const box=JSON.parse(await encryptWithBackupPassword('{}'));
    box.data='';
    const overhead=bytes(JSON.stringify(box));
    assert.equal(overhead,288);
    const drive=kind==='v2-drive';
    const target=drive ? DRIVE : LOCAL;
    const cipher=kind==='v2-cipher' ? CIPHER : 3*Math.floor((target-overhead)/4);
    revision.note='';
    const payload=createCompleteBackup(model);
    const n=kind==='v2' ? 9000000 : cipher-16-bytes(JSON.stringify(payload));
    payload.data.snapshots[0].revisions[0].note=drive ? 'ä'.repeat(Math.floor(n/2))+'x'.repeat(n%2) : 'x'.repeat(n);
    const plain=JSON.stringify(payload);
    if (kind==='v2' || drive) {
      const s=await encryptWithBackupPassword(plain);
      assert.equal(bytes(plain),drive ? cipher-16 : 9001022);
      assert.equal(bytes(s),drive ? DRIVE : 12001672);
      await compare(s,payload.data,drive,plain);
      if (drive) {
        assert.throws(()=>readDrive(s+' '),/15 Millionen/);
        assert.equal((await readLocal(new Blob([s+' ']))).data,JSON.parse(s).data);
      }
    } else {
      // Synthesize the existing v2 wire format with a fresh IV and the mock
      // vault key. The current writer cannot create these older local sizes.
      await assert.rejects(encryptWithBackupPassword(plain),/10 Millionen/);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const additionalData=Buffer.from('FolioLab Open password backup v2');
      const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},
        db.map.get('active').key,Buffer.from(plain));
      assert.equal(sealed.byteLength,cipher);
      box.iv=Buffer.from(iv).toString('base64');
      box.data=Buffer.from(sealed).toString('base64');
      const s=JSON.stringify(box);
      assert.throws(()=>readDrive(s),/15 Millionen/);
      if (kind==='v2-local') {
        assert.equal(bytes(s),LOCAL);
        await compare(s,payload.data,false,plain);
        await assert.rejects(readLocal(new Blob([s+' '])),/20 MB/);
      } else {
        // This is a layer-only check. The outer file already exceeds both limits.
        await assert.rejects(readLocal(new Blob([s])),/20 MB/);
        assert.ok(await decryptPasswordBackup(box,pw)===plain);
        const plus=Buffer.concat([Buffer.from(sealed),Buffer.alloc(1)]).toString('base64');
        await assert.rejects(decryptPasswordBackup({...box,data:plus},pw),/Schlüssellängen/);
        report.cipherBytes=sealed.byteLength;
        report.rejectedOuterBytes=bytes(s);
      }
    }
  }
}
report.elapsedMs=ms(start);
report.processPeakKiB=process.resourceUsage().maxRSS;
console.log('PASS',JSON.stringify(report));
