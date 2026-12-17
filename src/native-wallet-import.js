import {CSVPlanError} from './csv-plan-audit.js';
import {div,exact,units} from './decimal.js';
import {createAccount,createPosition,createImportedEURCash,createProvider} from './model.js';
import {sourceDigest,bookingOwnership,importWasDeleted,sourceUnmodified,nativeImportAsset,importTransactionHash} from './import-identity.js';
import {appendCSVTransaction,applyJournalCostReplay} from './transactions.js';
import {LEDGER_FAILED_OPERATION} from './ledger-live.js';

const digest=value=>sourceDigest(JSON.stringify(value));
const ledgerSource='ledger-live-csv-v1',bittrSource='bittr-csv-v1';
const feeOnly=new Set(['FEES','DELEGATE','UNDELEGATE','WITHDRAW_UNBONDED']);
const liquidTransaction=(network,hash)=>digest(['ledger-liquid',network,hash]);
const liquidPairs=new Set(['ETH:STETH','STETH:ETH','AVAX:SAVAX','SAVAX:AVAX']);

// Partition destinations only. An EVM address alone cannot identify a chain.
// S gets its own Ledger bucket, without granting a price ID or a transfer alias.
function ledgerNetwork(asset){
 const [network]=nativeImportAsset(asset);
 return asset==='S'?'sonic':['ethereum','avalanche'].includes(network)?network:null;
}

// Exact Ledger account labels only partition destinations. Never infer a token
// contract, transfer network, price ID or source identity from a display name.
const ledgerLabels=new Map([
 ['Ethereum 1','ethereum'],['Avalanche C-Chain 1','avalanche'],['Sonic 1','sonic']
]);
const evmAddress=row=>/^0x[0-9a-f]{40}$/i.test(row.accountIdentity);
const scopedLedgerKey=(scope,network)=>digest([ledgerSource,scope,'network',network]);
const ledgerPositionKey=row=>digest([ledgerSource,row.accountRef,row.currency?.toUpperCase()??'']);

function ledgerTargetResolver(model,observations){
 const bindings=new Map((model.csvSourceState?.bindings??[]).map(b=>[b.key,b]));
 const positions=new Map(model.positions.map(p=>[p.id,p])),accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const networks=new Map(),claims=new Map(),owners=new Map();
 function remember(map,key,value){
  if(!map.has(key))map.set(key,new Set());
  map.get(key).add(value);
 }
 for(const b of bindings.values())remember(owners,b.positionId??b.accountId,b.key);
 for(const p of model.positions){
  if(!networks.has(p.accountId))networks.set(p.accountId,new Set());
  const network=ledgerNetwork(p.symbol);
  if(network)remember(networks,p.accountId,network);
 }
 // Account names deliberately do not enter observationId. Check the original
 // rows before overlapping files collapse to a single observation.
 for(const row of observations){
  if(row.status!=='Confirmed'||!evmAddress(row))continue;
  const key=ledgerPositionKey(row),asset=row.currency?.toUpperCase()??'';
  const hint=ledgerLabels.get(row.accountName),network=ledgerNetwork(asset);
  remember(claims,key,hint??network);
  if(hint){
   const registered=nativeImportAsset(asset)[0]??network;
   if(registered)remember(claims,key,registered);
  }
 }
 // The same legacy address-only account may own multiple unregistered tokens.
 // Compare their unambiguous evidence together, before accepting any of them.
 for(const [key,scopes] of claims){
  const binding=bindings.get(key);
  if(binding?.positionId&&scopes.size===1){
   const [network]=scopes;
   if(network)networks.get(binding.accountId)?.add(network);
  }
 }
 const providerId='csv-p-'+digest(ledgerSource);
 const provider=model.providers.find(p=>p.id===providerId);
 return row=>{
  const asset=row.currency?.toUpperCase()??'',scope=row.accountRef;
  const positionKey=ledgerPositionKey(row),binding=bindings.get(positionKey);
  const positionId=binding?.positionId??'csv-pos-'+positionKey;
  const oldKey=digest([ledgerSource,scope]),old=bindings.get(oldKey);
  let accountKey=oldKey,accountId=old?.accountId??'csv-a-'+oldKey;
  if(!evmAddress(row))return {accountKey,accountId,positionKey,positionId};

  let network=ledgerLabels.get(row.accountName)??ledgerNetwork(asset);
  // A renamed export retains an existing position's exact account binding.
  if(!network&&binding){
   network=[...ledgerLabels.values()].find(n=>bindings.get(scopedLedgerKey(scope,n))?.accountId===binding.accountId);
  }
  const prior=networks.get(accountId),priorHint=ledgerLabels.get(accounts.get(accountId)?.name);
  const scopedKey=network&&scopedLedgerKey(scope,network);
  const scoped=scopedKey&&bindings.get(scopedKey);
  // Preserve unambiguous address-only holdings. Never move a position to
  // another account to repair a previously split or mixed portfolio.
  const keep=prior?.has(network)||old&&!prior?.size&&priorHint===network;
  if(network&&!keep){
   accountKey=scopedKey;
   accountId=scoped?.accountId??'csv-a-'+scopedKey;
  }
  const present=networks.get(accountId),account=accounts.get(accountId),position=positions.get(positionId);
  const accountBinding=bindings.get(accountKey);
  const legacyConflict=old&&(old.positionId||!accounts.has(old.accountId)||!prior||prior.size>1||
   priorHint&&prior.size&&!prior.has(priorHint)||
   accountKey===oldKey&&network&&priorHint&&priorHint!==network);
  const sameUnscoped=!network&&old&&binding?.accountId===old.accountId;
  const scopeConflict=claims.get(positionKey)?.size>1||
   scoped&&(scoped.positionId||scoped.accountId!==accountId)||
   present&&(present.size>1||present.size&&!present.has(network)&&!sameUnscoped);
  const accountConflict=provider&&provider.type!=='wallet'||
   accountBinding&&(!account||!present||accountBinding.positionId||owners.get(accountId)?.size!==1)||
   account&&(!accountBinding||!provider||account.providerId!==providerId||account.type!=='wallet'||
    account.id.startsWith('csv-a-')&&account.id!=='csv-a-'+accountKey&&account.id!=='csv-a-'+scopedKey);
  const positionConflict=binding&&(!position||binding.positionId!==positionId||
   binding.accountId!==accountId||owners.get(positionId)?.size!==1)||
   position&&(!binding||position.accountId!==accountId||position.symbol!==asset||position.providerId!==providerId||
    position.kind!=='crypto'||position.wallet?.enabled||position.id.startsWith('csv-pos-')&&position.id!=='csv-pos-'+positionKey);
  const conflict=Boolean(legacyConflict||scopeConflict||accountConflict||positionConflict);
  return {accountKey,accountId,positionKey,positionId,conflict};
 };
}

