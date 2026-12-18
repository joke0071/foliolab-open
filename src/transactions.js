import {AVAX_RETURN,validateAvaxEntry,fundingNote,avaxDate} from './avax-principal-proof.js';
import {connectsSonicPayments} from './sonic-principal-range.js';
import {validateNetSettlement} from './flatex-net-settlement.js';
import {assetKey} from './assets.js';
import {units,exact,mul,div,SCALE,quantityMath} from './decimal.js';
import {bookingOwnership,sourceDigest,provenBookingRemovalImport,sourceUnmodified,validateImportSource} from './import-identity.js';
import {FX_UNKNOWN} from './fx-state.js';
export const UNPRICED_KRAKEN_BUY='unpriced-kraken-usd-buy';
export const UNPRICED_KRAKEN_CASH='unpriced-kraken-usd-cash';
export const UNPRICED_USD_PRINCIPAL='unpriced-native-usd-principal';
export const SONIC_PRINCIPAL='sonic-sfc-principal-v1';
export const KRAKEN_FIAT_EXCHANGE='kraken-fiat-exchange';

/** Existing canonical-day check shared by readers and journal validation.
 * Validity depends only on the primitive day, never on portfolio or clock.
 * Bound page-local boolean reuse; no financial results or write permissions.
 */
const dateValidity=new Map(),DATE_VALIDITY_LIMIT=16384;
export function validCalendarDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value))return false;
 if(dateValidity.has(value))return dateValidity.get(value);
 const date=new Date(value+'T12:00:00Z');
 const valid=Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
 if(dateValidity.size>=DATE_VALIDITY_LIMIT)dateValidity.clear();
 dateValidity.set(value,valid);
 return valid;
}

/** @typedef {'buy'|'sell'|'deposit'|'withdraw'|'deliver_in'|'deliver_out'|'transfer'|'dividend'|'interest'|'reward'|'airdrop'|'fee'|'tax'|'adjust'|'correction'|'split'|'swap'|'merger'|'ticker_change'|'isin_change'|'delist'} TransactionType */
/** @typedef {{id:string,type:TransactionType,date:string,positionId:string,quantity:number,feeEUR:number,taxEUR:number,notes:string}} Transaction */
export const OPENING_BOUNDARIES=[
 ['start','Tagesanfang vor allen Buchungen'],
 ['end','Belegter Schlussbestand'],
 ['instant','Belegter Zeitpunkt'],
 ['unknown','Reihenfolge am selben Tag offen']
];
export function evidenceTimestamp(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)||
  !validCalendarDate(value.slice(0,10))||!Number.isFinite(Date.parse(value)))return null;
 return new Date(value).toISOString();
}
export function openingTerms({boundary='start',marketValueEUR=null,costBasisEUR=null,time=null}={}){
 const numeric=value=>value==null||String(value).trim()===''?null:exact(amount(value));
 if(!OPENING_BOUNDARIES.some(([key])=>key===boundary))throw Error('Eröffnungsgrenze ist ungültig.');
 const timestamp=evidenceTimestamp(time);
 if(boundary==='instant'&&!timestamp)throw Error('Bitte einen belegten Zeitpunkt mit Zeitzone eingeben.');
 return {boundary,marketValueEURExact:numeric(marketValueEUR),costBasisEURExact:numeric(costBasisEUR),
  ...(boundary==='instant'?{time:timestamp}:{})};
}
export function journalOpeningIndex(model){
 const result=new Map(model.bookings.filter(booking=>booking.opening).map(booking=>[booking.positionId,booking]));
 for(const entry of model.journalEntries){
  if(entry.type!=='legacy-opening')continue;
  const positionId=entry.postings[0].positionId;
  if(!result.has(positionId))result.set(positionId,{date:entry.date,journalEntryId:entry.id,opening:{boundary:'unknown'}});
 }
 // The setup records a day, with no evidence of an intraday sequence.
 // Expose that boundary to existing previews without creating a booking.
 for(const row of model.openingPositions??[]){
  if(row.setupObservation===true)result.set(row.positionId,{date:row.asOf,opening:{boundary:'unknown'},setupObservation:true});
 }
 return result;
}
function overlapsSetup(date,asOf){
 return !validCalendarDate(date)||!validCalendarDate(asOf)||date<=asOf;
}
function assertAfterSetup(date,asOf){
 if(overlapsSetup(date,asOf))throw Error('Bestandsnachweis vom '+asOf+' · Nur spätere Buchungen sind eindeutig. Bitte die Überschneidung mit dem Stichtag prüfen.');
}
/**
 * Determine whether a complete source movement is covered by the evidenced
 * opening. A known closing balance must cover every affected position.
 */
export function openingOverlap(model,date,positionIds,{complete=true,openings=null,time=null}={}){
 const byPosition=openings??journalOpeningIndex(model);
 const positions=[...new Set(positionIds)];
 const states=positions.map(id=>{
  const opening=byPosition.get(id);
  if(opening?.setupObservation)return overlapsSetup(date,opening.date)?'open':'new';
  if(opening?.date===null)return 'open';
  if(!opening||date>opening.date)return 'new';
  if(date<opening.date)return 'open';
  const terms=opening.opening;
  if(terms.boundary==='start')return 'new';
  if(terms.boundary==='end')return 'included';
  const instant=evidenceTimestamp(time);
  if(terms.boundary!=='instant'||!instant||instant===terms.time)return 'open';
  return instant<terms.time?'included':'new';
 });
 if(states.every(state=>state==='new'))return 'new';
 if(complete&&states.every(state=>state==='included'))return 'opening-included';
 return 'overlap-open';
}
export const openingOverlapText={
 'opening-included':'Im Eröffnungsbestand enthalten',
 'overlap-open':'Überlappung ohne vollständigen Nachweis'
};
export const bookingTypeLabel=b=>b.type==='deliver_in'&&b.opening?'Eröffnungsbestand':TX_TYPES[b.type]||b.type;
export const TX_TYPES={
 buy:'Kauf',sell:'Verkauf',deposit:'Einzahlung',withdraw:'Auszahlung',
 deliver_in:'Einlieferung',deliver_out:'Auslieferung',transfer:'Interner Transfer',
 dividend:'Dividende',interest:'Zinsen',reward:'Staking-Reward',airdrop:'Airdrop',
 fee:'Gebühr',tax:'Steuer',adjust:'Bestandszugang',correction:'Bestandskorrektur',
 split:'Aktiensplit / Reverse Split',swap:'Token-Swap',merger:'Fusion / Umtausch',
 ticker_change:'Ticker ändern',isin_change:'ISIN ändern',delist:'Delisting markieren',
 flatex_cancellation:'Flatex-Storno'
};
const words=(s,len=200)=>String(s??'').trim().slice(0,len);
const amount=(v,min=0n)=>{const x=units(v);if(x<min||x>10n**45n)throw Error('Ungültige Menge oder Betrag.');return x;};
const dateOk=validCalendarDate;
const pos=(m,id)=>{const p=m.positions.find(p=>p.id===id);if(!p)throw Error('Position nicht gefunden.');if(p.wallet?.enabled)throw Error('Automatisch gescannte Wallet-Bestände sind nicht manuell buchbar.');return p;};
const q=p=>units(p.quantityExact??p.quantity);
const setQ=(p,u)=>{p.quantityExact=exact(u);p.quantity=Number(p.quantityExact);};
const basis=p=>p.costBasisExact!=null?units(p.costBasisExact):p.costBasisEUR==null?null:units(p.costBasisEUR);
const nativeUSDPrice=(p,allowUnvalued)=>(p.price===1||allowUnvalued&&p.price===0)&&units(p.priceExact??p.price)===units(p.price);
// With no existing units, an absent basis adds no cost to the incoming lot.
const basisBeforeReceipt=p=>basis(p)??(q(p)===0n?0n:null);
const setBasis=(p,u)=>{p.costBasisEUR=u==null?null:Number(exact(u));p.costBasisExact=u==null?null:exact(u);};
// Perform a/b proportional fixed-point arithmetic with ONE final rounding.
// Computing mul(value,div(a,b)) rounds a/b first and introduces phantom dust
// even when value*a/b is mathematically exact (e.g. 300 * 2 / 3).
const proportional=(value,numerator,denominator)=>{
 if(denominator<=0n||numerator<0n)throw Error('Ungültiges Mengenverhältnis.');
 const product=value*numerator,abs=product<0n?-product:product;
 const rounded=(abs+denominator/2n)/denominator;
 return product<0n?-rounded:rounded;
};
const remember=(m,p,v,quantity,fee,tax,fx,tradeEUR)=>{
 const entry={id:v.id||((globalThis.crypto?.randomUUID?.())||'tx-'+Date.now()+'-'+Math.random()),type:v.type,date:v.date,
   positionId:p.id,accountId:p.accountId,positionName:p.name,quantity:Number(exact(quantity)),
   quantityExact:exact(quantity),unitPrice:Number(v.unitPrice??p.price),feeEUR:Number(exact(fee)),taxEUR:Number(exact(tax)),
   fxRate:fx===null?null:Number(exact(fx)),fxRateDate:words(v.fxRateDate,20)||null,fxSource:words(v.fxSource,80)||null,amountEUR:tradeEUR===null?null:Number(exact(tradeEUR)),amountExactEUR:tradeEUR===null?null:exact(tradeEUR),
   targetPositionId:v.targetPositionId||null,external:v.type==='deposit'||v.type==='withdraw',notes:words(v.notes,180)};
 if(m.bookings.some(t=>t.id===entry.id))throw Error('Buchungs-ID existiert bereits.');
 m.bookings.unshift(entry);
 return entry;
};
const checkTarget=(m,p,id)=>{const t=pos(m,id);if(t.id===p.id)throw Error('Ziel muss eine andere Position sein.');return t;};

