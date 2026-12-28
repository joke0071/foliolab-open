import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createScreenshotPreview} from '../src/screenshot-preview/index.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {blankModel} from '../src/model.js';
import {inferMapping,parseCSV,previewCSV} from '../src/csv-import.js';

// Exact fixture from #709, 1661d4523333c36d61b34983b0bb7b10735ccc44.
const {cases,reject}=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url)));
const [mixed,refusal,partial,retry,priceOnly,newBalance]=cases;
const january='2025-01-31',february='2025-02-28',march='2025-03-31';
const answer=x=>({status:x.http,text:JSON.stringify(x.response)});
const number=n=>({raw:n,exact:n,state:'exact'});
const one=(changes={})=>({...newBalance,response:{...newBalance.response,rows:[{...newBalance.response.rows[0],...changes}]}});
function confirmed(date,quantity,price){
 const etf={type:'etf',name:'Testfonds',account:'Depot A',quantity,price,currency:'EUR',isin:'XX0000000010'};
 const cash={type:'fixed',account:'Vertrag A',quantity:'1250'};
 return prepareHoldings(blankModel(),{date,rows:[etf,cash,{...cash,account:'Vertrag B'}]}).draft;
}
function start(batch,model=blankModel(),options={}){
 const calls=[],before=JSON.stringify(model);
 const session=createScreenshotPreview({getModel:()=>model,getRevision:()=>1,simulate:async (request,{attempt})=>{
  calls.push({request,attempt});
  return answer(batch[calls.length-1]);
 },...options});
 const read=async()=>{
  await session.read(session.view().notice);
  assert.equal(JSON.stringify(model),before);
  return session.view();
 };
 return {session,calls,read};
}
async function preview(sample,model){
 const {session,read}=start([sample],model);
 session.select([sample.request]);
 return read();
}

test('one action, serial #709 sequence, no old selection or automatic retry, manual edits survive retry',async()=>{
 const {session,calls,read}=start([mixed,refusal,partial,retry],blankModel(),{images:[mixed.request]});
 assert.equal(session.view().title,'Portfolio einrichten');
 assert.equal(session.view().notice,null);
 session.share([mixed.request,refusal.request,partial.request]);
 const old=session.view().notice;
 assert.match(old.text,/3 Bilder.*Cloudflare.*OpenAI.*0,15 USD.*aufbewahren/);
 assert.deepEqual(calls,[]);
 await session.read();
 assert.deepEqual(calls,[]);
 const first=read();
 await session.read(old);
 const view=await first;
 assert.deepEqual(calls.map(c=>c.request),cases.slice(0,3).map(c=>c.request));
 assert.deepEqual(view.images.map(i=>i.status),['done','failed','done']);
 assert.equal(view.images[1].error,'refused');
 assert.equal(view.notice,null);
 assert.ok(view.images.every(i=>!i.selected));
 session.toggleImage(2,true);
 assert.equal(session.view().notice.count,1);
 assert.match(session.view().notice.text,/0,05 USD.*erneut/);
 assert.equal(view.validated,3);
 assert.equal(view.totals[0].calculated,'500');
 assert.equal(view.totals[0].status,'review');
 assert.equal(view.items[0].status,'review');
 assert.equal(view.items.filter(i=>i.status==='duplicate').length,1);
 assert.deepEqual(view.items.filter(i=>i.row.type==='fixed').map(i=>i.row.account),['Vertrag A','Vertrag B']);
 assert.equal(view.sums[0].value,'2520');
 const token=view.items.find(i=>i.id==='3-1');
 assert.equal(token.row.quantity.exact,'0.000000000000000001');
 assert.match(token.notes.join(),/Teilbild.*Kurs fehlt/);
 assert.match(view.items.find(i=>i.id==='3-2').issues.join(),/Gerundet.*Netzwerk/);
 assert.equal(view.items.at(-1).row.quantity.exact,null);
 assert.equal(view.items.at(-1).status,'review');
 session.correct('1-1',{reported:'500'});
 session.correct('3-1',{currency:'EUR'});
 assert.equal(session.view().validated,5);
 session.choose('1-2',false);
 assert.equal(session.view().validated,4);
 await session.read(old);
 assert.equal(calls.length,3);
 const final=await read();
 assert.equal(final.notice,null);
 assert.equal(final.totals[0].original.reported.exact,'501');
 assert.equal(final.totals[0].row.reported.exact,'500');
 assert.equal(final.validated,4);
 assert.deepEqual(calls[3].request,refusal.request);
 assert.equal(new Set(calls.map(c=>c.attempt)).size,4);
 for(const call of calls)assert.match(call.attempt,/^[0-9a-f]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/);
 assert.doesNotMatch(JSON.stringify(final),/iVBOR|attempt|journalEntries/);
});

