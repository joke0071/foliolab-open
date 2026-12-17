import {CSVPlanError} from './csv-plan-audit.js';
import {referenceSearch} from './reference-listings.js';
import {markCashGap} from './csv-holdings.js';
import {flatexMixedActionReason,canonicalFlatexDetails,nativeFlatexIsinChange,isFlatexDistributionLot} from './flatex-native.js';
import {bookingOwnership,inspectNativeFlatexSourceIdentities,readRetainedFlatexDepot,nativeBankSourceKey,nativeFlatexSourceOwners,deletedImportFingerprint,flatexCashReimportProof,importWasDeleted,sourceDigest,sourceUnmodified} from './import-identity.js';
import {validCalendarDate,applyJournalCostReplay,appendCSVTransaction,journalOpeningIndex,openingOverlap,openingOverlapText,previewTransferMatch,confirmTransferMatch,undoTransferMatch} from './transactions.js';
import {exact,SCALE,units} from './decimal.js';

const digest=value=>sourceDigest(JSON.stringify(value));
// Fund type only, including the historical Lyxor ISIN. No listing or successor mapping.
const flatexETFIsins=new Set(['IE00BL25JM42','IE00BKM4GZ66','IE00BF4RFH31','LU0489337690','LU0635178014']);
const tradeKinds=new Set(['order-buy','order-sell']);
const neutralKinds=new Set(['accumulation','distribution-lots','custody-change']);
const isNeutral=(doc,row)=>doc.type==='depot'&&(neutralKinds.has(row.kind)||isFlatexDistributionLot(row));
const corporateKinds=new Set(['split','merger','isin-change']);
const cashKinds={'cash-dividend':'dividend','cash-tax':'tax','cash-interest':'interest','cash-fee':'fee','cash-deposit':'deposit','cash-withdraw':'withdraw'};
const abs=n=>n<0n?-n:n;
const ratioOf=row=>/(?:^|\s)(\d{1,12})\s*:\s*(\d{1,12})\b/.exec(canonicalFlatexDetails(row.values.details));
const nineDigitOrder=row=>row.order&&/^\d{9}$/.test(row.order.reference);

export function usesFlatexJournalImport(documents){
 return documents.some(doc=>doc.rows.some(row=>nineDigitOrder(row)||isNeutral(doc,row)||row.kind==='cash-deposit'||
  row.kind==='cash-withdraw'||row.kind==='cash-dividend'&&isFlatexDistributionLot(row)||
  corporateKinds.has(row.kind)&&Boolean(ratioOf(row)||nativeFlatexIsinChange(row))));
}

function storeBooking(draft,items,position,type,input,payload={},options){
 const [first]=items,{sourceId,externalId,identity}=first.source;
 const id='flatex-journal:'+digest([sourceId,externalId]);
 const booking=appendCSVTransaction(draft,{id,type,date:first.row.dates.bookingDate,positionId:position.id,
  unitPrice:position.kind==='cash'?'1':'0',notes:first.row.values.details,...input},options);
 const journal=draft.journalEntries.find(e=>e.id===booking.journalEntryId);
 const evidence=items.map(({source})=>digest([source.sourceId,position.accountId,source.externalId]));
 Object.assign(journal,{source:'csv',evidenceIds:[...new Set(evidence)]});
 booking.importSource={version:1,sourceId,accountId:position.accountId,externalId,fileId:externalId,occurrence:1,
  ownership:'imported',sourcePayload:JSON.stringify({sourceEvidence:identity.sourceEvidence,
   ...(items.length>1?{relatedEvidence:items.slice(1).map(({source})=>[source.sourceId,source.externalId,source.payloadDigest])}:{}),...payload}),
  ownedSnapshot:bookingOwnership(draft,booking)};
 return {booking,journal};
}

function orderFacts(row,type,position){
 const {order,numbers:n,values:v}=row;
 if(!order||v[type==='depot'?'priceCurrency':'amountCurrency']!=='EUR')
  throw Error('Flatex-Order benötigt eine eindeutige EUR-Abrechnung.');
 const facts={reference:order.reference,isin:order.isin,type:order.type};
 if(type==='account'){
  const cash=units(n.amount??'');
  if(order.type==='buy'?cash>=0n:cash<=0n)throw Error('Flatex-Geldbetrag widerspricht der Order-Richtung.');
  return {...facts,cash:exact(cash)};
 }
 const quantity=units(n.nominal??''),rate=units(n.rate??'');
 if(!['Stk.','Stück','Stk'].includes(v.unit)||position.isin!==order.isin||
  (order.type==='buy'?quantity<=0n:quantity>=0n)||rate<=0n||(quantity*rate)%SCALE!==0n)
  throw Error('Flatex-Ausführung, Stückangabe oder EUR-Kurs ist widersprüchlich.');
 return {...facts,quantity:exact(abs(quantity)),rate:exact(rate),gross:exact(abs(quantity)*rate/SCALE)};
}

// Classic executions prove units independently of settlement. A matching
// Kauf credit does not establish an earlier deposit or even its origin.
function executionEvidence(members,newPosition,confirmedScope){
 if(![2,3].includes(members.length)||members.some(i=>i.doc.dialect||!nineDigitOrder(i.row)))return null;
 const trade=members.find(i=>i.doc.type==='depot'&&tradeKinds.has(i.row.kind));
 const bank=members.find(i=>i.doc.type==='account'&&tradeKinds.has(i.row.kind));
 const credit=members.find(i=>i.doc.type==='account'&&i.row.kind==='order-credit-review');
 if(!trade||!bank||trade.row.kind!==bank.row.kind||members.length!==(credit?3:2)||
    bank.row.dates.bookingDate!==trade.row.dates.bookingDate||
    bank.position.providerId!==trade.position.providerId||bank.position.accountId===trade.position.accountId||
    [trade,bank].some(i=>i.position.currency!=='EUR'||i.position.managementSource!=='transactions'||
     i.position.wallet?.enabled||i.position.valuationMode==='excluded'))return null;
 const {isin,reference,type}=trade.row.order;
 const text=i=>canonicalFlatexDetails(i.row.values.details).replace(/\s+/g,' ').trim().toUpperCase();
 const buy=type==='buy';
 if(credit&&(!buy||credit.source.sourceId!==bank.source.sourceId||credit.position.id!==bank.position.id||
    credit.row.values.amountCurrency!=='EUR'||text(credit)!=='KAUF '+isin+' '+reference))return null;
 for(const i of members){
  const details=text(i);
  const matches=[...details.matchAll(/\b(KAUF|VERKAUF) ([A-Z]{2}[A-Z0-9]{10}) (?:AUSFÜHRUNG )?(\d+)\b/g)];
  if(matches.length!==1||matches[0][1]!==(buy?'KAUF':'VERKAUF')||matches[0][2]!==isin||
     matches[0][3]!==reference||details.match(/\b[A-Z]{2}[A-Z0-9]{10}\b/g).some(id=>id!==isin))return null;
 }
 // Bare references cannot extend an existing lot history or on their own
 // bypass the paired-order funding guard.
 if(!/\bAUSFÜHRUNG\b/.test(text(trade))&&!(newPosition&&(credit||confirmedScope)))return null;
 for(const field of ['bookingDate','valueDate']){
  const dates=members.map(i=>Date.parse(i.row.dates[field]));
  if(!(Math.max(...dates)-Math.min(...dates)<=7*86400000))return null;
 }
 try{
  const gross=units(orderFacts(trade.row,'depot',trade.position).gross);
  const net=abs(units(orderFacts(bank.row,'account',bank.position).cash));
  if(credit&&net!==units(credit.row.numbers.amount))return null;
  const cent=SCALE/100n;
  if((buy?net<gross:net>gross)&&net!==(gross+cent/2n)/cent*cent)return null;
 }catch{return null;}
 return {trade,bank,credit};
}

