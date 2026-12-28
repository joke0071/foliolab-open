// Isolated, synthetic-only entry point. No file reader, network, storage or commit capability.
import {readAnswer,canContinue,checkRow,hasFields,amounts} from './contract.js';
import {compare,entryTitle} from './compare.js';
import {localToday} from '../cash-terms.js';
import {validCalendarDate} from '../transactions.js';
import {setupNumber,holdingMatches} from '../setup-holdings.js';

// The chooser owns the decoded bytes. Only normalized selections can
// reach the injected transport, which rechecks the exact PNG reference.
function check(request,index){
 if(!hasFields(request,['version','image','png'])||request.version!==1||request.image!==index+1||
    typeof request.png!=='string'||!request.png.startsWith('iVBORw0KGgo')||request.png.length>2796204)
  return 'Ungültiges Bild.';
 if(index>=16)return 'Höchstens 16 Bilder pro Auswahl.';
 return null;
}

export function createScreenshotPreview({getModel,getRevision,simulate,web=false,isCropped=()=>false,online=()=>true,onChange=()=>{}}){
 const revision=getRevision();
 let images=[],observations=[],running=null,closed=false,locked=false,day=null,notice=null;
 const stale=()=>getRevision()!==revision;
 const pending=()=>images.filter(x=>x.selected && x.status!=='done');
 function invalidate(){
  notice=null;
  onChange();
 }
 function select(requests){
  if(closed||running||locked||stale()||!Array.isArray(requests))return;
  day=null;
  observations=[];
  images=Array.from(requests,(request,index)=>{
   const issue=check(request,index);
   return {image:index+1,png:issue?null:request.png,status:'waiting',issue,selected:true};
  });
  invalidate();
 }
 function remove(image){
  if(locked||closed||running)return;
  const next=images.filter(i=>i.image!==image);
  if(next.length===images.length)return;
  select(next.map(({png},i)=>({version:1,image:i+1,png})));
 }
 function toggleImage(image,selected){
  if(!locked||closed||running)return;
  const item=images.find(i=>i.image===image);
  if(item&&item.status!=='done'){item.selected=Boolean(selected);invalidate();}
 }
 function view(){
  if(!closed && stale())dispose();
  if(closed)return {closed:true,stale:stale()};
  const model=getModel();
  const hint=!simulate?'Dienst nicht eingerichtet.':!online()?'Offline. Später erneut auswählen.':null;
  const n=pending().length;
  if(!hint && !running && n && !images.some(i=>i.issue)){
   const cost=(n*5/100).toFixed(2).replace('.',',');
   notice??=Object.freeze({count:n,text:
    (web?'Du sendest ':'Simulation ohne Versand. Im Betrieb gehen ')+n+(n===1?' Bild':' Bilder')+
    ' über den Cloudflare Worker dieser Instanz an OpenAI. API-Kosten bis '+cost+
    ' USD möglich. OpenAI kann Inhalte aufbewahren. Sensible Angaben vorher ausschneiden.'+
    (locked?' Erneute Versuche können erneut Kosten verursachen.':'')});
  }else notice=null;
  return {title:entryTitle(model),revision,locked,busy:Boolean(running),notice,hint,
   images:images.map(({image,status,issue,selected,error,coverage})=>({image,status,issue,selected,error,coverage})),
   ...structuredClone(compare(model,observations,day))};
 }
 // A notice belongs to exactly one selection and one action, including manual retries.
 async function read(accepted){
  if(!accepted||accepted!==notice||closed||running||stale()||!online()||!simulate)return;
  const controller=new AbortController();
  const {signal}=controller;
  running=controller;
  locked=true;
  notice=null;
  // Consume the entire selection before the first callback. Even an immediate failure
  // or a stop before the next image must not arm a second action on re-render.
  const batch=pending();
  for(const item of batch)item.selected=false;
  try{
   for(const item of batch){
    if(signal.aborted||stale()||!online())break;
    const {image,png}=item;
    item.status='reading';
    item.error=null;
    onChange();
    if(signal.aborted||stale())break;
    try{
     const request={version:1,image,png};
     const reply=await simulate(request,{attempt:crypto.randomUUID(),signal});
     if(signal.aborted||stale())break;
     const body=readAnswer(reply,image);
     if(body.error){
      item.status='failed';
      item.error=body.error;
      if(!canContinue.has(body.error))break;
      continue;
     }
     item.status='done';
     item.png=null;
     // A complete reading of a crop cannot establish a full account balance.
     item.coverage=isCropped(image)?'partial':body.coverage;
     body.rows.forEach((row,i)=>observations.push({
      id:image+'-'+i,image,coverage:item.coverage,original:row,row,selected:true
     }));
    }catch(error){
     if(!signal.aborted){
      item.status='failed';
      item.error=['offline','timeout','invalid_response'].includes(error?.code)?error.code:'interrupted';
     }
     break;
    }
   }
  }finally{
   if(!closed){
    if(stale())close();
    else{running=null;invalidate();}
   }
  }
 }
 function dispose(){
  closed=true;
  running?.abort();
  running=null;
  for(const image of images)image.png=null;
  images=[];
  observations=[];
  notice=null;
 }
 function close(){
  dispose();
  onChange();
 }
 function setDate(value){
  if(closed||running||stale())return;
  if(value && (!validCalendarDate(value)||value>localToday()))throw Error('Stichtag bis heute angeben.');
  day=value||null;
  onChange();
 }
 function choose(id,selected){
  if(closed||running||stale())return;
  const item=observations.find(o=>o.id===id);
  if(item){item.selected=Boolean(selected);onChange();}
 }
 function chooseProvider(provider,selected){
  if(closed||running||stale())return;
  for(const item of observations)if(item.row.provider===provider)item.selected=Boolean(selected);
  onChange();
 }
 // The ID comes from a local option object, never from a response field.
 function bindAccount(id,account){
  if(closed||running||stale())return;
  const item=observations.find(o=>o.id===id);
  if(!item||item.localAccountId)return;
  const {provider,account:label}=item.original;
  const {accounts,ambiguous}=holdingMatches(getModel(),provider,label||account.name);
  if(label&&!ambiguous&&!item.original.uncertain.includes('account')||!accounts.some(a=>a.id===account.id))return;
  const row={...item.row,account:account.name,uncertain:item.row.uncertain.filter(k=>k!=='account')};
  checkRow(row,item.manual);
  item.localAccountId=account.id;
  item.row=row;
  onChange();
 }
 function correct(id,changes){
  if(closed||running||stale())return;
  const item=observations.find(o=>o.id===id);
  if(!item)return;
  const row=structuredClone(item.row);
  const manual=[...(item.manual||[])];
  for(const [key,value] of Object.entries(changes)){
   if(key==='account'&&item.localAccountId)throw Error('Konto bereits gewählt.');
   if(!Object.hasOwn(row,key)||['box','uncertain','type'].includes(key)||typeof value!=='string')throw Error('Feld prüfen.');
   const input=value.trim();
   row[key]=input||null;
   if(input && amounts.includes(key)){
    const number=key==='rate'&&/^0+([.,]0+)?$/.test(input)?'0':setupNumber(input);
    if(!manual.includes(key))manual.push(key);
    row[key]={raw:input,exact:number,state:'exact'};
   }
   row.uncertain=row.uncertain.filter(k=>k!==key);
  }
  checkRow(row,manual);
  item.manual=manual;
  item.row=row;
  onChange();
 }
 return {select,share:select,remove,toggleImage,view,read,close,bindAccount,correct,setDate,choose,chooseProvider};
}
