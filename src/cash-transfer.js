import {executeTransaction,previewTransferMatch,confirmTransferMatch} from './transactions.js';
import {units,exact} from './decimal.js';

export function cashMoveDraft(model,{fromId,toId,quantity,date,incomingId}){
 const draft=structuredClone(model);
 const from=draft.positions.find(p=>p.id===fromId),to=draft.positions.find(p=>p.id===toId);
 if(![from,to].every(p=>p?.kind==='cash'&&!p.archived&&!p.wallet?.enabled&&p.currency==='EUR')||from.accountId===to.accountId)
  throw Error('Bitte zwei verschiedene eigene EUR-Konten auswählen.');
 const existing=incomingId&&draft.bookings.find(b=>b.id===incomingId);
 if(incomingId&&(!existing||existing.positionId!==toId||existing.type!=='deposit'||existing.opening||existing.transferMatch||
  existing.date!==date||units(existing.quantityExact)!==units(quantity)))throw Error('Die Gutschrift hat sich geändert. Bitte neu öffnen.');
 const common={quantity:exact(units(quantity)),date,unitPrice:'1',feeEUR:'0',taxEUR:'0'};
 const available=draft.bookings.filter(b=>existing&&b.positionId===fromId&&b.type==='withdraw'&&!b.transferMatch&&
  !b.opening&&units(b.quantityExact)===units(quantity)&&Math.abs(Date.parse(b.date)-Date.parse(date))<=7*86400000);
 if(available.length)throw Error('Eine passende Auszahlung ist schon vorhanden. Bitte die beiden Buchungen über „Als internen Transfer zuordnen“ verbinden.');
 const out=executeTransaction(draft,{...common,type:'withdraw',positionId:fromId});
 const incoming=existing||executeTransaction(draft,{...common,type:'deposit',positionId:toId});
 const proof=previewTransferMatch(draft,out.id,[incoming.id]);
 if(!proof.ready)throw Error(proof.reasons.join(' '));
 confirmTransferMatch(draft,{...proof,reference:existing?.importSource?.externalId||'Eigenübertrag '+out.id,confirmed:true});
 return draft;
}