function settlementEvidence({source,row}){
 return {sourceId:source.sourceId,externalId:source.externalId,payloadDigest:source.payloadDigest,
  date:row.dates.bookingDate,valueDate:row.dates.valueDate,amount:row.numbers.amount};
}
function reconcileOrders(draft){
 const positions=new Map(draft.positions.map(p=>[p.id,p]));
 const journals=new Map(draft.journalEntries.map(e=>[e.id,e]));
 const groups=new Map();
 for(const booking of draft.bookings){
  const source=booking.importSource;
  if(!source?.sourceId.startsWith('flatex-native-v1:')||booking.netSettlement||booking.netAugmentation||
   !sourceUnmodified(draft,booking))continue;
  const payload=JSON.parse(source.sourcePayload);

  let facts=payload.order;
  if(!facts&&payload.nativeDepotFields){
   const retained=readRetainedFlatexDepot(source,payload)?.rows[0];
   if(retained&&nineDigitOrder(retained))facts=orderFacts(retained,'depot',positions.get(booking.positionId));
  }
  if(!facts||!/^\d{9}$/.test(facts.reference))continue;
  const key=JSON.stringify([positions.get(booking.positionId).providerId,facts.reference]);
  const list=groups.get(key)??[];list.push({booking,facts,pending:payload.pendingSettlement,journal:journals.get(booking.journalEntryId)});groups.set(key,list);
 }
 const affected=new Set();
 let evidenceUpdates=0;
 for(const rows of groups.values()){
  if(rows.length!==2)continue;
  const trade=rows.find(x=>x.facts.gross),cash=rows.find(x=>x.facts.cash);
  if(!trade||!cash||trade.facts.isin!==cash.facts.isin||trade.facts.type!==cash.facts.type||
   Math.abs(Date.parse(trade.booking.date)-Date.parse(cash.booking.date))>7*86400000)continue;
  const entry=trade.journal,b=trade.booking,settlement=cash.booking;
  if(entry.flatexOrderCashBookingId===settlement.id)continue;
  if(trade.pending){
   const [bank]=trade.pending;
   if(nativeBankSourceKey(bank)!==nativeBankSourceKey(settlement.importSource)||
    bank.payloadDigest!==JSON.parse(settlement.importSource.sourcePayload).sourceEvidence.payloadDigest)continue;
  }
  if(entry.flatexOrderCashBookingId||cash.journal.flatexOrderTradeBookingId)throw Error('Flatex-Order ist bereits anderweitig verbunden.');
  const net=units(cash.facts.cash),gross=units(trade.facts.gross),buy=b.type==='buy';
  const difference=buy?-net-gross:gross-net;
  if(difference<0n)continue;
  const clearing=entry.postings.find(p=>p.role==='clearing');
  if(!clearing||entry.postings.length!==2)throw Error('Flatex-Order hat keine offene Gegenbuchung.');
  clearing.amountBookEURExact=exact(net);
  // Match the bank leg exactly. The remaining balance has no proven fee or tax role.
  if(difference)entry.postings.push({id:entry.id+':order-difference',role:'clearing',positionId:null,accountId:null,
   quantityDeltaExact:null,amountBookEURExact:exact(difference)});
  entry.status=b.reconciliationStatus='recorded';
  entry.flatexOrderCashBookingId=settlement.id;
  cash.journal.flatexOrderTradeBookingId=b.id;
  cash.journal.status=settlement.reconciliationStatus='recorded';
  const cashEvidence=cash.journal.evidenceIds?.[0],tradeEvidence=entry.evidenceIds?.[0]??digest([
   b.importSource.sourceId,b.accountId,b.importSource.externalId]);
  entry.evidenceIds=[...new Set([tradeEvidence,cashEvidence])];
  cash.journal.evidenceIds=[...new Set([cashEvidence,tradeEvidence])];
  b.feeEUR=b.taxEUR=difference?null:0;
  b.costsVerified=difference===0n;
  b.importSource.ownedSnapshot=bookingOwnership(draft,b);
  settlement.importSource.ownedSnapshot=bookingOwnership(draft,settlement);
  affected.add(b.positionId);evidenceUpdates++;
 }
 if(affected.size)applyJournalCostReplay(draft,[...affected]);
 return evidenceUpdates;
}

// Do not match a separate settlement by date or value. With no unique link,
// keep potential conversions pending and propagate only through affected holdings.
function mixedActionHolds(items,gaps=[]){
 const holds=new Map(),affected=new Set();
 let unassignedCash=false;
 for(const {row,doc,group} of items){
  const reason=flatexMixedActionReason(row);
  if(!reason)continue;
  holds.set(group,reason);
  if(doc.type==='account')unassignedCash=true;
 }
 if(!holds.size&&!gaps.length)return holds;
 const byDay=new Map(),affectedIsins=new Set();
 for(const item of items){
  if(item.doc.type!=='depot'&&!item.row.order)continue;
  const day=item.row.dates.bookingDate;
  if(!byDay.has(day))byDay.set(day,[]);
  byDay.get(day).push(item);
 }
 const key=(item,isin=item.row.values.isin)=>JSON.stringify([item.source.sourceId,isin]);
 const dependent='Stückbestand nach offener Kapitalmaßnahme ungeklärt. Umstellung und verbleibende Kauflose vor Folgebuchungen prüfen.';
 for(const day of [...byDay.keys()].sort()){
  const rows=byDay.get(day);
  for(const gap of gaps)if(gap.row.dates.bookingDate===day){
   affected.add(key(gap));
   affectedIsins.add(gap.row.values.isin);
  }
  const actions=rows.filter(item=>item.doc.type==='depot'&&corporateKinds.has(item.row.kind));
  // A held conversion also blocks its destination and same-day successors.
  let changed;
  do{
   changed=false;
   for(const item of actions){
    if(unassignedCash&&!holds.has(item.group))
     holds.set(item.group,'Barausgleich ohne eindeutige Zuordnung. Zugehörige Kapitalmaßnahme und Abrechnung klären.');
    if(affected.has(key(item))&&!holds.has(item.group))holds.set(item.group,dependent);
    if(!holds.has(item.group))continue;
    const next=nativeFlatexIsinChange(item.row)?.newIsin;
    affectedIsins.add(item.row.values.isin);
    if(next)affectedIsins.add(next);
    for(const id of [key(item),...(next?[key(item,next)]:[])]){
     if(!affected.has(id)){affected.add(id);changed=true;}
    }
   }
  }while(changed);
  for(const item of rows){
   const linked=item.doc.type==='depot'?affected.has(key(item)):affectedIsins.has(item.row.order.isin);
   if(linked&&!holds.has(item.group)&&!isNeutral(item.doc,item.row))holds.set(item.group,dependent);
  }
 }
 return holds;
}