test('Jan → Feb quote only → Mar absolute 12, restart, older, missing, history and later CSV',async()=>{
 const jan=confirmed(january,'10','50');
 jan.positions[0].quoteAsOf='2025-04-01';
 const feb=await preview(priceOnly,jan);
 assert.equal(feb.title,'Positionen aktualisieren');
 assert.equal(feb.sources[0].date,january);
 assert.equal(feb.items[0].status,'price');
 assert.equal(feb.items[0].previousPrice,'50');
 assert.equal(feb.items[0].delta,'0');
 assert.equal(feb.missing.length,2);
 const model=confirmed(february,'10','51');
 const mar=await preview(newBalance,model);
 const [line]=mar.items;
 assert.deepEqual([line.status,line.before,line.row.quantity.exact,line.delta],['changed','10','12','2']);
 assert.equal(mar.sums[0].value,'612');
 assert.match(line.notes.join(),/Kein Kauf/);
 assert.equal(mar.validated,0);
 assert.equal(model.positions[0].quantityExact,'10');
 for(const k of ['journalEntries','bookings','externalCashFlows','snapshots'])assert.deepEqual(model[k],[]);
 // No preview commit. A newly opened session receives an independently simulated confirmed stand.
 const restarted=confirmed(march,'12','51');
 assert.equal((await preview(newBalance,restarted)).items[0].status,'same');
 assert.match((await preview(priceOnly,restarted)).items[0].issues.join(),/Älter/);
 assert.match((await preview(one({quantity:number('13')}),restarted)).items[0].issues.join(),/selben Stichtag/);
 const csv=parseCSV('Datum;Typ;Symbol;Menge;Preis;Gebühr;Steuer;ID\n2025-03-15;Kauf;Testfonds;2;51;0;0;synthetic');
 const result=previewCSV(restarted,csv,inferMapping(csv.headers),{cashPositionId:restarted.positions[1].id});
 assert.equal(result.rows[0].status,'overlap-open');
 assert.equal(result.simulated.positions[0].quantityExact,'12');
 assert.deepEqual(result.simulated.bookings,[]);
 assert.equal((await preview(newBalance,{...blankModel(),snapshots:[{date:january}]})).title,'Positionen aktualisieren');
});

test('account + ISIN, individual contracts, wallet + network + token, unresolved fields and contradictory overlap',async()=>{
 const model=confirmed(january,'10','50');
 const a=await preview(one({account:'Depot B'}),model);
 assert.equal(a.items[0].status,'new');
 assert.equal(a.missing.length,3);
 const {rows}=mixed.response;
 const contracts=await preview({...mixed,response:{...mixed.response,rows:rows.slice(2,4).map(r=>({...r,rate:null,maturityDate:null}))}},model);
 assert.deepEqual(contracts.items.map(i=>i.status),['same','same']);
 assert.equal(contracts.missing.length,1);
 const token=partial.response.rows[1];
 const wallet=prepareHoldings(blankModel(),{date:january,rows:[
  {...token,quantity:'1',currency:'EUR'}, {...token,quantity:'2',currency:'EUR',network:'Solana'}
 ]}).draft;
 const walletPreview=await preview(one({...token,date:march,currency:'EUR'}),wallet);
 assert.equal(walletPreview.items[0].delta,'-0.999999999999999999');
 assert.equal(walletPreview.missing[0].quantity,'2');
 for(const changes of [{isin:'XX0000000011'},{currency:'XYZ'},{quantity:number('0')},{price:number('0')},
  {date:null},{quantity:{raw:'1.234',exact:null,state:'unclear'},uncertain:['quantity']}]){
  assert.equal((await preview(one(changes),model)).items[0].status,'review');
 }
 const conflict=structuredClone(newBalance);
 conflict.response.rows.push({...conflict.response.rows[0],quantity:number('11')});
 assert.ok((await preview(conflict,model)).items.every(i=>i.status==='review'));
 const terms=rows[2];
 for(const startDate of [null,'2024-11-01'])for(const maturityDate of [null,'2026-11-01']){
  const result=await preview({...mixed,response:{...mixed.response,rows:[{...terms,startDate,maturityDate}]}});
  assert.equal(result.validated,1);
  assert.equal(result.items[0].row.startDate,startDate);
 }
 assert.equal((await preview({...mixed,response:{...mixed.response,rows:[{...terms,startDate:march,maturityDate:january}]}})).validated,0);
});

