import {canOpenModal,closeModal,configureModal,openModal} from './modal.js';

/** UI only. Auth, encryption, storage and writes remain in their existing owners. */
export function storagePresentation({checking=false,saving=false,conflict=false,error='',displayError='',indexedDB=true}={}){
 if(checking)return {state:'checking',label:'Lokaler Speicher wird geprüft',mark:'…'};
 if(conflict)return {state:'conflict',label:'Datenkonflikt mit anderem Tab. Ungespeicherte Eingaben sichern und neu laden.',mark:'!'};
 if(saving)return {state:'saving',label:'Änderungen werden lokal gespeichert',mark:'…'};
 if(error)return {state:'error',label:'Speicherfehler. '+error,mark:'!'};
 if(displayError)return {state:'warning',label:displayError,mark:'!'};
 return {state:'saved',label:indexedDB?'Lokal in IndexedDB gespeichert':'Im bisherigen Browser-Speicher gespeichert',mark:'✓'};
}
export function drivePresentation(s={}){
 if(!s.configured)return {state:'setup',label:'Google Drive nicht eingerichtet. Einstellungen öffnen.',mark:''};
 if(s.busy)return {state:'busy',label:'Google Drive: Vorgang läuft',mark:'…'};
 if(s.connecting)return {state:'connecting',label:'Google-Drive-Autorisierung läuft',mark:'…'};
 if(s.offline)return {state:'offline',label:'Google Drive ist offline. Lokaler Speicher bleibt unabhängig.',mark:'−'};
 if(s.error)return {state:'error',label:'Google Drive: '+s.message,mark:'!'};
 if(!s.connected)return {state:'auth',label:'Google Drive: erneut verbinden'+(s.due?' · verschlüsselte Sicherung fällig.':'.'),mark:'↗'};
 if(!s.ready)return {state:'target',label:'Google Drive verbunden · Backup-Ordner wählen oder prüfen',mark:'↗'};
 if(!s.vaultConfigured)return {state:'setup',label:'Google Drive: zuerst Backup-Passwort einrichten.',mark:''};
 if(s.due)return {state:'due',label:'Google Drive verbunden · verschlüsselte Sicherung fällig',mark:'○'};
 return {state:'connected',label:'Google Drive verbunden · '+(s.lastBackupAt?'Letzte erfolgreiche Sicherung: '+new Date(s.lastBackupAt).toLocaleString('de-AT'):'Noch keine erfolgreiche Sicherung'),mark:''};
}

const statusCaptions={
 storage:{checking:'Prüfung läuft',saving:'Speichert …',saved:'Gespeichert',conflict:'Konflikt',warning:'Hinweis',error:'Speicherfehler'},
 drive:{setup:'Einrichten',busy:'Vorgang läuft',connecting:'Verbindet …',error:'Fehler',offline:'Offline',auth:'Verbinden',target:'Ordner wählen',due:'Verbunden · Sicherung fällig',connected:'Verbunden'}
};