// A corrected 1:1 merger can be proved tranche by tranche. The exact
// inverse and identical reissue on one day have no additional stock effect.
// Never net nominal totals across instruments or infer cash consideration.
function mergerCorrections(active,current,hold){
 const key=t=>JSON.stringify([t.source.sourceId,t.row.dates.valueDate]);
 const groups=new Map();
 for(const t of current){
  if(t.doc.type!=='depot'||!['merger','fusion-cancellation'].includes(t.row.kind))continue;
  const k=key(t);
  if(!groups.has(k))groups.set(k,new Map());
  groups.get(k).set(t.key,t);
 }
 for(const [k,all] of groups){
  if(![...all.values()].some(t=>t.row.kind==='fusion-cancellation'))continue;
  const items=active.filter(t=>all.has(t.key));
  if(!items.length)continue;
  const fail=()=>{for(const item of items)hold(item,'Flatex · Fusion, Storno und erneute Umbuchung je Tranche und Wertpapier prüfen.');};
  if(items.length!==all.size||items.some(t=>key(t)!==k||t.doc.dialect||!validCalendarDate(t.row.dates.valueDate)||
     !['Stk.','Stk','Stück'].includes(t.row.values.unit)||t.position.isin!==t.row.values.isin||
     !units(t.row.numbers.nominal??'0')||flatexMixedActionReason({...t.row,kind:'merger'}))){
   fail();continue;
  }
  const days=[...new Set(items.map(t=>t.row.dates.bookingDate))].sort();
  const ids=new Set(items.map(t=>t.position.id));
  const scope=items[0].source.sourceId;
  const assets=new Set(items.map(t=>t.position.isin));
  if(days.length!==2||ids.size!==2||assets.size!==2||new Set(items.map(t=>t.position.accountId)).size!==1||
     current.some(t=>t.source.sourceId===scope&&!all.has(t.key)&&assets.has(t.row.values.isin)&&
      t.row.dates.bookingDate>=days[0]&&t.row.dates.bookingDate<=days[1])){
   fail();continue;
  }
  const original=items.filter(t=>t.row.dates.bookingDate===days[0]);
  const reissued=items.filter(t=>t.row.dates.bookingDate===days[1]&&t.row.kind==='merger');
  const reversals=items.filter(t=>t.row.kind==='fusion-cancellation');
  const amount=t=>units(t.row.numbers.nominal);
  const labels=t=>canonicalFlatexDetails(t.row.values.details).trim().replace(/^Storno\s+/i,'').replace(/\s+/g,' ').toLowerCase();
  const outgoing=original.filter(t=>amount(t)<0n),incoming=original.filter(t=>amount(t)>0n);
  const pairs=[];
  if(original.length===reversals.length&&reissued.length===original.length&&
     original.every(t=>t.row.kind==='merger')&&outgoing.length===incoming.length&&
     new Set(outgoing.map(t=>t.position.id)).size===1&&new Set(incoming.map(t=>t.position.id)).size===1){
   for(const out of outgoing){
    const matches=incoming.filter(t=>amount(t)===-amount(out));
    if(matches.length!==1||outgoing.some(t=>t!==out&&amount(t)===amount(out)))break;
    const [into]=matches;
    if(!/^fusion(?: im verhältnis)? 1\s*:\s*[01]$/.test(labels(out))||
       !/^fusion(?: im verhältnis)? 1\s*:\s*1$/.test(labels(into)))break;
    const legs=[out,into];
    for(const t of [out,into]){
     const same=x=>x.position.id===t.position.id&&labels(x)===labels(t);
     const undo=reversals.filter(x=>same(x)&&amount(x)===-amount(t));
     const redo=reissued.filter(x=>same(x)&&amount(x)===amount(t));
     if(undo.length===1&&redo.length===1)legs.push(undo[0],redo[0]);
    }
    if(legs.length===6)pairs.push(legs);
   }
  }
  if(!pairs.length||new Set(pairs.flat()).size!==items.length){fail();continue;}
  const qOut=outgoing.reduce((n,t)=>n-amount(t),0n);
  const action={items,pairs,out:outgoing[0],incoming:incoming[0],qOut,qIn:qOut};
  for(const t of items)t.correction=action;
 }
}

// A missing positive tax-lot leg can be attested only against a confirmed
// opening and an independently sourced sale closing exactly the same units.
// No journal transaction, price, tax or FIFO cost is invented for that leg.
const invalidRebooking=()=>{throw new CSVPlanError('Flatex · Wiedereinbuchung und vollständigen Verkauf für diesen Depotauszug erneut prüfen.');};
function reviewRebookings(model,draft,lots,active,offer,statement,findings){
 const choices=statement?.rebookings??[];
 if(!Array.isArray(choices)||new Set(choices).size!==choices.length)invalidRebooking();
 const selected=new Set(choices),pending=[],open=[];
 if(offer)offer.rebookings=[];
 for(const lot of lots){
  if(!lot.total)continue;
  const {row,source,legs}=lot,isin=row.values.isin,date=row.dates.bookingDate;
  const mark=draft.positions.find(p=>p.isin===isin&&p.depotStatement?.sourceId===source.sourceId);
  const opening=mark?.depotStatement;
  if(!opening||row.kind!=='accumulation'||lot.total>=0n||date<=opening.date||
   !legs.some(l=>units(l.row.numbers.nominal)>0n)||legs.some(l=>!l.source.externalId||l.doc.dialect||
    !['Stk.','Stk','Stück'].includes(l.row.values.unit)||!validCalendarDate(l.row.dates.valueDate)||
    flatexMixedActionReason(l.row)||l.source.reasons.some(r=>!/^(?:rate|priceCurrency): .*unbekannt|^Mehrere Vorkommen|^Identische Bankreferenz/.test(r)))){
   open.push(lot);continue;
  }
  const missing=exact(-lot.total);
  const event=digest(['technical-rebooking-v1',source.sourceId,isin,opening.date,opening.quantity,date,missing,
   legs.map(l=>[l.source.externalId,l.source.payloadDigest]).sort()]);
  const proofId=(ref,hash)=>digest([event,ref,hash]);
  const prior=model.bookings.find(b=>{
   if(b.positionId!==mark.id||b.type!=='sell'||b.date<=date||b.importSource?.sourceId!==source.sourceId)return false;
   const data=JSON.parse(b.importSource.sourcePayload),proof=data.confirmedRebooking;
   return proof?.id===proofId(b.importSource.externalId,data.sourceEvidence.payloadDigest)&&
    proof.event===event&&proof.missing===missing&&proof.saleQuantity===b.quantityExact&&proof.saleDate===b.date&&sourceUnmodified(model,b);
  });
  const note={fileIndex:source.sourceIndex,line:source.line,ignored:true,
   reason:'Flatex · '+isin+' · '+date+' · Technische Wiedereinbuchung von '+missing+' Stück persönlich bestätigt. Einstand offen.'};
  if(prior){findings.push(note);continue;}
  const orders=active.filter(i=>i.position.id===mark.id&&i.doc.type==='depot');
  const sales=orders.filter(i=>i.row.kind==='order-sell'),[sale]=sales;
  if(!offer?.marks.some(m=>m.isin===isin)||sales.length!==1||!nineDigitOrder(sale.row)||sale.row.dates.bookingDate<=date||
    orders.some(i=>!tradeKinds.has(i.row.kind)||i.source.sourceId!==source.sourceId||
     i!==sale&&i.row.dates.bookingDate>=sale.row.dates.bookingDate)||
    lots.some(other=>other!==lot&&other.total&&other.source.sourceId===source.sourceId&&other.row.values.isin===isin)){
   open.push(lot);continue;
  }
  try{
   for(const i of orders)orderFacts(i.row,'depot',mark);
  }catch{open.push(lot);continue;}
  const total=orders.reduce((sum,i)=>sum+units(i.row.numbers.nominal),units(opening.quantity));
  const before=orders.reduce((n,i)=>i.row.dates.bookingDate<date?n+units(i.row.numbers.nominal):n,units(opening.quantity));
  const debits=legs.reduce((n,t)=>{
   const amount=units(t.row.numbers.nominal);
   return amount<0n?n-amount:n;
  },0n);
  if(total!==0n||debits>before){open.push(lot);continue;}
  const id=proofId(sale.source.externalId,sale.source.payloadDigest);
  const proof={id,event,isin,date,missing,saleDate:sale.row.dates.bookingDate,saleQuantity:exact(-units(sale.row.numbers.nominal))};
  const confirmed=selected.delete(id);
  offer.rebookings.push({...proof,confirmed});
  if(!confirmed){open.push(lot);continue;}
  sale.confirmedRebooking=proof;
  pending.push({mark,sale});findings.push(note);
 }
 if(selected.size)invalidRebooking();
 return {open,pending};
}

