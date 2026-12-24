import {importWasDeleted} from './import-identity.js';
/** UH03: native source observations orchestrate the existing journal only. */
import {parseBitpandaCSV,canonicalBitpandaType,bitpandaBookingIssues} from './bitpanda-preview.js';
import {sourceDigest,importSourceKey,sourceUnmodified,bookingOwnership,validateImportSource,nativeImportAsset,importTransactionHash} from './import-identity.js';
import {appendCSVTransaction,transactionAppendDraft,ledgerQuantityAudit,validateJournalEntry,nextJournalSequence,openingOverlap,openingOverlapText,journalOpeningIndex,applyJournalCostReplay} from './transactions.js';
import {BITPANDA_SOURCE,bitpandaWithdrawalId,bitpandaWithdrawalDigest,validateBitpandaWithdrawals} from './bitpanda-withdrawal-evidence.js';
import {setArchivePresentation} from './booking-history.js';
import {units,exact,div} from './decimal.js';
import {backup,safeImport} from './model.js';
import {assetKey} from './assets.js';
export {BITPANDA_SOURCE};
const digest=v=>sourceDigest(JSON.stringify(v));
const fail=(message,code)=>{throw Object.assign(Error(message),{code});};
const qty=p=>units(p.quantityExact??p.quantity);
const stakingKinds=new Set(['transfer (stake)','transfer (unstake)']);
const bitpandaStreams=row=>[row.streamId,row.cashStreamId,row.earnStreamId].filter(Boolean);
export const bitpandaProductStream=v=>digest(['bitpanda-product-v1',v['Asset class'],v['Product ID'],v.Asset]);
export const bitpandaEarnStream=row=>digest(['bitpanda-earn-v1',row.values['Asset class'],row.values['Product ID'],row.asset]);
const swapRow=row=>row.values['Transaction Type']==='swap';
export const bitpandaTime=row=>row.issues.some(issue=>issue.startsWith('Timestamp:'))?-Infinity:Date.parse(row.values.Timestamp);
export const requiresFiatCreditProof=row=>row.kind==='deposit'&&row.values['In/Out']==='incoming'&&
 row.values['Asset class']==='Fiat'&&row.asset==='EUR'&&units(row.numbers.Fee??'0')>0n;
const creditProofMessage='EUR-Gutschrift mit Gebühr anhand eines separaten Bitpanda-Belegs prüfen.';

function fiatCreditOffer(row,position,model){
 const {values:v,numbers:n}=row;
 if(n['Tax Fiat']!==null&&n['Tax Fiat']!=='0')
  fail('Ausgewiesene Steuer benötigt einen gesonderten belegten Nettobetragsabgleich.','tax-reconciliation-open');
 const gross=n['Amount Fiat'],fee=n.Fee;
 const net=gross===null?null:exact(units(gross)-units(fee));
 if(v['Fee asset']!=='EUR'||!['','-','EUR'].includes(v.Asset)||net===null||units(net)<=0n||
  n['Amount Asset']!==null&&![gross,net].includes(n['Amount Asset']))
  fail('Die Quellzeile belegt keine widerspruchsfreie EUR-Gutschrift mit EUR-Gebühr.');
 const wallet=model.positions.find(p=>p.id===position),account=model.accounts.find(a=>a.id===wallet?.accountId);
 if(!wallet||wallet.kind!=='cash'||wallet.currency!=='EUR'||wallet.wallet?.enabled||wallet.managementSource==='wallet'||
  wallet.representedByPositionId||account?.currency!=='EUR')fail('Ein bestehendes, eindeutiges Bitpanda-EUR-Wallet zuordnen.','fee-treatment-open');
 return {account:account.name,source:row.payload,positionId:wallet.id,gross,fee,net,line:row.line};
}

function matchesCreditProof(row,offer,choice){
 const matches=(value,expected)=>typeof value==='string'&&/^\d{1,32}(?:[.,]\d{1,18})?$/.test(value.trim())&&
  exact(units(value))===expected;
 return choice.source===row.payload&&choice.positionId===offer.positionId&&
  typeof choice.reference==='string'&&choice.reference.trim()===row.values['Transaction ID']&&
  choice.external===true&&['gross','fee','net'].every(key=>matches(choice[key],offer[key]));
}

const ignoreTradeReason={
 series:'Ausgeklammert: mindestens fünf Bitpanda-Käufe oder -Verkäufe derselben Richtung in höchstens zwei Sekunden.',
 small:'Ausgeklammert: Bitpanda-Kauf oder -Verkauf bis einschließlich 0,10 EUR.'
};

