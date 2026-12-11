import {bookingHistoryRows} from './booking-history.js';
import {validateJournalEntry} from './transactions.js';

function uniqueBy(rows,key){
 const index=new Map();
 for(const row of rows){
  const id=key(row);
  if(id)index.set(id,index.has(id)?null:row);
 }
 return index;
}

/** Explicit booking links corroborated by a posting for the same position and account. */
export function linkedObjectBookings(model,kind,id){
 const positions=uniqueBy(model.positions,p=>p.id),accounts=uniqueBy(model.accounts,a=>a.id);
 const object=(kind==='position'?positions:kind==='account'?accounts:null)?.get(id);
 if(!object)return null;
 const bookings=uniqueBy(model.bookings,b=>b.id);
 const owners=uniqueBy(model.bookings,b=>b.journalEntryId);
 const entries=uniqueBy(model.journalEntries,e=>e.id);
 const archived=new Set(model.bookingPresentation?.archivedIds);
 const ownAccount=p=>{
  const account=accounts.get(p?.accountId);
  return account?.providerId===p?.providerId?account:null;
 };
 const rows=[];
 for(const booking of bookings.values()){
  if(!booking||owners.get(booking.journalEntryId)!==booking)continue;
  const entry=entries.get(booking.journalEntryId),primary=positions.get(booking.positionId);
  if(!entry||typeof booking.date!=='string'||entry.date!==booking.date||entry.type!==booking.type||!ownAccount(primary)||
   primary.accountId!==booking.accountId||!Array.isArray(entry.postings)||
   !entry.postings.some(post=>post?.positionId===primary.id&&post.accountId===primary.accountId))continue;
  const links=[
   [booking.positionId,'Gebuchte Position'],
   [booking.targetPositionId,'Zielposition'],
   [entry.cashPositionId===booking.cashPositionId?booking.cashPositionId:null,'Verrechnungsposition'],
  ].flatMap(([positionId,role])=>{
   const position=positions.get(positionId),account=ownAccount(position);
   if(!account||(kind==='position'?position!==object:account!==object)||
    !entry.postings.some(post=>post?.positionId===positionId&&post.accountId===account.id))return [];
   return [{name:position.name,role}];
  });
  if(!links.length)continue;
  try{validateJournalEntry(entry);}catch{continue;}
  rows.push({booking,entry,links,archived:archived.has(booking.id)});
 }
 rows.sort((a,b)=>b.booking.date.localeCompare(a.booking.date)||b.booking.id.localeCompare(a.booking.id));
 return {name:object.name,rows};
}
/**
 * Transaction events actually attributed to one portfolio position.
 *
 * No transaction from a matching ISIN in another custody account is included.
 * Cash dividends posted solely to a bank account cannot automatically be
 * assigned to a security. This deliberately avoids inventing allocation.
 */
export function positionBookingTimeline(model,positionId,{limit=12}={}){
 if(typeof positionId!=='string'||!positionId)throw Error('Position für Buchungsverlauf fehlt.');
 if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('Ungültiges Limit für Buchungsverlauf.');
 const position=(model?.positions||[]).find(p=>p.id===positionId);
 if(!position)return {total:0,events:[],hasMore:false};
 const supported=new Set(['buy','sell','deliver_in','deliver_out','split','swap','merger','isin_change','ticker_change','dividend','interest','reward','airdrop','transfer','adjust','correction','fee','tax']);
 const all=bookingHistoryRows(model).filter(b=>supported.has(b.type)&&
  (b.positionId===positionId||b.targetPositionId===positionId))
  .sort((a,b)=>b.date.localeCompare(a.date)||String(b.id||'').localeCompare(String(a.id||'')));
 return {total:all.length,hasMore:all.length>limit,events:all.slice(0,limit).map(b=>({
  id:b.id,
  date:b.date,
  type:b.type,
  isTarget:b.targetPositionId===positionId&&b.positionId!==positionId,
  quantityExact:b.type==='correction'?b.deltaExact:b.quantityExact??(Number.isFinite(b.quantity)?String(b.quantity):null),
  amountExactEUR:b.amountExactEUR??(Number.isFinite(b.amountEUR)?String(b.amountEUR):null),
  // A trade's amount may omit unverified charges. Never use it as net P&L.
  source:b.importFingerprint?'csv':'manual',
  note:String(b.notes||'').slice(0,180)
 }))};
}
