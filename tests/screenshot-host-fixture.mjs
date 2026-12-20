// Served as /src/setup-ui.js only by browser-screenshot-host.mjs.
// Retain the actual #735 dialog, step, fields, image cards and proposal review.
import {bindHoldingsSetup as original} from './setup-ui.js?original';
import {mountSyntheticTransport} from '/packages/screenshot-preview/transport.js';
import {setupRow} from '/packages/screenshot-preview/compare.js';

export function bindHoldingsSetup(dialog,options){
 const {host,getModel,getRevision}=options;
 const probe=window.probe;
 let selection=null;
 function clear(){
  selection?.transport.close();
  selection?.root.remove();
  selection=null;
  delete probe.review;delete probe.suggestion;
 }
 function attach(){
  const manual=dialog.querySelector('#setupManual');
  if(!manual)return;
  const hasPicker=Boolean(dialog.querySelector('[name=images]'));
  // On a populated portfolio the real Positions handoff is manual-only.
  // Mount the same offline selector here for a read-only comparison.
  const root=document.createElement('div');
  root.dataset.offlineSelection='';
  manual.before(root);
  const revision=()=>getRevision()+':'+probe.revision;
  const start=revision();
  const current={root,dirty:false};
  selection=current;
  let prepared;
  current.transport=mountSyntheticTransport(root,{
   getModel,getRevision:revision,
   async fetchMock(path,init){
    if(path!=='/api/v1/screenshots'||init.method!=='POST'||init.cache!=='no-store')throw Error('Unexpected mock request');
    const {version,image,png,...other}=JSON.parse(init.body);
    const bytes=Uint8Array.fromBase64(png);
    const view=new DataView(bytes.buffer);
    probe.calls.push([version,image,Object.keys(other),view.getUint32(16),view.getUint32(20),init.credentials]);
    if(probe.delay)await new Promise(resolve=>{probe.resume=resolve;});
    if(hasPicker&&!init.signal.aborted&&revision()===start&&selection===current)
     prepared=new File([bytes],'normalized.png',{type:'image/png'});
    probe.replies++;
    return new Response(JSON.stringify({...probe.answer,image}),{
     headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
    });
   },
   onStatus({code}){probe.events.push(code);}
  });
  // Only an unambiguous first-setup result goes back through the real
  // image collector. The populated case stays a read-only comparison.
  probe.review=view=>{
   if(!hasPicker||!prepared||selection!==current||revision()!==start||view.busy||
      view.validated!==1||view.items.length!==1||view.items[0].status!=='new')return;
   const [item]=view.items,{row}=item;
   const transfer=new DataTransfer();
   transfer.items.add(prepared);
   prepared=null;
   const input=dialog.querySelector('[name=images]');
   probe.suggestion={provider:row.provider,date:row.date,warnings:item.notes,rows:[{...setupRow(item),line:1}]};
   input.files=transfer.files;
   current.forwarding=true;
   try{input.dispatchEvent(new Event('change',{bubbles:true}));}
   finally{current.forwarding=false;}
   // Once the real image card owns the proposal, retire the transient preview.
   queueMicrotask(()=>{
    if(selection!==current)return;
    reset();root.hidden=true;
   });
  };
  const panel=root.shadowRoot;
  const files=panel.querySelector('input[type=file]');
  // The upstream demo discards on click, even on picker cancellation.
  // Transfer ownership only on a non-empty, explicitly accepted replacement.
  files.onclick=files.oncancel=null;
  if(hasPicker)panel.querySelector('button').hidden=true;
  const cancel=[...panel.querySelectorAll('button')].find(b=>b.textContent==='Abbrechen');
  const discard=cancel.onclick;
  function reset(){
   discard({detail:1});current.dirty=false;prepared=null;
  }
  cancel.onclick=()=>{if(confirm('Bildauswahl verwerfen?'))reset();};
  const change=files.onchange;
  files.onchange=()=>{
   if(!files.files.length)return;
   if(current.dirty&&!confirm('Bisherige Bildauswahl verwerfen?')){files.value='';return;}
   root.hidden=false;current.dirty=true;prepared=null;
   return change();
  };
  current.files=files;
 }
 dialog.addEventListener('change',event=>{
  if(!selection||selection.forwarding||event.target.name!=='images')return;
  event.stopImmediatePropagation();
  const {files}=selection;
  files.files=event.target.files;
  files.dispatchEvent(new Event('change'));
  event.target.value='';
 },true);
 // Manual type changes replace the step's DOM. Keep the same pending batch.
 new MutationObserver(()=>{
  if(!selection)return;
  const manual=dialog.querySelector('#setupManual');
  if(manual&&!selection.root.isConnected)manual.before(selection.root);
  for(const button of dialog.querySelectorAll('[data-setup=depot],[data-setup=sources]'))button.disabled=true;
 }).observe(dialog,{childList:true});
 const wrapped={
  ...host,
  begin(step,restore){
   if(!host.begin(step,restore))return false;
   if(!step.offline){
    const {isDirty,clear:release}=step;
    step.offline=true;
    step.isDirty=()=>Boolean(selection?.dirty)||isDirty();
    step.clear=()=>{clear();release();};
   }
   return true;
  },
  show(){
   const opened=host.show();
   if(opened)attach();
   return opened;
  }
 };
 return original(dialog,{...options,host:wrapped,commit:()=>{probe.commits++;throw Error('Read-only');}});
}