test('all contract rejections discard the whole image and stop on foreign replies',async()=>{
 for(const mutation of reject){
  const sample=structuredClone(cases.find(x=>x.id===mutation.id));
  const path=mutation.path.slice(1).split('/');
  const key=path.pop();
  path.reduce((o,k)=>o[k],sample[mutation.body])[key]=mutation.value;
  const {session,read,calls}=start([sample]);
  const requests=cases.slice(0,sample.request.image).map(c=>c.request);
  requests[requests.length-1]=sample.request;
  if(sample.id==='partial'){
   const run=start([mixed,refusal,sample]);
   run.session.select(requests);
   const result=await run.read();
   assert.equal(result.images.at(-1).status,'failed',mutation.path);
   assert.equal(result.items.length,4);
  }else{
   session.select(requests);
   const state=await read();
   assert.equal(calls.length,mutation.body==='request'?0:1,mutation.path);
   assert.equal(state.items.length,0,mutation.path);
   assert.ok(state.images[0].issue||state.images[0].status==='failed');
  }
 }
 for(const text of ['{"version":1,'+JSON.stringify(mixed.response).slice(1),' '.repeat(65537),
  JSON.stringify({...mixed.response,rows:Array(33).fill(mixed.response.rows[0])}),
  JSON.stringify(one({date:'2025-02-29'}).response),JSON.stringify(one({name:'Test\nName'}).response)]){
  let count=0;
  const {session,read}=start([],blankModel(),{simulate:()=>{count++;return {status:200,text};}});
  session.select([mixed.request,refusal.request]);
  assert.equal((await read()).items.length,0);
  assert.equal(count,1);
 }
});

test('13 status codes, mismatched status and network failure stop/continue according to #709',async()=>{
 for(const [http,error,more] of [[400,'invalid',true],[413,'too_large',true],[415,'media',true],
  [502,'refused',true],[502,'invalid_output',true],[502,'incomplete',true],[502,'upstream'],
  [401,'unauthorized'],[403,'forbidden'],[409,'duplicate'],[429,'limited'],[503,'unavailable'],[504,'timeout'],[503,'invalid']]){
  const {session,read,calls}=start([{http,response:{version:1,error}},retry]);
  session.select([mixed.request,refusal.request]);
  const state=await read();
  assert.equal(calls.length,more?2:1,error);
  assert.equal(state.images[1].status,more?'done':'waiting');
  assert.equal(state.notice,null);
  assert.ok(state.images.every(i=>!i.selected));
  for(const image of state.images)session.toggleImage(image.image,true);
  assert.equal(session.view().notice.count,more?1:2);
 }
 const {session,read}=start([],blankModel(),{simulate:()=>{throw Error('PRIVATE');}});
 session.select([mixed.request,refusal.request]);
 const state=await read();
 assert.equal(state.images[1].status,'waiting');
 assert.doesNotMatch(JSON.stringify(state),/PRIVATE/);
});

test('selection limits, stale notices, no service, offline and reconnect',async()=>{
 let online=false;
 const {session,calls,read}=start([mixed],blankModel(),{online:()=>online});
 session.select(Array.from({length:17},(_,i)=>({...mixed.request,image:i+1})));
 assert.ok(session.view().images[16].issue);
 online=true;
 assert.equal(session.view().notice,null);
 session.remove(17);
 assert.equal(session.view().notice.count,16);
 const notice=session.view().notice;
 session.select([mixed.request]);
 await session.read(notice);
 online=false;
 assert.equal((await read()).notice,null);
 online=true;
 assert.equal(session.view().notice.count,1);
 assert.equal(calls.length,0);
 const offline=start([],blankModel(),{simulate:null});
 offline.session.share([mixed.request]);
 assert.match((await offline.read()).hint,/nicht eingerichtet/);
});

test('cancel, double tap, stale revision and late answer cannot reopen or reuse a draft',async()=>{
 for(const cancel of [true,false]){
  let revision=1,signal,calls=0;
  let resolve;
  const pending=new Promise(done=>{resolve=done;});
  const {session}=start([],blankModel(),{getRevision:()=>revision,simulate:(_,options)=>{
   calls++;signal=options.signal;
   return pending;
  }});
  session.select([mixed.request,refusal.request]);
  const {notice}=session.view();
  const read=session.read(notice);
  await session.read(notice);
  assert.equal(session.view().busy,true);
  if(cancel)session.close();
  else revision++;
  resolve(answer(mixed));
  await read;
  assert.equal(signal.aborted,true);
  assert.equal(calls,1);
  assert.deepEqual(session.view(),{closed:true,stale:!cancel});
  assert.equal(start([]).session.view().images.length,0);
 }
});

