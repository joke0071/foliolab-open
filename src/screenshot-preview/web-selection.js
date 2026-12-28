import {chooseRegion,cropStyle} from './crop.js';
import {normalizeScreenshots} from './normalize.js';
import {createScreenshotPreview} from './index.js';

const reasons={media:'Format nicht unterstützt oder unlesbar',too_large:'Zu groß',
 overflow:'Über der Grenze von 16 Bildern',removed:'Entfernt'};
const progress={waiting:'bereit',reading:'in Prüfung',done:'ausgewertet',failed:'fehlgeschlagen'};

function failureMessage(code){
 if(code==='offline')return 'Offline. Bitte die Verbindung prüfen.';
 if(code==='unauthorized')return 'Anmeldung fehlt oder ist abgelaufen.';
 if(code==='forbidden')return 'Kein Zugriff auf die Bilderkennung.';
 if(code==='unavailable')return 'Bilderkennung derzeit nicht verfügbar.';
 if(code==='too_large')return 'Bild zu groß. Bitte einen kleineren Ausschnitt wählen.';
 if(code==='limited')return 'Limit erreicht. Bitte später erneut versuchen.';
 if(code==='duplicate')return 'Dieser Versuch wurde bereits erfasst.';
 if(['invalid','media'].includes(code))return 'Bildformat oder Bilddaten prüfen.';
 if(['timeout','interrupted','upstream'].includes(code))return 'Auswertung unterbrochen. Kosten möglich.';
 return 'Keine verwendbare Antwort. Bitte das Bild prüfen.';
}

function add(parent,tag,text){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 parent.append(node);
 return node;
}
function button(parent,label,run){
 const node=add(parent,'button',label);
 node.type='button';
 node.addEventListener('click',event=>{
  if(node.isConnected && event.detail<2)run(event);
 });
 return node;
}

export function mountWebSelection(root,{getModel,getRevision,simulate,web=false,onDraft,onDiscard,onStart,beforeSelect}){
 if(root.ownerDocument!==document || typeof simulate!=='function')
  throw Error('Nur für die lokale Testvorschau.');
 const panel=root.attachShadow({mode:'open'});
 // The application shell disallows inline style elements.
 const sheet=new CSSStyleSheet();
 sheet.replaceSync(`
 ${cropStyle}
 *{box-sizing:border-box;min-width:0;max-width:100%}
 label,summary{display:block;cursor:pointer;margin-block:.4rem}
 input:not([type=checkbox]),textarea,select{display:block;width:100%;font:inherit;padding:.35rem}
 :host{display:block;max-width:44rem;margin:auto;overflow-wrap:anywhere;font:1rem/1.5 system-ui}
 button{min-height:44px;max-width:100%;padding:.4rem .7rem;font:inherit;margin:.3rem .3rem .3rem 0}
 p{margin:.45rem 0} :focus-visible{outline:3px solid #bf5100}`);
 panel.adoptedStyleSheets=[sheet];
 add(panel,'strong',web?'Screenshots':'Screenshots · lokale Simulation');
 add(panel,'p',(web?'Erst „Mit OpenAI auslesen“ sendet die ausgewählten Bilder. ':'Nur Testbilder. Kein Versand. ')+
  'Bis zu 16 Bilder, je 12 MB und 16 Megapixel.');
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
  if(previous)onDiscard?.();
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
   const send=button(controls,'Mit OpenAI auslesen',event=>{
    if(!notice || (web&&!event.isTrusted) || !live(batch))return;
    batch.lastText=notice.text;
    session.read(notice);
   });
   send.disabled=!notice;
   send.setAttribute('aria-describedby','notice selection');
  }
  if(state.locked&&!state.busy&&state.images.some(i=>i.status!=='done'))
   add(rows,'p','Nur die gewünschten Bilder erneut auswählen und das Auslesen bestätigen.').role='status';
  for(const item of state.images){
   const position=item.image-1, source=images[position];
   if(item.status==='done')source.png=null;
   const label='Bild '+item.image+' (Auswahl Nr. '+source.image+')'+
    (source.width?' · '+(source.cropped?'Teilbild · ':'')+source.width+' × '+source.height+' px':'');
   const status=add(rows,'p',label+' · '+progress[item.status]+(item.error?' · Analysefehler · '+failureMessage(item.error):''));
   status.role='status';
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
  if(onDraft){
   if(!state.images.length){onDiscard?.();return;}
   if(state.busy)add(rows,'p','Abbruch stoppt weitere Bilder. Bereits gestartete Aufrufe können Kosten verursachen.');
   if(!state.busy && state.images.some(i=>i.status==='done') && !state.items.length)add(rows,'p','Keine Positionen erkannt.');
   // The host can edit evidence, never submit a selection or repeat an attempt.
   const {setDate,bindAccount,correct}=session;
   onDraft(state,{setDate,bindAccount,correct},rows);
   return;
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
 if(!beforeSelect)input.onclick=()=>discard('Bitte Bilder auswählen.');
 if(!beforeSelect)input.oncancel=()=>discard('Auswahl verworfen.');
 input.onchange=async()=>{
  const count=input.files.length;
  if(beforeSelect && (!count || !beforeSelect())){input.value='';return;}
  discard('Auswahl verworfen.');
  if(!count)return;
  const batch={count,revision:getRevision(),controller:new AbortController(),images:[],rejected:[]};
  current=batch;onStart?.();
  cancel.disabled=false;
  summary.textContent=count+' ausgewählt · lokale Prüfung läuft.';
  try{
   // normalizeScreenshots snapshots the FileList before its first await.
   const choose=web?async(bitmap,image,signal)=>{
    if(!live(batch))throw Error('Auswahl verworfen.');
    summary.textContent='Lokale Vorschau · Noch kein Versand.';
    return chooseRegion(rows,bitmap,image,count,signal);
   }:undefined;
   const pending=normalizeScreenshots(input.files,{signal:batch.controller.signal,choose});
   input.value='';
   const results=await pending;
   if(!live(batch))return;
   for(const result of results)(result.error?batch.rejected:batch.images).push(result);
   batch.session=createScreenshotPreview({
    getModel,getRevision,web,isCropped:i=>Boolean(batch.images[i-1]?.cropped),onChange:()=>render(batch),
    simulate:({version,image,png},attempt)=>{
     const clean=batch.images[image-1]?.png;
     if(!live(batch) || attempt.signal.aborted || png!==clean || !clean)
      throw Error('Auswahl verworfen.');
     return simulate({version,image,png:clean},attempt);
    }
   });
   batch.session.select(batch.images.map(({png},i)=>({version:1,image:i+1,png})));
  }catch{
   if(current===batch)discard('Lokale Prüfung fehlgeschlagen. Bitte neu auswählen.');
  }
 };
 discard('Noch keine Bilder ausgewählt.');
 return {discard:()=>discard('Auswahl verworfen.'),close(){
  discard('');
  input.onchange=input.onclick=input.oncancel=null;
  panel.replaceChildren();
 }};
}
