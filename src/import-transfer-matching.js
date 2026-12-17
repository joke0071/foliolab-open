import {sourceDigest,bookingOwnership,sourceUnmodified} from './import-identity.js';
import {exact,units} from './decimal.js';
import {applyJournalCostReplay} from './transactions.js';

const digest=value=>sourceDigest(JSON.stringify(value));
const ledger='ledger-live-csv-v1',bittr='bittr-csv-v1';

function transferLegs(model){
 const bookings=new Map(model.bookings.map(b=>[b.journalEntryId,b]));
 return model.journalEntries.flatMap(entry=>{
  const booking=bookings.get(entry.id),meta=entry.importTransfer;
  if(!meta?.network||!booking||booking.transferMatch||!sourceUnmodified(model,booking))return [];
  const posting=entry.postings[0];
  return [{entry,booking,asset:meta.asset,network:meta.network,hash:meta.hash,quantity:units(booking.quantityExact),
   account:posting.accountId,time:Date.parse(entry.sourceTime)}];
 });
}

const possibleTimeMatch=(out,into,fromLedger)=>out.network===into.network&&out.asset===into.asset&&
 out.quantity===into.quantity&&(!out.hash||!into.hash)&&into.time>=out.time&&
 into.time-out.time<=(fromLedger?24:6)*3600000;

