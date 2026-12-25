import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

// Standalone local entry. All application modules, storage and the watchdog
// run directly from disk. No URL parameter or persisted display preference.
function mount(app,preference){
 if(preference===false)return app.startApplication({initiallyHidden:false});
 const dialog=document.createElement('dialog'),button=document.createElement('button');
 dialog.setAttribute('aria-label','Testansicht verdeckt');
 dialog.addEventListener('cancel',event=>event.preventDefault());
 button.type='button';button.id='previewToggle';
 let cold=true,conceal=false;
 function lock(){
  if(!cold&&!dialog.open){
   app.setDashboardAmountsHidden(true,button);
   button.textContent='Aufdecken';
   button.removeAttribute('style');
   dialog.append(button);document.body.append(dialog);dialog.showModal();
  }
  if(!document.hidden)button.focus({preventScroll:true});
 }
 function place(label){
  button.textContent=label;
  Object.assign(button.style,{position:'fixed',right:'8px',bottom:'72px',zIndex:99999});
  document.body.append(button);
 }
 button.addEventListener('keydown',event=>{
  if(event.repeat&&['Enter',' '].includes(event.key))event.preventDefault();
 });
 button.addEventListener('click',event=>{
  if(!event.isTrusted||document.hidden){event.stopImmediatePropagation();return;}
  conceal=!cold&&!dialog.open;
  if(!conceal){
   cold=false;
   dialog.close();dialog.remove();
   place('Verdecken');button.focus({preventScroll:true});
  }
 },true);
 app.bindDashboardMaskPreview(button);
 button.addEventListener('click',()=>{if(conceal)lock();});
 window.addEventListener('pagehide',lock,true);
 window.addEventListener('pageshow',event=>{if(event.persisted)lock();},true);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden||dialog.open||cold)lock();
 },true);
 place('Aufdecken');
 app.startApplication({initiallyHidden:true,trigger:button});
}

const base='http://127.0.0.1:4173/',root=new URL('../',import.meta.url),temporary=[];
const html=readFileSync(new URL('index.html',root),'utf8');
const entry='<script id="appEntry" type="module" src="./src/app.js"></script><script type="module" src="./src/app-entry.js"></script>';
assert.ok(html.includes(entry));
function localEntry(preference){
 const name='ux06-'+randomUUID();
 const write=(file,body)=>{
  const path=new URL(file,root);
  writeFileSync(path,body,{flag:'wx'});temporary.push(path);
 };
 write(name+'.js',"import * as app from './src/app.js';\nimport './src/app-entry.js';\n("+mount+")(app,"+JSON.stringify(preference)+");");
 write(name+'.html',html.replace(entry,'<script type="module" src="./'+name+'.js"></script>'));
 return base+name+'.html';
}

const model=blankModel();
model.settings.autoRefresh='off';
model.settings.solanaRpc='https://example.invalid/Test-S94381';
model.providers.push(createProvider({id:'p',name:'Testbank-87313'}));
model.accounts.push(createAccount({id:'a',providerId:'p',name:'Depot TEST-8462',type:'securities'},model));
const id='alpha';
model.positions.push(createPosition({id,name:'Test-ETF 62914',kind:'etf',providerId:'p',accountId:'a',quantity:0,price:99},model));
executeTransaction(model,{type:'deliver_in',positionId:id,date:'2026-01-05',quantity:987.65,
 opening:{boundary:'start',marketValueEUR:'96789.7'}});
model.priceHistories[id]={source:'CSV (selbst geprüft)',currency:'EUR',points:[
 {date:'2026-01-05',total:98},{date:'2026-01-06',total:99}]};
const markers=/S94381|87313|TEST-8462|62914|97[.\s]?777[,.]35|987[,.]65|Interaktiver Vermögensverlauf/i;
const charts='[data-chart-points],#miniChart svg,#historyChart svg,canvas,.chart-tooltip';

function monitor({pattern,charts}){
 const marker=new RegExp(pattern,'i');
 const audit=window.audit={locked:true,ready:0,frames:0,leaks:[],events:[],writes:[]};
 const inspect=stage=>{
  const root=document.documentElement;
  if(root&&(marker.test(root.outerHTML)||root.querySelector(charts)))audit.leaks.push(stage);
 };
 const changes=new MutationObserver(records=>{
  if(!audit.locked)return;
  for(const record of records){
   if(marker.test(record.oldValue||'')||[...record.addedNodes].some(node=>
    marker.test(node.outerHTML||node.textContent)||node.matches?.(charts)||node.querySelector?.(charts))){
    audit.leaks.push('mutation');break;
   }
  }
 });
 changes.observe(document,{subtree:true,childList:true,characterDataOldValue:true,attributeOldValue:true});
 function frame(){
  if(audit.locked){audit.frames++;inspect('frame');}
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
 document.addEventListener('click',event=>{
  if(event.target.id!=='previewToggle'||!event.isTrusted||document.hidden)return;
  if(event.target.textContent==='Aufdecken')audit.locked=false;
 },true);
 document.addEventListener('click',event=>{
  if(event.target.id==='previewToggle'&&event.target.closest('dialog')){audit.locked=true;inspect('manual');}
 });
 addEventListener('foliolab:ready',()=>{
  audit.ready++;audit.at=performance.now();inspect('ready');
  audit.neutral=Boolean(document.querySelector('[data-masked-panel]:not([hidden])'))&&!document.querySelector('.layout').inert;
 });
 addEventListener('foliolab:ready',()=>{
  function record(event){
   if(document.hidden||event.type==='pagehide'||event.persisted)audit.locked=true;
   if(audit.locked)inspect(event.type);
   audit.events.push([event.type,document.visibilityState,event.persisted===true,event.isTrusted,
    Boolean(document.querySelector('dialog[open] #previewToggle'))]);
  }
  document.addEventListener('visibilitychange',record);
  for(const type of ['pagehide','pageshow','freeze','resume'])addEventListener(type,record,true);
 },{once:true});
 for(const [target,keys] of [[Storage.prototype,['setItem','removeItem','clear']],[IDBObjectStore.prototype,['add','put','delete','clear']]]){
  for(const key of keys){
   const fn=target[key];
   target[key]=function(...args){audit.writes.push(key);return fn.apply(this,args);};
  }
 }
}

function cleanupEntries(){
 for(const file of temporary.splice(0))unlinkSync(file);
}
export {base,charts,cleanupEntries,localEntry,markers,model,monitor};
