import {linkedObjectBookings} from './position-bookings.js';
import {exact,units} from './decimal.js';
import {FX_UNKNOWN} from './fx-state.js';
import {matchesSonicFunding,sonicReturnLots,directSonicPurchaseHistory,executeTransaction,replayJournalQuantities,SONIC_PRINCIPAL} from './transactions.js';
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
  const fundingMatches = ref.length===1&&matchesSonicFunding(original,selected.accountId)&&
    original.positionId===to.id&&original.targetPositionId===from.id&&original.date===funding.date&&
    units(original.quantityExact)===funding.total;
  const existing = model.journalEntries.find(entry=>entry.id===id);
  if(existing?.source===SONIC_PRINCIPAL && existing.date===date &&
     fundingMatches && existing.sonicPrincipal.fundingId===original.id &&
     evidenceIds.every((hash,i)=>existing.evidenceIds[i]===hash) &&
     existing.postings[0].positionId===from.id && existing.postings[1].positionId===to.id &&
     existing.postings[1].quantityDeltaExact===exact(paid) &&
     model.bookings.some(b=>b.id===id&&b.journalEntryId===id)) return {status:'already'};
  requireProof(!existing && !model.journalEntries.some(entry=>entry.source===SONIC_PRINCIPAL&&
    entry.evidenceIds.some(hash=>evidenceIds.includes(hash))) &&
    !model.bookings.some(b=>b.id===id||b.notes===withdrawalTxid||b.notes===locator.birth.txid),
    'Mindestens ein Beleg ist bereits anders zugeordnet. Bitte bestehende Buchungen prüfen.');
  requireProof(units(from.quantityExact)===funding.total&&units(to.quantityExact)===funding.liquidBefore,
    'Die Journalpositionen stimmen nicht mit dem belegten Ausgangsbestand überein.');
  const stakeEntries = model.journalEntries.filter(e=>e.postings.some(p=>p.positionId===from.id));
  requireProof(fundingMatches&&stakeEntries.length===1&&stakeEntries[0]===entry,
    'Die ursprüngliche Delegation benötigt genau einen zugehörigen Journaltransfer mit Transaktionshash als Notiz.');
  const opening = model.openingPositions.find(o=>o.positionId===from.id);
  requireProof(opening?.quantityExact==='0'&&
    !model.journalEntries.some(e=>e.date>=date&&e!==entry&&e.postings.some(p=>p.positionId===to.id))&&
    (funding.date<date||entry.sequence>0),'Die Buchungsreihenfolge ist nicht eindeutig.');

  let taken;
  const before = replayJournalQuantities(model,{includeCosts:true,onLotUse:(e,lots)=>{if(e===entry)taken=lots;}});
  const held = before.costs?.get(from.id)?.lots;
  requireProof(before.ok && (taken?.length===1 || taken?.length===2) && held?.length===taken.length &&
    taken.reduce((sum,lot)=>sum+lot.quantity,0n)===funding.total,
    'Ein oder zwei vollständige ursprüngliche Kauf-Lots müssen den gesamten Principal belegen.');
  const lots = taken.map((lot,index)=>{
    const buy = model.bookings.find(b=>b.id===lot.origin);
    const balance = held[index];
    requireProof(lot.cost!==null && buy?.type==='buy' && buy.positionId===to.id && buy.date===lot.date &&
      buy.date<funding.date && units(buy.quantityExact)===lot.quantity && balance.origin===lot.origin &&
      balance.date===lot.date && balance.quantityExact===exact(lot.quantity) && balance.costBasisExact===exact(lot.cost),
      'Kauf und delegierter Bestand müssen Menge, Datum und Kostenbasis jedes vollständigen Lots belegen.');
    return balance;
  });
  requireProof(lots.length===1 || (lots[0].origin!==lots[1].origin && lots[0].date<lots[1].date),
    'Die beiden Kauf-Lots benötigen unterschiedliche Kaufbelege und Kauftage.');
  if (lots.length===2 || paid<funding.total) requireProof(directSonicPurchaseHistory(model.journalEntries,to.id,lots[0].date,entry),
    'Die freie Position enthält zwischen Kauf und Delegation weitere Bewegungen. Die Lot-Zuordnung bleibt offen.');
  return {status:'ready',id,date,fromId:from.id,toId:to.id,from:from.name,to:to.name,
    quantity:exact(paid),fundingId:original.id,
    ...(paid<funding.total ? {fundingLots:lots,lots:sonicReturnLots(lots,paid)} : {lots}),
    evidenceIds};
}

export function stageSonicPrincipal(model,plan) {
  const draft = structuredClone(model);
  const booking = executeTransaction(draft,{id:plan.id,type:'transfer',positionId:plan.fromId,targetPositionId:plan.toId,
    date:plan.date,quantity:plan.quantity,unitPrice:'0',notes:'Sonic SFC · belegte Principal-Rückzahlung'});
  const entry = draft.journalEntries.at(-1);
  Object.assign(booking,{unitPrice:null,fxRate:null,amountEUR:null,amountExactEUR:null,costsVerified:false,reconciliationStatus:SONIC_PRINCIPAL});
  Object.assign(entry,{status:SONIC_PRINCIPAL,source:SONIC_PRINCIPAL,evidenceIds:plan.evidenceIds,
    sonicPrincipal:plan.fundingLots ? {fundingId:plan.fundingId,fundingLots:plan.fundingLots,lots:plan.lots} :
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
