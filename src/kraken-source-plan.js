/** UH03 source facts. No journal arithmetic, matching by amount, or persistence. */
import {parseKrakenLedgerCSV,KRAKEN_LEDGER_HEADERS} from './kraken-ledger.js';
import {reconcileKrakenFills} from './kraken-trades.js';
import {sourceDigest} from './import-identity.js';
import {units,exact} from './decimal.js';
const digest=v=>sourceDigest(JSON.stringify(v));
const streamOf=v=>JSON.stringify([v.asset,v.wallet,v.subclass]);
const abs=n=>n<0n?-n:n;
const referenceOf=row=>row.values.refid?digest(['kraken-ref-v1',row.values.refid]):digest(['unidentified',row.identity,row.payloadDigest]);
const allocation=v=>v.type==='earn'&&['autoallocation','autoallocate'].includes(v.subtype);
const feeCredit=v=>v.type==='trade'&&v.subclass==='internal'&&v.asset==='FEE';
const fiatSpot=v=>v.type==='trade'&&['','tradespot'].includes(v.subtype)&&v.aclass==='currency'&&v.wallet==='spot / main';
export const KRAKEN_LEDGER_CONFLICT='Dieselbe Ledger-ID enthält widersprüchliche Quellfelder.';
const ledgerIdentity=txid=>digest(['kraken-ledger-v1',txid]);
function fiatExchange(rows,credits,feeIdentities,observations){
 if(rows.length!==2||credits.length!==1||rows.some(r=>!fiatSpot(r.values)||r.values.subclass!=='fiat'||r.issues.length)||
  rows.map(r=>r.values.asset).sort().join(',')!=='EUR,USD'||rows.some(r=>r.amountExact===null||r.feeExact===null||r.balanceExact===null))return null;
 const debit=rows.find(r=>units(r.amountExact)<0n),credit=rows.find(r=>units(r.amountExact)>0n);
 const claims=rows.filter(r=>units(r.feeExact)>0n),[fee]=credits,v=fee.values;
 const feeId=ledgerIdentity(v.txid);
 if(!debit||!credit||claims.length!==1||claims[0].values.feecurrency!=='FEE'||
  !fiatSpot(v)||v.feecurrency!=='FEE'||v.time!==debit.values.time||v.time!==credit.values.time||fee.transferHash||
  !v.refid||v.refid!==debit.values.refid||!v.txid||feeIdentities.get(feeId)?.size!==1||observations.has(feeId)||
  fee.issues.some(issue=>!issue.startsWith('Identische txid-Wiederholung')))return null;
 const n=fee.numbers;
 if(n.amount===null||n.fee===null||n.balance===null||units(n.balance)<0n||
  !(units(n.amount)<0n&&n.fee==='0'||n.amount==='0'&&units(n.fee)>0n)||
  units(n.fee)-units(n.amount)!==units(claims[0].feeExact))return null;
 return {feeId,fee:claims[0].feeExact,feeBalance:n.balance,
  payload:digest(KRAKEN_LEDGER_HEADERS.map(h=>v[h]))};
}
/** Documentary multi-asset principal allocation, never pairing by aggregate sum.
 * One native reference/time owns exactly one debit and credit per declared asset.
 * Wallet names/direction, subclass and zero fees are part of this bounded proof.
 */
