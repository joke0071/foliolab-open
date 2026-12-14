import {linkedObjectBookings} from './position-bookings.js';
import {exact,units} from './decimal.js';
import {FX_UNKNOWN} from './fx-state.js';
import {sameSonicCheckpoint,sameSonicRange,connectsSonicPayments} from './sonic-principal-range.js';
import {principalPurchaseQuantity,matchesPrincipalFunding,sonicReturnLots,directPurchaseHistory,executeTransaction,replayJournalQuantities,SONIC_PRINCIPAL} from './transactions.js';
import {verifySonicPrincipalFunding} from './sonic-withdrawal-history.js';

function requireProof(value,message) {
  if (!value) throw Error(message);
}

export function previewSonicPrincipal(model,selected,packet,result) {
  requireProof(selected?.wallet?.enabled,'Wallet-Zuordnung fehlt.');
  const {locator,withdrawalTxid,payment,date} = result;
  requireProof(result.status==='matched' && payment && withdrawalTxid,'Bestätigte Auszahlung fehlt.');
  const id = 'sonic-sfc:' + withdrawalTxid;
  requireProof(payment.penaltyBaseUnits==='0'&&payment.redelegatedBaseUnits==='0',
    'Abzug oder Wiederdelegation erfordert eine eigene Zuordnung.');
  const paid = BigInt(payment.paidBaseUnits);
  const funding = verifySonicPrincipalFunding(packet.evidence,packet.principal?.funding,paid);
  requireProof(new Set([locator.birth.txid,withdrawalTxid,funding.txid]).size===3,
    'Delegation, Antrag und Auszahlung benötigen getrennte Transaktionsreferenzen.');
  const watch = model.positions.filter(position=>position.accountId===selected.accountId&&
    position.wallet?.enabled&&position.wallet.address.toLowerCase()===locator.owner);
  const liquidWatch = watch.filter(({wallet})=>wallet.chain==='evm'&&Number(wallet.chainId)===146);
  const stakeWatch = watch.filter(({wallet})=>wallet.chain==='sonic-stake'&&wallet.contract===locator.validatorId);
  const representative = links=>links.length===1&&links[0].kind==='crypto'&&links[0].coinId==='sonic-3'&&
    links[0].wallet.decimals===18&&links[0].valuationMode==='excluded'&&
    model.positions.find(position=>position.id===links[0].representedByPositionId&&position.accountId===selected.accountId&&
      position.kind==='crypto'&&position.coinId==='sonic-3'&&position.currency==='EUR'&&!position.wallet?.enabled&&
      position.valuationMode==='included'&&!position.representedByPositionId);
  const from = representative(stakeWatch), to = representative(liquidWatch);
  requireProof(from&&to&&from.id!==to.id,'Freie und delegierte Wallet benötigen getrennte, bereits verknüpfte Journalpositionen.');
  const evidenceIds = [withdrawalTxid,locator.birth.txid,funding.txid].map(hash=>hash.slice(2));
  const ref = model.bookings.filter(b=>b.notes===funding.txid);
  const original = ref[0], entry = model.journalEntries.find(e=>e.id===original?.journalEntryId);
  const fundingMatches = ref.length===1&&matchesPrincipalFunding(original,selected.accountId)&&
    original.positionId===to.id&&original.targetPositionId===from.id&&original.date===funding.date&&
    units(original.quantityExact)===funding.total;
  const existing = model.journalEntries.find(entry=>entry.id===id);
  const saved=existing?.sonicPrincipal?.chain,link=funding.chain;
  if(packet.principal.range!==undefined)link.range=packet.principal.range;
  const history=model.journalEntries.filter(e=>e.source===SONIC_PRINCIPAL&&e.sonicPrincipal.fundingId===original?.id)
    .sort((a,b)=>a.sequence-b.sequence);
  const confirmed=new Set(history);
  const claimed=new Set(evidenceIds);
  for(const e of history){
    for(const hash of e.evidenceIds)claimed.add(hash);
    for(const block of e.sonicPrincipal.chain?.range?.blocks??[]){
      for(const tx of block.transactions){
        requireProof(!evidenceIds.includes(tx.slice(2)),'Beleg gehört bereits zum geprüften Zwischenbereich.');
        claimed.add(tx.slice(2));
      }
    }
  }
  if(history[0]?.sonicPrincipal.chain)requireProof(
    sameSonicCheckpoint(history[0].sonicPrincipal.chain.start,funding.fundedAt),
    'Beleg der ursprünglichen Delegation widerspricht der ersten Auszahlung.');
  const last=history.at(-1),previous=last?.sonicPrincipal.chain;
  if(existing?.source===SONIC_PRINCIPAL &&
     sameSonicRange(saved?.range,link.range)&&
     (!saved || (saved.owner===link.owner&&saved.validatorId===link.validatorId&&saved.requestId===link.requestId&&
       saved.funded===link.funded&&sameSonicCheckpoint(saved.start,link.start)&&sameSonicCheckpoint(saved.end,link.end))) && existing.date===date &&
     fundingMatches && existing.sonicPrincipal.fundingId===original.id &&
     evidenceIds.every((hash,i)=>existing.evidenceIds[i]===hash) &&
     existing.postings[0].positionId===from.id && existing.postings[1].positionId===to.id &&
     existing.postings[1].quantityDeltaExact===exact(paid) &&
     model.bookings.some(b=>b.id===id&&b.journalEntryId===id)) return {status:'already'};
  requireProof(!existing && !model.journalEntries.some(entry=>entry.source===SONIC_PRINCIPAL&&
    entry.evidenceIds.some((hash,i)=>evidenceIds.includes(hash)&&!(i===2&&hash===evidenceIds[2]&&confirmed.has(entry)))) &&
    !model.bookings.some(b=>b.id===id||b.notes===withdrawalTxid||b.notes===locator.birth.txid),
    'Mindestens ein Beleg ist bereits anders zugeordnet. Bitte bestehende Buchungen prüfen.');
  requireProof(last ? previous&&previous.owner===link.owner&&previous.validatorId===link.validatorId&&
    previous.funded===link.funded&&
    history.every(e=>e.sonicPrincipal.chain?.requestId!==link.requestId) : funding.total===funding.available,
    'Belegkette zur vorherigen Auszahlung fehlt oder Antrag bereits verwendet.');
  requireProof(last ? connectsSonicPayments(previous.end,link,claimed) : link.range===undefined,
    'Blocklücke zur letzten Auszahlung. Vollständige unabhängige Block-, Receipt- und Saldenbelege fehlen oder widersprechen sich.');
  requireProof(units(from.quantityExact)===funding.available&&units(to.quantityExact)===funding.liquidBefore,
    'Die Journalpositionen stimmen nicht mit dem belegten Ausgangsbestand überein.');
  const stakeEntries = model.journalEntries.filter(e=>e.postings.some(p=>p.positionId===from.id));
  requireProof(fundingMatches&&stakeEntries.length===1+history.length&&stakeEntries.every(e=>e===entry||confirmed.has(e)),
    'Die ursprüngliche Delegation benötigt genau einen zugehörigen Journaltransfer mit Transaktionshash als Notiz.');
  const opening = model.openingPositions.find(o=>o.positionId===from.id);
  requireProof(opening?.quantityExact==='0'&&
    !model.journalEntries.some(e=>e.date>=date&&e!==entry&&!confirmed.has(e)&&e.postings.some(p=>p.positionId===to.id))&&
    (funding.date<date||entry.sequence>0),'Die Buchungsreihenfolge ist nicht eindeutig.');

  let taken;
  const before = replayJournalQuantities(model,{includeCosts:true,onLotUse:(e,lots)=>{if(e===entry)taken=lots;}});
  const held = before.costs?.get(from.id)?.lots;
  requireProof(before.ok && taken?.length && held?.length &&
    held.reduce((sum,lot)=>sum+units(lot.quantityExact),0n)===funding.available&&
    taken.reduce((sum,lot)=>sum+lot.quantity,0n)===funding.total,
    'Vollständige ursprüngliche Kauf-Lots müssen den gesamten Principal belegen.');
  let residual;
  const lots = taken.map(lot=>{
    const buy = model.bookings.find(b=>b.id===lot.origin);
    if(buy&&buy.quantityExact!==exact(lot.quantity)){
      const free=before.costs.get(to.id)?.lots;
      residual=free?.[0];
      requireProof(!last&&paid===funding.total&&BigInt(link.start.free)===funding.liquidBefore&&
        lot===taken.at(-1)&&residual?.origin===lot.origin&&residual.date===lot.date&&
        residual.costBasisExact!=null&&free.filter(l=>l.origin===lot.origin).length===1,
        'Ein geteiltes Kauf-Lot benötigt die vollständige Rückzahlung und einen eindeutigen freien Rest.');
    }
    requireProof(lot.cost!==null && buy?.type==='buy' && buy.positionId===to.id && buy.date===lot.date &&
      buy.date<funding.date && buy.quantityExact===principalPurchaseQuantity({origin:lot.origin,quantityExact:exact(lot.quantity)},residual),
      'Kauf und delegierter Bestand müssen Menge, Datum und Kostenbasis jedes vollständigen Lots belegen.');
    return {origin:lot.origin,date:lot.date,quantityExact:exact(lot.quantity),costBasisExact:exact(lot.cost)};
  });
  requireProof(new Set(lots.map(l=>l.origin)).size===lots.length&&lots.every((l,i)=>!i||lots[i-1].date<l.date),
    'Kauf-Lots benötigen unterschiedliche Kaufbelege und Kauftage.');
  if (residual || lots.length>1 || paid<funding.total) requireProof(directPurchaseHistory(model.journalEntries,to.id,lots[0].date,entry),
    'Die freie Position enthält zwischen Kauf und Delegation weitere Bewegungen. Die Lot-Zuordnung bleibt offen.');
  if(!last)requireProof(held.length===lots.length&&lots.every((lot,i)=>
    Object.keys(lot).every(key=>lot[key]===held[i][key])),'Delegierte Lots stimmen nicht mit den Käufen überein.');
  requireProof(held.every(l=>l.costBasisExact!==null),'Kostenbasis der Rest-Lots fehlt.');
  const continuous=BigInt(link.start.free)===funding.liquidBefore;
  requireProof(!last||continuous,'Freier Bestand zwischen Antrag und Auszahlung nicht durchgängig belegt.');
  const chain=continuous?{...link,previousId:last?.id??null}:undefined;
  const plan={status:'ready',id,date,fromId:from.id,toId:to.id,from:from.name,to:to.name,
    quantity:exact(paid),fundingId:original.id,
    ...(paid<funding.total ? {fundingLots:lots,lots:sonicReturnLots(held,paid),chain} : {lots}),
    evidenceIds,...(residual?{residual}:{})};
  // Run the same purchase, fee and FIFO checks as backup restore before offering confirmation.
  if(residual)stageSonicPrincipal(model,plan);
  return plan;
}

