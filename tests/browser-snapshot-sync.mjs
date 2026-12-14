import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {readFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4173';
const source=await readFile('src/snapshot-sync.js','utf8');
assert.match(source,/export const reviewSession=null;/);
for(const engine of (process.env.SNAPSHOT_ENGINES||'chromium').split(',')){
const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
let revision='0',contents,posts=0;
const errors=[];
const password='Synthetic snapshot example';
async function device(name){
 const context=await browser.newContext({serviceWorkers:'block'});
 const p=await context.newPage();
 p.setDefaultTimeout(10000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',dialog=>dialog.accept());
 await p.exposeFunction('fakeObject',({url,method,body})=>{
  const query=new URL(url).searchParams;
  const base=query.get('ifGenerationMatch');
  if(method==='POST')posts++;
  if(base!==null&&base!==revision)return [412,''];
  if(method==='POST'){
   contents=body;
   revision=String(BigInt(revision||0)+9007199254740993n);
  }
  if(!contents)return [404,''];
  return [200,query.has('alt')?contents:JSON.stringify({generation:revision})];
 });
 await p.route('**/src/snapshot-sync.js',route=>route.fulfill({contentType:'text/javascript',body:
  source.replace('export const reviewSession=null;',`export const reviewSession={
   bucket:'synthetic-review',authorize:async()=>'synthetic',
   request:async(url,{method,body})=>{
    const [status,text]=await window.fakeObject({url,method,body});
    return new Response(text,{status});
   }
  };`)}));
 await p.goto(origin+'/?page=more#googleDriveBackupSetup');
 const panel=p.locator('#snapshotSync');
 await panel.waitFor();
 await p.evaluate(async({name,password})=>{
  const {configureBackupPassword}=await import('/src/backup-vault.js');
  await configureBackupPassword(password,password);
  const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord}=await import('/src/atomic-storage.js');
  const {blankModel,createProvider,backup}=await import('/src/model.js');
  const db=await openPortfolioDB(),record=await readPortfolioRecord(db),model=blankModel();
  model.providers.push(createProvider({type:'broker',name}));
  model.settings.coinGeckoKey='synthetic-local-'+name;
  await commitPortfolioRecord(db,{expectedRevision:record?.revision??null,raw:backup(model),settings:model.settings,confirmedActive:true});
  db.close();
 },{name,password});
 await p.reload();
 await panel.waitFor();
 const click=name=>panel.getByRole('button',{name,exact:true}).click();
 const status=async pattern=>{
  await panel.getByRole('status').filter({hasText:pattern}).waitFor();
 };
 const compare=async()=>{
  await panel.locator('input').fill(password);
  await click('Vergleichen');
  await status(/Lokal \d/);
 };
 return {p,panel,click,status,compare};
}
try{
 const a=await device('Synthetic Alpha'),b=await device('Synthetic Beta');
 await a.compare();await b.compare();
 await a.click('Cloud-Stand anlegen');await a.status(/erneut gelesen/);
 assert.ok(!contents.includes('Alpha'));
 await b.click('Cloud-Stand anlegen');await b.status(/Cloud-Stand geändert/);
 await a.p.reload();await a.compare();
 await a.click('In Cloud speichern');await a.status(/erneut gelesen/);
 assert.equal(posts,3);
 await b.compare();
 assert.equal(await b.panel.getByText('Lokal erzwingen').count(),0);
 await b.compare();
 await b.p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,key){
   if(key==='sync-rollback'){
    IDBObjectStore.prototype.put=put;
    this.transaction.abort();
    return;
   }
   return put.apply(this,arguments);
  };
 });
 await b.click('Cloud-Stand lokal übernehmen');await b.status(/Rückfallsicherung fehlgeschlagen/);
 assert.equal(await b.p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  return JSON.parse((await readPortfolioRecord(await openPortfolioDB())).raw).providers[0].name;
 }),'Synthetic Beta');
 await b.compare();await b.click('Cloud-Stand lokal übernehmen');await b.status(/Portfolio übernommen/);
 await b.p.reload();
 await b.panel.getByText(/Rückfallsicherung herunterladen/).waitFor();
 const result=await b.p.evaluate(async password=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const {recoveryCopies}=await import('/src/snapshot-sync.js');
  const {decryptPasswordBackup}=await import('/src/backup-vault.js');
  const db=await openPortfolioDB(),record=await readPortfolioRecord(db);
  const [copy]=await recoveryCopies(db);
  const payload=JSON.parse(await decryptPasswordBackup(JSON.parse(copy.text),password));
  return [JSON.parse(record.raw).providers[0].name,record.settings.coinGeckoKey,payload.data.providers[0].name,payload.data.settings.coinGeckoKey];
 },password);
 assert.deepEqual(result,['Synthetic Alpha','synthetic-local-Synthetic Beta','Synthetic Beta','']);
 // Both profiles now share the same generation. A later local commit and
 // a remote change are required before an overwrite can be offered.
 await b.compare();
 assert.equal(await b.panel.getByText('In Cloud speichern').count(),1);
 await a.compare();await a.click('In Cloud speichern');await a.status(/erneut gelesen/);
 await b.click('In Cloud speichern');await b.status(/Cloud-Stand geändert/);
 await b.compare();
 assert.equal(await b.panel.getByText('Lokal erzwingen').count(),0);
 await b.p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB(),r=await readPortfolioRecord(db),data=JSON.parse(r.raw);
  data.providers[0].name='Synthetic local edit';
  await commitPortfolioRecord(db,{expectedRevision:r.revision,raw:JSON.stringify(data),settings:r.settings,confirmedActive:true});
 });
 await b.p.reload();await b.compare();
 await a.compare();await a.click('In Cloud speichern');await a.status(/erneut gelesen/);
 await b.click('Lokal erzwingen');await b.status(/Cloud-Stand geändert/);
 await b.compare();await b.click('Lokal erzwingen');await b.status(/erneut gelesen/);
 await b.p.reload();await b.compare();
 assert.equal(await b.panel.getByText('In Cloud speichern').count(),1);
 // Even a caller using the new current revision cannot apply a previous preview.
 const race=await b.p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord,snapshotBase}=await import('/src/atomic-storage.js');
  const {recoveryCopies}=await import('/src/snapshot-sync.js');
  const db=await openPortfolioDB(),r=await readPortfolioRecord(db);
  const scope='gcs:synthetic-review/foliolab-snapshot-v1.json';
  const {accepted}=await snapshotBase(db,scope);
  const [old]=await recoveryCopies(db);
  try{
   await commitPortfolioRecord(db,{expectedRevision:r.revision,raw:r.raw,settings:r.settings,csvImport:null,
    syncChange:{scope,expectedRevision:old.revision,recovery:old.text,previous:accepted.generation,generation:'7'}});
   return false;
  }catch(error){
   return /Rückfallsicherung/.test(error.message)&&(await readPortfolioRecord(db)).revision===r.revision&&
    (await snapshotBase(db,scope)).accepted.generation===accepted.generation&&
    !(await snapshotBase(db,'gcs:another/foliolab-snapshot-v1.json')).accepted;
  }
 });
 assert.equal(race,true);
 const recovery=await b.p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord}=await import('/src/atomic-storage.js');
  const {recoveryCopies}=await import('/src/snapshot-sync.js');
  const db=await openPortfolioDB();
  const [copy]=await recoveryCopies(db);
  for(let n=1;n<=4;n++)await recoveryCopies(db,{...copy,at:String(n)});
  const latest=(await recoveryCopies(db)).map(c=>c.at);
  await commitPortfolioRecord(db,{expectedRevision:(await readPortfolioRecord(db)).revision,raw:null,settings:null});
  return [latest,await recoveryCopies(db)];
 });
 assert.deepEqual(recovery,[['4','3','2'],[]]);
 assert.deepEqual(errors,[]);
 console.log(engine,'PASS snapshot · two isolated vaults, contested create and replace, local rollback and reload');
}finally{await browser.close();}
}
