import {importWasDeleted} from './import-identity.js';
import {validateSolanaBridgeProof,validateKrakenSolanaBridges,krakenSolanaBridgeFor,solanaBridgeDigest} from './kraken-solana-bridge.js';
import {validateEthereumBridgeProof,validateKrakenEthereumBridges,krakenEthereumBridgeFor,ethereumBridgeDigest} from './kraken-ethereum-bridge.js';
import {validateBitcoinBridgeProof,validateKrakenBitcoinBridges,krakenBridgeFor,bitcoinBridgeDigest} from './kraken-bitcoin-bridge.js';
/** UH03: orchestration over the existing transaction journal, never a second financial engine. */
import {needsKrakenTrades} from './kraken-trades.js';
import {KRAKEN_LEDGER_CONFLICT,prepareKrakenSourcePlan,krakenAutoallocationPairs} from './kraken-source-plan.js';
import {appendCSVTransaction,transactionAppendDraft,ledgerQuantityAudit,validateJournalEntry,nextJournalSequence,openingOverlap,openingOverlapText,journalOpeningIndex,applyJournalCostReplay} from './transactions.js';
import {KRAKEN_SOURCE,krakenWithdrawalId,withdrawalDigest,validateKrakenWithdrawals} from './kraken-withdrawal-evidence.js';
import {sourceDigest,sourceUnmodified,bookingOwnership,importSourceKey,validateImportSource,krakenAssetCode,nativeImportAsset,importTransactionHash} from './import-identity.js';
import {units,exact,div} from './decimal.js';
import {backup,safeImport} from './model.js';
import {setArchivePresentation} from './booking-history.js';
import {FX_UNKNOWN} from './fx-state.js';
import {KRAKEN_FIAT_EXCHANGE,UNPRICED_USD_PRINCIPAL} from './transactions.js';
const digest=v=>sourceDigest(JSON.stringify(v));
const sourceId='kraken-uh03-v1';
const unsupported=message=>{throw Error(message);};
const qty=p=>units(p.quantityExact??p.quantity);
const amount=n=>n<0n?-n:n;
class KrakenGroupError extends Error{
 constructor(code,message){super(message);this.code=code;}
}
// Directed Euler-trail feasibility: exact degree balance plus weak connectivity.
// This avoids factorial search while retaining locally branching unique trails.
function completeTrailExists(edges,start){
 if(!edges.length)return true;
 const degree=new Map(),adjacent=new Map();
 for(const {before,after} of edges){
  degree.set(before,(degree.get(before)||0)+1);degree.set(after,(degree.get(after)||0)-1);
  if(!adjacent.has(before))adjacent.set(before,new Set());
  if(!adjacent.has(after))adjacent.set(after,new Set());
  adjacent.get(before).add(after);adjacent.get(after).add(before);
 }
 let positive=0,negative=0;
 for(const [vertex,delta] of degree){
  if(delta===1){positive++;if(vertex!==start)return false;}
  else if(delta===-1)negative++;
  else if(delta!==0)return false;
 }
 if(!((positive===0&&negative===0)||(positive===1&&negative===1))||!adjacent.has(start))return false;
 const seen=new Set([start]),pending=[start];
 while(pending.length)for(const vertex of adjacent.get(pending.pop()))if(!seen.has(vertex)){seen.add(vertex);pending.push(vertex);}
 return seen.size===adjacent.size;
}
/** Sole complete row path from a confirmed holding, within one reference/stream. */
export function krakenBalanceTrail(rows,start){
 if(rows.length>64)unsupported('Große Referenzgruppe benötigt einen gesonderten vollständigen Beinabgleich.');
 let rest=rows.map(row=>({row,before:units(row.beforeExact),after:units(row.balanceExact)})),current=start;
 const trail=[];
 if(!completeTrailExists(rest,current))throw new KrakenGroupError('balance-gap','Quellsaldo passt nicht zum Bestand vor dieser Gruppe. Historische Anfangsbestände, Lücken oder Reihenfolge zuerst abgleichen.');
 while(rest.length){
  let chosen=null;
  for(const edge of rest){
   if(edge.before!==current||!completeTrailExists(rest.filter(other=>other!==edge),edge.after))continue;
   if(chosen)throw new KrakenGroupError('ambiguous-order','Quellsaldo erlaubt mehrere vollständige Reihenfolgen innerhalb dieser Referenzgruppe. Zuerst eindeutig abgleichen.');
   chosen=edge;
  }
  if(!chosen)unsupported('Quellsaldo enthält eine Lücke in dieser Referenzgruppe.');
  trail.push(chosen.row);current=chosen.after;rest=rest.filter(edge=>edge!==chosen);
 }
 return trail;
}
/** One timestamp, new references only. Existing groups never supply historical openings. */
export function krakenReferenceOrder(groups,starts,predecessors){
 const edges=new Map(groups.map(g=>[g.id,new Set()])),streams=new Map();
 const links=[];
 if(edges.size!==groups.length)unsupported('Doppelte Kraken-Referenzgruppe.');
 const times=new Set();
 for(const group of groups){
  if(group.issues.length)unsupported(group.issues.join(' '));
  for(const row of group.rows){
   times.add(row.values.time);
   if(!streams.has(row.streamId))streams.set(row.streamId,[]);
   streams.get(row.streamId).push({...row,referenceId:group.id});
  }
 }
 if(times.size>1)unsupported('Kraken-Chronologie benötigt einen gemeinsamen exakten Zeitpunkt.');
 for(const [stream,rows] of streams){
  if(!starts.has(stream))unsupported('Expliziter Bestand für jeden Kraken-Quellbereich erforderlich.');
  const trail=krakenBalanceTrail(rows,starts.get(stream)),seen=new Set();let previous=null;
  for(const row of trail){
   const id=row.referenceId;if(id===previous)continue;
   if(seen.has(id))unsupported('Kraken-Referenzen sind im selben Quellbereich verschachtelt. Gesonderter Beinabgleich erforderlich.');
   seen.add(id);
   if(previous!==null){edges.get(previous).add(id);links.push({id,previous,streamId:stream});}
   previous=id;
  }
 }
 const ordered=sortReferences(groups,edges);
 for(const {id,previous,streamId} of links){
  if(!predecessors)break;
  if(!predecessors.has(id))predecessors.set(id,[]);
  predecessors.get(id).push({id:previous,streamId,linked:true});
 }
 return ordered;
}
function sortReferences(groups,edges){
 const byId=new Map(groups.map(group=>[group.id,group])),incoming=new Map(groups.map(group=>[group.id,0]));
 for(const targets of edges.values())for(const id of targets)incoming.set(id,incoming.get(id)+1);
 const available=[...incoming].filter(([,n])=>n===0).map(([id])=>id).sort(),ordered=[];
 while(available.length){
  const id=available.shift();ordered.push(byId.get(id));
  for(const target of edges.get(id)??[]){incoming.set(target,incoming.get(target)-1);if(incoming.get(target)===0){available.push(target);available.sort();}}
 }
 if(ordered.length!==groups.length)unsupported('Kraken-Quellbereiche widersprechen sich in der Referenzreihenfolge.');
 return ordered;
}
const feeArea=(wallet,asset)=>JSON.stringify([wallet,asset]);
const isThirdFee=row=>row.feeExact!==null&&units(row.feeExact)>0n&&row.values.feecurrency!==row.values.asset;

