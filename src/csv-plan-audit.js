// Ephemeral preflight contract. A source operation can own several journal
// bookings, or have documentary legs with no monetary effect of their own.
export class CSVPlanError extends Error{}
const fail=()=>{throw new CSVPlanError('CSV-Abgleich unvollständig. Buchungen und Vorschau stimmen nicht überein. Keine Übernahme.');};
const key=b=>[b.id,b.journalEntryId,b.importSource?.sourceId,b.importSource?.fileId,b.type,b.positionId,b.date,b.quantityExact];

export function packageAudit(before,after,groups){
 const old=new Set(before.bookings.map(b=>b.id));
 const entries=after.bookings.filter(b=>!old.has(b.id)).map(key);
 const totals=new Map();
 for(const {provider,status,order} of groups){
  if(!totals.has(provider))totals.set(provider,{provider,recognized:0,ready:0,existing:0,open:0,info:0,orders:{ready:0,existing:0,open:0}});
  const row=totals.get(provider);
  if(!['ready','existing','open','info','covered'].includes(status))fail();
  row[status]=(row[status]??0)+1;
  if(status!=='info')row.recognized++;
  if(order&&status!=='info')row.orders[status]=(row.orders[status]??0)+1;
 }
 return {entries,totals:[...totals.values()]};
}

export function assertCSVPlan(model,plan){
 const previous=new Set(model.bookings.map(b=>b.id));
 const ids=new Set(),journals=new Set(plan.draft.journalEntries.map(j=>j.id));
 const wanted=new Map();
 const positions=new Map(plan.draft.positions.map(p=>[p.id,p]));
 const openings=new Map(plan.draft.openingPositions.map(o=>[o.positionId,o]));
 for(const report of plan.reports){
  if(!report.audit){
   if(report.bookings)fail();
   continue;
  }
  const statement=report.statementOffer;
  if(statement?.marks.length){
   const marks=new Map([...positions.values()].filter(p=>p.depotStatement?.sourceId===statement.scope).map(p=>[p.isin,p]));
   if(marks.size!==statement.marks.length)fail();
   for(const proof of statement.rebookings??[]){
    if(!proof.confirmed)continue;
    const p=marks.get(proof.isin);
    if(p?.quantityExact!=='0'||!plan.draft.bookings.some(b=>b.type==='sell'&&b.positionId===p.id&&
      b.importSource?.sourceId===statement.scope&&b.date===proof.saleDate&&b.quantityExact===proof.saleQuantity&&
      JSON.parse(b.importSource.sourcePayload).confirmedRebooking?.id===proof.id))fail();
   }
   for(const {isin,date,quantity,price} of statement.marks){
    const p=marks.get(isin),o=openings.get(p?.id);
    if(!p||p.depotStatement.date!==date||p.depotStatement.price!==price||
     p.depotStatement.quantity!==quantity||o?.asOf!==date||o.quantityExact!==quantity)fail();
   }
  }
  const {entries,totals}=report.audit;
  if(entries.length!==report.bookings)fail();
  for(const row of totals)if(row.recognized!==row.ready+row.existing+row.open+(row.covered??0))fail();
  for(const entry of entries){
   if(wanted.has(entry[0]))fail();
   wanted.set(entry[0],JSON.stringify(entry));
  }
 }
 if(wanted.size!==plan.count)fail();
 for(const b of plan.draft.bookings){
  if(ids.has(b.id))fail();
  ids.add(b.id);
  if(previous.delete(b.id))continue;
  if(wanted.get(b.id)!==JSON.stringify(key(b))||!journals.has(b.journalEntryId))fail();
  wanted.delete(b.id);
 }
 if(previous.size||wanted.size)fail();
}

// Cross-check against the provider's own plan *before* packages are joined.
// Do not equate a fee, a paired transfer or a multi-leg trade with one CSV row.
export function verifyActions(ready,source,added){
 const counts=new Map();
 for(const b of added)if(b.importSource?.sourceId===source){
  const id=b.importSource.fileId;
  counts.set(id,(counts.get(id)??0)+1);
 }
 for(const group of ready){
  if(counts.get(group.id)!==group.actions.length)fail();
  counts.delete(group.id);
 }
 if(counts.size)fail();
}
