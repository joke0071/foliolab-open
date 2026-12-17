import {exactQuantityLabel} from './format.js';
import {historicalJournalReplay} from './historical-position-value.js';

const krakenSource='kraken-uh03-v1';
const nativeSources=new Set(['bitpanda-uh03-v1',krakenSource,'ledger-live-csv-v1','bittr-csv-v1']);
export function quantityEvidenceLabel(p){
 if(p.inventoryOpen)return 'Teilmenge im Journal';
 if(p.cashOpenFrom)return 'Journalteilbetrag';
 return p.kind==='crypto'&&p.managementSource==='transactions'&&!p.wallet?.enabled?'Journalmenge':'Bestand';
}
// Export balances and unresolved rows are preview evidence. After reload the
// journal still identifies the source, but cannot certify a current balance.
export function holdingQuantityFormatter(model){
 const krakenIds=new Set();
 for(const b of model.bookings??[]){
  if(b.importSource?.sourceId!==krakenSource)continue;
  krakenIds.add(b.positionId);
  if(b.targetPositionId)krakenIds.add(b.targetPositionId);
 }
 return p=>{
  const amount=exactQuantityLabel(p.quantityExact??p.quantity)+' '+(p.symbol||(p.kind==='cash'?p.currency:'Stk.'));
  if(p.kind!=='crypto'||p.managementSource!=='transactions'||p.wallet?.enabled||!krakenIds.has(p.id))return amount;
  return quantityEvidenceLabel(p)+' · '+amount;
 };
}

export function importedPositions(model){
 const ids=new Set();
 for(const b of model.bookings){
  const source=b.importSource?.sourceId;
  if(!nativeSources.has(source)&&!source?.startsWith('flatex-native-v1:'))continue;
  for(const id of [b.positionId,b.targetPositionId,b.cashPositionId])if(id)ids.add(id);
 }
 return model.positions.filter(p=>(ids.has(p.id)||p.depotStatement)&&p.managementSource==='transactions'&&!p.wallet?.enabled);
}

// A zero display amount is insufficient. Require the same successful journal
// replay used by the history view, including a recorded movement to zero.
export function closedCSVPositions(model){
 const possible=importedPositions(model).filter(p=>p.quantityExact==='0'&&!p.cashOpenFrom&&!p.inventoryOpen&&
  p.valuationMode!=='excluded'&&!p.representedByPositionId);
 const closed=new Set();
 if(!possible.length)return closed;
 const replay=historicalJournalReplay(model);
 if(!replay?.ok)return closed;
 for(const p of possible){
  const series=replay.timeline.get(p.id);
  if(!series?.opening||series.undatedOpening||series.missingBookingJournal||
    series.days.at(-1)?.quantityExact!=='0'||series.days.some(d=>d.quantityExact.startsWith('-')))continue;
  closed.add(p.id);
 }
 return closed;
}

// Older imports retained some excluded order evidence but not every rejected
// row. Derive a warning only for an unambiguous, journal-owned EUR wallet.
export function applyRetainedCashEvidence(model){
 const excluded=model.csvSourceState?.bitpandaIgnored;
 if(!excluded?.length)return;
 const bound=new Set(),booked=new Set();
 for(const b of model.bookings){
  if(b.importSource?.sourceId!=='bitpanda-uh03-v1')continue;
  booked.add(b.importSource.fileId);
  bound.add(b.positionId);bound.add(b.cashPositionId);
 }
 const wallets=model.positions.filter(p=>bound.has(p.id)&&p.managementSource==='transactions'&&
  p.kind==='cash'&&p.currency==='EUR'&&!p.wallet?.enabled);
 if(wallets.length!==1)return;
 const [wallet]=wallets;
 for(const {id,values} of excluded){
  if(booked.has(id)||values.Fiat!=='EUR'||!/^\d+(?:[.,]\d+)?$/.test(values['Amount Fiat'])||
    !/[1-9]/.test(values['Amount Fiat']))continue;
  const t=Date.parse(values.Timestamp);
  const day=Number.isFinite(t)?new Date(t).toISOString().slice(0,10):'unknown';
  markCashGap(wallet,day);
 }
}

export function markCashGap(wallet,day){
 if(!wallet.cashOpenFrom||day==='unknown'||wallet.cashOpenFrom!=='unknown'&&day<wallet.cashOpenFrom)
  wallet.cashOpenFrom=day;
}

// Only for current display. Never pass a filtered view to journal replay,
// history, settlement, mutation or storage. A shared account can also hold
// real manual balances, so provenance is checked per position.
export function settlementView(model,show=false){
 if(show)return model;
 const candidates=new Map(model.positions.filter(p=>p.kind==='cash'&&p.managementSource==='transactions'&&
  /^csv-pos-[0-9a-f]{64}$/.test(p.id)&&!p.wallet?.enabled).map(p=>[p.id,p]));
 if(!candidates.size)return model;
 const touched=new Set(),explicit=new Set(model.accounts.filter(a=>a.cashTerms||a.interestTerms).map(a=>a.id));
 for(const o of model.openingPositions){
  if(o.asOf||o.quantityExact!=='0')candidates.delete(o.positionId);
 }
 for(const b of model.bookings){
  const source=b.importSource?.sourceId;
  const derived=(nativeSources.has(source)||source?.startsWith('flatex-native-v1:'))&&!b.opening;
  for(const id of [b.positionId,b.cashPositionId,b.targetPositionId]){
   if(!candidates.has(id))continue;
   if(!derived)candidates.delete(id);
   else touched.add(id);
  }
 }
 const hidden=[...candidates.values()].filter(p=>touched.has(p.id)&&!explicit.has(p.accountId));
 if(!hidden.length)return model;
 const ids=new Set(hidden.map(p=>p.id)),accountsToHide=new Set(hidden.map(p=>p.accountId));
 const positions=model.positions.filter(p=>!ids.has(p.id));
 for(const p of positions)accountsToHide.delete(p.accountId);
 const accounts=model.accounts.filter(a=>!accountsToHide.has(a.id));
 const providersToHide=new Set(hidden.map(p=>p.providerId));
 for(const a of accounts)providersToHide.delete(a.providerId);
 const providers=model.providers.filter(p=>!providersToHide.has(p.id));
 return {...model,positions,accounts,providers};
}