/** @typedef {{id:string,positionId:string|null,accountId:string|null,role:string,quantityDeltaExact:string|null,amountBookEURExact:string}} Posting */
/** @typedef {{id:string,type:string,date:string,recordedAt:string,sequence:number,postings:Posting[],cashPositionId:string|null,status:string}} JournalEntry */
const id=()=>globalThis.crypto?.randomUUID?.()||'j-'+Date.now()+'-'+Math.random().toString(36).slice(2);
const zero=0n;
/** Keep new sequence identities monotonic after a guarded business-event removal. */
export function nextJournalSequence(model){
 const sequences=(model.journalEntries||[]).map(e=>e.sequence??0);
 if(sequences.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Journalreihenfolge ist nicht prüfbar.');
 const next=Math.max(0,...sequences)+1;if(!Number.isSafeInteger(next))throw Error('Journalreihenfolge überschreitet das Prüflimit.');return next;
}
/** Preserve an explicit, undated opening baseline; never reconstruct invented historical trades. */
export function captureOpenings(model,{positionIds=null,preserveExisting=false}={}){
 model.openingPositions??=[];
 for(const p of model.positions){
  if(positionIds&&!positionIds.has(p.id))continue;
  const opening=model.openingPositions.find(x=>x.positionId===p.id);
  const baseline={positionId:p.id,quantityExact:String(p.quantityExact??p.quantity),costBasisExact:p.costBasisExact??(p.costBasisEUR==null?null:String(p.costBasisEUR)),realizedPnLExact:p.realizedPnLExact??(p.realizedPnLEUR==null?null:String(p.realizedPnLEUR)),source:'observed-opening',asOf:null};
  if(!opening)model.openingPositions.push(baseline);
  else if(!opening.setupObservation&&!preserveExisting&&!(model.journalEntries||[]).some(e=>e.postings.some(post=>post.positionId===p.id)))
    Object.assign(opening,{...baseline,asOf:opening.asOf??null}); // Manual or wallet position not yet journal-managed.
 }
}
function fractionalSale(model,holding,kind,input,qty,previous,price,fee,tax){
 const {fractionGrossEUR,fractionGrossUSD,fractionUSDPerEUR,fractionNetEUR}=input;
 if(!fractionGrossEUR&&!fractionGrossUSD&&!fractionUSDPerEUR&&!fractionNetEUR)return null;
 if(!input.cashPositionId)throw Error('Bitte das EUR-Verrechnungskonto der Stückrestabrechnung auswählen.');
 const account=pos(model,input.cashPositionId);
 const usd=holding.currency==='USD',grossInput=usd?fractionGrossUSD:fractionGrossEUR;
 if(kind!=='sell'||holding.kind!=='stock'||(!usd&&holding.currency!=='EUR')||account.kind!=='cash'||account.currency!=='EUR'||
    account.providerId!==holding.providerId||account.accountId===holding.accountId||qty<=0n||qty!==previous%SCALE||
    input.netSettlement||input.tradeAmountEURExact!==undefined)
  throw Error('Stückrestabrechnung benötigt den verbleibenden Aktienbruchteil und ein eigenes EUR-Verrechnungskonto beim selben Anbieter.');
 if(!grossInput||!fractionNetEUR||(usd?(!fractionUSDPerEUR||fractionGrossEUR):(fractionGrossUSD||fractionUSDPerEUR)))
  throw Error('Bitte Kurswert, Nettogutschrift und gegebenenfalls den USD-Kurs laut Abrechnung eingeben.');
 const cent=SCALE/100n;
 const cents=(numerator,denominator)=>(numerator+denominator/2n)/denominator*cent;
 const gross=amount(grossInput,1n);
 if(gross!==cents(qty*price,SCALE*cent)||fee%cent||tax%cent)
  throw Error('Kurswert und Abzüge stimmen mit dem centgerundeten Stückrestverkauf nicht überein.');
 const quoted=usd?amount(fractionUSDPerEUR,1n):SCALE;
 const euroGross=cents(gross*SCALE,quoted*cent);
 if(amount(fractionNetEUR)!==euroGross-fee-tax)
  throw Error('Nettogutschrift und Abzüge stimmen mit dem centgerundeten Stückrestverkauf nicht überein.');
 const fx=div(SCALE,quoted);
 if(usd&&(!fx||(input.fxRate!=null&&input.fxRate!==''&&amount(input.fxRate,1n)!==fx)))
  throw Error('Der EUR-Wechselkurs widerspricht dem USD-Abrechnungskurs.');
 const source=usd?'Brokerabrechnung USD/EUR '+exact(quoted)+' · Kurswert '+exact(gross)+' USD':null;
 if(source&&source.length>80)throw Error('Die belegten USD-Werte überschreiten den Speicherumfang der Wechselkursquelle.');
 return {euroGross,fx,source};
}

const validSonicId=value=>typeof value==="string"&&value.length>0&&value.length<=300;
function validSonicPrincipalProof(proof){
 if(!proof||!validSonicId(proof.fundingId))return false;
 const keys=Object.keys(proof).sort().join(',');
 const splitPayment=keys==='chain,fundingId,fundingLots,lots,residual';
 if(splitPayment&&(!validPaymentChain(proof.chain)||!validPrincipalLots(proof.fundingLots)))return false;
 if(splitPayment||keys==='fundingId,lots,residual'){
  if(!validPrincipalLots(proof.lots)||!validPrincipalLots([proof.residual]))return false;
  const last=(splitPayment?proof.fundingLots:proof.lots).at(-1);
  return last.origin===proof.residual.origin&&last.date===proof.residual.date;
 }
 if(keys==='fundingId,originId')return validSonicId(proof.originId);
 if(keys==='chain,fundingId,fundingLots,lots'&&!validPaymentChain(proof.chain))return false;
 if(keys==='chain,fundingId,fundingLots,lots'||keys==='fundingId,fundingLots,lots')return validPrincipalLots(proof.fundingLots)&&validPrincipalLots(proof.lots);
 return keys==='fundingId,lots'&&validPrincipalLots(proof.lots)&&proof.lots.length>=2;
}

function validPaymentChain(chain){
 const uint=s=>typeof s==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(s);
 const hash=s=>typeof s==='string'&&/^0x[a-f0-9]{64}$/.test(s);
 const checkpoint=a=>a&&Object.keys(a).sort().join(',')==='free,hash,height,stake,time'&&
  hash(a.hash)&&[a.free,a.height,a.stake,a.time].every(uint)&&BigInt(a.time)<=253402300799n;
 return chain&&['end,funded,owner,previousId,requestId,start,validatorId',
  'end,funded,owner,previousId,range,requestId,start,validatorId'].includes(Object.keys(chain).sort().join(','))&&
  typeof chain.owner==='string'&&/^0x[a-f0-9]{40}$/.test(chain.owner)&&hash(chain.funded)&&
  uint(chain.validatorId)&&uint(chain.requestId)&&(chain.previousId===null||validSonicId(chain.previousId))&&
  checkpoint(chain.start)&&checkpoint(chain.end)&&chain.start.hash!==chain.end.hash&&
  BigInt(chain.start.height)<BigInt(chain.end.height)&&BigInt(chain.start.time)<=BigInt(chain.end.time);
}

function validPrincipalLots(lots){
 return Array.isArray(lots)&&lots.length>0&&lots.every(lot=>
  lot&&Object.keys(lot).sort().join(',')==='costBasisExact,date,origin,quantityExact'&&validSonicId(lot.origin)&&
  validCalendarDate(lot.date)&&typeof lot.quantityExact==='string'&&exact(units(lot.quantityExact))===lot.quantityExact&&
  units(lot.quantityExact)>0n&&typeof lot.costBasisExact==='string'&&exact(units(lot.costBasisExact))===lot.costBasisExact&&
  units(lot.costBasisExact)>=0n)&&
  new Set(lots.map(l=>l.origin)).size===lots.length&&lots.every((l,i)=>!i||lots[i-1].date<l.date);
}

// Use the journal's own FIFO arithmetic, including its single proportional rounding.
function sonicQueue(lots){
 return {firstLot:0,lots:lots.map(({origin,date,quantityExact,costBasisExact})=>({
  origin,date,quantity:units(quantityExact),cost:units(costBasisExact)
 }))};
}

export function sonicReturnLots(lots,quantity){
 return takeFifoLots(sonicQueue(lots),quantity).map(({origin,date,quantity,cost})=>({
  origin,date,quantityExact:exact(quantity),costBasisExact:exact(cost)
 }));
}

/** A split or disposal can leave today's quantity equal to the original purchase again. */
export function directPurchaseHistory(entries,positionId,firstDate,funding){
 return !entries.some(entry=>entry.date>=firstDate&&
  (entry.date<funding.date||entry.date===funding.date&&(entry.sequence??0)<funding.sequence)&&
  entry.type!=='buy'&&entry.postings.some(post=>post.positionId===positionId&&post.quantityDeltaExact!=null));
}

/** Atomic journal records are independent of current market valuations. */
export function validateJournalEntry(entry){
 const migrated=entry?.type==='legacy-opening';
 if(!entry||!entry.id||!(migrated&&entry.date===null||/^(?:19|20)\d\d-\d\d-\d\d$/.test(entry.date)&&validCalendarDate(entry.date))||
  !Array.isArray(entry.postings)||!entry.postings.length||entry.postings.length>24)throw Error('Journal-Eintrag ungültig.');
 if(migrated){
  const [posting]=entry.postings,o=entry.legacyOpening;
  if(entry.source!=='migration'||!entry.id.startsWith('legacy-opening:')||entry.postings.length!==1||
   !o||Object.keys(o).sort().join(',')!=='costBasisExact,realizedPnLExact'||
   [o.costBasisExact,o.realizedPnLExact].some(value=>value!==null&&(typeof value!=='string'||value!==exact(units(value))))||
   (o.costBasisExact!==null&&units(o.costBasisExact)<0n)||!posting.positionId||!posting.accountId||!posting.id||
   posting.role!=='nonmonetary'||posting.amountBookEURExact!=='0'||typeof posting.quantityDeltaExact!=='string'||
   units(posting.quantityDeltaExact)<0n)throw Error('Migrierte Journaleröffnung ist widersprüchlich.');
 }
 if(!migrated&&entry.legacyOpening!==undefined)throw Error('Unerwartete migrierte Eröffnung.');
 if(entry.sourceTime!==undefined){
  const time=entry.sourceTime;
  if(!['kraken-uh03-v1','bitpanda-uh03-v1','ledger-live-csv-v1','bittr-csv-v1'].includes(entry.source)||typeof time!=='string'||
   !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time)||time.slice(0,10)!==entry.date||
   !Number.isFinite(Date.parse(time))||new Date(time).toISOString()!==time)throw Error('Quellzeit im Journal ist ungültig.');
 }
 if(entry.evidenceIds!==undefined&&(!Array.isArray(entry.evidenceIds)||!entry.evidenceIds.length||
  entry.evidenceIds.length>64||new Set(entry.evidenceIds).size!==entry.evidenceIds.length||
  entry.evidenceIds.some(value=>typeof value!=='string'||!/^([a-f0-9]{64})$/.test(value))))
  throw Error('Belegreferenzen im Journal sind ungültig.');
 if(entry.source===AVAX_RETURN||entry.status===AVAX_RETURN||entry.avaxPrincipal!==undefined)
  return validateAvaxEntry(entry,validPrincipalLots);
 if(entry.krakenMixedAllocation!==undefined){
  const proof=entry.krakenMixedAllocation,hash=/^[a-f0-9]{64}$/;
  if(!proof||Object.keys(proof).sort().join(',')!=='fromWallet,group,ledgerIds,predecessorIds'||typeof proof.group!=='string'||!hash.test(proof.group)||
   !['spot / main','earn / liquid'].includes(proof.fromWallet)||
   entry.source!=='kraken-uh03-v1'||!entry.sourceTime||entry.type!=='transfer'||!entry.evidenceIds||entry.evidenceIds.length!==4||
   !Array.isArray(proof.ledgerIds)||proof.ledgerIds.length!==4||new Set(proof.ledgerIds).size!==4||
   proof.ledgerIds.some(id=>typeof id!=='string'||!hash.test(id))||!Array.isArray(proof.predecessorIds)||proof.predecessorIds.length>4||
   new Set(proof.predecessorIds).size!==proof.predecessorIds.length||proof.predecessorIds.some(id=>typeof id!=='string'||!id||id.length>300))
   throw Error('Beleg der gemischten Kraken-Spot/Earn-Umbuchung ist ungültig.');
 }
 if(entry.status===KRAKEN_FIAT_EXCHANGE||entry.krakenFiatExchange!==undefined){
  const proof=entry.krakenFiatExchange,[debit,credit]=entry.postings;
  if(entry.status!==KRAKEN_FIAT_EXCHANGE||entry.source!=='kraken-uh03-v1'||!entry.sourceTime||entry.type!=='transfer'||
   entry.cashPositionId!==null||entry.postings.length!==2||debit.role!=='transfer-out'||credit.role!=='transfer-in'||
   !debit.positionId||!credit.positionId||debit.positionId===credit.positionId||!debit.accountId||!credit.accountId||
   debit.accountId===credit.accountId||units(debit.quantityDeltaExact)>=0n||units(credit.quantityDeltaExact)<=0n||
   units(credit.amountBookEURExact)<=0n||!proof||Object.keys(proof).sort().join(',')!=='fee,feeBalance,feeId,payload,predecessorFeeId'||
   !entry.evidenceIds?.includes(proof.feeId)||!/^([a-f0-9]{64})$/.test(proof.payload)||
   proof.predecessorFeeId!==null&&(!/^([a-f0-9]{64})$/.test(proof.predecessorFeeId)||proof.predecessorFeeId===proof.feeId)||
   ![proof.fee,proof.feeBalance].every(n=>typeof n==='string'&&n===exact(units(n)))||
   units(proof.fee)<=0n||units(proof.feeBalance)<0n)
   throw Error('Kraken-EUR/USD-Umtausch: widersprüchlicher Journal- oder Gebührenbeleg.');
 }
 if(entry.importTransfer!==undefined){
  const meta=entry.importTransfer,p=entry.postings[0];
  if(!entry.sourceTime||!entry.evidenceIds||!['deliver_in','deliver_out'].includes(entry.type)||
   entry.postings.length!==1||p.role!=='nonmonetary'||units(p.quantityDeltaExact)*(entry.type==='deliver_in'?1n:-1n)<=0n||
   !meta||Object.keys(meta).sort().join(',')!=='asset,hash,network'||typeof meta.asset!=='string'||!/^[A-Z0-9._-]{1,32}$/.test(meta.asset)||
   !(meta.network===null||typeof meta.network==='string'&&/^[a-z0-9-]{1,32}$/.test(meta.network))||
   !(meta.hash===null||typeof meta.hash==='string'&&/^[a-zA-Z0-9]{64,100}$/.test(meta.hash)))
   throw Error('Transferbeleg im Journal ist ungültig.');
 }
 if(entry.transferGroupId!==undefined&&(!entry.importTransfer||typeof entry.transferGroupId!=='string'||
  !/^csv-transfer-(?:confirmed-)?[a-f0-9]{64}$/.test(entry.transferGroupId)))throw Error('Transfergruppe im Journal ist ungültig.');
 if(entry.postings.some(post=>post.uncovered!==undefined&&
  (post.uncovered!==true||!post.positionId||post.quantityDeltaExact==null||units(post.quantityDeltaExact)>=0n)))
  throw Error('Ungedeckter Journalabgang ist ungültig.');
 if(entry.detachedLots!==undefined){
  const lots=entry.detachedLots,post=entry.postings[0];
  if(entry.type!=='deliver_in'||entry.transferGroupId||entry.postings.length!==1||post.role!=='nonmonetary'||
   !Array.isArray(lots)||!lots.length||lots.length>25000||lots.some(lot=>
    !lot||Object.keys(lot).some(key=>!['date','sequence','quantityExact','sourceTime','unsequenced'].includes(key))||
    (lot.date!==null&&(!validCalendarDate(lot.date)||lot.date>entry.date))||
    !Number.isSafeInteger(lot.sequence)||lot.sequence<0||typeof lot.quantityExact!=='string'||
    units(lot.quantityExact)<=0n||typeof lot.unsequenced!=='boolean'||
    lot.sourceTime!==undefined&&evidenceTimestamp(lot.sourceTime)!==lot.sourceTime)||
   lots.reduce((total,lot)=>total+units(lot.quantityExact),0n)!==units(post.quantityDeltaExact))
   throw Error('Entkoppelte FIFO-Lots sind ungültig.');
 }
 if(entry.status===UNPRICED_USD_PRINCIPAL){
  const [out,incoming]=entry.postings;
  if(entry.type!=='transfer'||entry.nativeCurrency!=='USD'||entry.postings.length!==2||!out?.id||!incoming?.id||out.id===incoming.id||out.role!=='transfer-out'||incoming.role!=='transfer-in'||!out.positionId||!incoming.positionId||out.positionId===incoming.positionId||!out.accountId||!incoming.accountId||out.accountId===incoming.accountId||entry.postings.some(p=>p.amountBookEURExact!==FX_UNKNOWN)||units(out.quantityDeltaExact)>=0n||units(incoming.quantityDeltaExact)!==-units(out.quantityDeltaExact))throw Error('Unbewerteter USD-Hauptbetrag im Journal widersprüchlich.');
  return entry; // Balanced by the same native USD principal, never by adding UNKNOWN EUR.
 }
 if(entry.status===UNPRICED_KRAKEN_CASH){
  const [cash,clearing]=entry.postings,positive=['deposit','interest'].includes(entry.type);
  if(!['deposit','withdraw','interest','fee'].includes(entry.type)||entry.postings.length!==2||
   !cash?.id||!cash.positionId||!cash.accountId||cash.role!=='cash'||units(cash.quantityDeltaExact)*(positive?1n:-1n)<=0n||
   !clearing?.id||cash.id===clearing.id||clearing.positionId!==null||clearing.accountId!==null||
   clearing.quantityDeltaExact!==null||clearing.role!==(entry.type==='fee'?'fee':entry.type==='interest'?'income':'external-clearing')||
   entry.postings.some(post=>post.amountBookEURExact!==FX_UNKNOWN))throw Error('Unbewertete USD-Geldbewegung im Journal ist ungültig.');
  return entry;
 }
 if(entry.status===UNPRICED_KRAKEN_BUY){
  const [asset,cash]=entry.postings,side=entry.type==='buy'?1n:-1n;
  if(!['buy','sell'].includes(entry.type)||entry.postings.length!==2||!asset?.id||!cash?.id||asset.id===cash.id||
   asset.role!=='asset'||cash.role!=='cash'||asset.positionId===cash.positionId||!asset.positionId||!cash.positionId||
   !asset.accountId||!cash.accountId||cash.positionId!==entry.cashPositionId||units(asset.quantityDeltaExact)*side<=0n||
   units(cash.quantityDeltaExact)*side>=0n||entry.postings.some(p=>p.amountBookEURExact!==FX_UNKNOWN))
   throw Error('Unbewerteter USD-Kauf im Journal widersprüchlich.');
  return entry;
 }
 if(entry.status===SONIC_PRINCIPAL||entry.source===SONIC_PRINCIPAL||entry.sonicPrincipal!==undefined){
  const [out,incoming]=entry.postings,proof=entry.sonicPrincipal;
  if(entry.status!==SONIC_PRINCIPAL||entry.source!==SONIC_PRINCIPAL||entry.type!=='transfer'||entry.nativeCurrency!==undefined||
   entry.avaxPrincipal!==undefined||!validSonicPrincipalProof(proof)||
   entry.evidenceIds?.length!==3||entry.id!=='sonic-sfc:0x'+entry.evidenceIds[0]||entry.cashPositionId!==null||
   entry.postings.length!==2||!out.id||!incoming.id||out.id===incoming.id||!out.accountId||out.accountId!==incoming.accountId||
   !out.positionId||!incoming.positionId||out.positionId===incoming.positionId||out.role!=='transfer-out'||incoming.role!=='transfer-in'||
   units(out.quantityDeltaExact)>=0n||units(out.quantityDeltaExact)!==-units(incoming.quantityDeltaExact)||
   entry.postings.some(post=>post.amountBookEURExact!==FX_UNKNOWN||post.uncovered))
   throw Error('Sonic-Principal: widersprüchliches Journal.');
  return entry;
 }
 if(entry.nativeCurrency!==undefined)throw Error('Unbekannter nativer Journalvertrag.');
 const ids=new Set(),sum=entry.postings.reduce((n,p)=>{
  if(!p.id||ids.has(p.id)||!p.role||p.amountBookEURExact==null)throw Error('Journal-Buchung ungültig.');
  ids.add(p.id);if(p.quantityDeltaExact!=null)units(p.quantityDeltaExact);
  return n+units(p.amountBookEURExact);
 },zero);
 if(sum!==zero)throw Error('Buchungssätze sind nicht ausgeglichen.');
 if(entry.opening!==undefined){
  const o=entry.opening,first=entry.postings[0],cash=entry.type==='deposit';
  if(!o||Object.keys(o).length!==(o.boundary==='instant'?4:3)||!OPENING_BOUNDARIES.some(([key])=>key===o.boundary)||
   (o.boundary==='instant'&&(evidenceTimestamp(o.time)!==o.time||!o.time||Math.abs(Date.parse(o.time)-Date.parse(entry.date))>2*86400000))||
   !['deposit','deliver_in'].includes(entry.type)||entry.cashPositionId!==null||entry.source!=='manual'||
   ![o.marketValueEURExact,o.costBasisEURExact].every(value=>value===null||typeof value==='string'&&value===exact(amount(value)))||
   !first.positionId||!first.accountId||first.quantityDeltaExact==null||units(first.quantityDeltaExact)<=0n||
   (cash?o.costBasisEURExact!==null||entry.postings.length!==2||first.role!=='cash'||entry.postings[1].role!=='external-clearing'||
      entry.postings[1].positionId!==null||entry.postings[1].accountId!==null||entry.postings[1].quantityDeltaExact!==null||
      first.amountBookEURExact!==o.marketValueEURExact:
      entry.postings.length!==1||first.role!=='nonmonetary'||units(first.amountBookEURExact)!==0n))
   throw Error('Journaleröffnung ist widersprüchlich.');
 }
 if(entry.type==='booking-management-audit'){
  const a=entry.managementAudit;
  const entryKeys=new Set('id type date recordedAt sequence source postings managementAudit'.split(' ')),auditKeys=new Set('version action reason originals afterBookings'.split(' '));
  if(Object.keys(entry).some(k=>!entryKeys.has(k))||!a||Object.keys(a).some(k=>!auditKeys.has(k))||!Number.isSafeInteger(entry.sequence)||entry.sequence<1||entry.source!=='management-audit'||entry.postings.length!==1||entry.postings[0].role!=='documentation'||entry.postings[0].positionId!=null||entry.postings[0].accountId!=null||entry.postings[0].quantityDeltaExact!=null||units(entry.postings[0].amountBookEURExact)!==zero||
   !a||![1,2].includes(a.version)||(a.version===2&&!a.originals?.some(o=>o?.booking?.importSource))||!['notes','edit','remove'].includes(a.action)||typeof a.reason!=='string'||!a.reason.trim()||a.reason.length>180||!Array.isArray(a.originals)||a.originals.length<1||a.originals.length>200||!Array.isArray(a.afterBookings)||a.afterBookings.length!==a.originals.length||JSON.stringify(a).length>512000)
    throw Error('Ungültiger Buchungsänderungsnachweis.');
  const auditIds=new Set();
  for(let i=0;i<a.originals.length;i++){
   const o=a.originals[i],b=o?.booking,j=o?.journal,after=a.afterBookings[i];
   if(!b?.id||auditIds.has(b.id)||(b.importSource?!(a.version===2&&provenBookingRemovalImport(b,j)):j?.source!=='manual'||!!b.importFingerprint)||j?.type==='booking-management-audit'||b.journalEntryId!==j?.id||b.type!==j.type||b.date!==j.date||!j.postings?.some(p=>p.positionId===b.positionId)||!Array.isArray(o.flows)||o.flows.length>1||o.flows.some(f=>f.id!==b.id)||
    (a.action==='remove'?after!==null:!after||after.id!==b.id))throw Error('Unvollständiger Buchungsänderungsnachweis.');
   if(a.version===2&&b.importSource){
    if(after&&(after.importSource?.ownership!=='manual'||
     ['sourceId','accountId','externalId','fileId','sourcePayload','ownedSnapshot'].some(key=>after.importSource[key]!==b.importSource[key])))
     throw Error('Korrekturquelle stimmt nicht mit dem Originalbeleg überein.');
    const external=['deposit','withdraw'].includes(b.type),signed=units(b.quantityExact)*(b.type==='deposit'?1n:-1n);
    if(external?o.flows.length!==1||o.flows[0].date!==b.date||units(o.flows[0].amountExactEUR)!==signed||units(o.flows[0].amountEUR)!==signed:o.flows.length!==0)throw Error('Ungültiger importierter Kapitalflussnachweis.');
   }
   auditIds.add(b.id);validateJournalEntry(j);
  }
 }

 return entry;
}

