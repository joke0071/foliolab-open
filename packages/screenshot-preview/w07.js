// Isolated integration for the synthetic browser harness. No production DB or transport.
import {openPortfolioDB,readPortfolioRecord,commitPortfolioRecord,activeBookingUndo,undoPortfolioBooking} from '../../src/atomic-storage.js';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {prepareHoldings} from '../../src/setup-holdings.js';
import {executeTransaction,ledgerQuantityAudit} from '../../src/transactions.js';
import {previewCSV} from '../../src/csv-import.js';
import {isSetup,setupRow,journalDates} from './compare.js';
import {mountScreenshotPreview} from './view.js';

function eligible(model,item,first){
 const {row,original,status,positionId}=item;
 if(!['fixed','flex'].includes(row.type) || original.type!==row.type ||
    row.provider!=='Klarna' || original.provider!=='Klarna' || row.currency!=='EUR')return false;
 if(first)return status==='new';
 // SW634 supports one common setup opening date. Never backdate a new account
 // to fit that constraint, or replace an opening to record a later observation.
 if(status!=='changed' || !positionId || row.date<=item.previousDate)return false;
 const position=model.positions.find(p=>p.id===positionId);
 return position?.kind==='cash' && position.currency==='EUR' && position.managementSource==='transactions' &&
  position.costBasisExact==null && position.quantityExact===item.before &&
  model.openingPositions.some(o=>o.positionId===positionId && o.setupObservation===true);
}

function draftFor(model,items,date,first,id){
 if(first)return prepareHoldings(model,{date,rows:items.map(setupRow)}).draft;
 const draft=structuredClone(model);
 for(const [index,item] of items.entries()){
  executeTransaction(draft,{id:id+'-'+index,positionId:item.positionId,type:'correction',
   targetQuantity:item.row.quantity.exact,date,notes:'Bestandsabgleich zum Stichtag'});
 }
 if(!ledgerQuantityAudit(draft).ok)throw Error('Bestand und Nachweise widersprechen sich.');
 return draft;
}

export async function mountSyntheticW07(root,{pick,simulate}){
 if(globalThis.location?.origin!=='https://preview.invalid')throw Error('Nur in der isolierten Testumgebung verfügbar.');
 // Use the existing schema and transactions but never open the application database.
 const db=await openPortfolioDB({open:(_,version)=>indexedDB.open('w07-synthetic-v1',version)});
 let current,model;
 function adopt(record){
  const next=record?safeImport(JSON.parse(record.raw)):blankModel();
  model=next;
  current=record;
 }
 try{adopt(await readPortfolioRecord(db));}
 catch(error){db.close();throw error;}
 const revision=()=>current?.revision??null;
 function review(state){
  const first=isSetup(model);
  const items=state.items.filter(item=>eligible(model,item,first));
  const selected=items.filter(i=>i.selected);
  const ready=selected.length && state.date && !state.busy && state.revision===revision() &&
   state.images.every(image=>image.status==='done') && current?.csvImport?.state!=='pending';
  const expectedRevision=state.revision;
  const operation=current?.csvImport?.state==='pending'?null:activeBookingUndo(current);
  const undo=operation?.id.startsWith('w07-') && !state.images.length ? {
   count:operation.count,createdAt:operation.createdAt,
   run:async()=>adopt(await undoPortfolioBooking(db,{expectedRevision,operationId:operation.id}))
  }:null;
  if(!ready)return {items,selected,undo};
  // Bind the validated draft, operation and expected revision to this selection.
  const id='w07-'+crypto.randomUUID();
  let draft;
  try{draft=draftFor(model,selected,state.date,first,id);}
  catch{return {items,selected,issue:'Auswahl und Bestandsnachweise vor der Übernahme prüfen.'};}
  return {items,selected,confirm:async()=>{
   // No durable intermediates. Keep an existing CSV receipt on updates.
   adopt(await commitPortfolioRecord(db,{expectedRevision,raw:backup(draft,{includeHistory:true}),
    settings:draft.settings,confirmedActive:true,
    ...(expectedRevision===null?{firstImport:true,csvImport:null}:{}),
    bookingOperation:{id,kind:first?'import':'edit',count:selected.length}}));
  }};
 }
 const ui=mountScreenshotPreview(root,{getModel:()=>model,getRevision:revision,pick,simulate,review});
 // The existing CSV preview protects the opening day. A later correction
 // has no intraday order either. Never offer a draft that counts it twice.
 function previewFollowingCSV(parsed,mapping,options){
  const result=previewCSV(model,parsed,mapping,options);
  const {confirmed}=journalDates(model);
  const prior=new Set(model.journalEntries.map(entry=>entry.id));
  for(const entry of result.simulated.journalEntries){
   if(prior.has(entry.id))continue;
   if(entry.postings.some(post=>entry.date<=confirmed.get(post.positionId)))
    throw Error('Überschneidung mit bestätigtem Stichtag. CSV zuerst abgleichen.');
  }
  return result;
 }
 return {share:ui.share,previewFollowingCSV,close(){ui.close();db.close();}};
}
