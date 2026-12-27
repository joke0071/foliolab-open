// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-transport.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchScreenshotBrowser,navigateOffline} from './screenshot-browser.mjs';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url)));
const browser=await launchScreenshotBrowser();
try{
 const page=await browser.newPage({serviceWorkers:'block'});
 const unexpected=[];
 page.on('pageerror',()=>unexpected.push('pageerror'));
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(request.method()==='GET' && url.origin==='https://preview.invalid' && !url.search){
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="root"></div>'});
   if(/^\/(src|src\/screenshot-preview)\/[\w-]+\.js$/.test(url.pathname))
    return route.fulfill({contentType:'text/javascript',path:'.'+url.pathname});
  }
  unexpected.push(request.method());
  return route.abort();
 });
 await navigateOffline(page,'https://preview.invalid/','transport');
 const result=await page.evaluate(async([opening,current,late])=>{
  const {mountSyntheticTransport}=await import('/src/screenshot-preview/transport.js');
  const {blankModel}=await import('/src/model.js');
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  const until=async test=>{
   const start=performance.now();
   while(!test()){
    if(performance.now()-start>3000)throw Error('Timed out waiting for test state');
    await new Promise(requestAnimationFrame);
   }
  };
  const root=document.querySelector('#root'),model=blankModel();
  const canvas=new OffscreenCanvas(4096,16);
  canvas.getContext('2d').fillRect(0,0,4096,16);
  const file=new File([await canvas.convertToBlob({type:'image/jpeg'})],'private.jpg',{type:'image/jpeg'});
  const invalid=new File(['bad'],'private.png',{type:'image/png'});
  const ids=[],calls=[],events=[];
  const uuid=crypto.randomUUID.bind(crypto);
  crypto.randomUUID=()=>{const id=uuid();ids.push(id);return id;};
  let online=true,reply,active=0,peak=0,revision=1;
  const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
  const json=(data,status=200)=>new Response(JSON.stringify({version:1,...data}),{status,headers});
  const ok=image=>json({image,coverage:'complete',rows:[]});
  const options={getModel:()=>model,getRevision:()=>revision,online:()=>online,
   timeoutMs:250,onStatus:event=>events.push(event)};
  for(const fetchMock of [undefined,window.fetch]){
   const disabled=mountSyntheticTransport(root,{...options,fetchMock});
   check(disabled.status==='unavailable' && events.pop().code==='unavailable' && !root.shadowRoot,'unavailable transport');
  }
  const session=mountSyntheticTransport(root,{...options,fetchMock:async(path,init)=>{
   const {version,image,png,...extra}=JSON.parse(init.body);
   const bytes=atob(png),view=new DataView(Uint8Array.from(bytes.slice(0,24),c=>c.charCodeAt(0)).buffer);
   const attempt=init.headers['X-FolioLab-Attempt'];
   calls.push({image,attempt,signal:init.signal,valid:path==='/api/v1/screenshots' &&
    init.method==='POST' && init.mode==='same-origin' && init.cache==='no-store' &&
    init.credentials==='omit' && init.redirect==='error' && init.referrerPolicy==='no-referrer' &&
    init.headers['Content-Type']==='application/json' && Object.keys(init.headers).length===2 &&
    attempt===ids.at(-1) && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(attempt) &&
    version===1 && !Object.keys(extra).length && bytes.slice(1,4)==='PNG' &&
    view.getUint32(16)===2048 && view.getUint32(20)===8 && btoa(bytes)===png});
   peak=Math.max(peak,++active);
   try{return await reply(image);}finally{active--;}
  }});
  const panel=root.shadowRoot;
  const button=label=>[...panel.querySelectorAll('button')].find(b=>b.textContent===label);
  const send=()=>button('Mit OpenAI auslesen');
  const cancel=()=>button('Abbrechen').click();
  const select=async(files=[file,file])=>{
   const input=panel.querySelector('input[type=file]'),transfer=new DataTransfer();
   for(const f of files)transfer.items.add(f);
   input.files=transfer.files;
   input.dispatchEvent(new Event('change'));
   await until(()=>panel.querySelector('#selection').textContent.includes('verworfen'));
  };
  const finished=()=>panel.textContent.includes('fehlgeschlagen') && !!panel.querySelector('input[type=checkbox]');
  await select([invalid]);
  check(!send(),'invalid selection');
  await select();
  const stale=send();
  cancel();
  stale.click();
  await select();
  revision++;
  send().click();
  check(!calls.length && !ids.length,'unconfirmed attempt');

  reply=async image=>{
   await new Promise(resolve=>setTimeout(resolve,5));
   return image===1?json({error:'refused'},502):ok(image);
  };
  await select([file,invalid,file]);
  check(!calls.length && !ids.length,'selection dispatched');
  send().click();send().click();
  await until(finished);
  check(calls.map(c=>c.image).join()==='1,2' && ids.length===2 && peak===1,'double click or parallel dispatch');
  check(events.map(e=>e.code).join()==='refused,ok','continuation');
  panel.querySelector('input[type=checkbox]').click();
  reply=image=>new Response(JSON.stringify({version:1,image,coverage:'complete',rows:[]}).padEnd(65_536),{headers});
  send().click();
  await until(()=>events.length===3);
  check(events.at(-1).code==='ok' && calls[2].image===1 && calls[2].attempt!==calls[0].attempt,'manual attempt at limit');

  async function stop(code,handler,expected=1){
   const before=calls.length,reported=events.length;
   reply=handler;
   await select();
   send().click();
   await until(finished);
   check(calls.length===before+expected && events.length===reported+1 && events.at(-1).code===code &&
    send().disabled && !panel.querySelector('input[type=checkbox]').checked,'stop '+code);
  }
  await stop('limited',()=>json({error:'limited'},429));
  online=false;
  await stop('offline',ok,0);
  online=true;
  await stop('interrupted',()=>{throw Error('private failure');});
  await stop('invalid_response',()=>ok(2));
  await stop('invalid_response',()=>json({error:'limited'},400));
  await stop('invalid_response',()=>new Response('{"version":1,"version":1,"error":"limited"}',{headers,status:429}));
  await stop('invalid_response',()=>new Response(new Uint8Array(65_537),{headers}));
  await stop('invalid_response',()=>new Response('{}',{headers:{...headers,'content-encoding':'gzip'}}));
  let cancelled=false;
  await stop('timeout',()=>new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers}));
  check(cancelled && calls.at(-1).signal.aborted,'body timeout');
  let release;
  const delayed=()=>new Promise(resolve=>{release=()=>resolve(ok(1));});
  await stop('timeout',delayed);
  check(calls.at(-1).signal.aborted,'fetch timeout');
  release();
  reply=delayed;
  await select();
  send().click();
  revision++;
  release();
  await until(()=>events.at(-1).code==='stale' && !send());
  await select();
  send().click();
  cancel();
  const count=calls.length;
  await until(()=>events.at(-1).code==='aborted');
  release();
  await new Promise(resolve=>setTimeout(resolve,25));
  check(calls.length===count && events.at(-1).code==='aborted' && !send(),'late result or retry');

  // Keep a real comparison visible while image 2 times out, then deliver its valid row.
  const {prepareHoldings}=await import('/src/setup-holdings.js');
  const {readAnswer}=await import('/src/screenshot-preview/contract.js');
  Object.assign(model,prepareHoldings(model,{date:opening.date,rows:[{...opening,quantity:'10',price:'50',reported:'500'}]}).draft);
  revision++;
  late.image=2;
  check(readAnswer({status:200,text:JSON.stringify(late)},2).rows.length===1,'valid late fixture');
  reply=image=>image===1?json(current):new Promise(resolve=>{release=()=>resolve(json(late));});
  await select();
  send().click();
  await until(finished);
  const before=panel.textContent,reported=events.length;
  check(before.includes('Bisher → Neu · 10 → 12 · Differenz +2') && events.at(-1).code==='timeout','visible comparison');
  release();
  await until(()=>active===0);
  await new Promise(requestAnimationFrame);
  check(panel.textContent===before && events.length===reported && calls.length===count+2,'late row changed preview');
  check(calls.every(c=>c.valid) && new Set(calls.map(c=>c.attempt)).size===calls.length,'v1 envelope and attempts');
  check(!JSON.stringify(events).includes('private'),'raw error');
  session.close();
  return {calls:calls.length,peak,lateRowIgnored:true};
 },[cases[0].response.rows[0],cases[5].response,cases[4].response]);
 assert.deepEqual(unexpected,[]);
 console.log(browser.browserType().name()+' '+browser.version()+' · offline v1 transport, consent, limits, timeout and abort OK',result);
}finally{await browser.close();}