export function validateKrakenFiatExchanges(model){
 const entries=model.journalEntries.filter(j=>j.status===KRAKEN_FIAT_EXCHANGE||j.krakenFiatExchange!==undefined);
 const conversions=model.bookings.filter(b=>b.reconciliationStatus===KRAKEN_FIAT_EXCHANGE);
 if(entries.length!==conversions.length)throw Error('Kraken-EUR/USD-Umtausch ohne vollständigen Journalbeleg.');
 if(!entries.length)return;
 const ids=new Set(entries.map(entry=>entry.id)),bookings=new Map();
 for(const b of model.bookings){
  if(!ids.has(b.journalEntryId))continue;
  if(bookings.has(b.journalEntryId))throw Error('Kraken-EUR/USD-Umtausch hat mehrere Buchungen.');
  bookings.set(b.journalEntryId,b);
 }
 const positions=new Map(model.positions.map(p=>[p.id,p])),accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const flows=new Set(model.externalCashFlows.map(f=>f.id)),seen=new Set(),lastByProvider=new Map();
 entries.sort((a,b)=>a.sourceTime?.localeCompare(b.sourceTime)??0);
 for(const entry of entries){
  validateJournalEntry(entry);
  const [out,incoming]=entry.postings,b=bookings.get(entry.id),p=positions.get(out.positionId),target=positions.get(incoming.positionId);
  const {feeId}=entry.krakenFiatExchange,eur=p?.currency==='EUR'?exact(-units(out.quantityDeltaExact)):incoming.quantityDeltaExact;
  if(seen.has(feeId)||!p||!target||p.providerId!==target.providerId||[p,target].some(x=>x.kind!=='cash'||x.wallet?.enabled||
   accounts.get(x.accountId)?.currency!==x.currency)||[p.currency,target.currency].sort().join(',')!=='EUR,USD'||
   out.accountId!==p.accountId||incoming.accountId!==target.accountId||incoming.amountBookEURExact!==eur||
   !b||b.id!==entry.id||b.type!=='transfer'||b.date!==entry.date||b.positionId!==p.id||b.targetPositionId!==target.id||
   b.quantityExact!==exact(-units(out.quantityDeltaExact))||b.targetQuantityExact!==incoming.quantityDeltaExact||b.amountExactEUR!==eur||
   b.amountEUR!==Number(eur)||b.accountId!==p.accountId||b.external!==false||b.transferMatch||b.cashPositionId!==null||
   b.fxRate!==null||b.taxEUR!==null||b.feeEUR!==0||b.costsVerified!==false||entry.evidenceIds.length!==3||
   b.reconciliationStatus!==KRAKEN_FIAT_EXCHANGE||b.importSource?.sourceId!==entry.source||!sourceUnmodified({journalEntries:[entry]},b)||flows.has(b.id))
   throw Error('Kraken-EUR/USD-Umtausch: Buchung oder exklusive FEE-Ledger-ID widersprüchlich.');
  const previous=lastByProvider.get(p.providerId),proof=entry.krakenFiatExchange;
  if(proof.predecessorFeeId!==(previous?.krakenFiatExchange.feeId??null)||previous&&
   (previous.sourceTime>=entry.sourceTime||units(previous.krakenFiatExchange.feeBalance)!==units(proof.feeBalance)+units(proof.fee)))
   throw Error('Kraken-EUR/USD-Umtausch: gespeicherter FEE-Saldo oder Vorgänger widersprüchlich.');
  lastByProvider.set(p.providerId,entry);
  seen.add(feeId);
 }
}
function validateUnpricedKrakenBuys(model,pendingJournalId){
 const byJournal=new Map(),positions=new Map(model.positions.map(p=>[p.id,p]));
 for(const b of model.bookings){
  if(byJournal.has(b.journalEntryId))byJournal.set(b.journalEntryId,null);
  else byJournal.set(b.journalEntryId,b);
 }
 for(const j of model.journalEntries){
  if(j.status!==UNPRICED_KRAKEN_BUY)continue;
  validateJournalEntry(j);
  const [asset,cash]=j.postings,b=byJournal.get(j.id),p=positions.get(asset.positionId),c=positions.get(cash.positionId);
  const fail=()=>{throw Error('Unbewerteter Kraken-Kauf ohne passenden Ausführungsbeleg.');};
  if(!b||p?.kind!=='crypto'||p.currency!=='EUR'||c?.kind!=='cash'||c.currency!=='USD'||
   p.providerId!==c.providerId||p.accountId!==asset.accountId||c.accountId!==cash.accountId||b.id!==j.id||
   b.positionId!==p.id||b.cashPositionId!==c.id||b.date!==j.date||b.type!==j.type||b.fxRate!==null||b.amountEUR!==null||
   b.amountExactEUR!==null||b.external||b.reconciliationStatus!==j.status||units(b.quantityExact)!==units(asset.quantityDeltaExact)*(j.type==='buy'?1n:-1n))fail();
  if(j.id===pendingJournalId)continue;
  const source=b.importSource;
  let action;
  try{action=JSON.parse(source?.sourcePayload).action;}catch{fail();}
  if(j.source!=='kraken-uh03-v1'||source?.sourceId!==j.source||!sourceUnmodified(model,b)||!action||
   (!action.nativeLedgerUSD&&(p.symbol!=='ETH'||j.type!=='buy'))||action.fxRate!==FX_UNKNOWN||action.type!==j.type||
   action.positionId!==p.id||action.cashPositionId!==c.id||action.quantity!==b.quantityExact||
   action.tradeAmountUSDExact!==exact(units(cash.quantityDeltaExact)*(j.type==='buy'?-1n:1n)))fail();
 }
}
/** Bind the narrow UNKNOWN journal to its exact booking and own USD cash accounts. */
export function validateUnpricedUSDTransfers(model,{pendingJournalId=null}={}){
 if(model.journalEntries?.some(j=>j.status===UNPRICED_KRAKEN_BUY))validateUnpricedKrakenBuys(model,pendingJournalId);
 for(const j of model.journalEntries||[]){
  if(j.status===UNPRICED_KRAKEN_CASH){
   validateJournalEntry(j);
   const b=model.bookings.find(b=>b.journalEntryId===j.id),post=j.postings[0];
   const p=model.positions.find(p=>p.id===post.positionId);
   if(p?.currency!=='USD'||p.kind!=='cash'||p.accountId!==post.accountId||!b||b.type!==j.type||b.date!==j.date||
      b.positionId!==p.id||b.reconciliationStatus!==j.status||b.fxRate!==null||b.amountExactEUR!==null||
      units(b.quantityExact)!==units(post.quantityDeltaExact)*(['deposit','interest'].includes(j.type)?1n:-1n))
    throw Error('Unbewertete Kraken-Geldbewegung ist widersprüchlich.');
   if(j.id!==pendingJournalId&&(j.source!=='kraken-uh03-v1'||b.importSource?.sourceId!==j.source||
      !sourceUnmodified(model,b)||JSON.parse(b.importSource.sourcePayload).action?.fxRate!==FX_UNKNOWN))
    throw Error('Unbewertete Kraken-Geldbewegung ohne passenden Quellbeleg.');
   continue;
  }
  if(j.status!==UNPRICED_USD_PRINCIPAL)continue;
  validateJournalEntry(j);const [out,incoming]=j.postings,bookings=(model.bookings||[]).filter(b=>b.journalEntryId===j.id),b=bookings[0],p=model.positions.find(p=>p.id===out.positionId),t=model.positions.find(p=>p.id===incoming.positionId);
  const fail=()=>{throw Error('Unbewertete USD-Hauptbetragsbuchung widersprüchlich.');};
  if(bookings.length!==1||!b||!p||!t||b.type!=='transfer'||b.date!==j.date||b.positionId!==p.id||b.targetPositionId!==t.id||b.accountId!==p.accountId||b.reconciliationStatus!==UNPRICED_USD_PRINCIPAL||b.fxRate!==null||b.fxRateDate!==null||b.fxSource!==null||b.amountEUR!==null||b.amountExactEUR!==null||b.unitPrice!==1||b.feeEUR!==0||b.taxEUR!==null||b.costsVerified!==false||b.external!==false||b.cashPositionId!==null||j.cashPositionId!==null||!Number.isSafeInteger(j.sequence)||j.sequence<1||units(b.quantityExact)!==units(incoming.quantityDeltaExact)||b.quantity!==Number(exact(units(b.quantityExact)))||units(b.targetQuantityExact)!==units(b.quantityExact)||(model.externalCashFlows||[]).some(f=>f.id===b.id))fail();
  if(p.providerId!==t.providerId||p.accountId===t.accountId)fail();
  // Only the one in-flight core entry may precede origin attachment. Every
  // stored/restored entry must retain the existing complete import ownership.
  if(j.id!==pendingJournalId){
   const s=validateImportSource(b.importSource,b.accountId);let v;
   try{v=JSON.parse(s?.sourcePayload);}catch{fail();}
   const a=v?.action,bindings=v?.bindings,bindingCount=j.krakenMixedAllocation?4:2;
   if(!s||j.source!=='kraken-uh03-v1'||s.sourceId!==j.source||!s.fileId||!/^[a-f0-9]{64}$/.test(s.fileId)||b.id!=='uh03:'+s.fileId+':0'||j.id!==b.id||s.externalId!==s.fileId+':0'||s.occurrence!==1||s.ownership!=='imported'||!sourceUnmodified(model,b)||v?.group!==s.fileId||!/^[a-f0-9]{64}$/.test(v?.payload||'')||!Array.isArray(bindings)||bindings.length!==bindingCount||bindings.some(x=>!Array.isArray(x)||x.length!==2||typeof x[0]!=='string'||!x[0])||new Set(bindings.map(x=>x[0])).size!==bindingCount||new Set(bindings.map(x=>x[1])).size!==bindingCount||!bindings.some(x=>x[1]===p.id)||!bindings.some(x=>x[1]===t.id)||a?.type!=='transfer'||a.date!==b.date||a.positionId!==p.id||a.targetPositionId!==t.id||a.quantity!==b.quantityExact||a.unitPrice!=='1'||a.feeEUR!=='0'||a.taxEUR!=='0'||a.fxRate!==FX_UNKNOWN||a.notes!==b.notes)fail();
  }
  for(const [position,posting] of [[p,out],[t,incoming]]){
   const a=model.accounts.find(a=>a.id===position.accountId);
   if(position.kind!=='cash'||position.currency!=='USD'||(position.valuationMode??'included')!=='included'||position.representedByPositionId||!nativeUSDPrice(position,j.id===pendingJournalId||Boolean(j.krakenMixedAllocation))||position.wallet?.enabled||!a||a.providerId!==position.providerId||a.currency!=='USD'||posting.accountId!==a.id||[position.costBasisExact,position.costBasisEUR,position.realizedPnLExact,position.realizedPnLEUR].some(x=>x!=null))fail();
  }
 }
 return model;
}

