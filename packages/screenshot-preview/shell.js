// Only the offline harness supplies this opt-in at the existing setup binding.
// The adapter receives no save callback and never installs a service itself.
import {configureModal,openModal} from '../../src/modal.js';
import {entryTitle} from './compare.js';
import {mountWebSelection} from './web-selection.js';

export function bindScreenshotShell({enabled=false,getModel,getRevision,simulate}){
 if(enabled!==true || location.origin!=='https://preview.invalid')return;
 const dashboard=document.getElementById('dashboardPage');
 const setup=document.getElementById('dashboardAddAsset');
 const entry=document.createElement('button');
 entry.id='screenshotEntry';
 entry.type='button';
 entry.className='btn primary';
 entry.setAttribute('aria-haspopup','dialog');
 entry.setAttribute('aria-controls','screenshotDialog');
 setup.textContent='Manuell oder per CSV einrichten';
 function place(){
  entry.textContent=entryTitle(getModel());
  if(entry.textContent==='Portfolio einrichten')setup.before(entry);
  else dashboard.prepend(entry);
 }
 place();
 // The main dashboard updates the onboarding class on portfolio changes.
 new MutationObserver(place).observe(document.getElementById('onboarding'),{attributes:true,attributeFilter:['class']});

 const dialog=document.createElement('dialog');
 dialog.id='screenshotDialog';
 dialog.className='app-dialog dialog-compact';
 dialog.setAttribute('aria-labelledby','screenshotTitle');
 dialog.innerHTML='<div class="dialog-head"><h2 id="screenshotTitle" tabindex="-1"></h2>'+
  '<button type="button" class="icon-close" aria-label="Schließen" data-dialog-close>×</button></div>'+
  '<div class="dialog-body"><p>Nur Vorschau. Der Bestand bleibt unverändert.</p><div data-selection></div></div>'+
  '<div class="dialog-footer"><button type="button" class="btn tonal" data-dialog-close>Zurück zur Übersicht</button></div>';
 document.body.append(dialog);
 const host=dialog.querySelector('[data-selection]');
 let selection=null;
 function dispose(){
  selection?.close();
  selection=null;
  host.replaceChildren();
 }
 configureModal(dialog,{beforeClose:dispose,onClose:dispose});
 entry.onclick=()=>{
  if(dialog.open)return;
  dialog.querySelector('h2').textContent=entryTitle(getModel());
  if(!openModal(dialog,entry))return;
  if(typeof simulate!=='function'){
   host.textContent='Bilddienst nicht eingerichtet. Manuelle Eingabe, CSV und Wiederherstellung bleiben verfügbar.';
   return;
  }
  const mount=document.createElement('div');
  host.replaceChildren(mount);
  selection=mountWebSelection(mount,{getModel,getRevision,simulate});
 };
}