function sourcePosition(model,providerKey,scope,asset,label,{requireBoundAsset=false,target}={}){
 const ledger=providerKey===ledgerSource,providerId='csv-p-'+digest(providerKey);
 const accountKey=target?.accountKey??digest([providerKey,scope]),positionKey=target?.positionKey??digest([providerKey,scope,asset]);
 const state=model.csvSourceState??={version:1,bindings:[],links:[]};
 const accountId=target?.accountId??state.bindings.find(b=>b.key===accountKey)?.accountId??'csv-a-'+accountKey;
 const positionId=target?.positionId??state.bindings.find(b=>b.key===positionKey)?.positionId??'csv-pos-'+positionKey;
 const existing=model.positions.find(p=>p.id===positionId);
 if(existing){
  if(requireBoundAsset&&(existing.providerId!==providerId||existing.accountId!==accountId||existing.kind!=='crypto'||
   existing.symbol!==asset||((existing.coinId||null)!==nativeImportAsset(asset)[1]&&!(asset==='XRP'&&!existing.coinId))||existing.wallet?.enabled))
   throw Error('Ledger Live: Das gebundene '+asset+'-Konto und die Zielposition stimmen nicht mehr mit dem Beleg überein.');
  return existing;
 }
 if(!model.providers.some(p=>p.id===providerId))
  model.providers.push(createProvider({id:providerId,name:ledger?'Ledger Live':'Bittr',type:ledger?'wallet':'other'}));
 if(!model.accounts.some(a=>a.id===accountId)){
  model.accounts.push(createAccount({id:accountId,providerId,type:ledger?'wallet':'exchange',name:label},model));
  state.bindings.push({key:accountKey,accountId,positionId:null});
 }
 const identity={id:positionId,providerId,accountId,name:asset};
 const position=asset==='EUR'?createImportedEURCash(identity,model):
  createPosition({...identity,symbol:asset,kind:'crypto',currency:'EUR',price:0,
   coinId:nativeImportAsset(asset)[1],managementSource:'transactions'},model);
 model.positions.push(position);
 state.bindings.push({key:positionKey,accountId,positionId});
 model.version=6;
 return position;
}

function existingRow(model,source,externalId,payload){
 const prior=model.bookings.filter(b=>b.importSource?.sourceId===source&&b.importSource.fileId===externalId);
 if(prior.some(b=>JSON.parse(b.importSource.sourcePayload).payload!==payload||!sourceUnmodified(model,b)))
  throw Error('Ein bereits importierter Beleg wurde geändert.');
 return prior.length>0;
}

function post(model,{source,externalId,payload,time,position,slot,type,quantity,transfer,ledgerSupplement=false,...input}){
 const evidenceId=digest([source,position.accountId,externalId]);
 const id='csv-native:'+digest([evidenceId,slot]);
 const b=appendCSVTransaction(model,{id,type,date:time.slice(0,10),positionId:position.id,
  quantity:exact(quantity),unitPrice:position.kind==='cash'?'1':'0',...input},{ledgerSupplement});
 const entry=model.journalEntries.find(j=>j.id===b.journalEntryId);
 Object.assign(entry,{source,sourceTime:time,evidenceIds:[evidenceId]});
 if(transfer)entry.importTransfer=transfer;
 if(type==='reward'){
  entry.postings.push({id:id+':income',role:'income',positionId:null,accountId:null,quantityDeltaExact:null,amountBookEURExact:'0'});
  b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;
 }
 if(type==='deliver_in'||type==='deliver_out'){
  b.amountEUR=null;b.amountExactEUR=null;b.unitPrice=null;
 }
 b.importSource={version:1,sourceId:source,accountId:position.accountId,externalId:externalId+':'+slot,
  fileId:externalId,occurrence:1,ownership:'imported',sourcePayload:JSON.stringify({payload}),
  ownedSnapshot:bookingOwnership(model,b)};
 return b;
}

export function isLedgerSpam(row){
 if(row.type!=='IN')return false;
 if(units(row.amountExact??'0')===0n)return true;
 return /(?:https?:|www\.|\.com\b|\.xyz\b|\.net\b|claim\s|visit\s|voucher\b|airdrop\s)/i.test(row.currency);
}

function ledgerEventKey(row){
 // Use the source account and operation roles, independent of display names and market quotes.
 return row.failedFeeId??row.debitId??digest([row.scopeId,row.timestamp,row.type,row.txid]);
}

const base58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function hasBase58Bytes(value,bytes){
 if(!value||value.length<bytes||value.length>Math.ceil(bytes*1.37))return false;
 let number=0n;
 for(const digit of value){
  const index=base58.indexOf(digit);
  if(index<0)return false;
  number=number*58n+BigInt(index);
 }
 const zeros=value.match(/^1*/)[0].length;
 const size=number===0n?0:Math.ceil(number.toString(16).length/2);
 return size+zeros===bytes;
}