export function validateKrakenMixedAllocations(model){
 const entries=model.journalEntries.filter(entry=>entry.krakenMixedAllocation!==undefined);
 if(!entries.length)return;
 const groups=new Map(),ledgerIds=new Set(model.journalEntries.flatMap(entry=>entry.krakenFiatExchange?[entry.krakenFiatExchange.feeId]:[]));
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const flows=new Set(model.externalCashFlows.map(flow=>flow.id));
 const owners=new Map();
 for(const b of model.bookings){
  if(!journals.get(b.journalEntryId)?.krakenMixedAllocation)continue;
  if(owners.has(b.journalEntryId))throw Error('Gemischte Kraken-Umbuchung hat mehrere Buchungen je Journal.');
  owners.set(b.journalEntryId,b);
 }
 for(const entry of entries){
  validateJournalEntry(entry);
  const {group}=entry.krakenMixedAllocation,list=groups.get(group)??[];
  list.push(entry);groups.set(group,list);
 }
 const fail=()=>{throw Error('Gemischte Kraken-Spot/Earn-Umbuchung benötigt beide unveränderten Transfers und ihre Quellvorgänger.');};
 for(const [group,pair] of groups){
  if(pair.length!==2)fail();
  const usd=journals.get('uh03:'+group+':0'),other=journals.get('uh03:'+group+':1');
  if(!usd||!other||!pair.includes(usd)||!pair.includes(other)||usd.status!==UNPRICED_USD_PRINCIPAL||other.status!=='recorded'||
   usd.sourceTime!==other.sourceTime||usd.sequence+1!==other.sequence||JSON.stringify(usd.krakenMixedAllocation)!==JSON.stringify(other.krakenMixedAllocation)||
   JSON.stringify(usd.evidenceIds)!==JSON.stringify(other.evidenceIds))fail();
  const proof=usd.krakenMixedAllocation,positionIds=new Set(pair.flatMap(entry=>entry.postings.map(post=>post.positionId)));
  if(positionIds.size!==4||other.postings.length!==2||proof.ledgerIds.some(id=>ledgerIds.has(id)))fail();
  for(const id of proof.ledgerIds)ledgerIds.add(id);
  const [out,incoming]=other.postings,p=positions.get(out.positionId),target=positions.get(incoming.positionId);
  if(!p||!target||p.accountId===target.accountId||out.accountId!==p.accountId||incoming.accountId!==target.accountId||
   p.kind!==target.kind||p.currency!=='EUR'||target.currency!=='EUR'||assetKey(p)!==assetKey(target)||
   [...positionIds].some(id=>positions.get(id)?.providerId!==p.providerId)||
   out.role!=='transfer-out'||incoming.role!=='transfer-in'||units(out.quantityDeltaExact)>=0n||
   units(incoming.quantityDeltaExact)!==-units(out.quantityDeltaExact))fail();
  for(const id of proof.predecessorIds){
   const prior=journals.get(id);
   if(!prior||prior.sequence>=usd.sequence||!prior.postings.some(post=>positionIds.has(post.positionId)))fail();
  }
  let groupPayload=null;
  for(const entry of pair){
   const b=owners.get(entry.id);
   if(!b||b.id!==entry.id||b.type!=='transfer'||b.date!==entry.date||b.positionId!==entry.postings[0].positionId||
    b.targetPositionId!==entry.postings[1].positionId||b.quantityExact!==entry.postings[1].quantityDeltaExact||b.targetQuantityExact!==b.quantityExact||
    b.external!==false||b.transferMatch||flows.has(b.id)||b.importSource?.sourceId!==entry.source||b.importSource.fileId!==group||
    !sourceUnmodified({journalEntries:[entry]},b))fail();
   let origin;
   try{origin=JSON.parse(b.importSource.sourcePayload);}catch{fail();}
   const {action,bindings,payload}=origin??{};
   if(origin?.group!==group||!Array.isArray(bindings)||bindings.length!==4||
    new Set(bindings.map(binding=>binding?.[1])).size!==4||bindings.some(binding=>!positionIds.has(binding?.[1]))||
    typeof payload!=='string'||!/^[a-f0-9]{64}$/.test(payload)||groupPayload!==null&&payload!==groupPayload||
    action?.type!=='transfer'||action.positionId!==b.positionId||action.targetPositionId!==b.targetPositionId||action.quantity!==b.quantityExact)fail();
   groupPayload=payload;
  }
 }
}
function takeFifoLots(state,quantity,uncovered){
 const consumed=[];
 let qualifiedUntil=state.firstLot;
 while(quantity>0n&&state.firstLot<state.lots.length){
  if(state.firstLot>=qualifiedUntil)qualifiedUntil=preserveUncertainLotCost(state,quantity);
  const lot=state.lots[state.firstLot],take=quantity<lot.quantity?quantity:lot.quantity;
  const cost=lot.cost===null?null:take===lot.quantity?lot.cost:proportional(lot.cost,take,lot.quantity);
  consumed.push({...lot,quantity:take,cost});
  quantity-=take;lot.quantity-=take;
  if(lot.cost!==null)lot.cost-=cost;
  if(lot.quantity===0n)state.firstLot++;
 }
 if(quantity!==0n){
  if(!uncovered)throw Error('FIFO-Lots reichen für den gebuchten Abgang nicht aus.');
  state.shortfall+=quantity;
  consumed.push({...uncovered,quantity,cost:null});
 }
 if(state.firstLot===state.lots.length)state.emptyBasis=consumed.some(lot=>lot.cost===null)?null:0n;
 return consumed;
}

function receiveFifoLots(state,lots){
 const remaining=[];
 for(const lot of lots){
  const covered=lot.quantity<state.shortfall?lot.quantity:state.shortfall;
  state.shortfall-=covered;
  if(covered===lot.quantity)continue;
  const quantity=lot.quantity-covered;
  remaining.push({...lot,quantity,cost:lot.cost===null?null:proportional(lot.cost,quantity,lot.quantity)});
 }
 state.lots=[...state.lots.slice(state.firstLot),...remaining].sort(compareLots);
 state.firstLot=0;
}

function preserveUncertainLotCost(state,quantity){
 const first=state.lots[state.firstLot];
 if(first.sequence===0)return state.firstLot+1;
 let end=state.firstLot+1,total=first.quantity,unsequenced=first.unsequenced,distinct=false;
 const times=new Set(first.sourceTime?[first.sourceTime]:[]);
 while(state.lots[end]?.date===first.date){
  const lot=state.lots[end++];
  total+=lot.quantity;unsequenced||=lot.unsequenced;
  if(lot.sourceTime){
   unsequenced||=times.has(lot.sourceTime)||!first.sourceTime;
   times.add(lot.sourceTime);
  }else if(times.size)unsequenced=true;
  distinct||=lot.cost===null||first.cost===null||lot.cost*first.quantity!==first.cost*lot.quantity;
 }
 if(unsequenced&&distinct&&quantity<total){
  for(let i=state.firstLot;i<end;i++)state.lots[i].cost=null;
 }
 return end;
}

function resizeLots(lots,quantity){
 if(!lots.length)return [];
 const before=lots.reduce((sum,lot)=>sum+lot.quantity,0n);
 let oldTotal=0n,newTotal=0n,remainingCost=0n,costKnown=true;
 const resized=[];
 for(const lot of lots){
  oldTotal+=lot.quantity;
  const difference=proportional(quantity,oldTotal,before)-newTotal;
  newTotal+=difference;
  if(lot.cost===null)costKnown=false;
  else remainingCost+=lot.cost;
  if(difference===0n)continue;
  const next={...lot,quantity:difference,cost:costKnown?remainingCost:null};
  remainingCost=0n;costKnown=true;
  resized.push(next);
 }
 const last=resized.at(-1);
 if(last)last.cost=last.cost===null||!costKnown?null:last.cost+remainingCost;
 return resized;
}

const lotBasis=lots=>lots.some(lot=>lot.cost===null)?null:lots.reduce((sum,lot)=>sum+lot.cost,0n);
const compareLots=(a,b)=>(a.date??'').localeCompare(b.date??'')||(a.sourceTime??'').localeCompare(b.sourceTime??'')||
 a.sequence-b.sequence||a.origin.localeCompare(b.origin);

function validateFlatexOrderLinks(model,entries){
 if(!entries.some(entry=>entry.flatexOrderCashBookingId||entry.flatexOrderTradeBookingId))return;
 const bookings=new Map(model.bookings.map(b=>[b.id,b])),byEntry=new Map(entries.map(e=>[e.id,e]));
 const bookingByEntry=new Map(model.bookings.map(b=>[b.journalEntryId,b]));
 for(const entry of entries){
  if(!entry.flatexOrderCashBookingId&&!entry.flatexOrderTradeBookingId)continue;
  const trade=entry.flatexOrderTradeBookingId?bookings.get(entry.flatexOrderTradeBookingId):bookingByEntry.get(entry.id);
  const cash=entry.flatexOrderCashBookingId?bookings.get(entry.flatexOrderCashBookingId):bookingByEntry.get(entry.id);
  const a=byEntry.get(trade?.journalEntryId),b=byEntry.get(cash?.journalEntryId);
  const clearing=a?.postings.find(post=>post.role==='clearing'),counter=b?.postings[0];
  const buy=trade?.type==='buy';
  if(!a||!b||a.flatexOrderCashBookingId!==cash.id||b.flatexOrderTradeBookingId!==trade.id||
   !['buy','sell'].includes(trade.type)||cash.type!==(buy?'withdraw':'deposit')||!clearing||counter?.role!=='cash'||
   clearing.amountBookEURExact!==counter.quantityDeltaExact||a.status!=='recorded'||b.status!=='recorded'||
   cash.external!==false||trade.external!==false||model.externalCashFlows.some(flow=>flow.id===cash.id)||
   !a.evidenceIds||!b.evidenceIds||a.evidenceIds.length!==2||b.evidenceIds.length!==2||
   a.evidenceIds.some(id=>!b.evidenceIds.includes(id))||!sourceUnmodified(model,trade)||!sourceUnmodified(model,cash))
   throw Error('Flatex-Order und Abrechnung sind nicht vollständig verknüpft.');
 }
}

function importedTransferOrder(model,ordered){
 if(!ordered.some(entry=>entry.transferGroupId)&&!model.bookings?.some(booking=>booking.transferGroupId))return ordered;
 const groups=new Map(),bookings=new Map(),positions=new Map(model.positions.map(p=>[p.id,p]));
 for(const booking of model.bookings??[]){
  if(booking.transferGroupId)bookings.set(booking.journalEntryId,booking);
 }
 for(const entry of ordered){
  if(!entry.transferGroupId)continue;
  const b=bookings.get(entry.id);
  const post=entry.postings[0],position=positions.get(post.positionId);
  if(!b||b.transferGroupId!==entry.transferGroupId||b.external!==false||b.transferMatch||b.importSource?.sourceId!==entry.source||
   position?.kind!=='crypto'||position.wallet?.enabled||position.accountId!==post.accountId||position.symbol!==entry.importTransfer?.asset||
   !sourceUnmodified(model,b))
   throw Error('Importtransfer ohne zugehörige Buchung.');
  bookings.delete(entry.id);
  const group=groups.get(entry.transferGroupId)??{outs:[],ins:[]};
  group[entry.type==='deliver_out'?'outs':'ins'].push(entry);groups.set(entry.transferGroupId,group);
 }
 if(bookings.size)throw Error('Importtransfer ohne zugehöriges Journal.');
 const indices=new Map(ordered.map((entry,index)=>[entry.id,index])),laterSources=new Map();
 for(const [id,{outs,ins}] of groups){
  const incoming=ins[0],target=incoming?.postings[0],meta=incoming?.importTransfer;
  if(ins.length!==1||!outs.length||!meta?.network||outs.some(out=>out.date>incoming.date||
    out.postings[0].accountId===target.accountId||out.importTransfer.asset!==meta.asset||
    out.importTransfer.network!==meta.network||out.source===incoming.source||
    (out.importTransfer.hash&&meta.hash&&out.importTransfer.hash!==meta.hash))||
   outs.reduce((sum,out)=>sum-units(out.postings[0].quantityDeltaExact),0n)!==units(target.quantityDeltaExact)||
   id.replace(/^csv-transfer-(?:confirmed-)?/,'')!==sourceDigest(JSON.stringify([...outs,incoming].map(entry=>entry.id).sort())))
   throw Error('Unvollständige oder widersprüchliche Importtransfergruppe.');
  const later=outs.filter(out=>indices.get(out.id)>indices.get(incoming.id)).map(out=>out.id);
  if(later.length)laterSources.set(incoming.id,later);
 }
 if(!laterSources.size)return ordered;
 const byId=new Map(),previous=new Map(),needs=new Map();
 for(const entry of ordered){
  byId.set(entry.id,entry);
  const dependencies=new Set(laterSources.get(entry.id)??[]);
  for(const id of new Set(entry.postings.map(p=>p.positionId).filter(Boolean))){
   if(previous.has(id))dependencies.add(previous.get(id));
   previous.set(id,entry.id);
  }
  needs.set(entry.id,[...dependencies]);
 }
 // Visit the established per-position sequence and the same-day transfer
 // dependencies together. A sell or a funding leg keeps its position order.
 const result=[],emitted=new Set();
 for(const entry of ordered){
  const pending=[entry.id],visiting=new Set();
  while(pending.length){
   const id=pending.at(-1);
   if(emitted.has(id)){pending.pop();continue;}
   const dependency=needs.get(id).find(required=>!emitted.has(required));
   if(dependency){
    if(visiting.has(dependency))throw Error('Zyklische Importtransfergruppe.');
    visiting.add(id);pending.push(dependency);continue;
   }
   visiting.delete(id);emitted.add(id);pending.pop();result.push(byId.get(id));
  }
 }
 return result;
}

// The supported SFC funding is sponsored and moves the same native amount
// between two positions of one account. Never absorb charges into principal.
export function matchesPrincipalFunding(booking,accountId){
 return booking?.type==='transfer'&&booking.external===false&&booking.accountId===accountId&&
  booking.quantityExact===booking.targetQuantityExact&&booking.feeEUR===0&&booking.taxEUR===0;
}

// Only the final FIFO purchase may straddle the liquid and delegated positions.
export function principalPurchaseQuantity(lot,residual){
 return residual?.origin===lot.origin?exact(units(lot.quantityExact)+units(residual.quantityExact)):lot.quantityExact;
}

function sameSonicLots(a,b){
 return a.length===b.length&&a.every((lot,i)=>Object.keys(lot).every(key=>lot[key]===b[i][key]));
}

