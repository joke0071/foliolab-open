import {DIRECTORY_PAGE_LINKS,MAX_DIRECTORY_BYTES,parseSecurityDirectory,saveSecurityDirectory,loadSecurityDirectories,directoryAge} from './security-catalog.js';
import {svg} from './format.js';
import {escapeHTML as esc} from './model.js';
import {canOpenModal,closeModal,configureModal,openModal} from './modal.js';

export const linkedDetailPages={position:'positions',booking:'bookings',account:'more'};
export function linkedDetailAnchor(kind,id,label){
 return '<a data-linked-detail="'+kind+'" href="?page='+linkedDetailPages[kind]+'#'+kind+'-detail='+esc(encodeURIComponent(id))+'">'+esc(label)+' ansehen</a>';
}

export function bindInfoDialog(trigger, dialog, prepare = () => {}) {
 trigger.addEventListener('click', () => {
  prepare();
  openModal(dialog, trigger);
 });
}

export function bindDialogDisclosure(disclosure, dialog, {prepare, onClose} = {}) {
 const trigger = disclosure.querySelector(':scope > summary');
 trigger.setAttribute('aria-haspopup','dialog');
 if(dialog.id) trigger.setAttribute('aria-controls',dialog.id);
 const show = (opener = trigger) => {
  if(!canOpenModal(dialog)) return false;
  disclosure.open = true;
  prepare?.();
  return openModal(dialog,opener);
 };
 const close = options => {
  if(!closeModal(dialog,options)) return false;
  disclosure.open = false;
  return true;
 };
 configureModal(dialog,{onClose:()=>{
  disclosure.open = false;
  onClose?.();
 }});
 trigger.addEventListener('click',event=>{event.preventDefault();show();});
 return {show,close,trigger};
}

const moreTabIcons={moreAccounts:'bank',moreData:'folder',moreSources:'network',morePrivacy:'shield'};

// Fragments identify both the primary subpage and optional settings within it.
const tabs={
 history:[['historyDiagram','Tagesverlauf'],['performanceDetails','Rendite'],['portfolioProjection','Simulation'],['localBenchmark','Benchmark']],
 bookings:[['bookingPanel','Buchungen'],['bookingIncomeDetails','Erträge'],['internalTransfers','Transfers']],
 more:[['moreAccounts','Konten'],['moreData','Daten'],['moreSources','Quellen'],['morePrivacy','Datenschutz']]
};
const byId=id=>document.getElementById(id);
function bindCSVHistory(){
 byId('catalogEntry').insertAdjacentHTML('beforebegin',`
  <details id="csvHistory" class="advanced-apis source-detail" data-view-title="CSV-Historie (optional)">
   <summary><span class="settings-glyph" data-summary-icon="history" aria-hidden="true"></span>
    <span class="settings-summary"><strong>CSV-Historie (optional)</strong><small>Flatex-Depot lokal prüfen</small></span></summary>
   <p>Für die Wertpapierumsätze bei <strong>Flatex</strong> genügt die Depot-CSV. Die Konto-CSV ist optional und dient nur dem separaten Cash-Abgleich. Diese Vorschau verarbeitet keine Konto-CSV.</p>
   <p>Für die lokale Vorschau brauchst du zusätzlich eine <code>config.json</code> mit Anfangs- und Schlussbestand, Stichtagen und EUR-Tageskursen. Für die Historie ab 01.01.2025 belege den Anfangsbestand zum 31.12.2024. Es wird nichts gespeichert.</p>
   <div class="button-row"><button type="button" class="btn outline">Überspringen</button></div>
   <p class="small-help">Ledger Live dient zum Vergleich mit der Wallet-Historie. Bittr kann BTC-Käufe belegen. Beide Quellen sind optional. Du brauchst keine Exporte von Kraken oder Bitpanda.</p>
  </details>`);
 const section=byId('csvHistory'),actions=section.querySelector('.button-row');
 actions.querySelector('button').onclick=()=>byId('sectionParent').click();
 // Keep the existing read-only dialog, including focus restoration to its real opener.
 const preview=byId('openDepotPreview'),label=preview.textContent;
 const home=document.createComment('Flatex preview');
 preview.before(home);
 return target=>{
  const active=target===section,moving=active!==actions.contains(preview);
  // Discard only this preview when leaving its view. The destination owns focus.
  const dialog=byId('depotPreview')?.closest('dialog[open]');
  if(dialog&&(moving||!preview.closest('.page.active')))closeModal(dialog,{restoreFocus:false});
  if(!moving)return;
  preview.textContent=active?'Flatex-Vorschau öffnen':label;
  if(active)actions.prepend(preview);
  else home.after(preview);
 };
}
export function createSectionViews({nav,title,description}){
 const placeCSVPreview=bindCSVHistory();
 const entries=[...document.querySelectorAll('[data-view-title]')];
 const roots=new Map();
 for(const [page,items] of Object.entries(tabs)){
  for(const [id] of items)roots.set(id,page==='more'?byId(id).closest('.panel'):id==='historyDiagram'?byId('historyOverview'):byId(id));
 }
 const obscured=[],containers=[];
 let current=null,navPage='';
 const updateScrollFade=()=>{
  const right=nav.scrollWidth-nav.clientWidth-nav.scrollLeft;
  nav.dataset.scrollFade=[nav.scrollLeft>1?'start':'',right>1?'end':''].filter(Boolean).join(' ');
 };
 nav.addEventListener('scroll',updateScrollFade,{passive:true});
 const observer=new ResizeObserver(updateScrollFade);
 observer.observe(nav);
 document.fonts?.ready.then(updateScrollFade);
 function resolve(page,id){
  if(!id)return null;
  const target=byId(id);
  if(target?.closest('.page')!==byId(page+'Page'))return null;
  return roots.has(id)||entries.includes(target)||id==='historyCoverage'?target:null;
 }
 function show(page,id,parentTitle,parentDescription,{empty=false}={}){
  const items=tabs[page],target=resolve(page,id);
  placeCSVPreview(target);
  if(current&&current!==target&&current instanceof HTMLDetailsElement)current.open=false;
  current?.classList.remove('section-current');
  for(const el of obscured.splice(0))el.classList.remove('section-obscured');
  for(const el of containers.splice(0))el.classList.remove('section-container');
  const selected=items?.find(([key])=>roots.get(key)===target||roots.get(key).contains(target))?.[0]||items?.[0][0];
  const detail=entries.includes(target)&&!roots.has(id);
  current=detail?target:selected?roots.get(selected):null;
  const label=items?.find(([key])=>key===selected)?.[1];
  const back=byId('sectionParent');
  back.hidden=!detail;
  if(detail){
   const parent=target.parentElement.closest('details[data-view-title]');
   const parentId=parent?.id||selected;
   back.href='?page='+page+'#'+parentId;
   back.textContent='‹ '+(parent?.dataset.viewTitle||label);
  }
  title.textContent=detail?target.dataset.viewTitle:page==='history'?'Verlauf':label||parentTitle;
  title.classList.toggle('visually-hidden',Boolean(items&&!detail));
  description.textContent=parentDescription;
  description.hidden=Boolean(items);
  nav.hidden=!items||empty;
  const navKey=empty?'':page;
  if(navPage!==navKey){
   navPage=navKey;
   nav.replaceChildren(...(empty?[]:items||[]).map(([key,text])=>{
    const link=document.createElement('a');
    link.href='?page='+page+'#'+key;link.dataset.section=key;link.textContent=text;
    if(page==='more'){
     const label=document.createElement('span');
     label.textContent=text;label.insertAdjacentHTML('afterbegin',svg(moreTabIcons[key],17));
     link.replaceChildren(label);
    }
    return link;
   }));
  }
  for(const link of nav.children){
   if(link.dataset.section!==selected){link.removeAttribute('aria-current');continue;}
   link.setAttribute('aria-current',detail?'location':'page');
   const left=link.offsetLeft-nav.scrollLeft;
   if(left<0||left+link.offsetWidth>nav.clientWidth)nav.scrollLeft+=left-(nav.clientWidth-link.offsetWidth)/2;
  }
  updateScrollFade();
  if(!current)return;
  if(current instanceof HTMLDetailsElement)current.open=true;
  if(detail||current instanceof HTMLDetailsElement)current.classList.add('section-current');
  for(let child=current;!child.classList.contains('page');child=child.parentElement){
   const parent=child.parentElement;
   for(const sibling of parent.children){
    if(sibling===child||sibling.matches('.portfolio-unavailable-message,#historyCalendarPanel'))continue;
    sibling.classList.add('section-obscured');obscured.push(sibling);
   }
   if(!parent.classList.contains('page')){parent.classList.add('section-container');containers.push(parent);}
  }
  if(page==='history'){
   byId('historyValueMetric').classList.toggle('history-subview',selected!=='historyDiagram');
   byId('historyOverview').classList.toggle('history-overview-empty',empty);
  }
  if(target?.id==='historyCoverage')target.open=true;
 }
 return {resolve,show};
}