// Ledger Solana exports the payer's failed native FEES operation with value
// equal to the paid fee. The first signature has exactly one fee payer.
function reviewFailedSolanaFees(model,rows,partial,findings){
 const bySignature=new Map(),accepted=[];
 for(const row of rows){
  const group=bySignature.get(row.txid)??new Map();
  group.set(row.observationId,row);bySignature.set(row.txid,group);
 }
 const prior=new Set(model.bookings.filter(b=>b.importSource?.sourceId===ledgerSource).map(b=>b.importSource.fileId));
 for(const [signature,group] of bySignature){
  const members=[...group.values()];
  const failed=members.find(row=>row.currency==='SOL'&&row.status==='Failed'&&row.type==='FEES');
  const validSignature=hasBase58Bytes(signature,64);
  const id=failed||validSignature?digest(['ledger-live-failed-solana-fee',signature]):null;
  if(!failed&&!(id&&(prior.has(id)||importWasDeleted(model,{sourceId:ledgerSource,fileId:id})))){
   accepted.push(...members);continue;
  }
  const competing=members.some(row=>row!==failed&&(row.currency==='SOL'||row.status==='Confirmed'));
  const fee=units(failed?.feeExact??'0');
  const legacyConflict=failed&&(prior.has(debitKey(failed))||importWasDeleted(model,{sourceId:ledgerSource,fileId:debitKey(failed)})||['IN','OUT','REWARD',...feeOnly].some(type=>{
   const fileId=ledgerEventKey({...failed,type});
   return prior.has(fileId)||importWasDeleted(model,{sourceId:ledgerSource,fileId});
  }));
  let reason;
  if(!failed||competing||legacyConflict){
   reason='Ledger Live: widersprüchliche Solana-Belege für dieselbe Transaktion.';
  }else if(!validSignature||!hasBase58Bytes(failed.accountIdentity,32)||
   failed.amountExact!==failed.feeExact||fee<=0n||fee%1000000000n!==0n||
   failed.issues.some(issue=>issue!==LEDGER_FAILED_OPERATION&&!issue.startsWith('Identische Exportzeilen'))){
   reason='Ledger Live: gezahlte Gebühr einer fehlgeschlagenen SOL-Transaktion nicht eindeutig belegt.';
  }
  if(reason){
   if(!partial)throw Error(reason);
   findings.push({id,reason});
  }else accepted.push({...failed,failedFeeId:id});
 }
 return accepted;
}

// One confirmed native debit can carry its fee both inline and as FEES.
// Never match by amount alone. A conflict also holds the other swap leg.
const debitTypes=['OUT',...feeOnly];
const debitKey=row=>digest(['ledger-debit',row.accountRef,row.currency?.toUpperCase(),importTransactionHash(row.txid)??row.txid]);
// A token amount and a native gas debit are different quantities. Bind
// both observations to the gas debit's existing identity. Neither this
// group nor a later standalone fee may spend the same proof twice.
function linkGas(group,model,prior,priorTransfers){
 const link=group.find(r=>r.currency==='LINK'&&r.type==='OUT'),gas=group.find(r=>r.currency==='ETH'&&r.type==='FEES');
 if(!link||!gas)return null;
 const id=debitKey(gas),hash=importTransactionHash(link.txid);
 const conflict=()=>({id,reason:'Ledger Live · LINK und ETH-Netzwerkgebühr nach Konto, Zeitpunkt, Nettomenge und Gebührenbeleg prüfen.'});
 if(group.length!==2||!hash||!/^[a-f0-9]{64}$/.test(hash)||link.accountRef!==gas.accountRef||
   !link.timestamp||link.timestamp!==gas.timestamp||group.some(r=>r.status!=='Confirmed'||
    r.issues.some(issue=>!(r===gas&&issue==='Keine belegte Menge.')))||
   link.feeExact!==null&&link.feeExact!=='0'||link.amountExact===null||
   units(gas.feeExact??'0')<=0n||gas.amountExact!==null&&gas.amountExact!=='0'&&gas.amountExact!==gas.feeExact)return conflict();
 for(const row of group){
  for(const key of [debitKey(row),...debitTypes.map(type=>ledgerEventKey({...row,type}))])
   if((key!==id&&prior.has(key))||importWasDeleted(model,{sourceId:ledgerSource,fileId:key}))return conflict();
  const sent=JSON.stringify([row.currency,hash]);
  if(priorTransfers.has(sent)&&priorTransfers.get(sent)!==id)return conflict();
 }
 // Zero-token approvals carry no LINK principal. A separately attested
 // native fee still owns its usual ETH identity.
 if(link.amountExact==='0')return {rows:[{...link,zeroTokenEvent:true},{...gas,debitId:id}]};
 if(prior.has(id)){
  const saved=model.bookings.filter(b=>b.importSource?.sourceId===ledgerSource&&b.importSource.fileId===id);
  if(saved.length!==2||new Set(saved.map(b=>b.accountId)).size!==1||
    !saved.some(b=>b.type==='fee'&&b.quantityExact===gas.feeExact)||
    !saved.some(b=>b.type==='deliver_out'&&b.quantityExact===link.amountExact))return conflict();
 }
 const proof=digest(['ledger-link-gas',link.observationId,gas.observationId]);
 return {rows:group.map(r=>({...r,debitId:id,gasProof:proof}))};
}
function reviewLedgerDebits(model,rows,partial,findings,hasBittr){
 const prior=new Set(model.bookings.filter(b=>b.importSource?.sourceId===ledgerSource).map(b=>b.importSource.fileId));
 // Old OUT rows also retain the canonical transfer hash. A changed time
 // or spelling must not give an existing debit a second identity.
 const sent=new Map();
 for(const entry of model.journalEntries){
  const transfer=entry.importTransfer;
  if(entry.source===ledgerSource&&entry.type==='deliver_out'&&transfer?.hash)
   sent.set(entry.id,JSON.stringify([transfer.asset,transfer.hash]));
 }
 const priorTransfers=new Map();
 for(const booking of model.bookings){
  const key=sent.get(booking.journalEntryId);
  if(key)priorTransfers.set(key,priorTransfers.has(key)?null:booking.importSource?.fileId);
 }
 const groups=new Map(),accepted=[];
 for(const row of rows){
  const asset=row.currency?.toUpperCase(),[network]=nativeImportAsset(asset);
  const key=digest([network??asset,importTransactionHash(row.txid)??row.txid]);
  const group=groups.get(key)??[];
  group.push(row);groups.set(key,group);
 }
 for(const group of groups.values()){
  const debits=group.filter(row=>debitTypes.includes(row.type)&&!row.failedFeeId);
  if(!debits.some(row=>row.status==='Confirmed')){accepted.push(...group);continue;}
  const [only]=group;
  if(group.length===1&&only.currency==='LINK'&&only.type==='OUT'&&only.amountExact==='0'&&
    (only.feeExact===null||only.feeExact==='0')&&!only.issues.length&&importTransactionHash(only.txid)){
   accepted.push({...only,zeroTokenEvent:true});continue;
  }
  const pair=linkGas(group,model,prior,priorTransfers);
  if(pair){
   if(pair.rows)accepted.push(...pair.rows);
   else if(partial)findings.push(pair);
   else throw Error(pair.reason);
   continue;
  }
  const owners=debits.filter(row=>row.type!=='FEES'),fees=debits.filter(row=>row.type==='FEES');
  const owner=owners[0]??fees[0],id=debitKey(owner);
  const companion=owners.length?fees[0]:null;
  const amount=fees[0]?.amountExact,fee=owner.feeExact;
  const reason=(()=>{
   if(debits.some(row=>row.status!=='Confirmed'||row.scopeId!==owner.scopeId||row.timestamp!==owner.timestamp)||
    owners.length>1||fees.length>1)return 'Gebührenbeleg nicht eindeutig nach Konto, Zeitpunkt, Status und Abgang.';
   if(fee===null)return 'Gebühr oder Nullgebühr nicht belegt.';
   const symbol=owner.currency?.toUpperCase();
   if(symbol==='XRP'){
    const drops=10n**12n;
    if(owner.type!=='OUT'||!owner.accountIdentity||!/^[a-f0-9]{64}$/i.test(owner.txid)||
       units(fee)%drops!==0n||units(owner.amountExact??'0')%drops!==0n||units(owner.amountExact??'0')<=units(fee))
     return 'Nativer XRP-Abgang, Transaktionshash und Gebühr in ganzen Drops nicht eindeutig belegt.';
   }else if(fee!=='0'&&!['BTC','ETH','AVAX','SOL'].includes(symbol))
    return 'Gebührenbeleg ohne eindeutig zugeordnete native Gebührenwährung.';
   if(symbol==='BTC'&&owner.type==='OUT'&&owner.amountExact!==null&&
      (units(owner.amountExact)%10n**10n!==0n||units(owner.amountExact)<units(fee)))
    return 'BTC-Bruttoabgang und Gebühr in ganzen Satoshis prüfen.';
   if((symbol==='BTC'&&units(fee)%10n**10n!==0n)||(symbol==='SOL'&&units(fee)%10n**9n!==0n))
    return 'Gebührenbeleg enthält Bruchteile der kleinsten Netzwerkeinheit.';
   const invalidCompanion=companion&&(
    companion.issues.some(issue=>issue!=='Keine belegte Menge.'&&!issue.startsWith('Identische Exportzeilen'))||
    (companion.feeExact===null?amount===null:companion.feeExact!==fee));
   if(invalidCompanion||(fees.length&&amount!==null&&amount!==fee))return 'Gebührenbeleg widerspricht dem Abzug oder ist unvollständig.';
   // Older backups use the exact operation key. Retain that identity on replay.
   for(const type of debitTypes){
    const legacy=ledgerEventKey({...owner,type});
    if(importWasDeleted(model,{sourceId:ledgerSource,fileId:legacy}))return 'Gelöschter Gebührenbeleg. Wiederimport bleibt gesperrt.';
    if(prior.has(legacy)&&type!==owner.type)return 'Gebührenbeleg bereits unter einer anderen Operation erfasst.';
   }
   const key=JSON.stringify([symbol,importTransactionHash(owner.txid)]);
   if(symbol==='ETH'&&priorTransfers.has(JSON.stringify(['LINK',importTransactionHash(owner.txid)])))
    return 'ETH-Gebührenbeleg bereits mit einem LINK-Abgang verknüpft. Beide Belege gemeinsam prüfen.';
   if(priorTransfers.has(key)&&![id,ledgerEventKey(owner)].includes(priorTransfers.get(key)))
    return 'Gebührenbeleg kollidiert mit einem gespeicherten Abgang derselben Transaktion.';
   if(importWasDeleted(model,{sourceId:ledgerSource,fileId:id}))return 'Gelöschter Gebührenbeleg. Wiederimport bleibt gesperrt.';
  })();
  if(reason){
   const message='Ledger Live: '+reason;
   // Bittr purchase batches with an unresolved BTC debit stay read-only.
   if(!partial||(hasBittr&&owner.currency?.toUpperCase()==='BTC'&&fee===null))throw Error(message);
   findings.push({id,reason:message});continue;
  }
  for(const row of group){
   if(row===companion)continue;
   accepted.push(row===owner&&!prior.has(ledgerEventKey(row))?{...row,debitId:id}:row);
  }
 }
 return accepted;
}