export function installHeaderStatus({readStorage,checkStorageCurrent=async()=>{},onStorageHelp,onDataSettings,onDriveSettings,onStorageStatus}){
 const last=document.getElementById('mobileBackupTime');
 const dialog=document.getElementById('headerStatusDialog'),title=document.getElementById('headerStatusTitle'),body=document.getElementById('headerStatusBody'),actions=document.getElementById('headerStatusActions'),feedback=document.getElementById('headerStatusFeedback');
 // Keep the same controls up to date even while the preview parks them off-document.
 const controls=document.querySelectorAll('[data-header-status]');
 let opened='',openingStorage=null;
 const drive=()=>window.FolioDriveBackup?.getStatus?.()||{};
 function action(label,fn,disabled=false){const b=document.createElement('button');b.type='button';b.className='btn outline';b.textContent=label;b.disabled=disabled;b.onclick=fn;actions.append(b);}
 function contents(){
  const focused=actions.contains(document.activeElement)?document.activeElement.textContent:null;
  actions.replaceChildren();
  feedback.hidden=true;
  if(opened==='storage'){
   const s=readStorage();title.textContent='Lokaler Speicher';body.textContent=storagePresentation(s).label;
   if(s.conflict)action('Neu laden',()=>location.reload());
   else if(s.error)action('Speicherhilfe öffnen',()=>{closeModal(dialog,{restoreFocus:false});onStorageHelp();});
  }else{
   const s=drive(),presentation=drivePresentation(s);title.textContent='Google Drive';
   body.textContent=presentation.label+(presentation.state==='connected'?'':'\n'+(s.lastBackupAt?'Letzte erfolgreiche Sicherung: '+new Date(s.lastBackupAt).toLocaleString('de-AT'):'Noch keine erfolgreiche Sicherung.'))+'\nDrive-Backup · keine Gerätesynchronisierung.';
   feedback.hidden=!s.message||s.error;
   feedback.querySelector('p').textContent=s.message||'';
   const local=readStorage(),blocked=Boolean(local.error||local.conflict||local.saving||local.checking);
   if(blocked)body.textContent+='\nZuerst den lokalen Speicherstatus prüfen. Aktuell ist keine neue Sicherung freigegeben.';
   // The sidebar never requests a token. Connecting needs an explicit action.
   if(!s.connected&&!s.busy&&!s.connecting&&!s.offline&&!blocked){
    action('Mit Google Drive verbinden',()=>void window.FolioDriveBackup.connect().then(()=>connectionResult(),error=>connectionResult(error)));
   }
   action('Jetzt sichern',()=>void window.FolioDriveBackup?.saveNow?.(),blocked||!s.canSave);
   action('Drive-Einstellungen',()=>{closeModal(dialog,{restoreFocus:false});onDriveSettings();});
  }
  if(focused){const next=[...actions.children].find(b=>b.textContent===focused&&!b.disabled);(next||document.getElementById('headerStatusClose')).focus({preventScroll:true});}
 }
 function refresh(){
  const remote=drive(),storage=storagePresentation(readStorage()),cloud=drivePresentation(remote);
  for(const b of controls){
   const kind=b.dataset.headerStatus,p=kind==='storage'?storage:cloud;
   const label=b.querySelector('.sidebar-status-label')?.textContent;
   b.disabled=false;b.dataset.state=p.state;
   const linked=kind==='drive'&&remote.configured&&remote.connected&&!remote.error&&!remote.offline;
   b.toggleAttribute('data-linked',Boolean(linked));
   b.setAttribute('aria-label',label&&!p.label.includes(label)?label+' · '+p.label:p.label);b.title=p.label+' · '+(kind==='storage'?'Lokales Portfolio':'Google Drive Backup');
   const caption=b.querySelector('.status-caption strong');
   if(caption)caption.textContent=statusCaptions[kind][p.state];
   b.querySelector('.header-status-mark').textContent=p.mark;
  }
  onStorageStatus(storage.state);
  last.hidden=!remote.lastBackupAt;
  last.textContent=remote.lastBackupAt?'Letzte Drive-Sicherung am '+new Date(remote.lastBackupAt).toLocaleString('de-AT',{dateStyle:'short',timeStyle:'short'}):'';
  if(dialog.open)contents();
 }
 function connectionResult(error=null){
  if(!dialog.open||opened!=='drive')return;
  opened='drive';contents();
  if(error)body.textContent='Google-Drive-Verbindung fehlgeschlagen. '+String(error?.message||error);

 }
 for(const b of controls)b.addEventListener('click',async()=>{
  if(openingStorage||!b.isConnected||!dialog.isConnected||!canOpenModal(dialog))return;
  opened=b.dataset.headerStatus;
  if(opened==='drive'){
   const s=drive();
   if(!s.configured||!document.getElementById('googleDriveBackupSetup').open){onDriveSettings();return;}
  }
  if(opened==='storage'){
   const request=Symbol();
   openingStorage=request;
   try{
    await checkStorageCurrent();
    // Masking cancels the intent to open, never the revision check or its warnings.
    if(openingStorage!==request||!b.isConnected||!dialog.isConnected)return;
   }finally{if(openingStorage===request)openingStorage=null;}
  }
  if(!canOpenModal(dialog))return;
  if(opened==='storage'&&storagePresentation(readStorage()).state==='saved'&&location.hash!=='#moreData'){
   onDataSettings();return;
  }
  contents();openModal(dialog,b);
 });
 configureModal(dialog,{
  focusFallback:()=>{
   const route=opened==='drive'?'moreData':'morePrivacy';
   return [document.querySelector('[data-summary-route="'+route+'"]'),document.querySelector('#mobileNav [data-page=more]')]
    .find(element=>element?.getClientRects().length);
  },
  onClose:()=>{opened='';}
 });
 window.addEventListener('foliolab-drive-status',refresh);
 window.addEventListener('online',refresh);window.addEventListener('offline',refresh);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void checkStorageCurrent().then(refresh);});
 refresh();return {refresh,invalidatePendingStorage(){openingStorage=null;}};
}
