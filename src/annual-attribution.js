import {exact,units} from './decimal.js';
import {FX_UNKNOWN} from './fx-state.js';
import {historicalEURValue,historicalPositionMarket,historicalQuantityRows,projectHistoricalPosition} from './historical-position-value.js';
import {replayJournalQuantities,validCalendarDate} from './transactions.js';

const trade=type=>type==='buy'||type==='sell';
const metric=()=>({sum:0n,missing:false});
function add(metric,value){
 if(value===null)metric.missing=true;
 else metric.sum+=value;
}
const total=metric=>metric.missing?null:metric.sum;
const serialize=metric=>({total:metric.missing?null:exact(metric.sum),known:exact(metric.sum)});
const subtract=(a,b)=>a===null||b===null?null:a-b;
const eur=amount=>amount==null||amount===FX_UNKNOWN?null:units(amount);

/** Include a settlement position only when its journal links identify this depot alone. */
function depotScope(model,accountId,positions){
 const cashOwners=new Map();
 for(const entry of model.journalEntries){
  if(!trade(entry.type))continue;
  const asset=entry.postings.find(p=>p.role==='asset');
  const cash=entry.postings.find(p=>p.role==='cash');
  if(!cash||!asset)continue;
  const owners=cashOwners.get(cash.positionId)??new Set();
  owners.add(asset.accountId);
  cashOwners.set(cash.positionId,owners);
 }
 const depot=model.accounts.find(account=>account.id===accountId);
 const linked=[...cashOwners].filter(([,owners])=>owners.has(accountId));
 const settlementIds=new Set(linked.filter(([id,owners])=>owners.size===1&&positions.get(id)?.providerId===depot.providerId).map(([id])=>id));
 const ids=new Set([...settlementIds,...model.positions.filter(p=>p.accountId===accountId).map(p=>p.id)]);
 for(const entry of model.journalEntries){
  for(const post of entry.postings)if(post.accountId===accountId&&post.positionId)ids.add(post.positionId);
 }
 return {ids,settlementIds,sharedCash:linked.some(([id])=>!ids.has(id))};
}

// Reuse the two independent FIFO snapshots and the movements observed during
// that same replay. Position IDs, not names or ISINs, define the boundary.
function positionReports(assets,bounds,events,blocked,journals,bookings){
 const sources=new Map();
 for(const b of bookings){
  const key=b.journalEntryId??b.id;
  sources.set(key,sources.has(key)?null:b);
 }
 const reports=new Map();
 for(const positionId of assets){
  const {opening,closing,openingQuantity,closingQuantity}=bounds.get(positionId);
  reports.set(positionId,{positionId,opening,closing,openingQuantity,closingQuantity,
   accessions:metric(),sales:metric(),exits:metric(),realized:metric(),movements:[]});
 }
 for(const event of events){
  const r=reports.get(event.positionId),entry=journals.get(event.journalId);
  const post=entry.postings.find(p=>p.id===event.postingId);
  const basis=eur(event.basis);
  if(event.kind==='in')add(r.accessions,basis);
  if(event.kind==='out')add(r.exits,basis);
  if(event.kind==='sell'){
   add(r.sales,basis);
   add(r.realized,subtract(eur(event.proceeds),basis));
  }
  if(event.kind==='revision')blocked.add(r.positionId);
  const charges=trade(entry.type)?entry.postings.filter(p=>p.role==='fee'||p.role==='tax')
   .map(p=>({role:p.role,id:p.id,amount:p.amountBookEURExact===FX_UNKNOWN?null:p.amountBookEURExact})):[];
  const booking=sources.get(event.journalId);
  const movement={...event,quantity:post.quantityDeltaExact,charges};
  if(trade(entry.type)){
   movement.bookEUR=post.amountBookEURExact===FX_UNKNOWN?null:post.amountBookEURExact;
   if(booking?.positionId===event.positionId&&booking.date===event.date&&booking.type===entry.type&&
    booking.fxRate>0&&Number.isFinite(booking.fxRate)&&movement.bookEUR!=null)
    movement.fx={rate:String(booking.fxRate),date:booking.fxRateDate??null,source:booking.fxSource??null};
  }
  r.movements.push(movement);
 }
 return [...reports.values()].map(r=>{
  const known=!blocked.has(r.positionId);
  const [accessions,sales,exits,realized]=[r.accessions,r.sales,r.exits,r.realized].map(m=>known?total(m):null);
  const residual=[r.opening,r.closing,accessions,sales,exits].includes(null)?null:r.closing-r.opening-accessions+sales+exits;
  return {...r,...Object.fromEntries(Object.entries({opening:r.opening,closing:r.closing,accessions,sales,exits,realized,residual})
   .map(([key,value])=>[key,value===null?null:exact(value)]))};
 });
}

