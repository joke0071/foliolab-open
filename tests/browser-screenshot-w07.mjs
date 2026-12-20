// End-to-end through the isolated UI. All resources and replies come from this checkout.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url)));
const [fund,,fixedA,fixedB,flex]=cases[0].response.rows;
const token=cases[2].response.rows[1];
const jan='2025-01-31',feb='2025-02-28',mar='2025-03-31';
const amount=(line,date,value)=>({...line,date,quantity:{raw:value,exact:value,state:'exact'}});
const opening=[fund,{...token,currency:'EUR'},fixedA,fixedB,flex];
const second=[amount(fixedA,feb,'1300'),amount(flex,feb,'25')];
const third=[amount(fixedA,mar,'1350'),amount(fixedB,mar,'1270')];
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY});
try{
 const context=await browser.newContext({serviceWorkers:'block',hasTouch:true,viewport:{width:320,height:800}});
 const unexpected=[],errors=[];
 context.setDefaultTimeout(4500);
 context.on('page',p=>p.on('pageerror',error=>errors.push(error.message)));
 await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(['https://preview.invalid','https://disabled.invalid'].includes(url.origin)&&req.method()==='GET'&&!url.search){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width,initial-scale=1"><title>W07</title><div id="root"></div></html>'});
   if(/^\/(src|packages\/screenshot-preview)\/[\w-]+\.js$/.test(url.pathname))
    return route.fulfill({contentType:'text/javascript',path:'.'+url.pathname});
  }
  unexpected.push(req.method());
  return route.abort();
 });
 const boot=async(page,origin='preview')=>{
  await page.bringToFront();
  await page.goto('https://'+origin+'.invalid/');
  await page.evaluate(async request=>{
   const {mountSyntheticW07}=await import('/packages/screenshot-preview/w07.js');
   window.attempts=0;
   window.ui=await mountSyntheticW07(document.querySelector('#root'),{pick:async()=>[request],
    simulate:async body=>{
     if(body.image===2)return {status:502,text:JSON.stringify({version:1,error:'incomplete'})};
     if(JSON.stringify(body)!==JSON.stringify(request))throw Error('Unexpected payload');
     window.attempts++;
     return {status:200,text:JSON.stringify({version:1,image:1,coverage:'partial',rows:window.rows})};
    }});
  },cases[0].request);
 };
 const button=(page,name)=>page.getByRole('button',{name,exact:typeof name==='string'});
 const load=async(page,rows,share=false)=>{
  await page.bringToFront();
  const before=await page.evaluate(({rows,request,share})=>{
   window.rows=rows;
   const attempts=window.attempts;
   if(share)window.ui.share([request]);
   return attempts;
  },{rows,request:cases[0].request,share});
  if(!share)await button(page,'Bilder auswählen').tap();
  assert.equal(await page.evaluate(()=>window.attempts),before);
  await button(page,'Mit OpenAI auslesen').tap();
  assert.equal(await page.evaluate(()=>window.attempts),before+1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 };
 const confirm=page=>button(page,/^\d+ Guthaben bestätigen$/);
 const saved=async(page,n)=>{
  assert.equal(await confirm(page).innerText(),n+' Guthaben bestätigen');
  if(n===2){
   await confirm(page).scrollIntoViewIfNeeded();
   const {x,y,width,height}=await confirm(page).boundingBox();
   for(let i=0;i<3;i++){
    if(i)await page.waitForTimeout(35);
    await page.mouse.click(x+width/2,y+height/2);
   }
  }else await confirm(page).evaluate(node=>{node.click();node.click();});
  await page.getByText('Ausgewählte Guthaben gespeichert.').waitFor();
 };
 const records=page=>page.evaluate(async()=>{
  const {openPortfolioDB}=await import('/src/atomic-storage.js');
  const db=await openPortfolioDB({open:(_,version)=>indexedDB.open('w07-synthetic-v1',version)});
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('records'),store=tx.objectStore('records');
   const ids=store.getAllKeys(),values=store.getAll();
   tx.oncomplete=()=>resolve(Object.fromEntries(ids.result.map((k,i)=>[k,values.result[i]])));
   tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
 });
 const state=async page=>{
  const all=await records(page),{revision,raw,bookingUndo}=all.portfolio;
  const data=JSON.parse(raw);
  assert.equal(data.version,data.positions.length?7:3);
  assert.equal(data.externalCashFlows.length,0);
  assert.equal(data.snapshots.length,0);
  assert.ok(data.bookings.every(x=>x.type==='correction'&&!x.external));
  assert.ok(data.journalEntries.every(x=>x.type==='correction'));
  assert.ok(data.positions.every(p=>p.kind==='cash'&&p.costBasisExact==null));
  assert.doesNotMatch(JSON.stringify(all),/iVBOR|1\.250,00|uncertain|Testfonds|Testtoken/);
  return {revision,data,raw,undo:bookingUndo?.entries.length,balances:data.positions.map(p=>p.quantityExact)};
 };
 const undo=async page=>{
  await page.bringToFront();
  await page.locator('summary').filter({hasText:'Letzte Sammeländerung'}).click();
  const reverse=button(page,'Sammeländerung rückgängig machen');
  await reverse.click();
  await reverse.waitFor({state:'detached'});
 };
 const a=await context.newPage(),b=await context.newPage(),c=await context.newPage();
 await assert.rejects(boot(a,'disabled'),/isolierten Testumgebung/);
 assert.deepEqual(await a.evaluate(()=>indexedDB.databases()),[]);
 await boot(a);
 await load(a,opening);
 assert.match(await a.locator('main').innerText(),/Portfolio einrichten/);
 assert.equal(await a.getByText('Nur Vorschau · keine Übernahme').count(),2);
 assert.deepEqual(await records(a),{});
 await a.locator('input[type=date]').first().fill('2025-01-30');
 assert.ok(await confirm(a).isDisabled());
 await button(a,'Abbrechen').tap();
 assert.deepEqual(await records(a),{});
 await boot(a);
 await a.evaluate(({requests,rows})=>{
  window.rows=rows;
  window.ui.share(requests);
 },{requests:cases.slice(0,2).map(c=>c.request),rows:opening});
 await button(a,'Mit OpenAI auslesen').tap();
 await a.getByText('Vor der Bestätigung bitte alle Bilder klären.').waitFor();
 assert.equal(await confirm(a).count(),0);
 assert.deepEqual(await records(a),{});
 await boot(a);
 await load(a,opening,true);
 await saved(a,3);
 const first=await state(a);
 assert.deepEqual([first.revision,first.balances,first.undo,first.data.bookings.length],[1,['1250','1250','20'],1,0]);
 await boot(b);await boot(c);
 await load(b,second);
 await load(a,second);
 assert.match(await a.locator('main').innerText(),/1250 → 1300 \(\+50\)/);
 await saved(a,2);
 const next=await state(a);
 assert.deepEqual([next.revision,next.balances,next.undo,next.data.bookings.length],[2,['1300','1250','25'],2,2]);
 assert.deepEqual(next.data.openingPositions,first.data.openingPositions);
 assert.deepEqual(next.data.positions[1],first.data.positions[1]);
 const before=await records(a);
 // Read-only CSV preview through the same isolated entry after reload.
 await boot(a);
 const csv=async date=>a.evaluate(async date=>{
  const {parseCSV,inferMapping}=await import('/src/csv-import.js');
  const parsed=parseCSV('Datum;Typ;Symbol;Menge;Preis;Gebühr;Steuer;ID\n'+date+';Einzahlung;Flexkonto;5;1;0;0;synthetic');
  const result=window.ui.previewFollowingCSV(parsed,inferMapping(parsed.headers));
  return [result.rows[0].status,result.simulated.positions[2].quantityExact];
 },date);
 assert.deepEqual(await csv(jan),['overlap-open','25']);
 await assert.rejects(csv(feb),/Überschneidung mit bestätigtem Stichtag/);
 assert.deepEqual(await csv('2025-03-01'),['ready','30']);
 assert.deepEqual(await records(a),before);
 await b.bringToFront();
 await confirm(b).click();
 await b.getByText(/Speicherfehler oder geänderter Stand/).waitFor();
 await undo(c);
 await c.getByText(/Speicherfehler oder geänderter Stand/).waitFor();
 assert.deepEqual(await records(a),before);
 await boot(a);
 assert.match(await a.locator('main').innerText(),/Positionen aktualisieren/);
 await a.locator('summary').filter({hasText:'Letzter bestätigter'}).click();
 assert.match(await a.locator('main').innerText(),/Vertrag A · 2025-02-28/);
 await load(a,second);
 assert.equal(await confirm(a).count(),0);
 assert.match(await a.locator('main').innerText(),/Unverändert · 2/);
 await boot(a);
 await load(a,[fixedA]);
 assert.equal(await confirm(a).count(),0);
 assert.match(await a.locator('main').innerText(),/Älter/);
 await boot(a);
 await load(a,[amount(fixedA,feb,'1310'),{...amount(flex,feb,'20'),account:'Weiteres Konto'}]);
 assert.match(await a.locator('main').innerText(),/Widerspruch am selben Stichtag/);
 assert.equal(await a.getByText('Nur Vorschau · keine Übernahme').count(),1);
 assert.equal(await confirm(a).count(),0);
 for(const failure of ['quota','abort']){
  await boot(a);
  await load(a,third);
  await a.evaluate(failure=>{
   const original=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    if(key!=='portfolio')return original.call(this,value,key);
    window.injected=true;
    if(failure==='quota')throw new DOMException('Synthetic','QuotaExceededError');
    const req=original.call(this,value,key);
    req.onsuccess=()=>this.transaction.abort();
    return req;
   };
  },failure);
  await confirm(a).click();
  await a.getByText(/Speicherfehler oder geänderter Stand/).waitFor();
  assert.ok(await a.evaluate(()=>window.injected));
  assert.deepEqual(await records(a),before);
 }
 await boot(a);
 await load(a,third);
 const stale=await confirm(a).elementHandle();
 await a.getByRole('checkbox',{name:'Vertrag A übernehmen'}).click();
 await stale.evaluate(node=>node.click());
 assert.deepEqual(await records(a),before);
 await saved(a,1);
 const final=await state(a);
 assert.deepEqual([final.revision,final.balances,final.undo,final.data.bookings.length],[3,['1300','1270','25'],3,3]);
 assert.deepEqual(final.data.positions[2],next.data.positions[2]);
 assert.deepEqual(final.data.positions[0],next.data.positions[0]);
 await boot(a);
 await undo(a);
 await a.getByText('Letzte Sammeländerung zurückgenommen.').waitFor();
 const restored=await state(a);
 assert.equal(restored.revision,4);
 assert.equal(restored.raw,next.raw);
 await undo(a);
 await a.getByText(/Letzte Sammeländerung zurückgenommen/).waitFor();
 assert.equal((await state(a)).raw,first.raw);
 await undo(a);
 await a.getByRole('heading',{name:'Portfolio einrichten'}).waitFor();
 assert.deepEqual((await state(a)).balances,[]);
 assert.equal(await a.getByText(/Letzte Sammeländerung · Klarna/).count(),0);
 assert.deepEqual(await a.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).map(d=>d.name)]),[0,0,['w07-synthetic-v1']]);
 assert.deepEqual(errors,[]);
 assert.deepEqual(unexpected,[]);
 console.log('W07 · initial + two updates, selection, replay, old date, CAS, failed writes, CSV overlap, reload and Undo OK');
}finally{await browser.close();}
