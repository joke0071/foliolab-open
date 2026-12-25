import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition,safeImport} from '../src/model.js';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {DRIVE_BACKUP_FILE_CHARS} from '../src/backup-limits.js';
import {dbMock} from '../tests/backup-vault-db-fixture.mjs';
import {configureBackupPassword,encryptWithBackupPassword,decryptPasswordBackup} from '../src/backup-vault.js';
import {readDrive,readLocal,readV2Payload} from './iterative.mjs';

const old = s => parseUnambiguousJSON(s, () => Error('ambiguous'));
const duplicate = {name:'SyntaxError',message:'Duplicate JSON member'};
const raw = String.raw;
const normal = [
  'null','true','false','-0','-1.23e+7','"root : [{}]"','{}','[]',
  raw`{"accountId":"A","list":[{"accountId":"B"},{"accountId":"C"}],"x":[[],1]}`,
  raw`{"\u006B":0,"K":1,"é":2,"e\u0301":3,"__proto__":4,"constructor":5}`,
  raw`[{"":null,"\\":0,"\"":1,"\/":2,"\\u0061":3,"a":4},"[}]:\\\" {"]`,
  '{"a" \r\n\t: "[]", "b": [0,true,null,{"a":"x"}]}',
  JSON.stringify({s:'"accountId":"B","accountId":"A" {[:] } \\ \t \n \u2028',a:['\\','}',':']})
];
for (let n=0; n<=16; n++) {
  const tricky = '\\'.repeat(n)+'" : ],{"accountId":"B","accountId":"A"}';
  normal.push(JSON.stringify({[tricky]:tricky,s:[tricky,{[tricky]:n}]}));
}
for (const s of normal) {
  assert.deepEqual(readDrive(s),old(s));
  assert.deepEqual(readDrive(s),JSON.parse(s));
}
const repeated = [
  raw`{"accountId":"B","accountId":"A"}`,
  raw`{"accountId":"A","accountId":"A"}`,
  raw`[{},{"x":[1,{"\u0061ccountId":"B","account\u0049d":"A"}]}]`,
  '{"a" \n\r\t:1,"\\u0061" \t:2}',
  raw`{"a":{"a":1},"z":["a",{"a":2}],"a":3}`,
  raw`{"":0,"":1}`,raw`{"😀":1,"\uD83D\uDE00":2}`,
  raw`{"é":1,"\u00e9":2}`,raw`{"\/":0,"/":1}`,
  raw`{"\"":0,"\u0022":1}`,raw`{"\\":0,"\u005C":1}`,
  raw`{"\t":0,"\u0009":1}`,raw`{"__proto__":1,"__prot\u006f__":2}`,
  raw`{"\ud800":1,"\uD800":2}`,raw`{"\u0000":1,"\u0000":2}`
];
for (const s of repeated) {
  JSON.parse(s);
  assert.throws(()=>old(s),/ambiguous/);
  assert.throws(()=>readDrive(s),duplicate);
}
const invalid = ['', ' ', '}{','[}', '{','[1,]', '{"a":1 "b":2}','{}[]','{"a":}',
  '"unfinished\\','"x\n"','01','NaN','[false true]','null extra','{"a":1/*x*/}',
  raw`{"bad\q":0}`,raw`{"a":"\u12g4"}`,raw`{"a":"x\"}`,'{"a"\u00a0:2}'];
for (const s of invalid) {
  assert.throws(()=>JSON.parse(s),SyntaxError);
  assert.throws(()=>readDrive(s),SyntaxError);
}
assert.throws(()=>readDrive(null));
await assert.rejects(readLocal('{}'),TypeError);
for (const [prefix,suffix] of [['[',']'],['{"a":','}'],['{"a":[',']}']]) {
  const count = prefix.endsWith('[') && prefix.startsWith('{') ? 64 : 128;
  const exact = prefix.repeat(count)+'"{[]}"'+suffix.repeat(count);
  assert.deepEqual(readDrive(exact),old(exact));
  assert.throws(()=>old('['+exact+']'),/ambiguous/);
  assert.throws(()=>readDrive('['+exact+']'),/depth exceeded/);
}
assert.throws(()=>readDrive('['.repeat(100000)+'0'+']'.repeat(100000)),/depth exceeded/);
assert.throws(()=>readDrive('['.repeat(127)+repeated[0]+']'.repeat(127)),duplicate);
console.log('PASS valid='+normal.length+' duplicates='+repeated.length+' invalid='+invalid.length+
  ' depth=128/129 arrays,objects,mixed; 100000 rejected; duplicate at 128 rejected');

