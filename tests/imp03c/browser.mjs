// Two independent contexts per scenario. All input and storage are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {backup,blankModel,createProvider,createAccount,createPosition} from '../../src/model.js';
import {prepareBitpandaSourcePlan} from '../../src/bitpanda-import.js';
import {csv,reward} from '../ap43-rd4-fixture.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const target=fileURLToPath(new URL('../..',import.meta.url));
const base='ec43fbe4bea38d8baf932ecf5c7055d8c08decc5';

async function localOrigin(browser,scenario){
 let root=target;
 const server=createServer(async(req,res)=>{
  const path=req.url.split('?')[0];
  const file=resolve(root,'.'+(path==='/'?'/index.html':path));
  const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
  if(!file.startsWith(resolve(root)+sep)||path.startsWith('/.'))return res.writeHead(403).end();
  try{
   const body=path==='/test.html'?Buffer.from('<!doctype html><title>Local PWA test</title>'):await readFile(file);
   res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);
  }catch{res.writeHead(404).end()}
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const contexts=[],errors=[];
 async function page(){
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  contexts.push(ctx);
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const p=await ctx.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.message));
  return p;
 }
 try{
  const verify=await scenario({page,origin,serve:dir=>{root=dir}});
  assert.deepEqual(errors,[]);
  verify();
 }finally{
  await Promise.all(contexts.map(ctx=>ctx.close()));
  server.close();
  server.closeAllConnections();
 }
}

async function update({page,origin,serve}){
 const dir=await mkdtemp(join(tmpdir(),'foliolab-imp03c-'));
 try{
  const archive=join(dir,'base.tar');
  execFileSync('git',['archive','-o',archive,base],{cwd:target});
  execFileSync('tar',['-xf',archive,'-C',dir]);
  await rm(archive);
  serve(dir);
  const install=async p=>{
   await p.goto(origin+'/test.html');
   await p.evaluate(async()=>{
    await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
    await navigator.serviceWorker.ready;
   });
   await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  };
  const check=p=>p.evaluate(async()=>{
   const {nativeImportAsset}=await import('./src/import-identity.js');
   return {ada:nativeImportAsset('ADA')[1],keys:await caches.keys(),controlled:!!navigator.serviceWorker.controller};
  });
  const p=await page();
  await install(p);
  const initial=await check(p);
  assert.equal(initial.ada,null);
  assert.ok(initial.keys.includes('foliolab-open-v620'));
  serve(target);
  await p.evaluate(async()=> {
   const reg=await navigator.serviceWorker.ready;
   await reg.update();
   const next=reg.installing??reg.waiting;
   if(next)await new Promise((ok,fail)=>{
    const watch=()=>{
     if(next.state==='activated')ok();
     if(next.state==='redundant')fail(Error('Update installation failed'));
    };
    next.addEventListener('statechange',watch);
    watch();
   });
  });
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await p.reload({waitUntil:'domcontentloaded'});
  const installed=await check(p);
  const freshPage=await page();
  await freshPage.goto(origin+'/test.html');
  const fresh=await check(freshPage);
  await install(freshPage);
  await freshPage.reload();
  const freshInstalled=await check(freshPage);
  console.log({initial,installed,fresh,freshInstalled});
  assert.equal(fresh.ada,'cardano');
  assert.equal(freshInstalled.ada,'cardano');
  assert.equal(installed.controlled,true);
  return ()=>assert.equal(installed.ada,'cardano','PWA: stale ADA resolver after update and reload');
 }finally{await rm(dir,{recursive:true,force:true})}
}