// One independently confirmed, complete custody statement. Never infer a
// closing quantity from tax-lot subtotals, trade netting or a later sale.
function statementOpenings(draft,items,assigned,proposed,statement){
 const depot=items.filter(i=>i.doc.type==='depot');
 const scopes=new Set(depot.map(i=>i.source.sourceId));
 const [scope]=scopes;
 const available=scopes.size===1&&scope&&depot.every(i=>!i.doc.dialect);
 const byId=new Map(proposed.map(p=>[p.id,p]));
 const eligible=new Map();
 if(available)for(const {source,row} of depot){
  const assignment=assigned.get(JSON.stringify([source.sourceIndex,source.line]));
  const p=byId.get(assignment?.positionId);
  if(p&&p.isin===row.values.isin&&p.currency==='EUR'&&p.managementSource==='transactions')eligible.set(p.isin,p);
 }
 const retained=new Map();
 for(const p of draft.positions)if(p.depotStatement)retained.set(p.depotStatement.sourceId,p.depotStatement.date);
 const accountIds=new Set([...eligible.values()].map(p=>p.accountId));
 const canOffer=available&&!retained.has(scope)&&eligible.size>0&&accountIds.size===1&&
  !draft.positions.some(p=>accountIds.has(p.accountId)&&!byId.has(p.id));
 const opened=new Set(),marks=[];
 if(statement){
  const reject=()=>{throw new CSVPlanError('Flatex · Vollständigen Depotauszug mit passendem Stichtag, eindeutiger ISIN, Stückzahl und Bewertungskurs in EUR prüfen.');};
  const {date,rows}=statement;
  if(!canOffer||statement.scope!==scope||statement.confirmed!==true||!validCalendarDate(date)||
   date>new Date().toISOString().slice(0,10)||typeof rows!=='string'||!rows.trim()||rows.length>100000)reject();
  const parse=text=>{
   if(!/^\d{1,15}(?:[.,]\d{1,18})?$/.test(text))reject();
   const n=units(text.replace(',','.'));
   if(n<=0n)reject();
   return exact(n);
  };
  for(const line of rows.trim().split(/\r?\n/)){
   const fields=line.split(/[;\t]/).map(v=>v.trim());
   const isin=fields[0].toUpperCase(),p=eligible.get(isin);
   if(fields.length!==3||!p||opened.has(p.id))reject();
   const quantity=parse(fields[1]),price=parse(fields[2]);
   const target=draft.positions.find(t=>t.id===p.id);
   if(target.quantityExact!=='0'||draft.openingPositions.some(o=>o.positionId===p.id))reject();
   target.quantityExact=quantity;target.quantity=Number(quantity);
   target.depotStatement={sourceId:scope,accountId:p.accountId,isin,date,quantity,price};
   draft.openingPositions.push({positionId:p.id,quantityExact:quantity,asOf:date,
    source:'observed-opening',costBasisExact:null,realizedPnLExact:null});
   opened.add(p.id);marks.push({isin,date,quantity,price});
  }
  retained.set(scope,date);
 }
 const covered=new Set(),coveredOrders=new Set();
 for(const item of depot){
  const end=retained.get(item.source.sourceId);
  if(!end||!validCalendarDate(item.row.dates.bookingDate)||item.row.dates.bookingDate>end)continue;
  covered.add(item.key);
  if(item.row.order)coveredOrders.add(item.group);
 }
 return {opened,covered,coveredOrders,offer:canOffer?{scope,marks}:null};
}