function validatePrincipalLinks(model){
 const entries=(model.journalEntries??[]).filter(entry=>entry.source===SONIC_PRINCIPAL||entry.source===AVAX_RETURN);
 for(const b of model.bookings??[])if(b.reconciliationStatus===AVAX_RETURN&&
    !entries.some(e=>e.source===AVAX_RETURN&&e.id===b.id))throw Error('AVAX-Rückgabe: Journal fehlt.');
 const proofs=new Map();
 if(!entries.length)return proofs;
 const bookings=new Map(model.bookings.map(booking=>[booking.id,booking]));
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const flows=new Set((model.externalCashFlows??[]).map(flow=>flow.id));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const claims=new Set(),queues=new Map();
 for(const entry of entries.slice().sort((a,b)=>a.sequence-b.sequence)){
  validateJournalEntry(entry);
  const [out,incoming]=entry.postings,b=bookings.get(entry.id);
  const avax=entry.source===AVAX_RETURN,proof=avax?entry.avaxPrincipal:entry.sonicPrincipal;
  const {fundingId,originId,lots,fundingLots}=proof;
  const funding=bookings.get(fundingId),fundingEntry=journals.get(funding?.journalEntryId);
  const quantity=incoming.quantityDeltaExact;
  const expected=lots??[{origin:originId,quantityExact:quantity}];
  const original=fundingLots??expected;
  const total=original.reduce((sum,lot)=>sum+units(lot.quantityExact),0n);
  const chain=avax?null:proof.chain,prior=queues.get(fundingId);
  const splitPayment=chain&&proof.residual;
  if(proof.residual){
    const buy=bookings.get(proof.residual.origin),purchase=journals.get(buy?.journalEntryId);
    const asset=purchase?.postings.find(p=>p.role==='asset'&&p.positionId===incoming.positionId);
    if(!buy||buy.importSource||purchase?.source!=='manual'||purchase.type!=='buy'||purchase.date!==buy.date||
       buy.accountId!==incoming.accountId||buy.quantity!==Number(buy.quantityExact)||
       ['fee','tax'].some(role=>{
        const charges=purchase.postings.filter(p=>p.role===role);
        const booked=buy[role+'EUR'];
        return charges.length>1||!Number.isFinite(booked)||units(String(booked))!==units(charges[0]?.amountBookEURExact??'0');
       })||
       !asset||asset.quantityDeltaExact!==buy.quantityExact||asset.amountBookEURExact!==buy.amountExactEUR||
       model.journalEntries.some(other=>other!==entry&&other!==fundingEntry&&
        !(splitPayment&&other.source===SONIC_PRINCIPAL&&other.sonicPrincipal?.fundingId===fundingId&&other.sonicPrincipal.chain)&&
        (other!==purchase&&other.date===buy.date||other.date>=funding?.date&&other.date<=entry.date)&&
        other.postings.some(p=>
         (p.positionId===incoming.positionId||splitPayment&&p.positionId===out.positionId)&&p.quantityDeltaExact!=null)))
     throw Error((avax?'AVAX-Rückgabe':'Sonic-Principal')+': Kaufbeleg oder unveränderter freier Lot-Rest fehlt.');
  }
  if(avax){
   const note=fundingNote(proof);
   if(funding?.date!==avaxDate(proof.stakeTime)||funding.notes!==note||funding.date>=entry.date||
      funding.importSource||funding.transferMatch||b?.importSource||
      model.bookings.some(other=>other!==funding&&other.notes?.includes(proof.txid))||
      model.journalEntries.some(other=>other!==entry&&other.evidenceIds?.includes(proof.txid))||
      model.openingPositions.find(o=>o.positionId===out.positionId)?.quantityExact!=='0'||
      model.journalEntries.some(other=>other!==fundingEntry&&other!==entry&&
        other.postings.some(post=>post.positionId===out.positionId&&other.date<=entry.date)))
    throw Error('AVAX-Rückgabe: Delegation nicht eindeutig belegt.');
  }
  if(chain){
   const last=prior?.entry,old=last?.sonicPrincipal.chain;
   const reserved=prior?.reserved??new Set();
   if(entry.evidenceIds.slice(0,2).some(id=>reserved.has(id)))throw Error('Sonic-Principal: Beleg im Zwischenbereich.');
   for(const id of entry.evidenceIds)reserved.add(id);
   if((prior ? !old||chain.previousId!==last.id||last.sequence>=entry.sequence||last.date>entry.date||
     old.owner!==chain.owner||old.validatorId!==chain.validatorId||old.funded!==chain.funded||
     !connectsSonicPayments(old.end,chain,reserved)||prior.requests.has(chain.requestId)||
     !sameSonicLots(prior.original,original)||
     !!last.sonicPrincipal.residual!==!!proof.residual||
     (proof.residual&&!sameSonicLots([last.sonicPrincipal.residual],[proof.residual])) :
     chain.range!==undefined||chain.previousId!==null||chain.start.hash!==chain.funded||BigInt(chain.start.stake)!==total)||
     BigInt(chain.start.stake)-BigInt(chain.end.stake)!==units(quantity)||
     BigInt(chain.end.free)-BigInt(chain.start.free)!==units(quantity)||
     new Date(Number(chain.end.time)*1000).toISOString().slice(0,10)!==entry.date)
    throw Error('Sonic-Principal: Auszahlungsfolge widersprüchlich.');
   for(const block of chain.range?.blocks??[])for(const tx of block.transactions)reserved.add(tx.slice(2));
  }
  if(fundingLots){
   if(!prior&&total<=units(quantity))throw Error('Sonic-Principal: Teilmenge ungültig.');
   const queue=prior??{state:sonicQueue(original),original,requests:new Set(),reserved:new Set(entry.evidenceIds)};
   const returned=takeFifoLots(queue.state,units(quantity));
   if(returned.length!==lots.length||returned.some((lot,i)=>lot.origin!==lots[i].origin||lot.date!==lots[i].date||
     exact(lot.quantity)!==lots[i].quantityExact||exact(lot.cost)!==lots[i].costBasisExact))
    throw Error('Sonic-Principal: Teil-Lots widersprechen der Delegation.');
   if(chain){
    queue.requests.add(chain.requestId);
    queue.entry=entry;
    queues.set(fundingId,queue);
   }
  }
  if(!avax&&entry.evidenceIds.some((hash,i)=>claims.has(hash)&&!(i===2&&prior&&chain))||
   (proofs.has(fundingEntry?.id)&&!(prior&&chain))||
   !b||b.type!=='transfer'||b.date!==entry.date||b.journalEntryId!==entry.id||b.reconciliationStatus!==entry.source||
   b.external!==false||b.amountEUR!==null||b.amountExactEUR!==null||b.unitPrice!==null||b.fxRate!==null||
   b.feeEUR!==0||b.taxEUR!==0||b.costsVerified!==false||b.fxRateDate!==null||b.fxSource!==null||
   b.positionId!==out.positionId||b.targetPositionId!==incoming.positionId||b.accountId!==out.accountId||
   b.quantityExact!==quantity||b.targetQuantityExact!==quantity||b.transferMatch||b.cashPositionId!==null||flows.has(b.id)||
   entry.postings.some(p=>{const position=positions.get(p.positionId);return position?.wallet?.enabled||
    position?.coinId!==(avax?'avalanche-2':'sonic-3')||position?.kind!=='crypto'||position.currency!=='EUR'||position.accountId!==p.accountId;})||
   !matchesPrincipalFunding(funding,out.accountId)||(!avax&&funding.notes!=='0x'+entry.evidenceIds[2])||
   funding.positionId!==incoming.positionId||funding.targetPositionId!==out.positionId||funding.quantityExact!==exact(total)||
   !fundingEntry||fundingEntry.type!=='transfer'||fundingEntry.date!==funding.date||
   fundingEntry.date>entry.date||fundingEntry.date===entry.date&&fundingEntry.sequence>=entry.sequence||
   fundingEntry.postings.length!==2||fundingEntry.postings[0].role!=='transfer-out'||fundingEntry.postings[1].role!=='transfer-in'||
   fundingEntry.postings[0].positionId!==incoming.positionId||fundingEntry.postings[1].positionId!==out.positionId||
   fundingEntry.postings[0].quantityDeltaExact!==exact(-total)||fundingEntry.postings[1].quantityDeltaExact!==exact(total)||
   (lots&&!directPurchaseHistory(model.journalEntries,incoming.positionId,original[0].date,fundingEntry))||
   original.some(lot=>{
    const buy=bookings.get(lot.origin);
    return buy?.type!=='buy'||buy.positionId!==incoming.positionId||buy.date>=funding.date||
     buy.quantityExact!==principalPurchaseQuantity(lot,proof.residual)||(lots&&buy.date!==lot.date);
   }))
   throw Error((avax?'AVAX-Rückgabe':'Sonic-Principal')+': ursprüngliche Buchung oder Lot-Verknüpfung fehlt.');
  if(!avax)for(const hash of entry.evidenceIds)claims.add(hash);
  proofs.set(fundingEntry.id,original);
  proofs.set(entry.id,expected);
 }
 return proofs;
}

// The first payment proves the original free fragment. Later ones come from
// the same validated FIFO queue. Only combine identical purchase origins,
// after recording the period movement at the value actually transferred.
function rejoinSonicPayment(target,received,{chain,residual}){
 const free=target.lots.slice(target.firstLot),first=free[0];
 if(target.shortfall||free.reduce((sum,l)=>sum+l.quantity,0n)!==BigInt(chain.start.free)||
    (chain.previousId===null&&(!first||first.origin!==residual.origin||first.date!==residual.date||
      first.quantity!==units(residual.quantityExact)||first.cost!==units(residual.costBasisExact))))
  throw Error('Sonic-Principal: freier FIFO-Rest widerspricht dem Ausgangsbestand.');
 const byOrigin=new Map();
 for(const lot of free){
  if(byOrigin.has(lot.origin))throw Error('Sonic-Principal: mehrdeutige freie Kauf-Lots.');
  byOrigin.set(lot.origin,lot);
 }
 if(!byOrigin.has(residual.origin))throw Error('Sonic-Principal: freier Kaufrest fehlt.');
 for(const part of received){
  const rest=byOrigin.get(part.origin);
  if(!rest)continue;
  if(rest.date!==part.date||rest.sequence!==part.sequence||rest.cost===null||part.cost===null)
   throw Error('Sonic-Principal: Kauf oder Kostenbasis des freien Anteils unklar.');
  part.quantity+=rest.quantity;
  part.cost+=rest.cost;
  byOrigin.delete(part.origin);
 }
 target.lots=[...byOrigin.values()];
 target.firstLot=0;
}

function fifoProjection(model,ordered,period,onLotUse,principalProofs){
 const cutoffs=period?[...new Set(period.dates)].sort():[];
 const included=id=>period.positionIds.has(id);
 const record=(entry,post,fields)=>{
  if(period&&entry.date>period.start&&entry.date<=period.end&&post&&included(post.positionId))
   period.record(entry,post,fields);
 };
 const snapshot=date=>{
  const basis=new Map();
  for(const [id,state] of states){
   if(included(id))basis.set(id,lotBasis(state.lots.slice(state.firstLot)));
  }
  period.snapshot(date,basis);
 };
 let cutoff=0;
 const states=new Map(),byJournal=new Map(),reverseTargets=new Set(),beforeTrade=new Map();
 const positions=new Map(model.positions.filter(position=>position.kind!=='cash'&&!position.wallet?.enabled).map(position=>[position.id,position]));
 for(const opening of model.openingPositions??[]){
  if(!positions.has(opening.positionId))continue;
  const quantity=units(opening.quantityExact),openingBasis=opening.costBasisExact==null?null:units(opening.costBasisExact);
  const lots=quantity===0n?[]:[{origin:opening.positionId,date:opening.asOf,sequence:0,quantity,cost:openingBasis}];
  states.set(opening.positionId,{lots,firstLot:0,emptyBasis:quantity===0n?openingBasis:null,
   shortfall:0n,realized:units(opening.realizedPnLExact??'0'),hadSale:opening.realizedPnLExact!=null,uncertainDays:new Set()});
 }
 for(const booking of model.bookings??[]){
  const id=booking.journalEntryId??booking.id;
  byJournal.set(id,byJournal.has(id)?null:booking);
  if(booking.flatexCancellation)reverseTargets.add(booking.flatexCancellation.originalBookingId);
 }
 const tradeDays=new Map(),transitLots=new Map();
 for(const entry of ordered){
  if(entry.type!=='buy'&&entry.type!=='sell')continue;
  const asset=entry.postings.find(post=>post.role==='asset'&&states.has(post.positionId));
  if(!asset)continue;
  const key=JSON.stringify([asset.positionId,entry.date]),day=tradeDays.get(key)??{buy:false,sell:false,unsequenced:false,manual:false,times:new Set()};
  day[entry.type]=true;
  if(entry.sourceTime){
   day.unsequenced||=day.manual||day.times.has(entry.sourceTime);
   day.times.add(entry.sourceTime);
  }else if(entry.source==='manual'){
   day.manual=true;
   day.unsequenced||=day.times.size>0;
  }else day.unsequenced=true;
  tradeDays.set(key,day);
 }
 for(const entry of ordered){
  while(cutoff<cutoffs.length&&cutoffs[cutoff]<entry.date)snapshot(cutoffs[cutoff++]);
  const booking=byJournal.get(entry.id),movements=entry.postings.filter(post=>states.has(post.positionId)&&
   post.quantityDeltaExact!=null&&(['correction','legacy-opening'].includes(entry.type)||units(post.quantityDeltaExact)!==0n));
  if(!movements.length)continue;
  const uncovered=post=>post.uncovered?{origin:booking?.id??entry.id,date:entry.date,
   sequence:entry.sequence??0,sourceTime:entry.sourceTime,unsequenced:false}:null;
  if(reverseTargets.has(booking?.id)){
   const state=states.get(booking.positionId);
   if(state)beforeTrade.set(booking.id,structuredClone(state));
  }
  if(entry.type==='flatex_cancellation'&&booking?.flatexCancellation){
   const restored=beforeTrade.get(booking.flatexCancellation.originalBookingId);
   if(!restored)throw Error('FIFO-Lots des stornierten Originals fehlen.');
   record(entry,movements.find(post=>post.positionId===booking.positionId),{kind:'revision'});
   states.set(booking.positionId,restored);
   continue;
  }
  const out=movements.find(post=>post.role==='transfer-out'||post.role==='nonmonetary-out');
  const incoming=movements.find(post=>post.role==='transfer-in'||post.role==='nonmonetary-in');
  if(out&&incoming&&movements.length===2){
   const taken=takeFifoLots(states.get(out.positionId),-units(out.quantityDeltaExact),uncovered(out));
   const proof=principalProofs.get(entry.id);
   if(proof&&(taken.length!==proof.length||taken.some((lot,i)=>{
    const expected=proof[i];
    return lot.origin!==expected.origin||lot.quantity!==units(expected.quantityExact)||lot.cost===null||
     (expected.date!==undefined&&(lot.date!==expected.date||lot.cost!==units(expected.costBasisExact)));
   })))
    throw Error((entry.source===AVAX_RETURN?'AVAX-Rückgabe':'Sonic-Principal')+': FIFO-Lot stimmt nicht mit dem Beleg überein.');
   onLotUse?.(entry,taken);
   const received=resizeLots(taken,units(incoming.quantityDeltaExact));
   if(period){
    record(entry,out,{kind:'out',basis:lotBasis(taken)});
    record(entry,incoming,{kind:'in',basis:lotBasis(received)});
   }
   const target=states.get(incoming.positionId);
   // Rejoin only the two original fragments. Keeping rounded fragments apart
   // would introduce a second proportional rounding on the next partial sale.
   const residual=entry.source===SONIC_PRINCIPAL?entry.sonicPrincipal.residual:entry.avaxPrincipal?.residual;
   if(residual&&entry.sonicPrincipal?.chain){
    rejoinSonicPayment(target,received,entry.sonicPrincipal);
   }else if(residual){
    const part=received.at(-1),rest=target.lots[target.firstLot];
    if(target.shortfall||!rest||rest.origin!==residual.origin||rest.date!==residual.date||
       rest.sequence!==part.sequence||rest.quantity!==units(residual.quantityExact)||rest.cost!==units(residual.costBasisExact)||
       target.lots.slice(target.firstLot+1).some(l=>l.origin===rest.origin))
     throw Error((entry.source===AVAX_RETURN?'AVAX-Rückgabe':'Sonic-Principal')+': freier FIFO-Rest widerspricht dem Kaufbeleg.');
    part.quantity+=rest.quantity;part.cost+=rest.cost;
    target.firstLot++;
   }
   receiveFifoLots(target,received);
   continue;
  }
  if(entry.transferGroupId){
   const [post]=movements,state=states.get(post.positionId),group=entry.transferGroupId;
   if(entry.type==='deliver_out'){
    const taken=takeFifoLots(state,-units(post.quantityDeltaExact),uncovered(post));
    onLotUse?.(entry,taken);
    const transit=transitLots.get(group)??[];
    transitLots.set(group,[...transit,...taken]);
    record(entry,post,{kind:'out',basis:lotBasis(taken)});
   }else{
    const received=transitLots.get(group);
    if(!received)throw Error('FIFO-Ursprung eines Importtransfers fehlt.');
    receiveFifoLots(state,received);transitLots.delete(group);
    record(entry,post,{kind:'in',basis:lotBasis(received)});
   }
   continue;
  }
  if(entry.detachedLots){
   const [post]=movements;
   receiveFifoLots(states.get(post.positionId),entry.detachedLots.map(lot=>({
    origin:booking?.id??entry.id,date:lot.date,sequence:lot.sequence,quantity:units(lot.quantityExact),
    sourceTime:lot.sourceTime,unsequenced:lot.unsequenced,cost:null,
   })));
   record(entry,post,{kind:'in',basis:null});
   continue;
  }
  const charges=entry.postings.filter(post=>(post.role==='fee'||post.role==='tax')&&post.amountBookEURExact!==FX_UNKNOWN).reduce((sum,post)=>sum+units(post.amountBookEURExact),0n);
  for(const post of movements){
   const state=states.get(post.positionId),delta=units(post.quantityDeltaExact);
   if(entry.legacyOpening){
    const opening=entry.legacyOpening,cost=opening.costBasisExact===null?null:units(opening.costBasisExact);
    if(delta>0n)state.lots.push({origin:entry.id,date:entry.date,sequence:0,quantity:delta,cost});
    else state.emptyBasis=cost;
    if(delta>0n)record(entry,post,{kind:'in',basis:cost});
    if(opening.realizedPnLExact!==null){state.realized=units(opening.realizedPnLExact);state.hadSale=true;}
    continue;
   }
   if(entry.type==='split'){
    record(entry,post,{kind:'split'});
    const lots=state.lots.slice(state.firstLot),quantity=lots.reduce((sum,lot)=>sum+lot.quantity,delta-state.shortfall);
    state.shortfall=quantity<0n?-quantity:0n;
    state.lots=quantity<=0n?[]:lots.length?resizeLots(lots,quantity):
     [{origin:entry.id,date:entry.date,sequence:entry.sequence??0,quantity,cost:null}];
    state.firstLot=0;
    continue;
   }
   if(entry.type==='correction'){
    record(entry,post,{kind:'revision'});
    const quantity=state.lots.slice(state.firstLot).reduce((sum,lot)=>sum+lot.quantity,delta-state.shortfall);
    state.shortfall=quantity<0n?-quantity:0n;
    state.lots=quantity>0n?[{origin:entry.id,date:entry.date,sequence:entry.sequence??0,quantity,cost:null}]:[];
    state.firstLot=0;state.emptyBasis=null;
    continue;
   }
   const tradeCostKnown=booking&&booking.costsVerified!==false&&booking.feeEUR!==null&&booking.taxEUR!==null&&
    post.role==='asset'&&post.amountBookEURExact!==FX_UNKNOWN;
   if(delta>0n){
    const cost=entry.opening?.costBasisEURExact!=null?units(entry.opening.costBasisEURExact):
     entry.type==='buy'&&tradeCostKnown&&!state.uncertainDays.has(entry.date)?units(post.amountBookEURExact)+charges:null;
    const lot={origin:booking?.id??entry.id,date:entry.date,sequence:entry.sequence??0,quantity:delta,
     sourceTime:entry.sourceTime,unsequenced:entry.source!=='manual'&&!entry.sourceTime,cost};
    if(state.shortfall)receiveFifoLots(state,[lot]);else state.lots.push(lot);
    record(entry,post,{kind:'in',basis:cost});
   }else{
    const tradeDay=tradeDays.get(JSON.stringify([post.positionId,entry.date]));
    if(entry.type==='sell'&&tradeDay?.buy&&tradeDay.unsequenced){
     const lots=state.lots.slice(state.firstLot),earlier=lots.reduce((sum,lot)=>lot.date===entry.date&&lot.sequence!==0?sum:sum+lot.quantity,0n);
     if(-delta>earlier){
      state.uncertainDays.add(entry.date);
      for(const lot of lots)if(lot.date===entry.date&&lot.sequence!==0)lot.cost=null;
     }
    }
    const consumed=takeFifoLots(state,-delta,uncovered(post));
    onLotUse?.(entry,consumed);
    const used=lotBasis(consumed);
    if(entry.type==='sell'){
     state.hadSale=true;
     const proceeds=tradeCostKnown?-units(post.amountBookEURExact)-charges:null;
     state.realized=state.realized===null||used===null||proceeds===null?null:state.realized+proceeds-used;
     record(entry,post,{kind:'sell',basis:used,proceeds});
    }else record(entry,post,{kind:'out',basis:used});
   }
  }
 }
 while(cutoff<cutoffs.length)snapshot(cutoffs[cutoff++]);
 return new Map([...states].map(([positionId,state])=>{
  const lots=state.lots.slice(state.firstLot),basis=state.shortfall?null:lots.length?lotBasis(lots):state.emptyBasis;
  return [positionId,{costBasisExact:basis===null?null:exact(basis),
   realizedPnLExact:!state.hadSale||state.realized===null?null:exact(state.realized),
   lots:lots.map(lot=>({origin:lot.origin,date:lot.date,quantityExact:exact(lot.quantity),costBasisExact:lot.cost===null?null:exact(lot.cost)})),
  }];
 }));
}

