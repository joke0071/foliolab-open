import {bookingHistoryRows} from './booking-history.js';
import {validateJournalEntry,validateTransferMatches} from './transactions.js';

function uniqueBy(rows,key){
 const index=new Map();
 for(const row of rows){
  const id=key(row);
  if(id)index.set(id,index.has(id)?null:row);
 }
 return index;
}

/** Resolve only confirmed own-cash transfers represented in the current booking list. */
export function confirmedCashTransferGroups(model,visible){
 const groups=new Map(visible.filter(b=>b.transferMatch).map(b=>[b.transferMatch.id,[]]));
 const results=new Map();
 if(!groups.size)return results;
 const bookings=uniqueBy(model.bookings,b=>b.id),owners=uniqueBy(model.bookings,b=>b.journalEntryId);
 const journals=uniqueBy(model.journalEntries,e=>e.id),positions=uniqueBy(model.positions,p=>p.id),accounts=uniqueBy(model.accounts,a=>a.id);
 const externalIds=new Set(model.externalCashFlows.map(f=>f.id));
 const missing={issue:'Eine Buchung oder ein zugehöriger Beleg fehlt.'};
 const ambiguous={issue:'Die Transferzuordnung ist nicht eindeutig belegt.'};
 for(const booking of model.bookings)if(booking.transferMatch)groups.get(booking.transferMatch.id)?.push(booking);
 for(const [id,members] of groups){
  results.set(id,ambiguous);
  const match=members[0]?.transferMatch;
  if(!match||!Array.isArray(match.incomingIds)||match.incomingIds.length>12)continue;
  const ids=[match.outgoingId,...match.incomingIds];
  if(ids.some(key=>!bookings.has(key))){results.set(id,missing);continue;}
  if(members.length!==ids.length||new Set(ids).size!==ids.length)continue;
  const legs=[];
  for(const key of ids){
   const booking=bookings.get(key);
   if(!booking||booking.transferMatch?.id!==id||owners.get(booking.journalEntryId)!==booking||externalIds.has(key))break;
   if(!journals.has(booking.journalEntryId)||!positions.has(booking.positionId)||!accounts.has(booking.accountId)){
    results.set(id,missing);break;
   }
   const journal=journals.get(booking.journalEntryId),position=positions.get(booking.positionId),account=accounts.get(booking.accountId);
   if(!journal||!position||!account||!Array.isArray(journal.postings)||!journal.postings.some(post=>post?.role==='cash'&&post.positionId===position.id&&post.accountId===account.id))break;
   legs.push({booking,journal,position,account});
  }
  if(legs.length!==ids.length)continue;
  // Reuse the financial proof on this group; unrelated transfers cannot supply a leg.
  try{
   validateTransferMatches({bookings:members,journalEntries:legs.map(l=>l.journal),positions:legs.map(l=>l.position),
    accounts:legs.map(l=>l.account),externalCashFlows:[]});
   results.set(id,{legs});
  }catch{/* Keep the whole group unavailable when its journal evidence disagrees. */}
 }
 return results;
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
