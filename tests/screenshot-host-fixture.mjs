// Served as /src/setup-ui.js only by browser-screenshot-host.mjs.
import {bindHoldingsSetup as original} from './setup-ui.js?original';
import {mountSyntheticTransport} from '/packages/screenshot-preview/transport.js';
import {compare} from '/packages/screenshot-preview/compare.js';
import {readAnswer} from '/packages/screenshot-preview/contract.js';

export function bindHoldingsSetup(dialog,options){
 const {getModel,getRevision}=options;
 const probe=window.probe;
 const revision=()=>getRevision()+':'+probe.revision;
 function mount({signal,select,discard}){
  const root=document.createElement('div');
  root.dataset.offlineSelection='';
  const place=()=>{
   const manual=dialog.querySelector('#setupManual');
   if(manual&&!root.isConnected)manual.before(root);
  };
  place();
  // Preserve the same selection when the manual form re-renders.
  const observer=new MutationObserver(place);
  observer.observe(dialog,{childList:true});
  const comparison=!!dialog.querySelector('#setupComparison');
  let receive,reply,issued,selection,compared=false;
  const transport=mountSyntheticTransport(root,{
   getModel,getRevision:revision,
   async fetchMock(path,init){
    if(path!=='/api/v1/screenshots'||init.method!=='POST'||init.cache!=='no-store')throw Error('Unexpected mock request');
    const {version,image,png,...other}=JSON.parse(init.body);
    const bytes=Uint8Array.fromBase64(png);
    const view=new DataView(bytes.buffer);
    probe.calls.push([version,image,Object.keys(other),view.getUint32(16),view.getUint32(20),init.credentials]);
    const attempt={receive,selection,text:JSON.stringify({...probe.answer,image})};
    if(probe.delay)await new Promise(resolve=>{probe.resume=resolve;});
    if(!init.signal.aborted)reply=attempt;
    probe.replies++;
    return new Response(attempt.text,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   },
   onStatus({code,image}){
    probe.events.push(code);
    if(code!=='ok'||!receive||reply?.receive!==receive||signal.aborted)return;
    // A single reply cannot represent a batch. Never forward its first
    // partial result, even when the other responses are still pending.
    if(reply.selection!==selection||selection.length!==1||image!==1)return;
    // #727 exposes validated status, not its private controller. Use the
    // pinned public contract and comparison on the very same fixture reply.
    const {rows,coverage}=readAnswer({status:200,text:reply.text},image);
    const view=compare(getModel(),rows.map((row,i)=>({
     id:image+'-'+i,image,coverage,original:row,row,selected:true
    })));
    // Capture the authoritative comparison before any UI or test observer
    // can see it. Never issue from a callback argument or a rendered row.
    issued={receive,view,snapshot:JSON.stringify(view)};
    probe.lastView=view;
    if(probe.holdDelivery)return;
    if(receive(view)){
     receive=null;
     compared=comparison;
     const chosen=selection;
     queueMicrotask(()=>{
      if(signal.aborted||selection!==chosen||receive)return;
      cancel.click();root.hidden=!comparison;
      summary.hidden=comparison;
     });
    }
   }
  });
  const panel=root.shadowRoot;
  const files=panel.querySelector('input[type=file]');
  const [picker,cancel]=panel.querySelectorAll('button');
  const summary=panel.getElementById('selection');
  // #727 normally discards on picker open. Let the host decide on a real
  // replacement instead, preserving the pending batch on picker cancel.
  for(const type of ['click','cancel'])files.addEventListener(type,e=>e.stopImmediatePropagation(),true);
  cancel.addEventListener('click',event=>{
   if(receive&&!confirm('Bildauswahl verwerfen?'))return event.stopImmediatePropagation();
   if(receive)discard();
   issued=null;receive=null;selection=null;
  },true);
  files.addEventListener('change',event=>{
   if(!files.files.length||(receive||compared)&&!confirm('Bisherige Bildauswahl verwerfen?')){
    files.value='';event.stopImmediatePropagation();return;
   }
   root.hidden=summary.hidden=false;
   selection=Array.from(files.files,({type},i)=>({id:i+1,type}));
   compared=false;issued=null;receive=select();
   probe.attempts.push(receive);
  },true);
  // The pinned chooser has one remove control per normalized file before
  // consent. Track a real removal only when the full original order is known.
  // Rejections or ambiguous controls leave the batch in comparison only.
  const rows=summary.nextElementSibling;
  rows.addEventListener('click',event=>{
   if(!selection||!receive||!event.isTrusted||event.detail>=2)return;
   const buttons=[...rows.querySelectorAll('button')],index=buttons.indexOf(event.target);
   if(index<0||buttons.length!==selection.length)return;
   const chosen=selection;
   rows.addEventListener('click',()=>{
    if(chosen===selection&&!event.target.isConnected&&rows.querySelectorAll('button').length===chosen.length-1)
     selection=chosen.filter(file=>file.id!==chosen[index].id);
   },{once:true});
  },true);
  if(dialog.querySelector('[name=images]')){
   picker.hidden=true;
   dialog.addEventListener('change',event=>{
    if(event.target.name!=='images')return;
    event.stopImmediatePropagation();
    files.files=event.target.files;
    files.dispatchEvent(new Event('change'));
    event.target.value='';
   },{capture:true,signal});
  }
  signal.addEventListener('abort',()=>{
   issued=null;observer.disconnect();transport.close();root.remove();
  },{once:true});
  return ()=>issued;
 }
 return original(dialog,{...options,getRevision:revision,commit:()=>{probe.commits++;throw Error('Read-only');}},mount);
}
