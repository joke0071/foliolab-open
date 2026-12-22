// From the repository root with Playwright and Chromium available:
// 1. Explicit online preparation, once per checkout (origin = FolioLab Open):
// git fetch --no-tags --no-recurse-submodules --depth=1 origin b501f29603e94b528c68098346bc3935bc31db06:refs/foliolab/tests/screenshot-727
// 2. Offline run. The test verifies the pinned commit and all inputs before launch:
// SETUP_BINARY="$(command -v chromium)" node tests/browser-screenshot-host.mjs
// The pinned adapter is synthetic. W07 uses the real wizard, storage and restore.
import {verifyW07} from './w07-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replayJournalQuantities} from '../src/transactions.js';
import {parseFlatexNativeCSV} from '../src/flatex-native.js';
import {inspectNativeFlatexSourceIdentities} from '../src/import-identity.js';
import {priorFlatexBindings,reviewNativeFlatexBindings} from '../src/flatex-native-ui.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {execFileSync} from 'node:child_process';

const origin='https://preview.invalid';
const offline='b501f29603e94b528c68098346bc3935bc31db06';
const ref='refs/foliolab/tests/screenshot-727';
// Partial clones must not fetch missing blobs implicitly.
const localGit=(...args)=>execFileSync('git',args,{
 encoding:'utf8',stdio:['ignore','pipe','pipe'],
 env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'',GIT_NO_REPLACE_OBJECTS:'1'}
});
const inputs=new Map();
let problem='Lokaler Test-Ref '+ref+' fehlt oder ist nicht lesbar.';
try{
 const actual=localGit('rev-parse','--verify',ref+'^{commit}').trim();
 if(actual!==offline){
  console.error('Falscher Stand für #727. Erwartet '+offline+', gefunden '+actual+'. Test abgebrochen.');
  process.exit(1);
 }
 const modules=['index','transport','web-selection','normalize','contract','compare'];
 for(const path of ['tests/fixtures/screenshot-v1.json',...modules.map(name=>'packages/screenshot-preview/'+name+'.js')]){
  problem='Testdatei '+path+' fehlt oder ist nicht lesbar.';
  inputs.set(path,localGit('cat-file','blob',offline+':'+path));
 }
}catch{
 console.error(problem+' Benötigt wird #727 bei '+offline+'.');
 console.error('Vorbereitung im Repository-Stamm mit folgendem Befehl');
 console.error('git fetch --no-tags --no-recurse-submodules --depth=1 origin '+offline+':'+ref);
 process.exit(1);
}
// #727 exposes only close(). Add a read-only test port to the pinned
// in-memory module. The selection belongs to the real busy controller,
// including post-normalization removals. Expose only an abort signal and IDs/status.
const chooserPath='packages/screenshot-preview/web-selection.js';
const closePort=" return {close(){\n  discard('');";
const chooser=inputs.get(chooserPath);
assert.equal(chooser.split(closePort).length,2,'Expected the pinned #727 chooser');
// In this host #727 owns selection and progress only. Replace its standalone
// proposal renderer in memory, before it can emit even a transient result.
const resultsStart=chooser.indexOf('  if(state.items.length)add(rows,');
const resultsEnd=chooser.indexOf('\n }',resultsStart);
assert.ok(resultsStart>0&&resultsEnd>resultsStart&&resultsEnd<chooser.indexOf(closePort));
const selectionOnly=chooser.slice(0,resultsStart)+`
  if(state.images.some(item=>item.status==='done'))
   add(rows,'p','Zuordnung offen. Für diese Auswahl gibt es keinen Bestandsvergleich.');`+chooser.slice(resultsEnd);
inputs.set(chooserPath,selectionOnly.replace(closePort,` return {
  selection(){
   const batch=current;
   if(!batch?.session||!live(batch))return;
   const {busy,locked,images}=batch.session.view();
   if(!busy||!locked||images.length!==batch.images.length)return;
   return {generation:batch.controller.signal,images:images.map(({image,status})=>({
    image,status,source:batch.images[image-1].image
   }))};
  },
  close(){
  discard('');`));

// Observe only the host's successful binding branch in the in-memory test
// copy. receive() also returns true for warnings. Never infer a match from HTML.
const setup=readFileSync('src/setup-ui.js','utf8');
const success=' const title={changed:';
assert.equal(setup.split(success).length,2);
const observedSetup=setup.replace(success,' matched=view;\n'+success)+`
let matched;
export function takeMatch(){const result=matched;matched=null;return result;}
`;

const {chromium}=await import('playwright');
const fromDraft=path=>inputs.get(path);
const {cases}=JSON.parse(fromDraft('tests/fixtures/screenshot-v1.json'));
const fixture=id=>cases.find(c=>c.id===id).response;
// Independent, already established January and February baselines. The
// February proposal is never committed to produce the March test.
const february=structuredClone(fixture('newBalance'));
february.rows[0].date=fixture('priceOnly').rows[0].date;
february.rows[0].price=fixture('mixed').rows[0].price;
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',
 svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking']});
