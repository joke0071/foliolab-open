// Opt-in harness for the offline fixture origin only. No application entry point.
import {normalizeScreenshots} from './normalize.js';
import {createScreenshotPreview} from './index.js';

// #711 accepts only fixture pixels. Use #709's first pixel solely to reserve
// a position in its consent controller. The simulation never receives it.
const slot='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgZGAAAAAHAALpEtlMAAAAAElFTkSuQmCC';
const reasons={media:'Format nicht unterstützt oder unlesbar',too_large:'Zu groß',
 overflow:'Über der Grenze von 16 Bildern',removed:'Entfernt'};
const progress={waiting:'bereit',reading:'in Prüfung',done:'ausgewertet',failed:'fehlgeschlagen'};

function add(parent,tag,text){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 parent.append(node);
 return node;
}
function button(parent,label,run){
 const node=add(parent,'button',label);
 node.type='button';
 node.onclick=event=>{
  if(node.isConnected && event.detail<2)run();
 };
 return node;
}

export function mountWebSelection(root,{getModel,getRevision,simulate}){
 if(location.origin!=='https://preview.invalid' || root.ownerDocument!==document || typeof simulate!=='function')
  throw Error('Nur für die lokale Testvorschau.');
 const panel=root.attachShadow({mode:'open'});
 // The application shell disallows inline style elements.
 const sheet=new CSSStyleSheet();
 sheet.replaceSync(`
 :host{display:block;max-width:44rem;margin:auto;overflow-wrap:anywhere;font:1rem/1.5 system-ui}
 button{min-height:44px;max-width:100%;padding:.4rem .7rem;font:inherit;margin:.3rem .3rem .3rem 0}
 p{margin:.45rem 0} :focus-visible{outline:3px solid #bf5100}`);
 panel.adoptedStyleSheets=[sheet];
 add(panel,'h2','Lokale Testvorschau');
 add(panel,'p','Nur synthetische Bilder. Kein Versand. Eine neue Auswahl verwirft die bisherige.');
 const input=add(panel,'input');
 input.type='file';
 input.multiple=true;
 input.accept='image/png,image/jpeg,image/webp';
 input.hidden=true;
 button(panel,'Bilder auswählen',()=>input.click());
 const cancel=button(panel,'Abbrechen',()=>discard('Auswahl verworfen.'));
 // Removal changes the length of the rejection list. Keep the confirmation
 // target above it so a repeated removal cannot land on the confirmation.
 const controls=add(panel,'div');
 const summary=add(panel,'div');
 summary.id='selection';
 summary.setAttribute('role','status');
 const rows=add(panel,'div');
 let current=null;

 function discard(message){
  const previous=current;
  current=null;
  if(previous){
   for(const image of previous.images)image.png=null;
   previous.images.length=0;
   previous.controller.abort();
   previous.session?.close();
  }
  cancel.disabled=true;
  controls.replaceChildren();
  rows.replaceChildren();
  summary.textContent=message;
 }
 function live(batch){
  if(batch!==current)return false;
  if(!root.isConnected || getRevision()!==batch.revision){
   discard('Daten geändert. Bitte neu auswählen.');
   return false;
  }
  return true;
 }
 function render(batch){
  if(!live(batch))return;
  const {session,images,rejected,count}=batch;
  const state=session.view();
  if(state.closed){discard('Vorschau geschlossen.');return;}
  summary.replaceChildren();
  add(summary,'strong',count+' ausgewählt · '+images.length+' in der Vorschau · '+rejected.length+' verworfen');
  for(const [code,label] of Object.entries(reasons)){
   const numbers=rejected.filter(i=>i.error===code).map(i=>i.image);
   if(numbers.length)add(summary,'p',label+' ('+numbers.length+') · Auswahl Nr. '+numbers.join(', '));
  }
  controls.replaceChildren();
  rows.replaceChildren();
  const {notice}=state;
  // Keep the consumed action's footprint above the retry checkboxes.
  if(notice || state.locked){
   add(controls,'p',notice?.text ?? batch.lastText).id='notice';
   const send=button(controls,'Mit OpenAI auslesen',()=>{
    if(!notice || !live(batch))return;
    batch.lastText=notice.text;
    session.read(notice);
   });
   send.disabled=!notice;
   send.setAttribute('aria-describedby','notice selection');
  }
  for(const item of state.images){
   const position=item.image-1, source=images[position];
   if(item.status==='done')source.png=null;
   const label='Bild '+item.image+' (Auswahl Nr. '+source.image+')';
   add(rows,'p',label+' · '+progress[item.status]+(item.error?' · Analysefehler':''));
   if(!state.locked){
    button(rows,'Bild '+item.image+' entfernen',()=>{
     if(!live(batch))return;
     images.splice(position,1);
     rejected.push({image:source.image,error:'removed'});
     source.png=null;
     session.remove(item.image);
    });
   }else if(!state.busy && item.status!=='done'){
    const retry=add(rows,'label'), box=add(retry,'input');
    box.type='checkbox';
    box.checked=item.selected;
    box.onchange=()=>{
     if(box.isConnected && live(batch))session.toggleImage(item.image,box.checked);
    };
    retry.append(' Bild '+item.image+' erneut auswählen');
   }
  }
  if(state.items.length)add(rows,'h3',state.title+' · '+state.items.length+' Vorschläge');
  for(const item of state.items){
   const {row,before,delta}=item;
   add(rows,'p','Bild '+item.image+' · '+(row.provider||'Anbieter offen')+' · '+
    (row.name||row.symbol||row.account||'Zuordnung prüfen'));
   const amount=row.quantity?.exact??'offen';
   const change=delta==null?'':' · Differenz '+(delta==='0'||delta.startsWith('-')?'':'+')+delta;
   add(rows,'p',before==null?'Menge laut Bild · '+amount:'Bisher → Neu · '+before+' → '+amount+change);
   for(const message of [...item.issues,...item.notes])add(rows,'p',message);
  }
 }
 // Invalidate the previous notice even if the file dialog is dismissed.
 input.onclick=()=>discard('Bitte Bilder auswählen.');
 input.oncancel=()=>discard('Auswahl verworfen.');
 input.onchange=async()=>{
  const count=input.files.length;
  discard('Auswahl verworfen.');
  if(!count)return;
  const batch={count,revision:getRevision(),controller:new AbortController(),images:[],rejected:[]};
  current=batch;
  cancel.disabled=false;
  summary.textContent=count+' ausgewählt · lokale Prüfung läuft.';
  try{
   // normalizeScreenshots snapshots the FileList before its first await.
   const pending=normalizeScreenshots(input.files,{signal:batch.controller.signal});
   input.value='';
   const results=await pending;
   if(!live(batch))return;
   for(const result of results)(result.error?batch.rejected:batch.images).push(result);
   batch.session=createScreenshotPreview({
    getModel,getRevision,onChange:()=>render(batch),
    simulate:({version,image,png},attempt)=>{
     const clean=batch.images[image-1]?.png;
     if(!live(batch) || attempt.signal.aborted || png!==slot || !clean)
      throw Error('Auswahl verworfen.');
     return simulate({version,image,png:clean},attempt);
    }
   });
   batch.session.select(batch.images.map((_,i)=>({version:1,image:i+1,png:slot})));
  }catch{
   if(current===batch)discard('Lokale Prüfung fehlgeschlagen. Bitte neu auswählen.');
  }
 };
 discard('Noch keine Bilder ausgewählt.');
 return {close(){
  discard('');
  input.onchange=input.onclick=input.oncancel=null;
  panel.replaceChildren();
 }};
}