// The existing backup reader itself has no general 128-container gate.
for (const depth of [128,129]) {
  const data=blankModel(), revision={note:'test',extra:0};
  data.snapshots=[{id:'SYN',date:'2025-01-01',total:100,totalEURExact:'100',revisions:[revision]}];
  // root, snapshots, snapshot, revisions, revision already consume five levels.
  for (let n=5; n<depth; n++) revision.extra=[revision.extra];
  const source=JSON.stringify(data);
  assert.deepEqual(safeImport(JSON.parse(source)).snapshots[0].revisions,[revision]);
  if (depth===128) assert.deepEqual(safeImport(readDrive(source)).snapshots[0].revisions,[revision]);
  else assert.throws(()=>readDrive(source),/depth exceeded/);
}
console.log('LIMIT synthetic v3 revision with nested arrays: native accepts 128 and 129, lab only 128');

// Synthetic v3 with two valid accounts. Keep the actual duplicate in the source text.
const m=blankModel();
m.providers.push(createProvider({id:'SYN',type:'broker',name:'Lab'}));
for (const id of ['A','B']) m.accounts.push(createAccount({id,providerId:'SYN',name:'Lab '+id,type:'checking'},m));
m.positions.push(createPosition({id:'p',name:'Lab',kind:'cash',currency:'EUR',price:1,quantity:1,providerId:'SYN',accountId:'A'},m));
const good=JSON.stringify(m);
assert.deepEqual(safeImport(await readLocal(new Blob([good]))),safeImport(JSON.parse(good)));
for (const name of ['accountId',raw`acc\u006funtId`]) {
  const conflict=good.replace('"accountId":"A"','"accountId":"B","'+name+'":"A"');
  assert.notEqual(conflict,good);
  assert.equal(safeImport(JSON.parse(conflict)).positions[0].accountId,'A');
  await assert.rejects(readLocal(new Blob([conflict])),duplicate);
  console.log('RED native + safeImport B -> A yields A; GREEN rejected '+name);
}
const pw='synthetic-w05-only';
globalThis.indexedDB=dbMock().indexedDB;
await configureBackupPassword(pw,pw);
const conflict=good.replace('"accountId":"A"',raw`"accountId":"B","account\u0049d":"A"`);
const box=await encryptWithBackupPassword(conflict);
const envelope=await readLocal(new Blob([box]));
assert.equal(safeImport(JSON.parse(await decryptPasswordBackup(envelope,pw))).positions[0].accountId,'A');
await assert.rejects(readV2Payload(envelope,pw),duplicate);
for (const badBox of [
  box.replace('"data":',raw`"d\u0061ta":"wrong","data":`),
  box.replace('"format":',raw`"fo\u0072mat":"wrong","format":`)
]) {
  await assert.rejects(readLocal(new Blob([badBox])),duplicate);
  assert.throws(()=>readDrive(badBox),duplicate);
}
console.log('PASS duplicate in authenticated cleartext, wrap and top-level v2 envelope rejected');

// The existing vault tests allow unknown Unicode text inside a legacy wrap.
const legacy=JSON.parse(await encryptWithBackupPassword(good));
legacy.wrap.extra='';
legacy.wrap.extra='€'.repeat(DRIVE_BACKUP_FILE_CHARS-JSON.stringify(legacy).length);
const unicode=JSON.stringify(legacy);
assert.equal(unicode.length,DRIVE_BACKUP_FILE_CHARS);
await assert.rejects(readLocal(new Blob([unicode])),/20 MB/);
const fromDrive=readDrive(unicode);
assert.deepEqual(fromDrive,JSON.parse(unicode));
assert.deepEqual(await readV2Payload(fromDrive,pw),JSON.parse(good));
assert.throws(()=>readDrive(unicode+' '),/15 Millionen/);
console.log('PASS Drive accepts '+unicode.length+' code units ('+Buffer.byteLength(unicode)+' bytes), local rejects');