function markIgnoredTrades(groups){
 for(const kind of ['buy','sell']){
  const trades=groups.filter(row=>!row.conflict&&row.values['Asset class']==='Cryptocurrency'&&
   row.values['Transaction Type']===kind&&!['','-'].includes(row.values['Transaction ID'])&&
   Object.values(row.values).every(value=>typeof value==='string'&&value.length<=300)&&
   (!row.transferHash||row.transferHash.length<=300));
  for(const row of trades){
   const {numbers,values}=row;
   if(values.Fiat==='EUR'&&numbers['Amount Fiat']!==null){
    const amount=units(numbers['Amount Fiat']);
    if(amount>=0n&&amount<=units('0.10'))row.ignoreReason='small';
   }
  }
  const timed=trades.filter(row=>!row.issues.some(issue=>issue.startsWith('Timestamp:')))
   .map(row=>({row,time:Date.parse(row.values.Timestamp)})).sort((a,b)=>a.time-b.time);
  let markedThrough=-1;
  for(let first=0,last=0;first<timed.length;first++){
   while(last+1<timed.length&&timed[last+1].time-timed[first].time<=2000)last++;
   if(last-first+1<5)continue;
   for(let i=Math.max(first,markedThrough+1);i<=last;i++)timed[i].row.ignoreReason='series';
   markedThrough=last;
  }
 }
}
export function prepareBitpandaSourcePlan(inputs,model,{withdrawal=false}={}){
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>20)fail('Bitpanda: 1 bis 20 Dateien erforderlich.');
 const rows=new Map();let total=0,repeated=0;
 for(const [fileIndex,input] of inputs.entries()){
  const sourceRows=(typeof input==='string'?parseBitpandaCSV(input):input).rows;
  const stakingPerspectives=new Set(sourceRows.flatMap(row=>{
   const type=canonicalBitpandaType(row.values['Transaction Type']),side=row.values['In/Out'];
   if(!stakingKinds.has(type)||!['outgoing','incoming'].includes(side))return [];
   return [(type==='transfer (stake)')===(side==='outgoing')?'spot':'earn'];
  }));
  for(const row of sourceRows){
   if(++total>5000)fail('Bitpanda: insgesamt maximal 5.000 Quellzeilen.');
   const v=row.values,reference=v['Transaction ID'],id=digest(['bitpanda-transaction-v1',reference,...(v['Transaction Type']==='swap'?[v['In/Out']]:[])]),
    payload=digest(row.transferHash?[v,row.transferHash]:v);
   const occurrence={fileIndex,line:row.line};
   const kind=canonicalBitpandaType(v['Transaction Type']),asset=v['Asset class']==='Fiat'?v.Fiat:v.Asset;
   const leg={...row,id,payload,kind,asset,fileIndex,conflict:false,occurrences:[occurrence],stakingPerspectiveConflict:stakingPerspectives.size>1,
    streamId:v['Asset class']==='Fiat'?digest(['bitpanda-fiat-v1',asset]):bitpandaProductStream(v),
    cashStreamId:['buy','sell'].includes(kind)?digest(['bitpanda-fiat-v1',v.Fiat]):null,
    earnStreamId:null};
   if(stakingKinds.has(kind))leg.earnStreamId=bitpandaEarnStream(leg);
   const prior=rows.get(id);
   if(!prior)rows.set(id,leg);
   else{
    prior.occurrences.push(occurrence);
    prior.stakingPerspectiveConflict||=leg.stakingPerspectiveConflict;
    if(prior.payload===payload)repeated++;
    else{
     prior.conflict=true;
     (prior.alternatives??=[]).push(leg);
    }
   }
  }
 }
 const groups=[...rows.values()],byReference=new Map();
 const archived=new Map((model?.csvSourceState?.bitpandaIgnored??[]).map(record=>[record.id,record]));
 for(const row of groups){
  const previous=!withdrawal&&archived.get(row.id);
  if(!previous)continue;
  if(previous.payload!==row.payload)row.conflict=true;
  else row.archivedIgnoreReason=previous.reason;
 }
 if(!withdrawal)markIgnoredTrades(groups);
 for(const row of groups)if(row.archivedIgnoreReason)row.ignoreReason=row.archivedIgnoreReason;


 for(const row of groups){
  const reference=row.values['Transaction ID'],members=byReference.get(reference)??[];
  members.push(row);byReference.set(reference,members);
 }
 for(const members of byReference.values()){
  if(!members.some(swapRow))continue;
  const [out,incoming]=['outgoing','incoming'].map(side=>members.find(row=>row.values['In/Out']===side));
  if(members.length===2&&out&&incoming&&members.every(row=>swapRow(row)&&row.values['Asset class']==='Cryptocurrency')&&
   out.asset.toUpperCase()!==incoming.asset.toUpperCase()&&Number.isFinite(bitpandaTime(out))&&bitpandaTime(out)===bitpandaTime(incoming)){
   out.swapPartner=incoming.id;incoming.swapPartner=out.id;
  }else for(const row of members)row.unpairedSwap=members.length===1?'missing-swap-leg':'swap-leg-conflict';
 }
 return {groups,repeated};
}
export function bitpandaPositionCompatible(p,asset,kind){
 return Boolean(p&&!p.wallet?.enabled&&p.managementSource!=='wallet'&&p.currency==='EUR'&&
  p.kind===kind&&(kind!=='crypto'||p.symbol===asset));
}
function bound(model,key,assignments,asset,kind,assignmentIssues){
 const p=model.positions.find(p=>p.id===assignments[key]);
 if(!bitpandaPositionCompatible(p,asset,kind)){
  const issue=assignmentIssues?.get(key);
  fail(issue?.message??'Quellprodukt ausdrücklich einer passenden manuellen EUR-Position zuordnen.',issue?.code??'position-unbound');
 }
 return p;
}
function actionsFor(model,row,assignments,{netConfirmed,feeModes={},externalReferences=[],nativeAccounting=false,assignmentIssues,unresolvedCreditDestinations,fiatCredit}){
 const v=row.values,n=row.numbers,kind=row.kind;
 if(row.conflict)fail('Dieselbe Bitpanda-ID enthält widersprüchliche Quellfelder.','source-conflict');
 if(row.unpairedSwap)fail('Bitpanda-Swap benötigt genau zwei passende Beine mit gemeinsamer Transaktions-ID.',row.unpairedSwap);
 const structural=bitpandaBookingIssues(row);
 if(structural.length)fail(structural.join(' '),(row.fieldFindings??[]).some(f=>f.code==='positive-fee-currency-missing')?'fee-asset-missing':'source-field-invalid');
 if(!netConfirmed)fail('Tatsächliche Kontobewegungen und zeitlichen Bezug der Anfangsbestände bestätigen.');
 const cash=v['Asset class']==='Fiat';
 if(!['Cryptocurrency','Fiat'].includes(v['Asset class'])||!cash&&(!v['Product ID']||v['Product ID']==='-'))fail('Assetklasse und Produkt-ID müssen eindeutig belegt sein.');
 const tradeKind=kind==='buy'||kind==='sell';
 if(tradeKind&&v.Fiat!=='EUR')fail('Fiatwährung des Handels liegt außerhalb der belegten EUR-Abrechnung.','non-eur-trade');
 if(cash&&(row.asset!=='EUR'||!['','-','EUR'].includes(v.Asset)))fail('Fiatbewegung benötigt ein ausdrücklich belegtes EUR-Asset.');
 if(cash&&!fiatCredit&&n['Amount Asset']!==null&&n['Amount Fiat']!==n['Amount Asset'])fail('Fiat- und Assetbetrag widersprechen sich.');
 const rawQuantity=cash?n['Amount Fiat']:n['Amount Asset'],quantity=rawQuantity===null?null:units(rawQuantity);
 const neutralStake=stakingKinds.has(kind)&&quantity===0n&&n.Fee==='0'&&n['Tax Fiat']==='0';
 if(quantity===null||quantity<0n||quantity===0n&&!neutralStake)
  fail('Positive exakte Assetmenge erforderlich; keine Vorzeichenannahme.','source-field-invalid');
 const incoming=v['In/Out']==='incoming',fee=n.Fee===null?null:units(n.Fee),tax=n['Tax Fiat']===null?null:units(n['Tax Fiat']);
 if(unresolvedCreditDestinations?.has(row.id)){
  if(kind==='reward')fail('Reward-Ziel im getrennten Spot-/Earn-Bestand ist ohne Beleg offen.','reward-destination-open');
  fail('Krypto-Zugang benötigt einen belegten Zielbereich unter den vorhandenen Wallets.','deposit-destination-open');
 }
 if(fee!==null&&fee<0n||tax!==null&&tax<0n)fail('Negative Gebühren/Steuern zuerst klären.');
 if(tax!==null&&tax!==0n)fail('Ausgewiesene Steuer benötigt einen gesonderten belegten Nettobetragsabgleich.','tax-reconciliation-open');
 if(fee>0n&&v['Fee asset']!==row.asset&&!(tradeKind&&v['Fee asset']==='EUR'))
  fail('Gebühr in anderem Asset benötigt gesonderten Mehrbeinabgleich.','third-asset-fee');
 const mode=fiatCredit?'additional':feeModes[row.id]??(nativeAccounting&&(kind==='swap'&&v['Fee asset']===row.asset||
  kind==='withdrawal'&&!cash&&/^C/i.test(v['Transaction ID']))?'additional':undefined);
 if(fee>0n&&!['included','additional'].includes(mode))fail('Ausgewiesene Gebühr: enthalten oder zusätzlich anhand des Kontoumsatzes bestätigen.','fee-treatment-open');
 const p=bound(model,row.streamId,assignments,row.asset,cash?'cash':'crypto',assignmentIssues);
 const actions=[],add=(type,q,more={})=>actions.push({type,date:new Date(v.Timestamp).toISOString().slice(0,10),positionId:p.id,quantity:exact(q),unitPrice:cash?'1':'0',feeEUR:'0',taxEUR:'0',fxRate:'1',notes:'Bitpanda '+kind+'. Gebühren/Steuern und Kostenbasis soweit unbekannt ungeprüft.',...more});
 if(['buy','sell'].includes(kind)){
  if(cash||v.Fiat!=='EUR'||(kind==='buy'&&incoming||kind==='sell'&&!incoming))fail('Handelsrichtung oder EUR-Kryptohandel nicht eindeutig belegt.');
  const c=bound(model,row.cashStreamId,assignments,'EUR','cash',assignmentIssues),total=n['Amount Fiat']===null?null:units(n['Amount Fiat']);
  if(c.providerId!==p.providerId||total===null||total<=0n)fail('Positiver tatsächlicher EUR-Kontoumsatz und gleicher Anbieter erforderlich.');
  const assetFee=fee>0n&&v['Fee asset']!=='EUR';
  if(assetFee&&(!nativeAccounting||v['Fee asset']!==row.asset))fail('Handelsgebühr in anderem Asset benötigt gesonderten Mehrbeinabgleich.');
  const charge=assetFee?0n:fee??0n,trade=mode==='included'?total+(kind==='buy'?-charge:charge):total;
  if(trade<=0n)fail('Gebühr übersteigt den belegten Handelsbetrag.');
  add(kind,quantity,{cashPositionId:c.id,tradeAmountEURExact:exact(trade),unitPrice:exact(div(trade,quantity)),feeEUR:exact(charge)});
  if(assetFee)add('fee',fee,{notes:'Bitpanda-Handelsgebühr in '+row.asset+'.'});
 }else if(stakingKinds.has(kind)){
  const unstake=kind==='transfer (unstake)';
  if(cash||(!nativeAccounting&&incoming!==unstake)||nativeAccounting&&row.stakingPerspectiveConflict)
   fail('Richtung und Produkt der Staking-Umbuchung prüfen.','staking-direction-conflict');
  const earn=bound(model,row.earnStreamId,assignments,row.asset,'crypto',assignmentIssues);
  const sameAsset=nativeAccounting?assetKey(p)===assetKey(earn):p.coinId&&p.coinId===earn.coinId;
  if(earn.providerId!==p.providerId||earn.accountId===p.accountId||!sameAsset){
   fail('Staking benötigt getrennte eigene Konten mit demselben belegten Asset.');
  }
  if(neutralStake)return [];
  if(fee>0n&&v['Fee asset']!==row.asset)fail('Stakinggebühr in anderem Asset gesondert abgleichen.');
  const principal=quantity+(mode==='included'?(unstake?1n:-1n)*(fee??0n):0n);
  if(principal<=0n)fail('Stakinggebühr übersteigt die belegte Umbuchung.');
  add('transfer',principal,{positionId:unstake?earn.id:p.id,targetPositionId:unstake?p.id:earn.id,
   notes:'Bitpanda: eigene Spot-/Staking-Umbuchung.'});
 }else if(kind==='swap'){
  if(fee>0n&&(v['Fee asset']!==row.asset||mode!=='additional'))fail('Swapgebühr benötigt ein eindeutig belastetes Assetbein.');
  add(incoming?'deliver_in':'deliver_out',quantity,{notes:'Bitpanda-Swap · '+(incoming?'Zugang':'Abgang')+'. Bewertung offen.'});
 }else if(kind==='reward'){
  if(cash||!incoming)fail('Reward benötigt eine eingehende Kryptomenge.');
  if(fee>0n&&v['Fee asset']!==v.Asset)fail('Rewardgebühr in anderem Asset gesondert abgleichen.');
  add('reward',quantity+(mode==='included'?(fee??0n):0n));
 }else if(['deposit','withdrawal'].includes(kind)){
  if((kind==='deposit')!==incoming)fail('Richtung widerspricht Ein-/Ausgang.');
  if(!nativeAccounting&&!externalReferences.includes(row.id))fail('Gegenbereich ausdrücklich außerhalb aller erfassten Konten und Wallets bestätigen oder starken internen Gegenbeleg klären.');
  if(fee>0n&&v['Fee asset']!==row.asset)fail('Gebührenasset benötigt gesonderten Mehrbeinabgleich.');
  const principal=quantity+(mode==='included'?(incoming?1n:-1n)*(fee??0n):0n);
  if(principal<=0n)fail('Gebühr übersteigt die belegte Bewegung.');
  add(cash?(incoming?'deposit':'withdraw'):(incoming?'deliver_in':'deliver_out'),principal);
 }else fail('Transfer-/Staking-Hauptbetrag oder Sonderfall benötigt einen belegten Gegenbereich; kein neuer Ertrag.');
 if(fee>0n&&!['buy','sell'].includes(kind))add('fee',fee,{notes:fiatCredit?'Bitpanda: belegte Einzahlungsgebühr in EUR.':'Bitpanda-Gebühr in '+v.Asset+'. Kein zusätzlich erfundener EUR-Wert.'});
 return actions;
}
// The independent EUR closing balance can resolve fee treatment for a
// standard stream. One supported mode is inferred per trade direction.
function resolveTradeFeeModes(model,rows,assignments,options){
 const modes={...options.feeModes};
 if(!options.openingConfirmed||!options.netConfirmed)return modes;
 const retained=new Map(),journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 for(const booking of model.bookings){
  const source=booking.importSource;
  if(source?.sourceId!==BITPANDA_SOURCE||retained.has(source.fileId))continue;
  if(sourceUnmodified({journalEntries:[journals.get(booking.journalEntryId)]},booking)){
   const {feeMode}=JSON.parse(source.sourcePayload);
   retained.set(source.fileId,feeMode);
   if(!modes[source.fileId]&&feeMode)modes[source.fileId]=feeMode;
  }
 }
 const cashRows=new Map(),otherStreams=new Set();
 for(const row of rows){
  if(!row.cashStreamId){otherStreams.add(row.streamId);continue;}
  if(retained.has(row.id))continue;
  if(!cashRows.has(row.cashStreamId))cashRows.set(row.cashStreamId,[]);
  cashRows.get(row.cashStreamId).push(row);
 }
 for(const [stream,trades] of cashRows){
  const cash=model.positions.find(position=>position.id===assignments[stream]);
  const closing=options.expectedClosing?.[cash?.id];
  if(!cash||closing===undefined||closing===null||closing===''||otherStreams.has(stream))continue;
  if(trades.some(row=>row.numbers['Amount Fiat']===null||
   units(row.numbers.Fee??'0')>0n&&row.values['Fee asset']!=='EUR'))continue;
  const feesByDirection=new Map();
  let included=qty(cash);
  for(const row of trades){
   const total=units(row.numbers['Amount Fiat']),fee=units(row.numbers.Fee??'0');
   included+=(row.kind==='buy'?-total:total)-(modes[row.id]==='additional'?fee:0n);
   if(fee>0n&&!modes[row.id]){
    const list=feesByDirection.get(row.kind)??[];
    list.push([row.id,fee]);
    feesByDirection.set(row.kind,list);
   }
  }
  if(!feesByDirection.size)continue;
  let expected;
  try{expected=units(closing);}catch{continue;}
  const families=[...feesByDirection.values()];
  const fees=families.map(group=>group.reduce((sum,[,fee])=>sum+fee,0n));
  const matches=[];
  for(let mask=0;mask<2**families.length;mask++){
   const after=fees.reduce((sum,fee,index)=>sum-(mask&(1<<index)?fee:0n),included);
   if(after===expected)matches.push(mask);
  }
  if(matches.length!==1)continue;
  for(const [index,group] of families.entries()){
   const mode=matches[0]&(1<<index)?'additional':'included';
   for(const [id] of group)modes[id]=mode;
  }
 }
 return modes;
}