// A swap's fileId belongs to OUT. Its second journal reference owns IN,
// including swaps saved before the transaction-wide reference was added.
function reviewLiquidStaking(model,rows,held,partial,findings){
 const groups=new Map(),accepted=[],claims=new Map(),transfers=new Map();
 const files=new Set(model.bookings.filter(b=>b.importSource?.sourceId===ledgerSource).map(b=>b.importSource.fileId));
 const deleted=fileId=>importWasDeleted(model,{sourceId:ledgerSource,fileId});
 for(const entry of model.journalEntries){
  if(entry.source!==ledgerSource)continue;
  if(entry.type==='swap'){
   for(const id of entry.evidenceIds??[])claims.set(id,claims.has(id)?null:entry);
  }
  const leg=entry.importTransfer;
  if(leg?.hash){
   const key=liquidTransaction(leg.network,leg.hash);
   const list=transfers.get(key)??[];
   list.push({type:entry.type,asset:leg.asset});transfers.set(key,list);
  }
 }
 for(const row of rows){
  const [network]=nativeImportAsset(row.currency);
  if(!['ethereum','avalanche'].includes(network)){accepted.push(row);continue;}
  const id=liquidTransaction(network,importTransactionHash(row.txid)??row.txid);
  const group=groups.get(id)??[];group.push(row);groups.set(id,group);
 }
 for(const [id,group] of groups){
  const ins=group.filter(r=>r.type==='IN'),outs=group.filter(r=>r.type==='OUT');
  const matches=(a,b)=>liquidPairs.has(a.toUpperCase()+':'+b.toUpperCase());
  const paired=outs.some(o=>ins.some(i=>matches(o.currency,i.currency)));
  const evidence=row=>digest([ledgerSource,row.target.accountId,ledgerEventKey(row)]);
  const reason=(()=>{
   if(!ins.length&&!outs.length)return;
   if(deleted(id)||ins.some(i=>deleted(evidence(i))))return 'gelöschter Tauschbeleg. Wiederimport bleibt gesperrt.';
   if(paired){
    if(outs.length!==1||ins.length!==1)return 'Abgang und Zugang nicht eindeutig zugeordnet.';
    const [out]=outs,[into]=ins;
    if(!/^[a-f0-9]{64}$/.test(importTransactionHash(out.txid))||!out.timestamp||out.timestamp!==into.timestamp||
     out.status!=='Confirmed'||into.status!=='Confirmed')return 'Transaktionsreferenz, Zeitpunkt oder Bestätigung der beiden Seiten ungeklärt.';
    if(files.has(ledgerEventKey(into)))return 'Zugang bereits separat gebucht.';
    if(!out.amountExact||units(out.amountExact)<=units(out.feeExact))return 'Abgang nach Gebühr nicht positiv belegt.';
    if(!into.amountExact||units(into.amountExact)<=0n||(into.feeExact!==null&&into.feeExact!=='0'))
     return 'Zugangsmenge oder Gebührenabgrenzung ungeklärt.';
    if([out,into].some(r=>deleted(ledgerEventKey(r))||held.has(JSON.stringify([ledgerSource,ledgerEventKey(r)]))))
     return 'eine Seite ist gesperrt oder zurückgestellt.';
   }
   const bound=[id,...ins.map(evidence)].filter(k=>claims.has(k));
   if(bound.length&&(!paired||bound.some(k=>{
    const entry=claims.get(k);
    return !entry||entry.evidenceIds[0]!==evidence(outs[0])||entry.evidenceIds[1]!==evidence(ins[0]);
   })))return 'Tausch bereits gebunden. Beide ursprünglichen Seiten gemeinsam prüfen.';
   if(transfers.get(id)?.some(leg=>paired||
    (leg.type==='deliver_in'?outs:ins).some(r=>matches(r.currency,leg.asset))))
    return 'eine Seite ist bereits als einzelne Bewegung gebucht.';
  })();
  if(!reason){accepted.push(...group);continue;}
  const message='Ledger Live · Liquid Staking: '+reason;
  if(!partial)throw Error(message);
  findings.push({id,reason:message});
 }
 return accepted;
}

