/** UH03 source facts. No journal arithmetic, matching by amount, or persistence. */
import {parseKrakenLedgerCSV,KRAKEN_LEDGER_HEADERS} from './kraken-ledger.js';
import {reconcileKrakenFills} from './kraken-trades.js';
import {sourceDigest} from './import-identity.js';
import {units,exact} from './decimal.js';
const digest=v=>sourceDigest(JSON.stringify(v));
const streamOf=v=>JSON.stringify([v.asset,v.wallet,v.subclass]);
const referenceOf=row=>row.values.refid?digest(['kraken-ref-v1',row.values.refid]):digest(['unidentified',row.identity,row.payloadDigest]);
const abs=n=>n<0n?-n:n;
export const KRAKEN_LEDGER_CONFLICT='Dieselbe Ledger-ID enthält widersprüchliche Quellfelder.';
/** Documentary multi-asset principal allocation, never pairing by aggregate sum.
 * One native reference/time owns exactly one debit and credit per declared asset.
 * Wallet names/direction, subclass and zero fees are part of this bounded proof.
 */
export function krakenAutoallocationPairs(rows){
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
  if(!debit||!credit||units(debit.amountExact)!==-units(credit.amountExact)||debit.values.subclass!==credit.values.subclass||!['crypto','stable_coin','fiat'].includes(debit.values.subclass)||debit.values.subclass==='fiat'&&asset!=='EUR')return null;
  const direction=JSON.stringify([debit.values.wallet,credit.values.wallet]);
  if(!['["spot / main","earn / liquid"]','["earn / liquid","spot / main"]'].includes(direction))return null;
  directions.add(direction);pairs.push({asset,debit,credit});
 }
 return directions.size===1?pairs:null;
}
/** Each Ledger ID owns its complete payload; refid groups never replace leg identities. */
export function prepareKrakenSourcePlan(inputs,{nativeAccounting=false}={}){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>20)throw Error('Kraken: 1 bis 20 Originaldateien erforderlich.');
 const trades=[],fx=[],byIdentity=new Map(),records=[];let repeated=0,total=0,conflicts=0;
 for(const [fileIndex,input] of inputs.entries()){
  const doc=typeof input==='string'?parseKrakenLedgerCSV(input):input;total+=doc.rows.length;
  if(total>5000)throw Error('Kraken: insgesamt maximal 5.000 Quellzeilen.');
  if(doc.kind==='kraken-trades'){trades.push(doc);continue;}
  if(doc.kind==='kraken-fx'){fx.push(doc);continue;}
  for(const row of doc.rows){
   const v=row.values;
   const exclusion=v.type==='trade'&&v.subclass==='internal'&&v.asset==='FEE'?'fee-credit':
    nativeAccounting&&v.type==='earn'&&['autoallocation','autoallocate'].includes(v.subtype)?'autoallocation':null;
   const payloadDigest=digest([...KRAKEN_LEDGER_HEADERS.map(h=>[h,v[h]]),...(row.transferHash?[['txhash',row.transferHash]]:[])]);
   // Source account binding is deliberately absent here, supplied by the later confirmed import.
   const identity=v.txid?digest(['kraken-ledger-v1',v.txid]):null;
   const key=identity??digest(['unidentified',byIdentity.size,payloadDigest]);
   if(!byIdentity.has(key))byIdentity.set(key,new Map());
   const variants=byIdentity.get(key);
   const repeat=variants.has(payloadDigest);
   if(!repeat)variants.set(payloadDigest,{identity,payloadDigest,values:v,transferHash:row.transferHash,numbers:row.numbers,issues:[...row.issues],occurrences:[],exclusion});
   const occurrence={file:fileIndex,line:row.line};
   variants.get(payloadDigest).occurrences.push(occurrence);
   records.push({...occurrence,identity,payloadDigest,refid:v.refid,
    status:exclusion?'excluded':repeat?'duplicate':'observed',variants});
   if(repeat&&!exclusion)repeated++;
  }
 }
 const members=[];
 for(const variants of byIdentity.values()){
  const conflict=variants.size>1;
  if(conflict)conflicts++;
  for(const row of variants.values()){
   if(conflict)row.issues.push(KRAKEN_LEDGER_CONFLICT);
   members.push(row);
  }
 }
 const references=new Map();
 for(const row of members){
  // A declared exact zero has no fee movement to denominate. Unknown fees stay blocked.
  row.issues=row.issues.filter(s=>!s.startsWith('Identische txid-Wiederholung')&&!(s==='Gebührenwährung nicht ausdrücklich deklariert.'&&row.numbers.fee==='0'));
  const {amount,fee,balance}=row.numbers,v=row.values;
  const thirdAsset=fee!==null&&units(fee)>0n&&v.feecurrency!==v.asset;
  const balanceFee=nativeAccounting&&thirdAsset?'0':fee;
  row.streamId=digest(['kraken-stream-v1',streamOf(v)]);
  row.amountExact=amount;row.feeExact=fee;row.balanceExact=balance;
  row.beforeExact=amount===null||fee===null||balance===null?null:exact(units(balance)-units(amount)+units(balanceFee));
  row.deltaExact=amount===null||fee===null?null:exact(units(amount)-units(balanceFee));
  // The documented Kraken balance equation is in the row's asset. Never convert fee currency.
  if(thirdAsset&&!nativeAccounting)row.issues.push('Gebührenasset widerspricht dem Asset der Kraken-Saldobewegung.');
  const id=referenceOf(row);
  if(!references.has(id))references.set(id,[]);
  references.get(id).push(row);
 }
 // Keep the established journal projection and its payload digest stable. The
 // reference register also carries documentary and excluded legs and their balances.
 const rows=members.filter(row=>!row.exclusion||row.issues.includes(KRAKEN_LEDGER_CONFLICT));
 const groups=new Map();
 for(const row of rows){
  const groupKey=referenceOf(row);
  if(!groups.has(groupKey))groups.set(groupKey,{id:groupKey,rows:[]});groups.get(groupKey).rows.push(row);
 }
 const result=[...groups.values()].map(g=>{
  const issues=g.rows.flatMap(r=>r.issues),nonzero=g.rows.filter(r=>r.amountExact!==null&&units(r.amountExact)!==0n);
  const positive=nonzero.filter(r=>units(r.amountExact)>0n),negative=nonzero.filter(r=>units(r.amountExact)<0n);
  let kind='unresolved';
  if(g.rows.every(r=>['trade','spend','receive'].includes(r.values.type))&&positive.length===1&&negative.length===1)kind='exchange';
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
  return {id:g.id,kind,issues:[...new Set(issues)],rows:g.rows,members:references.get(g.id),
   outgoing:negative.map(r=>({identity:r.identity,streamId:r.streamId,quantityExact:exact(abs(units(r.amountExact)))})),
   incoming:positive.map(r=>({identity:r.identity,streamId:r.streamId,quantityExact:r.amountExact})),
   movements:[...movements.values()].map(m=>({streamId:m.streamId,asset:m.asset,wallet:m.wallet,subclass:m.subclass,amountExact:m.known?exact(m.amount):null,feeExact:m.known?exact(m.fee):null,deltaExact:m.known?exact(m.amount-m.fee):null})),
   payloadDigest:digest(g.rows.map(r=>[r.identity,r.payloadDigest]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))};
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
 const accounting=new Map(result.map(group=>[group.id,group]));
 const sourceGroups=[...references].map(([id,members])=>{
  const group=accounting.get(id);
  return {id,members,kind:group?.kind??'documentary',status:group?.issues.length?'unresolved':group?'candidate':'documentary'};
 });
 return {kind:'kraken-source-plan',version:1,writeEnabled:false,ready:false,groups:result,sourceGroups,observations:rows,repeated,conflicts,
  ledgerRecords:records.map(({variants,...record})=>variants.size>1?{...record,status:'conflict'}:record)};
}