/** Pure detached draft. An unresolved selected row prevents the enclosing atomic commit. */
export function previewBitpandaImport(model,inputs,assignments,options={}){
 const {selectedGroups=null,expectedClosing={},openingConfirmed=false,nativeAccounting=false,fiatCredits,fiatCreditModel=model}=options,baseline=JSON.stringify(model),source=prepareBitpandaSourcePlan(inputs,model,{withdrawal:options.operation==='withdraw'});
 if(!assignments||typeof assignments!=='object'||Array.isArray(assignments))fail('Explizite Bitpanda-Zuordnung erforderlich.');
 const ids=new Set(source.groups.map(g=>g.id));
 if(selectedGroups!==null&&(!Array.isArray(selectedGroups)||new Set(selectedGroups).size!==selectedGroups.length||selectedGroups.some(id=>!ids.has(id))))fail('Bitpanda-Auswahl ist veraltet oder doppelt.');
 if(options.externalReferences!==undefined&&(!Array.isArray(options.externalReferences)||options.externalReferences.some(id=>!ids.has(id))))fail('Externe Gegenbereiche sind veraltet.');
 const selected=source.groups.filter(g=>selectedGroups===null||selectedGroups.includes(g.id)).sort((a,b)=>
  bitpandaTime(a)-bitpandaTime(b)||a.id.localeCompare(b.id));
 const selectedIds=new Set(selected.map(row=>row.id));
 if(selected.some(row=>row.swapPartner&&!selectedIds.has(row.swapPartner)))fail('Beide Beine eines Bitpanda-Swaps auswählen.');
 const byId=new Map(selected.map(row=>[row.id,row]));
 const used=new Map(),providers=new Set();
 for(const row of source.groups.filter(row=>!row.ignoreReason&&!row.conflict))for(const key of bitpandaStreams(row)){
  const id=assignments[key];if(!id)continue;
  if(used.has(id)&&used.get(id)!==key)fail('Verschiedene Quellprodukte dürfen nicht dieselbe Position verwenden.');
  used.set(id,key);const p=model.positions.find(p=>p.id===id);if(p)providers.add(p.providerId);
 }
 if(providers.size>1)fail('Bitpanda-Quellprodukte müssen zum selben Anbieter gehören.');
 const resolvedOptions={...options,feeModes:resolveTradeFeeModes(model,selected.filter(row=>!row.ignoreReason&&!row.conflict),assignments,options)};
 const draft=structuredClone(model),groups=[],issues=[],touched=new Set();let ready=0,duplicates=0;
 const openings=journalOpeningIndex(model);
 const archived=new Set((model.csvSourceState?.bitpandaIgnored??[]).map(record=>record.id));
 const newEvidence=[];
 const priorByGroup=new Map(),reservedCash=new Map();
 const reserve=(id,net)=>reservedCash.set(id,(reservedCash.get(id)??0n)+net);
 for(const booking of model.bookings){
  const source=booking.importSource;
  if(source?.sourceId!==BITPANDA_SOURCE)continue;
  const list=priorByGroup.get(source.fileId)??[];
  list.push(booking);priorByGroup.set(source.fileId,list);
 }
 // A missing or modified fee must not turn the gross/net difference into funding.
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 for(const prior of priorByGroup.values()){
  for(const deposit of prior.filter(b=>b.type==='deposit')){
   const {fiatCredit:proof,source}=JSON.parse(deposit.importSource.sourcePayload);
   if(!proof)continue;
   const fee=prior.find(b=>b.type==='fee'&&b.positionId===deposit.positionId);
   const payload=fee&&JSON.parse(fee.importSource.sourcePayload);
   const gross=units(deposit.quantityExact);
   const complete=prior.length===2&&fee&&payload.source===source&&proof.positionId===deposit.positionId&&
    JSON.stringify(payload.fiatCredit)===JSON.stringify(proof)&&proof.gross===deposit.quantityExact&&
    proof.fee===fee.quantityExact&&units(proof.fee)>0n&&gross>units(proof.fee)&&gross-units(proof.fee)===units(proof.net)&&
    prior.every(b=>sourceUnmodified({journalEntries:[journals.get(b.journalEntryId)]},b));
   reserve(deposit.positionId,complete?units(proof.net):gross);
  }
 }
 for(const row of selected){
  if(row.swapPartner&&row.values['In/Out']==='incoming')continue;
  const members=row.swapPartner?[row,byId.get(row.swapPartner)]:[row];
  const memberIds=members.map(member=>member.id);
  const group={id:row.id,memberIds};
  let occurrence=row.occurrences[0];
  let executing=false;
  try{
   if(memberIds.some(fileId=>importWasDeleted(model,{sourceId:BITPANDA_SOURCE,fileId})))fail('Dieser Bitpanda-Beleg wurde gelöscht. Wiederimport bleibt gesperrt.');
   if(memberIds.some(id=>draft.journalEntries.some(j=>j.id===bitpandaWithdrawalId(id))))fail('Dieser Bitpanda-Vorgang wurde dauerhaft zurückgenommen. Kein automatischer Wiederimport.');
   if(row.conflict)fail('Dieselbe Bitpanda-ID enthält widersprüchliche Quellfelder.','source-conflict');
   if(row.ignoreReason){
    // Exclusion suppresses new economic effects, never a conflict with a saved source.
    const saved=priorByGroup.get(row.id);
    if(saved?.some(booking=>JSON.parse(booking.importSource.sourcePayload).source!==row.payload||
      !sourceUnmodified(draft,booking)))fail('Vorhandener Bitpanda-Vorgang ist geändert, unvollständig oder widersprüchlich.','source-conflict');
    const existing=Boolean(saved);
    if(!existing&&draft.journalEntries.some(j=>j.source===BITPANDA_SOURCE&&j.id.startsWith('uh03bp:'+row.id+':')))fail('Quellbuchung fehlt zum vorhandenen Journal; keine Wiederbelebung.');
    if(!existing&&!archived.has(row.id))newEvidence.push({id:row.id,payload:row.payload,reason:row.ignoreReason,
     values:row.values,...(row.transferHash?{transferHash:row.transferHash}:{})});
    groups.push({...group,status:'ignored',line:row.line,fileIndex:row.fileIndex,
     message:ignoreTradeReason[row.ignoreReason]+(existing?' Vorhandene Buchung bleibt erhalten.':'')});
    continue;
   }
   const prior=memberIds.flatMap(id=>priorByGroup.get(id)??[]);
   let fiatCredit;
   if((nativeAccounting||fiatCredits)&&requiresFiatCreditProof(row)&&!row.conflict){
    const choice=fiatCredits?.[row.id],positionId=assignments[row.streamId];
    const assignment=options.assignmentIssues?.get(row.streamId);
    if(assignment)fail(assignment.message,assignment.code);
    const offer=fiatCreditOffer(row,positionId,fiatCreditModel);
    const {gross,fee,net}=offer,proof={version:1,positionId,gross,fee,net};
    if(prior.length){
     fiatCredit=JSON.parse(prior.find(b=>b.type==='deposit')?.importSource.sourcePayload??'{}').fiatCredit;
     if(JSON.stringify(fiatCredit)!==JSON.stringify(proof))
      fail('Vorhandener Bitpanda-Vorgang ist geändert, unvollständig oder widersprüchlich.');
    }else if(choice&&matchesCreditProof(row,offer,choice))fiatCredit=proof;
    else{
     const message=choice?'Referenz, EUR-Wallet, Brutto, Gebühr, Netto und externe Herkunft müssen zum Beleg passen.':creditProofMessage;
     const code=choice?'fiat-credit-evidence-conflict':'fee-treatment-open';
     issues.push({id:row.id,message,code});
     groups.push({...group,code,status:'blocked',message,fiatCredit:offer,fileIndex:row.fileIndex});
     continue;
    }
   }
   const planned=members.flatMap(member=>{
    occurrence=member.occurrences[0];
    return actionsFor(draft,member,assignments,{...resolvedOptions,fiatCredit}).map(action=>({member,action}));
   });
   occurrence=row.occurrences[0];
   const actions=planned.map(({action})=>action);
   if(!actions.length){
    if(draft.bookings.some(b=>b.importSource?.sourceId===BITPANDA_SOURCE&&memberIds.includes(b.importSource.fileId))||
     draft.journalEntries.some(j=>j.source===BITPANDA_SOURCE&&memberIds.some(id=>j.id.startsWith('uh03bp:'+id+':'))))
     fail('Vorhandener Bitpanda-Vorgang ist geändert, unvollständig oder widersprüchlich.','source-conflict');
    groups.push({...group,status:'neutral',actions});
    continue;
   }
   const bindings=[...new Set(members.flatMap(bitpandaStreams))].map(k=>[k,assignments[k]]).sort((a,b)=>a[0].localeCompare(b[0]));
   const sourcePayload=row.swapPartner?digest(members.map(member=>[member.id,member.payload])):row.payload;
   const origins=planned.map(({member,action},i)=>({version:1,sourceId:BITPANDA_SOURCE,
    accountId:draft.positions.find(p=>p.id===action.positionId).accountId,externalId:row.id+':'+i,fileId:row.id,occurrence:1,ownership:'imported',ownedSnapshot:'',
    sourcePayload:JSON.stringify({source:sourcePayload,bindings,feeMode:fiatCredit?'additional':resolvedOptions.feeModes[member.id]??null,
     netConfirmed:true,external:Boolean(fiatCredit||!row.swapPartner&&options.externalReferences?.includes(row.id)),action,
     ...(fiatCredit?{fiatCredit}:{}),
     ...(row.swapPartner?{swapMembers:members.map(member=>[member.id,member.payload])}:{})})}));
   if(prior.length){
    if(prior.length!==origins.length||origins.some(o=>{const matches=prior.filter(b=>importSourceKey(b.importSource)===importSourceKey(o));return matches.length!==1||matches[0].importSource.sourcePayload!==o.sourcePayload||!sourceUnmodified(draft,matches[0]);}))fail('Vorhandener Bitpanda-Vorgang ist geändert, unvollständig oder widersprüchlich.');
    duplicates++;groups.push({...group,status:'existing',actions});continue;
   }
   if(draft.journalEntries.some(j=>j.source===BITPANDA_SOURCE&&memberIds.some(id=>j.id.startsWith('uh03bp:'+id+':'))))fail('Quellbuchung fehlt zum vorhandenen Journal; keine Wiederbelebung.');
   const affected=new Set(actions.flatMap(a=>[a.positionId,a.targetPositionId,a.cashPositionId].filter(Boolean)));
   const sourceTime=new Date(row.values.Timestamp).toISOString();
   const status=openingOverlap(model,actions[0].date,affected,{openings,time:sourceTime});
   if(status!=='new'){groups.push({...group,status,code:status,actions,message:openingOverlapText[status]});continue;}
   for(const id of affected){
    const p=draft.positions.find(p=>p.id===id),opening=draft.openingPositions.find(o=>o.positionId===id);
    if(!nativeAccounting&&!openingConfirmed&&!openings.has(id))fail('Geprüfte Anfangsbestände vor den neuen Vorgängen ausdrücklich bestätigen.');
    if(opening?.asOf&&opening.asOf>actions[0].date)fail('Datierter Anfangsbestand liegt nach dem Quellenereignis.');
    if(!nativeAccounting&&p.kind==='crypto'&&[p.costBasisExact,p.costBasisEUR,p.realizedPnLExact,p.realizedPnLEUR,opening?.costBasisExact,opening?.realizedPnLExact].some(v=>v!=null))fail('Vorhandene bestätigte Kostenbasis bleibt geschützt.');
    if(draft.bookings.some(b=>b.id!==openings.get(id)?.id&&b.importSource?.sourceId!==BITPANDA_SOURCE&&[b.positionId,b.cashPositionId,b.targetPositionId].includes(id)))fail('Andere oder manuelle Buchungen benötigen zuerst einen ausdrücklichen Quellenabgleich.');
   }
   if(fiatCredit&&draft.bookings.some(b=>b.type==='deposit'&&b.positionId===fiatCredit.positionId&&b.date===actions[0].date&&
    [fiatCredit.gross,fiatCredit.net].includes(b.quantityExact)&&
    !JSON.parse(b.importSource?.sourcePayload??'{}').fiatCredit))
    fail('Eine passende EUR-Gutschrift ist bereits vorhanden. Bestehenden Buchungsbeleg zuerst abgleichen.');
   for(const action of actions){
    const reserved=reservedCash.get(action.cashPositionId);
    if(action.type==='buy'&&reserved&&qty(draft.positions.find(p=>p.id===action.cashPositionId))-reserved<
     units(action.tradeAmountEURExact)+units(action.feeEUR))
     fail('Kauf benötigt eine gesondert belegte EUR-Wallet-Belastung und eindeutige Reihenfolge.','fiat-credit-funding-open');
   }
   if(fiatCredit&&model.journalEntries.some(entry=>entry.source===BITPANDA_SOURCE&&entry.sourceTime>=new Date(row.values.Timestamp).toISOString()&&
    entry.postings.some(post=>post.positionId===fiatCredit.positionId)))
    fail('EUR-Gutschrift überschneidet sich mit einer bereits gebuchten Bewegung. Reihenfolge zuerst abgleichen.','chronology-open');
   if(nativeAccounting&&draft.journalEntries.some(entry=>entry.source===BITPANDA_SOURCE&&entry.sourceTime>sourceTime&&
   entry.postings.some(post=>affected.has(post.positionId))))fail('Bitpanda-Vorgang liegt vor einer bereits gebuchten Bewegung im Quellbereich. Chronologie zuerst abgleichen.','chronology-open');
   const candidate=transactionAppendDraft(draft);
   for(const [i,{action,member}]of planned.entries()){
    occurrence=member.occurrences[0];
    executing=true;
    const b=appendCSVTransaction(candidate,{...action,id:'uh03bp:'+row.id+':'+i});
    executing=false;
    const journal=candidate.journalEntries.find(entry=>entry.id===b.journalEntryId);
    journal.source=BITPANDA_SOURCE;
    journal.sourceTime=sourceTime;
    const known=member.numbers['Tax Fiat']!==null&&(fiatCredit||nativeAccounting&&['buy','sell'].includes(action.type)&&member.numbers.Fee!==null&&actions.length===1);
    if(!known){b.costsVerified=false;b.taxEUR=null;}if(member.numbers.Fee===null)b.feeEUR=null;
    if(nativeAccounting){
     journal.evidenceIds=members.map(m=>digest([BITPANDA_SOURCE,b.accountId,m.id]));
     if(!row.swapPartner&&['deliver_in','deliver_out'].includes(action.type)){
      const [network]=nativeImportAsset(row.asset);
      journal.importTransfer={asset:row.asset.toUpperCase(),network,hash:importTransactionHash(row.transferHash)};
     }
     if(action.type==='reward')journal.postings.push({id:journal.id+':income',role:'income',positionId:null,accountId:null,
      quantityDeltaExact:null,amountBookEURExact:'0'});
    }
    if(!['buy','sell'].includes(action.type)&&candidate.positions.find(p=>p.id===action.positionId).kind==='crypto'){b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;}
    if(!nativeAccounting)for(const id of affected){const p=candidate.positions.find(p=>p.id===id);if(p.kind==='crypto'){p.costBasisExact=null;p.costBasisEUR=null;p.realizedPnLExact=null;p.realizedPnLEUR=null;}}
    origins[i].ownedSnapshot=bookingOwnership(candidate,b);b.importSource=validateImportSource(origins[i],b.accountId);
   }
   if(nativeAccounting)applyJournalCostReplay(candidate,[...affected]);
   else if(!ledgerQuantityAudit(candidate).ok)fail('Journal und Bestände widersprechen sich.');
   if(fiatCredit)reserve(fiatCredit.positionId,units(fiatCredit.net));
   Object.assign(draft,candidate);for(const id of affected)touched.add(id);ready++;groups.push({...group,status:'ready',actions,
    ...(fiatCredit?{confirmedCredit:{...fiatCredit,id:row.id,fileIndex:row.fileIndex,line:row.line}}:{})});
  }catch(e){
   const code=e.code??(executing&&/^(Verrechnungskonto hat nicht genügend Guthaben|Abgang übersteigt den Bestand)\./.test(e.message)
    ?'balance-uncovered':'review-required');
   issues.push({id:row.id,code,message:e.message});
   groups.push({...group,status:'blocked',code,message:e.message,occurrence});
  }
 }
 // Bitpanda has no source running balances. A separately checked closing balance is mandatory.
 if(!nativeAccounting)for(const id of touched){try{if(expectedClosing[id]==null||expectedClosing[id]===''||units(expectedClosing[id])!==qty(draft.positions.find(p=>p.id===id)))fail('Unabhängig belegten Endbestand für jede betroffene Position eingeben und exakt abgleichen.');}catch(e){issues.push({id,message:e.message});}}
 if(newEvidence.length){
  draft.version=6;
  draft.csvSourceState={version:1,bindings:[],links:[],...draft.csvSourceState,
   bitpandaIgnored:[...(draft.csvSourceState?.bitpandaIgnored??[]),...newEvidence]};
 }
 const excluded=source.groups.filter(row=>!selectedIds.has(row.id)&&(!row.swapPartner||row.values['In/Out']==='outgoing')).length;
 return {baseline,source,groups,issues,ready,duplicates,evidenceUpdates:newEvidence.length,excluded,simulated:draft};
}
export function confirmBitpandaImport(model,inputs,assignments,{baseline,confirmed=false,partialConfirmed=false,...options}={}){
 if(options.operation==='withdraw')return confirmBitpandaWithdrawal(model,inputs,assignments,{...options,baseline,confirmed,partialConfirmed});
 if(options.operation!==undefined&&options.operation!=='import')fail('Unbekannter Bitpanda-Vorgang.');
 if(!confirmed||baseline!==JSON.stringify(model))fail('Aktuellen Bitpanda-Prüfplan erneut bestätigen.');
 const plan=previewBitpandaImport(model,inputs,assignments,options);
 if(plan.issues.length)fail('Ungeklärte Vorgänge oder Endbestände verhindern die gesamte Auswahl.');
 if(plan.excluded&&!partialConfirmed)fail('Nicht ausgewählte Restvorgänge ausdrücklich offen lassen.');
 if(!plan.ready&&!plan.evidenceUpdates)return model;
 safeImport(JSON.parse(backup(plan.simulated)));return plan.simulated;
}

