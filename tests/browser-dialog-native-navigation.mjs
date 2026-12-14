// Bounded D/P2 product contract. Original strict cross-origin Back failures/tests
// remain unchanged in closed/unmerged PR151. No cross-origin warning guarantee.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright';
const base=process.env.DIALOG_NATIVE_BASE||'http://127.0.0.1:4173/',live=base.startsWith('https:'),proxy=live&&process.env.HTTPS_PROXY;
const engines={chromium,firefox,webkit},report={base,contract:'D/P2 internal discard plus supported native unload warnings; no universal cross-origin Back guarantee',engines:[]};
mkdirSync('artifacts/gates',{recursive:true});
for(const engine of (process.env.DIALOG_NATIVE_ENGINES||'chromium').split(',')){
 const browser=await engines[engine].launch({headless:true,args:engine==='chromium'?['--no-sandbox',...(proxy?['--ignore-certificate-errors']:[])]:[],...(proxy?{proxy:{server:proxy}}:{})});
 const ctx=await browser.newContext({viewport:{width:390,height:560},ignoreHTTPSErrors:live});
 await ctx.addInitScript({content:readFileSync(new URL('../node_modules/axe-core/axe.min.js',import.meta.url),'utf8')});
 // Actual first-party delivery/SW traffic, never route or replace app documents.
 // No Playwright request interception: Firefox can stall after refusing beforeunload
 // when interception is enabled, even if only external URLs are routed.
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 const ready=()=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));
 // The test controls the viewport. A temporarily hidden mobile bar during
 // reload must never select the permanently hidden desktop sidebar.
 const target=(page,name)=>page.locator((page.viewportSize().width<=720?'#mobileNav':'#sidebarNav')+' [data-page="'+name+'"]');
 let documents=0;
 p.on('framenavigated',frame=>{if(frame===p.mainFrame())documents++;});
 const nav=async name=>{
  const button=target(p,name);
  try{
   await button.click();
   await p.locator('#mobileNav [data-page="'+name+'"]:visible,#sidebarNav [data-page="'+name+'"]:visible').waitFor();
   assert.equal(await button.getAttribute('aria-current'),'page',name+' active in the expected navigation');
  }catch(error){
   const state=await p.evaluate(()=>({
    width:innerWidth,ready:document.readyState,mobile:matchMedia('(max-width:720px)').matches,
    indexedDB:document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'),
    dialog:!!document.querySelector('dialog[open]')
   })).catch(()=>null);
   console.error('D/P2 navigation', {engine,name,documents,viewport:p.viewportSize(),state,
    mobile:await p.locator('#mobileNav').isVisible(),sidebar:await p.locator('#sidebarNav').isVisible(),pageErrors:errors.length});
   throw error;
  }
 };
 const record=()=>p.evaluate(async base=>{const {openPortfolioDB,readUnverifiedRecord}=await import(new URL('src/atomic-storage.js',base));const db=await openPortfolioDB();try{return await readUnverifiedRecord(db);}finally{db.close();}},base);
 const nativeReload=async accept=>{
  const previousDocument=await p.evaluate(()=>performance.timeOrigin);
  const handled=p.waitForEvent('dialog',{timeout:5000}).then(async dialog=>{
   assert.equal(dialog.type(),'beforeunload');
   await dialog[accept?'accept':'dismiss']();
  });
  // Use the browser's reload command. In Firefox a script-triggered
  // location.reload() can leave the old document after dismiss-then-accept.
  const reload=p.reload({timeout:accept?15000:2000}).catch(error=>{
   // WebKit reports a refusal directly. Other engines wait for the load
   // that was cancelled. The dialog and original document are checked below.
   const refused=error.name==='TimeoutError'||error.message.includes('navigation cancelled by beforeunload dialog');
   if(accept||!refused)throw error;
   return null;
  });
  const [,response]=await Promise.all([handled,reload]);
  if(accept){assert.ok(response?.ok(),'confirmed reload received the app document');await ready();}
  const currentDocument=await p.evaluate(()=>performance.timeOrigin);
  assert.equal(currentDocument!==previousDocument,accept,'document changes only on accepted reload');
 };
 const cleanReload=async()=>{
  const unexpected=[];const handler=async d=>{unexpected.push(d.type());await d.accept();};p.on('dialog',handler);
  try{await p.reload();await ready();assert.deepEqual(unexpected,[],'clean/saved dialog must not request discard');}finally{p.off('dialog',handler);}
 };
 try{
  // Exercise selection before either bar is visible, without changing the app document.
  const probe=await ctx.newPage();
  try{
   await probe.setContent('<nav hidden id="sidebarNav"><button data-page="more">Desktop</button></nav><nav hidden id="mobileNav"><button data-page="more">Mobile</button></nav>');
   const pending=target(probe,'more');
   assert.equal(await pending.isVisible(),false);
   await probe.locator('#mobileNav').evaluate(el=>{el.hidden=false;});
   assert.equal(await pending.isVisible(),true,'390px keeps the mobile target across delayed visibility');
  }finally{await probe.close();}
  await p.goto(base);await ready();
  await p.evaluate(async base=>{
   const {blankModel,createProvider,createPosition}=await import(new URL('src/model.js',base));
   const {PortfolioStorage}=await import(new URL('src/browser-portfolio-storage.js',base));
   const m=blankModel();m.settings.autoRefresh=false;m.providers.push(createProvider({id:'provider',name:'Synthetic native navigation'}));
   m.positions.push(createPosition({id:'cash',providerId:'provider',name:'Synthetic cash',symbol:'D',kind:'cash',quantity:10,price:1},m));
   const s=new PortfolioStorage();await s.initialize();await s.save(m);s.close();
  },base);await cleanReload();const original=await record();
  console.log(engine+' D/P2 after fixture reload', {documents,width:p.viewportSize().width,revision:original.revision,
   mobile:await p.locator('#mobileNav').isVisible(),sidebar:await p.locator('#sidebarNav').isVisible(),pageErrors:errors.length});
  const cases=[
   {name:'provider',tab:'more',opener:'#addProvider',dialog:'#editDialog',field:'#providerName',open:async()=>{await p.locator('#addProvider').click();await p.locator('#providerName').fill('Synthetic unsaved provider');}},
   {name:'wizard',tab:'positions',opener:'#addWizard',dialog:'#wizardDialog',field:'#wizardName',open:async()=>{await p.locator('#addWizard').click();await p.locator('#wizardManual').click();await p.locator('#wizardName').fill('Synthetic unsaved asset');}},
   {name:'booking',tab:'bookings',opener:'#addBooking',dialog:'#editDialog',field:'[name=quantity]',open:async()=>{await p.locator('#addBooking').click();await p.locator('[name=quantity]:visible').fill('12');}}
  ];
  const scans=[];
  for(const c of cases){
   await nav(c.tab);await c.open();
   const value=()=>p.locator(c.field).inputValue();
   const before=await value();await nativeReload(false);
   assert.ok(await p.locator(c.dialog).isVisible(),c.name+' rejected reload preserves dialog');assert.equal(await value(),before);
   assert.deepEqual(await record(),original,'native rejection does not persist draft');
   const reject=p.waitForEvent('dialog');p.once('dialog',d=>d.dismiss());await p.keyboard.press('Escape');assert.equal((await reject).type(),'confirm');assert.equal(await value(),before);
   for(const width of [320,390,430,768,1024,1440]){
    await p.setViewportSize({width,height:560});
    await p.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    const violations=await p.evaluate(async()=> (await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
    assert.deepEqual(violations,[],c.name+' '+width);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));scans.push({form:c.name,width,height:560,status:'PASS'});
   }
   p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');await p.locator(c.dialog).waitFor({state:'hidden'});
   assert.equal(await p.evaluate(()=>document.activeElement.id),c.opener.slice(1),'discard restores opener focus');
   await cleanReload();assert.deepEqual(await record(),original);
   await nav(c.tab);await c.open();await nativeReload(false);await nativeReload(true);
   assert.equal(await p.locator(c.dialog).isVisible(),false,'confirmed native discard actually leaves the document');
   assert.deepEqual(await record(),original,'accepted discard stores no draft');
   console.log(engine+': '+c.name+' native reload reject/accept, unchanged IDB, local Escape reject/accept/focus, six-width full Axe PASS');
  }
  await nav('more');await p.locator('#addProvider').click();await cleanReload();
  await nav('positions');await p.locator('#addWizard').click();await cleanReload();
  await nav('bookings');await p.locator('#openCSVImport').click();await cleanReload();
  await nav('more');await p.locator('#addProvider').click();await p.locator('#providerName').fill('Synthetic saved provider');await p.locator('#saveDialog').click();await p.locator('#editDialog').waitFor({state:'hidden'});
  const saved=await record();assert.ok(JSON.parse(saved.raw).providers.some(x=>x.name==='Synthetic saved provider'));await cleanReload();assert.deepEqual(await record(),saved);
  assert.deepEqual(errors,[]);report.engines.push({engine,result:'PASS',scans,checks:['native reload rejection retains draft','accepted reload exits','local Escape reject/accept/focus','clean three forms no warning','saved no warning/exact persistence','no draft persistence']});
  console.log(engine+': bounded D/P2 PASS; no cross-origin warning guarantee asserted');
 }finally{writeFileSync('artifacts/gates/dialog-native-navigation.json',JSON.stringify(report,null,2)+'\n');await ctx.close();await browser.close();}
}