try{
 await verifyW07(browser,{inputs,origin,types,fixture,observedSetup});
 for(const width of [320,390])for(const scenario of ['default','positions','empty','balance','quote','twins','restored','unbound','no-port']){
  const injected=!['default','positions'].includes(scenario);
  const twins=['twins','restored','unbound'].includes(scenario);
  const quote=scenario==='quote',filled=twins||quote||scenario==='balance'||scenario==='positions';
  const page=await browser.newPage({viewport:{width,height:820},isMobile:true,hasTouch:true,offline:true,serviceWorkers:'block'});
  page.setDefaultTimeout(7000);
  const errors=[],unexpected=[],prompts=[];
  let discard=false,source=null;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{prompts.push(d.message());return discard?d.accept():d.dismiss();});
  await page.route('**/*',route=>{
   const r=route.request(),u=new URL(r.url()),path=u.pathname.slice(1)||'index.html';
   if(u.origin===origin&&r.method()==='GET'&&!r.postData()){
    const js={contentType:types.js};
    if(injected&&path==='src/setup-ui.js'&&u.search==='?original')return route.fulfill({...js,body:observedSetup});
    if(!u.search){
     if(injected&&path==='w07-etf-proof.js')return route.fulfill({...js,path:'tests/w07-etf-proof.mjs'});
     if(path==='seed')return route.fulfill({contentType:types.html,body:'<!doctype html><title>Fixture</title>'});
     // Synthetic local evidence, fixed before startup and independent of
     // the selected target, the image response and all page controls.
     if(injected&&path==='fixture-source.js'){
      const binding=scenario==='unbound'?null:source;
      return route.fulfill({...js,body:'export default Object.freeze('+JSON.stringify(binding)+');'});
     }
     if(injected&&path==='src/setup-ui.js')return route.fulfill({...js,path:'tests/screenshot-host-fixture.mjs'});
     if(injected&&path.startsWith('packages/screenshot-preview/')&&inputs.has(path))
      return route.fulfill({...js,body:scenario==='no-port'&&path===chooserPath?chooser:fromDraft(path)});
    }
    if(!u.search&&
       /^(index\.html|styles\.css|manifest\.webmanifest|src\/[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
     return route.fulfill({path,contentType:types[path.split('.').at(-1)]});
   }
   unexpected.push(r.method()+' '+u.pathname);
   return route.abort();
  });
  if(filled){
   await page.goto(origin+'/seed');
   source=await page.evaluate(async({row,twins,restore})=>{
    const {backup,safeImport,createAccount}=await import('/src/model.js');
    const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
    const {prepareHoldings}=await import('/src/setup-holdings.js');
    const s=new PortfolioStorage(),blank=await s.initialize({deferNew:true});
    const {draft}=prepareHoldings(blank,{date:row.date,rows:[
     {...row,quantity:row.quantity.exact,price:row.price.exact,reported:row.reported?.exact||''},
     {type:'etf',account:row.account,name:'Zweitfonds',currency:'EUR',quantity:'5',price:'7'}
    ]});
    draft.settings.autoRefresh='off';
    const {id:positionId,accountId,providerId,isin}=draft.positions[0];
    if(twins)draft.accounts.push(createAccount({...draft.accounts[0],id:'different-depot'},draft));
    const seed=restore?safeImport(JSON.parse(backup(draft,{includeHistory:true}))):draft;
    await s.save(seed);s.close();
    return {positionId,accountId,providerId,isin};
   },{row:quote?february.rows[0]:fixture('mixed').rows[0],twins,restore:scenario==='restored'});
  }
  await page.addInitScript(answer=>{
   window.probe={answer,revision:0,calls:[],selections:[],events:[],attempts:[],commits:0,replies:0,writes:[]};
   for(const key of ['add','put','delete','clear']){
    const original=IDBObjectStore.prototype[key];
    IDBObjectStore.prototype[key]=function(...args){
     if(this.name==='records'){window.probe.writes.push(key);throw Error('Read-only');}
     return original.apply(this,args);
    };
   }
  },scenario==='balance'?february:fixture('newBalance'));
  await page.goto(origin+'/');
  await page.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length>0);
  const read=()=>page.evaluate(async()=>{
   const {openPortfolioDB}=await import('/src/atomic-storage.js'),db=await openPortfolioDB();
   try{
    const req=db.transaction('records').objectStore('records').getAll();
    const records=await new Promise((ok,fail)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);});
    return {records,local:{...localStorage}};
   }finally{db.close();}
  });
  const before=await read();
  if(filled){
   const model=JSON.parse(before.records.find(r=>r?.raw)?.raw);
   if(twins){
    assert.deepEqual(model.accounts.map(a=>[a.id,a.name]),[[source.accountId,'Depot A'],['different-depot','Depot A']]);
    assert.ok(model.positions.every(p=>p.accountId===source.accountId));
   }
   assert.deepEqual(model.positions.map(p=>[p.name,p.quantityExact,p.priceExact]),
    [['Testfonds',quote?'12':'10','50'],['Zweitfonds','5','7']]);
  }
  assert.equal(Boolean(before.records.length),Boolean(filled));
  const make=async w=>({name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await page.evaluate(async width=>{
   const canvas=new OffscreenCanvas(width,24);
   canvas.getContext('2d').fillRect(0,0,width,24);
   return [...new Uint8Array(await (await canvas.convertToBlob({type:'image/jpeg'})).arrayBuffer())];
  },w))});
  const excluded=await make(64),selected=await make(4096);
  const el=s=>page.locator(s),dialog=el('#editDialog[open] #setupDialog');
  const comparison=dialog.locator('#setupComparison');
  const panel=dialog.locator('[data-offline-selection]');
  const button=name=>panel.getByRole('button',{name,exact:true});
  const send=button('Mit OpenAI auslesen');
  const field=name=>dialog.locator('[name='+name+']');
  const action=key=>dialog.locator('[data-setup='+key+']');
  const calls=()=>page.evaluate(()=>window.probe.calls);
  const fits=async()=>{
   assert.equal(await el('dialog[open]').count(),1);
   assert.ok(await dialog.evaluate(d=>[document.documentElement,d.closest('dialog'),d].every(x=>x.scrollWidth<=x.clientWidth+1)));
  };
  if(filled)await el('#mobileNav [data-page=positions]').tap();
  if(!injected&&filled){
   await open();
   assert.equal(await dialog.locator('input[type=file],#setupComparison,[data-offline-selection]').count(),0);
   assert.equal(await el('#setupType').count(),1);
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  }
  if(!injected&&!filled){
   await el('#dashboardAddAsset').tap();await fits();
   assert.deepEqual(await dialog.locator('button:visible').evaluateAll(bs=>bs.map(b=>b.dataset.setup)),['cancel','csv']);
   assert.equal(await panel.count(),0);assert.equal(await comparison.count(),0);
   assert.equal(await field('images').count(),1);
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   assert.ok(await el('#dashboardAddAsset').evaluate(n=>n===document.activeElement));
   await el('#dashboardAddAsset').tap();
   const [csv]=await Promise.all([page.waitForEvent('filechooser'),action('csv').tap()]);
   assert.equal(await csv.element().getAttribute('id'),'csvFile');
   await el('#cancelDialog').tap();
  }
  if(!injected){
   assert.deepEqual(await read(),before);
   assert.deepEqual(await page.evaluate(()=>[window.probe.writes,window.probe.calls]),[[],[]]);
   assert.deepEqual({errors,unexpected},{errors:[],unexpected:[]});
   console.log('PASS',width,scenario,'normal startup, unchanged setup, no preview, writes or external requests');
   await page.close();continue;
  }
  async function open(accountId){
   if(filled){
    await el('#addWizard').tap();
    if(accountId){
     if(!await el('#wizardAccount').count())await el('#wizardStorageEdit').tap();
     await el('#wizardAccount').selectOption(accountId);
    }
    await el('#wizardHoldings').tap();
   }else await el('#dashboardAddAsset').tap();
   await (injected?panel:dialog).waitFor();
   await fits();
   assert.equal(await send.count(),0);
  }
  async function pick(files){
   const chooser=page.waitForEvent('filechooser');
   if(filled)await button('Bilder auswählen').press('Enter');
   else await field('images').tap();
   await (await chooser).setFiles(files);
  }
  async function close(){
   discard=true;
   await action('cancel').tap();await dialog.waitFor({state:'hidden'});
   discard=false;
  }
  const changeSummary=text=>panel.locator('#selection').evaluate((summary,text)=>{
   const change=()=>{const strong=summary.querySelector('strong');if(strong)strong.textContent=text;};
   new MutationObserver(change).observe(summary,{childList:true});
   change();
  },text);
  const replay=index=>page.evaluate(i=>window.probe.attempts.at(i)(window.probe.lastView),index);
  const choose=()=>page.evaluate(()=>{
   const {choose,lastView}=window.probe;
   return choose(lastView,true,lastView.items[0].row.date);
  });
  const observation=()=>page.evaluate(()=>window.probe.observation());
  const alert=dialog.locator('[role=alert]');
  if(scenario==='no-port'){
   // Unmodified #727 lacks the getter. Neither file count nor a plausible
   // single-image notice can substitute for controller evidence.
   await open();await pick([selected]);await send.press('Enter');
   await panel.getByText(/fehlgeschlagen/).waitFor();
   assert.equal(await action('suggest-0').count(),0);
   assert.deepEqual(await calls(),[]);
   await close();
  }
  if(scenario==='twins'||scenario==='restored'){
   // Let #727 itself start a real two-image simulation. Hold the first
   // response across replacement, or the second across a depot/revision
   // change. Both old files and the replacement share the same filename.
   const reopen=scenario==='restored';
   assert.equal(excluded.name,selected.name);
   await open(reopen?'different-depot':source.accountId);
   await page.evaluate(answer=>{window.probe.answer=answer;window.probe.delay=true;},fixture('priceOnly'));
   const resume=()=>page.evaluate(()=>{window.probe.resume();delete window.probe.resume;});
   await pick([excluded,selected]);await send.press('Enter');
   await page.waitForFunction(()=>!!window.probe.resume);
   if(reopen){
    await resume();
    await page.waitForFunction(()=>window.probe.replies===1&&!!window.probe.resume);
    await close();
    await page.evaluate(()=>window.probe.revision++);
    await open(source.accountId);
   }
   await el('#setupType').selectOption('etf');
   await field('name').fill('Manuell');await field('quantity').fill('13');await field('price').fill('42');
   await page.evaluate(answer=>{window.probe.answer=answer;window.probe.delay=false;},fixture('newBalance'));
   discard=true;await pick([selected]);discard=false;
   await send.waitFor();
   if(!reopen)assert.match(prompts.at(-1),/Bildauswahl verwerfen/);
   await page.waitForFunction(()=>window.probe.events.includes('aborted'));
   assert.equal(await comparison.innerText(),'');
   await send.press('Enter');
   const result=comparison.getByText(/10 → 12 · Differenz \+2/);
   await result.waitFor();
   const accepted=await comparison.innerText();
   assert.match(accepted,/2025-03-31.*2025-01-31.*50 → 51 EUR/s);
   const visible=await comparison.locator('details').elementHandle();
   const trace=()=>page.evaluate(()=>{const {events,selections,calls,replies}=window.probe;
    return [events,selections,calls.map(c=>c[1]),replies];});
   const expected=reopen?[['ok','aborted','ok'],[[1,2],[1,2],[1]],[1,2,1]]:[['aborted','ok'],[[1,2],[1]],[1,1]];
   const replies=reopen?2:1;
   assert.deepEqual(await trace(),[...expected,replies]);
   await resume(); // Old mock completes only after the new comparison is visible.
   await page.waitForFunction(n=>window.probe.replies===n,replies+1);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.deepEqual(await trace(),[...expected,replies+1]);
   assert.ok(await visible.evaluate(d=>d.isConnected&&d.open));
   assert.ok(await result.isVisible()&&await button('Bilder auswählen').isVisible());
   assert.equal(await comparison.innerText(),accepted);
   assert.equal(await panel.getByText(/Zuordnung offen|Bisher → Neu/).count(),0);
   assert.equal(await field('quantity').inputValue(),'13');
   assert.equal(await field('price').inputValue(),'42');
   assert.deepEqual(await read(),before);
   // The late batch cannot reissue its old date, even if selected now.
   assert.equal(await page.evaluate(()=>window.probe.choose(window.probe.lastView,true,'2025-02-28')),'open');
   assert.equal(await choose(),'observed');
   assert.deepEqual(await observation(),[1,'2025-03-31','12','51']);
   await fits();await close();
   assert.equal(await choose(),'open'); // closed step
   console.log('PASS',width,'late batch after accepted single',reopen?'changed depot and revision':'same draft');
  }
  if(twins){
   // Both cases used to leak the other depot's delta inside the shadow
   // root even though the setup comparison itself remained empty.
   for(const multi of ['two images','two rows']){
    const answer=structuredClone(fixture('newBalance'));
    if(multi==='two rows')answer.rows.push({...answer.rows[0],
     box:[10,300,980,450],name:'Anderer Fonds',isin:'XX0000000028'});
    await page.evaluate(answer=>{window.probe.answer=answer;window.probe.lastView=null;},answer);
    await open(scenario==='unbound'?source.accountId:'different-depot');
    await el('#setupType').selectOption('etf');
    await field('name').fill('Manuell');await field('quantity').fill('13');await field('price').fill('42');
    const files=multi==='two images'?[excluded,selected]:[selected];
    await pick(files);await send.press('Enter');
    await panel.getByText(new RegExp('Bild '+files.length+' .*ausgewertet')).waitFor();
    await panel.getByText(/Zuordnung offen/).waitFor();
    assert.doesNotMatch(await panel.evaluate(root=>root.shadowRoot.textContent),
     /Bisher → Neu|Differenz|Menge laut Bild|10 → 12|Testfonds|Anderer Fonds|612/);
    assert.equal(await comparison.innerText(),'');
    assert.equal(await page.evaluate(()=>window.probe.lastView),null);
    assert.equal(await action('suggest-0').count(),0);
    assert.equal(await field('name').inputValue(),'Manuell');
    assert.equal(await field('quantity').inputValue(),'13');
    assert.equal(await field('price').inputValue(),'42');
    await fits();await close();
    console.log('PASS',width,scenario,multi,'neutral chooser, manual input retained');
   }
   await page.evaluate(answer=>{window.probe.answer=answer;},fixture('newBalance'));
  }
  if(twins||scenario==='no-port'){
   for(const id of twins?['different-depot',source.accountId]:[]){
    await open(id);await pick([selected]);await send.press('Enter');
    if(id!==source.accountId||scenario==='unbound'){
     await comparison.getByText(/Depotzuordnung offen/).waitFor();
     assert.equal(await choose(),'open');
     assert.equal(await comparison.locator('details').count(),0);
     assert.doesNotMatch(await dialog.innerText(),/10 → 12|Differenz|Bestandsänderung|612/);
     assert.equal(await panel.getByText(/Bisher → Neu/).count(),0);
    }else{
     await comparison.getByText(/10 → 12 · Differenz \+2/).waitFor();
     assert.equal(await comparison.locator('details').count(),1);
    }
    assert.equal(await action('suggest-0').count(),0);
    assert.equal(await action('review').count(),0);
    await fits();await close();
   }
   assert.deepEqual(await read(),before);
   assert.deepEqual(await page.evaluate(()=>[window.probe.writes,window.probe.commits]),[[],0]);
   assert.deepEqual({errors,unexpected},{errors:[],unexpected:[]});
   console.log('PASS',width,scenario,twins?'same labels, selected depot ID and independent source binding':'no controller proof, no handoff');
   await page.close();continue;
  }
  if(quote){
   await open();
   await el('#setupType').selectOption('etf');
   await field('name').fill('Manuell');await field('quantity').fill('13');await field('price').fill('42');
   await pick([selected]);await send.tap();
   await comparison.getByText(/Nur Kursänderung/).waitFor();
   assert.match(await comparison.innerText(),/2025-03-31.*2025-02-28.*12 → 12 · Differenz 0.*Kurs · 50 → 51 EUR/s);
   assert.match(await comparison.innerText(),/Nicht im Bild · 1 unverändert/);
   assert.equal(await field('date').inputValue(),'2025-02-28');
   assert.equal(await field('quantity').inputValue(),'13');
   assert.equal(await field('price').inputValue(),'42');
   assert.equal(await action('suggest-0').count(),0);
   await fits();await action('review').tap();await field('approved').waitFor();
   assert.match(await dialog.innerText(),/Manuell.*13 × 42 EUR/s);
   assert.doesNotMatch(await dialog.innerText(),/12 × 51 EUR/);
   await field('approved').evaluate(b=>{b.disabled=false;b.checked=true;});
   for(const key of ['depot','sources']){
    await action(key).evaluate(b=>{b.disabled=false;b.click();});
    assert.match(await alert.innerText(),/Nur Vorschau/);
   }
   await action('back').tap();
   assert.match(await comparison.innerText(),/Nur Kursänderung/);
   await close();
   assert.deepEqual(await read(),before);
   assert.deepEqual(await page.evaluate(()=>[window.probe.writes,window.probe.commits]),[[],0]);
   assert.deepEqual({errors,unexpected},{errors:[],unexpected:[]});
   console.log('PASS',width,'Positions quote only, independent February baseline, manual edits, forced submit blocked');
   await page.close();continue;
  }
  await open();
  await pick([excluded,selected]);await button('Bild 1 entfernen').tap();
  await panel.locator('#notice').filter({hasText:/Simulation ohne Versand.*1 Bild .*OpenAI.*0,05 USD/}).waitFor();
  const retained=await panel.locator('#selection').innerText();
  await pick([]); // empty FileList, then the native cancel event
  await (filled?panel.locator('input[type=file]'):field('images')).dispatchEvent('cancel');
  assert.equal(await panel.locator('#selection').innerText(),retained);
  await pick([excluded]);assert.match(prompts.at(-1),/Bildauswahl verwerfen/);
  assert.equal(await panel.locator('#selection').innerText(),retained);
  if(!filled){
   await dialog.locator('summary').tap();await el('#setupType').selectOption('flex');
   await field('quantity').fill('33');
   await action('csv').tap();
   assert.equal(await field('quantity').inputValue(),'33');
  }
  await button('Abbrechen').press('Enter');
  assert.match(prompts.at(-1),/Bildauswahl verwerfen/);
  assert.equal(await panel.locator('#selection').innerText(),retained);
  const count=prompts.length;
  await page.keyboard.press('Escape');
  assert.equal(prompts.length,count+1);assert.match(prompts.at(-1),/verwerfen/);
  assert.equal(await panel.locator('#selection').innerText(),retained);
  assert.deepEqual(await calls(),[]);await fits();
  // Display strings cannot grant or deny a handoff.
  await changeSummary('Auswahl');
  // Tap the same screen position twice, including after DOM replacement.
  await send.scrollIntoViewIfNeeded();
  const box=await send.boundingBox();
  for(let i=0;i<2;i++)await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
  if(filled){
   await comparison.getByText(/Bisher → Neu · 10 → 12 · Differenz \+2/).waitFor();
   assert.match(await comparison.innerText(),/Flatex · Depot A.*2025-02-28.*2025-01-31.*Teilbild.*Nicht im Bild · 1 unverändert/s);
   assert.equal(await comparison.locator('details').count(),1);
   assert.equal(await field('date').inputValue(),'2025-01-31');
   assert.equal(await action('suggest-0').count(),0);
   assert.equal(await action('review').count(),0);
  }else{
   await action('suggest-0').waitFor();
   assert.equal(await replay(-1),false);
   assert.equal(await field('quantity').count(),1);
   assert.equal(await field('date').inputValue(),'');
   assert.equal(await dialog.locator('figcaption').innerText(),'Bild 1 · Flatex · 2025-03-31');
   await action('suggest-0').tap();
   assert.equal(await field('date').inputValue(),'2025-03-31');
   assert.equal(await dialog.locator('[data-row="0"] [name=quantity]').inputValue(),'33');
   assert.equal(await dialog.locator('[data-row="1"] [name=quantity]').inputValue(),'12');
   assert.equal(await field('quantity').first().inputValue(),'12');
   assert.equal(await field('quantity').last().inputValue(),'33');
   await action('drop').tap();
   assert.match(await alert.innerText(),/zuerst die zugehörige Position entfernen/);
   await field('date').fill('2025-04-10');
   await action('review').tap();
   assert.match(await alert.innerText(),/Stichtag und Bilddatum weichen ab/);
   assert.equal(await field('quantity').last().inputValue(),'33');
   await field('date').fill('2025-03-31');
   await action('review').tap();await field('approved').waitFor();
   assert.match(await dialog.innerText(),/Testfonds.*Bild 1 · Zeile 1.*12 × 51/s);
   assert.match(await dialog.innerText(),/Bild 1 · Zeile 1 · 2025-03-31/);
   assert.match(await dialog.innerText(),/Flexkonto.*Manuelle Eingabe.*33 EUR/s);
   assert.ok(await action('depot').isDisabled()&&await action('sources').isDisabled());
   assert.ok(await field('approved').isDisabled());
   await field('approved').evaluate(b=>{b.disabled=false;b.checked=true;});
   for(const key of ['depot','sources']){
    await action(key).evaluate(b=>{b.disabled=false;b.click();});
    assert.match(await alert.innerText(),/Nur Vorschau/);
   }
  }
  const accepted=[1,1,[],2048,12,'omit'];
  assert.deepEqual(await calls(),[accepted]);
  assert.deepEqual(await page.evaluate(()=>window.probe.selections),[[2]]);
  await fits();await close();

  // A replacement invalidates the old consent. The mock ignores cancellation
  // on purpose, so even a late successful reply must not affect a new step.
  await open();await pick([excluded]);await send.waitFor();
  const old=await send.elementHandle();
  discard=true;await pick([selected]);await send.waitFor();
  // Re-select the same file. Replacement must not append another image.
  await pick([selected]);discard=false;await send.waitFor();
  assert.match(await panel.locator('#selection').innerText(),/1 ausgewählt · 1 in der Vorschau/);
  assert.equal(await replay(-2),false);
  assert.equal(await action('suggest-0').count(),0);
  await old.evaluate(b=>b.click());assert.equal((await calls()).length,1);
  await page.evaluate(()=>{window.probe.delay=true;});
  await send.tap();await page.waitForFunction(()=>!!window.probe.resume);
  await close();await open();
  await page.evaluate(()=>{window.probe.resume();delete window.probe.resume;});
  await page.waitForFunction(()=>window.probe.replies===2);
  assert.equal(await replay(-1),false);
  assert.equal(await send.count(),0);assert.equal(await action('suggest-0').count(),0);
  assert.ok(await page.evaluate(()=>window.probe.events.includes('aborted')));
  if(filled)assert.equal(await comparison.innerText(),'');

  await pick([selected]);await send.tap();await page.waitForFunction(()=>!!window.probe.resume);
  await page.evaluate(()=>{window.probe.revision++;window.probe.resume();});
  await page.waitForFunction(()=>window.probe.events.includes('stale'));
  await panel.getByText(/Daten geändert/).waitFor();
  if(filled)assert.equal(await comparison.innerText(),'');
  assert.equal(await replay(-1),false);
  assert.equal(await action('suggest-0').count(),0);
  assert.deepEqual(await calls(),[accepted,accepted,accepted]);
  await close();
  // A stale notice must also fail before the first simulated attempt.
  await open();await pick([selected]);await send.waitFor();
  await page.evaluate(()=>window.probe.revision++);
  await send.tap();await panel.getByText(/Daten geändert/).waitFor();
  assert.deepEqual(await calls(),[accepted,accepted,accepted]);
  assert.deepEqual(await page.evaluate(()=>window.probe.events),['ok','aborted','stale']);
  await close();

  // Replace an in-flight selection. A late reply must not grant consent
  // for the new selection or populate the host.
  await page.evaluate(()=>{delete window.probe.resume;});
  await open();await pick([excluded]);await send.tap();
  await page.waitForFunction(()=>!!window.probe.resume);
  discard=true;await pick([selected]);discard=false;
  await send.waitFor();
  await page.evaluate(()=>{window.probe.resume();window.probe.delay=false;});
  await page.waitForFunction(()=>window.probe.replies===4);
  assert.equal(await replay(-2),false);
  assert.equal(await action('suggest-0').count(),0);
  assert.ok(await send.isEnabled());
  if(filled)assert.equal(await comparison.innerText(),'');
  assert.deepEqual((await calls()).slice(3),[[1,1,[],64,24,'omit']]);
  await close();

  if(!filled){
   // Reuse the last valid comparison on another selection before consent.
   await open();await pick([selected]);await send.waitFor();
   const count=(await calls()).length;
   assert.equal(await page.evaluate(()=>{
    const copy=structuredClone(window.probe.lastView);
    copy.items[0].row.quantity.exact='99';
    return window.probe.attempts.at(-1)(copy);
   }),false);
   assert.equal(await replay(-1),false);
   assert.equal((await calls()).length,count);
   assert.equal(await action('suggest-0').count(),0);

   // Deliver directly while the adapter holds this selection's genuine
   // validated comparison. Matching flags, totals or identity alone fail.
   await page.evaluate(()=>{window.probe.holdDelivery=true;window.probe.lastView=null;});
   await send.tap();await page.waitForFunction(()=>!!window.probe.lastView);
   assert.deepEqual(await page.evaluate(()=>{
    const view=window.probe.lastView,deliver=window.probe.attempts.at(-1);
    const copy=structuredClone(view);
    const identical=deliver(copy);
    copy.items[0].row.quantity.exact='99';
    return [identical,deliver(copy)];
   }),[false,false]);
   assert.equal(await action('suggest-0').count(),0);
   assert.equal(await replay(-1),true);
   assert.equal(await replay(-1),false);
   await action('suggest-0').tap();
   assert.equal(await field('quantity').inputValue(),'12');
   await close();

   // On an independent selection mutate the genuine object before its
   // very first delivery. A spent callback cannot mask this assertion.
   await page.evaluate(()=>{window.probe.lastView=null;});
   await open();await pick([selected]);await send.tap();
   await page.waitForFunction(()=>!!window.probe.lastView);
   assert.deepEqual(await page.evaluate(()=>{
    const view=window.probe.lastView,deliver=window.probe.attempts.at(-1);
    const [item]=view.items;
    item.row.quantity.exact='99';
    return [deliver(view),view.validated,item.row.quantity.raw,
     item.row.quantity.exact,item.row.price.exact,item.value,view.sums[0].value];
   }),[false,1,'12','99','51','612','612']);
   assert.equal(await action('suggest-0').count(),0);
   assert.equal(await action('review').count(),0);
   assert.equal(await field('date').inputValue(),'');
   await close();

   // A fresh, unchanged result is still usable. Later selections cannot
   // replace explicit corrections or the separate manual position.
   await page.evaluate(()=>{window.probe.holdDelivery=false;});
   await open();await pick([selected]);await send.tap();
   await action('suggest-0').tap();await action('review').tap();
   assert.match(await dialog.innerText(),/Bild 1 · Zeile 1 · 2025-03-31.*12 × 51 EUR.*612/s);
   await action('back').tap();
   await field('quantity').fill('13');await field('price').fill('42');
   await dialog.locator('summary').tap();await el('#setupType').selectOption('flex');
   await field('quantity').last().fill('42');
   await pick([excluded]);await send.tap();
   await panel.getByText(/Bild 1 .*ausgewertet/).waitFor();
   assert.equal(await action('suggest-0').count(),0);
   assert.equal(await field('quantity').first().inputValue(),'13');
   assert.equal(await field('price').inputValue(),'42');
   assert.equal(await field('quantity').last().inputValue(),'42');
   await action('review').tap();
   assert.match(await dialog.innerText(),/13 × 42 EUR.*546/s);
   assert.match(await dialog.innerText(),/Manuelle Eingabe.*42 EUR/s);
   assert.ok(await action('depot').isDisabled()&&await action('sources').isDisabled());
   await fits();await close();

   // Two files with the same filename, a gap in the first file and an overlap across files.
   const answer=fixture('newBalance'),[fund]=answer.rows;
   const second={...fund,box:[10,500,980,650],name:'Zweitfonds',isin:'XX0000000028'};
   const uncertain={...fund,box:[10,260,980,420],name:'Offen',isin:'XX0000000036',uncertain:['quantity']};
   const duplicate={...fund,box:[10,700,980,900],name:'Doppelt',isin:'XX0000000044'};
   const third={...fund,name:'Drittfonds',isin:'XX0000000051'};
   await open();
   await dialog.locator('summary').tap();await el('#setupType').selectOption('flex');
   await field('quantity').fill('33');
   const start=(await calls()).length;
   await page.evaluate(answers=>Object.assign(window.probe,{answers,delay:true,resume:null}),[
    {...answer,rows:[fund,uncertain,second,duplicate]},{...answer,rows:[third,duplicate]}
   ]);
   await pick([excluded,selected]);await send.waitFor();
   assert.equal((await calls()).length,start);
   await send.tap();await page.waitForFunction(()=>!!window.probe.resume);
   const release=()=>page.evaluate(()=>{window.probe.resume();window.probe.resume=null;});
   await release();await page.waitForFunction(()=>!!window.probe.resume);
   assert.equal(await dialog.locator('figure').count(),0);
   assert.equal(await replay(-1),false);
   await release();
   const cards=dialog.locator('#setupImages'),suggestions=cards.locator('[data-setup^="suggest-"]');
   await suggestions.first().waitFor();await fits();
   assert.equal(await suggestions.count(),3);
   assert.match(await cards.innerText(),/Zeile 2 · Angaben prüfen/);
   assert.equal((await cards.innerText()).match(/Überschneidung klären/g)?.length,2);
   assert.equal(await field('quantity').inputValue(),'33');
   assert.equal(await replay(-1),false);
   for(let i=3;i>0;i--){
    await suggestions.first().tap();
    assert.equal(await suggestions.count(),i-1);
   }
   const checkReview=async quantity=>{
    await action('review').tap();await field('approved').waitFor();await fits();
    assert.equal(await dialog.locator('[data-row]').count(),4);
    const text=await dialog.innerText();
    assert.match(text,/Testfonds.*Bild 1 · Zeile 1.*12 × 51 EUR/s);
    assert.match(text,new RegExp('Zweitfonds.*Bild 1 · Zeile 3.*'+quantity+' × 51 EUR','s'));
    assert.match(text,/Drittfonds.*Bild 2 · Zeile 1.*12 × 51 EUR/s);
    assert.match(text,/Manuelle Eingabe.*33 EUR/s);
    assert.doesNotMatch(text,/Doppelt|XX0000000036|XX0000000044/);
    assert.ok(await field('approved').isDisabled()&&await action('depot').isDisabled()&&await action('sources').isDisabled());
   };
   await checkReview('12');await action('back').tap();
   assert.equal(await suggestions.count(),0);
   const row=dialog.locator('fieldset').filter({hasText:'Bild 1 · Zeile 3'});
   await row.locator('[name=quantity]').fill('17');
   await checkReview('17');await close();
   assert.deepEqual((await calls()).slice(start).map(c=>c[1]),[1,2]);
   assert.deepEqual(await read(),before);
   await page.evaluate(()=>{delete window.probe.answers;window.probe.delay=false;});
   console.log('PASS',width,'one complete batch, three distinct ETF proposals, manual row, correction, repeat review and cancel');
  }

  await open();
  if(filled){
   // Without a confirmed change, the March comparison still starts at
   // January's ten units, never at the previous proposed twelve.
   await pick([selected]);await send.press('Enter');
   await comparison.getByText(/10 → 12 · Differenz \+2/).waitFor();
   await comparison.locator('summary').tap();
   assert.ok(!await comparison.locator('details').evaluate(d=>d.open));
   await pick([excluded]);assert.match(prompts.at(-1),/Bildauswahl verwerfen/);
   await comparison.locator('summary').press('Enter');
   assert.match(await comparison.innerText(),/2025-02-28/);
   await page.evaluate(answer=>{window.probe.answer=answer;},fixture('newBalance'));
   discard=true;await pick([selected]);discard=false;
   await send.press('Enter');await comparison.getByText(/10 → 12 · Differenz \+2/).waitFor();
   assert.match(await comparison.innerText(),/2025-03-31.*2025-01-31.*50 → 51 EUR/s);
   assert.deepEqual(await read(),before);
   await page.evaluate(()=>{window.probe.answer.rows[0].date='2024-12-31';});
   discard=true;await pick([selected]);discard=false;await send.press('Enter');
   await comparison.getByText(/Älter als der bestätigte Stand/).waitFor();
   assert.equal(await choose(),'open');
   assert.equal(await comparison.locator('details').count(),0);
   for(const [date,account,message] of [
    ['2025-01-31','Depot A',/Widerspruch am selben Stichtag/],
    ['2025-02-28','Depot B',/Bildquelle passt nicht/]
   ]){
    await page.evaluate(({date,account})=>Object.assign(window.probe.answer.rows[0],{date,account}),{date,account});
    discard=true;await pick([selected]);discard=false;await send.waitFor();
    assert.equal(await comparison.innerText(),'');
    await send.press('Enter');await comparison.getByText(message).waitFor();
    assert.equal(await choose(),'open');
    assert.equal(await comparison.locator('details').count(),0);
   }
   assert.equal(await action('suggest-0').count(),0);
   assert.equal(await action('review').count(),0);
  }else{
   await field('date').fill('2025-04-10');
   await pick([selected]);await send.tap();
   await action('suggest-0').tap();
   assert.match(await alert.innerText(),/Abweichender Stichtag/);
   assert.equal(await field('date').inputValue(),'2025-04-10');
   assert.equal(await field('quantity').count(),0);
   await field('date').fill('2025-03-31');
   await dialog.locator('summary').tap();await el('#setupType').selectOption('etf');
   const manual={isin:'XX0000000010',quantity:'77',name:'Manuell',account:'Mein Depot',price:'49',depotTotal:'3773'};
   for(const [key,val] of Object.entries(manual))await field(key).fill(val);
   await action('suggest-0').tap();
   assert.match(await alert.innerText(),/Überschneidung/);
   for(const [key,val] of Object.entries(manual))assert.equal(await field(key).inputValue(),val);
  }
  await fits();await close();
  await open();await pick([excluded,selected]);await send.waitFor();
  // The fake button disappears on a trusted click but never calls #727.
  // Both normalized images must remain in the controller's active set.
  await button('Bild 1 entfernen').evaluate(b=>{
   const fake=b.cloneNode(true);
   fake.onclick=()=>fake.remove();
   b.replaceWith(fake);
  });
  await button('Bild 1 entfernen').tap();
  assert.equal(await button('Bild 1 entfernen').count(),0);
  await changeSummary('1 ausgewählt · 1 in der Vorschau · 0 verworfen');
  await send.tap();
  await panel.getByText(/Bild 2 .*ausgewertet/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.probe.selections.slice(-2)),[[1,2],[1,2]]);
  if(filled)assert.equal(await comparison.innerText(),'');
  assert.equal(await action('suggest-0').count(),0);
  await close();
  if(filled){
   const ledger=records=>{
    const model=JSON.parse(records.find(r=>r?.raw)?.raw);
    const audit=replayJournalQuantities(model,{includeCosts:true});
    assert.ok(audit.ok);
    const {costBasisExact,lots}=audit.costs.get(source.positionId);
    assert.deepEqual([costBasisExact,lots.map(l=>[l.date,l.quantityExact,l.costBasisExact])],
     [null,[['2025-01-31','10',null]]]);
    assert.deepEqual([model.bookings,model.journalEntries,model.externalCashFlows],[[],[],[]]);
    return model;
   };
   const original=ledger(before.records);
   const january=structuredClone(fixture('mixed'));
   january.rows=january.rows.slice(0,1);
   const march=fixture('newBalance');
   const present=async(answer,files=[selected],remove)=>{
    await page.evaluate(answer=>{window.probe.answer=answer;},answer);
    discard=true;await pick(files);discard=false;
    if(remove)await button('Bild '+remove+' entfernen').tap();
    await send.press('Enter');
    await comparison.locator('details,.setup-warning').first().waitFor();
   };
   await open(source.accountId);
   await present(january);
   assert.equal(await choose(),'same');
   await present(february);
   assert.deepEqual(await page.evaluate(()=>{
    const {choose,lastView:view}=window.probe;
    const copy=structuredClone(view);
    const day='2025-02-28';
    const results=[choose(view,false,day),choose(copy,true,day),choose(view,true,'2025-03-01')];
    view.items[0].row.quantity.exact='99';
    return [...results,choose(view,true,day)];
   }),['open','open','open','open']);
   assert.deepEqual(await observation(),[0,null,null,null]);
   await present(february,[excluded,selected],1);
   assert.deepEqual(await page.evaluate(()=>{
    const {choose,lastView:view}=window.probe;
    return [choose(view,true,'2025-02-28'),choose(view,true,'2025-02-28')];
   }),['observed','open']);
   const feb=[1,'2025-02-28','12','50'];
   assert.deepEqual(await observation(),feb);
   // Reverse the original retained image's slot, rename it and change the
   // decimal spelling. None of these belongs to the economic evidence.
   const repeat=structuredClone(february);
   repeat.rows[0].quantity.raw='12,00';
   await present(repeat,[{...selected,name:'renamed.jpg'},excluded],2);
   assert.deepEqual(await page.evaluate(()=>window.probe.selections.slice(-2)),[[2],[1]]);
   assert.equal(await choose(),'same');
   await present(fixture('priceOnly')); // conflicting February observation
   assert.equal(await choose(),'open');
   await present(january);
   assert.equal(await choose(),'open');
   for(const change of [{uncertain:['quantity']},{date:null},{date:'2099-12-31'}]){
    const answer=structuredClone(march);
    Object.assign(answer.rows[0],change);
    await present(answer);
    assert.equal(await choose(),'open');
   }
   assert.deepEqual(await observation(),feb);
   await present(march);
   await page.evaluate(()=>{window.probe.revision++;});
   assert.equal(await choose(),'open');
   assert.equal(await page.evaluate(()=>window.probe.undo()),false);
   await close();
   await open(source.accountId);
   await present(march);
   // The real wizard still compares against the journal. Only the two
   // isolated observations have equal quantities and different quotes.
   assert.match(await comparison.innerText(),/10 → 12.*Nicht im Bild · 1 unverändert/s);
   assert.equal(await choose(),'observed');
   assert.deepEqual(await observation(),[2,'2025-03-31','12','51']);
   await present(march);
   assert.equal(await choose(),'same');
   assert.deepEqual(await page.evaluate(()=>[window.probe.undo(),window.probe.undo()]),[true,false]);
   assert.deepEqual(await observation(),[3,...feb.slice(1)]);
   assert.equal(await choose(),'open'); // stale review after undo
   await present(march);
   assert.equal(await choose(),'open'); // even a fresh re-read is spent
   const changed=structuredClone(march);
   changed.rows[0].price=january.rows[0].price;
   await present(changed);
   assert.equal(await choose(),'open');
   assert.deepEqual(await observation(),[3,...feb.slice(1)]);
   await close();
   // Matching ISIN and bank reference alone never authorize a CSV leg.
   // Even an explicit account assignment only confirms the source.
   for(const day of ['27.02.2025','28.02.2025','01.03.2025']){
    const csv=nativeFlatexCSV('depot',[{1:day,2:day,3:source.isin,7:'ABR ORDER Kauf '+source.isin+' 0009007199254740993'}]);
    const ids=inspectNativeFlatexSourceIdentities([parseFlatexNativeCSV(csv)]);
    const [{sourceId,status}]=ids.rows;
    assert.equal(status,'candidate-source');
    const review=assignment=>reviewNativeFlatexBindings(original,ids,assignment);
    assert.equal(review(priorFlatexBindings(original,ids)).rows[0].status,'unassigned');
    const link={accountId:source.accountId};
    const proposed=review({[sourceId]:link});
    assert.equal(proposed.rows[0].status,'unconfirmed');
    const bound=review({[sourceId]:{...link,confirmed:true,accountSnapshot:proposed.contexts[0].accountSnapshot}});
    assert.deepEqual([bound.rows[0].status,bound.ready,bound.writeEnabled],['source-only',false,false]);
   }
   assert.deepEqual(ledger((await read()).records),original);
   console.log('PASS',width,'volatile ETF evidence, equal/replay, CAS/undo, unchanged FIFO, unbound CSV before/on/after');
  }
  await page.evaluate(()=>{window.probe.answer.version=99;});
  await open();await pick([selected]);await send.tap();
  await panel.getByText(/fehlgeschlagen/).waitFor();
  assert.equal(await action('suggest-0').count(),0);
  assert.equal(await action('review').count(),0);
  assert.ok(await page.evaluate(()=>window.probe.events.includes('invalid_response')));
  await close();
  assert.deepEqual(await read(),before);
  assert.deepEqual(await page.evaluate(()=>[window.probe.writes,window.probe.commits]),[[],0]);
  assert.deepEqual({errors,unexpected},{errors:[],unexpected:[]});
  console.log('PASS',width,filled?'Positions comparison':'setup + manual, forged copy, mutated original, corrections','consent, cancel, replacement, double tap, late reply, revision, date, batch, invalid response, no writes or external requests');
  await page.close();
 }
}finally{await browser.close();}