function ledgerEvents(model,rows,held,partial,findings,hasBittr,observations){
 const events=new Map(),ignored=[];
 const incoming=new Map(),overlaps=new Set();
 const reviewed=reviewFailedSolanaFees(model,rows,partial,findings);
 const checked=reviewLedgerDebits(model,reviewed,partial,findings,hasBittr);
 // Resolve once against the pre-import bindings, independently of file order.
 const resolve=checked.length&&ledgerTargetResolver(model,observations);
 const debits=checked.map(row=>({...row,target:resolve(row)}));
 for(const row of reviewLiquidStaking(model,debits,held,partial,findings)){
  // Local event locators are documentary annotations, never independent funding.
  if(/^\s*eip155:/i.test(row.txid)){
   const reason='Ledger Live: Lokale Ethereum-Ereignisreferenz nur in der Vorschau abgleichen.';
   if(!partial)throw Error(reason);
   findings.push({id:ledgerEventKey(row),reason});continue;
  }
  if(row.currency==='XRP'&&row.status==='Failed'&&units(row.feeExact??'0')>0n){
   findings.push({id:ledgerEventKey(row),line:row.line,reason:'Ledger Live · XRP fehlgeschlagen. Keine Übertragung. Tatsächlich belastete Netzwerkgebühr separat belegen.'});
   continue;
  }
  if(row.zeroTokenEvent||row.status!=='Confirmed'&&!row.failedFeeId||isLedgerSpam(row)||feeOnly.has(row.type)&&row.feeExact==='0'){
   ignored.push(row.status!=='Confirmed'?'Ledger Live: nicht bestätigte Operation.':'Ledger Live: Operation ohne belegte Bestandswirkung.');
   continue;
  }
  const issues=row.issues.filter(issue=>!issue.startsWith('Identische Exportzeilen')&&
   !(row.failedFeeId&&issue===LEDGER_FAILED_OPERATION)&&
   !(feeOnly.has(row.type)&&row.feeExact!==null&&issue==='Keine belegte Menge.'));
  if(issues.length)throw Error(issues.join(' '));
  const key=ledgerEventKey(row);
  // Compare only within this selection. Keep raw evidence IDs, including excluded receipts.
  if(row.type==='IN'&&/^(BTC|ETH|ADA|MATIC)$/i.test(row.currency)&&/^(?:0x)?[0-9a-f]{64}$/i.test(row.txid)){
   const receipt=JSON.stringify([row.accountRef,row.currency.toUpperCase(),row.timestamp,importTransactionHash(row.txid)]);
   const first=incoming.get(receipt);
   if(first&&first!==key){
    overlaps.add(first);overlaps.add(key);
   }else incoming.set(receipt,key);
  }
  if(model.purchaseEvidence?.bitcoinLedger?.some(e=>e.id===row.observationId))continue;
  const pendingTransfer=held.has(JSON.stringify([ledgerSource,key]));
  if(importWasDeleted(model,{sourceId:ledgerSource,fileId:key})){
   findings.push({id:key,reason:'Dieser Ledger-Live-Beleg wurde gelöscht. Wiederimport bleibt gesperrt.'});continue;
  }
  const event=row.gasProof?key+':'+row.type:key;
  const group=events.get(event)??new Map();
  group.set(row.observationId,pendingTransfer?{...row,pendingTransfer}:row);events.set(event,group);
 }
 for(const [id,group] of events){
  if(group.size<=1&&!overlaps.has(id))continue;
  const reason='Ledger Live: widersprüchliche Belege für dieselbe Operation.';
  if(!partial)throw Error(reason);
  findings.push({id,reason});events.delete(id);
 }
 return {rows:[...events.values()].map(group=>[...group.values()][0]),ignored};
}

