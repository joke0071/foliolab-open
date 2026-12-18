// Standalone historical check. Run from a checkout containing the SW625 commit.
// The normal shallow CI checkout need not fetch any additional history.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareHoldings} from '../src/setup-holdings.js';
import {blankModel,backup,persist,STORE_KEY} from '../src/model.js';
import {createCompleteBackup} from '../src/complete-backup.js';
import {configureBackupPassword,encryptWithBackupPassword} from '../src/backup-vault.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {writeBookingCSV} from '../src/booking-csv.js';
import {inspectCSVBytes} from '../src/csv-intake.js';

const ref='8ffced33cd80e00658fe83f1d18c861f63a12133';
const dir=mkdtempSync(join(tmpdir(),'foliolab-reader-'));
try{
 const archive=execFileSync('git',['archive',ref,'package.json','src'],{maxBuffer:32*1024*1024});
 execFileSync('tar',['-x','-C',dir],{input:archive});
 const old=name=>import(pathToFileURL(join(dir,'src',name+'.js')).href);
 const reader=await old('model'),vault=await old('backup-vault'),complete=await old('complete-backup');
 const restore=data=>reader.safeImport(data,{migrate:true});
 const {draft}=prepareHoldings(blankModel(),{date:'2025-04-10',rows:[{type:'fixed',account:'Festgeld 1',quantity:'100'}]});
 // Negative control reproduces the old loss of an unknown field on re-export.
 const legacy=JSON.parse(reader.backup(restore(structuredClone(draft))));
 assert.equal(legacy.openingPositions[0].setupObservation,undefined);
 assert.equal(legacy.openingPositions[0].asOf,'2025-04-10');
 const ordinary=structuredClone(draft);
 delete ordinary.openingPositions[0].setupObservation;
 assert.equal(backup(ordinary),reader.backup(ordinary));
 assert.equal(restore(JSON.parse(backup(ordinary))).version,3);
 const data=JSON.parse(backup(draft,{omitRetiredTotals:true}));
 const rejected=/kein unterstütztes FolioLab-Backup/;
 assert.throws(()=>restore(data),rejected);
 const map=new Map(),storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};
 persist(draft,storage);
 const bytes=map.get(STORE_KEY);
 assert.throws(()=>reader.load(storage),rejected);
 assert.equal(map.get(STORE_KEY),bytes);
 globalThis.indexedDB=dbMock().indexedDB;
 const password='synthetic-backup-control';
 await configureBackupPassword(password,password);
 const encrypted=await encryptWithBackupPassword(JSON.stringify(createCompleteBackup(data)));
 const decrypted=JSON.parse(await vault.decryptPasswordBackup(JSON.parse(encrypted),password));
 const payload=complete.unpackCompleteBackup(decrypted).data;
 assert.throws(()=>restore(payload),rejected);
 const csv=inspectCSVBytes(new TextEncoder().encode(writeBookingCSV(draft)),{name:'synthetic.csv'});
 const oldCSV=await old('booking-csv');
 assert.throws(()=>oldCSV.readBookingCSV(csv.document),/Kopfdatensatz/);
 console.log('SW625 reproduced marker loss without the barrier, accepted ordinary data and rejected protected local, JSON, encrypted local/Drive payload and booking CSV.');
}finally{rmSync(dir,{recursive:true,force:true});}
