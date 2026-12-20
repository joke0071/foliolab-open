import {createScreenshotPreview} from './index.js';
import {localToday} from '../../src/cash-terms.js';
import {amounts} from './contract.js';

const statuses={new:'Neu',review:'Unklar',changed:'Geändert',same:'Unverändert',price:'Nur Kurs',duplicate:'Überschneidung'};
const labels={provider:'Anbieter',account:'Konto oder Vertrag',name:'Bezeichnung',quantity:'Menge',price:'Kurs',currency:'Währung',
 date:'Stichtag',isin:'ISIN',network:'Netzwerk',symbol:'Token oder Kürzel',rate:'Zins in % (optional)',
 startDate:'Anlagebeginn (optional)',maturityDate:'Fälligkeit (optional)',reported:'Gegenwert',reportedCurrency:'Währung Gegenwert'};
const failureMessage=code=>{
 if(['unauthorized','forbidden','unavailable'].includes(code))return 'Zugang oder Dienst prüfen.';
 if(['invalid','too_large','media'].includes(code))return 'Bildformat und Größe prüfen.';
 if(['duplicate','limited'].includes(code))return 'Versuch gesperrt oder Limit erreicht.';
 if(['timeout','interrupted','upstream'].includes(code))return 'Unterbrochen. Kosten möglich.';
 return 'Keine verwendbare Antwort.';
};
const progress={waiting:'ausstehend',reading:'wird gelesen',done:'ausgewertet',failed:'fehlgeschlagen'};

function add(parent,tag,text){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 parent.append(node);
 return node;
}
function button(parent,text,run){
 const node=add(parent,'button',text);
 node.type='button';
 node.onclick=run;
 return node;
}
function toggle(parent,label,checked,run){
 const node=add(parent,'label');
 const box=add(node,'input');
 box.type='checkbox';
 box.checked=checked;
 box.onchange=()=>run(box.checked);
 node.append(' '+label);
 return box;
}
function field(parent,key,value){
 const label=add(parent,'label',labels[key]);
 const isDate=['date','startDate','maturityDate'].includes(key);
 const input=add(label,isDate?'input':'textarea');
 input.name=key;
 input.autocomplete='off';
 if(isDate)input.type='date';
 else input.rows=2;
 if(key==='date')input.max=localToday();
 if(amounts.includes(key))input.inputMode='decimal';
 input.value=value||'';
 return input;
}

function details(parent,item,session,busy){
 const {row:r,original:o}=item;
 const line=add(parent,'details');
 add(line,'summary','Bild '+item.image+' · '+(r.account||'Konto offen')+' · '+(r.name||r.symbol||'Zuordnung prüfen'));
 add(line,'p','Fundstelle (‰) '+r.box.join(' / ')+' · '+(r.date||'Datum offen')+' · '+(r.isin||[r.symbol,r.network].filter(Boolean).join(' · ')));
 add(line,'p','Bildwerte · '+amounts.filter(k=>o[k]).map(k=>labels[k]+' '+o[k].raw+
  (o[k].state==='rounded'?' (gerundet)':o[k].state==='unclear'?' (unklar)':'')).join(' · '));
 if(r.uncertain.length)add(line,'p','Bitte klären · '+r.uncertain.map(k=>labels[k]||'Anlageart').join(', '));
 if(busy || !r.type || item.status==='duplicate')return;
 const keys=['provider','account','date'];
 if(r.type!=='total')keys.push('quantity','currency');
 if(r.type==='etf'||r.type==='crypto')keys.push('name',r.type==='etf'?'isin':'network','symbol','price');
 if(r.type==='fixed'||r.type==='flex')keys.push('rate');
 if(r.type==='fixed')keys.push('startDate','maturityDate');
 if(r.reported)keys.push('reported','reportedCurrency');
 const inputs=keys.map(k=>{
  const value=amounts.includes(k)?r[k]?.exact:r[k];
  const input=field(line,k,value);
  if(r.uncertain.includes(k)||r[k]?.state==='rounded')input.setAttribute('aria-invalid','true');
  return input;
 });
 const touched=new Set();
 for(const input of inputs)input.oninput=()=>touched.add(input);
 const message=add(line,'p');
 message.role='alert';
 button(line,'Korrektur prüfen',()=>{
  try{session.correct(item.id,Object.fromEntries([...touched].map(i=>[i.name,i.value])));}
  catch{message.textContent='Bitte Eingaben und Dezimalstellen prüfen.';}
 });
}

