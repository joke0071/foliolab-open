/** Ledger native CSV observations only. No booking, balance, history or persistence API. */
import {projectCSVHeader} from './csv-records.js';
import {parseCSV} from './csv-import.js';
import {units,exact} from './decimal.js';
import {sourceDigest} from './import-identity.js';
import {walletStreamMatches,positionWalletSession} from './historical-position-value.js';
import {previewPurchaseEvidence} from './purchase-evidence.js';
import {bitcoinHistoryScope} from './wallet-history-state.js';
export const LEDGER_LIVE_HEADERS=Object.freeze(['Operation Date','Status','Currency Ticker','Operation Type','Operation Amount','Operation Fees','Operation Hash','Account Name','Account xpub','Countervalue Ticker','Countervalue at Operation Date','Countervalue at CSV Export']);
const types={REWARD:'Bestätigter Staking-Ertrag.',IN:'Zugang: Herkunft und Gegenkonto prüfen.',OUT:'Abgang: Gegenkonto und Gebührenabgrenzung prüfen.',FEES:'Gebühren: Eigentum und bereits enthaltene Gebühren prüfen.',DELEGATE:'Delegation: kein nachgewiesener externer Abfluss.',UNDELEGATE:'Unbonding: Zustand und Verfügbarkeit prüfen.',WITHDRAW_UNBONDED:'Unbonding-Auszahlung: bereits erfassten Bestand prüfen.'};
const text=(value,max=300)=>{if(typeof value!=='string'||value.length>max||/[\u0000-\u001f]/.test(value))throw Error('Ungültiger Ledger-Textwert.');return value;};
const number=value=>{if(value==='')return null;if(!/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))throw Error('Unbelegtes Zahlenformat.');return exact(units(value));};
const utc=value=>{if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value.replace(/Z$/,value.includes('.')?'Z':'.000Z'))throw Error('Ungültiger UTC-Zeitpunkt.');return new Date(value).toISOString();};
/** Recognizable incomplete native files are quarantined too, never routed to generic trade mapping. */
export function looksLikeLedgerLiveCSV(parsed){return ['Operation Date','Operation Type','Operation Hash','Account xpub','Countervalue at CSV Export'].filter(h=>parsed?.headers?.includes(h)).length>=2;}
export function parseLedgerLiveCSV(input,bound){
 const parsed=bound?projectCSVHeader(bound,LEDGER_LIVE_HEADERS,'Ledger Live: natives 12-Spalten-Format'):parseCSV(input);
 if(parsed.headers.length!==LEDGER_LIVE_HEADERS.length||LEDGER_LIVE_HEADERS.some(h=>!parsed.headers.includes(h)))throw Error('Ledger Live: das belegte native 12-Spalten-Format wird benötigt. Fehlende oder zusätzliche Spalten zuerst prüfen.');
 const operations=parsed.rows.map((row,index)=>{
  const issues=[];
  const read=(fn,label)=>{try{return fn();}catch{issues.push(label);return null;}};
  const timestamp=read(()=>utc(row['Operation Date']),'Zeitpunkt nicht als gültiges UTC belegt.');
  const status=read(()=>text(row.Status,40),'Status ungültig.'),type=read(()=>text(row['Operation Type'],60),'Operationstyp ungültig.');
  const currency=read(()=>text(row['Currency Ticker'],40),'Assetkennung ungültig.'),accountIdentity=read(()=>text(row['Account xpub'],300),'Kontoidentität ungültig.');
  const accountName=read(()=>text(row['Account Name'],200),'Kontoname ungültig.'),txid=read(()=>text(row['Operation Hash'],200),'Transaktionsreferenz ungültig.');
  const amountExact=read(()=>number(row['Operation Amount']),'Menge nicht exakt lesbar.'),feeExact=read(()=>number(row['Operation Fees']),'Gebühr nicht exakt lesbar.');
  const counterCurrency=read(()=>text(row['Countervalue Ticker'],40),'Gegenwertwährung ungültig.');
  const counterAtOperation=read(()=>number(row['Countervalue at Operation Date']),'Marktgegenwert am Vorgangstag nicht lesbar.');
  const counterAtExport=read(()=>number(row['Countervalue at CSV Export']),'Marktgegenwert am Exporttag nicht lesbar.');
  if(!accountIdentity)issues.push('Kontoidentität fehlt; Kontoname allein genügt nicht.');
  if(!currency)issues.push('Assetkennung fehlt.');if(!txid)issues.push('Transaktionsreferenz fehlt.');
  if(amountExact===null)issues.push('Keine belegte Menge.');
  if(amountExact!==null&&units(amountExact)<0n)issues.push('Betragsvorzeichen nicht wirtschaftlich auflösen.');
  if(feeExact!==null&&units(feeExact)<0n)issues.push('Gebührenvorzeichen ungeklärt.');
  if(!['Confirmed','Failed'].includes(status))issues.push('Unbekannter Status.');
  if(!Object.hasOwn(types,type))issues.push('Unbekannter Operationstyp; keine Buchungsannahme.');
  if(status==='Failed')issues.push('Fehlgeschlagen: keine erfolgreiche Mengenbewegung ableiten; Gebühren separat belegen.');
  const accountRef=sourceDigest(JSON.stringify(accountIdentity||['missing',accountName]));
  const scopeId=sourceDigest(JSON.stringify([accountRef,currency]));
  // A stable documentary observation, NOT an on-chain event ID/locator or import consent.
  // Export-time market observations and mutable account names never define identity.
  const observationId=sourceDigest(JSON.stringify([accountRef,currency,timestamp,status,type,txid,amountExact,feeExact]));
  return {line:parsed.lines?.[index]??index+2,observationId,scopeId,accountRef,accountIdentity,accountName,currency,timestamp,status,type,txid,amountExact,feeExact,counterCurrency,counterAtOperation,counterAtExport,issues,meaning:Object.hasOwn(types,type)?types[type]:'Wirtschaftliche Bedeutung ungeklärt.'};
 });
 const counts=new Map();for(const row of operations)counts.set(row.observationId,(counts.get(row.observationId)||0)+1);
 for(const row of operations)if(counts.get(row.observationId)>1)row.issues.push('Identische Exportzeilen: ohne nativen Ereignis-Locator nicht eindeutig unterscheidbar.');
 const scopes=[...new Map(operations.map(row=>[row.scopeId,{id:row.scopeId,accountRef:row.accountRef,accountIdentity:row.accountIdentity,accountName:row.accountName,currency:row.currency}])).values()];
 return {kind:'ledger-live-observations',version:1,writeEnabled:false,operations,scopes};
}
function transactionKey(txid,chain){return ['btc','btc-hd','evm','erc20'].includes(chain)?txid?.toLowerCase():txid;}
// Only the accepted own Bitcoin events can distinguish a wallet's net
// movement from change outputs and a fee already included in a debit.
function bitcoinMovement(row,events,outgoing){
 if(!events.length||row.currency!=='BTC'||row.amountExact===null||row.issues.length||row.status!=='Confirmed')return null;
 const sats=value=>units(value)/10n**10n;
 const asBTC=value=>exact(value*10n**10n);
 const amount=sats(row.amountExact),reportedFee=row.feeExact===null?null:sats(row.feeExact);
 if(asBTC(amount)!==row.amountExact||(reportedFee!==null&&asBTC(reportedFee)!==row.feeExact))return null;
 const fees=events.filter(event=>event.type==='fee'),walletLegs=events.filter(event=>event.type!=='fee');
 const referencedFees=fees.filter(fee=>walletLegs.some(leg=>leg.id===fee.includedInEventId));
 const debits=walletLegs.filter(event=>BigInt(event.quantityBaseUnits)<0n);
 const net=walletLegs.reduce((sum,event)=>sum+BigInt(event.quantityBaseUnits),0n);
 if(row.type==='IN'&&!fees.length&&walletLegs.every(event=>event.type==='incoming')&&amount>0n&&net===amount){
  return {walletDelta:asBTC(net),principal:asBTC(amount),ownFee:'0',includedFee:false};
 }
 if(row.type==='OUT'&&amount>0n&&net===-amount&&debits.length&&reportedFee!==null&&reportedFee<=amount){
  const paid=referencedFees.reduce((sum,fee)=>sum-BigInt(fee.quantityBaseUnits),0n);
  if(referencedFees.length&&paid===reportedFee&&fees.length===referencedFees.length){
   return {walletDelta:asBTC(net),principal:asBTC(amount-paid),ownFee:asBTC(paid),includedFee:true};
  }
 }
 if(row.type==='FEES'&&amount>0n){
  if(outgoing?.includedFee&&outgoing.ownFee===row.amountExact){
   return {walletDelta:'0',principal:'0',ownFee:'0',includedFee:true};
  }
  if(!walletLegs.length&&fees.length===1&&!fees[0].includedInEventId&&BigInt(fees[0].quantityBaseUnits)===-amount){
   return {walletDelta:asBTC(-amount),principal:'0',ownFee:asBTC(amount),includedFee:false};
  }
 }
 return null;
}