// For a late source leg, roll back only the affected position's later
// credits in the balance calculation. Never reopen a dated closing,
// protected lot, transfer, manual change or subsequent consumption.
function laterLedgerCredits(model,position,time,debit=false){
 if(!position||position.wallet?.enabled||position.managementSource!=='transactions'||
  [position.costBasisExact,position.costBasisEUR,position.realizedPnLExact,position.realizedPnLEUR].some(v=>v!=null))return null;
 const id=position.id,day=time.slice(0,10);
 const opening=model.openingPositions.find(o=>o.positionId===id);
 if(!opening||opening.asOf||opening.quantityExact!=='0'||opening.costBasisExact!=null||opening.realizedPnLExact!=null||
  model.snapshots.some(s=>s.date>=day&&(!s.byPosition||Object.hasOwn(s.byPosition,id))))return null;
 const entries=new Map(model.journalEntries.filter(e=>e.postings.some(p=>p.positionId===id)).map(e=>[e.id,e]));
 let later=0n;
 for(const b of model.bookings){
  if(![b.positionId,b.targetPositionId,b.cashPositionId].includes(id))continue;
  const entry=entries.get(b.journalEntryId);
  // A proved incoming batch is independent of this native outgoing
  // principal. Its existing ownership and basis must not be rewritten.
  const receipt=debit&&entry?.type==='deliver_in'&&entry.transferGroupId&&entry.importTransfer?.hash;
  if(!entry||entry.source!==ledgerSource||!entry.sourceTime||entry.transferGroupId&&!receipt||b.transferMatch||
   b.importSource?.sourceId!==ledgerSource||!sourceUnmodified(model,b))return null;
  if(!['deliver_in','reward'].includes(entry.type)){
   // Only unlinked, older debits may precede the supplement. Never
   // recalculate the lots of an already consumed later disposition.
   if(!debit||!['deliver_out','fee'].includes(entry.type)||entry.sourceTime>=time)return null;
  }
  entries.delete(entry.id);
  if(entry.sourceTime<time)continue;
  if(entry.date<=day)return null;
  const delta=entry.postings.find(post=>post.positionId===id)?.quantityDeltaExact;
  if(!delta||units(delta)<=0n)return null;
  later+=units(delta);
 }
 return entries.size||!later?null:later;
}

// A missing redemption classification must not silently cancel a later
// independently funded token payment. Cross-check the native ETH export
// from zero, including unbooked debits. This proof never credits the
// journal, unlocks the redemption, or supplies any cost or EUR value.
function coveredTokenFees(rows){
 const scopes=new Map(),redemptions=new Map(),covered=new Set();
 for(const row of rows){
  if(row.currency==='ETH'){
   if(!scopes.has(row.accountRef))scopes.set(row.accountRef,[]);
   scopes.get(row.accountRef).push(row);
  }else if(row.currency?.toUpperCase()==='STETH'&&row.type==='OUT'){
   const hash=importTransactionHash(row.txid);
   redemptions.set(hash,redemptions.has(hash)?null:row);
  }
 }
 for(const group of scopes.values()){
  const roles=new Map();
  let available=0n,credit=0n,last='',redemption=null;
  for(const row of group.sort((a,b)=>(a.timestamp??'').localeCompare(b.timestamp??''))){
   const hash=importTransactionHash(row.txid);
   if(!row.timestamp||!row.accountIdentity||row.status!=='Confirmed'||!/^[0-9a-f]{64}$/.test(hash)||
      row.issues.length||!['IN','OUT','FEES'].includes(row.type))break;
   if(last!==row.timestamp){available+=credit;credit=0n;last=row.timestamp;}
   const previous=roles.get(hash);
   // A single receive plus a distinct gas line may share one transaction.
   if(previous&&(previous.complete||previous.timestamp!==row.timestamp||previous.type===row.type||
      previous.type==='OUT'||row.type==='OUT'))break;
   roles.set(hash,previous?{complete:true}:row);
   const amount=units(row.amountExact??'0'),fee=units(row.feeExact??'0');
   if(amount<=0n||fee<0n)break;
   if(row.type==='IN'){
    const token=redemptions.get(hash);
    if(redemptions.has(hash)){
     if(!token||token.accountRef!==row.accountRef||token.timestamp!==row.timestamp||token.status!=='Confirmed'||
        token.issues.length||token.feeExact!==null||units(token.amountExact??'0')<=0n||fee>amount)break;
     // Even reserving the displayed fee must leave all later debits covered.
     redemption=row.timestamp;
     credit+=amount-fee;
    }else credit+=amount;
   }else{
    if(row.feeExact===null||fee>amount||row.type==='FEES'&&amount!==fee)break;
    available-=amount;
    if(available<0n)break;
    if(row.type==='FEES'&&redemption&&redemption<last)covered.add(row.observationId);
   }
  }
 }
 return covered;
}

