/** Bounded price retention in the EXISTING priceHistories record, never a second store. */
import {units} from './decimal.js';
import {sourceDigest} from './import-identity.js';
import {enhanceKnownReferenceListing} from './reference-listings.js';
import {validateImportedPriceHistory} from './historical-csv.js';
export function historyIdentity(position){
 const p=enhanceKnownReferenceListing(position);
 return sourceDigest(JSON.stringify([p.kind,p.isin||'',p.symbol||'',p.exchange||'',p.mic||'',p.currency,p.coinId||'',p.eodhdSymbol||'',p.fmpSymbol||'',p.wallet?.chain||'',p.wallet?.contract||'']));
}
export function retainedHistoryDraft(model,positionId,history,{rightsConfirmed=false,replace=false}={}){
 if(!rightsConfirmed)throw Error('Bitte bestätigen, dass du diese Kursdaten lokal speichern darfst.');
 const p=model.positions.find(p=>p.id===positionId);if(!p)throw Error('Position nicht mehr vorhanden.');
 const provider=/^EODHD/.test(history.source)?'eodhd':/^Twelve Data/.test(history.source)?'twelve':/^Financial Modeling Prep/.test(history.source)?'fmp':/^Alpha Vantage/.test(history.source)?'alpha':/^Marketstack/.test(history.source)?'marketstack':/^CoinGecko/.test(history.source)?'coingecko':/^CoinPaprika/.test(history.source)?'coinpaprika':null;
 if(!provider)throw Error('Diese Kursquelle kann nicht als Anbieterhistorie gespeichert werden.');
 const incoming=validateImportedPriceHistory({...history,priceType:p.kind==='crypto'?'crypto-daily':'close',provenance:{schema:1,provider,identity:historyIdentity(p),retention:'user-confirmed'}},p);
 const old=model.priceHistories?.[positionId];
 if(old){
  const compatible=old.provenance?.identity===incoming.provenance.identity&&old.provenance?.provider===provider&&old.priceType===incoming.priceType&&old.currency===incoming.currency;
  if(!compatible&&!replace)throw Error('Andere lokale Quelle vorhanden. Ersetzen ausdrücklich bestätigen; Quellen werden nicht vermischt.');
  if(compatible){
   if(!replace)incoming.source=old.source;
   const points=new Map(old.points.map(r=>[r.date,r]));for(const r of incoming.points){if(points.has(r.date)&&points.get(r.date).total!==r.total&&!replace)throw Error('Abweichender Kurs am selben Tag. Ersetzen ausdrücklich bestätigen.');if(!points.has(r.date)||replace)points.set(r.date,r);}
   incoming.points=[...points.values()].sort((a,b)=>a.date.localeCompare(b.date));
   const fx=new Map((old.fxPoints||[]).map(r=>[r.date,r]));
   for(const point of incoming.fxPoints){
    const stored=fx.get(point.date);
    if(stored&&!replace){
     if(units(stored.rate)!==units(point.rate)||stored.referenceDate!==point.referenceDate)
      throw Error('Abweichender EUR-Wechselkursbeleg am selben Bewertungstag. Ersetzen ausdrücklich bestätigen.');
     continue;
    }
    fx.set(point.date,point);
   }
   incoming.fxPoints=[...fx.values()].sort((a,b)=>a.date.localeCompare(b.date));
  }
 }
 const clean=validateImportedPriceHistory(incoming,p);
 if(old&&JSON.stringify(validateImportedPriceHistory(old,p))===JSON.stringify(clean))return model;
 const draft={...model,priceHistories:{...model.priceHistories,[positionId]:clean}};
 if(Object.values(draft.priceHistories).reduce((n,h)=>n+h.points.length,0)>100000)throw Error('Lokales Kurslimit erreicht. Bestehende Daten bleiben erhalten.');
 return draft;
}
export async function saveRetainedHistory(model,positionId,history,options,commit){
 const draft=retainedHistoryDraft(model,positionId,history,options);
 if(draft===model)return false;
 await commit(draft);
 return true;
}