export function annualBasisDifference(reference,basis){
 const input=reference.trim();
 if(!input)return '';
 if(!/^\d{1,30}([.,]\d{1,18})?$/.test(input))return 'Bitte einen positiven EUR-Betrag oder 0 ohne Tausendertrennzeichen eingeben.';
 if(basis==null)return 'FIFO-Basis offen';
 return exact(units(input)-units(basis)).replace('.',',')+' EUR';
}

export function annualAttribution(model,{year,accountId},records){
 if(!/^\d{4}$/.test(year)||!model.accounts.some(a=>a.id===accountId&&a.type==='securities'))return null;
 const start=String(Number(year)-1).padStart(4,'0')+'-12-31',end=year+'-12-31';
 if(!validCalendarDate(start)||!validCalendarDate(end))return null;
 const today=new Date().toISOString().slice(0,10),lastBookingDay=end<today?end:today;
 const positions=new Map(model.positions.map(p=>[p.id,p]));
 const {ids,settlementIds,sharedCash}=depotScope(model,accountId,positions);
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const issues=new Set(),events=[],snapshots=new Map(),assets=new Set(),incomeEvidence=[];
 if(end>today)issues.add('Die Schlussbewertung bleibt bis zum Jahresende offen. Buchungen berücksichtigt bis '+lastBookingDay+'.');
 const opening=metric(),closing=metric(),accessions=metric(),sales=metric(),exits=metric(),realized=metric();
 const openingValue=metric(),closingValue=metric(),openingAssets=metric(),closingAssets=metric();
 const flows=metric(),income=metric(),charges=metric(),transferAdjustment=metric();
 const inScope=p=>p.positionId&&ids.has(p.positionId);
 const accountMismatch=new Set();
 for(const entry of journals.values()){
  if(entry.date>lastBookingDay)continue;
  for(const post of entry.postings){
   const position=positions.get(post.positionId);
   if(inScope(post)&&(!position||post.accountId!==position.accountId))accountMismatch.add(post.positionId);
  }
 }
 const incompleteHistory=new Set(),bookings=new Map(model.bookings.map(b=>[b.id,b]));
 for(const b of bookings.values()){
  if(journals.has(b.journalEntryId??b.id)||b.date>lastBookingDay)continue;
  const affected=[b.positionId,b.targetPositionId].filter(Boolean);
  for(const id of affected)incompleteHistory.add(id);
  if(!affected.some(id=>ids.has(id))||(b.date&&b.date<=start))continue;
  add(flows,null);
  if(b.type==='sell'){
   add(sales,null);add(realized,null);
  }else if(['buy','deliver_in','reward','airdrop'].includes(b.type))add(accessions,null);
  else if(b.type==='deliver_out')add(exits,null);
  else if(!['dividend','interest','fee','tax','deposit','withdraw'].includes(b.type)){
   add(accessions,null);add(exits,null);add(realized,null);
  }
  issues.add('Buchung ohne Journaleintrag: '+b.id+'.');
 }
 // A missing upstream lot history also affects later recipients of those lots.
 const moveEdges=new Map();
 for(const entry of journals.values()){
  if(entry.date>lastBookingDay)continue;
  const out=entry.postings.find(p=>['transfer-out','nonmonetary-out'].includes(p.role));
  const incoming=entry.postings.find(p=>['transfer-in','nonmonetary-in'].includes(p.role));
  if(!out||!incoming)continue;
  const targets=moveEdges.get(out.positionId)??new Set();
  targets.add(incoming.positionId);
  moveEdges.set(out.positionId,targets);
 }
 for(const id of incompleteHistory)for(const target of moveEdges.get(id)??[])incompleteHistory.add(target);

 if(!ids.size){
  for(const bucket of [openingValue,closingValue,openingAssets,closingAssets,opening,closing])add(bucket,null);
  issues.add('Für das ausgewählte Depot fehlen Positionen und Journalbelege.');
 }
 for(const id of ids)if(positions.get(id)?.kind!=='cash')assets.add(id);
 const event=(entry,post,fields)=>{
  const {kind,basis,proceeds}=fields;
  const valid=!incompleteHistory.has(post.positionId)&&!accountMismatch.has(post.positionId);
  const knownBasis=valid?basis:null;
  if(kind==='in')add(accessions,knownBasis);
  if(kind==='out')add(exits,knownBasis);
  if(kind==='sell'){
   add(sales,knownBasis);
   add(realized,subtract(proceeds,knownBasis));
  }
  if(kind==='revision'){
   for(const bucket of [accessions,exits,realized])add(bucket,null);
   issues.add('Storno oder Bestandskorrektur: Periodenzuordnung prüfen ('+entry.date+').');
  }else if(kind!=='split'&&knownBasis===null)issues.add('FIFO-Basis offen: Anschaffung, Kosten, EUR-Umrechnung oder Reihenfolge prüfen ('+entry.date+').');
  if(proceeds===null)issues.add('Nettoerlös offen: EUR-Abrechnung oder Kostenbeleg fehlt ('+entry.date+').');
  events.push({date:entry.date,type:entry.type,journalId:entry.id,postingId:post.id,positionId:post.positionId,kind,
   basis:knownBasis==null?null:exact(knownBasis),proceeds:proceeds==null?null:exact(proceeds)});
 };
 let replay;
 try{
  replay=replayJournalQuantities(model,{includeTimeline:true,costPeriod:{
   dates:[start,end].filter(date=>date<=today),start,end:lastBookingDay,positionIds:assets,record:event,snapshot:(date,basis)=>snapshots.set(date,basis),
  }});
 }catch{
  issues.add('Journal oder FIFO-Projektion ist widersprüchlich.');
 }
 if(!replay?.ok){
  for(const bucket of [accessions,sales,exits,realized,flows])add(bucket,null);
  issues.add('Vollständiger Mengenabgleich mit dem Journal fehlt.');
 }
 const bounds=new Map(),blocked=new Set();
 const valuation=(position,dates)=>{
  try{return projectHistoricalPosition(model,position.id,{dates,quantityReplay:replay}).rows;}
  catch{return historicalQuantityRows(model,position.id,dates,replay).map(row=>({...row,valueEURExact:null,
   reason:'Kurs- oder Wechselkursbelege sind widersprüchlich.'}));}
 };
 for(const id of ids){
  const position=positions.get(id),series=replay?.timeline.get(id),baseline=series?.opening;
  const inconsistent=!position||accountMismatch.has(id)||incompleteHistory.has(id)||position.valuationMode==='excluded'||position.valuationMode==='liability';
  if(assets.has(id))bounds.set(id,{});
  if(!replay?.ok||inconsistent)blocked.add(id);
  if(inconsistent)issues.add('Historischer Depotumfang oder Journal fehlt: '+(position?.name??id)+'.');
  if(baseline?.asOf>start&&baseline.asOf<=end&&units(baseline.quantityExact)!==0n){
   blocked.add(id);
   add(flows,null);
   if(assets.has(id))add(accessions,null);
   issues.add('Eröffnung im Jahr ohne zugehörigen Bewegungsbeleg: '+position.name+'.');
  }
  const values=position&&replay?.ok&&!inconsistent?valuation(position,[start,end].filter(date=>date<=today)):[];
  for(const [date,valueBucket,assetBucket,basisBucket] of [[start,openingValue,openingAssets,opening],[end,closingValue,closingAssets,closing]]){
   const row=values.find(r=>r.date===date);
   const value=eur(row?.valueEURExact);
   add(valueBucket,value);
   if(value===null&&row?.reason)issues.add(date+' · '+position.name+': '+row.reason);
   if(!assets.has(id))continue;
   add(assetBucket,value);
   const basis=row?.quantityExact!=null?snapshots.get(date)?.get(id)??null:null;
   const side=date===start?'opening':'closing';
   bounds.get(id)[side]=basis;
   bounds.get(id)[side+'Quantity']=row?.quantityExact??null;
   add(basisBucket,basis);
   if(basis===null&&date<=today)issues.add(date+' · '+(position?.name??id)+': Anfangsbestand oder Anschaffungskosten fehlen.');
  }
 }
 function flow(entry,post,amount,basis){
  add(flows,amount);
  if(basis)basis.flowEUR=amount===null?null:exact(amount);
  if(assets.has(post.positionId)){
   const signedBasis=basis?.basis==null?null:units(basis.basis)*(units(post.quantityDeltaExact)>0n?1n:-1n);
   add(transferAdjustment,subtract(signedBasis,amount));
  }
  if(amount===null)issues.add('EUR-Wert des depotübergreifenden Kapitalflusses fehlt ('+entry.date+').');
 }
 const eventByPosting=new Map(events.map(e=>[e.postingId,e]));
 for(const entry of journals.values()){
  if(!(entry.date>start&&entry.date<=lastBookingDay))continue;
  const owned=entry.postings.filter(inScope);
  if(!owned.length)continue;
  const asset=entry.postings.find(p=>p.role==='asset'),cash=entry.postings.find(p=>p.role==='cash');
  if(trade(entry.type)){
   if(Boolean(asset&&inScope(asset))!==Boolean(cash&&inScope(cash))){
    const amount=eur(cash?.amountBookEURExact);
    add(flows,amount===null?null:inScope(asset)?-amount:amount);
    if(amount===null)issues.add('Verrechnungsbeleg zum Handel fehlt ('+entry.date+').');
   }
   continue;
  }
  const moves=entry.postings.filter(p=>['transfer-out','transfer-in','nonmonetary-out','nonmonetary-in'].includes(p.role));
  if(moves.length===2){
   const inside=moves.filter(inScope);
   if(inside.length===1){
    const post=inside[0],position=positions.get(post.positionId);
    let amount=null;
    try{
     if(position?.kind==='cash')amount=eur(post.amountBookEURExact);
     else if(position){
      const market=historicalPositionMarket(model,position);
      amount=eur(historicalEURValue(post.quantityDeltaExact,market.quotes.get(entry.date)??null,
       market.valuationCurrency==='EUR'?'1':market.fx.get(entry.date)??null));
     }
    }catch{/* Conflicting quotes or FX cannot establish the transfer value. */}
    flow(entry,post,amount,eventByPosting.get(post.id));
   }
   continue;
  }
  if(['deposit','withdraw','deliver_in','deliver_out'].includes(entry.type)){
   const post=owned.find(p=>p.quantityDeltaExact!=null);
   if(post){
    const amount=positions.get(post.positionId)?.kind==='cash'?eur(post.amountBookEURExact):eur(entry.opening?.marketValueEURExact);
    flow(entry,post,amount,eventByPosting.get(post.id));
   }
  }else if(!['dividend','interest','reward','fee','tax','split','ticker_change','isin_change','flatex_cancellation'].includes(entry.type)){
   add(flows,null);
   issues.add('Vorgang ohne belegte Ergebniszuordnung ('+entry.date+').');
  }
 }
 for(const record of records){
  if(record.year!==year||record.date>lastBookingDay)continue;
  const journal=journals.get(record.journalId);
  if(record.accountId!==accountId&&!journal?.postings.some(inScope)&&
   !record.bookingIds.some(id=>ids.has(bookings.get(id)?.positionId)))continue;
  if(trade(journal?.type))continue; // Already included in FIFO lots or net proceeds.
  const bucket=record.kind==='fee'||record.kind==='tax'?charges:income;
  const value=record.source==='journal'&&record.accountId!==null&&!journal?.postings.some(p=>accountMismatch.has(p.positionId))
   ?eur(record.amountExactEUR):null;
  add(bucket,value);
  incomeEvidence.push({...record,evidencedEUR:value===null?null:exact(value)});
  if(value===null)issues.add('EUR-Beleg für Ertrag, Gebühr oder Steuer fehlt ('+record.date+').');
 }
 // A cash fee paid in units of an asset needs a fair value and a separate basis treatment.
 for(const e of events)if(e.type==='fee'){
  add(charges,null);
  issues.add('Gebühr in Wertpapiereinheiten: EUR-Wert und Ergebniszuordnung fehlen ('+e.date+').');
 }
 const unrealizedStart=subtract(total(openingAssets),total(opening));
 const unrealizedEnd=subtract(total(closingAssets),total(closing));
 const unrealizedChange=subtract(unrealizedEnd,unrealizedStart);
 const unrealizedContribution=unrealizedChange===null||transferAdjustment.missing?null:unrealizedChange+transferAdjustment.sum;
 const attributed=unrealizedContribution===null||[realized,income,charges].some(v=>v.missing)?null:
  realized.sum+unrealizedContribution+income.sum-charges.sum;
 // Same start + flows + result = end identity as Verlauf → Rendite, scoped to this depot.
 const bridgeResult=end>today||openingValue.missing||closingValue.missing||flows.missing?null:closingValue.sum-openingValue.sum-flows.sum;
 const residual=subtract(bridgeResult,attributed);
 if(residual!==null&&residual!==0n){
  issues.add('Die Wert-/Geldflussrechnung und die FIFO-Zuordnung ergeben unterschiedliche Beträge. Die Differenz bleibt ungeklärt.');
  if([...ids].some(id=>positions.get(id)?.kind==='cash'&&positions.get(id)?.currency!=='EUR'))
   issues.add('Kursänderungen von Fremdwährungsguthaben sind in der Vermögensbewertung enthalten. Die FIFO-Zuordnung erfasst Wertpapierergebnisse.');
 }
 const basisResidual=end>today||[opening,accessions,sales,exits,closing].some(v=>v.missing)?null:
  closing.sum-opening.sum-accessions.sum+sales.sum+exits.sum;
 if(basisResidual!==null&&basisResidual!==0n)issues.add('Kostenbasis geht nicht auf: Änderungen oder Reihenfolge der FIFO-Lots prüfen.');
 return {
  start,end,settlementNames:[...settlementIds].map(id=>positions.get(id)?.name??id),sharedCash,
  opening:serialize(opening),accessions:serialize(accessions),sales:serialize(sales),exits:serialize(exits),closing:serialize(closing),
  openingValue:serialize(openingValue),closingValue:serialize(closingValue),flows:serialize(flows),
  realized:serialize(realized),income:serialize(income),charges:serialize(charges),
  ...Object.fromEntries(Object.entries({unrealizedStart,unrealizedEnd,unrealizedChange,unrealizedContribution,attributed,bridgeResult,residual,basisResidual})
   .map(([key,value])=>[key,value===null?null:exact(value)])),
  positionReports:positionReports(assets,bounds,events,blocked,journals,model.bookings),
  issues:[...issues],events,incomeEvidence,
 };
}