/** Replay exact journal quantities once. Optional views share the same validation and ordering. */
export function replayJournalQuantities(model,{pendingUSDJournalId=null,includeTimeline=false,includeCosts=false,costPeriod=null,onLotUse=null,recomputeUncovered=null}={}){
 validateUnpricedUSDTransfers(model,{pendingJournalId:pendingUSDJournalId});
 const principalProofs=validatePrincipalLinks(model);
 const precisionByPosition=new Map(model.positions.map(p=>[p.id,quantityMath(p.wallet)]));
 const mathFor=id=>precisionByPosition.get(id)??quantityMath(null);
 const openings=model.openingPositions??[];
 // Recheck actual postings, including edits, transfers and settlement legs.
 const setupDays=new Map(openings.filter(o=>o.setupObservation===true).map(o=>[o.positionId,o.asOf]));
 const balances=new Map(openings.map(opening=>[opening.positionId,mathFor(opening.positionId).units(opening.quantityExact)]));
 const timeline=includeTimeline?new Map(openings.map(opening=>[opening.positionId,{
  opening,days:[],journalIds:new Set(),missingBookingJournal:false,undatedOpening:false,
 }])):null;
 const priority=entry=>entry.legacyOpening?-2:entry.opening?.boundary==='start'?-1:0;
 validateFlatexOrderLinks(model,model.journalEntries??[]);
 const ordered=importedTransferOrder(model,[...(model.journalEntries||[])].sort((a,b)=>
  (a.date??'').localeCompare(b.date??'')||priority(a)-priority(b)||(a.sequence||0)-(b.sequence||0)));
 for(const entry of ordered){
  validateJournalEntry(entry);
  const touched=timeline?new Set():null;
  for(const posting of entry.postings){
   if(setupDays.has(posting.positionId))assertAfterSetup(entry.date,setupDays.get(posting.positionId));
   if(posting.quantityDeltaExact===null||posting.quantityDeltaExact===undefined)continue;
   if(!balances.has(posting.positionId))throw Error('Journal ohne dokumentierten Eröffnungsbestand.');
   const delta=mathFor(posting.positionId).units(posting.quantityDeltaExact);
   const balance=balances.get(posting.positionId)+delta;
   if(recomputeUncovered?.has(posting.positionId)){
    if(balance<0n&&delta<0n)posting.uncovered=true;else delete posting.uncovered;
   }
   if(balance<0n&&delta<0n&&!posting.uncovered)throw Error('Chronologischer Buchungsverlauf führt zu negativem Bestand.');
   balances.set(posting.positionId,balance);
   touched?.add(posting.positionId);
  }
  for(const positionId of touched??[]){
   const series=timeline.get(positionId),quantityExact=mathFor(positionId).exact(balances.get(positionId));
   series.journalIds.add(entry.id);
   if(entry.date===null){series.undatedOpening=true;continue;}
   const day=series.days.at(-1);
   if(day?.date===entry.date)day.quantityExact=quantityExact;
   else series.days.push({date:entry.date,quantityExact});
  }
 }
 if(timeline){
  for(const booking of model.bookings??[]){
   for(const positionId of [booking.positionId,booking.targetPositionId]){
    const series=timeline.get(positionId);
    if(series&&!series.journalIds.has(booking.journalEntryId??booking.id))series.missingBookingJournal=true;
   }
  }
 }
 const mismatches=[];
 for(const p of model.positions){
  const expected=balances.get(p.id);if(expected===undefined)continue;
  const math=mathFor(p.id);
  if(expected!==math.units(p.quantityExact??p.quantity))mismatches.push({positionId:p.id,expected:math.exact(expected),actual:String(p.quantityExact??p.quantity)});
 }
 const costs=(includeCosts||costPeriod||principalProofs.size)&&mismatches.length===0?
  fifoProjection(model,ordered,costPeriod,onLotUse,principalProofs):null;
 return {ok:mismatches.length===0,mismatches,timeline,costs:includeCosts||costPeriod?costs:null};
}

export function ledgerQuantityAudit(model,options){
 const {ok,mismatches}=replayJournalQuantities(model,options);
 return {ok,mismatches};
}

function applyFifoProjection(model,costs,positionIds){
 const affected=new Set(positionIds);
 for(const position of model.positions){
  if(!affected.has(position.id))continue;
  const projected=costs.get(position.id);
  if(!projected)continue;
  setBasis(position,projected.costBasisExact===null?null:units(projected.costBasisExact));
  position.realizedPnLExact=projected.realizedPnLExact;
  position.realizedPnLEUR=projected.realizedPnLExact===null?null:Number(projected.realizedPnLExact);
 }
}

/** Refresh a staged booking change using the source identities attached to the complete journal. */
export function applyJournalCostReplay(model,positionIds){
 if(!positionIds.length)return;
 const replay=replayJournalQuantities(model,{includeCosts:true});
 if(!replay.ok)throw Error('Journal und Bestände stimmen nicht überein. FIFO-Abgleich abgebrochen.');
 applyFifoProjection(model,replay.costs,positionIds);
}

/** Reprice legacy trade-only positions when original journal evidence is complete. */
export function restoreJournalCosts(model){
 const positions=new Set(model.positions.filter(p=>['stock','etf','fund'].includes(p.kind)&&!p.wallet?.enabled&&
  p.managementSource==='transactions'&&(p.costBasisExact!==null||p.realizedPnLExact!==null)).map(p=>p.id));
 if(!positions.size)return;
 const sales=new Set(),bookings=new Map(),unlinked=new Set();
 for(const booking of model.bookings){
  if(booking.journalEntryId){
   const id=booking.journalEntryId;
   bookings.set(id,bookings.has(id)?null:booking);
  }else unlinked.add(booking.positionId);
 }
 for(const positionId of unlinked)positions.delete(positionId);
 for(const entry of model.journalEntries){
  for(const post of entry.postings){
   if(!positions.has(post.positionId)||post.quantityDeltaExact==null)continue;
   const booking=bookings.get(entry.id);
   if(!['buy','sell'].includes(entry.type)||post.role!=='asset'||booking?.positionId!==post.positionId||
    booking.costsVerified===false||booking.netSettlement||booking.feeEUR==null||booking.taxEUR==null||
    booking.amountExactEUR==null||units(post.quantityDeltaExact)!==units(booking.quantityExact)*(entry.type==='buy'?1n:-1n)||
    units(post.amountBookEURExact)!==units(booking.amountExactEUR)*(entry.type==='buy'?1n:-1n)){
    positions.delete(post.positionId);
   }else if(entry.type==='sell')sales.add(post.positionId);
  }
 }
 const candidates=[...positions].filter(positionId=>sales.has(positionId));
 applyJournalCostReplay(model,candidates);
}

/** Rebuild only positions selected by a validated journal change. */
export function rebuildJournalPositions(model,positionIds,{allowUncovered=false}={}){
 const affected=new Set(positionIds),positions=new Map(model.positions.map(position=>[position.id,position]));
 const marked=allowUncovered?model.bookings.filter(b=>affected.has(b.positionId)||affected.has(b.cashPositionId)||affected.has(b.targetPositionId)): [];
 const owned=marked.filter(b=>sourceUnmodified(model,b));
 const {mismatches}=replayJournalQuantities(model,{recomputeUncovered:allowUncovered?affected:null});
 for(const {positionId,expected} of mismatches){
  if(!affected.has(positionId)||positions.get(positionId)?.wallet?.enabled){
   throw Error('Journaländerung betrifft einen Bestand außerhalb der bestätigten Auswahl.');
  }
  setQ(positions.get(positionId),units(expected));
 }
 for(const b of owned)b.importSource.ownedSnapshot=bookingOwnership(model,b);
 for(const b of marked)if(b.transferMatch)b.transferMatch.matchedOwnership=bookingOwnership(model,b);
 applyJournalCostReplay(model,positionIds);
}
function lastJournalDate(model,positionId){
 return (model.journalEntries||[]).filter(e=>e.postings.some(p=>p.positionId===positionId)).map(e=>e.date).sort().at(-1)||null;
}
function postingsFor(copy,p,kind,v,qty,fee,tax,fx,cash,linkedCash,previousQuantity){
 const postings=[],post=(role,value,position=null,delta=null)=>{
   const n=value===FX_UNKNOWN?FX_UNKNOWN:typeof value==='bigint'?value:units(value);
   postings.push({id:id(),role,positionId:position?.id??null,accountId:position?.accountId??null,quantityDeltaExact:delta==null?null:exact(delta),amountBookEURExact:n===FX_UNKNOWN?FX_UNKNOWN:exact(n)});
 };
 const charges=fee+tax;
 if(kind==='buy'||kind==='sell'){
   const side=kind==='buy'?1n:-1n;
   post('asset',cash===null?FX_UNKNOWN:side*cash,p,side*qty);
   const net=cash===null?FX_UNKNOWN:v.netSettlement?units(v.netSettlement.cashExact):kind==='buy'?-(cash+charges):cash-charges;
   post(linkedCash?'cash':'clearing',net,linkedCash,linkedCash?units(linkedCash.lastCashDeltaExact):null);
   if(v.netSettlement)post('unresolved-net-amount',-side*cash-units(v.netSettlement.cashExact));
   if(fee)post('fee',fee);
   if(tax)post('tax',tax);
 }else if(kind==='fee'&&p.kind==='crypto'){
   post('asset-fee',zero,p,-qty);post('unpriced-fee',zero);
 }else if(['deposit','withdraw','dividend','interest','fee','tax'].includes(kind)){
   const sign=['deposit','dividend','interest'].includes(kind)?1n:-1n;
   const amt=fx===null?FX_UNKNOWN:mul(qty,fx)*sign;
   post('cash',amt,p,sign*qty);
   post(kind==='deposit'||kind==='withdraw'?'external-clearing':kind==='fee'?'fee':kind==='tax'?'tax':'income',amt===FX_UNKNOWN?FX_UNKNOWN:-amt);
 }else if(kind==='transfer'){
   const target=copy.positions.find(x=>x.id===v.targetPositionId);
   post('transfer-out',cash===null?FX_UNKNOWN:-cash,p,-qty);
   post('transfer-in',cash===null?FX_UNKNOWN:cash,target,v.krakenFiatExchange?units(v.targetQuantity):qty);
 }else if(kind==='swap'||kind==='merger'){
   const target=copy.positions.find(x=>x.id===v.targetPositionId);
   post('nonmonetary-out',zero,p,-qty);
   post('nonmonetary-in',zero,target,units(v.targetQuantity));
 }else {
   // Corporate actions, manual adjustments and in-kind movements are zero-book-value
   // postings until an independent fair market valuation exists.
   post('nonmonetary',zero,p,q(p)-previousQuantity);
 }
 const entry={id:v.id??id(),type:kind,date:v.date,recordedAt:new Date().toISOString(),
  sequence:nextJournalSequence(copy),postings,
  cashPositionId:linkedCash?.id||null,
  ...(v.opening?{opening:structuredClone(v.opening)}:{}),
  ...(v.netSettlement?{netSettlementId:v.netSettlement.id}:{}),
  ...(cash===null&&kind==='transfer'?{nativeCurrency:'USD'}:{}),
  status:v.krakenFiatExchange?KRAKEN_FIAT_EXCHANGE:cash===null&&['buy','sell'].includes(kind)?UNPRICED_KRAKEN_BUY:
   fx===null&&!v.opening&&p.kind==='cash'&&['deposit','withdraw','interest','fee'].includes(kind)?UNPRICED_KRAKEN_CASH:cash===null&&!v.opening?UNPRICED_USD_PRINCIPAL:v.netSettlement?'unresolved-net-settlement':kind==='fee'&&p.kind==='crypto'?'unpriced-asset-fee':['buy','sell'].includes(kind)&&!linkedCash?'unresolved-clearing':'recorded',
  source:'manual',...(v.krakenFiatExchange?{source:'kraken-uh03-v1',sourceTime:v.sourceTime,
   evidenceIds:[v.krakenFiatExchange.feeId],krakenFiatExchange:structuredClone(v.krakenFiatExchange)}:{})};
 return validateJournalEntry(entry);
}
// Append-only staging. Positions and opening snapshots can change. Prior
// events are read by replay, never edited by an append. Keep their arrays
// detached so a failed source group cannot leave a partial posting behind.
export function transactionAppendDraft(model){
 return {...model,positions:structuredClone(model.positions),
  openingPositions:(model.openingPositions??[]).map(o=>({...o})),
  bookings:[...model.bookings],journalEntries:[...(model.journalEntries??[])],
  externalCashFlows:[...(model.externalCashFlows??[])]};
}

/**
 * Atomic journal operation. Chronological appends are the default. Exact flatex
 * EUR cash reimports may use the original date and still have to pass replay.
 * @param {object} model
 * @param {object} input
 * @returns {Transaction}
 */
export function executeTransaction(model,input,options){
 return appendTransaction(model,input,structuredClone,options);
}

export function appendCSVTransaction(model,input,options){
 return appendTransaction(model,input,transactionAppendDraft,options);
}