// Resolve all debits against the position before that timestamp. A transaction
// hash orders the rendering, but cannot decide which debit receives coverage.
function* coveredLedgerGroups(model,groups,partial,findings,deferred,tokenFees){
 const positionId=row=>row.target.positionId;
 const latest=new Map(),blocked=new Set(),timeline=new Map(),reserved=new Map();
 const reviewRoots=new Map();
 for(const entry of model.journalEntries){
  const time=entry.sourceTime??entry.date+'T23:59:59.999Z';
  for(const post of entry.postings)if(post.positionId&&time>(latest.get(post.positionId)??''))latest.set(post.positionId,time);
 }
 for(const opening of model.openingPositions)if(opening.asOf){
  const time=opening.asOf+'T23:59:59.999Z';
  if(time>(latest.get(opening.positionId)??''))latest.set(opening.positionId,time);
 }
 for(const group of groups){
  const time=group.rows[0].timestamp;
  if(!timeline.has(time))timeline.set(time,[]);
  timeline.get(time).push(group);
 }
 for(const [time,batch] of timeline){
  const required=new Map(),holds=new Map(),later=new Map();
  const newRoots=new Map();
  const available=new Map(model.positions.map(p=>[p.id,p]));
  for(const group of batch)for(const row of group.rows){
   const id=positionId(row);
   const amount=row.type==='OUT'?row.amountExact:feeOnly.has(row.type)?row.feeExact:null;
   if(amount)required.set(id,(required.get(id)??0n)+units(amount));
   // The fee needs BOTH native source coverage and independent journal
   // coverage. A prior ETH hold remains active for every other operation.
   const gas=row.gasProof&&row.currency==='ETH'&&row.type==='FEES'&&tokenFees.has(row.observationId)&&
    !latest.has(id)&&available.has(id)&&available.get(id).costBasisExact==null&&
    !batch.some(other=>other!==group&&other.rows.some(r=>positionId(r)===id));
   if(blocked.has(id)&&!gas)holds.set(id,'Vorgänger offen. Zuerst den früheren Bestand belegen.');
   else if(latest.get(id)>=time){
    const debit=Boolean(row.gasProof)||row.type==='OUT'&&['BTC','XRP'].includes(row.currency)&&
     /^[a-f0-9]{64}$/i.test(row.txid);
    const credits=!group.swap&&(debit||['IN','OUT'].includes(row.type))?laterLedgerCredits(model,available.get(id),time,debit):null;
    if(credits===null)holds.set(id,'Zeitpunkt liegt vor oder auf einem gespeicherten Vorgang. Reihenfolge und Anfangsbestand prüfen.');
    else{later.set(id,credits);group.supplement=true;}
   }
  }
  for(const [id,total] of required)if(!holds.has(id)&&total+(later.get(id)??0n)+(reserved.get(id)??0n)>units(available.get(id)?.quantityExact??available.get(id)?.quantity??0))
   holds.set(id,later.has(id)?'Bestand zum Zeitpunkt des Abgangs reicht nicht. Frühere Eingänge prüfen.':
    'Abgang einschließlich Gebühr übersteigt den Bestand. Frühere Eingänge für dieses Konto ergänzen.');
  // Carry an unresolved swap to its counterpart and simultaneous dependents.
  let changed;
  do{
   changed=false;
   for(const group of batch){
    if(!group.rows.some(row=>holds.has(positionId(row))))continue;
    for(const row of group.rows){
     const id=positionId(row);
     if(holds.has(id))continue;
     holds.set(id,'Verbundener Vorgang offen. Zuerst den Gegenbestand prüfen.');
     changed=true;
    }
   }
  }while(changed);
  for(const group of batch){
   const issue=group.rows.find(row=>holds.has(positionId(row)));
   if(group.rows.some(r=>r.pendingTransfer)){
    for(const row of group.rows){
     const id=positionId(row);
     if(issue)blocked.add(id);
     if(row.type==='OUT')reserved.set(id,(reserved.get(id)??0n)+units(row.amountExact));
     if(partial&&row.pendingTransfer&&row.type==='OUT'&&row.currency==='SOL'){
      const cause=holds.get(id)??'Möglicher interner Transfer: Zuordnung zum Gegenkonto nicht bestätigt.';
      findings.push({id:ledgerEventKey(row),line:row.line,
       reason:'Ledger Live · SOL · Abgang über '+row.amountExact.replace('.',',')+' SOL nicht übernommen. '+cause});
     }
    }
    continue;
   }
   if(!issue){yield group;continue;}
   const reason='Ledger Live · '+issue.currency+' · '+holds.get(positionId(issue));
   if(!partial)throw Error(reason);
   for(const row of group.rows){
    blocked.add(positionId(row));
    // A later saved movement can prevent replaying an earlier pending
    // transfer. Its source leg remains a veto, never a booking or a link.
    if(group.swap||!['IN','OUT'].includes(row.type)||row.amountExact==null)continue;
    const asset=row.currency.toUpperCase(),[network]=nativeImportAsset(asset);
    const quantity=units(row.amountExact)-(row.type==='OUT'&&!row.gasProof?units(row.feeExact):0n);
    if(network&&quantity>0n)deferred.push({asset,network,quantity,time:Date.parse(row.timestamp),
     hash:importTransactionHash(row.txid),out:row.type==='OUT'});
   }
   // Only prior timestamps can explain a downstream hold. Do not use
   // the order of hashes within a simultaneous batch to infer a cause.
   const id=ledgerEventKey(issue),dependsOn=reviewRoots.get(positionId(issue));
   for(const row of group.rows){
    const key=positionId(row),root=dependsOn??id;
    if(!reviewRoots.has(key))newRoots.set(key,newRoots.has(key)&&newRoots.get(key)!==root?null:root);
   }
   findings.push({id,line:issue.line,reason,...(dependsOn?{dependsOn}:{})});
  }
  for(const [key,root] of newRoots)reviewRoots.set(key,root);
 }
}

