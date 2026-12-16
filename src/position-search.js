/** Deterministic UI-only search/sort: never mutate persisted positions. */
import {units,exact,quantityMath} from './decimal.js';
import {signedPositionValueExact} from './fx-state.js';
import {automaticValuationConfirmed,hasMissingPositionValue} from './quote-quality.js';
export function searchAndSortPositions(positions,model,query='',order='value',valueEUR){
 const q=String(query).trim().toLocaleLowerCase('de');
 const providers=new Map((model.providers||[]).map(x=>[x.id,x.name]));
 const accounts=new Map((model.accounts||[]).map(x=>[x.id,x.name]));
 const matched=positions.filter(p=>!q||[p.name,p.isin,p.symbol,providers.get(p.providerId),accounts.get(p.accountId)]
  .some(x=>String(x||'').toLocaleLowerCase('de').includes(q)));
 const byName=(a,b)=>String(a.name).localeCompare(String(b.name),'de');
 const totals=new Map(),values=new Map();
 if(order==='kind'){
  for(const p of matched){
   const value=valueEUR(p);
   values.set(p,Number.isFinite(value)&&!hasMissingPositionValue(p)?value:-Infinity);
   if(Number.isFinite(value))totals.set(p.kind,(totals.get(p.kind)??0)+value);
  }
 }
 const compare=(a,b)=>{
  switch(order){
   case 'name':return byName(a,b);
   case 'provider':return String(providers.get(a.providerId)||'').localeCompare(String(providers.get(b.providerId)||''),'de')||byName(a,b);
   case 'kind':return (totals.get(b.kind)??-Infinity)-(totals.get(a.kind)??-Infinity)||String(a.kind).localeCompare(String(b.kind),'de')||values.get(b)-values.get(a)||byName(a,b);
   case 'freshness':return (Date.parse(b.quoteAsOf)||0)-(Date.parse(a.quoteAsOf)||0)||byName(a,b);
   default:return valueEUR(b)-valueEUR(a)||byName(a,b);
  }
 };
 return matched.slice().sort(compare);
}

// A visibility decision only. Unknown valuation, opening gaps, liabilities,
// stale prices and unexplained differences always remain inspectable.
export function belowActiveMinimum(p,now=Date.now()){
 if(!['etf','stock','fund','crypto','cash'].includes(p.kind)||!p.currency||
    p.valuationMode==='excluded'||p.valuationMode==='liability'||p.representedByPositionId||p.cashOpenFrom)return false;
 try{
  if(quantityMath(p.wallet).units(p.quantityExact??p.quantity)<=0n||units(p.priceExact??p.price)<=0n)return false;
  if(p.priceExact!=null&&p.price!=null&&Number(p.priceExact)!==Number(p.price))return false;
  if(p.kind==='cash'&&units(p.priceExact??p.price)!==units('1'))return false;
  const manual=p.quoteSource==='Manuelle Eingabe'&&p.priceStatus==='Manuell angegebener Kurs'&&
   p.kind!=='cash'&&p.currency==='EUR'&&Date.parse(p.quoteAsOf)<=now&&now-Date.parse(p.quoteAsOf)<=7*864e5;
  if(!manual&&!automaticValuationConfirmed(p,now))return false;
  const value=signedPositionValueExact(p);
  return value!==null&&units(value)>=0n&&units(value)<units(p.kind==='cash'?'0.01':'1');
 }catch{return false;}
}

/** Only the primary list is scoped. Never use this for valuation or import identity. */
export function positionListScope(positions,{includeArchived=false,view=includeArchived?'all':'active',now=Date.now()}={}){
 if(!['active','archived','all'].includes(view))throw Error('Ungültige Positionsansicht.');
 return positions.filter(p=>view==='all'||(view==='archived'?p.archived===true:p.archived!==true&&!belowActiveMinimum(p,now)));
}

/** Session-only list filter. Never use its output for totals or economic actions. */
export function positionValueThreshold(raw=''){
 const text=String(raw).trim();
 if(!text)return '0';
 if(text.length>60||!/^\d+(?:[.,]\d{0,18})?$/.test(text))throw Error('Bitte einen nicht negativen EUR-Betrag mit höchstens 18 Nachkommastellen eingeben.');
 return exact(units(text.replace(',','.')));
}
export function filterSmallPositionValues(positions,threshold='0'){
 const limit=units(positionValueThreshold(threshold));
 if(limit===0n)return positions.slice();
 return positions.filter(p=>{
  // An excluded contribution, liability or unknown valuation is never dust.
  if(p.valuationMode==='excluded'||p.valuationMode==='liability'||hasMissingPositionValue(p))return true;
  try{const value=signedPositionValueExact(p);return value===null||units(value)<0n||units(value)>=limit;}
  catch{return true;}
 });
}