function showItem(parent,item,session,busy,batch){
 const {row:r,before,delta}=item;
 const card=add(parent,'article');
 add(card,'strong',statuses[item.status]+' · '+(r.name||r.symbol||r.account||'Ohne Bezeichnung'));
 const diff=delta==null?'':' ('+(delta!=='0'&&!delta.startsWith('-')?'+':'')+delta+')';
 add(card,'p','Bisher → Neu · '+(before??'–')+' → '+(r.quantity?.exact??'offen')+diff+
  (['fixed','flex'].includes(r.type)?' '+(r.currency||''):''));
 if(item.previousDate)add(card,'p',item.previousDate+' → '+(r.date||'offen'));
 if(r.price)add(card,'p','Kurs · '+(item.previousPrice??'–')+' → '+(r.price.exact??'offen')+' '+(r.currency||''));
 for(const message of [...item.issues,...item.notes])add(card,'p',message);
 if(!busy && ['new','changed','price'].includes(item.status)){
  if(batch && !batch.items.includes(item))add(card,'p','Nur Vorschau · keine Übernahme');
  else toggle(card,batch?r.account+' übernehmen':'In der Vorschau berücksichtigen',item.selected,v=>session.choose(item.id,v));
 }
 details(card,item,session,busy);
}

// Mount only in the isolated test harness. Both pick and share supply fresh synthetic requests.
export function mountScreenshotPreview(root,{pick,review,...options}){
 let saving=false,feedback=null;
 let session=null,focusImage=null,focusResult=null;
 const shadow=root.attachShadow({mode:'open'});
 add(shadow,'style',`
 :host{display:block;min-width:0;overflow-wrap:anywhere;color:#17243a;background:white;font:1rem/1.45 system-ui}
 *{box-sizing:border-box;min-width:0;max-width:100%}
 main{margin:auto;padding:.65rem;max-width:44rem} article,section{padding:.65rem;border:1px solid #abb7c4;border-radius:.6rem;margin:.65rem 0}
 button,input,textarea,summary,label{font:inherit;white-space:normal;overflow-wrap:anywhere}
 button,summary,label{display:block;min-height:44px;cursor:pointer;margin-block:.4rem}
 button{background:#124f53;color:white;border:none;border-radius:.5rem;padding:.5rem .8rem}
 [hidden]{display:none}
 button:disabled{background:#50626a;cursor:default}
 input:not([type=checkbox]),textarea{display:block;width:100%;padding:.2rem}
 input[type=date]{height:2.8rem;font-size:min(1rem,6vw)}
 textarea{resize:vertical;white-space:pre-wrap;word-break:break-all}
 :focus-visible{outline:3px solid #bf5100;outline-offset:2px} [aria-invalid]{border:2px solid #a43c00}
 p{margin:.4rem 0} h1,h2{font-size:1.22rem}`);
 const main=add(shadow,'main');
 // Keep both action targets above all variable-height progress and result rows.
 // The completed action keeps its footprint, including the exact cost notice.
 const header=add(main,'div');
 const picker=pick && button(main,'Bilder auswählen',async()=>{
  const current=session;
  const batch=await pick();
  if(!saving && batch?.length)current.select(batch);
 });
 const cancel=button(main,'Abbrechen',()=>session.close());
 const controls=add(main,'div');
 const notice=add(controls,'p');
 notice.id='cost-notice';
 const send=button(controls,'Mit OpenAI auslesen',event=>{
  focusResult={preventScroll:event.detail!==0};
  session.read(consent);
 });
 send.setAttribute('aria-describedby',notice.id);
 const feedbackNode=add(main,'p');
 feedbackNode.role='status';
 feedbackNode.hidden=true;
 const content=add(main,'div');
 // A detached button captures an older selection. Refuse it before any async work.
 function action(parent,label,run,success){
  const control=button(parent,label,async()=>{
   if(saving || !control.isConnected || control.disabled)return;
   saving=true;
   main.inert=true;
   control.disabled=true;
   try{
    await run();
    feedback=success;
    session.close();
    open();
   }catch{
    // An uncertain result must be read back before any further save or undo.
    session.close();
    content.replaceChildren();
    add(content,'p','Speicherfehler oder geänderter Stand. Bitte neu laden und den Bestand prüfen.').role='alert';
   }finally{
    main.inert=false;
    saving=false;
   }
  });
  return control;
 }
 let consent=null;
 function open(){
  focusImage=null;
  focusResult=null;
  session=createScreenshotPreview({...options,onChange:render});
  render();
 }
 function render(){
  const state=session.view();
  header.replaceChildren();
  content.replaceChildren();
  content.oninput=null;
  if(picker){
   picker.hidden=state.closed;
   picker.disabled=state.locked;
  }
  cancel.hidden=state.closed;
  consent=state.notice||null;
  if(consent)notice.textContent=consent.text;
  controls.hidden=!consent&&!state.locked;
  send.disabled=!consent;
  if(state.closed){
   feedbackNode.hidden=true;
   notice.textContent='';
   if(state.stale)add(content,'p','Daten geändert. Bitte neu beginnen.').role='alert';
   button(content,'Neue Vorschau',open);
   return;
  }
  add(header,'h1',state.title);
  add(header,'p',review?'Isolierter Testbestand · kein Versand. Depot und Wallet bleiben in der Vorschau.':
   'Nur Vorschau mit Testbildern. Keine Übernahme und kein Versand.');
  const batch=review?.(state);
  if(state.images.length)feedback=null;
  feedbackNode.hidden=!feedback;
  feedbackNode.textContent=feedback||'';
  if(batch?.undo){
   const {count,createdAt,run}=batch.undo;
   const details=add(content,'details');
   add(details,'summary','Letzte Sammeländerung · Klarna · '+new Date(createdAt).toLocaleString('de-DE'));
   add(details,'p',count+' Guthaben auf den Stand vor der Bestätigung zurücksetzen.');
   action(details,'Sammeländerung rückgängig machen',run,'Letzte Sammeländerung zurückgenommen.');
  }
  if(state.sources.length){
   const list=add(content,'details');
   add(list,'summary','Letzter bestätigter Stichtag je Quelle');
   for(const x of state.sources)add(list,'p',[x.provider,x.account,x.date||'offen'].join(' · '));
  }
  if(state.hint)add(content,'p',state.hint+' Manuelle Eingabe, CSV und Wiederherstellung bleiben verfügbar.').role='status';
  const progressList=add(content,'div');
  progressList.role='status';
  const retry=!state.busy && state.locked && state.images.some(i=>i.status!=='done');
  if(retry)add(progressList,'strong','Für einen neuen Versuch bitte die gewünschten Bilder erneut auswählen.');
  for(const i of state.images){
   const label='Bild '+i.image+' · '+(i.issue||progress[i.status])+(i.coverage==='partial'?' · Teilbild':'')+
    (i.error?' · '+failureMessage(i.error):'');
   if(retry && i.status!=='done'){
    const box=toggle(progressList,label+' · für neuen Versuch auswählen',i.selected,v=>{
     focusImage=i.image;
     session.toggleImage(i.image,v);
    });
    if(focusImage===i.image){
     focusImage=null;
     box.focus();
    }
   }else add(progressList,'p',label);
   if(!state.locked)button(progressList,'Bild '+i.image+' entfernen',()=>session.remove(i.image));
  }
  if(state.busy)add(content,'p','Abbruch stoppt weitere Bilder. Bereits gestartete Aufrufe können Kosten verursachen.');
  // Land on a non-actionable status. A held Enter must never trigger a new
  // attempt or close the preview. Tab moves on to the first retry checkbox.
  if(focusResult && !state.busy){
   progressList.tabIndex=-1;
   progressList.focus(focusResult);
   focusResult=null;
  }
  if(!state.items.length&&!state.totals.length){
   if(state.images.some(i=>i.status==='done'))add(content,'p','Keine Positionen erkannt. Bestand unverändert.');
   return;
  }
  if(!state.busy){
   const date=field(content,'date',state.date);
   const error=add(content,'p');
   error.role='alert';
   button(content,'Stichtag prüfen',()=>{
    try{session.setDate(date.value);}catch{error.textContent='Bitte einen gültigen Stichtag bis heute wählen.';}
   });
  }
  for(const warning of state.warnings)add(content,'p',warning);
  const providers=new Set([...state.items,...state.totals].map(x=>x.row.provider));
  for(const name of providers){
   const section=add(content,'section');
   const items=state.items.filter(i=>i.row.provider===name);
   add(section,'h2',(name||'Anbieter offen')+' · '+items.filter(i=>i.status!=='duplicate').length+' Positionen');
   const selectable=batch?items.filter(i=>batch.items.includes(i)):items;
   if(!state.busy && selectable.length)toggle(section,'Anbieter berücksichtigen',selectable.some(i=>i.selected),v=>session.chooseProvider(name,v));
   for(const sum of state.sums.filter(i=>i.provider===name))
    add(section,'p','Bewertete Auswahl · '+sum.count+' Position(en) · '+sum.value+' '+sum.currency+' · '+sum.date);
   for(const total of state.totals.filter(i=>i.row.provider===name)){
    add(section,'p','Kontrollsumme · '+(total.calculated??'offen')+' / '+(total.row.reported.exact??'offen')+
     ' '+(total.row.reportedCurrency||'')+' '+total.issues.join(' · '));
    details(section,total,session,state.busy);
   }
   for(const item of items.filter(i=>i.status!=='same'))showItem(section,item,session,state.busy,batch);
   const same=items.filter(i=>i.status==='same');
   if(same.length){
    const list=add(section,'details');
    add(list,'summary','Unverändert · '+same.length);
    same.forEach(i=>showItem(list,i,session,state.busy));
   }
  }
  if(batch && !state.busy){
   if(state.images.some(i=>i.status!=='done'))add(content,'p','Vor der Bestätigung bitte alle Bilder klären.');
   else if(batch.confirm){
    const panel=add(content,'section');
    add(panel,'h2','Auswahl am '+state.date+' · Klarna');
    for(const {row,before} of batch.selected)
     add(panel,'p',row.account+' · '+(before??'Neu')+' → '+row.quantity.exact+' EUR');
    add(panel,'p','Nur diese Guthaben werden zusammen gespeichert. Rücknahme der letzten Änderung bis zu 24 Stunden möglich.');
    const confirm=action(panel,batch.selected.length+' Guthaben bestätigen',batch.confirm,'Ausgewählte Guthaben gespeichert.');
    const warning=add(panel,'p');
    warning.role='alert';
    content.oninput=event=>{
     if(event.target.type==='checkbox')return;
     confirm.disabled=true;
     warning.textContent='Geänderte Eingaben zuerst prüfen.';
    };
   }else add(content,'p',batch.issue||'Keine ausgewählten Guthaben zur Übernahme.');
  }
  if(state.missing.length){
   const list=add(content,'details');
   add(list,'summary','Nicht zugeordnet · unverändert lassen ('+state.missing.length+')');
   for(const x of state.missing)add(list,'p',[x.provider,x.account,x.name,x.quantity].join(' · '));
  }
 }
 open();
 return {share:requests=>{if(!saving)session.share(requests);},close:()=>{if(!saving)session.close();}};
}
