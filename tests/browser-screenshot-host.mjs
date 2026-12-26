// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-host.mjs
// Only the transport dependency is supplied by the offline origin. The actual
// entry, wizard, normalization, comparison, source resolution and save run as shipped.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {verifyW07} from './w07-browser-fixture.mjs';

const origin='https://preview.invalid';
const types={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',
 svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
const {cases}=JSON.parse(readFileSync('tests/fixtures/screenshot-v1.json'));
const fixture=id=>structuredClone(cases.find(c=>c.id===id).response);
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking']});
async function wizard(width){
 const context=await browser.newContext({viewport:{width,height:820},hasTouch:true,offline:true,serviceWorkers:'block'});
 const p=await context.newPage(),errors=[];
 p.setDefaultTimeout(7500);
 p.on('pageerror',error=>errors.push(error.message));
 await p.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url()),path=u.pathname.slice(1)||'index.html';
  if(u.origin===origin&&r.method()==='GET'&&!u.search&&!r.postData()){
   if(path==='src/screenshot-preview/service.js')return route.fulfill({contentType:types.js,path:'tests/screenshot-synthetic.mjs'});
   if(/^(index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
    return route.fulfill({path,contentType:types[path.split('.').at(-1)]});
  }
  errors.push(r.method()+' '+u.pathname);return route.abort();
 });
 const el=s=>p.locator(s),panel=el('[data-screenshot-selection]'),comparison=el('#setupComparison');
 const btn=name=>panel.getByRole('button',{name,exact:true});
 const action=k=>el('#setupDialog [data-setup='+k+']');
 const read=()=>p.evaluate(async()=>{
  const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB();
  try{
   const record=await readPortfolioRecord(db);
   return record?{revision:record.revision,data:JSON.parse(record.raw)}:null;
  }finally{db.close();}
 });
 const calls=()=>p.evaluate(()=>probe.calls);
 const writes=()=>p.evaluate(()=>probe.writes);
 const fit=async()=>assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
  'dialog[open],#setupDialog,[data-screenshot-selection],#setupComparison')].every(e=>e.scrollWidth<=e.clientWidth+1)));
 const open=async()=>{
  await el('#dashboardAddAsset').tap();await btn('Bilder auswählen').waitFor();
  assert.equal(await el('dialog[open]').count(),1);
 };
 const discard=async()=>{
  p.once('dialog',d=>d.accept());await action('cancel').tap();await el('#editDialog').waitFor({state:'hidden'});
 };
 const save=async()=>{
  const before=await read(),initial=await writes();
  await action('review').tap();await fit();
  assert.doesNotMatch(await el('#setupDialog').innerText(),/Neuauswahl/);
  assert.deepEqual(await read(),before);
  await el('[name=approved]').check();assert.deepEqual(await read(),before);
  assert.equal(await writes(),initial);
  await action('depot').click();await el('#editDialog').waitFor({state:'hidden'});
  assert.equal(await writes(),initial+1);
  return read();
 };
 try{
  await p.goto(origin+'/');await p.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
  await p.evaluate(()=>{
   window.probe={calls:[],replies:0,writes:0};
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    if(this.name==='records'&&key==='portfolio')probe.writes++;
    return put.apply(this,arguments);
   };
  });
  const file={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(cases[0].request.png,'base64')};
  const send=btn('Mit OpenAI auslesen');
  async function cancelReselection(pattern){
   await fit();
   assert.match(await comparison.innerText(),pattern);
   assert.equal(await comparison.getByText(/Neuauswahl ersetzt den Entwurf samt Korrekturen/).count(),1);
   assert.equal(await el('#setupDialog input[type=file]').count(),1);
   const snapshot=async()=>[await comparison.innerText(),await panel.innerText(),
    await el('#setupDialog input,#setupDialog textarea,#setupDialog select').evaluateAll(
     fields=>fields.map(f=>[f.name,f.value,f.checked,f.disabled])),await calls(),await writes(),await read()];
   const before=await snapshot();
   for(const replace of [false,true]){
    const pick=btn('Bilder auswählen');
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),replace?pick.press('Enter'):pick.tap()]);
    if(replace){
     const prompt=p.waitForEvent('dialog').then(async d=>{await d.dismiss();return d.message();});
     await chooser.setFiles([file]);
     assert.match(await prompt,/Eingaben verwerfen/);
    }else await chooser.setFiles([]);
    assert.deepEqual(await snapshot(),before);
   }
  }
  const partial=/Fehlende Positionen bleiben unverändert.*„Bilder auswählen“.*bis zu 16 Screenshots vom selben Stichtag gemeinsam/;
  async function select(answers,count=answers.length){
   const before=await calls();
   await p.evaluate(a=>{probe.answers=a;},answers);
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),btn('Bilder auswählen').tap()]);
   await chooser.setFiles(Array(count).fill(file));
   await send.waitFor();await fit();
   assert.deepEqual(await calls(),before);
   assert.match(await panel.locator('#notice').innerText(),/Cloudflare Worker.*OpenAI.*USD.*aufbewahren/);
  }
  const first=fixture('mixed'),second=fixture('partial');
  const staking={...second.rows[1],name:'Staking',currency:'EUR',quantity:{raw:'2',exact:'2',state:'exact'}};
  second.rows=[second.rows[0],staking,{...staking,network:'Solana'}];
  await open();
  assert.equal(await read(),null);
  await select([first,fixture('refusal'),second]);
  assert.match(await panel.locator('#notice').innerText(),/3 Bilder.*0,15/);
  await send.evaluate(b=>{b.click();b.click();});
  const retry=panel.getByRole('checkbox',{name:/Bild 2 erneut/});
  await retry.waitFor();
  assert.deepEqual((await calls()).map(([n])=>n),[1,2,3]);
  assert.equal(await comparison.locator('input:checked').count(),5);
  const total=panel.locator('details').filter({hasText:'Zuordnung prüfen'}).first();
  await total.locator('summary').click();
  await total.locator('[name=reported]').fill('500');
  await total.getByText('Korrektur prüfen').click();
  assert.equal(await comparison.locator('input:checked').count(),6);
  await comparison.locator('input').last().uncheck();
  await cancelReselection(partial);
  assert.equal(await total.locator('[name=reported]').inputValue(),'500');
  assert.equal(await writes(),0);
  await retry.check();
  assert.match(await panel.locator('#notice').innerText(),/1 Bild.*0,05.*erneut/);
  await p.evaluate(answer=>{probe.answers[1]=answer;},fixture('manualRetry'));
  await send.click();
  await panel.getByText(/Bild 2 .*ausgewertet/).waitFor();
  const attempts=await calls();
  assert.deepEqual(attempts.map(([n])=>n),[1,2,3,2]);
  assert.equal(new Set(attempts.map(([,id])=>id)).size,4);
  assert.equal(await comparison.locator('input:checked').count(),5);
  await comparison.locator('input').last().check();
  assert.equal(await comparison.locator('input:checked').count(),6);
  await fit();assert.equal(await read(),null);
  await action('review').tap();
  assert.equal(await el('#setupDialog [data-row]').count(),6);
  assert.equal(await el('[name=maturityDate]').last().inputValue(),'2025-12-31');
  await action('depot').click();
  assert.match(await el('#setupDialog > .setup-body > [role=alert]').innerText(),/ausdrücklich/);
  assert.equal(await read(),null);
  await action('back').tap();
  const opened=await save();
  assert.equal(opened.data.version,7);
  assert.equal(opened.data.positions.length,6);
  assert.equal(opened.data.openingPositions.length,6);
  assert.deepEqual(opened.data.positions.filter(x=>x.kind==='crypto').map(x=>x.notes.split(' · ')[0]),['Netzwerk: Ethereum','Netzwerk: Solana']);
  const contracts=opened.data.positions.filter(x=>x.quantityExact==='1250');
  assert.equal(new Set(contracts.map(x=>x.accountId)).size,2);
  assert.equal(opened.data.accounts.filter(a=>a.cashTerms?.maturityDate==='2025-12-31').length,1);
  assert.equal(opened.data.accounts.filter(a=>a.cashTerms?.startDate).length,0);
  for(const key of ['bookings','journalEntries','externalCashFlows'])assert.deepEqual(opened.data[key],[]);
  assert.doesNotMatch(JSON.stringify(opened),/iVBOR|synthetic.png|attempt|uncertain/);
  await open();
  const feb=fixture('priceOnly');feb.rows[0].account=null;
  await select([feb]);await send.tap();
  const account=panel.locator('select');
  await panel.locator('details summary').first().click();
  assert.equal(await action('review').count(),0);
  assert.equal(await account.inputValue(),'');
  await account.selectOption({label:'Depot A'});
  assert.equal(await comparison.locator('input:checked').count(),0);
  await comparison.locator('input').check();
  await cancelReselection(partial);
  assert.equal(await account.locator('option:checked').textContent(),'Depot A');
  assert.equal(await writes(),1);
  const priced=await save();
  assert.equal(priced.data.version,8);
  assert.equal(priced.data.positions[0].priceExact,'50');
  assert.equal(priced.data.holdingObservations[0].quantityExact,'10');
  await open();
  const empty=fixture('manualRetry'),march=fixture('newBalance');
  const answers=Array(15).fill(empty).concat(march);
  await select(answers,17);
  assert.match(await panel.locator('#selection').innerText(),/16 in der Vorschau.*1 verworfen.*17/s);
  assert.match(await panel.locator('#notice').innerText(),/16 Bilder.*0,80/);
  await send.tap();
  await comparison.getByText(/Bild 16 · Teilbild/).waitFor();
  assert.match(await comparison.innerText(),partial);
  assert.deepEqual((await calls()).slice(-16).map(([n])=>n),answers.map((_,i)=>i+1));
  assert.match(await comparison.innerText(),/10 → 12.*5 unverändert/s);
  const changed=await save();
  assert.deepEqual(changed.data.holdingObservations.map(r=>[r.asOf,r.quantityExact]),[['2025-02-28','10'],['2025-03-31','12']]);
  for(const key of ['positions','bookings','journalEntries','openingPositions','externalCashFlows'])assert.deepEqual(changed.data[key],opened.data[key]);
  for(const edit of [{date:'2025-02-15'},{account:'Fremdes Depot'},{provider:'Klarna'}]){
   await open();const wrong=fixture('newBalance');
   Object.assign(wrong.rows[0],{date:'2025-04-30'},edit);
   await select([wrong]);await send.tap();
   await comparison.locator('details').waitFor();
   assert.equal(await action('review').count(),0);
   if(edit.date){
    await cancelReselection(/Ältere Angaben werden übersprungen.*„Bilder auswählen“.*Stichtag nach dem bestätigten Stand/);
    assert.match(await comparison.innerText(),/Stand 2025-02-15.*Älter als der bestätigte Stand/s);
    assert.equal(await comparison.locator('input').count(),0);
    assert.equal(await panel.locator('[name=date]').inputValue(),edit.date);
    assert.equal(await writes(),3);
    assert.deepEqual(await read(),changed);
   }else assert.doesNotMatch(await comparison.innerText(),/Neuauswahl/);
   await discard();
  }
  await open();
  if(width===390){
   const bad={text:'{"version":1,"version":1,"image":1,"coverage":"complete","rows":[]}'};
   await select([bad,march]);const initial=await calls();
   await send.tap();await panel.getByText(/Bild 1 .*fehlgeschlagen/).waitFor();
   assert.equal((await calls()).length,initial.length+1);
   assert.equal(await action('review').count(),0);
   await btn('Abbrechen').tap();
  }
  await p.evaluate(()=>{probe.delay=true;});
  await select([march,march]);await send.tap();
  await p.waitForFunction(()=>Boolean(probe.resume));
  const pending=await calls();
  if(width===390){
   p.once('dialog',d=>d.accept());
   await select([march]);
  }else await btn('Abbrechen').tap();
  await p.evaluate(()=>{probe.delay=false;probe.resume();});
  await p.waitForFunction(()=>probe.replies===probe.calls.length);
  assert.equal(await comparison.innerText(),'');
  assert.deepEqual(await calls(),pending);
  assert.deepEqual(await read(),changed);
  assert.deepEqual(errors,[]);
  console.log('PASS',width,'partial + older date, cancelled reselection and discard preserve draft, calls and writes, setup + 3 dates, account choice, chains, equal contracts, corrected total, retry, late, image 16/17, wrong sources');
 }catch(error){
  console.error(width,errors,(await el('dialog[open],#toast').allInnerTexts()).join(' ').slice(0,800));
  throw error;
 }finally{await context.close();}
}
try{
 for(const width of [320,390,1280])await wizard(width);
 await verifyW07(browser,{origin,types,fixture});
}finally{await browser.close();}
