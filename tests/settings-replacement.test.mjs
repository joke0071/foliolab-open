import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {blankModel,defaultSettings,safeImport} from '../src/model.js';
import {validatedPublicEndpoint} from '../src/public-instruments-client.js';
const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const keys=['securitySource','alphaVantageKey','marketstackKey','coinGeckoKey','etherscanKey','binplorerKey','publicInstrumentEndpoint','eodhdWorkerEndpoint','eodhdWorkerAccessToken'];
function harness({accept=true,fail=false,cacheFail=false,configuration=true,vaultFail=false,preferencesFail=false}={}){
 const settings={...defaultSettings(),coinGeckoKey:'SYNTHETIC_STORED'};
 const elements=Object.fromEntries(keys.map(key=>[key,{value:settings[key]||'',type:key.endsWith('Key')||key.endsWith('Token')?'text':'text'}]));
 for(const field of Object.values(elements))field.closest=()=>({querySelector:()=>({click(){field.type='password';}})});
 elements.namedItem=key=>elements[key]||null;
 const nodes={apiSettings:{elements},optionalConnectionStatus:{},solanaRpc:{type:'password'},backupStatus:{classList:{contains:()=>false}},restoreProgress:{showModal(){},close(){}},backupFile:{addEventListener(type,handler){context.fileHandler=handler;}},deleteAll:{addEventListener(type,handler){context.resetHandler=handler;}}};
 let committed={...blankModel(),settings},removed=false;
 const imported=blankModel();imported.settings={...defaultSettings(),coinGeckoKey:'SYNTHETIC_NEW'};
 const config=configuration?{settings:imported.settings,drive:{}}:null;
 const context=vm.createContext({csvGeneration:0,csvPrices:null,openModal:dialog=>dialog.showModal(),closeModal:dialog=>dialog.close(),model:structuredClone(committed),$:id=>nodes[id],blankModel,defaultSettings,safeImport,validatedPublicEndpoint,
  confirm:()=>accept,prompt:()=>'SYNTHETIC_PASSWORD',notify(message,error){context.notice={message,error};},setLoading(){},renderBackupStatus(){},render(){},syncPortfolioState(){},
  saving:false,busy:false,otherTabChangedPortfolio:false,loadFailure:null,filter:'all',lastStorageError:'',page:'more',
  backupCounter:()=>0,localStorage:{setItem(){}},
  portfolioStore:{async save(model){if(fail)throw Error('SYNTHETIC_COMMIT_FAILURE');committed=structuredClone(model);},async reload(){return structuredClone(committed);},async removeAll(){if(fail)throw Error('SYNTHETIC_REMOVE_FAILURE');removed=true;}},
  async clearAlphaCache(){if(cacheFail)throw Error('SYNTHETIC_CACHE_FAILURE');},
  assertLocalBackupFileSize(){},isPasswordBackup:()=>true,COMPLETE_BACKUP_KIND:'SYNTHETIC_COMPLETE',
  async decryptPasswordBackup(){return JSON.stringify({kind:'SYNTHETIC_COMPLETE'});},async adoptBackupPassword(){if(vaultFail)throw Error('SYNTHETIC_VAULT_FAILURE');},async refreshBackupPasswordStatus(){},
  unpackCompleteBackup:()=>({data:imported,configuration:config}),unresolvedListings:()=>[],
  async hasBackupPassword(){return false;},downloadBackup(){},backupDone(){},applyImportedConfiguration(){if(preferencesFail)throw Error('SYNTHETIC_PREFERENCES_FAILURE');},
  window:{FolioDriveBackup:{}},location:{reload(){throw Error('unexpected reload');}}
 });
 const run=(a,b)=>{
  const start=source.indexOf(a),end=source.indexOf(b,start);
  assert.ok(start>=0&&end>start,'complete source between '+a+' and '+b);
  return vm.runInContext(source.slice(start,end),context);
 };
 if(source.includes('rpcDraftPending'))run('let rpcDraftPending=','function guardDashboardActions(');
 run('const restoreReadbackHint=', 'let headerStatus=');
 run('async function save(','function notify(');
 run('function decideImportedConfiguration(','function applyImportedConfiguration(');
 if(source.includes('function syncApiSettingsForm('))run('function syncApiSettingsForm(','function initEvents(');
 run("$('backupFile').addEventListener('change'",'  // Drive only receives');
 run("$('deleteAll').addEventListener('click'",'  const apiCredentialFields=');
 context.drive=vm.runInContext('({'+source.slice(source.indexOf('async restoreData('),source.indexOf('      onBackedUp()'))+'})',context);
 run('function apiSettingsHasDraft(){','function pwaUpdateShouldDefer(');
 return {context,elements,imported,config,committed:()=>committed,removed:()=>removed,dirty:()=>vm.runInContext('apiSettingsHasDraft()',context),
  reset:()=>context.resetHandler(),file:()=>context.fileHandler({target:{files:[{size:1,text:async()=>JSON.stringify({kind:'SYNTHETIC_COMPLETE'})}],value:'selected'}}),
  drive:()=>context.drive.restoreData(imported,config)};
}
test('confirmed reset clears every API field and the update draft flag',async()=>{
 const h=harness();await h.reset();assert.match(h.context.notice.message,/Lokale FolioLab-Daten .* gelöscht/);assert.ok(!h.context.notice.error);
 assert.equal(h.removed(),true);assert.equal(h.elements.coinGeckoKey.value,'');assert.equal(h.dirty(),false);
});
test('reset cancellation and failed deletion preserve the draft and canonical model',async()=>{
 for(const options of [{accept:false},{fail:true}]){const h=harness(options),before=JSON.stringify(h.context.model);h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';await h.reset();assert.equal(h.removed(),false);assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(JSON.stringify(h.context.model),before);}
});
test('successful deletion still clears the form if quote-cache cleanup fails',async()=>{
 const h=harness({cacheFail:true});await h.reset();assert.match(h.context.notice.message,/Kurscache konnte nicht entfernt werden/);assert.equal(h.context.notice.error,true);
 assert.equal(h.removed(),true);assert.equal(h.elements.coinGeckoKey.value,'');assert.equal(h.dirty(),false);
});
for(const path of ['file','drive']){
 test(path+' accepted settings follow committed model and are masked',async()=>{
  const h=harness();h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';await h[path]();
  assert.ok(h.context.notice&&!h.context.notice.error,h.context.notice?.message);
  assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_NEW');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_NEW');assert.equal(h.elements.coinGeckoKey.type,'password');assert.equal(h.dirty(),false);
 });
 test(path+' missing configuration preserves the draft',async()=>{
  const h=harness({configuration:false});h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';await h[path]();assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_STORED');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(h.dirty(),true);
 });
 test(path+' declined settings preserve the draft',async()=>{
  const h=harness();h.context.confirm=message=>!message.includes('möglicherweise API-Schlüssel');h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';await h[path]();assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_STORED');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');
 });
 test(path+' failed commit preserves the draft and previous settings',async()=>{
  const h=harness({fail:true});h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';if(path==='drive')await assert.rejects(h.drive(),/SYNTHETIC_COMMIT_FAILURE/);else await h.file();assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_STORED');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(h.context.model.settings.coinGeckoKey,'SYNTHETIC_STORED');
 });
 test(path+' failed post-commit preferences keep the draft while retaining the committed model',async()=>{
  const h=harness({preferencesFail:true});h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';if(path==='drive')await assert.rejects(h.drive(),/SYNTHETIC_PREFERENCES_FAILURE/);else await h.file();assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_NEW');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(h.elements.coinGeckoKey.type,'text');assert.equal(h.dirty(),true);
  if(path==='file'){
   assert.match(h.context.notice.message,/Finanzdaten wiederhergestellt.*Drive-Einstellungen.*SYNTHETIC_PREFERENCES_FAILURE/);
   assert.equal(h.context.notice.error,true);
  }
 });
}
test('file vault adoption failure preserves a visible draft after portfolio commit',async()=>{
 const h=harness({vaultFail:true});h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';await h.file();assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_NEW');assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(h.elements.coinGeckoKey.type,'text');assert.equal(h.dirty(),true);
 assert.match(h.context.notice.message,/Finanzdaten wiederhergestellt.*Backup-Passwort.*SYNTHETIC_VAULT_FAILURE/);
 assert.equal(h.context.notice.error,true);
});
test('Drive backend marks only a confirmed portfolio commit before preference failure',async()=>{
 const h=harness({preferencesFail:true});h.elements.coinGeckoKey.value='SYNTHETIC_DRAFT';
 await assert.rejects(h.drive(),error=>{
  assert.equal(error.restoreCommitted,true);assert.match(error.message,/SYNTHETIC_PREFERENCES_FAILURE/);
  assert.match(error.cause.message,/SYNTHETIC_PREFERENCES_FAILURE/);return true;
 });
 assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_NEW');
 assert.equal(h.elements.coinGeckoKey.value,'SYNTHETIC_DRAFT');assert.equal(h.dirty(),true);
});
test('Drive backend does not mark a rejected storage operation as committed',async()=>{
 const h=harness({fail:true});
 await assert.rejects(h.drive(),error=>{assert.equal(error.restoreCommitted,undefined);assert.match(error.message,/SYNTHETIC_COMMIT_FAILURE/);return true;});
 assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_STORED');
});
test('Drive recovery marks a resolved recovery before a preferences failure, without claiming native IDB',async()=>{
 const h=harness({preferencesFail:true});let recoveries=0;
 h.context.loadFailure=Error('SYNTHETIC_CORRUPTION');h.context.recoveryDownloaded=true;h.context.recoveryOriginal='SYNTHETIC_ORIGINAL';
 h.context.portfolioStore.isIndexedDB=true;
 h.context.portfolioStore.recoverFromBackup=async()=>{recoveries++;};
 await assert.rejects(h.drive(),error=>error.restoreCommitted===true&&/SYNTHETIC_PREFERENCES_FAILURE/.test(error.message));
 assert.equal(recoveries,1);
});
test('Drive recovery rejection never carries a confirmed-commit marker',async()=>{
 const h=harness();h.context.loadFailure=Error('SYNTHETIC_CORRUPTION');h.context.recoveryDownloaded=true;h.context.recoveryOriginal='SYNTHETIC_ORIGINAL';
 h.context.portfolioStore.isIndexedDB=true;
 h.context.portfolioStore.recoverFromBackup=async()=>{throw Error('SYNTHETIC_RECOVERY_REJECTION');};
 await assert.rejects(h.drive(),error=>error.restoreCommitted===undefined&&/SYNTHETIC_RECOVERY_REJECTION/.test(error.message));
});

test('Drive backend toast confirms only portfolio data before password adoption',async()=>{
 const h=harness(),messages=[];h.context.notify=message=>messages.push(message);
 await h.drive();
 assert.deepEqual(messages,['Portfoliodaten aus Google Drive übernommen.']);
 assert.equal(h.committed().settings.coinGeckoKey,'SYNTHETIC_NEW');
});