export function previewFlatexJournalImport(model,documents,identity,{partial=false,transferChoices={},statement}={}){
 const draft=structuredClone(model);
 for(const field of ['providers','accounts','positions'])draft[field].push(...structuredClone(identity.proposed[field]));
 for(const p of draft.positions.slice(model.positions.length)){
  if(p.kind!=='stock'||!p.isin||p.currency!=='EUR'||p.symbol!==p.isin)continue;
  const hits=referenceSearch(p.isin).filter(row=>row.isin===p.isin&&row.currency===p.currency);
  if(flatexETFIsins.has(p.isin)||(hits.length===1&&hits[0].kind==='etf'))p.kind='etf';
 }
 const assigned=new Map(identity.rows.map(row=>[JSON.stringify([row.fileIndex,row.line]),row]));
 const sources=inspectNativeFlatexSourceIdentities(documents).rows;
 const known=nativeFlatexSourceOwners(model);
 const cashReimports=new Map(model.csvSourceState?.cashReimports??[]);
 let bankEvidenceUpdates=0;
 const claimed=new Set(),creditLinks=new Map();
 const active=[],seen=new Set(),neutral=new Map(),findings=[],held=new Set(),fingerprints=new Map();
 const decisionRows=new Set(identity.decisions.flatMap(decision=>decision.rows.map(({fileIndex,line})=>JSON.stringify([fileIndex,line]))));
 const byLine=documents.map(doc=>new Map(doc.rows.map(r=>[r.line,r])));
 const items=sources.map(source=>{
  const doc=documents[source.sourceIndex],row=byLine[source.sourceIndex].get(source.line);
  const key=nativeBankSourceKey(source)??JSON.stringify([source.sourceId,source.externalId]);
  const group=row.order?'order:'+row.order.reference:corporateKinds.has(row.kind)?
   JSON.stringify([source.sourceId,row.kind,row.dates.bookingDate]):key;
  const previous=fingerprints.get(key);
  if(previous&&previous!==source.payloadDigest)held.add(group);
  fingerprints.set(key,source.payloadDigest);
  return {source,doc,row,key,group};
 });
 const {opened,covered,coveredOrders,offer}=statementOpenings(draft,items,assigned,identity.proposed.positions,statement);
 const current=items.filter(i=>!covered.has(i.key));
 const mixed=mixedActionHolds(current);
 // Date-only order settlements can straddle the opening. Check each leg
 // on its own day and never post one side of a covered or uncertain group.
 const openings=journalOpeningIndex(model),boundaries=new Map();
 if(openings.size)for(const {source,row,group,doc} of items){
  if(isNeutral(doc,row))continue;
  const assignment=assigned.get(JSON.stringify([source.sourceIndex,source.line]));
  const status=openingOverlap(model,row.dates.bookingDate,[assignment?.positionId],{openings});
  const prior=boundaries.get(group);
  const inconsistent=prior&&prior!==status||assignment?.status==='overlap-open'||
   assignment?.status==='opening-included'&&status!=='opening-included';
  boundaries.set(group,inconsistent?'overlap-open':status);
 }
 const latest=new Map();
 for(const entry of model.journalEntries)for(const post of entry.postings)
  if(post.positionId&&entry.date>(latest.get(post.positionId)??''))latest.set(post.positionId,entry.date);
 const reservations=[];
 function hold(item,reason){
  if(!partial)throw Error(reason);
  held.add(item.group);
  findings.push({fileIndex:item.source.sourceIndex,line:item.source.line,id:item.source.externalId,reviewGroup:item.group,reason});
 }
 for(const item of items){
  const {source,doc,row,key,group}=item,owners=known.get(key);
  if(covered.has(key)&&!owners?.length&&!importWasDeleted(model,source)&&source.externalId&&
    fingerprints.get(key)===source.payloadDigest&&!source.reasons.some(reason=>/widerspricht|fehlt/i.test(reason))){
   item.included=true;
   findings.push({fileIndex:source.sourceIndex,line:source.line,ignored:true,reason:'Im bestätigten Depotschlussbestand enthalten.'});
   continue;
  }
  if(importWasDeleted(model,source)){hold(item,'Dieser Flatex-Beleg wurde gelöscht. Wiederimport bleibt gesperrt.');continue;}
  const assignment=assigned.get(JSON.stringify([source.sourceIndex,source.line]));
  if(owners?.length>1||owners?.some(owner=>assignment?.accountId&&owner.accountId!==assignment.accountId)){
   hold(item,'Flatex-Quellkonflikt: Abrechnungsbeleg oder Kontozuordnung ist bereits anderweitig belegt.');continue;
  }
  const old=owners?.[0];
  if(!old&&boundaries.get(group)!=='opening-included'&&doc.type==='account')reservations.push({...item,position:draft.positions.find(p=>p.id===assignment?.positionId)});
  if(old&&(old.payloadDigest!==source.payloadDigest||(!sourceUnmodified(model,old.booking)&&
   old.booking.transferMatch?.matchedOwnership!==bookingOwnership(model,old.booking)))||fingerprints.get(key)!==source.payloadDigest){
   hold(item,'Flatex-Altbeleg wurde geändert.');continue;
  }
  if(decisionRows.has(JSON.stringify([source.sourceIndex,source.line]))){held.add(group);continue;}
  if(old)continue;
  if(doc.type==='depot'&&covered.has(key)){hold(item,'Flatex · Stichtagsbeleg und Depotbewegung prüfen.');continue;}
  if(doc.type==='account'&&coveredOrders.has(group)){
   hold(item,'Flatex · Order im Depotauszug enthalten. Verrechnungskonto separat abgleichen.');
   continue;
  }
  const boundary=boundaries.get(group);
  if(boundary==='opening-included'){
   if(!held.has(group))findings.push({fileIndex:source.sourceIndex,line:source.line,ignored:true,reason:openingOverlapText[boundary]});
   held.add(group);continue;
  }
  if(boundary==='overlap-open'){hold(item,openingOverlapText[boundary]);continue;}
  if(mixed.has(group)){hold(item,mixed.get(group));continue;}
  if(isNeutral(doc,row))continue;
  const position=draft.positions.find(p=>p.id===assignment?.positionId);
  const reimportKey=deletedImportFingerprint(source),reimportProof=cashReimports.get(reimportKey);
  if(reimportProof&&(!position||doc.type!=='account'||!cashKinds[row.kind]||row.values.amountCurrency!=='EUR'||
   flatexCashReimportProof(draft,source,position)!==reimportProof)){
   hold(item,'Quellbeleg oder Kontozuordnung widerspricht dem zurückgenommenen Import.');
   continue;
  }
  if(row.kind==='cash-deposit'&&position&&row.values.amountCurrency==='EUR'&&row.numbers.amount){
   const choices=model.bookings.filter(b=>b.type==='deposit'&&b.positionId===position.id&&b.transferMatch&&!b.importSource&&
    units(b.quantityExact)===units(row.numbers.amount)&&Math.abs(Date.parse(b.date)-Date.parse(row.dates.bookingDate))<=7*86400000);
   if(choices.length){
    if(reimportProof){
     hold(item,'Der zurückgenommene Beleg überschneidet sich mit einem bestehenden SEPA-Abgleich.');
     continue;
    }
    const bankKey='bank:'+source.sourceId+':'+source.externalId,choice=transferChoices[bankKey];
    const target=choices.find(b=>b.id===choice);
    if(target&&!claimed.has(target.id)){creditLinks.set(key,target.id);claimed.add(target.id);}
    else if(choice!=='separate'){
     hold(item,'Passende eigene Umbuchung: Gutschrift zuordnen oder getrennt buchen.');
     Object.assign(findings.at(-1),{bankKey,bankOptions:choices.map(b=>({id:b.id,date:b.date,quantity:b.quantityExact,
      from:model.bookings.find(x=>x.id===b.transferMatch.outgoingId)?.positionName||'Eigenes Konto'}))});
     continue;
    }
   }
  }
  const optional=corporateKinds.has(row.kind)||row.kind==='fusion-cancellation'?/^(?:rate|priceCurrency|amount|amountCurrency|fxRate): .*unbekannt/:null;
  const blocking=source.reasons.filter(reason=>!reason.startsWith('Mehrere Vorkommen derselben Quelle')&&
   !reason.startsWith('Identische Bankreferenz-Zeilen')&&!optional?.test(reason));
  if(!source.sourceId||!source.externalId||blocking.length||!position)
   hold(item,'Flatex-Konto oder Quellbeleg ist offen. '+blocking.join(' '));
 }
 let duplicates=0;
 for(const {source,doc,row,key,group} of items){
  if(held.has(group)||covered.has(key))continue;
  const {sourceIndex,line}=source;
  if(seen.has(key)||known.has(key)){duplicates++;continue;}
  seen.add(key);
  if(isNeutral(doc,row)){
   if(!source.sourceId||row.numbers.nominal===null)throw Error('Steuerliche Lot-Umbuchung benötigt Mengen und Depotkennung.');
   const group=JSON.stringify([source.sourceId,isFlatexDistributionLot(row)?'distribution-lots':row.kind,row.values.isin,row.dates.bookingDate]);
   const lot=neutral.get(group)??{source,row,total:0n,legs:[]};
   lot.legs.push({source,doc,row});
   lot.total+=units(row.numbers.nominal);
   neutral.set(group,lot);continue;
  }
  const assignment=assigned.get(JSON.stringify([sourceIndex,line]));
  const position=draft.positions.find(p=>p.id===assignment?.positionId);
  const evidence={version:1,payloadDigest:source.payloadDigest};
  active.push({doc,row,group,key,source:{...source,identity:{sourceEvidence:evidence}},position});
 }
 const {open:gaps,pending:confirmations}=reviewRebookings(model,draft,[...neutral.values()],active,offer,statement,findings);
 if(gaps.length){
  const reason='Steuerliche Depotumbuchung ist ohne mengenneutralen Gegenbeleg offen.';
  if(!partial)throw Error(reason);
  const dependencies=mixedActionHolds(current,gaps);
  for(const gap of gaps)findings.push({fileIndex:gap.source.sourceIndex,line:gap.source.line,
   reason:reason+' '+gap.row.values.isin+' · '+gap.row.dates.bookingDate+' · Gegenbuchung im Depotauszug prüfen.'});
  for(const item of active)if(dependencies.has(item.group))
   hold(item,'Flatex · Stückbestand nach offener Depotumbuchung ungeklärt. Zuerst die Gegenbuchung prüfen.');
 }
 const balancedLots=[...neutral.values()].filter(lot=>!lot.total).length;
 const affected=new Set();
 const consumed=new Set();
 const forcedBuys=new Set();
 const order=(a,b)=>(a.row.dates.bookingDate??'').localeCompare(b.row.dates.bookingDate??'')||
  Number(corporateKinds.has(a.row.kind))-Number(corporateKinds.has(b.row.kind))||
  Number(b.row.kind==='cash-deposit')-Number(a.row.kind==='cash-deposit')||
  Number(forcedBuys.has(b))-Number(forcedBuys.has(a))||
  (a.source.externalId??'').localeCompare(b.source.externalId??'');
 active.sort(order);
 if(partial)mergerCorrections(active,current,hold);
 function corporatePair(item,consumed,balance){
   const {row,position}=item;
   if(item.correction){
    const action=item.correction;
    if(action.items.some(t=>held.has(t.group))||balance(action.out.position)!==action.qOut)
     throw Error('Storno und Fusion benötigen den vollständigen Ausgangsbestand.');
    return action;
   }
   const before=balance(position),nominal=units(row.numbers.nominal??'');
   const split=row.kind==='split',migration=nativeFlatexIsinChange(row);
   if(migration&&before>0n&&(nominal===0n||nominal===before)&&
    !draft.positions.some(p=>p.accountId===position.accountId&&p.isin===migration.newIsin)){
    return {migration};
   }
   if(split){
    const tranches=active.filter(x=>x.group===item.group&&x.position.id===position.id);
    if(tranches.length>2){
     const label=t=>canonicalFlatexDetails(t.row.values.details).replace(/\s+/g,' ').trim().toUpperCase();
     const ratio=ratioOf(row);
     const invalid=()=>{throw Error('Split-Tranchen, Verhältnis und vollständigen Ausgangsbestand prüfen.');};
     if(!ratio||!Number(ratio[1])||!Number(ratio[2])||tranches.length>16||
       tranches.some(x=>x.doc.dialect||!['Stk.','Stk','Stück'].includes(x.row.values.unit)||
        !units(x.row.numbers.nominal??'0')||x.row.dates.valueDate!==row.dates.valueDate||
        label(x)!==label(item)||x.row.values.isin!==position.isin||flatexMixedActionReason(x.row)))invalid();
     const outs=tranches.filter(x=>units(x.row.numbers.nominal)<0n);
     const ins=tranches.filter(x=>units(x.row.numbers.nominal)>0n);
     const scaled=(rows,k)=>rows.map(x=>abs(units(x.row.numbers.nominal))*BigInt(k)).sort().join(',');
     const total=rows=>rows.reduce((n,x)=>n+abs(units(x.row.numbers.nominal)),0n);
     const qOut=total(outs),qIn=total(ins);
     if(qOut!==before||qOut===qIn||scaled(outs,ratio[2])!==scaled(ins,ratio[1]))invalid();
     const items=[...outs,...ins];
     const evidence=items.slice(1).map(({source})=>[source.sourceId,source.externalId,source.payloadDigest]);
     if(JSON.stringify(evidence).length>3700)invalid();
     return {split,out:outs[0],incoming:ins[0],items,qOut,qIn};
    }
   }
   const other=active.filter(x=>!held.has(x.group)&&x!==item&&!consumed.has(x)&&x.position.accountId===position.accountId&&
    x.row.dates.bookingDate===row.dates.bookingDate&&x.row.kind===row.kind&&
    (x.row.values.isin===row.values.isin)===split&&units(x.row.numbers.nominal??'')*nominal<0n);
   if(other.length!==1)throw Error('Kapitalmaßnahme benötigt eindeutige Aus- und Einbuchung.');
   const [counter]=other,[out,incoming]=nominal<0n?[item,counter]:[counter,item];
   const qOut=-units(out.row.numbers.nominal),qIn=units(incoming.row.numbers.nominal);
   const ratioOut=ratioOf(out.row),ratioIn=ratioOf(incoming.row);
   const ratios=[ratioOut,ratioIn].filter(Boolean).map(r=>[BigInt(r[1]),BigInt(r[2])]);
   if(!ratios.length||ratios.some(([a,b])=>!(a&&b&&(qOut*b===qIn*a||qOut*a===qIn*b)||
    !split&&a===1n&&b===0n&&qOut===qIn))||balance(out.position)!==qOut)
    throw Error('Verhältnis und belegter Ausgangsbestand der Kapitalmaßnahme widersprechen sich.');
   return {split,out,incoming,counter,qOut,qIn};
 }

 const inventoryGaps=new Map(),shortSales=new Set();

 if(partial){
  const creditReason='Flatex-Gutschrift mit Kaufreferenz: Herkunft und Gegenbuchung sind offen.';
  const pendingReason='Flatex · Abrechnung und Herkunft der Geldbewegung offen. Kontoauszug und Gegenkonto prüfen.';
  const orders=new Map(),pending=new Map(),prior=new Set(),claims=new Map();
  for(const b of model.bookings){
   const source=b.importSource;
   if(!nativeBankSourceKey(source))continue;
   const payload=JSON.parse(source.sourcePayload);
   if(!payload?.order)continue;
   const group='order:'+payload.order.reference;
   prior.add(group);
   if(!payload.pendingSettlement)continue;
   pending.set(group,{booking:b,legs:payload.pendingSettlement});
   for(const leg of payload.pendingSettlement)claims.set(nativeBankSourceKey(leg),{group,leg});
  }
  for(const item of active){
   const claim=claims.get(item.key);
   if(claim&&(claim.group!==item.group||claim.leg.payloadDigest!==item.source.payloadDigest))
    hold(item,'Flatex · Vorgemerkter Abrechnungsbeleg widerspricht der früheren Ausführung.');
   if(!item.row.order)continue;
   const group=orders.get(item.group)??[];
   group.push(item);orders.set(item.group,group);
  }
  const proofs=new Map(),reservedByKey=new Map(),supplements=[];
  for(const item of reservations){
   if(!reservedByKey.has(item.key))reservedByKey.set(item.key,[]);
   reservedByKey.get(item.key).push(item);
  }
  function defer(item,reason){
   item.group='cash:'+item.group;
   for(const r of reservedByKey.get(item.key)??[])r.group=item.group;
   hold(item,reason);
  }
  function deferSettlement(proof,reason){
   const {trade,bank,credit}=proof;
   trade.pendingSettlement=[bank,credit].filter(Boolean).map(settlementEvidence);
   defer(bank,reason);
   if(credit)defer(credit,creditReason);
  }
  const proposed=new Set(identity.proposed.positions.map(p=>p.id));
  for(const [group,members] of orders){
   if(held.has(group))continue;
   const saved=pending.get(group);
   if(saved){
    const [bank]=saved.legs;
    for(const item of members){
     if(item.doc.type!=='account'){hold(item,'Flatex · Ausführung bereits vorhanden. Weitere Depotbelege prüfen.');continue;}
     const position=model.positions.find(p=>p.id===saved.booking.positionId);
     if(item.key!==nativeBankSourceKey(bank)||item.source.payloadDigest!==bank.payloadDigest||
        item.position.providerId!==position?.providerId||!sourceUnmodified(model,saved.booking)||
        saved.booking.reconciliationStatus!=='unresolved-clearing'||item.row.dates.bookingDate<latest.get(item.position.id))defer(item,pendingReason);
     else supplements.push(item);
    }
    continue;
   }
   if(prior.has(group))continue;
   const proof=executionEvidence(members,members.some(i=>i.doc.type==='depot'&&proposed.has(i.position.id)),Boolean(statement));
   if(!proof)continue;
   proofs.set(proof.bank.key,proof);
   if(proof.credit)deferSettlement(proof,pendingReason);
  }
  const credits=active.filter(item=>item.row.kind==='order-credit-review'&&!item.group.startsWith('cash:'));
  for(const item of credits)hold(item,creditReason);
  if(active.some(item=>item.row.kind==='cancellation'))
   throw Error(credits.length?creditReason:'Flatex-Quellereignis benötigt einen gesonderten Abgleich.');
  for(const item of active){
   const {row,doc,position}=item;
   if(held.has(item.group))continue;
   if(row.dates.bookingDate<latest.get(position.id)&&!creditLinks.has(item.key)&&
    !cashReimports.has(deletedImportFingerprint(item.source))){
    const reason='Flatex · Rückdatierte Bewegung. Reihenfolge mit vorhandenen Buchungen abgleichen.';
    if(proofs.has(item.key))deferSettlement(proofs.get(item.key),reason);
    else hold(item,reason);
    continue;
   }
   if(tradeKinds.has(row.kind)){
    if(position.inventoryOpen&&row.kind==='order-sell'){
     hold(item,'Flatex · Offene Depotmenge zuerst mit einem Stichtagsauszug klären.');
     continue;
    }
    try{orderFacts(row,doc.type,position);}
    catch(error){hold(item,error.message);continue;}
    if(doc.type==='account'&&row.kind==='order-buy'&&credits.some(c=>c.position.id===position.id&&
     (c.row.order.isin===row.order.isin||units(c.row.numbers.amount)===-units(row.numbers.amount))&&
     Math.abs(Date.parse(c.row.dates.bookingDate)-Date.parse(row.dates.bookingDate))<=7*86400000))
     hold(item,creditReason);
   }else if(doc.type==='account'){
    const type=cashKinds[row.kind],amount=row.numbers.amount==null?null:units(row.numbers.amount);
    if(!type||row.values.amountCurrency!=='EUR'||!amount||(['tax','fee','withdraw'].includes(type)!==(amount<0n)))
     hold(item,row.kind==='accumulation'?'Flatex · Kontobewegung zur Thesaurierung. Abrechnung und Abzüge prüfen.':
      'Flatex · Kontobewegung ungeklärt. Betrag und Buchungsart mit dem Kontoauszug abgleichen.');
   }else if(!corporateKinds.has(row.kind)&&!item.correction)
    hold(item,'Flatex · Depotvorgang ungeklärt. Originalabrechnung und Gegenbuchung prüfen.');
  }
  // Repeating an unresolved pair must never release a debit using an
  // unrelated closing balance. Require a fresh, verified prior deposit.
  for(const item of supplements)if(!held.has(item.group)&&!active.some(x=>x.row.kind==='cash-deposit'&&
    x.position.id===item.position.id&&x.row.dates.bookingDate<=item.row.dates.bookingDate&&
    !held.has(x.group)&&!creditLinks.has(x.key)))defer(item,pendingReason);
  if(credits.length&&findings.every(f=>f.reason===creditReason)&&active.every(item=>held.has(item.group)))throw Error(creditReason);
  // Same-day bank references carry no intraday sequence. Reserve all debits
  // together, including pending settlements, without spending pending credits.
  const days=new Map();
  const reserved=new Set();
  for(const item of reservations.sort(order)){
   const {position,row}=item;
   if(!position||creditLinks.has(item.key))continue;
   const fingerprint=JSON.stringify([item.key,item.source.payloadDigest]);
   if(reserved.has(fingerprint))continue;
   reserved.add(fingerprint);
   const key=JSON.stringify([position.id,row.dates.bookingDate]);
   if(!days.has(key))days.set(key,[]);
   days.get(key).push(item);
  }
  const executions=new Map();
  for(const item of active){
   if(item.doc.type!=='depot'||!tradeKinds.has(item.row.kind))continue;
   const key=JSON.stringify([item.row.dates.bookingDate,item.position.id]);
   if(!executions.has(key))executions.set(key,[]);
   executions.get(key).push(item);
  }

  let changed;
  do{
   changed=false;
   const balances=new Map(),blockedCash=new Set();
   for(const rows of days.values()){
    const {position}=rows[0];
    let balance=balances.get(position.id)??units(position.quantityExact);
    let credits=0n;
    for(const {row,group} of rows){
     if(!row.dates.bookingDate||row.numbers.amount==null||row.values.amountCurrency!=='EUR'){
      blockedCash.add(position.id);continue;
     }
     const amount=units(row.numbers.amount);
     if(amount<0n)balance+=amount;
     else if(!held.has(group)){
      if(row.kind==='cash-deposit')balance+=amount;
      else credits+=amount;
     }
    }
    balances.set(position.id,balance+credits);
    if(balance>=0n&&!blockedCash.has(position.id))continue;
    for(const item of rows){
     if(held.has(item.group)||units(item.row.numbers.amount??'0')>=0n)continue;
     const reason=blockedCash.has(position.id)?'Flatex · Frühere Kontobewegung offen. Zuerst den Saldo prüfen.':
      'Flatex · Abgang übersteigt den belegten Kontostand. Frühere Kontoauszüge ergänzen.';
     if(proofs.has(item.key))deferSettlement(proofs.get(item.key),reason);
     else hold(item,reason);
     changed=true;
    }
   }
   // Test both sides against the same native quantity history before
   // writing either leg. A failed conversion also blocks its destination.
   // A date proves no intraday lot order. Use the total for quantity
   // safety, leaving cost and realized P&L to the unsequenced FIFO guard.
   const inventory=new Map(),paired=new Set(),processed=new Set();
   const balance=p=>inventory.get(p.id)??units(p.quantityExact);
   for(const item of active){
    const {doc,row,group,position}=item;
    if(doc.type!=='depot'||held.has(group)||paired.has(item))continue;
    if(tradeKinds.has(row.kind)){
     const key=JSON.stringify([row.dates.bookingDate,position.id]);
     if(processed.has(key))continue;
     processed.add(key);
     const trades=executions.get(key).filter(t=>!held.has(t.group));
     const buys=trades.filter(t=>t.row.kind==='order-buy'),sales=trades.filter(t=>t.row.kind==='order-sell');
     const afterSales=sales.reduce((sum,t)=>sum+units(t.row.numbers.nominal),balance(position));
     const after=buys.reduce((sum,t)=>sum+units(t.row.numbers.nominal),afterSales);
     if((position.inventoryOpen||inventoryGaps.get(position.id)<=row.dates.bookingDate)&&sales.length){
      for(const sale of sales){
       shortSales.add(sale.group);
       hold(sale,'Flatex · Vorherige Verkäufe ohne belegte Eröffnung. Depotstand prüfen.');
      }
      changed=true;
      continue;
     }
     if(afterSales<0n){
      if(after>=0n)for(const buy of buys)forcedBuys.add(buy);
      else{
       // An unbacked disposal cannot consume a later lot. Preserve
       // independent acquisitions, but never present the subtotal as a balance.
       inventoryGaps.set(position.id,row.dates.bookingDate);
       for(const t of sales){
        shortSales.add(t.group);
        hold(t,'Flatex · '+position.isin+' · Verkauf übersteigt den belegten Bestand. Depotauszug zum Start ergänzen.');
       }
       changed=true;continue;
      }
     }
     inventory.set(position.id,after);
    }else if(corporateKinds.has(row.kind)){
     if(inventoryGaps.get(position.id)<=row.dates.bookingDate){
      hold(item,'Flatex · Vor Kapitalmaßnahme fehlt der belegte Depotstand.');
      changed=true;continue;
     }
     try{
      const pair=corporatePair(item,paired,balance);
      if(pair.migration)continue;
      const {counter,out,incoming,qIn}=pair;
      for(const leg of pair.items??[counter])paired.add(leg);
      inventory.set(out.position.id,0n);
      inventory.set(incoming.position.id,balance(incoming.position)+qIn);
     }catch(error){
      hold(item,'Flatex · '+error.message+' Depotabrechnung prüfen.');
      changed=true;
     }
    }
   }
   for(const item of active)if(item.correction&&held.has(item.group)){
    for(const t of item.correction.items)if(!held.has(t.group)){
     hold(t,'Flatex · Zusammengehörige Fusion und Storno prüfen.');changed=true;
    }
   }
   const blockedAssets=current.filter(item=>item.doc.type==='depot'&&!shortSales.has(item.group)&&held.has(item.group)&&boundaries.get(item.group)!=='opening-included'&&!isNeutral(item.doc,item.row));
   if(blockedAssets.length){
    const dependent=mixedActionHolds(current,blockedAssets);
    for(const item of active)if(!held.has(item.group)&&dependent.has(item.group)){
     hold(item,'Flatex · Früherer Depotvorgang offen. Zuerst Bestand und Abrechnung prüfen.');
     changed=true;
    }
   }
  }while(changed);
  if(forcedBuys.size)active.sort(order);
 }
 for(const item of active){
  if(consumed.has(item)||held.has(item.group))continue;
  const {doc,row,position}=item;
  const targetId=creditLinks.get(item.key);
  if(targetId){
   const previous=draft.bookings.find(b=>b.id===targetId).transferMatch;
   undoTransferMatch(draft,previous.id);
   const target=draft.bookings.find(b=>b.id===targetId);
   const journal=draft.journalEntries.find(e=>e.id===target.journalEntryId);
   const {sourceId,externalId,identity}=item.source;
   journal.evidenceIds=[...new Set([...(journal.evidenceIds||[]),digest([sourceId,position.accountId,externalId])])];
   target.importSource={version:1,sourceId,externalId,accountId:position.accountId,fileId:externalId,occurrence:1,
    ownership:'imported',sourcePayload:JSON.stringify(identity),ownedSnapshot:bookingOwnership(draft,target)};
   const proof=previewTransferMatch(draft,previous.outgoingId,previous.incomingIds);
   confirmTransferMatch(draft,{...proof,reference:previous.reference,confirmed:true});
   bankEvidenceUpdates++;continue;
  }
  affected.add(position.id);
  if(row.kind==='order-credit-review')throw Error('Flatex-Gutschrift mit Kaufreferenz: Herkunft und Gegenbuchung sind offen.');
  if(tradeKinds.has(row.kind)){
   const facts=orderFacts(row,doc.type,position);
   if(doc.type==='depot'){
    const {booking}=storeBooking(draft,[item],position,facts.type,{quantity:facts.quantity,unitPrice:facts.rate,
     tradeAmountEURExact:facts.gross},{order:facts,pendingSettlement:item.pendingSettlement,confirmedRebooking:item.confirmedRebooking});
    booking.feeEUR=null;booking.taxEUR=null;booking.costsVerified=false;
    booking.importSource.ownedSnapshot=bookingOwnership(draft,booking);
   }else{
    const type=facts.type==='buy'?'withdraw':'deposit';
    const {booking,journal}=storeBooking(draft,[item],position,type,{quantity:exact(abs(units(facts.cash)))},{order:facts});
    booking.external=false;booking.reconciliationStatus=journal.status='unresolved-clearing';
    journal.postings[1].role='clearing';
    draft.externalCashFlows=draft.externalCashFlows.filter(flow=>flow.id!==booking.id);
    booking.importSource.ownedSnapshot=bookingOwnership(draft,booking);
   }
  }else if(cashKinds[row.kind]&&doc.type==='account'&&row.values.amountCurrency==='EUR'){
   const type=cashKinds[row.kind],amount=units(row.numbers.amount??'');
   if(!amount||(['tax','fee','withdraw'].includes(type)!==(amount<0n)))throw Error('Flatex-Betrag widerspricht der Kontobuchung.');
   const key=deletedImportFingerprint(item.source);
   storeBooking(draft,[item],position,type,{quantity:exact(abs(amount))},{},{verifiedCashReimport:cashReimports.has(key)});
   cashReimports.delete(key);
  }else if(corporateKinds.has(row.kind)){
   const {migration,split,out,incoming,counter,qOut,qIn,items:legs}=corporatePair(item,consumed,p=>units(p.quantityExact));
   if(migration){
    storeBooking(draft,[item],position,'isin_change',{quantity:'0',newIsin:migration.newIsin});
    continue;
   }
   if(item.correction){
    findings.push({fileIndex:item.source.sourceIndex,line:item.source.line,ignored:true,
     reason:'Flatex · '+item.correction.pairs.length+' Fusionstranchen mit je vollständigem Storno und identischer Neueinbuchung. Jede Tranche wirkt nur einmal.'});
    for(const pair of item.correction.pairs){
     const quantity=exact(-units(pair[0].row.numbers.nominal));
     storeBooking(draft,pair,out.position,'merger',{quantity,targetQuantity:quantity,targetPositionId:incoming.position.id});
    }
   }else if(split)storeBooking(draft,legs??[out,incoming],out.position,'split',{quantity:'1',ratioNumerator:exact(qIn),ratioDenominator:exact(qOut)});
   else storeBooking(draft,[out,incoming],out.position,'merger',{quantity:exact(qOut),targetQuantity:exact(qIn),
    targetPositionId:incoming.position.id});
   for(const leg of legs??[counter])consumed.add(leg);
   affected.add(out.position.id);affected.add(incoming.position.id);
  }else throw Error('Flatex-Quellereignis benötigt einen gesonderten Abgleich.');
 }
 for(const {mark,sale} of confirmations){
  if(mark.quantityExact!=='0'||held.has(sale.group)||!draft.bookings.some(b=>b.type==='sell'&&b.positionId===mark.id&&
    b.importSource?.externalId===sale.source.externalId))invalidRebooking();
 }
 const evidenceUpdates=opened.size+bankEvidenceUpdates+reconcileOrders(draft);
 // Only fresh, uncovered cash legs actually held by the planner. Deposits
 // already represented by external evidence and opening overlaps are excluded.
 const cashGaps=new Map();
 for(const {position,group,row,key} of reservations){
  if(!position||!held.has(group)||creditLinks.has(key)||position.kind!=='cash'||position.currency!=='EUR'||
    position.managementSource!=='transactions'||row.numbers.amount!=null&&units(row.numbers.amount)===0n)continue;
  const gap=cashGaps.get(position.id)??{};
  markCashGap(gap,row.dates.bookingDate||'unknown');cashGaps.set(position.id,gap);
 }
 // Reconcile with the original source set, including rows held before
 // assignment. Trade units and their cash review are distinct operations.
 const savedOwners=nativeFlatexSourceOwners(draft),groups=new Map();
 const activeByKey=new Map(active.map(item=>[item.key,item]));
 for(const item of items){
  const {row,doc,key}=item;
  const order=doc.type==='depot'&&tradeKinds.has(row.kind);
  const group=activeByKey.get(key)?.group??item.group;
  const neutralLot=isNeutral(doc,row);
  const groupKey=neutralLot?JSON.stringify([item.source.sourceId,row.values.isin,row.dates.bookingDate,row.kind]):
   order?key:savedOwners.get(key)?.[0]?.booking.type==='merger'?
    JSON.stringify([doc.type,'merger',savedOwners.get(key)[0].booking.id]):JSON.stringify([doc.type,group]);
  const status=item.included?'covered':boundaries.get(group)==='opening-included'?'info':held.has(group)?'open':
   known.has(key)?'existing':savedOwners.has(key)?'ready':neutralLot?(
    gaps.some(lot=>lot.source.sourceId===item.source.sourceId&&lot.row.values.isin===row.values.isin&&
      lot.row.dates.bookingDate===row.dates.bookingDate&&lot.row.kind===row.kind)?'open':'info'):null;
  if(!status)throw new CSVPlanError('Flatex · Quellvorgang fehlt im Buchungsplan.');
  const prior=groups.get(groupKey);
  if(!prior||status==='open'||status==='ready'&&prior.status!=='open')
   groups.set(groupKey,{provider:'Flatex AT',status,order});
 }
 // A held corporate leg or a non-neutral lot movement is not a zero
 // quantity. Never present the partial replay as a confirmed holding.
 for(const t of current){
  if(t.doc.type!=='depot'||(!held.has(t.group)&&!gaps.some(g=>g.source===t.source)))continue;
  const id=assigned.get(JSON.stringify([t.source.sourceIndex,t.source.line]))?.positionId;
  if(id&&identity.proposed.positions.some(p=>p.id===id)&&(opened.has(id)||draft.journalEntries.some(j=>j.postings.some(post=>post.positionId===id))))
   inventoryGaps.set(id,t.row.dates.bookingDate);
 }
 const review={sourceGroups:[...groups.values()],statementOffer:offer,inventoryGaps:[...inventoryGaps.keys()].map(id=>draft.positions.find(p=>p.id===id).isin)};
 if(cashGaps.size)review.cashReview=[...cashGaps].map(([id,gap])=>[id,gap.cashOpenFrom]);
 if(!opened.size&&!active.some(item=>!held.has(item.group))&&!evidenceUpdates)return {draft:model,...review,duplicates,evidenceUpdates,findings,excluded:balancedLots?['Stückneutrale Depotumbuchung.']:[]};
 const used=new Set(draft.journalEntries.flatMap(j=>j.postings.map(p=>p.positionId)));
 const proposed=new Set(identity.proposed.positions.map(p=>p.id));
 draft.positions=draft.positions.filter(p=>!proposed.has(p.id)||opened.has(p.id)||used.has(p.id));
 draft.openingPositions=draft.openingPositions.filter(o=>!proposed.has(o.positionId)||opened.has(o.positionId)||used.has(o.positionId));
 const accounts=new Set(draft.positions.map(p=>p.accountId));
 const retained=new Set(model.accounts.map(a=>a.id));
 draft.accounts=draft.accounts.filter(a=>retained.has(a.id)||accounts.has(a.id));
 const owners=new Set([...model.providers.map(p=>p.id),...draft.accounts.map(a=>a.providerId)]);
 draft.providers=draft.providers.filter(p=>owners.has(p.id));
 if(draft.csvSourceState||identity.sourceState.bindings.length){
  draft.csvSourceState={...model.csvSourceState,version:1,links:model.csvSourceState?.links??[],
   bindings:identity.sourceState.bindings.filter(b=>accounts.has(b.accountId)&&(!b.positionId||draft.positions.some(p=>p.id===b.positionId)))};
  if(cashReimports.size)draft.csvSourceState.cashReimports=[...cashReimports];
  else delete draft.csvSourceState.cashReimports;
  draft.version=6;
 }
 applyJournalCostReplay(draft,[...affected]);
 for(const p of draft.positions)if(inventoryGaps.has(p.id)&&proposed.has(p.id))p.inventoryOpen=true;
 for(const p of draft.positions)if(cashGaps.has(p.id))markCashGap(p,cashGaps.get(p.id).cashOpenFrom);
 return {draft,...review,duplicates,evidenceUpdates,findings,excluded:balancedLots?['Stückneutrale Depotumbuchung.']:[]};
}