export function krakenAutoallocationPairs(rows){
 return autoallocationPairs(rows,false);
}
function autoallocationPairs(rows,mixedUSD){
 if(rows.length<4||rows.length>24||rows.length%2||rows.some(r=>r.issues.length||r.values.type!=='earn'||r.values.subtype!=='autoallocation'||r.values.aclass!=='currency'||r.amountExact===null||r.feeExact!=='0')||new Set(rows.map(r=>r.values.refid)).size!==1||!rows[0].values.refid||new Set(rows.map(r=>r.values.time)).size!==1)return null;
 const assets=new Map(),identities=new Set();
 for(const row of rows){
  if(!row.identity||identities.has(row.identity))return null;identities.add(row.identity);
  const list=assets.get(row.values.asset)||[];list.push(row);assets.set(row.values.asset,list);
 }
 const pairs=[],directions=new Set();
 for(const [asset,legs] of [...assets].sort(([a],[b])=>a.localeCompare(b))){
  if(legs.length!==2)return null;
  const debit=legs.find(r=>units(r.amountExact)<0n),credit=legs.find(r=>units(r.amountExact)>0n);
  if(!debit||!credit||units(debit.amountExact)!==-units(credit.amountExact)||debit.values.subclass!==credit.values.subclass||!['crypto','stable_coin','fiat'].includes(debit.values.subclass)||
   mixedUSD&&asset==='USD'&&debit.values.subclass!=='fiat'||
   debit.values.subclass==='fiat'&&asset!=='EUR'&&!(mixedUSD&&asset==='USD'))return null;
  const direction=JSON.stringify([debit.values.wallet,credit.values.wallet]);
  if(!['["spot / main","earn / liquid"]','["earn / liquid","spot / main"]'].includes(direction))return null;
  directions.add(direction);pairs.push({asset,debit,credit});
 }
 return directions.size===1?pairs:null;
}
// Only a complete, single-asset sweep into an empty Earn wallet. Multi-asset
// references, migration, fiat, partial legs and ambiguous fees stay separate.
function cryptoSweep(members){
 if(members.length!==2||members.some(r=>r.exclusion!=='autoallocation'||r.issues.length||!r.identity||
  !r.values.refid||r.transferHash||r.values.subtype!=='autoallocation'||r.values.subclass!=='crypto'||
  r.values.aclass!=='currency'||r.feeExact!=='0'||r.values.feecurrency&&r.values.feecurrency!==r.values.asset||
  r.amountExact===null||r.balanceExact===null))return false;
 const debit=members.find(r=>r.values.wallet==='spot / main'),credit=members.find(r=>r.values.wallet==='earn / liquid');
 return debit&&credit&&debit.identity!==credit.identity&&debit.values.time===credit.values.time&&
  debit.values.asset===credit.values.asset&&debit.balanceExact==='0'&&credit.beforeExact==='0'&&
  units(credit.amountExact)>0n&&units(debit.amountExact)===-units(credit.amountExact);
}
/** Each Ledger ID owns its complete payload; refid groups never replace leg identities. */
export function prepareKrakenSourcePlan(inputs,{nativeAccounting=false}={}){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>20)throw Error('Kraken: 1 bis 20 Originaldateien erforderlich.');
 const trades=[],fx=[],variants=new Map(),ledgerRecords=[],conflicts=new Set(),fees=new Map(),feeIdentities=new Map();let repeated=0,total=0;
 const documents=inputs.map(input=>{
  const doc=typeof input==='string'?parseKrakenLedgerCSV(input):input;total+=doc.rows.length;
  if(total>5000)throw Error('Kraken: insgesamt maximal 5.000 Quellzeilen.');
  return doc;
 });
 const mixedRefs=new Set(),unprojectedAllocations=[];
 if(nativeAccounting)for(const doc of documents){
  if(doc.kind!=='kraken-ledger-preview')continue;
  for(const {values:v} of doc.rows)if(allocation(v)&&v.asset==='USD'&&v.refid)mixedRefs.add(v.refid);
 }
 for(const [fileIndex,doc] of documents.entries()){
  if(doc.kind==='kraken-trades'){trades.push(doc);continue;}
  if(doc.kind==='kraken-fx'){fx.push(doc);continue;}
  if(doc.kind!=='kraken-ledger-preview')throw Error('Kraken: Das Buchungsjournal benötigt den nativen CSV-Ledgerexport.');
  for(const row of doc.rows){
   const v=row.values;
   const payloadDigest=digest([...KRAKEN_LEDGER_HEADERS.map(h=>[h,v[h]]),...(row.transferHash?[['txhash',row.transferHash]]:[])]);
   // Source account binding is deliberately absent here, supplied by the later confirmed import.
   const identity=v.txid?ledgerIdentity(v.txid):null;
   const excluded=!mixedRefs.has(v.refid)&&(feeCredit(v)||nativeAccounting&&allocation(v));
   const key=identity??digest(['unidentified',variants.size,payloadDigest]);
   if(!variants.has(key))variants.set(key,new Map());
   const versions=variants.get(key),repeat=versions.has(payloadDigest);
   if(!repeat)versions.set(payloadDigest,{identity,payloadDigest,values:v,transferHash:row.transferHash,
    numbers:row.numbers,issues:[...row.issues],occurrences:[],excluded});
   const occurrence={file:fileIndex,line:row.line};
   versions.get(payloadDigest).occurrences.push(occurrence);
   ledgerRecords.push({...occurrence,identity,payloadDigest,refid:v.refid,excluded,status:repeat?'duplicate':'observed'});
   if(repeat&&!excluded)repeated++;
   if(nativeAccounting&&feeCredit(v)){
    const signature=JSON.stringify([KRAKEN_LEDGER_HEADERS.map(h=>v[h]),row.transferHash??null]);
    const list=fees.get(v.refid)??new Map();
    list.set(signature,row);fees.set(v.refid,list);
    const seen=feeIdentities.get(identity)??new Set();
    seen.add(signature);feeIdentities.set(identity,seen);
   }
   if(nativeAccounting&&!mixedRefs.has(v.refid)&&allocation(v)){
    unprojectedAllocations.push({streamId:digest(['kraken-stream-v1',streamOf(v)]),time:v.time,
     identity});
   }
  }
 }
 // Keep all asserted references, including collisions with documentary-only legs.
 const rows=[],observations=new Set(),references=new Map();
 for(const [key,versions] of variants){
  if(versions.size>1)conflicts.add(key);
  for(const {excluded,...row} of versions.values()){
   const id=referenceOf(row);
   if(!references.has(id))references.set(id,[]);
   row.exclusion=excluded?(feeCredit(row.values)?'fee-credit':'autoallocation'):null;
   references.get(id).push(row);
   if(excluded&&versions.size===1)continue;
   observations.add(key);
   rows.push(row);
  }
 }
 for(const members of references.values())for(const row of members){
  // A duplicate in an overlapping export is documentary repetition, a changed ID is a conflict.
  row.issues=row.issues.filter(s=>!s.startsWith('Identische txid-Wiederholung')&&!(s==='Gebührenwährung nicht ausdrücklich deklariert.'&&row.numbers.fee==='0'));
  // A declared exact zero has no fee movement to denominate. Unknown fees stay blocked.
  if(conflicts.has(row.identity)||!row.exclusion&&feeIdentities.has(row.identity))row.issues.push(KRAKEN_LEDGER_CONFLICT);
  const {amount,fee,balance}=row.numbers,v=row.values;
  const thirdAsset=fee!==null&&units(fee)>0n&&v.feecurrency!==v.asset;
  const balanceFee=nativeAccounting&&thirdAsset?'0':fee;
  row.streamId=digest(['kraken-stream-v1',streamOf(v)]);
  row.amountExact=amount;row.feeExact=fee;row.balanceExact=balance;
  row.beforeExact=amount===null||fee===null||balance===null?null:exact(units(balance)-units(amount)+units(balanceFee));
  row.deltaExact=amount===null||fee===null?null:exact(units(amount)-units(balanceFee));
  // The documented Kraken balance equation is in the row's asset. Never convert fee currency.
  if(thirdAsset&&!nativeAccounting)row.issues.push('Gebührenasset widerspricht dem Asset der Kraken-Saldobewegung.');
 }
 const sweeps=new Set(),sweepIds=new Set();
 if(nativeAccounting)for(const [id,members] of references){
  if(!cryptoSweep(members))continue;
  sweeps.add(id);
  for(const row of members){
   row.exclusion=null;rows.push(row);sweepIds.add(row.identity);
   repeated+=row.occurrences.length-1;
  }
 }
 const groups=new Map();
 for(const row of rows){
  const groupKey=referenceOf(row);
  if(!groups.has(groupKey))groups.set(groupKey,{id:groupKey,rows:[]});groups.get(groupKey).rows.push(row);
 }
 const omitted=unprojectedAllocations.filter(r=>!sweepIds.has(r.identity));
 const omittedIds=new Set(omitted.map(row=>row.identity));
 const result=[...groups.values()].map(g=>{
  const issues=g.rows.flatMap(r=>r.issues),nonzero=g.rows.filter(r=>r.amountExact!==null&&units(r.amountExact)!==0n);
  const positive=nonzero.filter(r=>units(r.amountExact)>0n),negative=nonzero.filter(r=>units(r.amountExact)<0n);
  const mixedCandidate=mixedRefs.has(g.rows[0].values.refid);
  const mixedPairs=mixedCandidate&&g.rows.length===4?autoallocationPairs(g.rows,true):null;
  const feeProof=nativeAccounting&&!mixedCandidate?fiatExchange(g.rows,[...(fees.get(g.rows[0].values.refid)?.values()??[])],feeIdentities,observations):null;
  const conversion=feeProof&&!omittedIds.has(feeProof.feeId)?feeProof:null;
  let kind='unresolved';
  if(g.rows.some(({values:v})=>v.type==='earn'&&v.subtype==='migration')){
   kind='earn-migration-review';
   issues.push('Kraken Earn-Migration bleibt offen. Zusammengehörige Quell- und Zielkonten und ihre Bestände belegen.');
  }
  else if(mixedCandidate){
   if(mixedPairs?.length===2&&mixedPairs.some(pair=>pair.asset==='USD')&&g.rows.every(row=>row.beforeExact!==null&&row.balanceExact!==null&&
    !row.transferHash&&!omittedIds.has(row.identity)))kind='mixed-usd-allocation';
   else issues.push('Gemischte Kraken-Spot/Earn-Umbuchung benötigt vier eindeutige USD- und Gegenasset-Beine.');
  }
  else if(conversion)kind='fiat-exchange';
  else if(g.rows.every(r=>['trade','spend','receive'].includes(r.values.type))&&positive.length===1&&negative.length===1){
   kind='exchange';
   if(nativeAccounting&&g.rows.every(r=>r.values.subclass==='fiat')&&g.rows.map(r=>r.values.asset).sort().join(',')==='EUR,USD')
    issues.push('EUR/USD-Umtausch benötigt zwei belegte Fiatbeine und genau einen passenden FEE-Ledger-Abgang.');
  }
  else if(g.rows.every(r=>r.values.type==='earn'&&r.values.subtype==='reward')&&positive.length===1&&!negative.length)kind='reward';
  else if(g.rows.every(r=>r.values.type==='transfer'||r.values.type==='earn'&&['allocation','deallocation','autoallocation','autoallocate'].includes(r.values.subtype))&&positive.length===1&&negative.length===1&&positive[0].values.asset===negative[0].values.asset&&units(positive[0].amountExact)===-units(negative[0].amountExact))kind='internal-transfer';
  else if(krakenAutoallocationPairs(g.rows))kind='internal-transfer-batch';
  else if(g.rows.every(r=>r.values.type==='deposit')&&positive.length===1&&!negative.length)kind='deposit-review';
  else if(g.rows.every(r=>r.values.type==='withdrawal')&&negative.length===1&&!positive.length)kind='withdrawal-review';
  if(new Set(g.rows.map(r=>r.values.time)).size!==1)issues.push('Referenzgruppe enthält verschiedene Zeitpunkte; keine automatische Ausführungsreihenfolge.');
  if(kind==='unresolved')issues.push('Beine oder Ereignisklasse nicht eindeutig belegt.');
  const movements=new Map();
  for(const r of g.rows){
   if(!movements.has(r.streamId))movements.set(r.streamId,{streamId:r.streamId,asset:r.values.asset,wallet:r.values.wallet,subclass:r.values.subclass,amount:0n,fee:0n,known:true});
   const m=movements.get(r.streamId);
   if(r.amountExact===null||r.feeExact===null)m.known=false;else{m.amount+=units(r.amountExact);m.fee+=units(r.amountExact)-units(r.deltaExact);}
  }
  return {id:g.id,kind,...(sweeps.has(g.id)?{cryptoSweep:true}:{}),issues:[...new Set(issues)],rows:g.rows,members:references.get(g.id),...(mixedCandidate?{mixedCandidate,mixedPairs}:{}),
   outgoing:negative.map(r=>({identity:r.identity,streamId:r.streamId,quantityExact:exact(abs(units(r.amountExact)))})),
   incoming:positive.map(r=>({identity:r.identity,streamId:r.streamId,quantityExact:r.amountExact})),
   movements:[...movements.values()].map(m=>({streamId:m.streamId,asset:m.asset,wallet:m.wallet,subclass:m.subclass,amountExact:m.known?exact(m.amount):null,feeExact:m.known?exact(m.fee):null,deltaExact:m.known?exact(m.amount-m.fee):null})),
   ...(conversion?{fiatExchange:conversion}:{}),
   payloadDigest:digest([...g.rows.map(r=>[r.identity,r.payloadDigest]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),
    ...(conversion?[[conversion.feeId,conversion.payload]]:[])])};
 });
 if(fx.length&&!trades.length)throw Error('Kraken: Zum FX-Beleg den zugehörigen Trades-Export ergänzen.');
 if(trades.length){
  if(!rows.length)throw Error('Kraken: Zugehörigen Ledger-Export ergänzen. Noch keine Buchung möglich.');
  reconcileKrakenFills(trades,fx,result);
  for(const group of result)if(group.fill){
   group.kind='spot-usd-buy';
   group.payloadDigest=digest([group.payloadDigest,group.fill]);
  }
 }
 // The qualified currency exchange already owns this independent fee proof.
 for(const group of result)if(group.fiatExchange)for(const row of group.members)
  if(row.identity===group.fiatExchange.feeId)row.exclusion=null;
 const accounting=new Map(result.map(group=>[group.id,group]));
 const sourceGroups=[...references].map(([id,members])=>{
  const group=accounting.get(id);
  return {id,members,kind:group?.kind??'documentary',status:group?.issues.length?'unresolved':group?'candidate':'documentary'};
 });
 const feeProofs=new Set(result.flatMap(g=>g.fiatExchange?[g.fiatExchange.feeId]:[]));
 return {kind:'kraken-source-plan',version:1,writeEnabled:false,ready:false,groups:result,sourceGroups,observations:rows,repeated,conflicts:conflicts.size,
  ledgerRecords:ledgerRecords.map(({excluded,...record})=>({
   ...record,status:conflicts.has(record.identity)?'conflict':excluded&&!feeProofs.has(record.identity)&&!sweepIds.has(record.identity)?'excluded':record.status
  })),unprojectedAllocations:omitted};
}
