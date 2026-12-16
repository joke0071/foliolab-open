import {exact,units} from './decimal.js';
import {portfolioExternalFlows} from './performance.js';
import {historicalJournalReplay} from './historical-position-value.js';

// Consume the existing FIFO replay at journal cutoffs only. A day without
// transactions has the same basis, but it still needs its own price and FX.
export function dailyJournalMetrics(model,calendar){
 const assets=model.positions.filter(p=>p.kind!=='cash'&&p.valuationMode!=='excluded');
 const ids=new Set(assets.map(p=>p.id));
 const changes=new Map();
 const dates=[calendar[0],...model.journalEntries.map(e=>e.date).filter(d=>d>=calendar[0]&&d<=calendar.at(-1))];
 const period={dates,positionIds:ids,start:calendar[0],end:calendar.at(-1),record(){},
  snapshot(date,basis){
   let sum=0n;
   for(const id of ids){
    const amount=basis.get(id);
    if(amount==null){changes.set(date,null);return;}
    sum+=amount;
   }
   changes.set(date,sum);
  }};
 let replay=historicalJournalReplay(model,period);
 const fifo=Boolean(replay?.ok)&&!assets.some(p=>p.wallet?.enabled||p.valuationMode==='liability');
 // Incomplete cost evidence must never suppress a separately known value.
 if(!replay)replay=historicalJournalReplay(model);
 const cash=new Set(model.positions.filter(p=>p.kind==='cash').map(p=>p.id));
 let gap=model.positions.map(p=>p.cashOpenFrom).filter(Boolean).map(d=>d==='unknown'?'':d).sort()[0];
 const unknownAt=date=>{if(gap===undefined||date<gap)gap=date;};
 for(const b of model.bookings)if(['adjust','correction'].includes(b.type))unknownAt(b.date);
 for(const e of model.journalEntries)if(e.status==='unresolved-clearing')unknownAt(e.date);
 let capital=0n,cursor=0,basis=null;
 let flows=[];
 try{
  flows=portfolioExternalFlows(model).sort((a,b)=>a.date.localeCompare(b.date));
  if(!replay?.ok||model.openingPositions.some(o=>units(o.quantityExact)!==0n)||model.positions.some(p=>p.wallet?.enabled))
   unknownAt('');
 }catch{unknownAt('');}
 return {replay,at(date,complete,components){
  while(cursor<flows.length&&flows[cursor].date<=date){
   const f=flows[cursor++];
   try{
    if(f.amountExactEUR==null)unknownAt(f.date);
    else capital+=units(f.amountExactEUR);
   }catch{unknownAt(f.date);}
  }
  if(changes.has(date))basis=changes.get(date);
  const qtyKnown=assets.every(p=>{
   const line=replay?.timeline.get(p.id);
   return line?.opening&&!line.undatedOpening&&!line.missingBookingJournal&&
    date>=(line.opening.asOf??line.days[0]?.date);
  });
  const cost=fifo&&qtyKnown?basis:null;
  const gain=complete&&cost!==null?
   components.reduce((n,c)=>cash.has(c.positionId)?n:n+units(c.valueEURExact),0n)-cost:null;
  return {capitalEURExact:gap!==undefined&&date>=gap?null:exact(capital),
   investmentCostEURExact:cost===null?null:exact(cost),bookGainEURExact:gain===null?null:exact(gain)};
 }};
}
