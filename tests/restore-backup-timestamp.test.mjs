import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {retainsObservations} from '../src/holding-observations.js';
import {compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {journal,proposal} from './w07-fixture.mjs';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport,defaultSettings} from '../src/model.js';
const app=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
const marker='foliolab-open-last-backup-at',counter='foliolab-open-unbacked-changes',old='2026-01-02T12:00:00.000Z',now='2026-11-14T06:00:00.000Z';
const done=app.split('\n').find(l=>l.startsWith('function backupDone('));
const status=app.slice(app.indexOf('function syncBackupHeaderAction('),app.indexOf('let dialogOpener=null'));
const begin=app.indexOf('      async restoreData(data,configuration=null){'),end=app.indexOf('      onBackedUp()',begin);
function data(){const m=blankModel();m.settings.autoRefresh='off';m.providers.push(createProvider({id:'p',name:'Synthetic'}));m.accounts.push(createAccount({id:'a',providerId:'p',name:'Synthetic cash'},m));m.positions.push(createPosition({id:'cash',providerId:'p',accountId:'a',kind:'cash',name:'Cash',quantity:123.45,price:1},m));return m;}
function setup({existing=false,previous=null,fail=false,duringBackup=false}={}){
 const model=existing?data():blankModel(),storage=new Map([[counter,'7']]);if(previous)storage.set(marker,previous);
 const label={textContent:'',classList:{contains:()=>false}},system={dataset:{storage:'saved'}},link={dataset:{}},legend={},count={},install={hidden:true},stations=Object.fromEntries(['headLocalStorage','headLocalBackup','headDriveStorage'].map(id=>[id,{dataset:{},setAttribute(){}}])),messages=[];let saves=0,offers=0,revision=2,stored=backup(model,{includeHistory:true});
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return Date.parse(now);}}
 const list={hidden:false},dataStatusHint={},statusBackup={},datesBackup={},datesBackupLabel={};
 const dataStatus={querySelector:selector=>selector==='dl'?list:null};
 const ctx=vm.createContext({window:{},model,retainsObservations,saving:false,otherTabChangedPortfolio:false,loadFailure:null,recoveryDownloaded:false,Date:Clock,safeImport,defaultSettings,
  navigator:{onLine:true},
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))},$:id=>({
   dataStatus,dataStatusHint,statusBackup,datesBackup,datesBackupLabel,
   systemHeader:system,headBackup:legend,systemBackupStrip:link,systemAccountCount:count,installButtonMobile:install,...stations
  })[id]??label,
  decideImportedConfiguration:()=>null,hasBackupPassword:async()=>false,confirm:()=>true,
  portfolioStore:{get revision(){return revision;}},
  downloadBackup:()=>{offers++;vm.runInContext('backupDone()',ctx);if(duringBackup)revision++;},
  save:async()=>{if(fail)throw Error('SYNTHETIC_PRECOMMIT_FAILURE');saves++;revision++;stored=backup(ctx.model,{includeHistory:true});},notify:(text,error)=>messages.push({text,error})});
 const readCounter=app.split('\n').find(line=>line.startsWith('function backupCounter('));
 vm.runInContext(readCounter+'\n'+done+'\n'+status,ctx);const restore=vm.runInContext('({'+app.slice(begin,end)+'}).restoreData',ctx);
 return {ctx,storage,label,system,datesBackup,datesBackupLabel,legend,link,stations,count,install,messages,restore,saves:()=>saves,offers:()=>offers,revision:()=>revision,stored:()=>stored};
}
test('Drive restore warns before dropping confirmed quantities and cancellation preserves the revision',async()=>{
 const h=setup(),m=journal(),{view,bindings}=proposal(m);
 h.ctx.model=prepareHoldingUpdates(m,compareHoldingUpdates(m,view,bindings)).draft;
 const before=JSON.stringify(h.ctx.model),prompts=[];
 h.ctx.confirm=message=>{prompts.push(message);return false;};
 await assert.rejects(()=>h.restore(m),/abgebrochen/);
 assert.equal(prompts.length,1);assert.match(prompts[0],/Bestandsnachweise/);
 assert.equal(h.saves(),0);assert.equal(h.offers(),0);assert.equal(h.revision(),2);
 assert.equal(JSON.stringify(h.ctx.model),before);
});
test('Fresh Drive restore does not manufacture a local backup creation timestamp',async()=>{
 const h=setup();await h.restore(data());assert.equal(h.storage.get(marker),undefined);assert.match(h.label.textContent,/Noch kein Backup erstellt/);assert.equal(h.stations.headLocalBackup.dataset.state,'open');assert.equal(h.storage.get(counter),'0');assert.equal(h.offers(),0);assert.equal(h.saves(),1);assert.equal(h.revision(),3);assert.equal(JSON.parse(h.stored()).positions[0].quantityExact,'123.45');assert.equal(h.messages.at(-1).text,'Portfoliodaten aus Google Drive übernommen.');
});
test('Restore preserves an existing real backup timestamp instead of refreshing it',async()=>{
 const h=setup({previous:old});await h.restore(data());assert.equal(h.storage.get(marker),old);assert.equal(h.offers(),0);assert.equal(h.storage.get(counter),'0');assert.equal(h.revision(),3);
});
test('Meaningful old portfolio still offers a real rollback backup and preserves its creation event',async()=>{
 const h=setup({existing:true,previous:old});await h.restore(data());assert.equal(h.offers(),1);assert.equal(h.storage.get(marker),now);assert.equal(h.saves(),1);assert.equal(h.revision(),3);assert.equal(h.storage.get(counter),'0');
});
test('A rejected restore does not mark an uncreated backup or reset unsaved change count',async()=>{
 const h=setup({previous:old,fail:true}),before=h.stored();await assert.rejects(()=>h.restore(data()),/SYNTHETIC_PRECOMMIT_FAILURE/);assert.equal(h.storage.get(marker),old);assert.equal(h.storage.get(counter),'7');assert.equal(h.stored(),before);assert.equal(h.revision(),2);assert.equal(h.saves(),0);
});
test('Drive restore rejects a destination revision that changes while making the rollback backup',async()=>{
 const h=setup({existing:true,duringBackup:true});
 await assert.rejects(()=>h.restore(blankModel()),/Portfolio wurde inzwischen geändert/);
 assert.equal(h.offers(),1);
 assert.equal(h.saves(),0);
 assert.equal(h.revision(),3);
 assert.equal(h.ctx.model.positions[0].quantityExact,'123.45');
});
test('Actual backup creation keeps the existing timestamp and counter behavior',()=>{
 const h=setup({existing:true,previous:old});vm.runInContext('backupDone()',h.ctx);assert.equal(h.storage.get(marker),now);assert.equal(h.storage.get(counter),'0');assert.equal(h.legend.textContent,'Backup erstellt');assert.equal(h.stations.headLocalBackup.dataset.state,'ok');assert.match(h.label.textContent,/Zuletzt für einen Download erstellt/);
});
test('local downloads only establish creation, while a matching or newer Drive upload keeps precedence',()=>{
 const h=setup({existing:true,previous:now}),before=JSON.stringify(h.ctx.model);
 h.storage.set(counter,'0');
 const check=(remote,text,state)=>{
  h.ctx.window.FolioDriveBackup={getStatus:()=>remote};
  vm.runInContext('renderBackupStatus()',h.ctx);
  assert.equal(h.legend.textContent,text);
  assert.equal(h.system.dataset.backup,state);
  assert.equal(h.datesBackup.hidden,state==='saved');
  if(!h.datesBackup.hidden)assert.equal(h.datesBackupLabel.textContent,text);
  assert.equal(JSON.stringify(h.ctx.model),before);
 };
 check({configured:false},'Backup erstellt','saved');
 check({error:true,lastBackupAt:old},'Backup erstellt','saved');
 const drive={connected:true,ready:true,vaultConfigured:true,lastBackupAt:now};
 check(drive,'Backup gesichert','saved');
 h.storage.set(marker,old);
 check(drive,'Backup gesichert','saved');
 h.storage.set(counter,'1');
 check(drive,'Backup offen','due');
 assert.equal(h.storage.get(marker),old);
 assert.equal(h.storage.get(counter),'1');
});
test('Refreshing backup indicators leaves an active restore message in place',()=>{
 const h=setup();
 h.label.textContent='Sicherung wird wiederhergestellt …';
 h.label.classList.contains=name=>name==='lab-loading';
 vm.runInContext("renderBackupStatus('saved')",h.ctx);
 assert.equal(h.label.textContent,'Sicherung wird wiederhergestellt …');
 h.label.classList.contains=()=>false;
 vm.runInContext("renderBackupStatus('saved',{summaryOnly:true})",h.ctx);
 assert.equal(h.label.textContent,'Sicherung wird wiederhergestellt …');
 assert.equal(h.stations.headLocalBackup.dataset.state,'idle');
});
test('An empty portfolio keeps all three header stations neutral regardless of an old backup timestamp',()=>{
 const h=setup({previous:old});vm.runInContext("renderBackupStatus('saved')",h.ctx);
 assert.equal(h.system.dataset.backup,'empty');assert.equal(h.datesBackup.hidden,true);assert.equal(h.link.dataset.tone,'neutral');
 assert.ok(Object.values(h.stations).every(station=>station.dataset.state==='idle'));
 assert.ok([h.legend,h.link,h.count].every(element=>element.hidden));
 h.install.hidden=false;vm.runInContext('syncBackupHeaderAction()',h.ctx);
 assert.ok([h.legend,h.link,h.count].every(element=>element.hidden));
});
test('Any provider, account, position or booking reveals all header details',()=>{
 const h=setup();
 for(const field of ['providers','accounts','positions','bookings','journalEntries']){
  h.ctx.model[field].push({});
  vm.runInContext("renderBackupStatus('saved')",h.ctx);
  assert.ok([h.legend,h.link,h.count].every(element=>!element.hidden),field);
  h.ctx.model[field].pop();
  vm.runInContext("renderBackupStatus('saved')",h.ctx);
  assert.ok([h.legend,h.link,h.count].every(element=>element.hidden),field);
 }
});
test('Drive restore help scopes the rollback offer to existing local data',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/Wenn auf diesem Gerät bereits Daten vorhanden sind, wird vor der Wiederherstellung eine lokale Rückfallsicherung angeboten\./);assert.doesNotMatch(html,/>Vor dem Wiederherstellen wird eine lokale Rückfallsicherung angeboten\.</);
});