test('explicit local corrections, day conflicts, provider selection and stable retry numbers',async()=>{
 const {session,calls,read}=start([mixed,refusal,partial,retry]);
 session.select([mixed.request,refusal.request,partial.request]);
 await read();
 session.toggleImage(2,false);
 assert.equal(session.view().notice,null);
 session.toggleImage(2,true);
 session.setDate(january);
 session.correct('3-2',{network:'Ethereum',quantity:'1,234',currency:'EUR'});
 const corrected=session.view().items.find(i=>i.id==='3-2');
 assert.equal(corrected.status,'new');
 assert.equal(corrected.row.quantity.exact,'1.234');
 assert.equal(corrected.original.quantity.state,'rounded');
 assert.equal(corrected.original.date,null);
 assert.equal(corrected.row.date,january);
 session.chooseProvider('Klarna',false);
 assert.equal(session.view().validated,1);
 session.setDate(february);
 assert.match(session.view().items[0].issues.join(),/Stichtag/);
 assert.throws(()=>session.setDate('2025-02-29'));
 session.setDate(january);
 session.correct('1-2',{rate:'0'});
 session.chooseProvider('Klarna',true);
 assert.equal(session.view().validated,4);
 session.share([newBalance.request]);
 await read();
 assert.equal(calls.at(-1).request.image,2);
 assert.equal(session.view().validated,4);
});

test('bounded numbers and identifiers are checked without trusting the proposal or escaping into the model',async()=>{
 for(const quantity of [
  {raw:'1,234',exact:'1.234',state:'exact'},number('10.00'),number('1e9'),
  {raw:'1.2.3',exact:'123',state:'exact'},{raw:'2',exact:null,state:'unclear'}
 ]){
  const state=await preview(one({quantity}));
  assert.equal(state.images[0].status,'failed');
  assert.equal(state.items.length,0);
 }
 assert.equal((await preview(one({quantity:number('0.001')}))).validated,1);
 assert.equal((await preview(one({quantity:number('10000000000000000000')}))).items[0].status,'review');
 const incomplete=await preview(one({provider:null}));
 assert.equal(incomplete.items[0].status,'review');
 const snapshot=confirmed(january,'10','50');
 snapshot.openingPositions[0].setupObservation=false;
 snapshot.positions[0].quoteAsOf=march;
 assert.equal((await preview(newBalance,snapshot)).items[0].status,'review');
});

test('update ISIN check agrees with the private setup validator across all possible check digits',async()=>{
 const model=confirmed(january,'10','50');
 for(const prefix of ['XX000000001','IE00BK5BQT8','LU168104359']){
  let count=0;
  for(let digit=0;digit<=9;digit++){
   const isin=prefix+digit;
   const proposal=one({isin});
   const row={...proposal.response.rows[0],quantity:'12',price:'51'};
   let accepted=true;
   try{prepareHoldings(blankModel(),{date:march,rows:[row]});}
   catch(error){assert.match(error.message,/ISIN/);accepted=false;}
   const result=await preview(proposal,model);
   assert.equal(result.items[0].status!=='review',accepted);
   if(accepted)count++;
  }
  assert.equal(count,1);
 }
});

test('immediate failure consumes each selection and requires fresh consent for just the chosen image',async()=>{
 const {session,calls,read}=start([mixed,refusal,partial,refusal,retry]);
 session.select([mixed.request,refusal.request,partial.request]);
 await read();
 session.toggleImage(1,true);
 session.toggleImage(3,true);
 assert.equal(session.view().notice,null);
 session.toggleImage(2,true);
 const retryNotice=session.view().notice;
 await session.read(retryNotice);
 await session.read(retryNotice);
 await read();
 assert.equal(session.view().notice,null);
 assert.deepEqual(calls.map(c=>c.request.image),[1,2,3,2]);
 session.toggleImage(2,true);
 assert.notEqual(session.view().notice,retryNotice);
 await session.read(retryNotice);
 assert.equal(calls.length,4);
 const final=await read();
 assert.deepEqual(calls.map(c=>c.request.image),[1,2,3,2,2]);
 assert.equal(new Set(calls.map(c=>c.attempt)).size,5);
 assert.ok(final.images.every(i=>i.status==='done'));
 assert.equal(final.items.length,8);
});

test('a complete response for a cropped image remains partial after removing another image',async()=>{
 const selected=[false,true];
 const {session,calls,read}=start([mixed],blankModel(),{isCropped:i=>selected[i-1]});
 session.select([mixed.request,partial.request].map((r,i)=>({...r,image:i+1})));
 selected.shift();
 session.remove(1);
 const result=await read();
 assert.equal(mixed.response.coverage,'complete');
 assert.equal(result.images[0].coverage,'partial');
 assert.ok(result.items.length && result.items.every(i=>i.coverage==='partial'));
 assert.deepEqual(calls[0].request,{...partial.request,image:1});
});
