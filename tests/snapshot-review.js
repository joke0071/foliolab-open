// Only the offline W07 fixture imports this dialog. No session or transport here.
import {canOpenModal,configureModal,openModal} from '../src/modal.js';

export function showSnapshotReview(preview){
 const dialog=document.createElement('dialog');
 if(!canOpenModal(dialog))return false;
 dialog.className='app-dialog dialog-compact';
 dialog.setAttribute('aria-labelledby','snapshotTitle');
 dialog.innerHTML=`
  <div class="dialog-head"><h2 id="snapshotTitle" tabindex="-1">Stände vergleichen</h2>
   <button type="button" class="icon-close" data-dialog-close aria-label="Schließen">×</button></div>
  <div class="dialog-body"></div>
  <div class="dialog-footer"><button type="button" class="btn outline" data-dialog-close>Abbrechen</button></div>`;
 const body=dialog.querySelector('.dialog-body'),cancel=dialog.querySelector('.dialog-footer button');
 let busy=false,used=false;
 configureModal(dialog,{beforeClose:()=>!busy,onClose:()=>dialog.remove()});

 function choice(id,label,action,reason,effect){
  const button=document.createElement('button'),description=document.createElement('p');
  button.type='button';
  button.className=action?'btn primary':'btn light';
  button.textContent=label;
  button.disabled=!action;
  description.id=id;
  if(reason){
   description.className='notice';
   description.innerHTML='<strong>Gesperrt.</strong> ';
   description.append(reason);
  }else description.textContent=effect;
  button.setAttribute('aria-describedby',id);
  body.append(button,description);
  if(!action)return;
  button.onclick=async()=>{
   if(used||!dialog.open)return;
   used=busy=true;
   for(const b of dialog.querySelectorAll('button'))b.disabled=true;
   const status=document.createElement('p');
   status.setAttribute('role','status');
   body.replaceChildren(status);
   status.textContent='Entscheidung wird geprüft …';
   try{
    await preview.decide(action);
    status.textContent=action==='take'?'Cloud-Stand übernommen.':'Lokaler Stand in der Cloud gespeichert.';
   }catch(error){
    status.textContent=error.message.startsWith('Lokaler Datenstand seit Sicherungsbeginn')?
     'Lokaler Datenstand geändert. Bitte neu vergleichen.':error.message;
   }finally{
    busy=false;
    for(const b of dialog.querySelectorAll('[data-dialog-close]'))b.disabled=false;
    cancel.textContent='Schließen';
    cancel.focus();
   }
  };
 }

 if(!preview){
  body.textContent='Kein Cloud-Konto verbunden. Ein Vergleich ist nicht möglich.';
 }else{
  const {localCount,remoteCount,revision,createdAt,upload,conflicts}=preview;
  const hasCloud=remoteCount!==undefined;
  const count=n=>n+(n===1?' Position':' Positionen');
  const summary=document.createElement('dl');
  summary.className='climate-values';
  summary.innerHTML='<div><dt>Auf diesem Gerät</dt><dd></dd></div><div><dt>In der Cloud</dt><dd></dd></div>';
  const [local,cloud]=summary.querySelectorAll('dd');
  local.textContent=count(localCount);
  cloud.textContent=hasCloud?count(remoteCount):'Noch kein Stand';
  body.append(summary);
  if(hasCloud){
   const version=document.createElement('p'),date=new Date(createdAt);
   version.className='small-help';
   version.textContent='Cloud-Version '+revision+(Number.isFinite(date.getTime())?
    ' · '+date.toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}):'');
   body.append(version);
  }
  const save=!conflicts.upload&&['create','save','replace'].includes(upload)?upload:null;
  const blocked=preview.previous?'Nur der Cloud-Stand hat sich seit dem letzten Abgleich geändert.':
   'Für dieses Gerät und die Cloud fehlt ein gemeinsamer Ausgangsstand.';
  choice('snapshotLocal','Lokalen Stand behalten',save,
   conflicts.upload||(!save?blocked:null),
   !hasCloud?'Speichert den ersten Stand in der Cloud.':
    (save==='replace'?'Beide Stände haben sich geändert. ':'')+'Ersetzt den angezeigten Cloud-Stand durch den lokalen Stand.');
  choice('snapshotCloud','Cloud-Stand übernehmen',hasCloud&&!conflicts.take?'take':null,
   conflicts.take||(!hasCloud?'Es gibt noch keinen Cloud-Stand.':null),
   'Sichert zuerst den lokalen Stand und ersetzt ihn dann durch den Cloud-Stand.');
 }
 document.body.append(dialog);
 return openModal(dialog);
}