function appendTransaction(model,input,copyDraft,{sonicPayment=null,sourceQualifiedUSDPrincipal=false,sourceQualifiedKrakenBuy=false,sourceQualifiedKrakenCash=false,verifiedCashReimport=false,ledgerSupplement=false,sourceQualifiedKrakenMixedAllocation=false,sourceQualifiedKrakenFiatExchange=false}={}){
 if(!TX_TYPES[input?.type]||input.type==='flatex_cancellation')throw Error('Buchungstyp wird nicht unterstützt.');
 if(!dateOk(input.date))throw Error('Ungültiges Datum.');
 // A form's FX text is never permission to bypass historical FX/fee evidence.
 // Only the complete native source orchestration may request this bounded mode.
 if(input.fxRate===FX_UNKNOWN&&sourceQualifiedUSDPrincipal!==true&&sourceQualifiedKrakenBuy!==true&&sourceQualifiedKrakenCash!==true)
  throw Error('Bitte eine gültige Zahl als historischen Wechselkurs eingeben.');
 const copy=copyDraft(model),p=pos(copy,input.positionId),kind=input.type,previousIsin=p.isin;
 if(input.opening){
  if(!['deposit','deliver_in'].includes(kind)||(kind==='deposit')!==(p.kind==='cash')||q(p)!==0n||
   input.cashPositionId||input.targetPositionId||copy.journalEntries.some(e=>e.postings.some(post=>post.positionId===p.id)))
   throw Error('Eröffnung benötigt eine neue Position ohne Buchungen oder Gegenkonto.');
 }
 captureOpenings(copy,{preserveExisting:Boolean(input.opening)});
 const affected=[p.id,input.targetPositionId,input.cashPositionId].filter(Boolean);
 for(const row of copy.openingPositions){
  if(row.setupObservation===true&&affected.includes(row.positionId))assertAfterSetup(input.date,row.asOf);
 }
 const earlierCash=verifiedCashReimport&&p.kind==='cash'&&p.currency==='EUR'&&affected.length===1&&!input.opening&&
  ['deposit','withdraw','dividend','interest','fee','tax'].includes(kind);
 // A scoped Ledger supplement has already proved the balance before
 // its insertion. The full journal replay below still checks every debit.
 const earlierLedger=ledgerSupplement&&copyDraft===transactionAppendDraft&&p.kind==='crypto'&&
  affected.length===1&&!input.opening&&['deliver_in','deliver_out','fee'].includes(kind);
 for(const positionId of affected){
  const last=lastJournalDate(copy,positionId);
  if(!earlierCash&&!earlierLedger&&last&&input.date<last)throw Error('Rückdatierte Buchung vor einem bereits verbuchten Vorgang: bitte zuerst die Chronologie klären.');
 }
 const qty=amount(input.quantity??0),prev=q(p),fee=amount(input.feeEUR??0),tax=amount(input.taxEUR??0);
 // No mixed stock-and-cash corporate action ledger exists yet. Never silently
 // ignore a separately specified broker cash settlement on conversion/split.
 if(['split','swap','merger'].includes(kind)&&input.cashInLieuEUR!=null&&
    amount(input.cashInLieuEUR)>0n)
   throw Error('Barabfindung/Barausgleich wird bei dieser Kapitalmaßnahme nicht automatisch gebucht. Brokerabrechnung separat prüfen.');
 if((fee>0n||tax>0n)&&!['buy','sell'].includes(kind))throw Error('Nebenkosten für diesen Vorgang bitte separat als Gebühren-/Steuerbuchung erfassen.');
 if(p.kind==='cash'&&['buy','sell'].includes(kind))throw Error('Geldkonten über Ein-/Auszahlung oder Transfer buchen, nicht als Wertpapier kaufen/verkaufen.');
 const cashTransfer=kind==='transfer'&&p.kind==='cash';
 const krakenFiatExchange=input.krakenFiatExchange;
 const targetExchange=krakenFiatExchange?checkTarget(copy,p,input.targetPositionId):null;
 if(krakenFiatExchange&&(!sourceQualifiedKrakenFiatExchange||!cashTransfer||input.opening||input.cashPositionId||input.netSettlement||
  targetExchange.kind!=='cash'||p.providerId!==targetExchange.providerId||p.accountId===targetExchange.accountId||
  [p.currency,targetExchange.currency].sort().join(',')!=='EUR,USD'||[p,targetExchange].some(x=>x.wallet?.enabled||
   x.managementSource==='wallet'||x.representedByPositionId||basis(x)!==null||x.realizedPnLExact!=null||x.realizedPnLEUR!=null||
   !copy.accounts.some(a=>a.id===x.accountId&&a.providerId===p.providerId&&a.currency===x.currency))))
  throw Error('Kraken-EUR/USD-Umtausch benötigt zwei belegte eigene Spot-Geldbereiche.');
 const nativeBuy=input.tradeAmountUSDExact!==undefined;
 if(nativeBuy&&(!sourceQualifiedKrakenBuy||!(input.nativeLedgerUSD?['buy','sell'].includes(kind):kind==='buy'&&p.symbol==='ETH')||
  p.kind!=='crypto'||p.currency!=='EUR'||
  fee!==0n||tax!==0n||!input.cashPositionId||input.netSettlement||input.tradeAmountEURExact!==undefined))
  throw Error('Nativer USD-Kauf benötigt einen abgeglichenen Kraken-Ausführungsbeleg.');
 const unpricedBuy=nativeBuy&&input.fxRate===FX_UNKNOWN;
 const unpricedCash=sourceQualifiedKrakenCash&&p.kind==='cash'&&p.currency==='USD'&&
  ['deposit','withdraw','interest','fee'].includes(kind)&&input.fxRate===FX_UNKNOWN;
 const unpriced=cashTransfer&&p.currency==='USD'&&input.fxRate===FX_UNKNOWN;
 // A transfer of money is valued by its native amount and historical FX alone.
 const unitPrice=(cashTransfer&&!unpriced||input.opening&&kind==='deposit')?units(1):amount(input.unitPrice??p.price);
 if(unpriced){
  const t=checkTarget(copy,p,input.targetPositionId);
  if(t.kind!=='cash'||t.currency!=='USD'||t.providerId!==p.providerId||t.accountId===p.accountId||unitPrice!==units(1)||String(input.feeEUR)!=='0'||String(input.taxEUR)!=='0'||words(input.fxSource)||words(input.fxRateDate)||[p,t].some(x=>!nativeUSDPrice(x,sourceQualifiedKrakenMixedAllocation)||[x.costBasisExact,x.costBasisEUR,x.realizedPnLExact,x.realizedPnLEUR].some(v=>v!=null)))throw Error('Unbewerteter USD-Transfer benötigt zwei eigene USD-Geldbereiche ohne Kosten-/Ergebnisannahme.');
 }
 const fraction=fractionalSale(copy,p,kind,input,qty,prev,unitPrice,fee,tax);
 const fx=krakenFiatExchange||unpriced||unpricedBuy||unpricedCash?null:nativeBuy?amount(input.fxRate,1n):fraction?fraction.fx:p.currency==='EUR'?units(1):input.opening&&kind==='deliver_in'?null:input.fxRate==null||input.fxRate===''?(()=>{throw Error('Bitte eine gültige Zahl als historischen Wechselkurs eingeben.');})():amount(input.fxRate,1n);
 if(input.tradeAmountEURExact!==undefined&&(!['buy','sell'].includes(kind)||p.currency!=='EUR'))throw Error('Exakter Ausführungsbetrag benötigt einen EUR-Kauf oder -Verkauf.');
 const nativeGross=nativeBuy?amount(input.tradeAmountUSDExact,1n):mul(qty,unitPrice);
 const cash=krakenFiatExchange?(p.currency==='EUR'?qty:amount(input.targetQuantity,1n)):
  unpriced||unpricedBuy||unpricedCash||input.opening&&kind==='deliver_in'?null:fraction?fraction.euroGross:input.tradeAmountEURExact===undefined?mul(nativeGross,fx):amount(input.tradeAmountEURExact,1n);
 const b=basis(p);let changed=false,linkedCash=null;
 const net=input.netSettlement;
 if(net){
  validateNetSettlement(net);
  if(!['buy','sell'].includes(kind)||kind!==net.type||input.date!==net.date||p.currency!=='EUR'||p.isin!==net.isin||units(net.quantityExact)!==qty||units(net.grossExact)!==cash||units(net.unitPriceExact)!==unitPrice||!input.cashPositionId||fee!==0n||tax!==0n||b!==null||p.realizedPnLExact!=null||p.realizedPnLEUR!=null)throw Error('Belegter Nettocash erfordert EUR-Paar mit unbekannten Kosten ohne geschützte Kostenbasis.');
 }
 if(['buy','sell'].includes(kind)&&input.cashPositionId){
   linkedCash=pos(copy,input.cashPositionId);
   if(linkedCash.id===p.id||linkedCash.kind!=='cash'||(nativeBuy?linkedCash.currency!=='USD'||linkedCash.providerId!==p.providerId:!['EUR',p.currency].includes(linkedCash.currency)))throw Error('Ein passendes Verrechnungskonto in EUR oder Handelswährung wählen.');
   if(net&&(linkedCash.currency!=='EUR'||linkedCash.providerId!==p.providerId||linkedCash.accountId===p.accountId))throw Error('EUR-Nettocash benötigt getrenntes eigenes Konto beim selben Anbieter.');
   const side=kind==='buy'?-1n:1n;
   // Preserve the exact native principal. Only EUR-denominated charges need
   // conversion when settling in the trading currency.
   const cashChange=nativeBuy?side*nativeGross:linkedCash.currency==='EUR'
     ? (net?units(net.cashExact):side*cash-fee-tax)
     : side*nativeGross-div(fee+tax,fx);
   if(q(linkedCash)+cashChange<0n)throw Error('Verrechnungskonto hat nicht genügend Guthaben.');
   linkedCash.lastCashDeltaExact=exact(cashChange);
   setQ(linkedCash,q(linkedCash)+cashChange);
   linkedCash.managementSource='transactions';
 }
 const positive=()=>{if(qty<=0n)throw Error('Menge muss positiv sein.');};
 const enough=()=>{if(qty>prev)throw Error('Abgang übersteigt den Bestand.');};
 switch(kind){
 case 'buy':positive();setQ(p,prev+qty);setBasis(p,cash===null?null:prev===0n?cash+fee+tax:b==null?null:b+cash+fee+tax);changed=true;break;
 case 'sell':positive();enough();setQ(p,prev-qty);changed=true;break;
 case 'deposit':case 'withdraw':case 'dividend':case 'interest':case 'fee':case 'tax':
   if(kind==='fee'&&p.kind==='crypto'){positive();enough();setQ(p,prev-qty);setBasis(p,null);changed=true;break;}
   if(p.kind!=='cash')throw Error('Geldbewegungen benötigen eine manuelle Guthabenposition.');
   positive();if(kind==='deposit'||kind==='dividend'||kind==='interest')setQ(p,prev+qty);else {enough();setQ(p,prev-qty);}
   // Fiat money is not treated as investment cost basis or market profit.
   changed=true;break;
 case 'deliver_in':case 'reward':case 'airdrop':case 'adjust':
   positive();setQ(p,prev+qty);setBasis(p,null);changed=true;break;
 case 'deliver_out':positive();enough();setQ(p,prev-qty);if(p.kind==='cash')setBasis(p,null);changed=true;break;
 case 'transfer':{
   positive();enough();const target=checkTarget(copy,p,input.targetPositionId);
   if(!krakenFiatExchange&&(assetKey(p)!==assetKey(target)||p.currency!==target.currency))throw Error('Interner Transfer erfordert dasselbe Asset und dieselbe Währung.');
   if(target.wallet?.enabled)throw Error('Automatisches Wallet-Ziel ist nicht manuell veränderbar.');
   const targetBasisBefore=basisBeforeReceipt(target);
   setQ(p,prev-qty);setQ(target,q(target)+(krakenFiatExchange?amount(input.targetQuantity,1n):qty));
   if(p.kind==='cash'){
    const taken=b===null||prev===0n?null:proportional(b,qty,prev);
    setBasis(p,taken===null?null:b-taken);
    setBasis(target,taken===null||targetBasisBefore===null?null:targetBasisBefore+taken);
   }
   changed=true;break;}
 case 'correction':{
   const replacement=amount(input.targetQuantity??input.quantity);
   setQ(p,replacement);setBasis(p,null);changed=true;break;}
 case 'split':{
   if(p.kind==='cash')throw Error('Aktiensplit ist auf einem Geldkonto nicht zulässig.');
   const numer=amount(input.ratioNumerator??input.quantity,1n),denom=amount(input.ratioDenominator??1,1n);
   const next=proportional(prev,numer,denom);
   if(prev>0n&&next===0n)
     throw Error('Reverse Split würde einen Kleinstbestand auf null runden. Barabfindung und Brokerabrechnung separat prüfen.');
   setQ(p,next);
   // Adjust quote mechanically only; do not present this as a new live market quote.
   const newPrice=proportional(units(p.priceExact??p.price),denom,numer);
   p.price=Number(exact(newPrice));p.priceExact=exact(newPrice);p.updatedAt=null;p.priceStatus='rechnerisch nach Split angepasst';
   changed=true;break;}
 case 'swap':case 'merger':{
   positive();enough();const target=checkTarget(copy,p,input.targetPositionId),out=amount(input.targetQuantity,1n);
   if(p.kind==='cash'||target.kind==='cash')
     throw Error('Ein Umtausch mit Geldkonto benötigt nachvollziehbare Kauf-/Verkaufs- und Geldbuchungen; kein bargeldloser Token-Swap.');
   setQ(p,prev-qty);setQ(target,q(target)+out);
   // No assumed tax treatment on conversions or mergers.
   changed=true;break;}
 case 'ticker_change':{const ticker=words(input.newSymbol,32).toUpperCase();if(!/^[A-Z0-9._-]{1,32}$/.test(ticker))throw Error('Neuer Ticker fehlt.');p.symbol=ticker;changed=true;break;}
 case 'isin_change':{const isin=words(input.newIsin,20).toUpperCase();if(!/^[A-Z]{2}[A-Z0-9]{10}$/.test(isin))throw Error('Neue ISIN ungültig.');p.isin=isin;changed=true;break;}
 case 'delist':p.priceStatus='Delisting – letzten Kurs prüfen';p.updatedAt=null;changed=true;break;
 default:throw Error('Unbekannte Buchung.');
 }
 if(!changed)throw Error('Keine Änderung.');
 p.managementSource='transactions';if(['transfer','swap','merger'].includes(kind))copy.positions.find(x=>x.id===input.targetPositionId).managementSource='transactions';
 if(net){setBasis(p,null);p.realizedPnLExact=null;p.realizedPnLEUR=null;}
 if(input.opening){
  const terms=openingTerms(input.opening);
  input={...input,unitPrice:kind==='deposit'?1:0,opening:kind==='deposit'?{...terms,marketValueEURExact:exact(mul(qty,fx))}:terms};
 }
 const entry=remember(copy,p,cashTransfer?{...input,unitPrice:1}:fraction?{...input,unitPrice:exact(unitPrice),fxSource:fraction.source??input.fxSource,fxRateDate:fraction.source?input.date:input.fxRateDate}:input,qty,fee,tax,fx,cash);
 if(input.opening){entry.opening=structuredClone(input.opening);entry.external=true;}
 if(unpriced||krakenFiatExchange){entry.taxEUR=null;entry.costsVerified=false;}
 if(net){entry.netSettlement=structuredClone(net);entry.feeEUR=null;entry.taxEUR=null;entry.costsVerified=false;copy.version=Math.max(copy.version,5);}
 if(kind==='fee'&&p.kind==='crypto'){entry.amountEUR=null;entry.amountExactEUR=null;entry.unitPrice=null;entry.feeEUR=null;entry.taxEUR=null;entry.costsVerified=false;}
 if(kind==='transfer'||kind==='swap'||kind==='merger')entry.targetQuantityExact=kind==='transfer'&&!krakenFiatExchange?exact(qty):exact(amount(input.targetQuantity,1n));
 if(kind==='split'){entry.ratioNumerator=String(input.ratioNumerator??input.quantity);entry.ratioDenominator=String(input.ratioDenominator??1);}
 if(kind==='correction')entry.targetQuantityExact=exact(amount(input.targetQuantity??input.quantity));
 if(kind==='ticker_change')entry.newSymbol=p.symbol;
 if(kind==='isin_change')entry.newIsin=p.isin;
 copy.journalEntries??=[];
 const journal=postingsFor(copy,p,kind,input,qty,fee,tax,fx,cash,linkedCash,prev);
 if(kind==='isin_change'&&previousIsin)journal.previousIsin=previousIsin;
 copy.journalEntries.push(journal);
 entry.journalEntryId=journal.id;
 entry.cashPositionId=journal.cashPositionId;
 entry.reconciliationStatus=journal.status;
 // Same-day follow-ups must already carry their chain proof during the first
 // replay. A provisional ordinary transfer would invalidate the protected lot.
 if(sonicPayment){
  if(kind!=='transfer'||fee||tax||cash||linkedCash)throw Error('Sonic-Principal: ungültiger Transfer.');
  Object.assign(entry,{unitPrice:null,fxRate:null,amountEUR:null,amountExactEUR:null,costsVerified:false,reconciliationStatus:SONIC_PRINCIPAL});
  Object.assign(journal,{status:SONIC_PRINCIPAL,source:SONIC_PRINCIPAL,
   evidenceIds:sonicPayment.evidenceIds,sonicPrincipal:sonicPayment.proof});
  for(const posting of journal.postings)posting.amountBookEURExact=FX_UNKNOWN;
 }
 if(linkedCash)delete linkedCash.lastCashDeltaExact;
 if(input.opening||['deposit','withdraw'].includes(kind)){
   copy.externalCashFlows??=[];
   // Positive net flow denotes new money entering the portfolio.
   const value=input.opening?input.opening.marketValueEURExact:unpricedCash?null:exact(kind==='deposit'?mul(qty,fx):-mul(qty,fx));
   copy.externalCashFlows.push({id:entry.id,date:input.date,amountEUR:value===null?null:Number(value),amountExactEUR:value});
 }
 const useFifo=!net&&p.kind!=='cash'&&(Boolean(input.opening)||['sell','transfer','swap','merger','deliver_out'].includes(kind));
 const audit=replayJournalQuantities(copy,{pendingUSDJournalId:unpriced||unpricedBuy||unpricedCash?journal.id:null,includeCosts:useFifo});
 if(!audit.ok)throw Error('Journal und Bestände stimmen nicht überein. Buchung abgebrochen.');
 if(audit.costs)applyFifoProjection(copy,audit.costs,[p.id,input.targetPositionId]);
 validateUnpricedUSDTransfers(copy,{pendingJournalId:unpriced||unpricedBuy||unpricedCash?journal.id:null});
 // Commit validated changes while preserving references used by currently open dialogs.
 const originals=new Map(model.positions.map(p=>[p.id,p]));
 copy.positions=copy.positions.map(p=>{const original=originals.get(p.id);if(!original)return p;Object.assign(original,p);return original;});
 Object.assign(model,copy);
 return entry;
}