// The native CSV has no vout field. Only a single eligible output in the
// fully covered transaction can establish a one-to-one source overlap.
function bitcoinIncomingOverlap(row,map,references,movement,transactionRows){
 const event=references[0];
 if(row.type!=='IN'||row.feeExact!=='0'||!movement||references.length!==1||transactionRows!==1||
  event.network!=='bitcoin'||event.chainId!=='mainnet'||event.locator.kind!=='vout'||event.locator.subindex!=='0'||
  !/^[a-f0-9]{64}$/.test(event.txid)||event.timestamp!==row.timestamp||
  map.session.issues.some(issue=>/reorg|conflict|tip-changed/.test(issue)))return null;
 const covered=map.session.streams.some(stream=>walletStreamMatches(stream,map.position)&&stream.chainId==='mainnet'&&
  stream.coverage.status==='verified'&&event.blockHeight!==null&&BigInt(event.blockHeight)>=BigInt(stream.coverage.fromBlock)&&
  BigInt(event.blockHeight)<=BigInt(stream.coverage.toBlock));
 return covered?{observationId:row.observationId,eventId:event.id,output:event.locator.index}:null;
}

/** Explicit mapping is local preview state. A same hash is only a reference, never an economic event match. */
export function previewLedgerLive(model,document,assignments={}){
 if(document?.kind!=='ledger-live-observations'||document.version!==1||document.writeEnabled!==false||!Array.isArray(document.operations)||document.operations.length>5000||!Array.isArray(document.scopes)||document.scopes.length>100)throw Error('Ungültige Ledger-Vorschau.');
 if(!Array.isArray(model?.positions)||!assignments||typeof assignments!=='object'||Array.isArray(assignments))throw Error('Walletzuordnung nicht prüfbar.');
 const scopes=new Map(document.scopes.map(s=>[s.id,s]));
 if(Object.keys(assignments).some(id=>!scopes.has(id)))throw Error('Ledger-Zuordnung ist veraltet.');
 const mapped=new Map(),referenceCache=new Map();
 for(const scope of document.scopes){
  const positionId=assignments[scope.id]||'',matches=model.positions.filter(p=>p.id===positionId);
  if(positionId&&(matches.length!==1||!matches[0].wallet?.enabled))throw Error('Zugeordnete Wallet nicht mehr eindeutig vorhanden.');
  const position=matches[0]||null,session=position?positionWalletSession(model,position):null;
  const currentSession=session?.walletKey===position?.id?session:null;
  const issues=[];
  if(!position)issues.push('Wallet, Netzwerk und Asset ausdrücklich zuordnen.');
  else{
   const w=position.wallet,fold=['evm','erc20'].includes(w.chain),source=scope.accountIdentity;
   if(!source||(fold?source.toLowerCase()!==w.address.toLowerCase():source!==w.address))issues.push('Exportidentität und hinterlegte Wallet stimmen nicht exakt überein; Eigentumsbezug ungeklärt.');
   if(scope.currency!==position.symbol)issues.push('Exportticker und ausgewählte Position widersprechen sich; Assetzuordnung ungeklärt.');
   if(['erc20','spl','xrp-token'].includes(w.chain))issues.push('Ticker allein belegt keine Token-/Contract-Identität.');
   if(!currentSession)issues.push('Keine eindeutig dieser Wallet zugeordnete übernommene Historie.');
   if(['btc','btc-hd'].includes(w.chain)&&model.positions.some(p=>p.id!==position.id&&p.wallet?.enabled&&
    ['btc','btc-hd'].includes(p.wallet.chain)&&p.wallet.address===w.address))issues.push('Dieselbe Bitcoin-Kennung ist mehreren Positionen zugeordnet.');
  }
  // Documentary links must not attach foreign or unresolved account/asset evidence.
  const referenceEligible=position&&currentSession&&issues.length===0;
  const proof=new Map();
  if(position&&['btc','btc-hd'].includes(position.wallet.chain)&&scope.currency==='BTC'&&referenceEligible){
   const receipts=model.purchaseEvidence?.receipts||[];
   if(receipts.length>1000||currentSession.events.length>10000)issues.push('Kaufbelegabgleich zu groß; vorhandene Kaufbelegansicht verwenden.');
   else for(const group of previewPurchaseEvidence(model,[],currentSession,position.accountId))proof.set(transactionKey(group.txid,position.wallet.chain),{status:group.status,receiptCount:group.receipts.length,netBTC:group.netBTC,fiatEUR:group.fiatEUR});
  }
  if(referenceEligible&&!referenceCache.has(position.id)){
   const references=new Map();
   for(const event of currentSession.events||[]){
    if(!walletStreamMatches(event,position))continue;
    const key=transactionKey(event.txid,position.wallet.chain);
    if(!references.has(key))references.set(key,[]);
    references.get(key).push(event);
   }
   referenceCache.set(position.id,references);
  }
  mapped.set(scope.id,{position,session:currentSession,referenceEligible,issues,proof});
 }
 const groups=new Map(),keyOf=row=>JSON.stringify([row.scopeId,row.txid?.toLowerCase()]);
 for(const row of document.operations){
  const key=keyOf(row);
  if(!groups.has(key))groups.set(key,{count:0,kinds:new Map()});
  const group=groups.get(key),{kinds}=group;
  group.count++;
  kinds.set(row.type,kinds.has(row.type)?null:row);
 }
 const operations=document.operations.map(row=>{
  const map=mapped.get(row.scopeId);if(!map)throw Error('Ledger-Kontobezug fehlt.');
  const position=map.position,key=transactionKey(row.txid,position?.wallet.chain);
  const references=map.referenceEligible?referenceCache.get(position.id)?.get(key)||[]:[];
  const {count,kinds}=groups.get(keyOf(row));
  let movement=null;
  if(map.referenceEligible&&['btc','btc-hd'].includes(position.wallet.chain)&&
   map.session.walletScopeDigest===bitcoinHistoryScope(position.wallet)&&kinds.get(row.type)===row&&
   references.every(event=>event.chainId==='mainnet'&&event.status==='confirmed'&&event.finality==='confirmed'&&event.coverage==='verified'&&event.decimals===8)){
   const out=kinds.get('OUT');
   movement=bitcoinMovement(row,references,row.type==='FEES'&&out?bitcoinMovement(out,references):null);
  }
  const overlap=bitcoinIncomingOverlap(row,map,references,movement,count);
  const issues=[...row.issues,...map.issues];
  if(position&&row.type==='IN'&&!overlap&&(references.length||issues.length))issues.push('Quellenkonflikt: Kein eindeutiger Abgleich von Wallet, Transaktionsausgang, Menge und Gebühr.');
  const walletReferences=references.map(({id,type,status,quantityBaseUnits})=>({id,type,status,quantityBaseUnits}));
  return {...row,positionId:position?.id||null,network:position?.wallet.chain||null,chainId:position?.wallet.chainId??null,
   issues,walletReferences,movement,overlap,
   purchaseEvidence:row.type==='IN'&&row.status==='Confirmed'?map.proof.get(key)||null:null};
 });
 return {kind:'ledger-live-preview',writeEnabled:false,ready:false,operations,scopes:document.scopes,assignments:{...assignments},reason:'Nur lokale Vorschau. Keine Buchungen, Bestände, Cashflows, Einstandswerte oder Historien werden übernommen. Gebühren, Gegenbuchungen und native Ereignis-Locators sind zuerst beleggebunden abzugleichen.'};
}