// Connect simultaneous references through their exact Ledger scopes. An inline
// fee names a wallet and asset but no subclass, so retain every matching scope
// as a dependency candidate. This graph grants no booking or order by itself.
function referenceComponents(groups,time){
 const parents=groups.map((_,i)=>i),firstByStream=new Map(),streamsByArea=new Map();
 const members=groups.map(group=>group.members.filter(row=>row.values.time===time&&row.values.wallet&&row.values.asset));
 function root(i){
  while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
  return i;
 }
 for(const rows of members)for(const row of rows){
  const area=feeArea(row.values.wallet,row.values.asset);
  if(!streamsByArea.has(area))streamsByArea.set(area,new Set());
  streamsByArea.get(area).add(row.streamId);
 }
 for(const [i,rows] of members.entries()){
  const affected=new Set();
  for(const row of rows){
   affected.add(row.streamId);
   if(isThirdFee(row))for(const stream of streamsByArea.get(feeArea(row.values.wallet,row.values.feecurrency))??[])affected.add(stream);
  }
  for(const stream of affected){
   if(!firstByStream.has(stream))firstByStream.set(stream,i);
   parents[root(i)]=root(firstByStream.get(stream));
  }
 }
 const components=new Map();
 for(const [i,group] of groups.entries()){
  const id=root(i);
  if(!components.has(id))components.set(id,[]);
  components.get(id).push(group);
 }
 return components.values();
}
function orderComponent(groups,draft,assignments,predecessors){
 if(groups.length<2)return groups;
 try{
  const starts=new Map();
  for(const group of groups)for(const row of group.rows)starts.set(row.streamId,qty(position(draft,row,assignments)));
  return krakenReferenceOrder(groups,starts,predecessors);
 }catch(error){return groups.map(group=>({...group,chronologyIssue:error}));}
}
// Resolve each timestamp against the evolving draft. Reimport groups are validated
// normally but excluded from new trails: their effects are already in the holding.
function* chronologicalComponents(selected,draft,assignments,predecessors,nativeAccounting){
 const timestamps=new Map();
 for(const group of selected){
  const times=predecessors?new Set(group.members.map(row=>row.values.time)):[group.rows[0].values.time];
  for(const time of times){if(!timestamps.has(time))timestamps.set(time,[]);timestamps.get(time).push(group);}
 }
 const reported=new Set();
 for(const time of [...timestamps.keys()].sort()){
  const cluster=timestamps.get(time).sort((a,b)=>a.id.localeCompare(b.id)),fresh=[];
  for(const group of cluster){
   if((!predecessors&&group.issues.includes(KRAKEN_LEDGER_CONFLICT))||draft.bookings.some(b=>b.importSource?.sourceId===sourceId&&b.importSource.fileId===group.id)||
      draft.journalEntries.some(j=>j.id===krakenWithdrawalId(group.id))){
    if(!reported.has(group.id)){reported.add(group.id);yield [group];}
   }else fresh.push(group);
  }
  // The explicit confirmation path retains its established whole-selection check.
  if(!predecessors){
   const components=fresh.some(group=>group.mixedCandidate)?referenceComponents(fresh,time):[fresh];
   for(const component of components)for(const group of orderComponent(component,draft,assignments,null))yield [group];
   continue;
  }
  for(const component of referenceComponents(fresh,time)){
   const roots=component.filter(group=>group.issues.length||nativeAccounting&&nativeGroupHoldReason(group)).map(group=>group.id);
   const ordered=roots.length?component.map(group=>roots.includes(group.id)?group:{...group,chronologyDependencies:roots}):
    orderComponent(component,draft,assignments,predecessors);
   const pending=ordered.filter(group=>!reported.has(group.id));
   for(const group of pending)reported.add(group.id);
   if(pending.length)yield pending;
  }
 }
}
function position(model,row,assignments){
 const id=assignments[row.streamId],p=model.positions.find(p=>p.id===id);
 const usd=p?.kind==='cash'&&p.currency==='USD'&&row.values.asset==='USD'&&row.values.subclass==='fiat'&&model.accounts.some(a=>a.id===p.accountId&&a.providerId===p.providerId&&a.currency==='USD');
 if(!p||p.wallet?.enabled||p.managementSource==='wallet'||!['cash','crypto'].includes(p.kind)||p.currency!=='EUR'&&!usd)unsupported('Jeden Kraken-Asset-/Walletbereich ausdrücklich einer passenden manuellen Position zuordnen; USD nur für den begrenzten Hauptbetragsvertrag.');
 if(p.kind==='cash'?row.values.asset!==p.currency:p.symbol!==krakenAssetCode(row.values.asset))unsupported('Assetcode und Position widersprechen sich; keine Ticker- oder Netzwerkanahme.');
 return p;
}
// A transfer/swap credits the target position, even though booking.positionId
// points to the debit. Allow only a fully owned, zero-origin credit chain.
function fundedTarget(draft,p,row,opening){
 if(p.kind!=='crypto'||opening?.asOf||opening?.quantityExact!=='0')return false;
 const time=new Date(row.values.time.replace(' ','T')+'Z').toISOString();
 let total=0n;
 for(const j of draft.journalEntries){
  const posts=j.postings.filter(post=>post.positionId===p.id);
  if(!posts.length)continue;
  const b=draft.bookings.find(item=>item.journalEntryId===j.id);
  if(j.source!==KRAKEN_SOURCE||!j.sourceTime||j.sourceTime>time||j.transferGroupId||
   !['transfer','swap'].includes(j.type)||j.evidenceIds?.length!==(j.type==='transfer'?4:2)||
   b?.importSource?.sourceId!==KRAKEN_SOURCE||b.type!==j.type||b.targetPositionId!==p.id||
   b.transferMatch||b.external||!sourceUnmodified(draft,b)||posts.length!==1||
   !JSON.parse(b.importSource.sourcePayload).bindings?.some(([stream,id])=>stream===row.streamId&&id===p.id))return false;
  const amount=units(posts[0].quantityDeltaExact);
  if(amount<=0n)return false;
  total+=amount;
 }
 return total>0n&&total===qty(p);
}
function nativeUSDPrincipal(group){
 const rows=group.rows,subtype=rows[0]?.values.subtype,returning=subtype==='deallocation';
 if(!['autoallocation','allocation','deallocation'].includes(subtype))return false;
 if(subtype!=='autoallocation'&&(group.members.length!==2||new Set(rows.map(r=>r.identity)).size!==2||
  rows.some(r=>!r.values.txid||r.transferHash||r.values.feecurrency&&r.values.feecurrency!=='USD'||
   ['amount','balance','fee'].some(k=>r.numbers[k+'usd']!=null&&r.numbers[k+'usd']!==r.numbers[k]))))return false;
 if(group.kind!=='internal-transfer'||rows.length!==2||group.issues.length||new Set(rows.map(r=>r.values.refid)).size!==1||!rows[0].values.refid||new Set(rows.map(r=>r.values.time)).size!==1||rows.some(r=>r.issues.length||r.values.type!=='earn'||r.values.subtype!==subtype||r.values.aclass!=='currency'||r.values.subclass!=='fiat'||r.values.asset!=='USD'||r.feeExact!=='0'||!String(r.values.fee).trim()))return false;
 const out=rows.find(r=>units(r.amountExact)<0n),incoming=rows.find(r=>units(r.amountExact)>0n);
 return Boolean(out&&incoming&&out.values.wallet===(returning?'earn / liquid':'spot / main')&&incoming.values.wallet===(returning?'spot / main':'earn / liquid')&&units(out.amountExact)===-units(incoming.amountExact));
}
function nativeGroupHoldReason(group){
 if(group.members.some(row=>row.exclusion==='autoallocation'))
  return 'Die Referenz enthält ausgefilterte Spot-/Earn-Beine. Vollständigen Vorgang fachlich abgleichen.';
 if(group.members.some(row=>row.exclusion==='fee-credit'&&
  (row.issues.length||row.values.time!==group.rows[0].values.time)))
  return 'Interner Gebührencredit enthält widersprüchliche Quellfelder.';
 if(!group.fiatExchange&&group.rows.some(isThirdFee))return 'Drittgebühr ohne eigenen exakt abgleichbaren Saldobeleg.';
 return null;
}
function actionsFor(model,group,assignments,{externalReferences=[],openingConfirmed=false,bitcoinBridge=null,ethereumBridge=null,solanaBridge=null,nativeAccounting=false,observations=[]}={},reconstructExisting=false){
 if(group.issues.length)unsupported(group.issues.join(' '));
 const hold=nativeAccounting&&!reconstructExisting&&nativeGroupHoldReason(group);
 if(hold)unsupported(hold);
 const rows=[...group.rows].sort((a,b)=>a.identity.localeCompare(b.identity)),positive=rows.filter(r=>units(r.amountExact)>0n),negative=rows.filter(r=>units(r.amountExact)<0n),actions=[];
 const p=row=>position(model,row,assignments);
 const feePosition=row=>{
  const code=row.values.feecurrency;
  if(code===row.values.asset)return p(row);
  const candidates=[...new Set(observations.filter(r=>r.values.asset===code&&r.values.wallet===row.values.wallet)
   .map(r=>assignments[r.streamId]).filter(Boolean))];
  const positions=model.positions.filter(pos=>krakenAssetCode(code)===(pos.kind==='cash'?pos.currency:pos.symbol)&&
   (candidates.length?candidates.includes(pos.id):pos.accountId===p(row).accountId));
  if(positions.length!==1)unsupported('Drittgebühr benötigt eine eindeutige eigene Position in '+code+'.');
  return positions[0];
 };
 const feeIncluded=new Set();
 const returning=rows.some(r=>r.values.asset==='USD'&&r.values.subtype==='deallocation');
 const allocating=rows.some(r=>r.values.asset==='USD'&&r.values.subtype==='allocation');
 // Previously imported native transfers retain their exact generic action on replay.
 const legacy=(returning||allocating)&&reconstructExisting&&nativeAccounting&&model.bookings.some(b=>
  b.importSource?.sourceId===KRAKEN_SOURCE&&b.importSource.fileId===group.id&&b.notes==='Kraken: internal-transfer. Kosten-/Steuerbewertung ungeprüft.');
 const usdPrincipal=!legacy&&nativeUSDPrincipal(group)&&rows.every(row=>p(row).kind==='cash'&&p(row).currency==='USD');
 if(allocating&&!reconstructExisting&&!usdPrincipal)
  unsupported('USD-Zuweisung benötigt zwei zeitgleiche USD-Belege von Spot nach Earn mit getrennten Ledger-IDs, passenden Salden und bestätigter Nullgebühr.');
 if(returning&&!reconstructExisting&&!usdPrincipal)
  unsupported('USD-Rückübertragung benötigt genau zwei zeitgleiche, gegenläufige Earn-/Spot-Belege mit eigener Ledger-ID und bestätigter Nullgebühr.');
 if(usdPrincipal&&(!openingConfirmed&&!reconstructExisting||externalReferences.includes(group.id)||bitcoinBridge||ethereumBridge||solanaBridge))unsupported('Vollständigen eigenen USD-Spot-/Earn-Hauptbetrag und Quellenanfänge ausdrücklich bestätigen.');
 // Admission only: existing actions still need the complete origin/payload/
 // ownership checks below. This flag is derived internally, never from options.
 if(!reconstructExisting)for(const row of rows){
  const assigned=p(row),nativeFiat=row.values.subclass==='fiat';
  if(nativeFiat&&(row.values.asset!=='EUR'||assigned.kind!=='cash')&&!usdPrincipal&&!group.fill&&!(nativeAccounting&&assigned.currency==='USD'))unsupported(needsKrakenTrades(group)?'Native USD-Fiat-Handelszeilen benötigen passende USD-Cash-Positionen und Trades-Belege. Zugehörigen Trades-Export ergänzen.':'Native Fiat-Zeilen benötigen EUR-Cash. USD ist hier als vollständiger Spot-/Earn-Hauptbetrag zulässig.');
  if(assigned.kind==='cash'&&!nativeFiat)unsupported('Fiat-Cash benötigt die native EUR-Fiat-Rolle der Quelle.');
 }
 const add=(type,row,quantity,more={})=>actions.push({type,date:row.values.time.slice(0,10),positionId:p(row).id,quantity:exact(quantity),unitPrice:p(row).kind==='cash'?'1':'0',feeEUR:'0',taxEUR:'0',fxRate:nativeAccounting&&p(row).currency==='USD'?FX_UNKNOWN:'1',notes:'Kraken: '+group.kind+'. Kosten-/Steuerbewertung ungeprüft.',...more});
 if(group.fill){
  const fill=group.fill,eth=rows.find(r=>r.values.asset==='ETH'),usd=rows.find(r=>r.values.asset==='USD');
  if(p(eth).kind!=='crypto'||p(usd).kind!=='cash'||p(rows.find(r=>r.values.asset==='EUR')).kind!=='cash')
   unsupported('Kraken-Spotkauf benötigt ETH sowie getrennte USD- und EUR-Guthaben.');
  add('buy',eth,units(fill.quantity),{cashPositionId:p(usd).id,unitPrice:exact(div(units(fill.cost),units(fill.quantity))),
   tradeAmountUSDExact:fill.cost,fxRate:fill.fx??FX_UNKNOWN,fxRateDate:fill.fx?fill.time.slice(0,10):null,fxSource:fill.fxReference,
   notes:'Kraken Order '+fill.order+' · Fill '+fill.id+' · '+fill.cost+' USD · '+(fill.fx?fill.fx+' EUR je USD':'EUR-Wechselkurs unbekannt')});
 }else if(group.kind==='exchange'){
  const incoming=positive[0],outgoing=negative[0],a=p(incoming),b=p(outgoing);
  if(a.kind==='crypto'&&b.kind==='cash'||a.kind==='cash'&&b.kind==='crypto'){
   const buy=a.kind==='crypto',crypto=buy?incoming:outgoing,cash=buy?outgoing:incoming;
   const total=amount(units(cash.amountExact));
   const included=nativeAccounting&&buy&&crypto.values.feecurrency===crypto.values.asset;
   const quantity=amount(units(crypto.amountExact))-(included?units(crypto.feeExact):0n);
   if(included)feeIncluded.add(crypto);
   const eurFees=rows.filter(r=>units(r.feeExact)>0n&&(nativeAccounting?feePosition(r).id===p(cash).id:p(r).kind==='cash'));
   for(const row of eurFees)feeIncluded.add(row);
   const eurFee=eurFees.reduce((n,r)=>n+units(r.feeExact),0n);
   const usd=nativeAccounting&&p(cash).currency==='USD';
   const nativeFee=usd&&eurFee>0n,settlement=usd?total+(buy?eurFee:-eurFee):total;
   if(settlement<=0n)unsupported('Kraken-Gebühr übersteigt den USD-Gegenwert.');
   add(buy?'buy':'sell',crypto,quantity,{cashPositionId:p(cash).id,unitPrice:exact(div(total,quantity)),
    ...(usd?{tradeAmountUSDExact:exact(settlement),nativeLedgerUSD:true,fxRate:FX_UNKNOWN}:
     {tradeAmountEURExact:exact(total),feeEUR:exact(eurFee)})});
   if(nativeFee)actions.at(-1).notes='Kraken USD-Nettoabrechnung mit belegter Gebühr; EUR-Kurs unbekannt.';
  }else if(a.kind==='crypto'&&b.kind==='crypto'){
   const included=nativeAccounting&&incoming.values.feecurrency===incoming.values.asset;
   if(included)feeIncluded.add(incoming);
   add('swap',outgoing,-units(outgoing.amountExact),{targetPositionId:a.id,
    targetQuantity:exact(units(incoming.amountExact)-(included?units(incoming.feeExact):0n))});
  }
  else unsupported('Handelsgruppe benötigt zwei verschiedene belegte Assets.');
 }else if(group.kind==='fiat-exchange'){
  if(externalReferences.includes(group.id))unsupported('Belegter Kraken-EUR/USD-Umtausch bleibt eine interne Bewegung.');
  const outgoing=negative[0],incoming=positive[0];
  add('transfer',outgoing,-units(outgoing.amountExact),{targetPositionId:p(incoming).id,targetQuantity:incoming.amountExact,
   fxRate:null,sourceTime:new Date(outgoing.values.time.replace(' ','T')+'Z').toISOString(),krakenFiatExchange:group.fiatExchange,
   notes:'Kraken: interner EUR/USD-Umtausch mit belegtem FEE-Abgang.'});
  return actions;
 }else if(group.kind==='internal-transfer'){
  if(p(negative[0]).id===p(positive[0]).id)unsupported('Staking-/Spotbereiche müssen getrennt zugeordnet sein; Hauptbetrag nicht als Ertrag zählen.');
  if(group.cryptoSweep){
   add('transfer',negative[0],-units(negative[0].amountExact),{targetPositionId:p(positive[0]).id,
    notes:'Kraken: interne Zuweisung von Spot nach Earn. Kein Ertrag oder externer Zufluss.'});
   return actions;
  }
  if(usdPrincipal&&p(negative[0]).accountId===p(positive[0]).accountId)unsupported('USD Spot und Earn benötigen getrennte eigene Konten.');
  add('transfer',negative[0],-units(negative[0].amountExact),{targetPositionId:p(positive[0]).id,...(usdPrincipal?{fxRate:FX_UNKNOWN,notes:`Kraken: nativer USD-Hauptbetrag ${returning?'Earn → Spot':'Spot → Earn'}. EUR-Wert unbekannt; kein Ertrag, externer Fluss oder neue Kostenbasis.`}:{})});
 }else if(['internal-transfer-batch','mixed-usd-allocation'].includes(group.kind)){
  const mixed=group.kind==='mixed-usd-allocation';
  const pairs=mixed?[...group.mixedPairs].sort((a,b)=>Number(b.asset==='USD')-Number(a.asset==='USD')):krakenAutoallocationPairs(group.rows);
  const observed=model.bookings.some(b=>b.importSource?.sourceId===sourceId&&b.importSource.fileId===group.id);
  if(!pairs||!mixed&&!openingConfirmed&&!observed||externalReferences.includes(group.id))unsupported('Vollständige interne Kraken-Umbuchung mit ausdrücklich geprüften Anfangsbeständen erforderlich; kein externer Zufluss oder Ertrag.');
  for(const {debit,credit} of pairs){
   if(p(debit).id===p(credit).id||p(debit).accountId===p(credit).accountId)unsupported('Spot- und Earn-Bereiche ausdrücklich getrennten Konten zuordnen.');
   add('transfer',debit,-units(debit.amountExact),{targetPositionId:p(credit).id,
    notes:mixed?'Kraken: interne gemischte Spot-/Earn-Umbuchung.':'Kraken: interne Spot-/Earn-Umbuchung. Kein Ertrag oder externer Kapitalfluss; Kostenbasis unbekannt.'});
  }
 }else if(group.kind==='reward'){
  const [row]=positive,included=nativeAccounting&&row.values.asset===row.values.feecurrency;
  if(included)feeIncluded.add(row);
  add(p(row).kind==='cash'?'interest':'reward',row,units(row.amountExact)-(included?units(row.feeExact):0n));
 }
 else if(['deposit-review','withdrawal-review'].includes(group.kind)){
  // Ledger IDs are not chain transaction IDs. Never infer internal ownership from amount/time.
  if(!nativeAccounting&&!bitcoinBridge&&!ethereumBridge&&!solanaBridge&&!externalReferences.includes(group.id))unsupported('Ein-/Ausgang benötigt einen bestätigten externen Gegenbereich oder einen starken Wallet-Gegenbeleg.');
  const row=positive[0]??negative[0],incoming=positive.length>0,cash=p(row).kind==='cash';
  add(cash?(incoming?'deposit':'withdraw'):(incoming?'deliver_in':'deliver_out'),row,amount(units(row.amountExact)));
 }else unsupported('Ereignisklasse vor Übernahme fachlich klären.');
 for(const row of rows){
  const fee=units(row.feeExact);if(!fee)continue;
  if(feeIncluded.has(row))continue;
  const target=nativeAccounting?feePosition(row):p(row);
  add('fee',row,fee,{positionId:target.id,fxRate:nativeAccounting&&target.currency==='USD'?FX_UNKNOWN:'1',notes:group.fill?'Kraken-Gebühr · Fill '+group.fill.id+' · tatsächlich belastet in EUR':'Kraken-Gebühr in '+(target.kind==='cash'?target.currency:target.symbol)+'. Exakte Menge; EUR-Wert und Steuerwirkung unbekannt.'});
 }
 return actions;
}
/** Pure full-batch simulation. No selected group is silently omitted after a failure. */
export function previewKrakenImport(model,inputs,assignments,{selectedGroups=null,externalReferences=[],openingConfirmed=false,bitcoinBridge=null,ethereumBridge=null,solanaBridge=null,nativeAccounting=false,sourceReview=false,sourceConflicts=new Set(),existingPositions=new Set(model.positions.map(p=>p.id))}={}){
 const baseline=JSON.stringify(model),source=prepareKrakenSourcePlan(inputs,{nativeAccounting}),known=new Set(source.groups.map(g=>g.id));
 if(source.groups.some(g=>g.fill&&g.issues.length))
  throw Error('Kraken: Widersprüchliche Ledger- oder Gebührenfelder im Trades-Abgleich.');
 if(!assignments||typeof assignments!=='object'||Array.isArray(assignments))throw Error('Explizite Kraken-Zuordnung erforderlich.');
 if(selectedGroups!==null&&(!Array.isArray(selectedGroups)||new Set(selectedGroups).size!==selectedGroups.length||selectedGroups.some(id=>!known.has(id))))throw Error('Kraken-Auswahl ist veraltet oder doppelt.');
 if(!Array.isArray(externalReferences)||externalReferences.some(id=>!known.has(id)))throw Error('Bestätigung externer Gegenbereiche ist veraltet.');
 if(selectedGroups!==null&&source.groups.some(g=>g.fill)&&source.groups.some(g=>g.fill&&!selectedGroups.includes(g.id)))
  throw Error('Kraken: Alle zum Abgleich geladenen Fills gemeinsam prüfen.');
 const selection=selectedGroups===null?null:new Set(selectedGroups);
 const selected=source.groups.filter(g=>!selection||selection.has(g.id));
 const draft=structuredClone(model),groups=[],issues=[];let ready=0,duplicates=0;
 const openings=journalOpeningIndex(model);
 const blockedStreams=new Map(),blockedMixedStreams=new Map();
 const mark=(row,mixed)=>{
  for(const streams of mixed?[blockedStreams,blockedMixedStreams]:[blockedStreams]){
   const time=streams.get(row.streamId);
   if(time===undefined||row.time<time)streams.set(row.streamId,row.time);
  }
 };
 const markGroup=group=>{
  for(const row of group.rows)mark({streamId:row.streamId,time:row.values.time},group.mixedCandidate);
 };
 for(const row of source.unprojectedAllocations)mark(row,false);
 if(selection)for(const group of source.groups)if(!selection.has(group.id))markGroup(group);
 // Reserve both scoped IDs and wallet-independent digests after documentary reversal.
 const ownedEvidence=new Set(model.journalEntries.filter(j=>j.source===sourceId).flatMap(j=>
  j.evidenceIds??j.krakenWithdrawal?.originals.flatMap(o=>o.journal.evidenceIds??[])??[]));
 const unproven=new Set(model.journalEntries.filter(j=>j.status===UNPRICED_USD_PRINCIPAL&&
  !j.krakenMixedAllocation&&j.evidenceIds?.length!==4).map(j=>j.id));
 let usedMixedLedgerIds=new Set(model.journalEntries.flatMap(entry=>entry.krakenMixedAllocation?.ledgerIds??[]));
 let usedFiatFeeIds=new Set(model.journalEntries.flatMap(entry=>entry.krakenFiatExchange?[entry.krakenFiatExchange.feeId]:[]));
 const assignedStreams=new Map(),providers=new Set();
 for(const row of source.observations){
  if(!assignments[row.streamId])continue;
  const id=assignments[row.streamId],previous=assignedStreams.get(id);
  if(previous&&previous!==row.streamId)throw Error('Unterschiedliche Kraken-Wallet-/Assetbereiche dürfen nicht dieselbe Position verwenden.');
  assignedStreams.set(id,row.streamId);const assigned=model.positions.find(p=>p.id===id);if(assigned)providers.add(assigned.providerId);
 }
 if(providers.size>1)throw Error('Kraken-Quellbereiche müssen zum selben ausdrücklich gewählten Anbieter gehören.');
 const predecessors=sourceReview?new Map():null,blockedRoots=new Map();
 for(const component of chronologicalComponents(selected,draft,assignments,predecessors,nativeAccounting)){
  // Individual candidates replace fields from a deep clone. Stage these replacements
  // until every connected reference at this timestamp has passed its journal guards.
  const start=groups.length,stage=component.length===1?draft:{...draft};
  const priorMixed=usedMixedLedgerIds,priorFees=usedFiatFeeIds;
  if(stage!==draft){
   usedMixedLedgerIds=new Set(priorMixed);
   usedFiatFeeIds=new Set(priorFees);
  }
  for(const group of component)simulateGroup(group,stage);
  const results=groups.slice(start);
  const failed=results.filter(result=>!['ready','existing','opening-included'].includes(result.status));
  if(!failed.length){
   if(stage!==draft)Object.assign(draft,stage);
   continue;
  }
  usedMixedLedgerIds=priorMixed;usedFiatFeeIds=priorFees;
  const roots=[...new Set(failed.flatMap(result=>blockedRoots.get(result.id)??[result.id]))];
  for(const [index,result] of results.entries()){
   if(result.status!=='ready')continue;
   const group=component[index],message='Zeitgleicher Saldenpfad enthält eine gesperrte Buchungsgruppe.';
   markGroup(group);
   blockedRoots.set(group.id,roots);
   ready--;
   issues.push({id:group.id,message});
   groups[start+index]={id:group.id,status:'blocked',message,code:'dependent-group',dependentOn:roots};
  }
 }
 function simulateGroup(group,draft){
  const balanceFailures=[],boundaries=sourceReview?new Map():null;
  let dependentOn=[];
  try{
   const mixed=group.kind==='mixed-usd-allocation';
   if(importWasDeleted(model,{sourceId,fileId:group.id}))unsupported('Dieser Kraken-Beleg wurde gelöscht. Wiederimport bleibt gesperrt.');
   if(draft.journalEntries.some(j=>j.id===krakenWithdrawalId(group.id)))unsupported('Diese Kraken-Gruppe wurde dauerhaft zurückgenommen. Kein automatischer Wiederimport.');
   if(group.issues.includes(KRAKEN_LEDGER_CONFLICT))unsupported(KRAKEN_LEDGER_CONFLICT);
   if(sourceReview&&group.issues.length)throw new KrakenGroupError('source-group',group.issues[0]);
   dependentOn=group.chronologyDependencies??[...new Set((predecessors?.get(group.id)??[]).flatMap(link=>blockedRoots.get(link.id)??[]))];
   if(dependentOn.length)throw new KrakenGroupError('dependent-group','Saldenpfad durch eine offene Gruppe im verbundenen Quellbereich gesperrt.');
   if(group.chronologyIssue)throw group.chronologyIssue;
   if(group.rows.length>64)unsupported('Große Referenzgruppe benötigt einen gesonderten vollständigen Beinabgleich.');
   const btc=bitcoinBridge?.group===group.id?bitcoinBridge:krakenBridgeFor(draft,group.id),eth=ethereumBridge?.group===group.id?ethereumBridge:krakenEthereumBridgeFor(draft,group.id),sol=solanaBridge?.group===group.id?solanaBridge:krakenSolanaBridgeFor(draft,group.id);
   if([btc,eth,sol].filter(Boolean).length>1)unsupported('Mehrdeutige Wallet-Gegenbelege.');
   const bridge=btc??eth??sol,bridgeKey=sol?'solanaBridge':eth?'ethereumBridge':'bitcoinBridge',bridgeDigest=sol?solanaBridgeDigest:eth?ethereumBridgeDigest:bitcoinBridgeDigest;
   if(bridge){
    (sol?validateSolanaBridgeProof:eth?validateEthereumBridgeProof:validateBitcoinBridgeProof)(draft,bridge,{requireHistory:!(sol?krakenSolanaBridgeFor:eth?krakenEthereumBridgeFor:krakenBridgeFor)(draft,group.id)});
    const row=group.rows[0],source=position(draft,row,assignments),asset=sol?'SOL':eth?.kind==='link-explorer-beacon'?'LINK':eth?'ETH':'BTC',coin=sol?'solana':eth?.kind==='link-explorer-beacon'?'chainlink':eth?'ethereum':'bitcoin';
    if(group.kind!=='withdrawal-review'||group.rows.length!==1||group.issues.length||row.values.asset!==asset||source.coinId!==coin||source.accountId===bridge.event.accountId||bridge.reference!==row.values.refid||bridge.payload!==group.payloadDigest||bridge['principal'+asset]!==exact(-units(row.amountExact))||bridge['exchangeFee'+asset]!==row.feeExact||externalReferences.includes(group.id))unsupported('Wallet-Gegenbeleg passt nicht zur vollständigen Kraken-Gruppe.');
   }
   const priorGroup=draft.bookings.filter(b=>b.importSource?.sourceId===sourceId&&b.importSource.fileId===group.id);
   const actions=actionsFor(draft,group,assignments,{externalReferences,openingConfirmed,bitcoinBridge:btc,ethereumBridge:eth,solanaBridge:sol,nativeAccounting,observations:source.observations},priorGroup.length>0);
   if(actions.length>24)unsupported('Zu viele abhängige Buchungen in einer einzelnen Referenzgruppe.');
   const payload=digest([group.payloadDigest,group.rows.map(r=>[r.identity,assignments[r.streamId]]).sort((a,b)=>a[0].localeCompare(b[0])),externalReferences.includes(group.id),...(bridge?[bridgeDigest(bridge)]:[])]);
   const principal=nativeUSDPrincipal(group);
   const legIds=group.rows.map(row=>digest([sourceId,position(draft,row,assignments).accountId,row.identity]));
   const evidenceIds=[...new Set(legIds)];
   const principalIds=principal?[...evidenceIds,...group.rows.map(row=>row.identity)].sort():[];
   const origins=actions.map((action,i)=>({version:1,sourceId,accountId:draft.positions.find(p=>p.id===action.positionId).accountId,externalId:group.id+':'+i,sourcePayload:JSON.stringify({group:group.id,payload,...(bridge?{[bridgeKey]:bridgeDigest(bridge)}:{}),...(group.fill?{fill:group.fill}:{}),bindings:[...new Map(group.rows.map(r=>[r.streamId,assignments[r.streamId]])).entries()].sort((a,b)=>a[0].localeCompare(b[0])),action}),fileId:group.id,occurrence:1,ownership:'imported',ownedSnapshot:''}));
   const existing=origins.map(origin=>draft.bookings.filter(b=>importSourceKey(b.importSource)===importSourceKey(origin)));
   if(priorGroup.length||existing.some(list=>list.length)){
    if(priorGroup.length!==origins.length)unsupported('Vorhandene Kraken-Gruppe ist unvollständig oder anders zugeordnet.');
    if(existing.some((list,i)=>list.length!==1||list[0].importSource.sourcePayload!==origins[i].sourcePayload||!sourceUnmodified(draft,list[0])))unsupported('Vorhandene Kraken-Gruppe ist unvollständig, geändert oder widersprüchlich.');
    // An exact older export can re-prove missing IDs for this preview only.
    if(principal){
     const prior=draft.journalEntries.find(j=>j.id===priorGroup[0].journalEntryId);
     if(prior?.evidenceIds?.length===4&&JSON.stringify(prior.evidenceIds)!==JSON.stringify(principalIds))
      unsupported(KRAKEN_LEDGER_CONFLICT);
     unproven.delete(priorGroup[0].journalEntryId);
     for(const id of principalIds)ownedEvidence.add(id);
    }
    duplicates++;groups.push({id:group.id,status:'existing',actions,principal});return;
   }
   if((nativeAccounting||principal)&&group.rows.some(row=>usedMixedLedgerIds.has(row.identity)))
    unsupported('Kraken-Ledger-ID gehört bereits zu einer gemischten Spot/Earn-Umbuchung.');
   if((nativeAccounting||principal)&&(group.rows.some(row=>usedFiatFeeIds.has(row.identity))||
    group.fiatExchange&&usedMixedLedgerIds.has(group.fiatExchange.feeId)))
    unsupported('Kraken-Ledger-ID ist bereits als FEE-Beleg oder Spot/Earn-Bein gebunden.');
   if(group.rows.some(row=>ownedEvidence.has(row.identity)))
    unsupported(KRAKEN_LEDGER_CONFLICT);
   if(sourceConflicts.has(group.id))unsupported(KRAKEN_LEDGER_CONFLICT);
   const explicitPrincipal=principal&&group.rows[0].values.subtype!=='autoallocation';
   const blocked=group.cryptoSweep||group.mixedCandidate||explicitPrincipal?blockedStreams:blockedMixedStreams;
   if(group.rows.some(row=>blocked.has(row.streamId)&&blocked.get(row.streamId)<=row.values.time))
    unsupported('Offener Kraken-Quellvorgänger im selben Bereich. Folgevorgang bleibt offen.');
   // Exact reimports were checked above. Older backups may retain only account-scoped journal evidence.
   const ownedLeg=legIds.findIndex(id=>ownedEvidence.has(id));
   if(!group.fiatExchange&&!mixed&&ownedLeg!==-1){
    group.rows[ownedLeg].issues.push(KRAKEN_LEDGER_CONFLICT);
    unsupported(KRAKEN_LEDGER_CONFLICT);
   }
   let predecessorFeeId=null;
   if(group.fiatExchange){
    const action=actions[0],proof=group.fiatExchange,related=[...evidenceIds,proof.feeId];
    if(related.some(id=>ownedEvidence.has(id))||draft.journalEntries.some(j=>j.evidenceIds?.some(id=>related.includes(id))))
     unsupported('Kraken-EUR/USD-Umtausch: FEE-Ledger-ID oder Fiatbein gehört bereits zu einer anderen Buchung.');
    const current=draft.positions.find(p=>p.id===action.positionId),previous=draft.journalEntries.filter(j=>j.krakenFiatExchange&&
     j.postings.some(post=>draft.positions.find(p=>p.id===post.positionId)?.providerId===current.providerId))
     .sort((a,b)=>b.sourceTime.localeCompare(a.sourceTime))[0];
    if(previous&&(previous.sourceTime>=action.sourceTime||
     units(previous.krakenFiatExchange.feeBalance)!==units(proof.feeBalance)+units(proof.fee)))
     unsupported('Kraken-EUR/USD-Umtausch: FEE-Folgesaldo oder Reihenfolge passt nicht zum letzten belegten FEE-Abgang.');
    predecessorFeeId=previous?.krakenFiatExchange.feeId??null;
   }
   // Exact source balances guard gaps, ordering and replay over already observed holdings.
   if(draft.journalEntries.some(j=>j.source===sourceId&&j.id.startsWith('uh03:'+group.id+':')))unsupported('Kraken-Journal ohne vollständige Quellbuchungen; keine Wiederbelebung.');
   const touched=new Set(actions.flatMap(a=>[a.positionId,a.targetPositionId,a.cashPositionId].filter(Boolean)));
   if(group.cryptoSweep){
    const [move]=actions,spot=group.rows.find(r=>r.values.wallet==='spot / main');
    const from=position(draft,spot,assignments);
    const to=position(draft,group.rows.find(r=>r.values.wallet==='earn / liquid'),assignments);
    const time=new Date(group.rows[0].values.time.replace(' ','T')+'Z').toISOString();
    const history=draft.journalEntries.filter(j=>j.postings.some(p=>touched.has(p.positionId)));
    const [entry]=history,funding=draft.bookings.find(b=>b.journalEntryId===entry?.id);
    if(!nativeAccounting||externalReferences.includes(group.id)||from.accountId===to.accountId||
     from.kind!=='crypto'||to.kind!=='crypto'||from.coinId!==to.coinId||
     history.length!==1||entry.source!==sourceId||entry.type!=='deliver_in'||!entry.sourceTime||entry.sourceTime>time||
     funding?.importSource?.sourceId!==sourceId||funding.external||funding.type!=='deliver_in'||funding.positionId!==from.id||funding.quantityExact!==move.quantity||
     funding.transferMatch||entry.transferGroupId||!sourceUnmodified(draft,funding)||
     !JSON.parse(funding.importSource.sourcePayload).bindings?.some(([stream,id])=>stream===spot.streamId&&id===from.id))
     unsupported('Spot-/Earn-Zuweisung benötigt einen eindeutigen, unveränderten Kraken-Zugang und ein leeres Earn-Ziel.');
   }
   if(explicitPrincipal){
    const operation=group.rows[0].values.subtype==='allocation'?'USD-Zuweisung':'USD-Rückübertragung';
    const time=new Date(group.rows[0].values.time.replace(' ','T')+'Z').toISOString();
    if(draft.journalEntries.some(j=>j.sourceTime>=time&&j.postings.some(post=>touched.has(post.positionId))))
     unsupported('Zeitfolge der '+operation+' gegenüber gespeicherten Vorgängen nicht eindeutig.');
    if(draft.journalEntries.some(j=>unproven.has(j.id)&&j.postings.some(post=>touched.has(post.positionId))))
     unsupported('Älterer USD-Hauptbetrag ohne einzelne Ledger-IDs. Ursprüngliches Paar im selben Import erneut belegen.');
    for(const b of draft.bookings){
     if(b.importSource?.sourceId!==sourceId)continue;
     for(const [stream,id] of JSON.parse(b.importSource.sourcePayload).bindings??[]){
      if(group.rows.some(row=>row.streamId===stream&&assignments[stream]!==id))
       unsupported('Bisherige USD-Wallet-Zuordnung widerspricht der '+operation+'.');
     }
    }
   }
   let mixedAllocation;
   if(mixed){
    if([...touched].some(id=>!existingPositions.has(id)))
     unsupported('Gemischte Kraken-Spot/Earn-Umbuchung benötigt vier bereits zugeordnete Bestände.');
    const ledgerIds=group.rows.map(row=>row.identity).sort();
    const scopedIds=new Set(group.rows.map(row=>digest([sourceId,position(draft,row,assignments).accountId,row.identity])));
    if(draft.journalEntries.some(entry=>entry.evidenceIds?.some(id=>scopedIds.has(id))))
     unsupported('Kraken-Ledger-ID ist bereits an einen anderen Vorgang gebunden.');
    const time=new Date(group.rows[0].values.time.replace(' ','T')+'Z').toISOString();
    if(model.journalEntries.some(entry=>entry.sourceTime>time&&entry.postings.some(post=>touched.has(post.positionId))))
     unsupported('Gemischte Kraken-Umbuchung liegt vor einem gespeicherten Quellvorgang.');
    const predecessors=new Map();
    for(const entry of draft.journalEntries)for(const post of entry.postings)if(touched.has(post.positionId)&&post.quantityDeltaExact!==null&&
     (predecessors.get(post.positionId)?.sequence??0)<entry.sequence)predecessors.set(post.positionId,entry);
    mixedAllocation={group:group.id,ledgerIds,fromWallet:group.mixedPairs[0].debit.values.wallet,
     predecessorIds:[...new Set([...predecessors.values()].map(entry=>entry.id))].sort()};
   }
   const status=openingOverlap(model,actions[0].date,touched,{openings,time:group.rows[0].values.time.replace(' ','T')+'Z'});
   if(status!=='new'){
    if(status!=='opening-included'){markGroup(group);if(sourceReview)blockedRoots.set(group.id,[group.id]);}
    groups.push({id:group.id,status,actions,message:openingOverlapText[status]});
    return;
   }
   const expected=new Map(),streams=new Map();
   for(const row of group.rows){
    const p=position(draft,row,assignments);
    const opening=draft.openingPositions.find(o=>o.positionId===p.id);
    if(opening?.asOf&&opening.asOf>row.values.time.slice(0,10))unsupported('Datierter Anfangsbestand liegt nach diesem Quellenereignis. Kein historisches Aufaddieren.');
    if(opening?.costBasisExact!=null||opening?.realizedPnLExact!=null)unsupported('Bestätigte Kostenbasis im Anfangsbestand bleibt geschützt.');
    const before=qty(p);
    if(!openingConfirmed&&before!==0n&&!openings.has(p.id)&&
     !draft.bookings.some(b=>b.importSource?.sourceId===sourceId&&(b.positionId===p.id||b.reconciliationStatus===KRAKEN_FIAT_EXCHANGE&&b.targetPositionId===p.id))&&
     !draft.journalEntries.some(j=>j.krakenMixedAllocation&&j.postings[1].positionId===p.id)&&
     !(nativeAccounting&&fundedTarget(draft,p,row,opening)))
     unsupported('Bestehenden Anfangsbestand und seinen zeitlichen Bezug ausdrücklich bestätigen.');
    if(!streams.has(p.id))streams.set(p.id,[]);
    streams.get(p.id).push(row);
   }
   for(const [id,rows] of streams){
    const start=qty(draft.positions.find(p=>p.id===id));
    try{
     const trail=krakenBalanceTrail(rows,start);
     expected.set(id,units(trail.at(-1).balanceExact));
     boundaries?.set(rows[0].streamId,{beforeExact:exact(start),balanceExact:trail.at(-1).balanceExact});
    }catch(error){
     if(!sourceReview||!(error instanceof KrakenGroupError))throw error;
     balanceFailures.push({streamId:rows[0].streamId,availableExact:exact(start),code:error.code,reason:error.message});
    }
   }
   if(balanceFailures.length)unsupported(balanceFailures[0].reason);
   if(draft.bookings.some(b=>b.id!==openings.get(b.positionId)?.id&&b.importSource?.sourceId!==sourceId&&[b.positionId,b.targetPositionId,b.cashPositionId].some(id=>touched.has(id))))unsupported('Andere oder manuelle Buchungen benötigen einen ausdrücklichen Quellenabgleich.');
   for(const id of touched){const p=draft.positions.find(p=>p.id===id);if(!nativeAccounting&&p.kind==='crypto'&&(p.costBasisExact!=null||p.costBasisEUR!=null||p.realizedPnLExact!=null||p.realizedPnLEUR!=null))unsupported('Vorhandene bestätigte Kostenbasis oder realisierte Ergebnisse zuerst fachlich abgleichen.');}
   const candidate=transactionAppendDraft(draft);
   for(const [i,action] of actions.entries()){
    const b=appendCSVTransaction(candidate,{...action,id:'uh03:'+group.id+':'+i,
     ...(group.fiatExchange?{krakenFiatExchange:{...group.fiatExchange,predecessorFeeId}}:{})},{
     sourceQualifiedUSDPrincipal:action.fxRate===FX_UNKNOWN&&(mixed||nativeUSDPrincipal(group)),
     sourceQualifiedKrakenMixedAllocation:mixed,
     sourceQualifiedKrakenBuy:Boolean(group.fill&&action.type==='buy'||nativeAccounting&&action.nativeLedgerUSD),
     sourceQualifiedKrakenCash:nativeAccounting,sourceQualifiedKrakenFiatExchange:Boolean(group.fiatExchange)});
    const j=candidate.journalEntries.find(j=>j.id===b.journalEntryId);j.source=sourceId;
    j.sourceTime=new Date(group.rows[0].values.time.replace(' ','T')+'Z').toISOString();
    if(mixedAllocation){
     j.krakenMixedAllocation=mixedAllocation;
     if(candidate.positions.find(p=>p.id===action.positionId).kind==='crypto'){b.amountEUR=null;b.amountExactEUR=null;}
    }
    if(bridge&&i===0)j[sol?'krakenSolanaBridge':eth?'krakenEthereumBridge':'krakenBitcoinBridge']=structuredClone(bridge);
    // Ledger quantities and cash settlement are facts; historical EUR fee valuation/taxes are not.
    const knownTrade=nativeAccounting&&['buy','sell'].includes(action.type)&&Boolean(action.cashPositionId)&&
     !group.fill&&!action.nativeLedgerUSD&&actions.every(x=>x.type!=='fee');
    if(!knownTrade){b.costsVerified=false;b.taxEUR=null;}
    if(group.cryptoSweep){
     j.evidenceIds=[...evidenceIds,...group.rows.map(row=>row.identity)].sort();
     b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;
    }else if(principal)j.evidenceIds=principalIds;
    else if(nativeAccounting){
     j.evidenceIds=[...evidenceIds,...(group.fiatExchange?[group.fiatExchange.feeId]:[])].sort();
     if(['deliver_in','deliver_out'].includes(action.type)){
      const [row]=group.rows,asset=krakenAssetCode(row.values.asset),[network]=nativeImportAsset(asset);
      j.importTransfer={asset,network,hash:importTransactionHash(row.transferHash??row.values.refid)??importTransactionHash(row.values.txid)};
     }
     if(action.type==='reward')j.postings.push({id:j.id+':income',role:'income',positionId:null,accountId:null,
      quantityDeltaExact:null,amountBookEURExact:'0'});
     if(['reward','deliver_in','deliver_out'].includes(action.type)){b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;}
    }
    if(action.type==='fee'&&action.notes.startsWith('Kraken-Gebühr')&&candidate.positions.find(p=>p.id===action.positionId).kind==='crypto'){b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;}
    if(!nativeAccounting)for(const id of touched){const p=candidate.positions.find(p=>p.id===id);if(p.kind==='crypto'){p.costBasisEUR=null;p.costBasisExact=null;p.realizedPnLEUR=null;p.realizedPnLExact=null;}}
    origins[i].ownedSnapshot=bookingOwnership(candidate,b);b.importSource=validateImportSource(origins[i],b.accountId);
   }
   for(const [id,n] of expected)if(qty(candidate.positions.find(p=>p.id===id))!==n)unsupported('Gebuchte Menge und exakter Kraken-Folgesaldo widersprechen sich.');
   if(nativeAccounting)applyJournalCostReplay(candidate,[...touched]);
   else if(!ledgerQuantityAudit(candidate).ok)unsupported('Journal stimmt nicht mit den Beständen überein.');
   if(bridge)candidate.version=Math.max(candidate.version,5);validateKrakenBitcoinBridges(candidate);validateKrakenEthereumBridges(candidate);validateKrakenSolanaBridges(candidate);
   if(mixedAllocation)for(const id of mixedAllocation.ledgerIds)usedMixedLedgerIds.add(id);
   if(group.fiatExchange)usedFiatFeeIds.add(group.fiatExchange.feeId);
   Object.assign(draft,candidate);ready++;groups.push({id:group.id,status:'ready',actions,...(sourceReview?{boundaries}:{})});
  }catch(e){
   markGroup(group);
   if(sourceReview)blockedRoots.set(group.id,dependentOn.length?dependentOn:[group.id]);
   issues.push({id:group.id,message:e.message});
   groups.push({id:group.id,status:'blocked',message:e.message,...(sourceReview?{
    code:e.message===KRAKEN_LEDGER_CONFLICT?'source-conflict':e===group.chronologyIssue&&e.code!=='ambiguous-order'?'chronology':e.code??'booking-guard',
    balanceFailures,boundaries,dependentOn,
   }:{})});
  }
 }
 return {baseline,source,groups,issues,ready,duplicates,excluded:source.groups.length-selected.length,simulated:draft,predecessors};
}
export function confirmKrakenImport(model,inputs,assignments,{baseline,confirmed=false,selectedGroups=null,externalReferences=[],partialConfirmed=false,openingConfirmed=false,bitcoinBridge=null,ethereumBridge=null,solanaBridge=null}={}){
 if(!confirmed||baseline!==JSON.stringify(model))throw Error('Aktuellen Kraken-Prüfplan erneut bestätigen.');
 const plan=previewKrakenImport(model,inputs,assignments,{selectedGroups,externalReferences,openingConfirmed,bitcoinBridge,ethereumBridge,solanaBridge});
 if(plan.issues.length)throw Error('Ungeklärte Gruppen verhindern die Übernahme der Auswahl.');
 if(plan.excluded&&!partialConfirmed)throw Error('Nicht ausgewählte Restgruppen ausdrücklich bestätigen.');
 if(!plan.ready)return model;
 safeImport(JSON.parse(backup(plan.simulated)));
 return plan.simulated;
}