async function choices({page,origin}){
 const labels=[];
 for(const selected of ['ETH','SOL']){
  const p=await page();
  const ready=()=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
  await p.goto(origin+'/?page=bookings');
  await ready();
  const m=blankModel();
  m.providers.push(createProvider({id:'p',name:'Bitpanda',type:'exchange'}));
  m.accounts.push(createAccount({id:'original',providerId:'p',name:'Spot',type:'exchange',currency:'EUR'},m));
  for(const [symbol,name] of [['ETH','Ethereum Classic'],['SOL','Solana Classic']]){
   m.positions.push(createPosition({id:'old-'+symbol,accountId:'original',providerId:'p',symbol,name,kind:'crypto',coinId:'',currency:'EUR'},m));
  }
  await p.evaluate(async raw=>{
   const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
   const {safeImport}=await import('/src/model.js');
   const model=safeImport(JSON.parse(raw));model.settings.autoRefresh='off';
   const store=new PortfolioStorage();
   await store.initialize();await store.save(model);store.close();
  },backup(m));
  await p.reload();await ready();
  const disk=()=>p.evaluate(async()=>{
   const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
   const db=await openPortfolioDB();
   try{return JSON.parse((await readPortfolioRecord(db)).raw)}finally{db.close()}
  });
  const before=await disk();
  const text=csv(['ETH','SOL'].map((Asset,i)=>({...reward,Asset,'Product ID':'RD4-'+Asset,
   'Transaction ID':'reward-'+i,Timestamp:'2017-02-0'+(i+5)+'T08:38:12Z'})));
  const streams=new Map(prepareBitpandaSourcePlan([text],m).groups.map(row=>[row.streamId,row.asset]));
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#openCSVImport').click()]);
  await chooser.setFiles([{name:'Bitpanda.csv',mimeType:'text/csv',buffer:Buffer.from(text)}]);
  await p.locator('[data-csv-summary]').waitFor();
  const details=p.locator('[data-import-details]');
  if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click();
  const parts=p.locator('details[data-import-case]').filter({has:p.locator('select[data-import-account]')});
  assert.equal(await parts.count(),2);
  const choices=new Map();
  for(let i=0;i<2;i++){
   const item=parts.nth(i);
   if(!await item.evaluate(e=>e.open))await item.locator('summary').click();
   const select=item.locator('select[data-import-account]');
   const symbol=streams.get(await select.getAttribute('data-import-account'));
   choices.set(symbol,{select,text:(await item.innerText()).replace(/\s+/g,' ')});
  }
  assert.deepEqual([...choices.keys()].sort(),['ETH','SOL']);
  const visible=Object.fromEntries([...choices].map(([key,v])=>[key,v.text]));
  labels.push(visible);
  await choices.get(selected).select.selectOption('original');
  await p.waitForFunction(()=>document.querySelectorAll('select[data-import-account]').length===1);
  assert.deepEqual(await disk(),before);
  await p.locator('#saveDialog').click();
  await p.locator('#editDialog').waitFor({state:'hidden'});
  await p.reload();await ready();
  const saved=await disk(),quantities=saved.positions.map(x=>[x.symbol,x.quantityExact]);
  console.log({selected,visible,quantities});
  assert.equal(quantities.filter(x=>x[1]==='0.375').length,1);
  assert.equal(saved.positions.length,2);
  assert.deepEqual(saved.bookings.map(b=>b.positionId),['old-'+selected]);
  assert.equal(saved.journalEntries.length,1);
  for(const position of before.positions){
   const after=saved.positions.find(x=>x.id===position.id);
   if(position.symbol===selected)assert.equal(after.quantityExact,'0.375');
   else assert.deepEqual(after,position);
  }
 }
 return ()=>{
  for(const {ETH,SOL} of labels){
   assert.equal(new Set([ETH,SOL]).size,2,'BP2: indistinguishable asset decisions');
   assert.match(ETH,/\bETH\b/);assert.match(SOL,/\bSOL\b/);
  }
 };
}

const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--disable-background-networking']});
console.log('Chromium',browser.version());
try{
 for(const [name,scenario,expected] of [['PWA',update,'PWA: stale ADA'],['BP2',choices,'BP2: indistinguishable']]){
  try{
   await localOrigin(browser,scenario);
   console.log('XPASS',name);
   process.exitCode=2;
  }catch(error){
   const known=error.code==='ERR_ASSERTION'&&error.message.startsWith(expected);
   console.error(known?'OPEN':'CHANGED',name,error);
   process.exitCode=Math.max(process.exitCode??0,known?1:2);
  }
 }
}finally{await browser.close()}
