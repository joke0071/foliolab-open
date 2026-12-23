import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {journal,proposal,date,next} from './w07-fixture.mjs';
import {compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {backup} from '../src/model.js';
import {createCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword,encryptWithBackupPassword} from '../src/backup-vault.js';
import {dbMock} from './backup-vault-db-fixture.mjs';

// Point only the reader to the unmodified #632 archive for the two RED controls.
const reader=name=>import(pathToFileURL(resolve(process.env.P1_READER_DIR||'src',name+'.js')));
const {safeImport}=await reader('model'),{validateBackupImportUndo}=await reader('atomic-storage');
const {unpackCompleteBackup}=await reader('complete-backup'),{decryptPasswordBackup}=await reader('backup-vault');
function observe(m,quantity,day){
 const {view,bindings}=proposal(m,[{quantity}],day);
 return prepareHoldingUpdates(m,compareHoldingUpdates(m,view,bindings)).draft;
}
const one=observe(journal(),'12',date),two=observe(one,'13',next);
const data=JSON.parse(backup(two,{includeHistory:true,omitRetiredTotals:true}));
data.importUndo={version:1,operation:{id:'w07-2',kind:'import',createdAt:Date.now(),count:0},
 before:JSON.parse(backup(one,{includeHistory:true,omitRetiredTotals:true}))};
const password='synthetic-reader-only',prior=globalThis.indexedDB;
globalThis.indexedDB=dbMock().indexedDB;
const raw=await (async()=>{
 try{
  await configureBackupPassword(password,password);
  const bytes=await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(data)));
  return JSON.parse(await decryptPasswordBackup(JSON.parse(bytes),password));
 }finally{globalThis.indexedDB=prior;}
})();
const decoded=unpackCompleteBackup(raw).data;
test('W07 v8 main through the existing encrypted complete backup',()=>{
 assert.equal(decoded.version,8);
 assert.deepEqual(safeImport(decoded,{migrate:true}).holdingObservations,two.holdingObservations);
});
test('W07 v8 importUndo.before independently of the main reader',()=>{
 assert.equal(decoded.importUndo.before.version,8);
 validateBackupImportUndo(decoded.importUndo);
 assert.deepEqual(safeImport(decoded.importUndo.before,{migrate:true}).holdingObservations,one.holdingObservations);
});
