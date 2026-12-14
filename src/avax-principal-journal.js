import {AVAX_RETURN,avaxDate,avaxDigest,fundingNote} from './avax-principal-proof.js';
import {previewSpecialChainHistory} from './special-chain-history.js';
import {executeTransaction,replayJournalQuantities,matchesPrincipalFunding,principalPurchaseQuantity,directPurchaseHistory} from './transactions.js';
import {atomicDecimal} from './decimal.js';
import {FX_UNKNOWN} from './fx-state.js';

function requireProof(ok,message){if(!ok)throw Error(message);}

// An independently obtained creation record is needed in addition to the
// archive snapshot. Its exact block dates the return, never today's UTXO tip.
async function matchArchive(position,packet){
 const result=await previewSpecialChainHistory(position,packet);
 const d=result.delegation;
 requireProof(result.status==='matched'&&d,'P-Chain-Ausgänge oder Wallet-Zuordnung nicht belegt.');
 const {scope,stake,snapshot}=packet.evidence,c=packet.principal?.creation;
 requireProof(!d.current&&!('method' in snapshot||'heightAfter' in snapshot||'method' in stake)&&c,
  'Historischer Erstellungsblock der Ausgänge fehlt. Ein aktueller UTXO-Stand genügt nicht.');
 requireProof(c.feeAtomic==='0','Rückgabegebühr fehlt oder ist nicht separat geklärt.');
 const outputs=d.outputs.map(({outputIndex,amountAtomic})=>({outputIndex,amountAtomic}));
 requireProof(Object.keys(stake).sort().join(',')==='blockHash,blockHeight,chainId,finality,networkID,signedHex,timestamp,txid'&&
  Object.keys(snapshot).sort().join(',')==='blockHash,blockHeight,chainId,finality,networkID,sourceChainId,timestamp,utxos'&&
  Object.keys(packet.principal).join(',')==='creation'&&
  Object.keys(c).sort().join(',')==='blockHash,blockHeight,chainId,feeAtomic,finality,networkID,outputs,pAddress,timestamp,txid'&&
  c.networkID==='1'&&c.chainId===stake.chainId&&c.finality==='finalized'&&c.txid===d.txid&&
  c.pAddress===scope.pAddress&&c.blockHash===snapshot.blockHash&&c.blockHeight===snapshot.blockHeight&&
  c.timestamp===snapshot.timestamp&&Array.isArray(c.outputs)&&c.outputs.length===outputs.length&&
  outputs.every(({outputIndex,amountAtomic},i)=>{
   const other=c.outputs[i];
   return other&&Object.keys(other).sort().join(',')==='amountAtomic,outputIndex'&&
    other.outputIndex===outputIndex&&other.amountAtomic===amountAtomic;
  }),
  'Separater Erstellungsnachweis widerspricht dem Archiv oder enthält nicht alle Kapitalausgänge.');
 return {txid:d.txid,pAddress:scope.pAddress,cOwnerId:scope.cOwnerId,
  stakeHash:stake.blockHash,stakeTime:stake.timestamp,stakeHeight:stake.blockHeight,
  returnHash:c.blockHash,returnTime:c.timestamp,returnHeight:c.blockHeight,
  feeAtomic:c.feeAtomic,outputs};
}