export function matchImportedTransfers(model,{newJournalIds,choices={},deferred=[],linkSources=new Set()}={}){
 const legs=transferLegs(model);
 const outgoing=legs.filter(x=>x.entry.type==='deliver_out'),incoming=legs.filter(x=>x.entry.type==='deliver_in');
 const sum=items=>items.reduce((total,x)=>total+x.quantity,0n);
 const comparable=(a,b)=>a.account!==b.account&&a.asset===b.asset&&a.network===b.network&&
  (a.entry.source===ledger||b.entry.source===ledger)&&a.entry.source!==b.entry.source;
 const groups=new Map(),claimed=new Set(),proposals=[];
 const add=(outs,ins,confirmed=false)=>{
  const members=[...outs,...ins],id=(confirmed?'csv-transfer-confirmed-':'csv-transfer-')+digest(members.map(x=>x.entry.id).sort());
  for(const x of members){claimed.add(x.entry.id);groups.set(x.entry.id,id);}
 };
 for(const leg of legs){
  if(leg.entry.transferGroupId?.startsWith('csv-transfer-confirmed-')){
   claimed.add(leg.entry.id);groups.set(leg.entry.id,leg.entry.transferGroupId);
  }
 }
 const hashBuckets=new Map();
 for(const x of legs.filter(x=>x.hash&&!claimed.has(x.entry.id))){
  const key=JSON.stringify([x.network,x.asset,x.hash]),bucket=hashBuckets.get(key)??[];
  bucket.push(x);hashBuckets.set(key,bucket);
 }
 const reserve=new Set();
 for(const bucket of hashBuckets.values()){
  const outs=bucket.filter(x=>x.entry.type==='deliver_out'&&bucket.some(y=>y.entry.type==='deliver_in'&&comparable(x,y)));
  const ins=bucket.filter(x=>x.entry.type==='deliver_in'&&outs.some(y=>comparable(y,x)));
  if(!outs.length||!ins.length)continue;
  for(const x of [...outs,...ins])reserve.add(x.entry.id);
  const compatible=target=>(outs.length===1||outs.every(x=>x.entry.source===bittr&&x.account===outs[0].account))&&
   outs.every(x=>comparable(x,target)&&x.entry.date<=target.entry.date)&&sum(outs)===target.quantity;
  const options=ins.filter(compatible),selected=options.find(x=>x.booking.id===choices[outs[0].booking.id]);
  if(selected)add(outs,[selected],true);
  else if(ins.length===1&&options.length===1)add(outs,options);
  else proposals.push({reason:'Hash-Belege lassen sich nicht eindeutig zuordnen.',outgoingIds:outs.map(x=>x.booking.id),
   incomingIds:ins.map(x=>x.booking.id),candidateIds:options.map(x=>x.booking.id)});
 }
 // If history now precludes staging a wallet leg, losing that leg must
 // not turn the opposite side into an independent receipt or withdrawal.
 // Strong matches above have priority. This test cannot create a match.
 const heldIds=[];
 if(deferred.length)for(const x of legs){
  if(!newJournalIds?.has(x.entry.id)||x.entry.source===bittr||x.entry.source===ledger||
   claimed.has(x.entry.id)||reserve.has(x.entry.id))continue;
  if(!deferred.some(y=>y.out===(x.entry.type==='deliver_in')&&x.asset===y.asset&&x.network===y.network&&
   (x.hash&&y.hash?x.hash===y.hash:y.out?possibleTimeMatch(y,x,true):possibleTimeMatch(x,y,false))))continue;
  heldIds.push(x.booking.id);
  reserve.add(x.entry.id);
 }
 const eligible=x=>!claimed.has(x.entry.id)&&!reserve.has(x.entry.id)&&x.entry.source!==bittr;
 const candidates=new Map(),counts=new Map();
 const incomingByAmount=new Map();
 for(const x of incoming.filter(eligible)){
  const key=JSON.stringify([x.network,x.asset,exact(x.quantity)]),bucket=incomingByAmount.get(key)??[];
  bucket.push(x);incomingByAmount.set(key,bucket);
 }
 for(const source of outgoing.filter(eligible)){
  const items=(incomingByAmount.get(JSON.stringify([source.network,source.asset,exact(source.quantity)]))??[]).filter(target=>
   comparable(source,target)&&possibleTimeMatch(source,target,source.entry.source===ledger));
  candidates.set(source,items);
  for(const target of items)counts.set(target,(counts.get(target)??0)+1);
 }
 // A pre-existing exchange receipt remains independently owned. Never
 // create a new SOL recipient from a time/amount guess. A later explicit
 // pairing of two saved sides requires both sources in the picker.
 const independent=(source,target)=>{
  if(!target||candidates.get(source).length!==1||counts.get(target)!==1||
   ![source,target].every(x=>!x.entry.transferGroupId&&x.booking.external===false&&x.booking.amountExactEUR===null))return false;
  if(source.asset==='SOL')return source.network==='solana'&&source.entry.source===ledger&&source.hash&&
   !target.hash&&target.entry.source==='kraken-uh03-v1'&&newJournalIds&&!newJournalIds.has(target.entry.id)&&
   (newJournalIds.has(source.entry.id)||linkSources.has(target.entry.source));
  return linkSources.has(source.entry.source)&&!source.hash&&target.entry.source===ledger&&
   target.asset==='LINK'&&target.network==='ethereum'&&/^[a-f0-9]{64}$/.test(target.hash);
 };
 const approvedPrior=new Set();
 // Keep an existing legacy pairing on replay, even when a later file adds another candidate.
 for(const [source,items] of candidates){
  const group=source.entry.transferGroupId;
  if(!group)continue;
  const previous=items.find(target=>target.entry.transferGroupId===group&&!claimed.has(target.entry.id));
  if(previous)add([source],[previous]);
 }
 for(const [source,items] of candidates){
  if(claimed.has(source.entry.id))continue;
  const selected=items.find(x=>x.booking.id===choices[source.booking.id]&&!claimed.has(x.entry.id));
  if(selected){
   if(independent(source,selected)){
    approvedPrior.add(source.entry.id);approvedPrior.add(selected.entry.id);
   }
   add([source],[selected],true);
  }
 }
 for(const [source,items] of candidates){
  if(claimed.has(source.entry.id))continue;
  const remaining=items.filter(x=>!claimed.has(x.entry.id));
  if(!remaining.length)continue;
  const reason=remaining.length===1&&counts.get(remaining[0])===1?
   'Kein gemeinsamer Transaktionshash. Gegenbuchung bestätigen.':'Mehrere mögliche Transferpartner.';
  const separate=independent(source,remaining[0]);
  proposals.push({...(separate?{independent:true}:{}),
   reason:separate?source.asset+'-Abgang und Eingang sind einzeln belegt. Ohne Bestätigung bleiben Zuordnung und Einstand offen.':reason,
   outgoingIds:[source.booking.id],
   incomingIds:remaining.map(x=>x.booking.id),candidateIds:remaining.map(x=>x.booking.id)});
 }
 const changes=legs.filter(x=>(groups.get(x.entry.id)??null)!==(x.entry.transferGroupId??null));
 if(!changes.length||newJournalIds&&!changes.some(x=>newJournalIds.has(x.entry.id))&&!legs.some(x=>newJournalIds.has(x.entry.id))&&
    !changes.every(x=>approvedPrior.has(x.entry.id)))
  return {draft:model,linked:0,proposals,heldIds};
 const draft=structuredClone(model),changed=new Map(changes.map(x=>[x.entry.id,x])),affected=new Set();
 const entries=new Map(draft.journalEntries.map(entry=>[entry.id,entry]));
 const balanceIds=new Set(draft.positions.filter(position=>position.kind==='crypto'&&!position.wallet?.enabled).map(position=>position.id));
 for(const booking of draft.bookings){
  const x=changed.get(booking.journalEntryId);
  if(!x)continue;
  const entry=entries.get(booking.journalEntryId),group=groups.get(entry.id);
  if(group){
   entry.transferGroupId=group;booking.transferGroupId=group;
  }else{
   delete entry.transferGroupId;delete booking.transferGroupId;
  }
  affected.add(booking.positionId);
  booking.importSource.ownedSnapshot=bookingOwnership(draft,booking);
 }
 // Any later transfer or swap can carry the corrected basis onward.
 let expanded=true;
 while(expanded){
  expanded=false;
  for(const entry of draft.journalEntries){
   const quantityPosts=entry.postings.filter(post=>post.quantityDeltaExact!==null&&balanceIds.has(post.positionId));
   if(quantityPosts.length<2||!quantityPosts.some(post=>affected.has(post.positionId)))continue;
   for(const post of quantityPosts)if(!affected.has(post.positionId)){affected.add(post.positionId);expanded=true;}
  }
 }
 applyJournalCostReplay(draft,[...affected]);
 return {draft,linked:new Set(changes.map(x=>groups.get(x.entry.id)).filter(Boolean)).size,proposals,heldIds};
}
