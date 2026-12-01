/** Guarded edit/delete operations shared by the portfolio screens.
 * Historical financial data is never silently revalued with today's quotes.
 */
import {exact,units} from './decimal.js';

const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
 Number.isFinite(Date.parse(value+'T12:00:00Z'))&&
 new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value&&
 value<=new Date().toISOString().slice(0,10);

export function snapshotEditChanges(model,id,{date,totalEUR,note}){
 const current=model.snapshots.find(x=>x.id===id);
 if(!current)throw Error('Bewertungstag nicht mehr vorhanden.');
 const nextDate=String(date??current.date).trim();
 if(!validDate(nextDate))throw Error('Bitte einen gültigen Bewertungstag bis heute eingeben.');
 if(model.snapshots.some(x=>x.id!==id&&x.date===nextDate))throw Error('Für dieses Datum existiert bereits ein Bewertungstag.');
 const totalExact=exact(units(totalEUR==null||String(totalEUR).trim()===''?(current.totalEURExact??current.total):totalEUR));
 const total=Number(totalExact);
 if(!Number.isFinite(total)||Math.abs(total)>1e18)throw Error('Ungültiger historischer Gesamtwert.');
 const newNote=String(note??current.note??'').trim();
 if(newNote.length>180)throw Error('Die Bewertungsnotiz darf maximal 180 Zeichen enthalten.');
 const correction=nextDate!==current.date||totalExact!==(current.totalEURExact??String(current.total));
 if(correction&&model.performanceFlowTrackingSince===current.date)
  throw Error('Das Startdatum der Renditeerfassung darf nur in der Notiz geändert werden. Andernfalls zuerst die Renditeerfassung neu beginnen.');
 return {current,date:nextDate,total,totalExact,note:newNote,correction};
}
export function editSnapshot(model,id,values,{confirmCorrection=false}={}){
 const change=snapshotEditChanges(model,id,values);
 if(change.correction&&!confirmCorrection)throw Error('Änderung von Datum oder Betrag erfordert eine ausdrückliche Bestätigung als manuell korrigierter Bewertungstag.');
 const item=change.current;
 const previous={recordedAt:item.recordedAt||null,date:item.date,
  note:item.note||'',totalEURExact:item.totalEURExact??String(item.total),
  valuationStatus:item.valuationStatus||'unknown',source:item.source||'unknown'};
 if(change.correction||change.note!==previous.note){
  item.revisions=Array.isArray(item.revisions)?item.revisions:[];
  item.revisions.push(previous);
 }
 if(change.correction){
  // Converting a dated valuation to a manually corrected amount must invalidate
  // the old per-position and per-account historical breakdown.
  item.date=change.date;item.total=change.total;item.totalEURExact=change.totalExact;
  item.source='manual';item.valuationStatus='manual';
  item.byPosition=null;item.byAccount=null;item.quoteTimes=[];
 }
 item.note=change.note;
 if(change.correction||change.note!==previous.note)item.recordedAt=new Date().toISOString();
 model.snapshots.sort((a,b)=>a.date.localeCompare(b.date));
 return {correction:change.correction};
}
export function deleteSnapshot(model,id){
 const index=model.snapshots.findIndex(x=>x.id===id);
 if(index<0)throw Error('Bewertungstag nicht mehr vorhanden.');
 const item=model.snapshots[index];
 model.snapshots.splice(index,1);
 if(model.performanceFlowTrackingSince===item.date)model.performanceFlowTrackingSince=null;
 return {resetPerformanceStart:model.performanceFlowTrackingSince===null&&item.note==='Beginn der Renditeerfassung'};
}
export function assertPositionDeletable(model,id){
 const item=model.positions.find(x=>x.id===id);
 if(!item)throw Error('Position nicht mehr vorhanden.');
 if(model.bookings.some(x=>x.positionId===id||x.targetPositionId===id)||
    model.journalEntries.some(e=>e.postings?.some(x=>x.positionId===id)))
  throw Error('Position hat Buchungen oder Journal-Einträge und kann nicht gelöscht werden.');
 if(model.positions.some(x=>x.representedByPositionId===id))
  throw Error('Position wird von einer DeFi-Verknüpfung referenziert und kann nicht gelöscht werden. Bitte zuerst die Verknüpfung lösen.');
 return item;
}
/** One shared removal operation; validate every ID before touching any collection. */
export function deletePositions(model,ids){
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('Ungültige Löschmenge.');
 const items=ids.map(id=>assertPositionDeletable(model,id)),selected=new Set(ids);
 model.positions=model.positions.filter(x=>!selected.has(x.id));
 model.openingPositions=model.openingPositions.filter(x=>!selected.has(x.positionId));
 if(model.priceHistories)for(const id of selected)delete model.priceHistories[id];
 return items;
}
export function deletePosition(model,id){return deletePositions(model,[id])[0];}

/** Visibility only: retains all economic quantities, links, journal and history. */
export function setPositionArchived(model,id,archived){
 if(typeof archived!=='boolean')throw Error('Ungültige Archivmarkierung.');
 const matches=model.positions.filter(p=>p.id===id);
 if(matches.length!==1)throw Error('Position nicht eindeutig vorhanden.');
 if(archived)matches[0].archived=true;else delete matches[0].archived;
 return matches[0];
}
