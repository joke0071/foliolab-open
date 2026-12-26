// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-web.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import service from '../src/screenshot-preview/service.js';

assert.equal(service,null);
const origin='https://folio.example.invalid',url=origin+'/api/v1/screenshots';
const {cases}=JSON.parse(readFileSync('tests/fixtures/screenshot-v1.json'));
const fixture=cases.find(c=>c.id==='priceOnly');
const browser=await chromium.launch({executablePath:process.env.SETUP_BINARY,args:['--disable-background-networking']});
try{
 const page=await browser.newPage({offline:true,serviceWorkers:'block'});
 const errors=[],calls=[];
 page.setDefaultTimeout(7500);
 page.on('pageerror',error=>errors.push(error.message));
 const mock=`
 import {planWebExchange} from '/offline/screenshot-web.js';
 export default async function simulate(path,init){
  const {request,receive}=planWebExchange(path,init);
  const {version,image,png,...extra}=await request.json();
  await window.recordPlan({url:request.url,method:request.method,mode:request.mode,credentials:request.credentials,
   cache:request.cache,redirect:request.redirect,referrerPolicy:request.referrerPolicy,headers:[...request.headers],
   version,image,clean:png.startsWith('iVBORw0KGgo')&&!Object.keys(extra).length});
  const reply=Response.json({...window.answer,image:window.reply.image},{headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
   'X-Content-Type-Options':'nosniff'}});
  Object.defineProperties(reply,{url:{value:window.reply.url},redirected:{value:window.reply.redirected},type:{value:'basic'}});
  return receive(reply);
 }`;
 await page.exposeFunction('recordPlan',plan=>{calls.push(plan);});
 let simulated=false;
 await page.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url()),path=u.pathname.slice(1)||'index.html';
  if(u.origin===origin&&req.method()==='GET'&&!u.search&&!req.postData()){
   if(simulated&&path==='src/screenshot-preview/service.js')
    return route.fulfill({contentType:'text/javascript',body:mock});
   if(/^(offline\/screenshot-web\.js|index\.html|styles\.css|manifest\.webmanifest|src\/(?:screenshot-preview\/)?[\w-]+\.js|src\/fonts\/[\w-]+\.woff2|icons\/[\w.-]+)$/.test(path))
    return route.fulfill({path});
  }
  errors.push(req.method());
  return route.abort();
 });
 const panel=page.locator('[data-screenshot-selection]'),comparison=page.locator('#setupComparison');
 const button=name=>panel.getByRole('button',{name,exact:true});
 async function open(){
  await page.goto(origin+'/');
  await page.waitForFunction(()=>performance.getEntriesByName('foliolab-interactive').length);
  await page.locator('#dashboardAddAsset').click();
 }
 await open();
 await panel.getByText(/nicht freigeschaltet.*Manuelle Eingabe/).waitFor();
 assert.equal(await panel.locator('input[type=file]').count(),0);
 simulated=true;
 await open();
 await page.evaluate(answer=>{window.answer=answer;},fixture.response);
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('Bilder auswählen').click()]);
 await chooser.setFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(fixture.request.png,'base64')});
 await panel.locator('#notice').waitFor();
 assert.match(await panel.locator('#notice').innerText(),/1 Bild.*OpenAI.*0,05/);
 const attempts=new Set();
 for(const change of [{url:''},{url:origin+'/other'},{url:url+'?x'},{url:url.replace('folio.','alias.')},
                      {redirected:true},{image:2},null]){
  await page.evaluate(reply=>{window.reply=reply;},{url,redirected:false,image:1,...change});
  assert.equal(calls.length,attempts.size);
  await button('Mit OpenAI auslesen').click();
  if(change){
   const retry=panel.getByRole('checkbox',{name:/Bild 1 erneut/});
   await retry.waitFor();
   assert.equal(await comparison.innerText(),'');
   assert.equal(await retry.isChecked(),false);
   await retry.check();
  }else await comparison.locator('input:checked').waitFor();
  assert.equal(calls.length,attempts.size+1);
  const plan=calls.at(-1),id=Object.fromEntries(plan.headers)['x-foliolab-attempt'];
  assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.ok(!attempts.has(id));
  attempts.add(id);
  assert.deepEqual(plan,{url,method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',
   redirect:'error',referrerPolicy:'no-referrer',version:1,image:1,clean:true,
   headers:[['content-type','application/json'],['x-foliolab-attempt',id],['x-foliolab-csrf','1']]});
 }
 await button('Abbrechen').click();
 assert.equal(await comparison.innerText(),'');
 assert.deepEqual(errors,[]);
 console.log('PASS',browser.version(),'disabled default, offline wizard, exact web request and reply URL, manual attempts, discard');
}finally{await browser.close();}