/** One complete terminal native group; both control balances are explicit and exact.
 * Bitpanda has no running source balances. These user-supplied controls must come
 * from independent records, never from an invented historical opening balance.
 */
export function previewBitpandaWithdrawal(model,inputs,assignments,options={}){
 const baseline=JSON.stringify(model),{selectedGroups,expectedClosing={},expectedRestored={},controlsConfirmed=false}=options;
 if(!Array.isArray(selectedGroups)||selectedGroups.length!==1)fail('Genau einen vollständigen Bitpanda-Vorgang zur Rücknahme auswählen.');
 if(!controlsConfirmed)fail('Aktuellen Bestand und Bestand nach Rücknahme anhand unabhängiger Belege ausdrücklich bestätigen.');
 safeImport(JSON.parse(backup(model)));validateBitpandaWithdrawals(model);
 const plan=previewBitpandaImport(model,inputs,assignments,{...options,operation:'withdraw'}),group=plan.groups[0];
 if(plan.issues.length||group?.status!=='existing'||plan.duplicates!==1)fail('Vollständiger unveränderter Originalvorgang erforderlich. '+(plan.issues[0]?.message||''));
 const id=selectedGroups[0],originals=group.actions.map((_,i)=>{
  const booking=model.bookings.find(b=>b.id==='uh03bp:'+id+':'+i),journal=model.journalEntries.find(j=>j.id===booking?.journalEntryId);
  if(!booking||!journal||journal.id!==booking.id||journal.source!==BITPANDA_SOURCE||!sourceUnmodified(model,booking)||booking.transferMatch)fail('Bitpanda-Vorgang wurde geändert oder ist verknüpft.');
  const knownBooking='id type date positionId accountId positionName quantity quantityExact unitPrice feeEUR taxEUR fxRate fxRateDate fxSource amountEUR amountExactEUR targetPositionId external notes journalEntryId cashPositionId reconciliationStatus targetQuantityExact costsVerified importSource'.split(' '),knownJournal='id type date recordedAt sequence postings cashPositionId status source sourceTime'.split(' '),knownPosting='id role positionId accountId quantityDeltaExact amountBookEURExact'.split(' ');
  if(Object.keys(booking).some(k=>!knownBooking.includes(k))||Object.keys(journal).some(k=>!knownJournal.includes(k))||journal.postings.some(p=>Object.keys(p).some(k=>!knownPosting.includes(k)))||!Number.isSafeInteger(journal.sequence))fail('Unbekannte Vorgangsfelder oder Journalreihenfolge zuerst abgleichen.');
  return structuredClone({booking,journal,flows:model.externalCashFlows.filter(f=>f.id===booking.id)});
 });
 const ids=new Set(originals.map(o=>o.booking.id)),touched=new Set(originals.flatMap(o=>o.journal.postings.filter(p=>p.quantityDeltaExact!=null).map(p=>p.positionId))),targets=[id,...ids,...originals.flatMap(o=>o.journal.postings.map(p=>p.id))];
 let nodes=0;const references=(v,depth=0)=>{
  if(++nodes>200000||depth>64)fail('Referenzprüfung überschreitet das sichere Prüflimit.');
  return typeof v==='string'?targets.some(id=>v.includes(id)):v&&typeof v==='object'?Object.entries(v).some(([k,v])=>targets.includes(k)||references(v,depth+1)):false;
 };
 const draft=structuredClone(model);
 draft.bookings=draft.bookings.filter(b=>!ids.has(b.id));draft.journalEntries=draft.journalEntries.filter(j=>!ids.has(j.id));draft.externalCashFlows=draft.externalCashFlows.filter(f=>!ids.has(f.id));
 if(references({...draft,bookingPresentation:undefined}))fail('Weitere Quellen oder abhängige Nachweise verhindern die isolierte Rücknahme.');
 const first=Math.min(...originals.map(o=>o.journal.sequence)),date=originals[0].booking.date;
 for(const j of draft.journalEntries.filter(j=>j.postings.some(p=>touched.has(p.positionId)))){
  if(j.source!==BITPANDA_SOURCE||!Number.isSafeInteger(j.sequence)||j.sequence>=first||j.date>date)fail('Spätere oder fremde Buchungen im betroffenen Quellbereich zuerst abgleichen.');
  const b=draft.bookings.find(b=>b.journalEntryId===j.id);if(!b||!sourceUnmodified(draft,b))fail('Frühere Quellbuchungen wurden geändert.');
 }
 const changes=[];
 for(const positionId of touched){
  const p=draft.positions.find(p=>p.id===positionId),opening=draft.openingPositions.find(o=>o.positionId===positionId);
  if(!p||p.wallet?.enabled||p.managementSource==='wallet'||p.currency!=='EUR'||!['cash','crypto'].includes(p.kind)||!opening||opening.asOf&&opening.asOf>date||[p.costBasisExact,p.costBasisEUR,p.realizedPnLExact,p.realizedPnLEUR,opening.costBasisExact,opening.realizedPnLExact].some(v=>v!=null))fail('Wallet, Anfangsbestand oder bestätigte Kosten-/Ergebniswerte bleiben geschützt.');
  const delta=originals.reduce((n,o)=>n+o.journal.postings.filter(p=>p.positionId===positionId&&p.quantityDeltaExact!=null).reduce((n,p)=>n+units(p.quantityDeltaExact),0n),0n),before=qty(p),after=before-delta;
  if(after<0n||expectedClosing[positionId]==null||expectedClosing[positionId]===''||expectedRestored[positionId]==null||expectedRestored[positionId]===''||units(expectedClosing[positionId])!==before||units(expectedRestored[positionId])!==after)fail('Unabhängig belegte aktuelle und rückgenommene Kontrollbestände müssen für jeden betroffenen Bereich exakt übereinstimmen.');
  changes.push({positionId,before:exact(before),after:exact(after),delta:exact(-delta)});p.quantityExact=exact(after);p.quantity=Number(p.quantityExact);
 }
 if(draft.bookingPresentation)setArchivePresentation(draft,{bookingIds:draft.bookingPresentation.archivedIds.filter(id=>!ids.has(id))});
 if(!ledgerQuantityAudit(draft).ok)fail('Rücknahme widerspricht dem vollständigen chronologischen Journal.');
 return {baseline,group:id,originals,changes,simulated:draft,excluded:plan.excluded};
}
export function confirmBitpandaWithdrawal(model,inputs,assignments,{baseline,confirmed=false,partialConfirmed=false,at=new Date().toISOString(),...options}={}){
 if(!confirmed||baseline!==JSON.stringify(model))fail('Aktuelle Bitpanda-Rücknahme erneut prüfen und bestätigen.');
 const plan=previewBitpandaWithdrawal(model,inputs,assignments,options);
 if(plan.excluded&&!partialConfirmed)fail('Nicht ausgewählte Restvorgänge ausdrücklich offen lassen.');
 const draft=plan.simulated,id=bitpandaWithdrawalId(plan.group);
 draft.journalEntries.push(validateJournalEntry({id,type:'bitpanda-undo',date:at.slice(0,10),recordedAt:at,sequence:nextJournalSequence(model),source:BITPANDA_SOURCE,status:'removed',postings:[{id:id+':documentation',role:'documentation',positionId:null,accountId:null,quantityDeltaExact:null,amountBookEURExact:'0'}],bitpandaWithdrawal:{version:1,group:plan.group,originals:plan.originals,checks:plan.changes,digest:bitpandaWithdrawalDigest([plan.originals,plan.changes])}}));
 draft.version=Math.max(draft.version,5);validateBitpandaWithdrawals(draft);safeImport(JSON.parse(backup(draft)));return draft;
}