function ledgerOperations(model,operations,partial,findings,deferred,sourceGroups,tokenFees){
 const grouped=new Map();
 for(const row of operations){
  const symbol=row.currency.toUpperCase(),[network]=nativeImportAsset(symbol);
  const key=digest([network??symbol,row.timestamp,importTransactionHash(row.txid)??row.txid]);
  const group=grouped.get(key)??[];group.push(row);grouped.set(key,group);
 }
 let duplicates=0;
 const affected=new Set();
 const prepare=(row,payload)=>{
  const externalId=ledgerEventKey(row);
  const symbol=row.currency.toUpperCase(),[network]=nativeImportAsset(symbol);
  const position=sourcePosition(model,ledgerSource,row.accountRef,symbol,row.accountName||'Ledger Live',
   {target:row.target,requireBoundAsset:Boolean(row.failedFeeId||row.debitId)});
  if(model.positions.some(p=>p.wallet?.enabled&&p.wallet.address===row.accountIdentity&&p.symbol===symbol))
   throw Error('Ledger Live: dieser Bestand wird bereits per Wallet-Scan verwaltet.');
  affected.add(position.id);
  return {source:ledgerSource,externalId,payload,time:row.timestamp,position,asset:symbol,network,hash:importTransactionHash(row.txid)};
 };
 const pending=[];
 for(const rows of [...grouped.values()].sort((a,b)=>a[0].timestamp.localeCompare(b[0].timestamp)||a[0].txid.localeCompare(b[0].txid))){
  const decision={provider:'Ledger Live',status:'open'};
  sourceGroups.push(decision);
  const outgoing=rows.filter(row=>row.type==='OUT'),incoming=rows.filter(row=>row.type==='IN');
  const swap=outgoing.length===1&&incoming.length===1&&liquidPairs.has(outgoing[0].currency.toUpperCase()+':'+incoming[0].currency.toUpperCase());
  const payload=swap?digest([outgoing[0].observationId,incoming[0].observationId]):null;
  const owners=swap?rows.filter(row=>row!==incoming[0]):rows;
  let saved=0,conflict;
  for(const row of owners){
   try{
    if(existingRow(model,ledgerSource,ledgerEventKey(row),swap&&row===outgoing[0]?payload:row.gasProof??row.observationId))saved++;
   }catch(error){
    conflict=row.debitId?'Ledger Live: Abgang oder Gebührenbeleg bereits abweichend gebunden.':error.message;
    break;
   }
  }
  if(!conflict&&rows.some(row=>row.target.conflict))
   conflict='Ledger Live: Netzwerke oder bestehende Konto- und Positionsbindungen widersprechen sich. Zuordnung prüfen.';
  if(conflict||saved&&saved!==owners.length){
   const reason=conflict??'Ledger Live: Transaktion ist nur teilweise gebunden. Vorhandene Belege prüfen.';
   if(!partial)throw Error(reason);
   findings.push({id:ledgerEventKey(rows[0]),reason});continue;
  }
  if(saved){decision.status='existing';duplicates+=saved;continue;}
  pending.push({decision,rows,swap,outgoing,incoming,payload});
 }
 for(const {decision,rows,swap,outgoing,incoming,payload,supplement} of coveredLedgerGroups(model,pending,partial,findings,deferred,tokenFees)){
  const before=model.bookings.length;
  if(swap){
   const [out]=outgoing,[into]=incoming;
   const a=prepare(out,payload);
   const symbol=into.currency.toUpperCase();
   if(model.positions.some(p=>p.wallet?.enabled&&p.wallet.address===into.accountIdentity&&p.symbol===symbol))
    throw Error('Ledger Live: dieser Bestand wird bereits per Wallet-Scan verwaltet.');
   const target=sourcePosition(model,ledgerSource,into.accountRef,symbol,into.accountName||'Ledger Live',{target:into.target,requireBoundAsset:true});
   affected.add(target.id);
   const fee=units(out.feeExact??'0'),quantity=units(out.amountExact)-fee;
   if(out.feeExact===null||quantity<=0n)throw Error('Ledger Live: Swap-Abgang und Gebühr nicht eindeutig.');
   const booking=post(model,{...a,slot:'swap',type:'swap',quantity,targetPositionId:target.id,targetQuantity:into.amountExact});
   const entry=model.journalEntries.find(j=>j.id===booking.journalEntryId);
   entry.evidenceIds.push(digest([ledgerSource,target.accountId,ledgerEventKey(into)]),liquidTransaction(a.network,a.hash));
   booking.importSource.ownedSnapshot=bookingOwnership(model,booking);
   if(fee>0n)post(model,{...a,slot:'fee',type:'fee',quantity:fee});
  }
  for(const row of rows.sort((a,b)=>a.observationId.localeCompare(b.observationId))){
   if(swap&&(row===outgoing[0]||row===incoming[0]))continue;
   const a=prepare(row,row.gasProof??row.observationId);
   if(supplement)a.ledgerSupplement=true;
   const fee=units(row.feeExact??'0'),amount=units(row.amountExact??'0');
   const out=row.type==='OUT',isIncoming=row.type==='IN';
   if((out||feeOnly.has(row.type))&&row.feeExact===null&&!row.gasProof)throw Error('Ledger Live: Gebühr oder Nullgebühr nicht belegt.');
   if(out&&fee>amount)throw Error('Ledger Live: Gebühr überschreitet Brutto-Abgang.');
   if(out||isIncoming){
    const quantity=out?amount-fee:amount;
    if(quantity>0n)post(model,{...a,slot:'principal',type:out?'deliver_out':'deliver_in',quantity,
     transfer:{asset:a.asset,network:a.network,hash:a.hash}});
   }else if(row.type==='REWARD'&&amount>0n)post(model,{...a,slot:'reward',type:'reward',quantity:amount});
   if((out||feeOnly.has(row.type))&&fee>0n)post(model,{...a,slot:'fee',type:'fee',quantity:fee});
  }
  if(before===model.bookings.length){
   const reason='Ledger Live · Bestandswirkung des Vorgangs ungeklärt.';
   if(!partial)throw Error(reason);
   findings.push({id:ledgerEventKey(rows[0]),reason});
  }else decision.status='ready';
 }
 applyJournalCostReplay(model,[...affected]);
 return duplicates;
}

export function previewNativeWalletImport(model,{operations,receipts},{held=new Set(),partial=false,ledgerObservations=operations}={}){
 const draft=structuredClone(model),findings=[],sourceGroups=[];
 let duplicates=0;
 for(const receipt of [...new Map(receipts.map(r=>[r.id,r])).values()].sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.id.localeCompare(b.id))){
  const decision={provider:'Bittr',status:'open'};
  sourceGroups.push(decision);
  if(held.has(JSON.stringify([bittrSource,receipt.id])))continue;
  if(importWasDeleted(model,{sourceId:bittrSource,fileId:receipt.id})){
   findings.push({id:receipt.id,reason:'Dieser Bittr-Beleg wurde gelöscht. Wiederimport bleibt gesperrt.'});continue;
  }
  if(model.purchaseEvidence?.receipts?.some(r=>r.id===receipt.id)){decision.status='existing';duplicates++;continue;}
  if(existingRow(draft,bittrSource,receipt.id,receipt.id)){decision.status='existing';duplicates++;continue;}
  const cash=sourcePosition(draft,bittrSource,'bittr','EUR','Bittr'),btc=sourcePosition(draft,bittrSource,'bittr','BTC','Bittr');
  const cost=units(receipt.fiatEUR),quantity=units(receipt.netBTC);
  const before=draft.bookings.length;
  const a={source:bittrSource,externalId:receipt.id,payload:receipt.id,time:receipt.timestamp};
  post(draft,{...a,position:cash,slot:'funding',type:'deposit',quantity:cost});
  post(draft,{...a,position:btc,slot:'buy',type:'buy',quantity,cashPositionId:cash.id,
   unitPrice:exact(div(cost,quantity)),tradeAmountEURExact:receipt.fiatEUR});
  post(draft,{...a,position:btc,slot:'delivery',type:'deliver_out',quantity,
   transfer:{asset:'BTC',network:'bitcoin',hash:receipt.txid}});
  if(draft.bookings.length!==before+3)throw new CSVPlanError('Bittr · Kaufgruppe unvollständig.');
  decision.status='ready';
 }
 const prior=findings.length;
 const ledger=ledgerEvents(draft,operations,held,partial,findings,receipts.length>0,ledgerObservations),deferred=[];
 for(const issue of findings.slice(prior))sourceGroups.push({provider:'Ledger Live',status:'open'});
 for(const reason of ledger.ignored)sourceGroups.push({provider:'Ledger Live',status:'info'});
 duplicates+=ledgerOperations(draft,ledger.rows,partial,findings,deferred,sourceGroups,coveredTokenFees(operations));
 return {draft:draft.bookings.length===model.bookings.length?model:draft,duplicates,findings,deferred,sourceGroups,excluded:[...new Set(ledger.ignored)]};
}
