// Test-only, one synthetic position. No storage, model edits or booking path.
// Like #719, review captures a draft and revision. Its Klarna correction
// and database commit are deliberately inapplicable to an ETF observation.
import {sourceDigest} from '/src/import-identity.js';

export function watchObservation(probe,source,getModel,revision){
 let serial=0,head,consumedThrough;
 probe.observation=()=>[serial,head?.date,head?.quantity,head?.price].map(x=>x??null);
 probe.choose=()=>'open';
 probe.undo=()=>false;
 return function review(checked,issued,current){
  if(!checked||JSON.stringify(checked)!==issued.snapshot)return;
  const [{row,status}]=checked.items;
  if(!row.price||!row.date)return;
  const {providerId,accountId,positionId,isin}=source;
  const {date,currency}=row,quantity=row.quantity.exact,price=row.price.exact;
  const key=sourceDigest(JSON.stringify([providerId,accountId,positionId,isin,date,quantity,price,currency]));
  const observation=Object.freeze({key,date,quantity,price,currency});
  const expected=serial,version=revision(),baseline=JSON.stringify(getModel());
  const unchanged=()=>version===revision()&&baseline===JSON.stringify(getModel());
  probe.choose=(view,selected,asOf)=>{
   if(selected!==true||asOf!==date||view!==issued.view||!current()||!unchanged()||serial!==expected)return 'open';
   try{if(JSON.stringify(structuredClone(view))!==issued.snapshot)return 'open';}catch{return 'open';}
   if(head?.key===key)return 'same';
   if(consumedThrough&&date<=consumedThrough)return 'open';
   if(status==='same')return head?'open':'same';
   const previous=head;
   head=observation;
   consumedThrough=date;
   const applied=++serial;
   // Conservative test boundary for this single source only. Even a
   // changed re-read of an undone day needs a separate policy decision.
   probe.undo=()=>{
    if(applied!==serial||!unchanged())return false;
    head=previous;
    serial++;
    return true;
   };
   return 'observed';
  };
 };
}