export function stageSonicPrincipal(model,plan) {
  const draft = structuredClone(model);
  const booking = executeTransaction(draft,{id:plan.id,type:'transfer',positionId:plan.fromId,targetPositionId:plan.toId,
    date:plan.date,quantity:plan.quantity,unitPrice:'0',notes:'Sonic SFC · belegte Principal-Rückzahlung'});
  const entry = draft.journalEntries.at(-1);
  Object.assign(booking,{unitPrice:null,fxRate:null,amountEUR:null,amountExactEUR:null,costsVerified:false,reconciliationStatus:SONIC_PRINCIPAL});
  Object.assign(entry,{status:SONIC_PRINCIPAL,source:SONIC_PRINCIPAL,evidenceIds:plan.evidenceIds,
    sonicPrincipal:plan.fundingLots ? {fundingId:plan.fundingId,fundingLots:plan.fundingLots,lots:plan.lots,...(plan.chain?{chain:plan.chain}:{})} :
      plan.residual ? {fundingId:plan.fundingId,lots:plan.lots,residual:plan.residual} :
      plan.lots.length===1 ? {fundingId:plan.fundingId,originId:plan.lots[0].origin} :
      {fundingId:plan.fundingId,lots:plan.lots}});
  for (const posting of entry.postings) posting.amountBookEURExact=FX_UNKNOWN;
  requireProof(replayJournalQuantities(draft).ok,'Journal und Bestände stimmen nicht überein.');
  return draft;
}

/** Read saved journal links through the explicit current watch-only representation. */
export function savedSonicPrincipalBookings(model,selected) {
  if (!selected?.wallet?.enabled || selected.valuationMode!=='excluded' ||
      !(selected.wallet.chain==='sonic-stake' ||
        selected.wallet.chain==='evm' && Number(selected.wallet.chainId)===146)) return null;
  const representative = model.positions.filter(position=>position.id===selected.representedByPositionId);
  const [position] = representative;
  if (representative.length!==1 || position.accountId!==selected.accountId || position.wallet?.enabled ||
      position.kind!=='crypto' || position.coinId!=='sonic-3' || position.valuationMode!=='included' ||
      position.representedByPositionId) return null;
  const linked = linkedObjectBookings(model,'position',position.id);
  if (!linked) return null;
  return {name:linked.name,rows:linked.rows.filter(({entry})=>entry.source===SONIC_PRINCIPAL)};
}