export function bindSecurityCatalog(section,{notify}){
 const button=section.querySelector('button'),input=section.querySelector('input'),status=section.querySelector('[role=status]');
 section.querySelector('[data-catalog-xetra]').href=DIRECTORY_PAGE_LINKS.xetra;
 const refresh=async()=>{
  try{
   const lists=await loadSecurityDirectories();
   const count=lists.reduce((sum,catalog)=>sum+catalog.entries.length,0);
   status.textContent=count?count.toLocaleString('de-AT')+' Wertpapiernotierungen · '+lists.map(catalog=>
    [catalog.source,(catalog.sourceAsOf||catalog.importedAt||'').slice(0,10),directoryAge(catalog).stale?'Aktualisierung empfohlen':''].filter(Boolean).join(' ')).join(' · ')
    :'Noch kein Wertpapierkatalog importiert.';
  }catch{status.textContent='Lokale Wertpapierlisten konnten nicht gelesen werden.';}
 };
 button.addEventListener('click',()=>input.click());
 input.addEventListener('change',async()=>{
  const file=input.files?.[0];input.value='';
  if(!file||button.disabled)return;
  button.disabled=true;
  try{
   if(file.size>MAX_DIRECTORY_BYTES)throw Error('Verzeichnis überschreitet 24 MB. Bitte kleinere CSV/TXT-Datei wählen.');
   let raw=await file.text();
   if(raw.includes('\uFFFD'))raw=new TextDecoder('windows-1252').decode(await file.arrayBuffer());
   const catalog=parseSecurityDirectory(raw,{filename:file.name});
   await saveSecurityDirectory(catalog);
   await refresh();
   notify(catalog.entries.length+' Instrumente lokal übernommen ('+catalog.source+'). '+catalog.skipped+' ungültige/inaktive Einträge übersprungen.');
  }catch(error){status.textContent='Katalogimport: '+String(error.message||error).slice(0,220);}
  finally{button.disabled=false;}
 });
 return {refresh};
}