/** Apply a qualified native reversal as the exact inverse of its source journal. */
export function appendFlatexCancellation(draft,original,entry,proof){
 const p=pos(draft,original.positionId),cash=pos(draft,original.cashPositionId);
 const touched=new Set([p.id,cash.id]);
 if(proof.date<entry.date||draft.journalEntries.some(j=>j.id!==entry.id&&j.date>=entry.date&&
  (j.date>entry.date||j.sequence>entry.sequence)&&j.postings.some(post=>touched.has(post.positionId)))||
  draft.snapshots.some(s=>s.date>=proof.date&&s.byPosition&&[...touched].some(id=>Object.hasOwn(s.byPosition,id)))){
  throw Error('Storno nur nach dem Original ohne spätere Bewegungen oder betroffene Referenzstände übernehmen.');
 }
 const postings=entry.postings.map(post=>({...post,id:id(),
  quantityDeltaExact:post.quantityDeltaExact===null?null:exact(-units(post.quantityDeltaExact)),
  amountBookEURExact:exact(-units(post.amountBookEURExact))}));
 const following=postings.filter(post=>post.positionId).map(post=>{
  const position=pos(draft,post.positionId),next=q(position)+units(post.quantityDeltaExact);
  if(next<0n)throw Error('Storno führt zu einem negativen Bestand.');
  return {position,next};
 });
 const type='flatex_cancellation',date=proof.date;
 const journal=validateJournalEntry({id:id(),type,date,recordedAt:new Date().toISOString(),
  sequence:nextJournalSequence(draft),postings,cashPositionId:cash.id,status:'recorded',source:'csv'});
 const booking=remember(draft,p,{type,date,unitPrice:0,notes:'Storno zur Flatex-Order '+original.netSettlement.orderReference},
  units(original.quantityExact),0n,0n,SCALE,null);
 Object.assign(booking,{feeEUR:null,taxEUR:null,costsVerified:false,journalEntryId:journal.id,cashPositionId:cash.id,
  flatexCancellation:structuredClone(proof)});
 for(const {position,next} of following)setQ(position,next);
 draft.journalEntries.push(journal);
 return booking;
}

// Explicit classification of existing cash movements. This never replays a
// transfer or changes numerical postings, positions, openings or snapshots.
function transferEvidence(model,b,matched=false){
 if(!b||!['withdraw','deposit'].includes(b.type))throw Error('Ein- und Ausgang müssen vorhandene Geldbewegungen sein.');
 const p=model.positions.find(p=>p.id===b.positionId);
 if(!p||p.kind!=='cash'||p.wallet?.enabled||!p.accountId||b.accountId!==p.accountId||!model.accounts.some(a=>a.id===p.accountId&&a.providerId===p.providerId))throw Error('Eigenes Geldkonto nicht eindeutig belegt.');
 if(b.opening)throw Error('Eine Eröffnung kann keinem Transfer zugeordnet werden.');
 if(!matched&&b.transferMatch)throw Error('Bewegung ist bereits zugeordnet.');
 if(!matched&&b.external!==true)throw Error('Externe Ausgangsklassifikation nicht eindeutig belegt.');
 if(b.feeEUR==null||b.taxEUR==null||units(b.feeEUR)!==0n||units(b.taxEUR)!==0n)throw Error('Gebühren oder Abzüge unbekannt oder nicht separat belegt. Zuerst prüfen.');
 const entry=model.journalEntries?.find(e=>e.id===b.journalEntryId);
 if(!entry||entry.type!==b.type||entry.date!==b.date||entry.postings.length!==2)throw Error('Eindeutiger Journalbeleg fehlt.');
 validateJournalEntry(entry);
 const cash=entry.postings.find(x=>x.role==='cash'&&x.positionId===p.id),clearing=entry.postings.find(x=>x.role===(matched?'transfer-clearing':'external-clearing')&&x.positionId==null);
 const quantity=units(b.quantityExact??b.quantity),sign=b.type==='withdraw'?-1n:1n;
 if(quantity<=0n||!cash||!clearing||units(cash.quantityDeltaExact)!==quantity*sign||units(cash.amountBookEURExact)!==sign*units(b.amountExactEUR??b.amountEUR))throw Error('Buchung und Journalbetrag widersprechen sich.');
 const flows=matched?[b.transferMatch?.originalFlow]:(model.externalCashFlows||[]).filter(f=>f.id===b.id);
 if(flows.length!==1||!flows[0]||flows[0].id!==b.id||flows[0].date!==b.date||!Number.isFinite(flows[0].amountEUR)||Number(exact(units(flows[0].amountExactEUR??flows[0].amountEUR)))!==flows[0].amountEUR||units(flows[0].amountExactEUR??flows[0].amountEUR)!==units(cash.amountBookEURExact))throw Error('Passender externer Geldfluss fehlt oder widerspricht dem Beleg.');
 return {booking:b,position:p,entry,clearing,quantity,flow:flows[0]};
}
export function previewTransferMatch(model,outgoingId,incomingIds){
 if(Array.isArray(incomingIds))incomingIds=[...incomingIds].sort();
 const reasons=[];let out=null,ins=[];
 try{
  if(!Array.isArray(incomingIds)||incomingIds.length<1||incomingIds.length>12||new Set(incomingIds).size!==incomingIds.length||incomingIds.includes(outgoingId))throw Error('Einen Ausgang und bis zu zwölf unterschiedliche Eingänge auswählen.');
  out=transferEvidence(model,model.bookings.find(b=>b.id===outgoingId));
  if(out.booking.type!=='withdraw')throw Error('Ausgang muss eine Auszahlung sein.');
  ins=incomingIds.map(id=>transferEvidence(model,model.bookings.find(b=>b.id===id)));
  for(const x of ins){
   if(x.booking.type!=='deposit'||x.position.accountId===out.position.accountId)throw Error('Eingang muss auf einem anderen eigenen Konto liegen.');
   if(x.position.currency!==out.position.currency)throw Error('Währungswechsel benötigt zusätzliche FX-Belege; keine automatische Zuordnung.');
   if(Math.abs(Date.parse(x.booking.date)-Date.parse(out.booking.date))>7*864e5)throw Error('Buchungsdaten liegen mehr als sieben Tage auseinander. Valuta/Belege separat prüfen.');
  }
  if(ins.reduce((n,x)=>n+x.quantity,0n)!==out.quantity)throw Error('Gesamtmenge stimmt nicht überein. Fehlenden Teilbetrag oder Gebühren prüfen.');
  if(!ledgerQuantityAudit(model).ok)throw Error('Journal und Bestände widersprechen sich.');
 }catch(e){reasons.push(e.message);}
 const selected=[out,...ins].filter(Boolean);
 const fingerprint=sourceDigest(JSON.stringify(selected.map(x=>[bookingOwnership(model,x.booking),x.position.accountId,x.position.currency,x.flow])));
 return {ready:reasons.length===0,reasons,fingerprint,outgoingId,incomingIds:Array.isArray(incomingIds)?[...incomingIds]:[],currency:out?.position.currency??null,
  quantityExact:out?exact(out.quantity):null,incomingQuantityExact:ins.length?exact(ins.reduce((n,x)=>n+x.quantity,0n)):null};
}
export function confirmTransferMatch(model,{outgoingId,incomingIds,reference,confirmed,fingerprint}){
 if(Array.isArray(incomingIds))incomingIds=[...incomingIds].sort();
 const ref=words(reference,180);if(!confirmed||!ref)throw Error('Belegreferenz und ausdrückliche Bestätigung beider eigenen Konten fehlen.');
 const existing=model.bookings.find(b=>b.id===outgoingId)?.transferMatch;
 if(existing&&existing.reference===ref&&JSON.stringify([...existing.incomingIds].sort())===JSON.stringify(incomingIds)){validateTransferMatches(model);return {changed:false,id:existing.id};}
 const preview=previewTransferMatch(model,outgoingId,incomingIds);
 if(!preview.ready)throw Error(preview.reasons.join(' '));
 if(preview.fingerprint!==fingerprint)throw Error('Bewegungen seit der Vorschau geändert. Neu prüfen.');
 const draft=structuredClone(model),ids=[outgoingId,...incomingIds],matchId='tm-'+sourceDigest(JSON.stringify([outgoingId,incomingIds,ref]));
 for(const bid of ids){
  const b=draft.bookings.find(b=>b.id===bid),e=transferEvidence(draft,b);
  b.transferMatch={version:1,id:matchId,outgoingId,incomingIds:[...incomingIds],reference:ref,confirmedAt:new Date().toISOString(),originalFlow:{id:e.flow.id,date:e.flow.date,amountEUR:e.flow.amountEUR,amountExactEUR:e.flow.amountExactEUR??exact(units(e.flow.amountEUR))},originalFlowIndex:draft.externalCashFlows.findIndex(f=>f.id===bid),originalStatus:e.entry.status,originalOwnership:b.importSource?.ownership??null};
  e.clearing.role='transfer-clearing';e.entry.status='matched-internal-transfer';b.external=false;
  if(b.importSource)b.importSource.ownership='manual'; // preserve source identity and protect explicit user decision on reimport
  b.transferMatch.matchedOwnership=bookingOwnership(draft,b);
 }
 draft.externalCashFlows=draft.externalCashFlows.filter(f=>!ids.includes(f.id));
 validateTransferMatches(draft);Object.assign(model,draft);return {changed:true,id:matchId};
}
export function validateTransferMatches(model){
 const linked=new Set();
 for(const b of model.bookings||[]){
  const t=b.transferMatch;if(t==null)continue;
  if(!t||t.version!==1||typeof t.id!=='string'||t.id.length>100||!/^tm-[a-f0-9]{64}$/.test(t.id)||typeof t.reference!=='string'||!t.reference.trim()||t.reference.length>180||typeof t.confirmedAt!=='string'||!Number.isFinite(Date.parse(t.confirmedAt))||!Array.isArray(t.incomingIds)||t.incomingIds.length<1||t.incomingIds.length>12||new Set(t.incomingIds).size!==t.incomingIds.length||t.incomingIds.includes(t.outgoingId)||typeof t.matchedOwnership!=='string'||t.matchedOwnership.length>20000||!['imported','manual',null].includes(t.originalOwnership)||typeof t.originalStatus!=='string'||t.originalStatus.length>120)throw Error('Transferzuordnung im Backup ungültig.');
  const ids=[t.outgoingId,...t.incomingIds];if(!ids.includes(b.id)||!Number.isInteger(t.originalFlowIndex)||t.originalFlowIndex<0||t.originalFlowIndex>25000)throw Error('Transferzuordnung referenziert falsche Bewegung.');
  if((b.importSource?!['imported','manual'].includes(t.originalOwnership):t.originalOwnership!==null)||!t.originalStatus||t.originalStatus==='matched-internal-transfer')throw Error('Ursprüngliche Transferherkunft oder Journalstatus ungültig.');
  const evidence=transferEvidence(model,b,true);linked.add(evidence.entry.id);
  if(b.external!==false||evidence.entry.status!=='matched-internal-transfer'||model.externalCashFlows.some(f=>f.id===b.id))throw Error('Transferzuordnung widerspricht externer Geldfluss-Klassifikation.');
  for(const bid of ids){const other=model.bookings.find(x=>x.id===bid),o=other?.transferMatch;
   if(!o||o.id!==t.id||o.outgoingId!==t.outgoingId||JSON.stringify(o.incomingIds)!==JSON.stringify(t.incomingIds)||o.reference!==t.reference)throw Error('Transfergegenbuchung fehlt oder widerspricht der Zuordnung.');
   if((bid===t.outgoingId?'withdraw':'deposit')!==other.type)throw Error('Transfer-Richtung widersprüchlich.');
  }
  const out=transferEvidence(model,model.bookings.find(x=>x.id===t.outgoingId),true),ins=t.incomingIds.map(id=>transferEvidence(model,model.bookings.find(x=>x.id===id),true));
  if(ins.reduce((n,x)=>n+x.quantity,0n)!==out.quantity||ins.some(x=>x.position.accountId===out.position.accountId||x.position.currency!==out.position.currency||Math.abs(Date.parse(x.booking.date)-Date.parse(out.booking.date))>7*864e5))throw Error('Transferkonten, Beträge oder Zeitraum widersprüchlich.');
 }
 for(const e of model.journalEntries||[])if(e.status==='matched-internal-transfer'&&!linked.has(e.id))throw Error('Transferjournal ohne vollständige Zuordnung.');
 return model;
}
export function undoTransferMatch(model,matchId){
 validateTransferMatches(model);const selected=model.bookings.filter(b=>b.transferMatch?.id===matchId);if(!selected.length)return {changed:false};
 for(const b of selected)if(bookingOwnership(model,b)!==b.transferMatch.matchedOwnership)throw Error('Zugeordnete Bewegung nachträglich geändert. Aufheben zuerst fachlich prüfen.');
 const draft=structuredClone(model);
 for(const original of selected.sort((a,b)=>a.transferMatch.originalFlowIndex-b.transferMatch.originalFlowIndex)){const b=draft.bookings.find(x=>x.id===original.id),t=b.transferMatch,e=transferEvidence(draft,b,true);
  draft.externalCashFlows.splice(t.originalFlowIndex,0,structuredClone(t.originalFlow));e.clearing.role='external-clearing';e.entry.status=t.originalStatus;b.external=true;
  if(b.importSource)b.importSource.ownership=t.originalOwnership;delete b.transferMatch;
 }
 if(!ledgerQuantityAudit(draft).ok)throw Error('Journal und Bestände widersprechen sich.');
 Object.assign(model,draft);return {changed:true};
}
/** A snapshot taken while cash is in transit cannot prove portfolio returns. */
export function transferValuationIssue(model,snapshots=[]){
 try{validateTransferMatches(model);}catch{return 'Interne Transferzuordnung unvollständig oder widersprüchlich';}
 const groups=new Map();
 for(const b of model.bookings||[]){
  const id=b.transferMatch?.id??b.transferGroupId;
  if(!id)continue;
  const dates=groups.get(id)??[];dates.push(b.date);groups.set(id,dates);
 }
 for(const dates of groups.values()){dates.sort();if(snapshots.some(s=>s.date>=dates[0]&&s.date<dates.at(-1)))return 'Interner Transfer am Bewertungstag noch nicht abgeschlossen';}
 return null;
}
