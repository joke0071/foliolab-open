import {exact,units,SCALE} from './decimal.js';
import {validCalendarDate} from './transactions.js';
import {localToday} from './cash-terms.js';

// One identity per local account. A balance, quote, contract amount or display
// name is never an identifier. A connected wallet has its own balance evidence.
export function holdingInstrument(p,account){
 if(!p||!account||p.providerId!==account.providerId||p.accountId!==account.id||
    p.wallet?.enabled||p.valuationMode!=='included'||p.representedByPositionId||
    p.managementSource!=='transactions')return;
 if(p.kind==='etf'&&account.type==='securities'&&checkISIN(p.isin))return p.isin;
 if(p.kind==='cash'&&account.type==='savings'&&p.currency==='EUR'&&account.currency==='EUR')
  return account.cashTerms?.fixedTerm?'fixed':'flex';
 if(p.kind==='crypto'&&account.type==='wallet'&&p.symbol){
  const network=p.notes?.match(/^Netzwerk: ([^·]+)/)?.[1].trim().toLowerCase();
  if(network)return JSON.stringify([p.symbol,network]);
 }
}

export function checkISIN(code){
 if(typeof code!=='string'||!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(code))return false;
 const digits=code.replace(/[A-Z]/g,c=>String(parseInt(c,36)));
 return [...digits].reverse().reduce((sum,x,i)=>{
  const n=Number(x)*(i%2+1);
  return sum+n-(n>9?9:0);
 },0)%10===0;
}

export function validateHoldingObservations(model){
 const rows=model.holdingObservations;
 if(rows===undefined)return;
 const invalid=()=>{throw Error('Bestandsnachweis ungültig. Stichtag, Konto, Position und Menge prüfen.');};
 if(!Array.isArray(rows)||!rows.length||rows.length>25000)invalid();
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const last=new Map(model.openingPositions.map(o=>[o.positionId,o.asOf]));
 const identities=new Map(),accountDays=new Map(),today=localToday();
 for(const p of model.positions){
  const instrument=holdingInstrument(p,accounts.get(p.accountId));
  if(!instrument)continue;
  const key=JSON.stringify([p.accountId,instrument]);
  identities.set(key,identities.has(key)?null:p.id);
 }
 for(const row of rows){
  if(!row||Object.keys(row).sort().join()!=='accountId,asOf,instrument,positionId,providerId,quantityExact')invalid();
  const {accountId,asOf,instrument,positionId,providerId,quantityExact}=row;
  const p=positions.get(positionId);
  if(!p||typeof instrument!=='string'||asOf<accountDays.get(accountId)||identities.get(JSON.stringify([accountId,instrument]))!==p.id||
     p.providerId!==providerId||p.accountId!==accountId||!validCalendarDate(asOf)||
     asOf>today||asOf<=(last.get(positionId)||'')||typeof quantityExact!=='string'||
     !/^\d{1,19}(\.\d{1,18})?$/.test(quantityExact)||units(quantityExact)<=0n||
     units(quantityExact)>10n**18n*SCALE||exact(units(quantityExact))!==quantityExact)invalid();
  last.set(positionId,asOf);accountDays.set(accountId,asOf);
 }
}

// A display projection only. Backfills through the confirmed day explain
// the observation. Only movements strictly after it change today's amount.
// Never feed this view to storage, journal replay, FIFO or historical charts.
export function observedHoldings(model){
 if(!model.holdingObservations)return model;
 const latest=new Map(model.holdingObservations.map(row=>[row.positionId,row]));
 const changes=new Map(),unclear=new Set();
 for(const entry of model.journalEntries){
  for(const post of entry.postings){
   const id=post.positionId,row=latest.get(id);
   if(!row||entry.date<=row.asOf||post.quantityDeltaExact==null)continue;
   if(['split','correction','merger','isin_change'].includes(entry.type))unclear.add(id);
   changes.set(id,(changes.get(id)||0n)+units(post.quantityDeltaExact));
  }
 }
 return {...model,positions:model.positions.map(p=>{
  const observation=latest.get(p.id);
  if(!observation)return p;
  const amount=units(observation.quantityExact)+(changes.get(p.id)||0n);
  if(amount===units(p.quantityExact))return {...p,observation};
  const open={...p,observation,journalQuantity:p.quantityExact,costBasisExact:null,costBasisEUR:null};
  // Structural events cannot be applied as a simple increment to a different
  // quantity. Keep the journal visible and require a fresh statement.
  if(unclear.has(p.id)||amount<0n)return {...open,observationConflict:true};
  const quantityExact=exact(amount);
  return {...open,quantityExact,quantity:Number(quantityExact)};
 })};
}

// Ordinary saves (including CSV) can only append. The explicit restore
// and revision-bound undo transactions own replacement of older evidence.
export function retainsObservations(before,after){
 const next=after.holdingObservations;
 return !before.holdingObservations||before.holdingObservations.every((row,i)=>
  next?.[i]&&Object.keys(row).every(key=>row[key]===next[i][key]));
}