export async function previewAvaxPrincipal(model,selected,packet){
 const evidence=await matchArchive(selected,packet);
 const {txid,stakeTime,returnTime}=evidence;
 const id='avax-p:'+txid,date=avaxDate(returnTime),quantity=atomicDecimal(
  evidence.outputs.reduce((sum,o)=>sum+BigInt(o.amountAtomic),0n),9);
 requireProof(selected.coinId==='avalanche-2'&&selected.kind==='crypto'&&model.positions.includes(selected)&&
  !selected.wallet.contract,'Native AVAX-Wallet fehlt.');
 const matches=model.bookings.filter(b=>b.notes?.includes(txid));
 const [funding]=matches;
 requireProof(matches.length===1&&funding.notes===fundingNote(evidence)&&matchesPrincipalFunding(funding,selected.accountId)&&
  !funding.importSource&&!funding.transferMatch&&funding.quantityExact===quantity&&
  funding.date===avaxDate(stakeTime)&&funding.date<date,
  'Genau ein früherer P-Chain-Journaltransfer mit passender Menge, Datum und vollständiger AVAX-P-Notiz ist erforderlich.');
 const from=model.positions.find(p=>p.id===funding.targetPositionId),to=model.positions.find(p=>p.id===funding.positionId);
 requireProof(from!==to&&[from,to].every(p=>p?.accountId===selected.accountId&&p.kind==='crypto'&&
  p.coinId==='avalanche-2'&&p.currency==='EUR'&&!p.wallet?.enabled&&p.valuationMode==='included'&&
  !p.representedByPositionId&&!model.positions.some(other=>other.representedByPositionId===p.id)),
  'Zwei getrennte manuelle AVAX-Positionen für freie und delegierte P-Chain-Bestände sind erforderlich.');
 const existing=model.journalEntries.find(e=>e.id===id);
 if(existing){
  requireProof(existing.source===AVAX_RETURN&&existing.avaxPrincipal.fundingId===funding.id&&
   existing.evidenceIds[3]===avaxDigest({...evidence,fundingId:funding.id,lots:existing.avaxPrincipal.lots,residual:existing.avaxPrincipal.residual})&&
   replayJournalQuantities(model).ok,'Diese Delegation ist bereits mit anderen Belegen gebucht.');
  return {status:'already'};
 }
 const original=model.journalEntries.find(e=>e.id===funding.journalEntryId);
 requireProof(original&&from.quantityExact===quantity&&
  model.openingPositions.find(o=>o.positionId===from.id)?.quantityExact==='0'&&
  !model.journalEntries.some(e=>e.evidenceIds?.includes(txid)||e!==original&&e.postings.some(p=>
    p.positionId===from.id||p.positionId===to.id&&e.date>=date)),
  'Delegationsbestand, Belegbindung oder Buchungsfolge nicht eindeutig.');
 const before=replayJournalQuantities(model,{includeCosts:true});
 const lots=before.costs?.get(from.id)?.lots,last=lots?.at(-1);
 const split=last&&model.bookings.find(b=>b.id===last.origin)?.quantityExact!==last.quantityExact;
 const residual=split?before.costs?.get(to.id)?.lots.find(l=>l.origin===last.origin):null;
 requireProof(!split||residual?.costBasisExact!=null,'Freier Rest des letzten AVAX-Kaufs nicht eindeutig belegt.');
 requireProof(before.ok&&lots?.length&&lots.every((lot,i)=>{
  const buy=model.bookings.find(b=>b.id===lot.origin);
  return buy?.type==='buy'&&buy.positionId===to.id&&buy.date===lot.date&&buy.date<funding.date&&
   buy.quantityExact===principalPurchaseQuantity(lot,residual)&&lot.costBasisExact!==null&&(!i||lots[i-1].date<lot.date);
 })&&directPurchaseHistory(model.journalEntries,to.id,lots[0].date,original),
 'Vollständige, eindeutig datierte Kauf-Lots mit belegter EUR-Kostenbasis fehlen.');
 const proof={...evidence,fundingId:funding.id,lots,...(residual?{residual}:{})};
 const plan={status:'ready',id,date,quantity,from:from.name,to:to.name,fromId:from.id,toId:to.id,lots,proof};
 // Use exactly the same ledger checks before offering confirmation.
 buildDraft(model,plan);
 return plan;
}

function buildDraft(model,plan){
 const draft=structuredClone(model),p=plan.proof;
 const b=executeTransaction(draft,{id:plan.id,type:'transfer',date:plan.date,positionId:plan.fromId,
  targetPositionId:plan.toId,quantity:plan.quantity,unitPrice:'0',notes:'AVAX · Kapitalrückgabe auf der P-Chain'});
 Object.assign(b,{unitPrice:null,fxRate:null,amountEUR:null,amountExactEUR:null,costsVerified:false,reconciliationStatus:AVAX_RETURN});
 const entry=draft.journalEntries.at(-1);
 Object.assign(entry,{source:AVAX_RETURN,status:AVAX_RETURN,avaxPrincipal:structuredClone(p),
  evidenceIds:[p.txid,p.stakeHash,p.returnHash,avaxDigest(p)]});
 for(const posting of entry.postings)posting.amountBookEURExact=FX_UNKNOWN;
 requireProof(replayJournalQuantities(draft).ok,'Bestandsabgleich fehlgeschlagen.');
 return draft;
}

export async function stageAvaxPrincipal(model,selected,packet,plan){
 const checked=await previewAvaxPrincipal(model,selected,packet);
 requireProof(checked.status==='ready'&&JSON.stringify(plan)===JSON.stringify(checked),'Vorschau ist nicht mehr aktuell.');
 return buildDraft(model,checked);
}
