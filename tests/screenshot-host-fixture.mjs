// Served as /src/setup-ui.js only by browser-screenshot-host.mjs.
import {watchObservation} from '/w07-etf-proof.js';
import {bindHoldingsSetup as original,takeMatch} from './setup-ui.js?original';
import {blankModel} from './model.js';
import {mountSyntheticTransport} from '/packages/screenshot-preview/transport.js';
import {compare} from '/packages/screenshot-preview/compare.js';
import confirmedSource from '/fixture-source.js';
import {readAnswer} from '/packages/screenshot-preview/contract.js';

export function bindHoldingsSetup(dialog,options){
 const {getModel,getRevision}=options;
 const probe=window.probe;
 const bindings=confirmedSource?.bindings;
 const revision=()=>getRevision()+':'+probe.revision;
 const review=watchObservation(probe,confirmedSource,getModel,revision);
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
  const setup=!!dialog.querySelector('[name=images]');
  const batches=new WeakMap();
  let receive,reply,issued,compared=false,selection;
  const transport=mountSyntheticTransport(root,{
   // The embedded chooser has no authority to match against the portfolio.
   // Existing holdings still require the bound single-row handoff.
   getModel:blankModel,getRevision:revision,
   async fetchMock(path,init){
    if(path!=='/api/v1/screenshots'||init.method!=='POST'||init.cache!=='no-store')throw Error('Unexpected mock request');
    const {version,image,png,...other}=JSON.parse(init.body);
    const selection=transport.selection?.();
    const active=selection?.images[image-1];
    if(!active||active.image!==image||active.status!=='reading'||!active.source)
     throw Error('Bildauswahl nicht bestätigt.');
    const bytes=Uint8Array.fromBase64(png);
    const view=new DataView(bytes.buffer);
    probe.calls.push([version,image,Object.keys(other),view.getUint32(16),view.getUint32(20),init.credentials]);
    probe.selections.push(selection.images.map(item=>item.source));
    const attempt={receive,selection,text:JSON.stringify({...(probe.answers?.[image-1]??probe.answer),image})};
    if(probe.delay)await new Promise(resolve=>{probe.resume=resolve;});
    if(!init.signal.aborted)reply=attempt;
    probe.replies++;
    return new Response(attempt.text,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   },
   onStatus({code,image}){
    probe.events.push(code);
    if(code!=='ok'||!receive||reply?.receive!==receive||signal.aborted)return;
    // Collect only validated replies from this live selection. Never deliver a partial batch.
    const started=reply.selection,current=transport.selection?.();
    if(!current||!started||started.generation!==current.generation||current.generation.aborted||
       current.images.length!==started.images.length||!bindings&&!setup&&current.images.length!==1)return;
    const active=current.images[image-1];
    if(active?.image!==image||active.status!=='reading'||active.source!==started.images[image-1].source)return;
    const {rows,coverage}=readAnswer({status:200,text:reply.text},image);
    if(!bindings&&!setup&&rows.length!==1)return;
    const batch=batches.get(current.generation)??new Map();
    batches.set(current.generation,batch);
    batch.set(image,{source:active.source,items:rows.map((row,i)=>({
     id:image+'-'+i,image,coverage,original:row,row,selected:true
    }))});
    if(!current.images.every(item=>(item===active||item.status==='done')&&
       batch.get(item.image)?.source===item.source))return;
    const view=compare(getModel(),current.images.flatMap(item=>batch.get(item.image).items));
    // Capture the authoritative comparison before any UI or test observer
    // can see it. Never issue from a callback argument or a rendered row.
    issued={receive,view,snapshot:JSON.stringify(view),confirmedSource,confirmedSources:bindings};
    probe.lastView=view;
    if(probe.holdDelivery)return;
    takeMatch();
    if(receive(view)){
     receive=null;
     compared=comparison;
     const chosen=issued;
     // #727 clears the picker after delivery. The host selection lasts
     // until a real replacement or the end of this dialog step.
     if(!bindings&&comparison)review(takeMatch(),chosen,()=>!signal.aborted&&chosen.receive===selection);
     queueMicrotask(()=>{
      if(signal.aborted||issued!==chosen||receive)return;
      if(!bindings)cancel.click();
      root.hidden=!comparison;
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
   issued=null;receive=null;
  },true);
  files.addEventListener('change',event=>{
   if(!files.files.length||(receive||compared)&&!confirm('Bisherige Bildauswahl verwerfen?')){
    files.value='';event.stopImmediatePropagation();return;
   }
   root.hidden=summary.hidden=false;
   compared=false;issued=null;selection=receive=select();
   probe.attempts.push(receive);
  },true);
  if(setup){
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
 if(bindings)return original(dialog,options,mount);
 return original(dialog,{...options,getRevision:revision,commit:()=>{probe.commits++;throw Error('Read-only');}},mount);
}
