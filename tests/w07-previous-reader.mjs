// Standalone compatibility check with the unmodified reader from #735.
// Requires that commit in the local checkout. No network or CI fetch.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {blankModel,backup,persist,STORE_KEY,safeImport} from '../src/model.js';
import {createCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword,encryptWithBackupPassword} from '../src/backup-vault.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {writeBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {journal,proposal} from './w07-fixture.mjs';

const ref='e29702d36f0b17ae857188e66f32f9b8dad41ddd';
const dir=mkdtempSync(join(tmpdir(),'foliolab-reader-'));
try{
 const archive=execFileSync('git',['archive',ref,'package.json','src'],{maxBuffer:32*1024*1024,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''}});
 execFileSync('tar',['-x','-C',dir],{input:archive});
 const old=name=>import(pathToFileURL(join(dir,'src',name+'.js')).href);
 const reader=await old('model'),vault=await old('backup-vault'),complete=await old('complete-backup'),exchange=await old('booking-csv');
 const restore=data=>reader.safeImport(data,{migrate:true});
 const setup=prepareHoldings(blankModel(),{date:'2025-01-03',rows:[{type:'fixed',account:'Vertrag A',quantity:'10'}]}).draft;
 globalThis.indexedDB=dbMock().indexedDB;
 const key='synthetic-w07-password';
 await configureBackupPassword(key,key);
 for(const model of [journal(),setup]){
  const original=reader.backup(model);
  assert.equal(backup(model),original);
  assert.equal(backup(safeImport(JSON.parse(original),{migrate:true})),reader.backup(restore(JSON.parse(original))));
  const {view,bindings}=proposal(model);
  const {draft}=prepareHoldingUpdates(model,compareHoldingUpdates(model,view,bindings));
  // Negative control. The previous reader would silently discard unwrapped evidence.
  const unguarded=JSON.parse(original);unguarded.holdingObservations=draft.holdingObservations;
  assert.equal(restore(unguarded).holdingObservations,undefined);
  const data=JSON.parse(backup(draft,{omitRetiredTotals:true}));
  const rejected=/kein unterstütztes FolioLab-Backup/;
  assert.throws(()=>restore(data),rejected);
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
  persist(draft,storage);const bytes=map.get(STORE_KEY);
  assert.throws(()=>reader.load(storage),rejected);assert.equal(map.get(STORE_KEY),bytes);
  const encrypted=await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(data)));
  const decrypted=JSON.parse(await vault.decryptPasswordBackup(JSON.parse(encrypted),key));
  assert.throws(()=>restore(complete.unpackCompleteBackup(decrypted).data),rejected);
  const csv=inspectCSVBytes(Buffer.from(writeBookingCSV(draft)),{name:'synthetic.csv'});
  assert.throws(()=>exchange.readBookingCSV(csv.document),/Kopfdatensatz/);
 }
 console.log('PASS #735 reader rejected v8 local, plain, encrypted and exchange CSV. Existing v3 and v7 exports unchanged.');
}finally{rmSync(dir,{recursive:true,force:true});}