/** Original export proves the complete group, including separate fee legs.
 * Bounded first contract: terminal groups only. Never detach the sole source
 * from an economic event or reinterpret scan-reflected Bitcoin quantities.
 */
export function previewKrakenWithdrawal(model,inputs,assignments,options={}){
 const baseline=JSON.stringify(model),{selectedGroups}=options;
 if(!Array.isArray(selectedGroups)||selectedGroups.length!==1)throw Error('Genau eine vollständige Kraken-Gruppe zur Rücknahme auswählen.');
 safeImport(JSON.parse(backup(model)));validateKrakenWithdrawals(model);
 const plan=previewKrakenImport(model,inputs,assignments,options),group=plan.groups[0];
 if(plan.issues.length||group?.status!=='existing'||plan.duplicates!==1)throw Error('Vollständige unveränderte Originalgruppe erforderlich. '+(plan.issues[0]?.message||''));
 const id=selectedGroups[0],originals=group.actions.map((_,i)=>{
  const booking=model.bookings.find(b=>b.id==='uh03:'+id+':'+i),journal=model.journalEntries.find(j=>j.id===booking?.journalEntryId);
  if(!booking||!journal||journal.id!==booking.id||journal.source!==KRAKEN_SOURCE||!sourceUnmodified(model,booking)||booking.transferMatch)throw Error('Kraken-Gruppe wurde geändert oder ist verknüpft.');
  const knownBooking='id type date positionId accountId positionName quantity quantityExact unitPrice feeEUR taxEUR fxRate fxRateDate fxSource amountEUR amountExactEUR targetPositionId external notes journalEntryId cashPositionId reconciliationStatus targetQuantityExact costsVerified importSource'.split(' '),knownJournal='id type date recordedAt sequence postings cashPositionId status source sourceTime krakenBitcoinBridge krakenEthereumBridge krakenSolanaBridge nativeCurrency'.split(' '),knownPosting='id role positionId accountId quantityDeltaExact amountBookEURExact'.split(' ');
  if(group.principal&&journal.status===UNPRICED_USD_PRINCIPAL&&journal.evidenceIds?.length===4)knownJournal.push('evidenceIds');
  if(Object.keys(booking).some(k=>!knownBooking.includes(k))||Object.keys(journal).some(k=>!knownJournal.includes(k))||journal.postings.some(p=>Object.keys(p).some(k=>!knownPosting.includes(k)))||!Number.isSafeInteger(journal.sequence))throw Error('Unbekannte Gruppenfelder oder Journalreihenfolge zuerst abgleichen.');
  return structuredClone({booking,journal,flows:model.externalCashFlows.filter(f=>f.id===booking.id)});
 });
 const ids=new Set(originals.map(o=>o.booking.id)),touched=new Set(originals.flatMap(o=>o.journal.postings.map(p=>p.positionId).filter(Boolean)));
 const targets=[id,...ids,...originals.flatMap(o=>o.journal.postings.map(p=>p.id))];
 let nodes=0;
 const references=(v,depth=0)=>{
  if(++nodes>200000||depth>64)throw Error('Referenzprüfung überschreitet das sichere Prüflimit.');
  return typeof v==='string'?targets.some(id=>v.includes(id)):v&&typeof v==='object'?Object.entries(v).some(([k,v])=>targets.includes(k)||references(v,depth+1)):false;
 };
 const draft=structuredClone(model);
 draft.bookings=draft.bookings.filter(b=>!ids.has(b.id));draft.journalEntries=draft.journalEntries.filter(j=>!ids.has(j.id));draft.externalCashFlows=draft.externalCashFlows.filter(f=>!ids.has(f.id));
 if(references({...draft,bookingPresentation:undefined}))throw Error('Weitere Quellen oder abhängige Nachweise verhindern die isolierte Gruppenrücknahme.');
 const first=Math.min(...originals.map(o=>o.journal.sequence));
 for(const j of draft.journalEntries.filter(j=>j.postings.some(p=>touched.has(p.positionId)))){
  if(j.source!==KRAKEN_SOURCE||!Number.isSafeInteger(j.sequence)||j.sequence>=first)throw Error('Spätere oder fremde Buchungen im betroffenen Quellbereich zuerst abgleichen.');
  const b=draft.bookings.find(b=>b.journalEntryId===j.id);
  if(!b||!sourceUnmodified(draft,b))throw Error('Frühere Quellbuchungen wurden geändert.');
 }
 const changes=[];
 for(const positionId of touched){
  const p=draft.positions.find(p=>p.id===positionId),opening=draft.openingPositions.find(o=>o.positionId===positionId);
  const usd=p?.kind==='cash'&&p.currency==='USD'&&originals.every(o=>o.journal.status===UNPRICED_USD_PRINCIPAL);
  if(!p||p.wallet?.enabled||p.currency!=='EUR'&&!usd||!['cash','crypto'].includes(p.kind)||!opening||[p.costBasisExact,p.costBasisEUR,p.realizedPnLExact,p.realizedPnLEUR,opening.costBasisExact,opening.realizedPnLExact].some(v=>v!=null))throw Error('Wallet, fehlender Anfangsbestand oder bestätigte Kosten-/Ergebniswerte bleiben geschützt.');
  const delta=originals.reduce((sum,o)=>sum+o.journal.postings.filter(p=>p.positionId===positionId&&p.quantityDeltaExact!=null).reduce((n,p)=>n+units(p.quantityDeltaExact),0n),0n),before=qty(p),after=before-delta;
  if(after<0n)throw Error('Rücknahme würde einen negativen Bestand erzeugen.');
  changes.push({positionId,before:exact(before),after:exact(after),delta:exact(-delta)});p.quantityExact=exact(after);p.quantity=Number(p.quantityExact);
 }
 // A coherent journal alone does not prove that a later edited opening still
 // belongs to this original export. Anchor both sides of the inverse to the
 // original exact stream balances, never to a changed observed baseline.
 const sourceGroup=plan.source.groups.find(g=>g.id===id),streams=new Map();
 for(const row of sourceGroup.rows){
  const p=position(draft,row,assignments),opening=draft.openingPositions.find(o=>o.positionId===p.id);
  if(opening.asOf&&opening.asOf>row.values.time.slice(0,10))throw Error('Geänderter datierter Anfangsbestand liegt nach der Originalgruppe.');
  if(!streams.has(p.id))streams.set(p.id,[]);streams.get(p.id).push(row);
 }
 for(const [positionId,rows] of streams){
  const trail=krakenBalanceTrail(rows,qty(draft.positions.find(p=>p.id===positionId)));
  if(units(trail.at(-1).balanceExact)!==qty(model.positions.find(p=>p.id===positionId)))throw Error('Aktueller Bestand widerspricht dem unveränderten Kraken-Endsaldo der Gruppe.');
 }
 if(draft.bookingPresentation)setArchivePresentation(draft,{bookingIds:draft.bookingPresentation.archivedIds.filter(id=>!ids.has(id))});
 if(!ledgerQuantityAudit(draft).ok)throw Error('Rücknahme widerspricht dem vollständigen chronologischen Journal.');
 return {baseline,group:id,originals,changes,simulated:draft,excluded:plan.excluded};
}
export function confirmKrakenWithdrawal(model,inputs,assignments,{baseline,confirmed=false,partialConfirmed=false,at=new Date().toISOString(),...options}={}){
 if(!confirmed||baseline!==JSON.stringify(model))throw Error('Aktuelle Gruppenrücknahme erneut prüfen und bestätigen.');
 const plan=previewKrakenWithdrawal(model,inputs,assignments,options);
 if(plan.excluded&&!partialConfirmed)throw Error('Nicht ausgewählte Restgruppen ausdrücklich bestätigen.');
 const draft=plan.simulated,id=krakenWithdrawalId(plan.group);
 draft.journalEntries.push(validateJournalEntry({id,type:'uh03-undo',date:at.slice(0,10),recordedAt:at,sequence:nextJournalSequence(model),source:KRAKEN_SOURCE,status:'removed',postings:[{id:id+':documentation',role:'documentation',positionId:null,accountId:null,quantityDeltaExact:null,amountBookEURExact:'0'}],krakenWithdrawal:{version:1,group:plan.group,count:plan.originals.length,originals:plan.originals,digest:withdrawalDigest(plan.originals)}}));
 validateKrakenWithdrawals(draft);safeImport(JSON.parse(backup(draft)));
 return draft;
}
