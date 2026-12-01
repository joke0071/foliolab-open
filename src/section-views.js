import {svg} from './format.js';
import {canOpenModal,closeModal,configureModal,openModal} from './modal.js';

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
 history:[['historyDiagram','Verlauf'],['performanceDetails','Rendite'],['portfolioProjection','Simulation']],
 bookings:[['bookingPanel','Buchungen'],['bookingIncomeDetails','Erträge'],['internalTransfers','Transfers']],
 more:[['moreAccounts','Konten'],['moreData','Daten'],['moreSources','Quellen'],['morePrivacy','Datenschutz']]
};
const byId=id=>document.getElementById(id);
export function createSectionViews({nav,title,description}){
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
    if(page==='more')link.insertAdjacentHTML('afterbegin',svg(moreTabIcons[key],17));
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
    if(sibling===child||sibling.matches('.portfolio-unavailable-message'))continue;
    sibling.classList.add('section-obscured');obscured.push(sibling);
   }
   if(!parent.classList.contains('page')){parent.classList.add('section-container');containers.push(parent);}
  }
  if(target?.id==='historyCoverage')target.open=true;
 }
 return {resolve,show};
}
