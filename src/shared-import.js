import {registryCoin,registryCoins} from './asset-registry.js';
import {CSVPlanError,assertCSVPlan,packageAudit,verifyActions} from './csv-plan-audit.js';
import {krakenGroupReview} from './kraken-group-review.js';
import {previewFlatexJournalImport,usesFlatexJournalImport} from './flatex-journal-import.js';
import {previewNativeWalletImport} from './native-wallet-import.js';
import {matchImportedTransfers} from './import-transfer-matching.js';
/** One ephemeral composition of existing provider planners. No storage or network. */
import {importCSV,inferMapping,normalizeCSVNumber,previewCSV} from './csv-import.js';
import {CSV_MAX_BYTES,CSV_MAX_FILES,CSV_MAX_ROWS,CSV_PROFILE_NAMES,inspectCSVBytes} from './csv-intake.js';
import {cashCSVTarget,prepareCSVBatch} from './csv-batch.js';
import {previewBookingCSV} from './booking-csv.js';
import {combineUnifiedBitcoinDocuments,previewUnifiedBitcoin,confirmUnifiedBitcoin} from './unified-bitcoin.js';
import {previewKrakenImport,confirmKrakenImport} from './kraken-import.js';
import {markCashGap} from './csv-holdings.js';
import {BITPANDA_SOURCE,requiresFiatCreditProof,bitpandaProductStream,bitpandaEarnStream,bitpandaPositionCompatible,bitpandaTime,previewBitpandaImport,confirmBitpandaImport,prepareBitpandaSourcePlan} from './bitpanda-import.js';
import {inspectFlatexNetPairs,inspectFlatexFundingGroups,withRetainedFlatexDepot} from './flatex-net-settlement.js';
import {knownFlatexFollowup,prepareNativeFlatexPreview} from './flatex-backfill.js';
import {openingOverlap,openingOverlapText,journalOpeningIndex,KRAKEN_FIAT_EXCHANGE} from './transactions.js';
import {importSourceKey,sourceDigest,bookingOwnership,csvAssetIdentity,krakenAssetCode,planCSVSourceIdentities,importWasDeleted,sourceUnmodified,inspectNativeFlatexSourceIdentities} from './import-identity.js';
import {backup,safeImport,blankModel,createProvider,createAccount,createPosition,createImportedEURCash,validateWallet} from './model.js';
import {flatexMixedActionReason,nativeFlatexColumns,nativeFlatexScope} from './flatex-native.js';
import {detectFlatexCSV} from './flatex-import.js';
import {KRAKEN_LEDGER_CONFLICT,prepareKrakenSourcePlan} from './kraken-source-plan.js';
import {KRAKEN_SOURCE} from './kraken-withdrawal-evidence.js';
import {FX_UNKNOWN} from './fx-state.js';
import {bitpandaBookingIssues,canonicalBitpandaType,isBitpandaAssetCode} from './bitpanda-preview.js';
import {csvHeaderKey} from './csv-records.js';
import {normalizeWalletIdentifier} from './wallet-identity.js';
import {applyJournalCostReplay,ledgerQuantityAudit,nextJournalSequence} from './transactions.js';
import {units,exact} from './decimal.js';
import {assetKey} from './assets.js';
import {reviewNativeFlatexBindings} from './flatex-native-ui.js';
const digest=v=>sourceDigest(JSON.stringify(v));
function validateSelection(files,size){
 if(!Array.isArray(files)||!files.length||files.length>CSV_MAX_FILES)throw Error('Bitte 1 bis 20 CSV-Dateien auswählen.');
 if(files.some(file=>size(file)>CSV_MAX_BYTES))throw Error('Je Datei sind höchstens 2 MB erlaubt.');
}
export function readSharedImportFiles(files){
 validateSelection(files,file=>file.bytes?.byteLength??file.text?.length??0);
 const documents=files.map(file=>inspectCSVBytes(file.bytes??new TextEncoder().encode(file.text),
  {name:String(file.name||'CSV'),category:file.category}));
 const rejected=documents.find(file=>file.failed||file.kind==='unknown');
 if(rejected)throw Error(rejected.name+': '+(rejected.findings[0]?.message??'Nicht unterstütztes CSV-Format.'));
 return collectSharedSources(documents,{documents});
}

/** The existing confirmed writer uses its own limits and supports native providers. */
export function canReviewSharedImport(documents){
 return documents.length>0&&documents.every(file=>!file.failed&&['flatex','bitpanda','kraken','kraken-trades','kraken-fx','bittr','ledger'].includes(file.kind))&&
  documents.reduce((n,file)=>n+file.rows,0)<=CSV_MAX_ROWS;
}
const packageKind=kind=>['bittr','ledger'].includes(kind)?'bitcoin':['kraken-trades','kraken-fx'].includes(kind)?'kraken':kind;

// One provider must have a distinct position for every required stream.
// This checks capacity only. The user must still choose and confirm the bindings.
function coversExchangeStreams(model,provider,source,streams){
 if(!streams.size)return false;
 const owners=new Set(model.bookings.filter(b=>b.importSource?.sourceId===source).map(b=>b.positionId));
 const known=new Set(model.positions.filter(p=>owners.has(p.id)).map(p=>p.providerId));
 const accounts=new Map(model.accounts.map(a=>[a.id,a]));
 const capacity=new Map();
 for(const p of model.positions){
  const account=accounts.get(p.accountId);
  if(account?.providerId!==p.providerId||p.wallet?.enabled||p.managementSource==='wallet'||p.representedByPositionId)continue;
  if(p.kind==='cash'&&account.currency!==p.currency)continue;
  if(!['cash','crypto'].includes(p.kind)||p.currency!=='EUR'&&
     !(provider==='kraken'&&p.kind==='cash'&&p.currency==='USD'))continue;
  const role=p.kind==='cash'?'cash:'+p.currency:'crypto:'+p.symbol;
  if(!capacity.has(p.providerId))capacity.set(p.providerId,new Map());
  const available=capacity.get(p.providerId);
  available.set(role,(available.get(role)??0)+1);
 }
 const needed=new Map();
 for(const role of streams.values())needed.set(role,(needed.get(role)??0)+1);
 return model.providers.some(p=>(known.size?known.has(p.id):sourceMatch(provider,p.name))&&
  [...needed].every(([role,n])=>(capacity.get(p.id)?.get(role)??0)>=n));
}

// Compare the selected originals only. Stored group identities belong to the
// provider validators. A conflict within one file alone must not displace an
// independent journal group when the joint review lacks targets.
export function selectedSourceConflict(documents,{betweenFilesOnly=false}={}){
 const firstFile=new Map();
 for(const row of draftSharedImportIdentity(blankModel(),documents).rows){
  if(row.status!=='source-conflict')continue;
  if(!betweenFilesOnly||firstFile.has(row.key)&&firstFile.get(row.key)!==row.fileIndex)return row;
  firstFile.set(row.key,row.fileIndex);
 }
}

// The journal owns the source links and per-entry evidence for an initial
// deposit. Only route two unambiguous EUR streams through this adapter.
export function initialDepositReview(model,documents){
 if(!canReviewSharedImport(documents)||documents.length>CSV_MAX_FILES||
    !documents.every(d=>['kraken','bitpanda'].includes(d.kind))||new Set(documents.map(d=>d.kind)).size!==2)return;
 if(documents.some(d=>!d.rows||d.document.rows.some(({values:v,numbers:n,issues})=>issues.length||
    (d.kind==='kraken'?v.type!=='deposit'||v.asset!=='EUR'||v.subclass!=='fiat'||!v.txid||!v.refid||n.fee!=='0':
     v['Transaction Type']!=='deposit'||v['In/Out']!=='incoming'||v['Asset class']!=='Fiat'||v.Asset!=='EUR'||
     v.Fiat!=='EUR'||!v['Transaction ID']||n.Fee!=='0'||n['Tax Fiat']!=='0'||n['Amount Fiat']!==n['Amount Asset']))))return;
 const sources=sharedImportSources(documents);
 const kr=prepareKrakenSourcePlan(sources.kraken),bp=prepareBitpandaSourcePlan(sources.bitpanda,model);
 if(!kr.groups.length||!bp.groups.length||kr.conflicts||kr.groups.some(g=>g.kind!=='deposit-review'||g.issues.length)||
    new Set(kr.observations.map(r=>r.streamId)).size!==1||new Set(bp.groups.map(r=>r.streamId)).size!==1)return;
 if(bp.groups.some(r=>r.conflict||r.ignoreReason||bitpandaBookingIssues(r).length))return;
 const identity=draftSharedImportIdentity(model,documents);
 const keys=new Set(model.csvSourceState?.links?.map(link=>link.key));
 const linked=identity.rows.filter(r=>documents[r.fileIndex].kind==='kraken'&&keys.has(r.key));
 if(linked.some(r=>r.status==='source-conflict'))return 'conflict';
 // Keep the stored ledger conflict check above even when cost evidence is
 // incomplete. Only explicit zeroes and the matching currencies qualify.
 if(documents.some(d=>d.document.rows.some(({values:v,numbers:n})=>d.kind==='kraken'
  ?n.feeusd!=='0'||v.feecurrency!=='EUR'
  :n['Fee percent']!=='0'||n.Spread!=='0'||v['Fee asset']!=='EUR'||
   v['Spread Currency']!=='EUR'||v['Asset market price currency']!=='EUR')))return;
 if(documents.length<=6&&linked.length&&identity.rows.every(r=>r.status==='duplicate'))return 'repeat';
 if(model.bookings.length||model.journalEntries.length||model.openingPositions.length||model.csvSourceState||
    identity.decisions.length||identity.rows.some(r=>!['new','duplicate'].includes(r.status)))return;
 const positions=[...model.positions,...identity.proposed.positions];
 if(!identity.proposed.positions.length)return;
 for(const kind of ['kraken','bitpanda']){
  const providers=[...model.providers,...identity.proposed.providers].filter(p=>sourceMatch(kind,p.name));
  if(providers.length!==1||providers[0].name.toLowerCase()!==kind)return;
  const accounts=[...model.accounts,...identity.proposed.accounts].filter(a=>a.providerId===providers[0].id&&compatibleAccount(a,'fiat','EUR'));
  const cash=positions.filter(p=>p.providerId===providers[0].id&&p.kind==='cash'&&p.currency==='EUR');
  const [p]=cash;
  if(accounts.length!==1||cash.length!==1||p.accountId!==accounts[0].id||
     p.quantityExact!=='0'||p.wallet?.enabled||p.managementSource==='wallet'||p.representedByPositionId)return;
  // An existing unbound account alone does not prove the journal's target.
  if(model.accounts.some(a=>a.id===p.accountId)&&identity.proposed.positions.includes(p))return;
 }
 return 'first';
}

// Keep the journal's exact draft and source evidence through shared confirmation.
export function previewInitialDeposits(model,documents){
 const mode=initialDepositReview(model,documents);
 if(!mode)return;
 if(mode==='conflict')throw Error('Kraken: Bereits gespeicherte Ledger-ID mit abweichenden Angaben. Originalbelege abgleichen.');
 if(documents.length>6)throw Error('Für die Journalprüfung neuer EUR-Konten höchstens sechs CSV-Dateien gemeinsam auswählen.');
 const journal=planBookingFileSelection(model,documents,{});
 if(journal.findings.length||journal.decisions.length||journal.transferProposals.length||
    journal.reports.some(r=>r.blocked)||mode==='repeat'&&journal.count)
  throw Error(journal.findings[0]?.reason||'Belege stimmen nicht vollständig überein. Neue und bereits erfasste Einzahlungen getrennt prüfen.');
 const draft=journal.draft;
 const sourceKey=sharedSourceKey(sharedImportSources(documents));
 if(mode==='repeat')return {journal,sourceKey};
 return {journal,balances:initialDepositBalances(draft),sourceKey,key:digest(draft)};
}

function initialDepositBalances(draft){
 const balances={};
 for(const source of [KRAKEN_SOURCE,BITPANDA_SOURCE]){
  const bookings=draft.bookings.filter(b=>b.importSource?.sourceId===source);
  const ids=new Set(bookings.map(b=>b.positionId));
  if(ids.size!==1||bookings.some(b=>b.type!=='deposit'||!b.external))throw Error('EUR-Konto oder Einzahlung nicht eindeutig.');
  const p=draft.positions.find(p=>ids.has(p.id));
  balances[source===KRAKEN_SOURCE?'kraken':'bitpanda']=p.quantityExact;
 }
 return balances;
}

function checkDepositReceipt(draft,choices){
 if(!choices.external||!choices.opening)throw Error('Externe Einzahlungen und Anfangsbestände ausdrücklich bestätigen.');
 if(!choices.closing||units(choices.closing)!==units(initialDepositBalances(draft).bitpanda))throw Error('Belegten Bitpanda-Endbestand abgleichen.');
}

// Both producers issue session-local plans. Never decide whether to require
// the original preview from the source or a type flag supplied at confirmation.
const sharedPreviews=new WeakMap();
const reviewKey=({reports,impacts,events})=>digest([reports,impacts,events]);
function bindSharedPlan(plan,authority){
 sharedPreviews.set(plan,{issued:{...plan},details:reviewKey(plan),authority});
 return plan;
}

export function approveInitialDeposits(model,sources,review,choices){
 const {journal,key}=review;
 if(journal.baseline!==JSON.stringify(model)||review.sourceKey!==sharedSourceKey(sources)||key!==digest(journal.draft))throw Error('Vorschau geändert. Erneut prüfen.');
 assertCSVPlan(model,journal);
 checkDepositReceipt(journal.draft,choices);
 return bindSharedPlan({initialDeposits:true,baseline:journal.baseline,sourceKey:review.sourceKey,choiceKey:digest(choices),simulated:journal.draft,draftKey:key,changed:journal.count>0});
}

// Route the two originals together even when one trade leg, a fee or an
// assignment fails validation. Never try the readable subset on rejection.
function fundedSpotSelection(documents){
 if(documents.length!==2||!canReviewSharedImport(documents))return false;
 const rows=documents.find(d=>d.kind==='kraken')?.document.rows;
 const credits=documents.find(d=>d.kind==='bitpanda')?.document.rows;
 if(credits?.length!==1||![2,3].includes(rows?.length))return false;
 const [{values:v,numbers:n}]=credits;
 // A separate gross/net credit receipt and a sale keep their own reviews.
 if(v['Transaction Type']!=='deposit'||v.Asset!=='EUR'||units(n.Fee??'0')>0n&&n['Amount Fiat']!==n['Amount Asset'])return false;
 const legs=rows.filter(r=>r.values.type==='trade');
 if(legs.some(r=>r.values.asset==='ETH'&&units(r.numbers.amount??'0')<0n)&&
    legs.some(r=>r.values.asset==='EUR'&&units(r.numbers.amount??'0')>0n))return false;
 return rows.some(r=>r.values.type==='deposit'&&r.values.asset==='EUR')&&
  legs.length===rows.length-1&&legs.every(r=>['EUR','ETH'].includes(r.values.asset));
}

// Private to the checked selection. Ordinary journal groups do not inherit
// external funding or a manual position from a provider name or a ticker.
const fundedSpot=Symbol();
function fundedSpotEvidence(model,sources){
 const kr=prepareKrakenSourcePlan(sources.kraken),bp=prepareBitpandaSourcePlan(sources.bitpanda,model);
 const deposit=kr.groups.find(g=>g.kind==='deposit-review'),trade=kr.groups.find(g=>g.kind==='exchange');
 const funding=deposit?.rows[0],cash=trade?.rows.find(r=>r.values.asset==='EUR'),eth=trade?.rows.find(r=>r.values.asset==='ETH');
 const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
 const inconsistent=({values:v,numbers:n})=>Object.keys(n).some(k=>n[k]==null||exact(units(v[k]))!==n[k]);
 if(kr.conflicts||kr.groups.length!==2||kr.sourceGroups.length!==2||kr.groups.some(g=>g.issues.length)||
    deposit?.rows.length!==1||trade?.rows.length!==2||!cash||!eth||new Set(kr.observations.map(r=>r.identity)).size!==3||
    kr.observations.some(r=>r.issues.length||r.occurrences.length!==1||r.transferHash||r.exclusion||!r.identity||
     !validId(r.values.txid)||!validId(r.values.refid)||r.values.aclass!=='currency'||r.values.wallet!==cash.values.wallet||
     inconsistent(r)||r.feeExact!=='0'||r.numbers.feeusd!=='0'||r.values.feecurrency!==r.values.asset)||
    !['spot','spot / main'].includes(cash.values.wallet)||funding.values.subtype!==''||funding.streamId!==cash.streamId||
    cash.values.subclass!=='fiat'||eth.values.subclass!=='crypto'||cash.values.subtype!==eth.values.subtype||
    cash.values.time!==eth.values.time||funding.values.time>=cash.values.time||
    funding.beforeExact!=='0'||units(funding.amountExact)<=0n||cash.beforeExact!==funding.balanceExact||
    units(cash.amountExact)>=0n||units(cash.balanceExact)<0n||eth.beforeExact!=='0'||units(eth.amountExact)<=0n)
  throw Error('Kraken: Einzahlung und beide Kaufbeine mit eindeutigen Ledger-IDs, Referenzen, Nullgebühren und vollständigem Saldenverlauf prüfen.');
 const [credit]=bp.groups;
 if(bp.groups.length!==1||credit.conflict||credit.ignoreReason||credit.transferHash||credit.issues.length||inconsistent(credit)||
    !validId(credit.values['Transaction ID'])||credit.values['In/Out']!=='incoming'||credit.values['Asset class']!=='Fiat'||
    credit.values['Product ID']!=='-'||credit.numbers['Asset market price']!=='1'||
    ['Fee','Fee percent','Spread','Tax Fiat'].some(k=>credit.numbers[k]!=='0')||
    ['Fiat','Fee asset','Spread Currency','Asset market price currency'].some(k=>credit.values[k]!=='EUR')||
    credit.numbers['Amount Fiat']!==credit.numbers['Amount Asset']||units(credit.numbers['Amount Fiat'])<=0n)
  throw Error('Bitpanda: Eindeutigen EUR-Eingang mit Transaktions-ID und vollständigen Betrags- und Gebührenangaben prüfen.');
 return {deposit,trade,funding,cash,eth,credit};
}

function fundedSpotTargets(model,repeat){
 const fail=()=>{throw Error('Konten und Anfangsbestände nicht eindeutig. Kraken und Bitpanda getrennt abgleichen.');};
 if(!repeat&&(model.csvSourceState||model.purchaseEvidence||model.journalEntries.length||model.openingPositions.length||
    model.externalCashFlows.length||model.snapshots.length))fail();
 const targets={};
 for(const provider of model.providers){
  const name=provider.name.toLowerCase();
  if(!['bitpanda','kraken'].includes(name)||model.providers.filter(p=>sourceMatch(name,p.name)).length!==1)fail();
 }
 for(const account of model.accounts){
  const provider=model.providers.find(p=>p.id===account.providerId)?.name.toLowerCase();
  const spot=provider==='kraken'&&account.type==='exchange',key=spot?'eth':provider;
  const positions=model.positions.filter(p=>p.accountId===account.id),[p]=positions;
  if(!provider||targets[key]||account.currency!=='EUR'||!spot&&account.type!=='checking'||positions.length!==1||
     p.providerId!==account.providerId||p.currency!=='EUR'||p.wallet?.enabled||p.managementSource==='wallet'||
     p.representedByPositionId||p.valuationMode!=='included'||p.economicRole!=='standard'||
     (spot?p.kind!=='crypto'||p.symbol!=='ETH'||p.coinId!=='ethereum':p.kind!=='cash')||
     !repeat&&(p.quantityExact!=='0'||[p.costBasisExact,p.costBasisEUR,p.realizedPnLExact,p.realizedPnLEUR].some(v=>v!=null)))fail();
  targets[key]={id:p.id,name:account.name};
 }
 if(model.positions.length!==model.accounts.length)fail();
 return targets;
}

// Reconstruct the source records from the selected original and the two
// authorized accounts. Neither stored links nor legacy journal matches may
// supply the records we are checking. This projection never plans a booking.
function fundedSpotLinksMatch(draft,documents,funding,eth,deposit,buy){
 const {providers,accounts,positions,csvSourceState:{links,bindings}}=draft;
 const accountKeys=bindings.filter(a=>a.positionId===null);
 if(links.length!==2||bindings.length!==4||accountKeys.length!==2)return false;
 const scope={...blankModel(),providers,accounts,positions,csvSourceState:{version:1,bindings:accountKeys,links:[]}};
 const authorized={[funding.streamId]:deposit.positionId,[eth.streamId]:buy.positionId};
 const {rows,sourceState,decisions}=draftSharedImportIdentity(scope,documents.filter(d=>d.kind==='kraken'),{[fundedSpot]:authorized});
 if(decisions.length||rows.length!==3||rows.some(r=>r.status!=='new')||sourceState.bindings.length!==4||
    sourceState.bindings.some(a=>!bindings.some(b=>b.key===a.key&&b.accountId===a.accountId&&b.positionId===a.positionId)))return false;
 // The EUR debit is the cash leg of the buy, not a third linked booking.
 return [[funding,deposit],[eth,buy]].every(([leg,booking])=>{
  const row=rows.find(r=>r.nativeId===leg.values.txid);
  const expected=sourceState.links.find(l=>l.key===row?.key);
  const stored=links.find(l=>l.bookingId===booking.id);
  return expected&&stored&&!stored.removed&&!stored.manual&&!stored.coverage&&
   expected.accountId===booking.accountId&&expected.positionId===booking.positionId&&
   Object.entries(expected).every(([key,value])=>stored[key]===value);
 });
}

// Bind the public API’s provider assignments and explicit funding decisions.
// Accept only the complete selection bound to the three actual positions.
function checkFundedSpotApproval(model,choices,targets,{deposit,trade,funding,eth,credit}){
 const fail=()=>{throw Error('Zuordnung offen. Beide externen Einzahlungen, Konten, Anfangsbestände und Bitpanda-Endbestand vollständig bestätigen.');};
 const k=choices?.kraken,b=choices?.bitpanda;
 const matches=(selection,groups,external,bindings)=>{
  const selected=selection?.selectedGroups,refs=selection?.externalReferences;
  return selection?.confirmed===true&&selection.openingConfirmed===true&&
   (selection.operation===undefined||selection.operation==='import')&&
   (selection.baseline===undefined||selection.baseline===JSON.stringify(model))&&
   (selected==null||Array.isArray(selected)&&selected.length===groups.length&&groups.every(g=>selected.includes(g.id)))&&
   Array.isArray(refs)&&refs.length===1&&refs[0]===external.id&&
   Object.keys(selection.assignments??{}).length===bindings.length&&
   bindings.every(([stream,p])=>p&&Object.hasOwn(selection.assignments,stream)&&selection.assignments[stream]===p.id);
 };
 if(!matches(k,[deposit,trade],deposit,[[funding.streamId,targets.kraken],[eth.streamId,targets.eth]])||
    !matches(b,[credit],credit,[[credit.streamId,targets.bitpanda]])||b.netConfirmed!==true||
    k.bitcoinBridge||k.ethereumBridge||k.solanaBridge||k.nativeAccounting||b.nativeAccounting||
    Object.keys(b.feeModes??{}).length||b.fiatCredits||Object.keys(b.expectedClosing??{}).length!==1||
    !Object.hasOwn(b.expectedClosing,targets.bitpanda.id))fail();
 const closing=b.expectedClosing[targets.bitpanda.id];
 if(!['number','string'].includes(typeof closing)||units(closing)!==units(credit.numbers['Amount Fiat']))fail();
}

// Project only the events already accepted by the single native journal.
function fundedSpotPreview(model,journal,proof,external,{sourceKey,choiceKey,at}){
 const draft=journal.count?journal.draft:structuredClone(model),reports=[],events=[];
 for(const [source,groups] of [[KRAKEN_SOURCE,[proof.deposit,proof.trade]],[BITPANDA_SOURCE,[proof.credit]]]){
  const provider=source===KRAKEN_SOURCE?'Kraken':'Bitpanda';
  const report=journal.reports.find(r=>r.provider===provider);
  const status=journal.count?'ready':'existing';
  const details=groups.map(({id})=>{
   const booking=draft.bookings.find(b=>b.importSource.sourceId===source&&b.importSource.fileId===id);
   const label=booking.type==='buy'?'Kauf · '+booking.quantityExact+' ETH':'Einzahlung';
   return {id,status,text:label+' · '+booking.amountExactEUR+' EUR'};
  });
  const projected=projectProviderEvents(draft,source,{source:{groups},groups:details});
  for(const event of projected)if(external&&event.kind==='CashTransfer')event.terms.flow='external';
  events.push(...projected);
  reports.push({provider,ready:report.bookings,duplicates:report.duplicates,excluded:0,details,
   note:journal.count?'Konten, externe Einzahlungen und Endbestände geprüft.':'Bereits vorhanden. Keine Neubewertung.'});
 }
 return finishSharedPlan(model,draft,{baseline:journal.baseline,sourceKey,choiceKey,at,reports,events},fundedSpot);
}

export function reviewFundedSpot(model,documents){
 return prepareFundedSpot(model,documents);
}
function prepareFundedSpot(model,documents,direct){
 if(!fundedSpotSelection(documents))return;
 const sources=sharedImportSources(documents),sourceKey=sharedSourceKey(sources),baseline=JSON.stringify(model);
 const proof=fundedSpotEvidence(model,sources),{deposit,trade,funding,cash,eth,credit}=proof;
 const repeat=model.bookings.length>0,targets=fundedSpotTargets(model,repeat);
 if(direct)checkFundedSpotApproval(model,direct.choices,targets,proof);
 const conflict=()=>{throw Error('Einzahlungen, Kauf und gespeicherte Belege stimmen nicht vollständig überein. Keine Teilübernahme.');};
 const amount=credit.numbers['Amount Fiat'],spend=cash.amountExact.slice(1);
 function journalFor(external){
  const references={kraken:external?[deposit.id]:[],bitpanda:external?[credit.id]:[],
   positions:{[cash.streamId]:targets.kraken?.id,[eth.streamId]:targets.eth?.id}};
  const journal=planBookingFileSelection(model,documents,{[fundedSpot]:references});
  const {draft}=journal;
  if(journal.findings.length||journal.decisions.length||journal.transferProposals.length||journal.linkedTransfers||
     journal.reports.some(r=>r.blocked)||journal.count!==(repeat?0:3)||draft.bookings.length!==3||draft.positions.length!==3||
     new Set(draft.bookings.map(b=>importSourceKey(b.importSource))).size!==3||
     draft.bookings.some(b=>!sourceUnmodified(draft,b)||b.importSource.occurrence!==1))conflict();
  const booking=(source,id)=>draft.bookings.find(b=>b.importSource.sourceId===source&&b.importSource.fileId===id);
  const k=booking(KRAKEN_SOURCE,deposit.id),buy=booking(KRAKEN_SOURCE,trade.id),bp=booking(BITPANDA_SOURCE,credit.id);
  const resolved=fundedSpotTargets(draft,true);
  const bound=(b,key,end)=>resolved[key]?.id===b.positionId&&(!targets[key]||targets[key].id===b.positionId)&&
   draft.positions.some(p=>p.id===b.positionId&&p.accountId===b.importSource.accountId&&p.quantityExact===end);
  if(k?.type!=='deposit'||!k.external||bp?.type!=='deposit'||!bp.external||buy?.type!=='buy'||buy.cashPositionId!==k.positionId||
     !bound(k,'kraken',cash.balanceExact)||!bound(buy,'eth',eth.balanceExact)||!bound(bp,'bitpanda',amount)||
     new Set([k.accountId,buy.accountId,bp.accountId]).size!==3||buy.amountExactEUR!==spend)conflict();
  if(repeat){
   // Both native validators reconstruct and compare all payloads, including
   // external references, fee mode, original rows, actions and bindings.
   if(draft!==model||journal.reports.reduce((n,r)=>n+r.duplicates,0)!==3)conflict();
  }else if(draft.positions.find(p=>p.id===buy.positionId).costBasisExact!==buy.amountExactEUR)conflict();
  // Legacy Shared has neither journal evidence IDs nor links. Never treat a
  // damaged native receipt as that historical variant.
  const {links=[],bindings=[]}=draft.csvSourceState??{};
  const evidence=b=>draft.journalEntries.find(e=>e.id===b.journalEntryId)?.evidenceIds;
  if(repeat){
   const legacy=external&&!links.length&&!bindings.length&&![k,bp,buy].some(evidence)&&
    buy.costsVerified===false&&draft.positions.find(p=>p.id===buy.positionId).costBasisExact===null;
   if([k,buy].some(b=>b.id!=='uh03:'+b.importSource.externalId||b.journalEntryId!==b.id)||
      !legacy&&(!links.length||!fundedSpotLinksMatch(draft,documents,funding,eth,k,buy)))
    throw Error('Kraken-Belegzuordnung offen. Gespeicherte CSV-Verknüpfungen und Originalexport abgleichen.');
  }
  if(!repeat||links.length||[k,bp,buy].some(evidence)){
   if(links.length!==2||bindings.length!==4||[k,bp,buy].some(b=>evidence(b)?.length!==(b===buy?2:1))||
      [k,buy].some(b=>!links.some(l=>l.bookingId===b.id&&l.positionId===b.positionId&&l.accountId===b.accountId)||
       !bindings.some(a=>a.accountId===b.accountId&&a.positionId===b.positionId)||
       !bindings.some(a=>a.accountId===b.accountId&&!a.positionId)))conflict();
  }
  return journal;
 }
 if(repeat){
  const bp=model.bookings.filter(b=>b.importSource?.sourceId===BITPANDA_SOURCE&&b.importSource.fileId===credit.id);
  if(model.bookings.length!==3||bp.length!==1)conflict();
  // Older journal imports had no explicit external confirmation. Select
  // their original convention once, never retry a mismatch in another mode.
  const {external}=JSON.parse(bp[0].importSource.sourcePayload);
  if(typeof external!=='boolean')conflict();
  const journal=journalFor(external);
  return direct?fundedSpotPreview(model,journal,proof,external,direct):{repeat:true,journal};
 }
 if(direct)return fundedSpotPreview(model,journalFor(true),proof,true,direct);
 const label=(key,name)=>targets[key]?.name??name+' (neu)';
 return {kraken:label('kraken','Fiatkonto EUR'),spot:label('eth','Spot'),bitpanda:label('bitpanda','Fiatkonto'),
  funding:funding.amountExact,spend,balance:cash.balanceExact,quantity:eth.amountExact,amount,
  simulate(current,choices){
   if(baseline!==JSON.stringify(current)||baseline!==JSON.stringify(model)||sourceKey!==sharedSourceKey(sharedImportSources(documents)))
    throw Error('Datenstand oder Auswahl geändert. Erneut prüfen.');
   if(choices.targets!==true||choices.opening!==true||choices.krakenExternal!==true||choices.bitpandaExternal!==true)
    throw Error('Zuordnung, Anfangsbestände und beide externen Einzahlungen ausdrücklich bestätigen.');
   if(!choices.pandaEnd||units(choices.pandaEnd)!==units(amount))throw Error('Unabhängig belegten Bitpanda-Endbestand abgleichen.');
   const journal=journalFor(true);
   const plan=bindSharedPlan({baseline,sourceKey,choiceKey:digest(choices),simulated:journal.draft,draftKey:digest(journal.draft),changed:true},fundedSpot);
   return {journal,plan};
  }};
}

export function mixedReviewTargets(model,documents){
 const providers=new Set(documents.map(file=>packageKind(file.kind)).filter(k=>['bitcoin','kraken','bitpanda','flatex'].includes(k)));
 if(providers.size<2)return false;
 if(fundedSpotSelection(documents))return true;
 if(initialDepositReview(model,documents))return true;
 // With one file per provider there is no shared source ID across files.
 const retainCrossFileConflict=()=>documents.length>providers.size&&
  Boolean(selectedSourceConflict(documents,{betweenFilesOnly:true}));
 if(providers.has('bitcoin')){
  const wallets=model.positions.filter(p=>p.wallet?.enabled&&['btc','btc-hd'].includes(p.wallet.chain));
  if(wallets.length!==1||!model.walletHistory?.sessions?.some(s=>s.walletKey===wallets[0].id&&s.chain==='btc'))return retainCrossFileConflict();
  if(!documents.some(d=>d.kind==='bittr'||d.kind==='ledger'&&d.document?.operations.some(row=>row.currency==='BTC'&&row.type==='IN')))return retainCrossFileConflict();
 }
 if(providers.has('flatex')){
  const files=documents.filter(d=>d.kind==='flatex'&&!d.failed);
  if(files.length){
   const identities=inspectNativeFlatexSourceIdentities(files.map(f=>f.document));
   if(reviewNativeFlatexBindings(model,identities).contexts.some(c=>!c.options.length))return retainCrossFileConflict();
  }
 }
 // A confirmed exchange import changes manual holdings to journal-managed
 // ones. Both remain valid targets on replay. Never infer an assignment.
 const holdings=model.positions.filter(p=>!p.wallet?.enabled&&p.managementSource!=='wallet');
 const matches=(kind,test)=>documents.some(d=>d.kind===kind&&!d.failed&&d.document.rows.some(({values})=>test(values)));
 if(providers.has('kraken')&&!matches('kraken',v=>holdings.some(p=>p.kind==='cash'?p.currency===v.asset:
  p.kind==='crypto'&&p.currency==='EUR'&&p.symbol===krakenAssetCode(v.asset))))return retainCrossFileConflict();
 if(providers.has('bitpanda')&&!matches('bitpanda',v=>holdings.some(p=>bitpandaPositionCompatible(p,v.Asset,v['Asset class']==='Fiat'?'cash':'crypto'))))return retainCrossFileConflict();
 // Keep malformed selections in the existing rejection path. Never retry a
 // rejected shared plan through the journal's independent-group planner.
 if(!canReviewSharedImport(documents))return true;
 const inputs=kind=>documents.filter(d=>packageKind(d.kind)===kind).map(d=>d.document);
 const kraken=providers.has('kraken')?prepareKrakenSourcePlan(inputs('kraken')):null;
 const bitpanda=providers.has('bitpanda')?prepareBitpandaSourcePlan(inputs('bitpanda'),model):null;
 if(kraken?.conflicts||bitpanda?.groups.some(r=>r.conflict||bitpandaBookingIssues(r).length))return true;
 const creditProof=bitpanda?.groups.some(requiresFiatCreditProof);
 if(kraken?.groups.some(g=>g.issues.length)){
  // The shared review cannot account for a separate FEE leg. Only the
  // journal's verified EUR/USD group may accompany the credit receipt here.
  if(!creditProof||documents.length!==2||bitpanda.groups.length!==1||kraken.sourceGroups.length!==1)return true;
  const [fx]=prepareKrakenSourcePlan(inputs('kraken'),{nativeAccounting:true}).groups;
  if(fx?.kind!=='fiat-exchange'||fx.issues.length||fx.members.length!==3)return true;
 }
 // A missing target must not bypass the same cross-file conflict guard as
 // the shared editor, including conflicts from other providers in the batch.
 const retainConflict=()=>Boolean(selectedSourceConflict(documents));
 if(bitpanda){
  // Only the journal review can collect the separate gross/fee/net receipt.
  if(creditProof)return retainConflict();
  const streams=new Map();
  for(const r of bitpanda.groups){
   if(r.ignoreReason)continue;
   streams.set(r.streamId,(r.values['Asset class']==='Fiat'?'cash:':'crypto:')+r.asset);
   if(r.cashStreamId)streams.set(r.cashStreamId,'cash:'+r.values.Fiat);
   if(r.earnStreamId)streams.set(r.earnStreamId,'crypto:'+r.asset);
  }
  if(!coversExchangeStreams(model,'bitpanda',BITPANDA_SOURCE,streams))return retainConflict();
 }
 if(kraken){
  const streams=new Map(kraken.observations.map(({streamId,values:v})=>
   [streamId,(v.subclass==='fiat'?'cash:':'crypto:')+v.asset]));
  if(!coversExchangeStreams(model,'kraken',KRAKEN_SOURCE,streams))return retainConflict();
 }
 return true;
}
// Retain the original typed selection for this family only. A changed
// manifest cannot turn it into a generic import, even before simulation.
const spotSelections=new WeakMap();
function fundedSpotInputs(sources){
 const saved=spotSelections.get(sources);
 if(saved){
  if(saved.key!==sharedSourceKey(sources)||saved.proof!==digest(saved.documents))
   throw Error('Originalauswahl geändert. Kraken und Bitpanda erneut prüfen.');
  return saved.documents;
 }
 // A copied envelope cannot supply its own authority via file labels.
 if(sources.kraken.length&&sources.bitpanda.length&&
    (sources.files.length===2||sources.kraken.length===1&&sources.bitpanda.length===1&&
     !sources.flatex.length&&!sources.files.some(f=>['bittr','ledger'].includes(f.kind)))){
  const pair=['kraken','bitpanda'].map(kind=>({kind,document:sources[kind][0],rows:sources[kind][0].rows.length}));
  if(fundedSpotSelection(pair))throw Error('Originalauswahl für Kraken und Bitpanda erneut einlesen und prüfen.');
 }
}

export function sharedImportSources(documents){
 return collectSharedSources(documents);
}
function collectSharedSources(documents,extra){
 const byKind=kind=>documents.filter(file=>!file.failed&&file.kind===kind);
 const bitcoin=byKind('bittr').concat(byKind('ledger'));
 const sources={
  files:documents.map(({name,kind,rows})=>({name,kind,rows})),
  flatex:byKind('flatex').map(({name,document})=>({name,document})),
  kraken:byKind('kraken').concat(byKind('kraken-trades'),byKind('kraken-fx')).map(file=>file.document),
  bitpanda:byKind('bitpanda').map(file=>file.document),
  bitcoin:canReviewSharedImport(documents)?combineUnifiedBitcoinDocuments(bitcoin.map(file=>file.document)):{receipts:[],operations:[]},
  ...extra
 };
 if(fundedSpotSelection(documents))spotSelections.set(sources,{documents,key:sharedSourceKey(sources),proof:digest(documents)});
 return sources;
}

function freezeDocument(value){
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  for(const child of Object.values(value))freezeDocument(child);
  Object.freeze(value);
 }
 return value;
}

/** Both file pickers and drop targets use this disposable, local module worker. */
export function createCSVAnalysis(onProgress){
 let active;
 function cancel(){active?.finish();}
 function read(files,model=null){
  cancel();
  validateSelection(files,entry=>entry.file.size);
  return new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./csv-intake-worker.js',import.meta.url),{type:'module'});
   const documents=[];
   const finish=(result,error)=>{
    if(active?.worker!==worker)return;
    active=null;worker.terminate();
    if(error)reject(error);else resolve(result);
   };
   active={worker,finish};
   worker.onmessage=({data})=>{
    if(active?.worker!==worker)return;
    if(data.planned){
     if(data.error)return finish(undefined,Error(data.error));
     if(data.shared)return finish({documents,shared:true});
     if(!data.changed)data.plan.draft=model;
     return finish({documents,plan:data.plan});
    }
    // The native Flatex evidence validators require their immutable parser result.
    // Structured clone loses that property.
    if(data.kind==='flatex'&&data.document)freezeDocument(data.document);
    documents.push(data);
    onProgress(documents.length,files.length);
    if(!model&&documents.length===files.length)finish(documents);
   };
   worker.onerror=()=>finish(undefined,Error('Lokale CSV-Analyse konnte nicht gestartet oder abgeschlossen werden.'));
   worker.onmessageerror=()=>finish(undefined,Error('CSV-Analyse konnte das Ergebnis nicht übermitteln.'));
   onProgress(0,files.length);
   worker.postMessage(model?{files,model}:files);
  });
 }
 return {read,cancel};
}
export function sharedSourceKey(sources){return digest(sources);}

const accountTypes={depot:['securities'],fiat:['checking','savings'],spot:['exchange'],earn:['exchange'],watch:['wallet']};
const accountTitles={depot:'Depot',fiat:'Fiatkonto',spot:'Spot',earn:'Earn',watch:'Watch-only'};
const providers={flatex:'Flatex AT',kraken:'Kraken',bitpanda:'Bitpanda',ledger:'Ledger Live',bittr:'Bittr',generic:'CSV-Import'};
// Display only. Never use this name fallback to bind an import or a portfolio account.
export function displayProviderKey(provider){
 const keys=Object.keys(providers);
 return keys.find(key=>provider.id==='csv-p-'+digest(key))??
  keys.find(key=>providers[key].toLowerCase()===value(provider.name).toLowerCase());
}
// Bitpanda product IDs are opaque. Two IDs for one symbol disprove a unique
// match even when the transactions came from different files in this selection.
function ambiguousBitpandaSymbols(files){
 const products=new Map(),ambiguous=new Set();
 for(const file of files){
  if(file.failed||file.kind!=='bitpanda')continue;
  for(const {values:v} of file.document.rows){
   if(v['Asset class']!=='Cryptocurrency')continue;
   const symbol=upper(v.Asset),product=reference(v['Product ID']);
   if(!product)continue;
   if(products.has(symbol)&&products.get(symbol)!==product)ambiguous.add(symbol);
   products.set(symbol,product);
  }
 }
 return ambiguous;
}
function csvCoinScope(symbol){
 const chain=registryCoin({symbol})?.csvChain;
 return {chain,native:!!chain};
}
const dayPattern=/^\d{4}-\d\d-\d\d$/;
const value=v=>String(v??'').trim().normalize('NFC');
const reference=v=>v&&v!=='-'?value(v):null;
const upper=v=>value(v).toUpperCase();
const timestamp=v=>Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const knownDate=day=>dayPattern.test(day)&&timestamp(day)?.slice(0,10)===day;
const decimalValue=v=>v?normalizeCSVNumber(v):null;
const genericTypes={kauf:'buy',verkauf:'sell',einzahlung:'deposit',auszahlung:'withdraw',zinsen:'interest',dividende:'dividend',gebühr:'fee',gebuehr:'fee',steuer:'tax'};

function genericSourceRows(document){
 const m=inferMapping(document.headers);
 const fields=new Map(document.headers.map(header=>[csvHeaderKey(header),header]));
 const read=(row,...keys)=>value(row[keys.map(key=>fields.get(key)).find(Boolean)]);
 return document.rows.map((row,i)=>{
  const sourceType=value(row[m.type]).toLowerCase(),type=Object.hasOwn(genericTypes,sourceType)?genericTypes[sourceType]:sourceType,day=value(row[m.date]);
  const symbol=upper(row[m.position]),currency=upper(read(row,'currency','währung','waehrung')),isin=upper(read(row,'isin'));
  const kind=['deposit','withdraw','interest','einzahlung','auszahlung','zinsen'].includes(type)?'cash':
   read(row,'asset class','assetclass')==='crypto'?'crypto':['stock','fund','etf'].includes(read(row,'kind'))?read(row,'kind'):'other';
  const asset={kind,symbol,currency,isin,wkn:read(row,'wkn'),mic:read(row,'mic'),product:read(row,'product id'),market:read(row,'market'),chain:read(row,'chain id','chain'),contract:read(row,'contract','mint')};
  const group=reference(read(row,'order id','orderid','ordernummer'));
  let amounts;
  try{amounts=[m.quantity,m.unitPrice,m.feeEUR,m.taxEUR,m.fxRate].map(field=>decimalValue(row[field]));}catch{amounts=null;}
  return {line:document.lines[i],role:kind==='cash'?'fiat':kind==='crypto'?'spot':'depot',asset,day,group,
   nativeId:reference(row[m.externalId]),namespace:'generic',reference:reference(read(row,'source account','account id')),
   economic:[type,...(amounts??[])],payload:[type,amounts,currency,group],invalid:!type||amounts?.[0]==null};
 });
}

function importSourceRows(file){
 const d=file.document;
 switch(file.kind){
 case 'flatex':return d.rows.map(row=>{
  const v=row.values,n=row.numbers,scope=nativeFlatexScope(d,row),role=d.type==='depot'?'depot':'fiat';
  const asset=role==='depot'?{kind:'other',symbol:v.isin,isin:v.isin,currency:v.priceCurrency,name:v.description}:{kind:'cash',currency:v.amountCurrency};
  const group=reference(row.order?.reference),namespace='flatex-'+d.type;
  const legacyKey=scope&&v.transactionReference?['flatex-native-v1:'+d.type+':'+digest(scope),v.transactionReference]:null;
  const legacyPayload=digest([...nativeFlatexColumns(d).filter(c=>c.key!=='number').map(c=>[c.key,v[c.key]]),...(d.sourceContext?[['sourceContext',d.sourceContext]]:[])]);
  return {line:row.line,day:row.dates.bookingDate,role,asset,reference:reference(scope),group,namespace,
   nativeId:reference(v.transactionReference),legacyKey,legacyPayload,
   economic:[row.kind,row.dates.valueDate,n.nominal??null,n.rate??null,n.amount??null,v.priceCurrency??null],
   payload:[row.kind,row.dates.valueDate,v.isin??null,n,v.unit??null,v.priceCurrency??null,v.amountCurrency??null,v.details,group]};
 });
 case 'flatex-beta':{
  const {type,heads}=detectFlatexCSV(d);
  const role=type==='depot'?'depot':'fiat';
  const toDay=input=>value(input).replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
  return d.rows.map((row,i)=>{
   const field=key=>value(row[heads[key]]),day=toDay(field('date'));
   const id=reference(field('reference')),detail=field('details');
   const asset=type==='depot'?{kind:'other',name:field('description'),isin:field('isin'),symbol:field('isin')}:
    {kind:'cash',currency:Object.entries(row).find(([key])=>['currency','währung'].includes(csvHeaderKey(key)))?.[1]};
   const direction=/\bORDER\s+(Kauf|Verkauf)\b/i.exec(detail)?.[1].toLowerCase();
   let amounts;
   try{amounts=[field('units'),field('rate'),field('accountAmount')].map(decimalValue);}catch{amounts=null;}
   return {line:d.lines[i],day,role,asset,reference:role==='depot'?reference(field('depotNumber')):null,
    nativeId:id,namespace:'flatex-beta-'+type,legacyKey:['flatex-at',id],economic:[direction??null,...(amounts??[])],
    payload:[direction??null,toDay(field('valuta')),amounts,detail],invalid:!amounts};
  });
 }
 case 'kraken':return d.rows.map(row=>{
  const v=row.values,n=row.numbers,assetCode=krakenAssetCode(v.asset),fiat=v.subclass==='fiat',
   role=fiat?'fiat':/^earn\b/i.test(v.wallet)?'earn':'spot';
  const asset=fiat?{kind:'cash',currency:assetCode}:{kind:'crypto',symbol:assetCode,market:'kraken',...csvCoinScope(assetCode)};
  return {line:row.line,day:v.time.slice(0,10),time:timestamp(v.time.replace(' ','T')+'Z'),role,asset,stream:v.wallet,krakenSubclass:v.subclass,
   nativeId:reference(v.txid),namespace:'kraken-ledger',group:reference(v.refid),
   legacyKey:['kraken-uh03-v1',digest(['kraken-ref-v1',v.refid])],
   legacyStream:digest(['kraken-stream-v1',JSON.stringify([v.asset,v.wallet,v.subclass])]),
   economic:[v.type,v.subtype,n.amount,n.fee],
   payload:[v.refid,v.type,v.subtype,v.wallet,v.aclass,v.subclass,assetCode,n.amount,n.fee,n.balance,krakenAssetCode(v.feecurrency)],
   invalid:!v.wallet||!v.asset||n.amount===null};
 });
 case 'bitpanda':return d.rows.map(row=>{
  const v=row.values,n=row.numbers,fiat=v['Asset class']==='Fiat',kind=canonicalBitpandaType(v['Transaction Type']),time=timestamp(v.Timestamp);
  const earn=['reward','transfer (stake)','transfer (unstake)'].includes(kind);
  const asset=fiat?{kind:'cash',currency:v.Fiat}:{kind:'crypto',symbol:upper(v.Asset),product:reference(v['Product ID'])};
  const id=reference(v['Transaction ID']);
  return {line:row.line,day:time?.slice(0,10),time,role:fiat?'fiat':earn?'earn':'spot',asset,
   nativeId:id,namespace:'bitpanda-transaction',group:id,assetClass:v['Asset class'],productStream:fiat?null:bitpandaProductStream(v),
   legacyKey:['bitpanda-uh03-v1',digest(['bitpanda-transaction-v1',id])],legacyPayload:digest(v),
   economic:[kind,v['In/Out'],n['Amount Fiat'],n['Amount Asset'],v.Fiat],
   payload:[kind,v['In/Out'],v['Asset class'],v['Product ID'],v.Asset,v.Fiat,n,v['Fee asset'],v['Spread Currency'],v['Asset market price currency']]};
 });
 case 'ledger':return d.operations.map((row)=>({
  line:row.line,day:row.timestamp?.slice(0,10),time:row.timestamp,role:'watch',reference:row.accountRef,walletIdentity:row.accountIdentity,
  asset:{kind:'crypto',symbol:upper(row.currency),...csvCoinScope(upper(row.currency))},
  namespace:'ledger-live',nativeId:null,group:reference(row.txid),observationId:row.observationId,
  economic:[row.type,row.txid,row.amountExact,row.feeExact],payload:[row.type,row.status,row.txid,row.amountExact,row.feeExact],
  invalid:!row.accountIdentity||!row.txid||row.amountExact===null
 }));
 case 'bittr':return d.receipts.map(row=>({
  line:d.receiptLines?.[d.receipts.indexOf(row)]??null,day:row.timestamp.slice(0,10),time:row.timestamp,
  role:'fiat',asset:{kind:'cash',currency:row.currency},namespace:'bittr',nativeId:null,group:row.txid,
  receiptId:row.id,economic:[row.txid,row.fiatEUR,row.grossBTC],payload:[row.txid,row.fiatEUR,row.serviceFeeEUR,row.grossBTC,row.miningFeeBTC,row.netBTC]
 }));
 case 'generic':return genericSourceRows(d);
 default:return [];
 }
}

const sourceMatch=(provider,name)=>value(name).toLowerCase().includes(({generic:'csv',ledger:'ledger'})[provider]??provider);
const positionalAsset=p=>({kind:p.kind,symbol:p.symbol,isin:p.isin,mic:p.mic,currency:p.currency});
const compatibleAccount=(account,role,currency)=>accountTypes[role].includes(account.type)&&
 (role!=='fiat'||account.currency===currency);
function ledgerWallet(row){
 const address=row.walletIdentity,symbol=row.asset.symbol;
 if(!address)return null;
 // An account xpub or Bitcoin address identifies its network. ETH and SOL
 // addresses alone leave the chain/token scope to an existing owned wallet.
 if(symbol!=='BTC')return null;
 try{return validateWallet({enabled:true,chain:/^[xyz]pub/.test(address)?'btc-hd':'btc',address});}catch{return null;}
}
const matchesWallet=(position,address)=>position.wallet?.enabled&&normalizeWalletIdentifier(position.wallet.address,position.wallet.chain)===
 normalizeWalletIdentifier(address,position.wallet.chain);
function sameGenericEconomics(source,row){
 return source.date===row.day&&source.type===row.economic[0]&&
  [source.quantity,source.unitPrice,source.feeEUR,source.taxEUR,source.fxRate].every((number,i)=>
   String(number??'')===String(row.economic[i+1]??'')||row.economic[i+1]===null&&i>=2&&String(number)===(i===4?'1':'0'));
}

/** AP03. Detached proposals and provenance derived from typed AP02 documents. */
export function draftSharedImportIdentity(model,documents,{accounts={},catalog=[],coverage={},baseRevision=null,[fundedSpot]:confirmed}={}){
 const persisted=model.csvSourceState??{version:1,bindings:[],links:[]},declared=new Map(persisted.bindings.map(binding=>[binding.key,binding]));
 const proposed={providers:[],accounts:[],positions:[]},bindings=new Map(),decisions=new Map(),issues=[],grouped=new Map();
 const draft={providers:[...model.providers],accounts:[...model.accounts],positions:[...model.positions]};
 const byProvider=new Map(),byAccount=new Map(),byPosition=new Map(),legacy=new Map(),views=new Map(),receipts=new Set(model.purchaseEvidence?.receipts?.map(r=>r.id));
 const ledgerEvidence=new Map((model.purchaseEvidence?.bitcoinLedger??[]).map(row=>[row.id,row]));
 const positionIndex=new Map(draft.positions.map(p=>[p.id,p]));
 const boundProducts=new Map();
 // Account keys identify wallets. The historical Kraken stream also includes
 // the original asset code and subclass. Neither a ticker nor a quote ID does.
 const accountKeys=new Map(),streamPositions=new Map(),positionStreams=new Map(),proposalClasses=new Map(),historicAccounts=new Set();
 const remember=(map,key,value)=>{
  if(!map.has(key))map.set(key,new Set());
  map.get(key).add(value);
 };
 for(const b of persisted.bindings){
  if(!b.positionId)remember(accountKeys,b.accountId,b.key);
  else historicAccounts.add(b.accountId);
 }
 const addLegacy=(key,booking,positionId,source,removed)=>{
  if(!removed&&key[0]===KRAKEN_SOURCE)for(const [stream,id] of source.bindings??[]){
   const p=positionIndex.get(id);
   if(!p)continue;
   historicAccounts.add(p.accountId);
   remember(streamPositions,stream,id);
   remember(positionStreams,id,stream);
  }
  if(!removed&&key[0]===BITPANDA_SOURCE)for(const [stream,id] of source.bindings??[]){
   const p=positionIndex.get(id);
   if(p?.kind!=='crypto')continue;
   if(!boundProducts.has(p.symbol))boundProducts.set(p.symbol,new Set());
   boundProducts.get(p.symbol).add(stream);
  }
  const indexKey=JSON.stringify(key),list=legacy.get(indexKey)??[];
  list.push({booking,positionId,removed,source});legacy.set(indexKey,list);
 };
 const index=(booking,removed=false)=>{
  const s=booking?.importSource;
  if(!s)return;
  const providerGroup=['kraken-uh03-v1','bitpanda-uh03-v1'].includes(s.sourceId);
  try{addLegacy([s.sourceId,providerGroup?s.fileId:s.externalId||null],booking,booking.positionId,JSON.parse(s.sourcePayload),removed);}catch{}
  const settlement=booking.netSettlement?.account??booking.netAugmentation?.settlement?.account??booking.flatexCancellation?.account;
  if(settlement&&booking.cashPositionId)
   addLegacy([settlement.sourceId,settlement.externalId],booking,booking.cashPositionId,{sourceEvidence:{payloadDigest:settlement.payloadDigest}},removed);
 };
 for(const booking of model.bookings)index(booking);
 for(const entry of model.journalEntries)for(const evidence of entry.krakenWithdrawal?.originals??entry.bitpandaWithdrawal?.originals??
   (entry.managementAudit?.action==='remove'?entry.managementAudit.originals:[]))index(evidence.booking,true);
 const krakenDocuments=documents.filter(file=>!file.failed&&file.kind==='kraken').map(file=>file.document);
 const krakenGroups=krakenDocuments.length&&krakenDocuments.reduce((n,d)=>n+d.rows.length,0)<=5000?
  new Map(prepareKrakenSourcePlan(krakenDocuments).groups.map(g=>[g.id,g])):new Map();
 const observations=[];
 const ambiguousProducts=ambiguousBitpandaSymbols(documents);
 for(const [fileIndex,file] of documents.entries()){
  if(file.failed)continue;
  const providerKey=file.kind==='flatex-beta'?'flatex':file.kind,rows=importSourceRows(file);
  for(const row of rows)row.asset.provider=providerKey;
  const view=digest(['csv-view',1,providerKey,rows.map(row=>digest([
   row.role,row.reference??null,row.namespace,row.day,row.time??null,row.nativeId,row.asset,row.payload
  ])).sort()]);
  if(rows.some(row=>!row.nativeId)&&!views.has(view))views.set(view,{key:view,fileIndex});
  for(const row of rows){
   const at={fileIndex,line:row.line};
   if(row.invalid||row.time===null||!knownDate(row.day)){issues.push({...at,status:'source-open'});continue;}
   const {role,asset}=row,currency=upper(asset.currency);
   if(row.productStream){
    const bound=boundProducts.get(asset.symbol);
    if(!bound?.has(row.productStream)&&(bound||ambiguousProducts.has(asset.symbol))){
     issues.push({...at,status:'position-open'});continue;
    }
   }
   const wallet=role==='watch'?ledgerWallet(row):null;
   let assetKey=csvAssetIdentity(asset,catalog);
   if(!assetKey&&asset.kind!=='cash'&&(asset.symbol||asset.wkn)&&!asset.isin&&!asset.mic&&
      !catalog.some(entry=>asset.wkn&&upper(entry.wkn)===upper(asset.wkn)))
    assetKey=['provisional',providerKey,row.reference??null,asset.symbol||asset.wkn];
   if(!assetKey){issues.push({...at,status:'asset-open'});continue;}
   const findPosition=id=>positionIndex.get(id);
   const sourceParts=['csv-account',1,providerKey,role,row.reference??null,row.stream??null,role==='fiat'?currency:null];
   const defaultKey=digest(sourceParts);
   const oldBindings=legacy.get(JSON.stringify(row.legacyKey??['generic-csv',row.nativeId]))??[];
   const legacyPositions=[...new Set(oldBindings.map(entry=>entry.source.bindings?.find(pair=>pair[0]===row.legacyStream)?.[1]??
    (row.legacyStream?null:entry.positionId)).filter(id=>findPosition(id)))];
   const kraken=providerKey==='kraken';
   // Internal FEE belongs to the trade evidence, never to a deposit or reward.
   if(kraken&&row.krakenSubclass==='internal'&&asset.symbol==='FEE'&&row.economic[0]!=='trade'){
    issues.push({...at,status:'source-open'});continue;
   }
   const history=kraken&&streamPositions.get(row.legacyStream);
   if(history?.size>1){issues.push({...at,status:'position-open'});continue;}
   const nativePositionId=history?[...history][0]:confirmed?.[row.legacyStream]??(
    row.nativeId&&legacyPositions.length===1?legacyPositions[0]:legacyPositions.find(id=>providerKey==='generic'&&upper(id)===asset.symbol));
   const legacyAccount=findPosition(nativePositionId)?.accountId;
   const sourceKey=legacyAccount&&providerKey==='kraken'&&!declared.has(defaultKey)?digest([...sourceParts,legacyAccount]):defaultKey;
   const acceptsWallet=id=>{
    if(!kraken)return true;
    const keys=accountKeys.get(id);
    return (!legacyAccount||legacyAccount===id)&&(keys?keys.size===1&&keys.has(sourceKey):
     !historicAccounts.has(id)||legacyAccount===id);
   };
   let account=byAccount.get(sourceKey);
   if(account&&!acceptsWallet(account.id)){issues.push({...at,status:'position-open'});continue;}
   if(!account){
    const bound=declared.get(sourceKey),preferred=bound?.accountId??(accounts[sourceKey]||findPosition(nativePositionId)?.accountId);
    const matchingProviders=draft.providers.filter(p=>sourceMatch(providerKey,p.name));
    const walletAccounts=role==='watch'?new Set(draft.positions.filter(p=>matchesWallet(p,row.walletIdentity)).map(p=>p.accountId)):null;
    const all=draft.accounts.filter(a=>acceptsWallet(a.id)&&compatibleAccount(a,role,currency)&&(walletAccounts?.has(a.id)||
     role!=='watch'&&(providerKey==='generic'||matchingProviders.some(p=>p.id===a.providerId))));
    // Do not create a second indistinguishable asset next to a manual holding.
    const candidates=all.filter(a=>(!kraken||preferred||!model.positions.some(p=>
     p.accountId===a.id&&p.kind===asset.kind&&(p.kind==='cash'?p.currency===currency:p.symbol===asset.symbol)))&&
     !proposed.accounts.includes(a)&&(![...byAccount].some(([key,selected])=>selected.id===a.id&&key!==sourceKey)||a.id===preferred));
    account=preferred?draft.accounts.find(a=>a.id===preferred&&acceptsWallet(a.id)&&(bound||all.includes(a)||findPosition(nativePositionId)?.accountId===a.id)):candidates.length===1?candidates[0]:null;
    if(!account&&(preferred||candidates.length>1||matchingProviders.length>1||role==='watch'&&!wallet)){
     const decision=decisions.get(sourceKey)??{key:sourceKey,provider:providerKey,role,currency,
      accounts:candidates.map(({id,name,providerId})=>({id,name,providerId})),rows:[]};
     decision.rows.push(at);decisions.set(sourceKey,decision);
     continue;
    }
    if(!account){
     if(kraken&&draft.accounts.some(a=>a.id==='csv-a-'+sourceKey)){issues.push({...at,status:'position-open'});continue;}
     let provider=byProvider.get(providerKey)??matchingProviders[0];
     if(!provider){
      provider=createProvider({id:'csv-p-'+digest(providerKey),name:providers[providerKey],type:role==='depot'?'broker':role==='watch'?'wallet':'other'});
      byProvider.set(providerKey,provider);draft.providers.push(provider);proposed.providers.push(provider);
     }
     account=createAccount({id:'csv-a-'+sourceKey,providerId:provider.id,type:accountTypes[role][0],name:accountTitles[role]+(currency&&role==='fiat'?' '+currency:''),currency:role==='fiat'?currency:'EUR'},draft);
     draft.accounts.push(account);proposed.accounts.push(account);
    }
    byAccount.set(sourceKey,account);if(!bound)bindings.set(sourceKey,{key:sourceKey,accountId:account.id,positionId:null});
   }
   if(providerKey==='generic'&&row.nativeId&&importWasDeleted(model,{sourceId:'generic-csv',externalId:row.nativeId})){
    issues.push({...at,status:'removed'});continue;
   }
   const positionKey=digest(['csv-position',1,sourceKey,account.id,assetKey]);
   let position=byPosition.get(positionKey);
   const existingBinding=declared.get(positionKey);
   if(kraken){
    const id=position?.id??existingBinding?.positionId??nativePositionId;
    const streams=id&&positionStreams.get(id);
    if((!id&&findPosition('csv-pos-'+positionKey))||
       (proposalClasses.has(positionKey)&&proposalClasses.get(positionKey)!==row.krakenSubclass)||
       (id&&findPosition(id)?.accountId!==account.id)||(nativePositionId&&nativePositionId!==id)||
       (streams&&(streams.size!==1||!streams.has(row.legacyStream)))){
     issues.push({...at,status:'position-open'});continue;
    }
   }
   if(!position){
    // Product IDs and CSV chain keys are source metadata, not coin names or registry networks.
    const coin=asset.kind==='crypto'&&(providerKey==='kraken'||wallet||
     providerKey==='bitpanda'&&row.assetClass==='Cryptocurrency')
     ?registryCoin({symbol:asset.symbol,name:asset.name}):null;
    const candidates=draft.positions.filter(p=>p.accountId===account.id&&
     (p.id===existingBinding?.positionId||p.id===nativePositionId||
      digest(csvAssetIdentity(positionalAsset(p),catalog))===digest(assetKey)||
      row.walletIdentity&&matchesWallet(p,row.walletIdentity)&&p.symbol===asset.symbol||
      providerKey==='kraken'&&role!=='watch'&&p.kind==='crypto'&&coin?.csvChain&&coin.id===p.coinId));
    if(candidates.length>1){issues.push({...at,status:'position-open'});continue;}
    // Price matches count for ambiguity, but cannot authorize a Kraken binding.
    position=kraken?candidates.find(p=>p.id===existingBinding?.positionId||p.id===nativePositionId):candidates[0];
    if(!position){
     if(role==='watch'&&!wallet){issues.push({...at,status:'position-open'});continue;}
     const name=asset.product?asset.symbol+' · '+asset.product:asset.name||asset.symbol||asset.isin||asset.wkn||asset.currency;
     const identity={id:'csv-pos-'+positionKey,providerId:account.providerId,accountId:account.id,name};
     // Generic CSV uses the original position symbol for matching subsequent rows.
     if(providerKey!=='generic'&&asset.kind==='cash'&&currency==='EUR'){
      position=createImportedEURCash(identity,draft);
     }else position=createPosition({...identity,
      kind:assetKey[0]==='isin'&&asset.kind==='other'?'stock':asset.kind,isin:assetKey[0]==='isin'?assetKey[1]:undefined,
      price:asset.kind==='cash'&&asset.currency==='EUR'?1:undefined,
      symbol:asset.symbol,mic:asset.mic,currency:asset.currency||'EUR',
      coinId:coin?.id,wallet,managementSource:'transactions'},draft);
     draft.positions.push(position);proposed.positions.push(position);positionIndex.set(position.id,position);
    }
    if(kraken)proposalClasses.set(positionKey,row.krakenSubclass);
    byPosition.set(positionKey,position);
    if(!existingBinding)bindings.set(positionKey,{key:positionKey,accountId:account.id,positionId:position.id});
   }
   const scope=digest(['csv-scope',1,providerKey,row.reference??(['kraken','bitpanda'].includes(providerKey)?account.providerId:account.id),
    ['kraken','bitpanda'].includes(providerKey)?row.namespace:sourceKey]);
   const payload=[row.day,row.time??null,assetKey,row.payload],payloadText=JSON.stringify(payload);
   const group=krakenGroups.get(row.legacyKey?.[1]);
   const tried=oldBindings.find(e=>row.legacyStream?
    e.source.bindings?.some(pair=>pair[0]===row.legacyStream&&pair[1]===position.id):
    e.positionId===position.id);
   let legacyMatch;
   if(tried&&row.nativeId){
    const e=tried.source;
    const priorPayload=providerKey==='flatex'?e.sourceEvidence?.payloadDigest:providerKey==='bitpanda'?e.source:null;
    let matches=priorPayload?priorPayload===row.legacyPayload:false;
    if(group&&row.legacyStream){
     const bindings=new Map(e.bindings??[]),legs=group.rows.map(r=>[r.identity,bindings.get(r.streamId)]).sort((a,b)=>a[0].localeCompare(b[0]));
     const bridge=e.bitcoinBridge??e.ethereumBridge??e.solanaBridge;
     matches=[false,true].some(external=>digest([group.payloadDigest,legs,external,...(bridge?[bridge]:[])])===e.payload);
    }
    if(providerKey==='generic')matches=sameGenericEconomics(e,row);
    if(file.kind==='flatex-beta')matches=e.date===row.day&&e.type===row.economic[0]&&e.quantity===row.economic[1]&&e.unitPrice===row.economic[2];
    legacyMatch={bookingId:tried.booking.id,payload:matches?payloadText:null,payloadDigest:matches?sourceDigest(payloadText):null,
     removed:tried.removed,manual:!tried.removed&&!sourceUnmodified(model,tried.booking)};
   }
   if(row.receiptId&&receipts.has(row.receiptId)||row.observationId&&ledgerEvidence.get(row.observationId)?.ownerDigest===sourceDigest(row.walletIdentity)){
    issues.push({...at,status:'duplicate'});continue;
   }
   if(providerKey==='generic'&&!row.nativeId&&!persisted.links.some(link=>link.positionId===position.id)&&
    (oldBindings.some(entry=>entry.positionId===position.id&&sameGenericEconomics(entry.source,row))||
     model.bookings.some(booking=>!booking.importSource&&booking.importFingerprint&&booking.positionId===position.id&&booking.date===row.day))){
    issues.push({...at,status:'overlap-open'});continue;
   }
   const proof=coverage[view];
   const complete=proof?.complete===true&&knownDate(proof.from)&&knownDate(proof.to)&&proof.from<=proof.to;
   observations.push({...at,scope,view,coverage:complete?proof:null,namespace:row.namespace,nativeId:row.nativeId,day:row.day,
    accountId:account.id,positionId:position.id,payload,economic:[row.day,row.time??null,assetKey,row.economic],
    group:row.group?digest(['csv-group',1,['ledger','bittr'].includes(providerKey)?'btc':providerKey,
     ['ledger','bittr'].includes(providerKey)?null:account.providerId,row.group]):null,legacy:legacyMatch});
  }
 }
 const bookings=new Map(model.bookings.map(booking=>[booking.id,booking]));
 const prior=persisted.links.map(link=>{
  if(!link.bookingId||link.removed||link.manual)return link;
  const booking=bookings.get(link.bookingId);
  if(!booking)return {...link,removed:true};
  return booking.importSource&&!sourceUnmodified(model,booking)?{...link,manual:true}:link;
 });
 const identity=planCSVSourceIdentities(observations,prior);
 const manualOpenings=journalOpeningIndex(model);
 const economicGroups=new Map();
 if(manualOpenings.size){
  const observationsByLine=new Map(observations.map(row=>[JSON.stringify([row.fileIndex,row.line]),row]));
  for(const row of identity.rows){
   const observation=observationsByLine.get(JSON.stringify([row.fileIndex,row.line]));
   const key=row.group??JSON.stringify([row.fileIndex,row.line]);
   if(!economicGroups.has(key))economicGroups.set(key,[]);
   economicGroups.get(key).push({row,observation});
  }
  for(const group of economicGroups.values()){
   const complete=group.every(({row,observation})=>observation&&row.positionId&&
    (group.length>1||!['buy','sell'].includes(observation.economic[3]?.[0])));
   const times=new Set(group.map(({observation})=>observation?.economic?.[1]??null));
   const status=openingOverlap(model,group[0].observation?.day,group.map(({row})=>row.positionId),
    {complete,openings:manualOpenings,time:times.size===1?[...times][0]:null});
   if(status!=='new')for(const {row} of group)if(row.status==='new')row.status=status;
  }
  const eligibleKeys=new Set(identity.rows.filter(row=>row.status==='new').map(row=>row.key));
  identity.links=identity.links.filter(link=>eligibleKeys.has(link.key));
 }
 const eligiblePositions=new Set(identity.links.map(link=>link.positionId));
 const eligibleAccounts=new Set(identity.links.map(link=>link.accountId));
 const eligibleProviders=new Set(draft.accounts.filter(a=>eligibleAccounts.has(a.id)).map(a=>a.providerId));
 proposed.positions=proposed.positions.filter(p=>eligiblePositions.has(p.id));
 proposed.accounts=proposed.accounts.filter(a=>eligibleAccounts.has(a.id));
 proposed.providers=proposed.providers.filter(p=>eligibleProviders.has(p.id));
 for(const row of identity.rows)if(row.group&&row.key&&['new','duplicate','manual'].includes(row.status)){
  if(!grouped.has(row.group))grouped.set(row.group,new Set());
  grouped.get(row.group).add(row.key);
 }
 const newBindings=[...bindings.values()].filter(b=>eligibleAccounts.has(b.accountId)&&(!b.positionId||eligiblePositions.has(b.positionId)));
 return {baseRevision,proposed,rows:[...identity.rows,...issues],decisions:[...decisions.values()],
  views:[...views.values()],groups:[...grouped].map(([id,keys])=>({id,keys:[...keys].sort()})),
  sourceState:{...persisted,version:1,bindings:[...persisted.bindings,...newBindings],links:[...persisted.links,...identity.links]}};
}
/** Re-run every provider against the preceding draft. Individual reviews never save. */
// A Flatex settlement is one economic event even when its journal contains
// several execution records and a separate cash record.
export function projectFlatexGroupedEvents(model,selectedIds,depotOrders=[]){
 const selected=new Set(selectedIds),groups=new Map(),events=[];
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const evidenceKey=source=>digest([source.sourceId,source.externalId]);
 const tradeId=keys=>digest(['flatex-trade',1,[...keys].sort()]);
 const unresolved=new Map(depotOrders.map(order=>[evidenceKey(order.source),order]));
 const euroFX=(day,source)=>({eurPerUnit:'1',day,source});
 function legsFor(booking,fx,isin){
  return journals.get(booking.journalEntryId).postings.filter(posting=>posting.positionId).map(posting=>{
   const position=positions.get(posting.positionId),isCash=position.kind==='cash';
   return {
    role:isCash?'cash':'asset',account:position.accountId,
    asset:'asset:'+encodeURIComponent(assetKey(!isCash&&isin?{...position,isin}:position)),
    deltaUnits:isCash?'0':posting.quantityDeltaExact,
    amount:isCash?posting.quantityDeltaExact:posting.amountBookEURExact,
    currency:'EUR',fx,eur:posting.amountBookEURExact,
   };
  });
 }
 for(const booking of model.bookings){
  const settlement=booking.netSettlement;
  if(settlement&&selected.has(settlement.id)){
   if(!groups.has(settlement.id))groups.set(settlement.id,{settlement,members:[]});
   groups.get(settlement.id).members.push(booking);
  }
  const source=booking.importSource;
  const evidence=source&&evidenceKey(source),order=unresolved.get(evidence);
  if(!settlement&&order){
   const {date,type,amountExactEUR}=booking;
   const fx=euroFX(date,source.sourceId);
   events.push({
    v:1,eventId:tradeId([evidence]),kind:'Trade',subtype:type,scope:source.sourceId,
    day:date,time:null,valueDay:order.valueDay,base:'EUR',currency:'EUR',fx,
    legs:legsFor(booking,fx),evidence:[evidence],
    terms:{unitPrice:order.unitPrice,gross:amountExactEUR,net:null,flow:'unknown',feeMode:'unknown'},
   });
  }
  if(booking.netFundingMember==='funding'&&selected.has(booking.netFunding.settlement.id)){
   const proof=booking.netFunding,fx=euroFX(proof.date,proof.funding.sourceId);
   events.push({
    v:1,eventId:proof.id,kind:'CashTransfer',subtype:'deposit',scope:proof.funding.sourceId,
    day:proof.date,time:null,valueDay:proof.valueDate,base:'EUR',currency:'EUR',fx,
    legs:legsFor(booking,fx),evidence:[evidenceKey(proof.funding)],
    terms:{net:proof.cashExact,flow:'external'},
   });
  }
 }
 const trades=[...groups.values()].map(({settlement,members})=>{
  const {type,date,valueDate,unitPriceExact,grossExact,cashExact,account,depot,executions}=settlement;
  const fx=euroFX(date,account.sourceId);
  const legs=members.flatMap(booking=>legsFor(booking,fx,settlement.isin));
  legs.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const depotKeys=(executions??[depot]).map(evidenceKey);
  return {
   v:1,eventId:tradeId(depotKeys),kind:'Trade',subtype:type,scope:depot.sourceId,day:date,time:null,valueDay:valueDate,
   base:'EUR',currency:'EUR',fx,legs,evidence:[...depotKeys,evidenceKey(account)].sort(),
   terms:{unitPrice:unitPriceExact??null,gross:grossExact,net:cashExact,flow:'internal',feeMode:'unknown'},
  };
 });
 return [...events,...trades].sort((a,b)=>a.day.localeCompare(b.day)||a.eventId.localeCompare(b.eventId));
}

function projectFlatexCancellationEvents(model,cancellations){
 return cancellations.map(({bookingId,settlementId,valueDay})=>{
  const booking=model.bookings.find(entry=>entry.id===bookingId),proof=booking.flatexCancellation;
  const [original]=projectFlatexGroupedEvents(model,[settlementId]);
  const evidence=[proof.depot,proof.account].map(source=>digest([source.sourceId,source.externalId])).sort();
  const scope=proof.depot.sourceId,day=booking.date,fx={eurPerUnit:'1',day,source:scope};
  const legs=original.legs.map(leg=>({...leg,deltaUnits:exact(-units(leg.deltaUnits)),
   amount:exact(-units(leg.amount)),eur:exact(-units(leg.eur)),fx}));
  return {v:1,eventId:digest(['flatex-cancellation',1,evidence]),kind:'CorporateAction',subtype:'cancellation',
   scope,day,time:null,valueDay,base:'EUR',currency:'EUR',fx,legs,evidence,
   terms:{reverses:original.eventId,flow:'internal'}};
 });
}

function projectFlatexCashEvents(model,cashRows){
 const bySource=new Map(cashRows.map(row=>[digest([row.sourceId,row.externalId]),row]));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const events=[];
 for(const booking of model.bookings){
  const origin=booking.importSource;
  if(!origin)continue;
  const key=digest([origin.sourceId,origin.externalId]);
  const document=bySource.get(key);
  if(!document)continue;
  const position=positions.get(booking.positionId),day=booking.date;
  const fx={eurPerUnit:'1',day,source:origin.sourceId};
  const cash=journals.get(booking.journalEntryId).postings.find(posting=>posting.role==='cash');
  const kind=['tax','fee'].includes(booking.type)?'FeeTax':'Distribution';
  events.push({
   v:1,eventId:key,kind,subtype:booking.type,scope:origin.sourceId,day,time:null,valueDay:document.valueDay,
   base:'EUR',currency:'EUR',fx,
   legs:[{role:'cash',account:position.accountId,asset:'asset:'+encodeURIComponent(assetKey(position)),
    deltaUnits:'0',amount:cash.quantityDeltaExact,currency:'EUR',fx,eur:cash.amountBookEURExact}],
   evidence:[key],terms:{net:cash.quantityDeltaExact},
  });
 }
 return events;
}

function projectBitcoinPurchases(model,groups){
 const bookings=new Map(model.bookings.map(booking=>[booking.id,booking]));
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const events=[];
 for(const group of groups){
  const booking=bookings.get(group.id);
  if(!booking||!['new','existing'].includes(group.status))continue;
  const position=positions.get(booking.positionId),day=booking.date;
  const fx={eurPerUnit:'1',day,source:'bittr'};
  events.push({
   v:1,eventId:group.id,kind:'Trade',subtype:'buy',scope:position.accountId,day,time:null,valueDay:null,
   base:'EUR',currency:'EUR',fx,
   legs:[{role:'asset',account:position.accountId,asset:'asset:'+encodeURIComponent(assetKey(position)),
    deltaUnits:null,amount:booking.amountExactEUR,currency:'EUR',fx,eur:booking.amountExactEUR}],
   evidence:[...new Set([...group.facts.receipts,...group.facts.events.map(event=>event.id)])].sort(),
   // The accepted wallet evidence already contains the delivered quantity.
   terms:{gross:booking.amountExactEUR,net:exact(-units(group.fiatEUR)),flow:'external'},
  });
 }
 return events;
}

const eventKinds={
 buy:'Trade',sell:'Trade',swap:'CryptoSwap',transfer:'InternalTransfer',
 reward:'Distribution',interest:'Distribution',dividend:'Distribution',
 deposit:'CashTransfer',withdraw:'CashTransfer',deliver_in:'CashTransfer',deliver_out:'CashTransfer',
 fee:'FeeTax',tax:'FeeTax',
};

// Provider planners establish completeness, matching legs and balances. This
// projection only translates their accepted postings to a common shape.
function projectProviderEvents(model,source,plan){
 const positions=new Map(model.positions.map(position=>[position.id,position]));
 const journals=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const originalGroups=new Map(plan.source.groups.map(group=>[group.id,group]));
 const bookingsByGroup=new Map();
 for(const booking of model.bookings){
  const origin=booking.importSource;
  if(origin?.sourceId!==source)continue;
  const members=bookingsByGroup.get(origin.fileId)??[];
  members.push(booking);
  bookingsByGroup.set(origin.fileId,members);
 }
 const events=[];
 for(const group of plan.groups){
  const members=bookingsByGroup.get(group.id);
  if(!members||!['ready','existing'].includes(group.status))continue;
  const principal=members.find(booking=>booking.type!=='fee')??members[0];
  const kind=eventKinds[principal.type];
  if(!kind)continue;
  const original=originalGroups.get(group.id);
  const proof=JSON.parse(principal.importSource.sourcePayload);
  const day=principal.date,terms={};
  if(kind==='Trade'){
   terms.unitPrice=proof.action.unitPrice;
   terms.gross=proof.action.tradeAmountUSDExact??proof.action.tradeAmountEURExact;
   terms.feeMode=proof.feeMode??'additional';
  }
  if(['Trade','CryptoSwap','InternalTransfer'].includes(kind))terms.flow='internal';
  else if(kind==='CashTransfer')terms.flow=proof.external?'external':'unknown';
  const legs=[];
  for(const booking of members){
   const journal=journals.get(booking.journalEntryId);
   for(const posting of journal.postings){
    const position=positions.get(posting.positionId);
    if(!position)continue;
    const isCash=position.kind==='cash';
    const role=posting.role==='asset-fee'||original.fill&&booking.type==='fee'?'fee':
     posting.role.startsWith('transfer-')?'transfer':isCash?'cash':'asset';
    const unpriced=posting.role==='asset-fee'||posting.role.startsWith('nonmonetary')||
     posting.amountBookEURExact===FX_UNKNOWN||journal.type==='transfer'&&!isCash&&booking.amountExactEUR==null;
    const eur=unpriced?null:posting.amountBookEURExact;
    const currency=isCash?position.currency:eur===null?null:'EUR';
    const fx=currency==='EUR'?{eurPerUnit:'1',day,source}:currency==='USD'&&original.fill?.fx?{eurPerUnit:original.fill.fx,day,source:original.fill.fxReference}:null;
    legs.push({
     role,account:position.accountId,asset:'asset:'+encodeURIComponent(assetKey(position)),
     deltaUnits:isCash?'0':posting.quantityDeltaExact,
     amount:isCash?posting.quantityDeltaExact:eur,currency,fx,eur,
    });
   }
  }
  if(kind==='Trade')terms.net=legs.find(leg=>leg.role==='cash')?.amount??null;
  const currencies=new Set(legs.map(leg=>leg.currency).filter(Boolean));
  const currency=currencies.size===1?[...currencies][0]:null;
  events.push({
   v:1,eventId:group.id,kind,subtype:principal.type,
   scope:digest([source,[...new Set(legs.map(leg=>leg.account))].sort()]),
   day,time:original.fill?timestamp(original.fill.time.replace(' ','T')+'Z'):original.values?.Timestamp?timestamp(original.values.Timestamp):null,valueDay:null,
   base:'EUR',currency,fx:currency==='EUR'?{eurPerUnit:'1',day,source}:null,legs,
   evidence:original.rows?original.rows.map(row=>row.identity).sort():[group.id],terms,
  });
 }
 return events;
}

// This only identifies the bounded input. The provider plan still has to
// prove the reference, assignments, chronology and both exact balance trails.
function zeroFeeKrakenBuy(files,inputs){
 if(files.length>6||files.length!==inputs.length||files.some(f=>f.kind!=='kraken')||
    inputs.some(d=>d.kind!=='kraken-ledger-preview'))return false;
 const rows=inputs.flatMap(d=>d.rows);
 if(new Set(rows.map(r=>r.values.txid)).size!==2||rows.some(({values:v,numbers:n,transferHash})=>
    v.type!=='trade'||!['spot','spot / main'].includes(v.wallet)||transferHash||
    n.fee!=='0'||n.feeusd!=='0'||v.feecurrency!==v.asset))return false;
 const cash=rows.find(r=>r.values.subclass==='fiat'),asset=rows.find(r=>r.values.subclass==='crypto');
 return cash?.values.asset==='EUR'&&asset!=null&&cash.values.wallet===asset.values.wallet&&
  cash.numbers.amount!=null&&units(cash.numbers.amount)<0n&&asset.numbers.amount===asset.numbers.balance;
}

function checkedKrakenBuy(model,plan){
 const {source,groups,ready}=plan,[group]=source.groups;
 if(ready!==1||source.groups.length!==1||source.sourceGroups.length!==1||group.kind!=='exchange'||
    group.members.length!==2||group.rows.length!==2||groups[0].actions.length!==1||groups[0].actions[0].type!=='buy')return;
 const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
 if(group.rows.some(r=>!r.identity||!validId(r.values.txid)||!validId(r.values.refid))||
    group.rows[0].identity===group.rows[1].identity)
  throw Error('Kraken: Zwei eindeutige Ledger-IDs und eine gemeinsame Referenz erforderlich.');
 const [action]=groups[0].actions;
 const asset=model.positions.find(p=>p.id===action.positionId),cash=model.positions.find(p=>p.id===action.cashPositionId);
 if(asset.accountId===cash.accountId||asset.representedByPositionId||cash.representedByPositionId)
  throw Error('Kraken: Kauf benötigt zwei eindeutig zugeordnete Konten.');
 if([asset.costBasisExact,asset.costBasisEUR,asset.realizedPnLExact,asset.realizedPnLEUR].some(v=>v!=null))
  throw Error('Vorhandene bestätigte Kostenbasis oder realisierte Ergebnisse zuerst fachlich abgleichen.');
 return plan.simulated.bookings.find(b=>b.importSource?.sourceId===KRAKEN_SOURCE&&b.importSource.fileId===group.id);
}

// Keep the exact journal draft through shared consent. The explicit review
// and the journal must independently agree on the complete bound source.
function reviewedKrakenBuy(model,sources,approval,plan){
 if(approval.externalReferences?.length)return;
 const checked=checkedKrakenBuy(model,plan);
 if(!checked)return;
 if(approval.nativeAccounting||approval.baseline!==undefined&&approval.baseline!==plan.baseline)
  throw Error('Aktuellen Kraken-Prüfplan erneut bestätigen.');
 const documents=sources.files.map((file,i)=>({...file,document:sources.kraken[i]}));
 const journal=planBookingFileSelection(model,documents,{}),{draft}=journal;
 const booking=draft.bookings.find(b=>b.id===checked.id);
 const entry=draft.journalEntries.find(j=>j.id===booking?.journalEntryId);
 const links=draft.csvSourceState?.links.filter(link=>link.bookingId===checked.id);
 if(journal.count!==1||journal.findings.length||journal.decisions.length||journal.transferProposals.length||journal.linkedTransfers||
    booking?.importSource?.sourcePayload!==checked.importSource.sourcePayload||entry?.evidenceIds?.length!==2||
    links?.length!==1||links[0].positionId!==checked.positionId)
  throw Error(journal.findings[0]?.reason||'Kraken: Kontozuordnung oder Kaufbelege stimmen nicht mit der Journalprüfung überein.');
 return draft;
}

export function previewSharedImport(model,sources,choices,{at=new Date().toISOString()}={}){
 if(!canReviewSharedImport(sources.files))throw Error('Diese Auswahl steht zur Formatanalyse bereit. Der bestehende Buchungsabgleich benötigt unterstützte Originalformate innerhalb seines Prüfumfangs.');
 const baseline=JSON.stringify(model),sourceKey=sharedSourceKey(sources),choiceKey=digest(choices),reports=[];
 const documents=fundedSpotInputs(sources);
 if(documents)return prepareFundedSpot(model,documents,{choices,sourceKey,choiceKey,at});
 const events=[],buyInput=zeroFeeKrakenBuy(sources.files,sources.kraken);
 let draft=structuredClone(model);
 const bitcoin=sources.files.some(f=>['bittr','ledger'].includes(f.kind));
 if(bitcoin){
  const c=choices.bitcoin;if(!c?.confirmed)throw Error('Bittr / Ledger: Wallet, Finanzierung und offene Bereiche prüfen.');
  const p=previewUnifiedBitcoin(draft,sources.bitcoin,c.positionId);
  draft=confirmUnifiedBitcoin(draft,sources.bitcoin,c.positionId,{...c,baseline:p.baseline,at});
  events.push(...projectBitcoinPurchases(draft,p.groups));
  reports.push({provider:'Bittr / Ledger Live',ready:p.newCount,duplicates:p.groups.filter(g=>g.status==='existing').length,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.netBTC+' BTC · '+g.fiatEUR+' EUR · Netzwerkabzug '+g.receipts.map(r=>r.miningFeeBTC).join(' + ')+' BTC bereits enthalten'})),note:p.unknownIncoming+' weitere Eingänge mit unbekannten Kosten. BTC-Bestand unverändert. Fehlende Wallets und Staking bleiben unbekannt.'});
 }
 if(sources.kraken.length){
  const c=choices.kraken;if(!c?.confirmed||c.operation==='withdraw')throw Error('Kraken: Importauswahl ausdrücklich prüfen.');
  const p=previewKrakenImport(draft,sources.kraken,c.assignments,c);
  if(p.issues.length)throw Error('Kraken: '+p.issues.map(i=>i.message).join(' '));
  const reviewed=buyInput?reviewedKrakenBuy(draft,sources,c,p):null;
  draft=reviewed??confirmKrakenImport(draft,sources.kraken,c.assignments,{...c,baseline:p.baseline});
  events.push(...projectProviderEvents(draft,KRAKEN_SOURCE,p));
  reports.push({provider:'Kraken',ready:p.ready,duplicates:p.duplicates,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.message||g.actions?.map(a=>a.type+' · '+(a.quantityExact??a.quantity??'')+' · '+(a.notes||'')).join('; ')||'Bereits vorhanden'})),note:'Interne Transfers brauchen passende Gegenbelege. Gebühren und Hauptbetrag bleiben getrennt; keine automatische externe Finanzierung.'});
 }
 if(sources.bitpanda.length){
  const c=choices.bitpanda;if(!c?.confirmed||c.operation==='withdraw')throw Error('Bitpanda: Importauswahl ausdrücklich prüfen.');
  const p=previewBitpandaImport(draft,sources.bitpanda,c.assignments,c);
  if(p.issues.length)throw Error('Bitpanda: '+p.issues.map(i=>i.message).join(' '));
  draft=confirmBitpandaImport(draft,sources.bitpanda,c.assignments,{...c,baseline:p.baseline});
  events.push(...projectProviderEvents(draft,BITPANDA_SOURCE,p));
  reports.push({provider:'Bitpanda',ready:p.ready,duplicates:p.duplicates,excluded:p.excluded,details:p.groups.map(g=>({id:g.id,status:g.status,text:g.message||g.actions?.map(a=>a.type+' · '+(a.quantityExact??a.quantity??'')+' · '+(a.notes||'')).join('; ')||'Bereits vorhanden'})),note:'Endbestände und Gebührenmodus geprüft. Ungeklärte Transfers und Staking bleiben offen.'});
 }
 if(sources.flatex.length){
  const c=choices.flatex;if(!c?.confirmed||!['append','backfill','cash','split','isin-change','cancellation','net','net-backfill','net-augment','net-reconcile','net-funding'].includes(c.options?.mode))throw Error('Flatex: Zuordnung und Importmodus prüfen.');
  const supplied=sources.flatex.map(f=>f.document);
  const documents=c.options.mode==='net-augment'?withRetainedFlatexDepot(draft,supplied):supplied;
  const inspection=(c.options.mode==='net-funding'?inspectFlatexFundingGroups:inspectFlatexNetPairs)(documents),funded=c.options.mode==='net-funding'?inspection.fundingGroups.filter(f=>c.options.selectedIds?.includes(f.settlement.id)).length:0,excluded=c.options.mode.startsWith('net')?Math.max(0,inspection.reviewCount-funded)+inspection.pairs.filter(p=>!c.options.selectedIds?.includes(p.id)).length:0;
  if(excluded&&!c.partialConfirmed)throw Error('Flatex: ungeklärte und nicht ausgewählte Restgruppen ausdrücklich offen lassen.');
  const p=prepareNativeFlatexPreview(draft,documents,c.assignments,c.options);
  if(!p.eligible)throw Error('Flatex: '+p.reason);
  if(p.preview.ready||p.preview.evidenceUpdates)importCSV(draft,p.preview);
  const depotOrders=[];
  if(p.prepared?.sourceTrades?.length){
   const locator=(sourceIndex,line)=>JSON.stringify([sourceIndex,line]);
   const sourcesByRow=new Map(p.prepared.identities.rows.map(row=>[locator(row.sourceIndex,row.line),row]));
   const datesByRow=new Map(sources.flatex.flatMap(({document},sourceIndex)=>document.rows.map(row=>
    [locator(sourceIndex,row.line),row.dates.valueDate])));
   for(const {sourceIndex,line,unitPrice} of p.prepared.sourceTrades){
    const key=locator(sourceIndex,line);
    depotOrders.push({source:sourcesByRow.get(key),unitPrice,valueDay:datesByRow.get(key)});
   }
  }
  if(p.prepared?.corporateActions){
   const positions=new Map(draft.positions.map(position=>[position.id,position]));
   const bookings=new Map(draft.bookings.map(booking=>[booking.id,booking]));
   for(const action of p.prepared.corporateActions){
    const booking=bookings.get(action.bookingId),position=positions.get(booking.positionId);
    const scope=booking.importSource.sourceId,asset='asset:'+encodeURIComponent(assetKey(position));
    const eventId=digest(['flatex-corporate-action',1,action.key]);
    events.push({
     v:1,eventId,kind:'CorporateAction',subtype:booking.type,scope,day:booking.date,time:null,valueDay:action.valueDay,
     base:'EUR',currency:null,fx:null,
     legs:[{role:'asset',account:position.accountId,asset,deltaUnits:action.delta,amount:null,currency:null,fx:null,eur:null}],
     evidence:[eventId],terms:action.terms,
    });
   }
  }else if(p.prepared?.cashRows)events.push(...projectFlatexCashEvents(draft,p.prepared.cashRows));
  else if(p.prepared?.cancellations)events.push(...projectFlatexCancellationEvents(draft,p.prepared.cancellations));
  else events.push(...projectFlatexGroupedEvents(draft,c.options.selectedIds??[],depotOrders));
  reports.push({provider:'Flatex AT',ready:p.preview.ready,duplicates:p.preview.duplicates,excluded,details:p.preview.rows.map(r=>({id:String(r.line),status:r.status,text:r.message|| (r.row?.netFunding?(r.row.netFundingMember==='funding'?'Externer Kapitalzufluss +'+r.row.netFunding.cashExact+' EUR · Buchtag '+r.row.netFunding.date+' · Valuta '+r.row.netFunding.valueDate+' · Girokonto außerhalb · kein Gewinn':'Interner Kauf · Brutto '+r.row.netFunding.settlement.grossExact+' EUR · Cashbelastung '+r.row.netFunding.settlement.cashExact+' EUR · Buchtag '+r.row.netFunding.settlement.date+' · Valuta '+r.row.netFunding.settlement.valueDate+' · Differenz '+r.row.netFunding.settlement.differenceExact+' EUR ungeklärt'):[2,3].includes(r.row?.netSettlement?.version)?(r.row.netMember==='cash'?'Gemeinsamer Cashbeleg · '+r.row.netSettlement.cashExact+' EUR · Gruppendifferenz '+r.row.netSettlement.differenceExact+' EUR ungeklärt':r.row.netMember?.startsWith('fill-')?'Ausführung '+(Number(r.row.netMember.slice(-1))+1)+' · '+r.row.quantityExact+' Stück · Kurs '+r.row.unitPriceExact+' EUR · Brutto '+r.row.grossExact+' EUR · kein Einzelcash oder Kostenansatz':'Vollständige '+r.row.netSettlement.version+':1-Gruppe bereits vorhanden'):r.row?.netSettlement?['Order '+r.row.netSettlement.orderReference,'Brutto '+r.row.netSettlement.grossExact+' EUR','Nettocash '+r.row.netSettlement.cashExact+' EUR','ungeklärte Differenz '+r.row.netSettlement.differenceExact+' EUR'].join(' · '):r.row?.notes||'Geprüfte Quellzeile')})),note:c.options.mode==='cash'?'Belegte Beträge wirken auf das EUR-Verrechnungskonto. Die Wertpapierstückzahlen bleiben unverändert.':'Nettocash, Brutto und ungeklärte Differenz getrennt. Gebühren, Steuern und Kosten bleiben unbekannt.'});
 }
 if(!reports.length)throw Error('Keine unterstützte Quelle ausgewählt.');
 const previousJournalIds=new Set(model.journalEntries.map(entry=>entry.id));
 const protectedAssets=new Set(draft.bookings.filter(booking=>booking.netSettlement||
  [KRAKEN_SOURCE,BITPANDA_SOURCE].includes(booking.importSource?.sourceId)).flatMap(booking=>[booking.positionId,booking.targetPositionId]));
 const replayAssets=new Set(draft.positions.filter(position=>position.kind!=='cash'&&!position.wallet?.enabled&&
  !protectedAssets.has(position.id)).map(position=>position.id));
 const affected=new Set();
 for(const entry of draft.journalEntries){
  if(previousJournalIds.has(entry.id))continue;
  for(const posting of entry.postings){
   if(posting.quantityDeltaExact!=null&&replayAssets.has(posting.positionId))affected.add(posting.positionId);
  }
 }
 applyJournalCostReplay(draft,[...affected]);
 return finishSharedPlan(model,draft,{baseline,sourceKey,choiceKey,at,reports,events});
}
function finishSharedPlan(model,draft,{baseline,sourceKey,choiceKey,at,reports,events},authority){
 if(!ledgerQuantityAudit(draft).ok)throw Error('Gemeinsamer Journalabgleich fehlgeschlagen.');
 safeImport(JSON.parse(backup(draft,{includeHistory:true})));
 if(JSON.stringify(model)!==baseline)throw Error('Vorschau hat den Ausgangsstand verändert.');
 const impacts=draft.positions.flatMap(p=>{const old=model.positions.find(o=>o.id===p.id);if(!old)return [];const before=String(old.quantityExact??old.quantity),after=String(p.quantityExact??p.quantity);return before===after?[]:[{id:p.id,name:p.name,symbol:p.symbol||p.currency,before,after,delta:exact(units(after)-units(before))}];});
 events.sort((a,b)=>a.day.localeCompare(b.day)||a.eventId.localeCompare(b.eventId));
 return bindSharedPlan({baseline,sourceKey,choiceKey,at,reports,impacts,events,simulated:draft,draftKey:digest(draft),changed:JSON.stringify(draft)!==baseline},authority);
}
export function confirmSharedImport(model,sources,choices,plan,{confirmed=false,backupConfirmed=false}={}){
 const {issued,details,authority}=sharedPreviews.get(plan)??{};
 if(!issued||Object.keys(issued).length!==Object.keys(plan).length||
    Object.keys(issued).some(key=>plan[key]!==issued[key])||reviewKey(issued)!==details)
  throw Error('Gemeinsamer Entwurf geändert. Kaufbelege und Endbestand erneut prüfen.');
 if(!confirmed||!backupConfirmed||issued.baseline!==JSON.stringify(model)||issued.sourceKey!==sharedSourceKey(sources)||issued.choiceKey!==digest(choices))throw Error('Gemeinsame Vorschau, Backup und Zustimmung erneut bestätigen.');
 if(Boolean(fundedSpotInputs(sources))!==(authority===fundedSpot))throw Error('Ursprüngliche gemeinsame Journalprüfung erforderlich.');
 const draft=structuredClone(issued.simulated);
 if(!issued.changed||digest(draft)!==issued.draftKey)throw Error('Gemeinsamer Entwurf geändert oder keine neuen Wirkungen. Erneut prüfen.');
 if(issued.initialDeposits||Object.hasOwn(choices,'closing'))checkDepositReceipt(draft,choices);
 safeImport(JSON.parse(backup(draft,{includeHistory:true})));
 if(!ledgerQuantityAudit(draft).ok)throw Error('Gemeinsamer Journalabgleich fehlgeschlagen.');
 return draft;
}

const genericCurrencyHeader=document=>document.headers.find(header=>
 ['currency','währung','waehrung','betrag währung','amount currency'].includes(csvHeaderKey(header)));

function automaticGeneric(model, files) {
 const {parsed}=prepareCSVBatch(files,{analyzed:true}),mapping=inferMapping(parsed.headers);
 const target=cashCSVTarget(model,parsed,mapping);
 const currencyHeader=genericCurrencyHeader(parsed);
 let draft=structuredClone(model);
 if(target?.accountIds.length>1)throw Error('Das Zielkonto ist mehrdeutig. Bitte den Auszug einem Konto zuordnen.');
 if(target?.canCreate){
  if(currencyHeader&&parsed.rows.some(row=>upper(row[currencyHeader])!=='EUR'))
   throw Error('Die Betragswährung erfordert ein dazu passendes belegtes Konto.');
  const providerId='csv-p-'+digest('generic'),key=digest(['generic-cash',target.name.toLowerCase()]),accountId='csv-a-'+key;
  if(!draft.providers.some(p=>p.id===providerId))draft.providers.push(createProvider({id:providerId,name:'CSV-Import',type:'bank'}));
  const account=createAccount({id:accountId,providerId,name:target.name,type:'checking',currency:'EUR'},draft);
  draft.accounts.push(account);
  draft.positions.push(createPosition({id:'csv-pos-'+key,providerId,accountId,name:target.name,symbol:target.name,kind:'cash',currency:'EUR',price:1},draft));
 }
 let preview=previewCSV(draft,parsed,mapping,{allowedAccountId:target?.accountIds[0]});
 if(preview.issues.length&&preview.issues.every(i=>/^Anlage nicht eindeutig erkannt/.test(i.message))&&!target){
  if(files.some(file=>importSourceRows(file).some(row=>row.asset.kind!=='cash'&&!csvAssetIdentity(row.asset))))
   throw Error('Eine neue Anlage braucht eine eindeutige ISIN, Börsenidentität oder Produktzuordnung.');
  const identity=draftSharedImportIdentity(model,files);
  if(identity.decisions.length)throw Error('Kontozuordnung ist mehrdeutig.');
  if(!identity.proposed.positions.length)throw Error(preview.issues[0].message);
  for(const field of ['providers','accounts','positions'])draft[field].push(...identity.proposed[field]);
  const positionOverrides={};
  let offset=2;
  for(const [index,file] of files.entries()){
   const positions=new Map(identity.rows.filter(row=>row.fileIndex===index&&row.positionId).map(row=>[row.line,row.positionId]));
   for(const line of file.document.lines){
    if(positions.has(line))positionOverrides[offset]=positions.get(line);
    offset++;
   }
  }
  preview=previewCSV(draft,parsed,mapping,{positionOverrides});
  if(preview.ready&&!preview.issues.length){
   preview.simulated.version=6;
   preview.simulated.csvSourceState=identity.sourceState;
  }
 }
 if(preview.issues.length)throw Error([...new Set(preview.issues.map(i=>i.message))].slice(0,4).join(' '));
 if(currencyHeader&&preview.rows.some(item=>item.row&&
  preview.simulated.positions.find(p=>p.id===item.row.positionId)?.currency!==upper(parsed.rows[item.line-2][currencyHeader])))
  throw Error('Betragswährung und Währung der Zielposition stimmen nicht überein.');
 return {draft:preview.ready?preview.simulated:model,duplicates:preview.duplicates,
  excluded:preview.rows.map(row=>openingOverlapText[row.status]).filter(Boolean)};
}

// A balance anchor diagnoses a gap. It cannot supply a missing journal leg.
// Scope the warning to an assigned fiat stream already owned by this import.
function krakenCashReview(model,groups){
 const owned=new Set();
 for(const b of model.bookings)if(b.importSource?.sourceId===KRAKEN_SOURCE){
  owned.add(b.positionId);owned.add(b.targetPositionId);owned.add(b.cashPositionId);
 }
 const cash=new Map(model.positions.filter(p=>owned.has(p.id)&&p.kind==='cash'&&
  p.managementSource==='transactions'&&!p.wallet?.enabled).map(p=>[p.id,p]));
 const gaps=new Map(),openings=journalOpeningIndex(model);
 for(const group of groups){
  if(['ready','existing','documented','opening-included'].includes(group.status))continue;
  const day=group.time?.slice(0,10);
  for(const row of group.members){
   const p=cash.get(row.positionId);
   if(!p||row.subclass!=='fiat'||p.currency!==krakenAssetCode(row.asset)||row.deltaExact==='0')continue;
   const dated=knownDate(day);
   if(dated&&openingOverlap(model,day,[p.id],{openings,time:group.time.replace(' ','T')+'Z'})!=='new')continue;
   const gap=gaps.get(p.id)??{};
   markCashGap(gap,dated?day:'unknown');gaps.set(p.id,gap);
  }
 }
 return [...gaps].map(([id,gap])=>[id,gap.cashOpenFrom]);
}

function automaticKraken(model,files,review){
 const identity=draftSharedImportIdentity(model,files,{accounts:review?.accounts,[fundedSpot]:review?.[fundedSpot]?.positions}), assignments={};
 const sourceRows=files.map(file=>new Map(importSourceRows(file).map(row=>[row.line,row])));
 for(const [index,file] of files.entries()){
  for(const row of identity.rows.filter(row=>row.fileIndex===index&&row.positionId)){
   const stream=sourceRows[index].get(row.line)?.legacyStream;
   if(!stream)continue;
   if(assignments[stream]&&assignments[stream]!==row.positionId)throw Error('Kraken-Wallet und Asset sind unterschiedlichen Zielpositionen zugeordnet.');
   assignments[stream]=row.positionId;
  }
 }
 const base=structuredClone(model);
 for(const field of ['providers','accounts','positions'])base[field].push(...identity.proposed[field]);
 const inputs=files.map(file=>file.document);
 const storedLinks=new Map(model.csvSourceState?.links.map(link=>[link.key,link]));
 const conflicts=new Map();
 for(const row of identity.rows){
  if(row.status!=='source-conflict')continue;
  const prior=storedLinks.get(row.key),source=sourceRows[row.fileIndex].get(row.line);
  if(!prior||!source?.legacyKey||JSON.parse(prior.payload)[3]?.[0]===source.group)continue;
  const id=source.legacyKey[1];
  if(!conflicts.has(id))conflicts.set(id,{file:row.fileIndex,line:row.line});
 }
 const selectedGroups=review?.held.size?prepareKrakenSourcePlan(inputs,{nativeAccounting:true}).groups
  .filter(g=>!review.held.has(JSON.stringify([KRAKEN_SOURCE,g.id]))).map(g=>g.id):null;
 const plan=previewKrakenImport(base,inputs,assignments,{nativeAccounting:true,externalReferences:review?.[fundedSpot]?.kraken,
  selectedGroups,sourceReview:Boolean(review),existingPositions:new Set(model.positions.map(p=>p.id)),sourceConflicts:new Set(conflicts.keys())});
 if(zeroFeeKrakenBuy(files,inputs)&&checkedKrakenBuy(base,plan)&&
    identity.rows.filter(r=>r.status==='new'&&r.nativeId).length!==2)
  throw Error('Kraken: Beide Ledger-IDs müssen als neue, eindeutige Belege vorliegen.');
 const applied=plan.groups.filter(g=>g.status==='ready');
 if(!review&&!applied.length&&plan.issues.length)throw Error([...new Set(plan.issues.map(i=>i.message))].slice(0,4).join(' '));
 const bookingGroups=review?krakenGroupReview(plan,assignments):[];
 const sourceGroups=bookingGroups.map(g=>({provider:'Kraken',status:
  ['ready','existing'].includes(g.status)?g.status:['documented','opening-included'].includes(g.status)?'info':'open'}));
 if(review){
  const old=new Set(model.bookings.map(b=>b.id));
  verifyActions(applied,KRAKEN_SOURCE,plan.simulated.bookings.filter(b=>!old.has(b.id)));
 }
 const byGroup=new Map(bookingGroups.map(group=>[group.id,group]));
 const locations=new Map(plan.source.groups.map(g=>[g.id,conflicts.get(g.id)??
  (g.rows.find(r=>r.issues.includes(KRAKEN_LEDGER_CONFLICT))??g.rows[0]).occurrences[0]]));
 const findings=importGroupFindings(plan).map(issue=>{
  const group=byGroup.get(issue.id);
  if(!group&&issue.reason!==KRAKEN_LEDGER_CONFLICT)return issue;
  const {file,line}=locations.get(issue.id);
  return {...issue,fileIndex:file,line,reason:group?.primary?.reason??
   (group?.dependentOn.length?'Folgebefund: Saldenpfad durch eine offene Gruppe im verbundenen Quellbereich gesperrt.':issue.reason)};
 });
 const excluded=review?[]:findings.map(issue=>issue.reason);
 if(!applied.length)return {draft:model,duplicates:plan.duplicates,repeated:plan.source.repeated,excluded,findings,bookingGroups,sourceGroups,decisions:identity.decisions};
 const draft=plan.simulated, affected=new Set(applied.flatMap(g=>g.actions.flatMap(a=>[a.positionId,a.targetPositionId,a.cashPositionId])));
 const usedAccounts=new Set(draft.positions.filter(p=>affected.has(p.id)).map(p=>p.accountId));
 const usedProviders=new Set(draft.accounts.filter(a=>usedAccounts.has(a.id)).map(a=>a.providerId));
 const keep=(field,used)=>{const proposed=new Set(identity.proposed[field].map(x=>x.id));draft[field]=draft[field].filter(x=>!proposed.has(x.id)||used.has(x.id));};
 keep('positions',affected);keep('accounts',usedAccounts);keep('providers',usedProviders);
 const retainedPositions=new Set(draft.positions.map(p=>p.id));
 draft.openingPositions=draft.openingPositions.filter(o=>retainedPositions.has(o.positionId));
 const persisted=model.csvSourceState??{version:1,bindings:[],links:[]}, stored=new Set(persisted.links.map(link=>link.key));
 const appliedGroups=new Set(applied.map(g=>g.id)), addedByGroup=new Map();
 const mixedJournals=new Set(draft.journalEntries.filter(entry=>entry.krakenMixedAllocation).map(entry=>entry.id));
 for(const booking of draft.bookings)if(appliedGroups.has(booking.importSource?.fileId)){
  addedByGroup.set(JSON.stringify([booking.importSource.fileId,booking.positionId]),booking.id);
  if(mixedJournals.has(booking.journalEntryId)||booking.reconciliationStatus===KRAKEN_FIAT_EXCHANGE)
   addedByGroup.set(JSON.stringify([booking.importSource.fileId,booking.targetPositionId]),booking.id);
 }
 const linked=new Map();
 for(const row of identity.rows){
  if(row.status!=='new')continue;
  const source=sourceRows[row.fileIndex].get(row.line);
  const bookingId=addedByGroup.get(JSON.stringify([source?.legacyKey?.[1],row.positionId]));
  if(bookingId)linked.set(row.key,bookingId);
 }
 const positionIds=new Set(draft.positions.map(p=>p.id)),accountIds=new Set(draft.accounts.map(a=>a.id));
 draft.version=6;
 draft.csvSourceState={...persisted,version:1,
  bindings:identity.sourceState.bindings.filter(b=>accountIds.has(b.accountId)&&(!b.positionId||positionIds.has(b.positionId))),
  links:identity.sourceState.links.filter(link=>stored.has(link.key)||linked.has(link.key)).map(link=>
   linked.has(link.key)?{...link,bookingId:linked.get(link.key)}:link)};
 return {draft,duplicates:plan.duplicates,repeated:plan.source.repeated,excluded,findings,bookingGroups,sourceGroups,decisions:identity.decisions};
}

function importGroupFindings(plan){
 return plan.groups.flatMap(group=>{
  const reason=group.message??openingOverlapText[group.status];
  return reason?[{id:group.id,reason,...(group.fiatCredit?{fiatCredit:group.fiatCredit,line:group.fiatCredit.line,fileIndex:group.fileIndex}:{}),...(group.status==='ignored'?{ignored:true,line:group.line,fileIndex:group.fileIndex}:{})}]:[];
 });
}

function automaticFlatex(model,files,review){
 const outcome=(preview,excluded=[])=>({
  draft:preview.ready||preview.evidenceUpdates?preview.simulated:model,
  duplicates:preview.duplicates,evidenceUpdates:preview.evidenceUpdates??0,
  excluded:[...excluded,...preview.rows.map(row=>openingOverlapText[row.status]).filter(Boolean)],
 });
 const supplied=files.map(file=>file.document);
 if(usesFlatexJournalImport(supplied)){
  const identity=draftSharedImportIdentity(model,files,{accounts:review?.accounts});
  if(!review&&identity.decisions.length)throw Error('Flatex-Depot oder Verrechnungskonto ist mehrdeutig.');
  return {...previewFlatexJournalImport(model,supplied,identity,{partial:Boolean(review),transferChoices:review?.transfers,statement:review?.flatexStatement}),decisions:identity.decisions};
 }
 for(const document of supplied)for(const row of document.rows){
  const reason=flatexMixedActionReason(row);
  if(reason)throw Error(reason);
 }
 const documents=withRetainedFlatexDepot(model,files.map(file=>file.document));
 const known=knownFlatexFollowup(model,documents);
 if(known)return outcome(known.preview);
 const identities=inspectNativeFlatexSourceIdentities(documents);
 if(identities.rows.some(row=>!row.sourceId))throw Error('Bankseitige Depot- oder Kontokennung fehlt.');
 const identity=draftSharedImportIdentity(model,files,{accounts:review?.accounts}),base=structuredClone(model);
 if(identity.decisions.length){
  if(review)return {draft:model,duplicates:0,decisions:identity.decisions};
  throw Error('Flatex-Depot oder Verrechnungskonto ist mehrdeutig.');
 }
 for(const field of ['providers','accounts','positions'])base[field].push(...identity.proposed[field]);
 const byLine=new Map(identity.rows.map(row=>[JSON.stringify([row.fileIndex,row.line]),row]));
 const chosen=new Map();
 for(const row of identities.rows){
  const accountId=byLine.get(JSON.stringify([row.sourceIndex,row.line]))?.accountId;
  if(!accountId)continue;
  if(chosen.has(row.sourceId)&&chosen.get(row.sourceId)!==accountId)throw Error('Eine Flatex-Quelle ist mehreren Konten zugeordnet.');
  chosen.set(row.sourceId,accountId);
 }
 const assignments=Object.fromEntries([...chosen].map(([key,accountId])=>[key,{accountId}]));
 for(const context of reviewNativeFlatexBindings(base,identities,assignments).contexts){
  if(!context.accountSnapshot)throw Error('Passendes eigenes Flatex-Depot oder Verrechnungskonto ist nicht eindeutig belegt.');
  Object.assign(assignments[context.sourceId],{confirmed:true,accountSnapshot:context.accountSnapshot});
 }
 const custody=documents.every(document=>document.type==='depot');
 if(custody){
  const preview=prepareNativeFlatexPreview(base,documents,assignments,{mode:'append'});
  if(!preview.eligible)throw Error(preview.reason);
  return outcome(preview.preview);
 }
 const {pairs,reviewCount}=inspectFlatexNetPairs(documents);
 const usedAccounts=new Set(Object.values(assignments).map(a=>a.accountId));
 const datedOpenings=new Set(model.openingPositions.filter(o=>o.asOf&&usedAccounts.has(model.positions.find(p=>p.id===o.positionId)?.accountId)).map(o=>o.asOf));
 const openingDate=datedOpenings.size===1?[...datedOpenings][0]:null;
 const options={openingDate,openingConfirmed:Boolean(openingDate)};
 if(documents.every(document=>document.type==='account'))options.mode='cash';
 else{
  if(!pairs.length)throw Error('Keine vollständige Flatex-Gruppe aus Depot, Ausführung und Settlement vorhanden.');
  options.mode='net';options.selectedIds=pairs.map(pair=>pair.id);
 }
 const preview=prepareNativeFlatexPreview(base,documents,assignments,options);
 if(!preview.eligible)throw Error(preview.reason);
 return outcome(preview.preview,reviewCount?['Weitere Flatex-Belege benötigen einen zusammengehörigen Abgleich.']:[]);
}

// Check the original BTC observations before either wallet path discards failed rows.
// A Ledger-only first import must not seed a contradictory mainnet leg for a later Bittr file.
function checkLedgerBitcoinIncoming(model,operations){
 const confirmed=new Set(),failed=new Set();
 for(const row of operations){
  if(row.currency?.toUpperCase()!=='BTC'||row.type!=='IN'||!/^[a-f0-9]{64}$/i.test(row.txid))continue;
  const hash=row.txid.toLowerCase();
  if(row.status==='Failed')failed.add(hash);
  if(row.status!=='Confirmed')continue;
  // Match a native network prefix with its encoding, or an explicitly labelled prefix.
  // An opaque account identifier can share the first letters of an extended key.
  const account=row.accountIdentity;
  if(/^(?:tb1|bcrt1)(?:-|[ac-hj-np-z02-9]{6,87}$)/i.test(account)||
   /^(?:tpub|upub|vpub)(?:-|[1-9A-HJ-NP-Za-km-z]{107}$)/.test(account))
   throw Error('Ledger-BTC-Eingang offen: Testnetz-Kontokennung passt nicht zum Bitcoin-Mainnet.');
  confirmed.add(hash);
 }
 if(!failed.size)return;
 const priorIncoming=model.journalEntries.some(entry=>entry.source==='ledger-live-csv-v1'&&entry.type==='deliver_in'&&
  entry.importTransfer?.network==='bitcoin'&&failed.has(entry.importTransfer.hash));
 if(priorIncoming||[...confirmed].some(hash=>failed.has(hash)))
  throw Error('Ledger-BTC-Eingang offen: widersprüchliche Statusangaben für dieselbe Bitcoin-TXID (Confirmed und Failed).');
}

// Documentary CSV relationships, independent of whether the package can produce a draft.
// Retain native purchase IDs and Ledger scope. No account or chain ownership is inferred.
function bitcoinReadingHints(files){
 const input=combineUnifiedBitcoinDocuments(files.map(file=>file.document));
 const purchases=new Map();
 for(const receipt of input.receipts){
  const group=purchases.get(receipt.txid)??[];
  group.push(receipt);purchases.set(receipt.txid,group);
 }
 const hints=[];
 for(const [txid,receipts] of purchases){
  const incoming=input.operations.filter(row=>row.currency==='BTC'&&row.type==='IN'&&row.txid?.toLowerCase()===txid);
  if(incoming.length!==1)continue;
  const [row]=incoming;
  const dirtyObservation=files.some(file=>file.document.operations?.some(observation=>
   observation.observationId===row.observationId&&observation.issues.length));
  if(dirtyObservation)continue;
  try{checkLedgerBitcoinIncoming({journalEntries:[]},incoming);}catch{continue;}
  if(row.status!=='Confirmed'||row.issues.length||!row.accountIdentity||
   row.amountExact===null||row.feeExact===null||units(row.feeExact)<0n||
   units(row.feeExact)%10n**10n!==0n||units(row.amountExact)%10n**10n!==0n||
   receipts.some(receipt=>receipt.timestamp>row.timestamp))continue;
  const total=receipts.reduce((sum,receipt)=>sum+units(receipt.netBTC),0n);
  if(total!==units(row.amountExact))continue;
  hints.push({txid,ledgerId:row.observationId,ledgerScopeId:row.scopeId,netSats:String(total/10n**10n),
   purchases:receipts.map(receipt=>({id:receipt.id,timestamp:receipt.timestamp,fiatEUR:receipt.fiatEUR,
    serviceFeeEUR:receipt.serviceFeeEUR,grossSats:String(units(receipt.grossBTC)/10n**10n),
    miningFeeSats:String(units(receipt.miningFeeBTC)/10n**10n),netSats:String(units(receipt.netBTC)/10n**10n)}))
    .sort((a,b)=>a.id.localeCompare(b.id))});
 }
 return hints.sort((a,b)=>a.txid.localeCompare(b.txid));
}

// A missing movement leaves the subsequent quantity/FIFO history of its streams open.
// At the same instant, follow every connected leg before retaining any new movement.
function bitpandaReview(source,preview){
 const byId=new Map(source.groups.map(row=>[row.id,row]));
 const batches=new Map(),blockedStreams=new Map(),accepted=[],findings=[];
 const operations={automatic:0,existing:0,openingIncluded:0,neutral:0,open:0,causes:{}};
 const streamsByAsset=new Map();
 const directStreams=row=>[
  ...(isBitpandaAssetCode(row.asset)?[row.streamId,row.earnStreamId].filter(Boolean):[]),
  ...(row.cashStreamId&&isBitpandaAssetCode(row.values.Fiat)?[row.cashStreamId]:[]),
 ];
 const index=(asset,stream)=>{
  if(!isBitpandaAssetCode(asset)||!stream)return;
  const streams=streamsByAsset.get(asset)??new Set();
  streams.add(stream);streamsByAsset.set(asset,streams);
 };
 for(const row of source.groups){
  index(row.asset,row.streamId);
  index(row.values.Fiat,row.cashStreamId);
 }
 for(const group of preview.groups){
  if(group.status==='ignored'){
   accepted.push(group.id);
   findings.push({id:group.id,ignored:true,line:group.line,fileIndex:group.fileIndex,reason:group.message});
   continue;
  }
  const rows=group.memberIds.map(id=>byId.get(id));
  if(['existing','opening-included','neutral'].includes(group.status)){
   accepted.push(...group.memberIds);
   operations[{'existing':'existing','opening-included':'openingIncluded','neutral':'neutral'}[group.status]]++;
   continue;
  }
  const legs=rows.flatMap(row=>[row,...(row.alternatives??[])]);
  const time=Math.min(...legs.map(bitpandaTime));
  const batch=batches.get(time)??[];
  const streams=new Set(legs.flatMap(row=>{
   const feeAsset=row.values['Fee asset'];
   const otherFee=isBitpandaAssetCode(feeAsset)&&row.numbers.Fee!==null&&units(row.numbers.Fee)>0n&&feeAsset!==row.asset;
   return [...directStreams(row),...(otherFee?streamsByAsset.get(feeAsset)??[]:[])];
  }));
  if(['reward-destination-open','deposit-destination-open'].includes(group.code))streams.add(bitpandaEarnStream(rows[0]));
  // A confirmed net inflow needs no prior funds. Its net remains reserved for purchases.
  const creditOnly=Boolean(group.confirmedCredit)||legs.length===1&&rows[0].values['In/Out']==='incoming'&&
   rows[0].numbers.Fee==='0'&&(rows[0].numbers['Tax Fiat']==='0'||
    rows[0].values['Asset class']==='Cryptocurrency'&&rows[0].numbers['Tax Fiat']===null)&&
   ['reward','deposit'].includes(rows[0].kind);
  batch.push({group,streams,row:rows[0],creditOnly});batches.set(time,batch);
 }
 for(const [,batch] of [...batches].sort(([a],[b])=>a-b)){
  const byStream=new Map(),queue=[],reasons=new Map();
  for(const item of batch){
   const prior=[...item.streams].map(stream=>blockedStreams.get(stream)).filter(Boolean);
   if(item.group.message||prior.length&&!item.creditOnly){
    queue.push(item);
    reasons.set(item,{root:prior[0]?.root??item.group.id,prior:prior.length>0});
   }
   for(const stream of item.streams){
    const neighbors=byStream.get(stream)??[];
    neighbors.push(item);byStream.set(stream,neighbors);
   }
  }
  const blocked=new Set(queue),visited=new Set();
  for(const item of queue)for(const stream of item.streams){
   const {root}=reasons.get(item);
   if(visited.has(stream))continue;
   visited.add(stream);
   if(!blockedStreams.has(stream))blockedStreams.set(stream,{root});
   for(const neighbor of byStream.get(stream)){
    if(blocked.has(neighbor)||neighbor.creditOnly)continue;
    reasons.set(neighbor,{root,prior:false});
    blocked.add(neighbor);queue.push(neighbor);
   }
  }
  for(const item of batch){
   const {group,row}=item;
   if(blocked.has(item)){
    const {root,prior}=reasons.get(item);
    const downstream=!group.message||group.code==='balance-uncovered'&&root!==group.id;
    const code=downstream?'upstream-movement':group.code;
    operations.open++;
    operations.causes[code]=(operations.causes[code]??0)+1;
    findings.push({id:group.id,...(group.fiatCredit?{fiatCredit:group.fiatCredit}:{}),...(group.occurrence??row.occurrences[0]),code,
     ...(root!==group.id?{dependsOn:root}:{}),...(prior?{afterBlocked:true}:{}),
     reason:downstream?'Vorheriger oder zeitgleicher Bitpanda-Vorgang im verbundenen Quellbereich ist offen.':group.message});
   }else{
    accepted.push(...group.memberIds);
    if(group.confirmedCredit)operations.confirmedFiatCredit=(operations.confirmedFiatCredit??0)+1;
    else operations.automatic++;
   }
  }
 }
 return {accepted,findings,operations};
}

function automaticPackage(model,kind,files,review){
 if(kind==='generic')return automaticGeneric(model,files);
 if(kind==='kraken'){
  if(files.some(file=>['kraken-trades','kraken-fx'].includes(file.kind)))throw Error('Kraken Trades und Ledger im gemeinsamen Import mit ausdrücklicher Kontozuordnung prüfen.');
  return automaticKraken(model,files,review);
 }
 if(kind==='foliolab'){
  if(files.length!==1)throw Error('Mehrere vollständige FolioLab-Exporte können sich überschneiden.');
  const {draft,bookings}=previewBookingCSV(model,files[0].document);
  return {draft:draft??model,duplicates:draft?0:bookings};
 }
 if(kind==='flatex')return automaticFlatex(model,files,review);
 if(kind==='bitpanda'){
  const inputs=files.map(file=>file.document),source=prepareBitpandaSourcePlan(inputs,model),base=structuredClone(model);
  const oldBindings=new Map(),assignments={},generated=new Set();
  for(const booking of model.bookings){
   if(booking.importSource?.sourceId!==BITPANDA_SOURCE)continue;
   const payload=JSON.parse(booking.importSource.sourcePayload);
   for(const [stream,position] of payload.bindings??[]){
    if(!stream||!position)continue;
    const ids=oldBindings.get(stream)??new Set();ids.add(position);oldBindings.set(stream,ids);
   }
  }
  const providerIds=new Set(model.positions.filter(p=>[...oldBindings.values()].some(ids=>ids.has(p.id))).map(p=>p.providerId));
  if(!providerIds.size)for(const p of model.providers.filter(p=>sourceMatch('bitpanda',p.name)))providerIds.add(p.id);
  if(providerIds.size>1)throw Error('Bitpanda-Konto ist mehrdeutig.');
  const providerId=[...providerIds][0]??'csv-p-'+digest('bitpanda');
  if(!base.providers.some(p=>p.id===providerId))base.providers.push(createProvider({id:providerId,name:'Bitpanda',type:'exchange'}));
  const active=source.groups.filter(row=>!row.ignoreReason&&!row.conflict);
  const assigned=new Set(),retainedPositions=new Map(),assignmentIssues=new Map(),decisions=new Map();
  for(const ids of oldBindings.values())for(const id of ids)retainedPositions.set(id,(retainedPositions.get(id)??0)+1);
  const ambiguousProducts=ambiguousBitpandaSymbols(files);
  const earnStreams=new Set(active.map(row=>row.earnStreamId).filter(Boolean));
  const stakingStreams=new Set(active.filter(row=>row.earnStreamId).map(row=>row.streamId));
  const reservedEarn=new Set([...earnStreams].flatMap(key=>[...(oldBindings.get(key)??[])]));
  const assign=(stream,symbol,kind,row,spot=null)=>{
   if(!stream||assignments[stream])return;
   if(decisions.has(stream)){
    decisions.get(stream).rows.push(...row.occurrences);
    return;
   }
   const retained=oldBindings.get(stream);
   const unresolved=(code,message)=>assignmentIssues.set(stream,{code,message});
   if(retained?.size>1)return unresolved('position-ambiguous','Bitpanda-Quellbereich besitzt mehrere gespeicherte Zielpositionen.');
   const role=kind==='cash'?'Fiatkonto':spot?'Earn':'Spot';
   const accountId='csv-a-'+digest(['bitpanda',providerId,role,kind==='cash'?symbol:null]);
   const generatedId='csv-pos-'+digest(['bitpanda',accountId,stream]);
   const ticker=upper(symbol);
   const related=model.positions.filter(p=>p.providerId===providerId&&p.kind===kind&&
    (kind==='cash'?p.currency===symbol:p.symbol===ticker)&&(!spot||p.accountId!==spot.accountId));
   const known=kind==='crypto'&&row.values['Asset class']==='Cryptocurrency'?registryCoin({symbol}):null;
   // An unlisted manual ID is eligible only for explicit account selection.
   // Guard both directions, including registered but ambiguous tickers such as S.
   const compatibleId=coinId=>coinId===known?.id||(!known&&row.values['Asset class']==='Cryptocurrency'&&
    !registryCoins.some(c=>c.symbol===ticker||c.id===coinId.toLowerCase()));
   const matches=related.filter(p=>bitpandaPositionCompatible(p,symbol,kind)&&!retainedPositions.has(p.id)&&!assigned.has(p.id)&&
    (kind!=='crypto'||!p.coinId||compatibleId(p.coinId))&&
    (spot?assetKey(p)===assetKey(spot):!reservedEarn.has(p.id)&&model.accounts.find(a=>a.id===p.accountId)?.name!=='Earn'));
   const preferred=review?.accounts?.[stream];
   const exact=matches.find(p=>p.id===generatedId&&(!p.coinId||p.coinId===known?.id));
   let id=retained?[...retained][0]:exact?.id;
   if(id&&(!bitpandaPositionCompatible(model.positions.find(p=>p.id===id),symbol,kind)||
    assigned.has(id)||retainedPositions.get(id)>1)){
    return unresolved('position-incompatible','Gespeicherte Bitpanda-Zielposition ist belegt, fehlt oder passt nicht zum EUR-Quellbereich.');
   }
   // Existing bindings can replay. Never infer a second product from the ticker.
   if(!retained&&kind==='crypto'&&!spot&&(ambiguousProducts.has(ticker)||
    related.some(p=>retainedPositions.has(p.id)))){
    return unresolved('position-ambiguous','Mehrere Bitpanda-Quellprodukte teilen dasselbe Kürzel. Eine eindeutige Produktbindung fehlt.');
   }
   if(!id&&(preferred||matches.length>1||matches.length&&(spot||stakingStreams.has(stream)||
    kind==='crypto'&&!registryCoin(matches[0])))){
    const candidates=matches.filter(p=>matches.filter(other=>other.accountId===p.accountId).length===1);
    id=candidates.find(p=>p.accountId===preferred)?.id;
    if(!id){
     if(!review||!candidates.length)return unresolved('position-ambiguous','Bitpanda-Position ist mehrdeutig. Quellprodukt ausdrücklich einer passenden manuellen EUR-Position zuordnen.');
     decisions.set(stream,{key:stream,provider:'bitpanda',role:spot?'earn':kind==='cash'?'fiat':'spot',currency:symbol,
      accounts:candidates.map(p=>model.accounts.find(a=>a.id===p.accountId)),rows:[...row.occurrences]});
     return unresolved('position-decision','Bitpanda-Konto für den Quellbereich eindeutig zuordnen.');
    }
   }
   id??=matches[0]?.id;
   if(!id){
    // A lone unbound Earn account is not a Spot candidate. Ask before using
    // its original manual identity for a newly created Spot counterpart.
    const earn=stakingStreams.has(stream)&&!spot&&related.length===1?related[0]:null;
    const earnAccount=earn&&model.accounts.find(a=>a.id===earn.accountId);
    const compatibleEarn=earnAccount?.name==='Earn'&&(earn.coinId?compatibleId(earn.coinId):earn.name===symbol)&&
     bitpandaPositionCompatible(earn,symbol,kind)&&!retainedPositions.has(earn.id);
    if(compatibleEarn){
     const key=bitpandaEarnStream(row);
     if(review?.accounts?.[key]!==earn.accountId){
      if(!review)return unresolved('position-ambiguous','Bitpanda-Earn-Konto ausdrücklich zuordnen.');
      if(!decisions.has(key))decisions.set(key,{key,provider:'bitpanda',role:'earn',currency:symbol,accounts:[earnAccount],rows:[]});
      decisions.get(key).rows.push(...row.occurrences);
      return unresolved('position-decision','Bitpanda-Earn-Konto ausdrücklich zuordnen.');
     }
    }else if(related.some(p=>!retainedPositions.has(p.id)))return unresolved('position-incompatible',
     'Vorgefundene Bitpanda-Position passt nicht eindeutig zum EUR-Quellbereich.');
    if(base.positions.some(p=>p.id===generatedId))return;
    const type=kind==='cash'?'checking':'exchange';
    if(!base.accounts.some(a=>a.id===accountId))base.accounts.push(createAccount({id:accountId,providerId,name:role,type,
     currency:'EUR'},base));
    id=generatedId;
    const identity={id,providerId,accountId,name:spot?.name??symbol};
    // Earn inherits the actual spot identity, including a manual binding from an old backup.
    const coinId=spot?spot.coinId:compatibleEarn?earn.coinId:known?.id;
    base.positions.push(kind==='cash'&&symbol==='EUR'?createImportedEURCash(identity,base):
     createPosition({...identity,symbol,coinId,kind,currency:'EUR',
      price:kind==='cash'?1:0,managementSource:'transactions'},base));
    generated.add(id);
   }
   assignments[stream]=id;assigned.add(id);
  };
  const assignedPosition=stream=>base.positions.find(p=>p.id===assignments[stream]);
  for(const row of active){
   if(isBitpandaAssetCode(row.asset))assign(row.streamId,row.asset,row.values['Asset class']==='Fiat'?'cash':'crypto',row);
   if(row.values.Fiat==='EUR')assign(row.cashStreamId,row.values.Fiat,'cash',row);
   const spot=row.earnStreamId&&assignedPosition(row.streamId);
   if(spot)assign(row.earnStreamId,row.asset,'crypto',row,spot);
  }
  const feeModes=Object.fromEntries(active.filter(row=>['buy','sell'].includes(row.kind)&&row.numbers.Fee!==null)
   .map(row=>[row.id,'included']));
  const selectedGroups=review?.held.size?source.groups.filter(row=>![row.id,row.swapPartner].some(id=>
   review.held.has(JSON.stringify([BITPANDA_SOURCE,id])))).map(row=>row.id):null;
  // A source product may have both available and staked custody. A ticker,
  // account selection for trades or earlier automated assignment cannot
  // identify the destination of an individual receipt in that case.
  // A conflicting variant cannot authorize an assignment, but its staking
  // leg still rules out assuming a single destination for this product.
  const possibleSplit=new Set(stakingStreams);
  for(const row of source.groups)if(row.conflict){
   for(const leg of [row,...(row.alternatives??[])])if(leg.earnStreamId)possibleSplit.add(leg.streamId);
  }
  const possibleCustodyAccounts=new Map();
  for(const position of model.positions){
   if(position.providerId!==providerId||position.kind!=='crypto')continue;
   const accounts=possibleCustodyAccounts.get(position.symbol)??new Set();
   accounts.add(position.accountId);
   possibleCustodyAccounts.set(position.symbol,accounts);
  }
  const unresolvedCreditDestinations=new Set(active.filter(row=>
   row.values['Asset class']==='Cryptocurrency'&&row.values['In/Out']==='incoming'&&['deposit','reward'].includes(row.kind)&&
   (possibleSplit.has(row.streamId)||oldBindings.has(bitpandaEarnStream(row))||possibleCustodyAccounts.get(row.asset)?.size>1)
  ).map(row=>row.id));
  const options={netConfirmed:true,nativeAccounting:true,externalReferences:review?.[fundedSpot]?.bitpanda,feeModes,assignmentIssues,unresolvedCreditDestinations,
   ...(review?{fiatCredits:review.fiatCredits??{},fiatCreditModel:model}:{})};
  // A first import into entirely new positions cannot consume existing
  // lots. Keep the complete deletion registry and source checks, but replay
  // only the new subledger per row. Always audit the combined history below.
  const isolated=model.journalEntries.length>0&&generated.size>0&&Object.values(assignments).every(id=>generated.has(id))&&
   !model.bookings.some(b=>b.importSource?.sourceId===BITPANDA_SOURCE||b.id.startsWith('uh03bp:'))&&
   !model.journalEntries.some(j=>j.source===BITPANDA_SOURCE||j.id.startsWith('uh03bp:'));
  const scope=isolated?{...base,positions:base.positions.filter(p=>generated.has(p.id)),
   journalEntries:[],bookings:[],externalCashFlows:[],openingPositions:[]}:base;
  let preview=previewBitpandaImport(scope,inputs,assignments,{...options,selectedGroups});
  const examined=preview.groups;
  const {accepted,findings,operations}=review?bitpandaReview(source,preview):{findings:importGroupFindings(preview)};
  if(review&&accepted.length<(selectedGroups??source.groups).length){
   preview=previewBitpandaImport(scope,inputs,assignments,{...options,selectedGroups:accepted});
   if(preview.issues.length)throw Error(preview.issues[0].message);
  }
  if(!review&&preview.issues.length)throw Error([...new Set(preview.issues.map(i=>i.message))].slice(0,4).join(' '));
  // Incoming credits may be independently bookable even when the associated
  // EUR expenditure is held. Keep its journal quantity, never assert a balance.
  const alreadyBooked=new Set(model.bookings.filter(b=>b.importSource?.sourceId===BITPANDA_SOURCE).map(b=>b.importSource.fileId));
  const openIds=new Set(findings.filter(f=>!f.ignored||!alreadyBooked.has(f.id)).map(f=>f.id));
  const affectedCash=new Map();
  if(review)for(const row of source.groups){
   if(!openIds.has(row.id))continue;
   for(const leg of [row,...(row.alternatives??[])]){
    if(leg.values.Fiat!=='EUR'||(!leg.cashStreamId&&leg.values['Asset class']!=='Fiat'))continue;
    const id=assignments[leg.cashStreamId||leg.streamId];
    if(!id||leg.numbers['Amount Fiat']==='0'&&leg.numbers.Fee==='0'&&leg.numbers['Tax Fiat']==='0')continue;
    const t=bitpandaTime(leg);
    const day=Number.isFinite(t)?new Date(t).toISOString().slice(0,10):'unknown';
    const prior=affectedCash.get(id);
    if(!prior||day==='unknown'||prior!=='unknown'&&day<prior)affectedCash.set(id,day);
   }
  }
  const confirmedCredits=preview.groups.flatMap(({confirmedCredit:c})=>c?[{...c,file:files[c.fileIndex].name}]:[]);
  const sourceGroups=[];
  if(review){
   const old=new Set(model.bookings.map(b=>b.id));
   const ready=preview.groups.filter(g=>g.status==='ready');
   verifyActions(ready,BITPANDA_SOURCE,preview.simulated.bookings.filter(b=>!old.has(b.id)));
   const statuses=new Map(preview.groups.map(g=>[g.id,g.status]));
   const members=new Set();
   for(const group of examined){
    for(const id of group.memberIds??[group.id])members.add(id);
    const status=statuses.get(group.id);
    sourceGroups.push({provider:'Bitpanda',status:['ready','existing'].includes(status)?status:
     ['neutral','ignored','opening-included'].includes(status)?'info':'open'});
   }
   for(const row of source.groups)if(!members.has(row.id)){
    if(![row.id,row.swapPartner].some(id=>review.held.has(JSON.stringify([BITPANDA_SOURCE,id]))))
     throw new CSVPlanError('Bitpanda · Quellvorgang fehlt im Buchungsplan.');
    sourceGroups.push({provider:'Bitpanda',status:'open'});
   }
  }
  const outcome={confirmedCredits,sourceGroups,...(affectedCash.size?{cashReview:[...affectedCash]}:{}),evidenceUpdates:preview.evidenceUpdates,duplicates:preview.duplicates,repeated:source.repeated,findings:findings.filter(f=>f.code!=='position-decision'),operations,
   decisions:[...decisions.values()]};
  if(!preview.ready&&!preview.evidenceUpdates)return {draft:model,...outcome,
   excluded:review?[]:preview.groups.map(group=>openingOverlapText[group.status]).filter(Boolean)};
  const draft=preview.simulated;
  for(const p of draft.positions){
   const day=affectedCash.get(p.id);
   if(!day||p.kind!=='cash'||p.currency!=='EUR'||p.managementSource!=='transactions')continue;
   // A later partial export is not proof that an earlier gap was closed.
   markCashGap(p,day);
  }
  const used=new Set(draft.journalEntries.flatMap(j=>j.postings.map(p=>p.positionId)));
  if(isolated){
   let sequence=nextJournalSequence(base);
   for(const entry of draft.journalEntries){
    if(!Number.isSafeInteger(sequence))throw Error('Journalreihenfolge überschreitet das Prüflimit.');
    entry.sequence=sequence++;
   }
   for(const booking of draft.bookings)booking.importSource.ownedSnapshot=bookingOwnership(draft,booking);
   draft.positions.unshift(...base.positions.filter(p=>!generated.has(p.id)));
   draft.openingPositions.unshift(...base.openingPositions);
   draft.journalEntries.unshift(...base.journalEntries);
   draft.bookings.push(...base.bookings);
   draft.externalCashFlows.unshift(...base.externalCashFlows);
   applyJournalCostReplay(draft,[...generated]);
  }
  draft.positions=draft.positions.filter(p=>!generated.has(p.id)||used.has(p.id));
  const ids=new Set(draft.positions.map(p=>p.accountId));
  draft.accounts=draft.accounts.filter(a=>model.accounts.some(old=>old.id===a.id)||ids.has(a.id));
  draft.openingPositions=draft.openingPositions.filter(o=>!generated.has(o.positionId)||used.has(o.positionId));
  return {draft,...outcome};
 }
 if(kind==='bitcoin'){
  const wallets=model.positions.filter(p=>p.wallet?.enabled&&['btc','btc-hd'].includes(p.wallet.chain));
  const input=combineUnifiedBitcoinDocuments(files.map(file=>file.document));
  checkLedgerBitcoinIncoming(model,input.operations);
  if(wallets.length===1&&wallets[0].wallet.enabled&&
   (input.receipts.length||input.operations.some(row=>row.type==='IN'&&row.currency==='BTC'))){
   const preview=previewUnifiedBitcoin(model,input,wallets[0].id);
   if(preview.blocked)throw Error('Wallet-Gegenbeleg und Finanzierung prüfen. '+preview.groups.find(g=>g.status==='blocked').reason);
   if(preview.newCount||preview.excluded||!preview.groups.length)
    throw Error('Wallet-Gegenbeleg und Finanzierung müssen gemeinsam belegt werden. Bittr-/Ledger-Prüfung öffnen.');
   const duplicates=preview.groups.filter(group=>group.status==='existing').length;
   if(!review)return {draft:model,duplicates};
   if(duplicates!==preview.groups.length)throw Error('Ein Bittr-Kauf wurde zurückgenommen und bleibt für den Wiederimport gesperrt.');
   // The existing purchase already explains the funding. Add only the verified observation.
   const draft=confirmUnifiedBitcoin(model,input,wallets[0].id,{baseline:preview.baseline,confirmed:true,externalFunding:true});
   const known=new Set(model.purchaseEvidence?.bitcoinLedger?.map(row=>row.id));
   const evidenceUpdates=preview.observations.filter(row=>!known.has(row.id)).length;
   return {draft,duplicates,evidenceUpdates};
  }
  const repeated=input.duplicateReceipts+files.reduce((n,file)=>n+(file.document.operations?.length??0),0)-input.operations.length;
  const ledgerObservations=files.flatMap(file=>file.document.operations??[]);
  return {...previewNativeWalletImport(model,input,{held:review?.held,partial:Boolean(review),ledgerObservations}),repeated};
 }
 throw Error('Dieses Dateiformat benötigt eine ausdrückliche Zuordnung.');
}

// Only the first selection in an empty portfolio can stage native providers
// independently. Existing bindings, evidence, openings and historical lots
// must always be consulted together. Keep this cache local to one preflight.
function selectionPlanner(model,packages,review){
 const separate=review&&packages.size>1&&!model.csvSourceState&&!model.purchaseEvidence&&
  ['providers','accounts','positions','bookings','journalEntries','openingPositions','externalCashFlows','snapshots']
   .every(key=>model[key]?.length===0)&&
  [...packages.keys()].every(kind=>['bitcoin','bitpanda','flatex','kraken'].includes(kind))&&
  !Object.keys(review.accounts??{}).length&&!Object.keys(review.fiatCredits??{}).length;
 const cache=new Map();
 return (draft,kind,files,options)=>{
  if(!separate)return automaticPackage(draft,kind,files,options);
  const sources={bitcoin:['ledger-live-csv-v1','bittr-csv-v1'],bitpanda:[BITPANDA_SOURCE],kraken:[KRAKEN_SOURCE],flatex:[]};
  const held=new Set([...options.held].filter(key=>sources[kind].includes(JSON.parse(key)[0])));
  let saved=cache.get(kind);
  // During proposal resolution holds only grow. A changed provider must
  // rerun its entire dependency chain including the exact balance checks.
  if(!saved||saved.size!==held.size){
   saved={size:held.size,result:automaticPackage(model,kind,files,{...options,held})};
   cache.set(kind,saved);
  }
  const result=saved.result;
  if(draft===model)return result;
  if(result.draft===model)return {...result,draft};
  const joined=appendIndependentPackage(draft,result.draft);
  return joined?{...result,draft:joined}:automaticPackage(draft,kind,files,options);
 };
}

function appendIndependentPackage(base,addition){
 const fields=['providers','accounts','positions','journalEntries','openingPositions','externalCashFlows','bookings'];
 const overlaps=(left,right,key)=>{
  const ids=new Set(left.map(item=>item[key]));
  return right.some(item=>ids.has(item[key]));
 };
 for(const key of fields)if(overlaps(base[key],addition[key],key==='openingPositions'?'positionId':'id'))return null;
 const a=base.csvSourceState,b=addition.csvSourceState;
 if(b&&Object.keys(b).some(k=>!['version','links','bindings','bitpandaIgnored'].includes(k)))return null;
 if(a?.bitpandaIgnored&&b?.bitpandaIgnored)return null;
 if(a&&b&&['bindings','links'].some(key=>overlaps(a[key],b[key],'key')))return null;
 if(!addition.bookings.every(booking=>sourceUnmodified(addition,booking)))return null;
 // Sequence belongs to the combined journal. Never rewrite a saved
 // snapshot or mutate the cached provider on a subsequent pass.
 const part=structuredClone(addition);
 let sequence=nextJournalSequence(base);
 for(const entry of part.journalEntries){
  if(!Number.isSafeInteger(sequence))throw Error('Journalreihenfolge überschreitet das Prüflimit.');
  entry.sequence=sequence++;
 }
 for(const booking of part.bookings)booking.importSource.ownedSnapshot=bookingOwnership(part,booking);
 const draft={...base,version:Math.max(base.version,part.version)};
 for(const key of fields)draft[key]=key==='bookings'?[...part[key],...base[key]]:[...base[key],...part[key]];
 if(b)draft.csvSourceState={...a,...b,version:1,bindings:[...(a?.bindings??[]),...b.bindings],links:[...(a?.links??[]),...b.links]};
 applyJournalCostReplay(draft,part.positions.map(p=>p.id));
 return draft;
}

/** One dry run per coherent package. A blocked package contributes no state. */
export function planBookingFileSelection(model,documents,review){
 const held=new Set(review?.held);
 if(review)review={...review,held};
 const packages=new Map();
 for(const file of [...documents].sort((a,b)=>a.name.localeCompare(b.name))){
  const kind=packageKind(file.kind);
  const key=kind==='generic'&&!file.failed?JSON.stringify([kind,[...file.document.headers].sort()]):kind;
  if(!packages.has(key))packages.set(key,{kind,files:[]});
  packages.get(key).files.push(file);
 }
 const runPackage=selectionPlanner(model,packages,review);
 const plan=resolveSelection(model,packages,review,runPackage);
 if(review){
  assertCSVPlan(model,plan);
  const report=plan.reports.find(r=>r.provider===CSV_PROFILE_NAMES.kraken&&r.audit);
  if(report&&plan.bookingGroups.length){
   const gaps=krakenCashReview(plan.draft,plan.bookingGroups);
   if(gaps.length){
    report.cashReview=gaps;
    // Read-only repeats show the finding without turning it into a write.
    if(plan.count||plan.evidenceUpdates){
     const byId=new Map(gaps);
     plan.draft={...plan.draft,positions:plan.draft.positions.map(p=>{
      if(!byId.has(p.id))return p;
      const next={...p};markCashGap(next,byId.get(p.id));return next;
     })};
    }
   }
  }
 }
 return plan;
}

function resolveSelection(model,packages,review,runPackage){
 const reports=[],findings=[],decisions=[],bookingGroups=[],deferred=[];
 const held=review?.held;
 let draft=model;
 const ordered=[...packages.values()].sort((a,b)=>Number(b.kind==='foliolab')-Number(a.kind==='foliolab')||a.kind.localeCompare(b.kind));
 for(const {kind,files} of ordered){
  const reason=file=>{
   if(review&&['kraken-trades','kraken-fx'].includes(file.kind))return 'Bitte für Kraken den Hauptbuch-Export auswählen.';
   if(review&&file.kind==='foliolab')return 'FolioLab-Buchungs-CSV unter Mehr → Daten → Daten übernehmen öffnen.';
   if(review&&['generic','unknown'].includes(file.kind))return 'Dateiformat nicht unterstützt. Bitte den Originalexport des Anbieters auswählen.';
   if(file.failed)return file.findings[0]?.message??'Datei ist beschädigt.';
   if(review&&!['bittr','ledger','kraken','bitpanda','flatex'].includes(file.kind))
    return 'Dieses CSV-Format gehört nicht zu den sechs Originalprofilen. Bitte den Originalexport des Anbieters auswählen.';
   const finding=file.findings?.find(f=>/Betragswährung/.test(f.message));
   if(finding&&file.kind!=='kraken')return finding.message;
   const currency=file.kind==='generic'&&genericCurrencyHeader(file.document);
   if(currency&&file.document.rows.some(row=>!(/^[A-Z]{3}$/.test(upper(row[currency])))))return 'Betragswährung nicht bestimmbar.';
   return '';
  };
  const failures=new Map(files.map(file=>[file,reason(file)]));
  const valid=files.filter(file=>!failures.get(file));
  const blocked=files.filter(file=>!valid.includes(file));
  const report={provider:kind==='bitcoin'?'Bittr / Ledger Live':CSV_PROFILE_NAMES[kind]??'CSV',files:valid.map(file=>file.name)};
  for(const file of blocked){
   reports.push({...report,files:[file.name],blocked:failures.get(file)});
   findings.push({files:[file.name],reason:failures.get(file)});
  }
  if(!valid.length)continue;
  if(kind==='bitcoin'&&!blocked.length){
   const hints=bitcoinReadingHints(valid);
   if(hints.length)report.bitcoinReadingHints=hints;
  }
  try{
   if(!review&&blocked.length&&kind!=='generic')throw Error('Die zusammengehörige Gruppe enthält einen nicht lesbaren oder nicht eindeutig bewerteten Beleg.');
   const result=runPackage(draft,kind,valid,review);
   const {draft:next,duplicates,evidenceUpdates=0,excluded}=result;
   if(review){
    decisions.push(...(result.decisions??[]).map(decision=>({...decision,files:[...new Set(decision.rows.map(({fileIndex})=>valid[fileIndex].name))]})));
    findings.push(...(result.findings??[]).map(({fileIndex,...issue})=>({...issue,files:fileIndex===undefined?report.files:[valid[fileIndex].name]})));
    findings.push(...(excluded??[]).map(reason=>({files:report.files,reason})));
   }
   const ids=new Set(draft.bookings.map(b=>b.id)),positions=new Set(draft.positions.map(p=>p.id));
   const added=next.bookings.filter(b=>!ids.has(b.id));
   const sourceDays=valid.flatMap(file=>importSourceRows(file).map(row=>row.day)).filter(knownDate);
   const days=[...(sourceDays.length?sourceDays:added.map(b=>b.date))].sort();
   const accountIds=new Set(added.map(b=>b.accountId));
   const accounts=next.accounts.filter(a=>accountIds.has(a.id)).map(a=>a.name);
   if(next!==draft)safeImport(JSON.parse(backup(next,{includeHistory:true})));
   deferred.push(...(result.deferred??[]));
   bookingGroups.push(...(result.bookingGroups??[]).map(group=>({...group,provider:'Kraken',members:group.members.map(member=>({...member,
    occurrences:member.occurrences.map(({file,line})=>({file:valid[file].name,line}))}))})));
   const audit=review?packageAudit(draft,next,result.sourceGroups??[]):null;
   reports.push({...report,...(audit?{audit}:{}),bookings:added.length,positions:next.positions.filter(p=>!positions.has(p.id)).length,
    duplicates,...(result.repeated?{repeated:result.repeated}:{}),accounts,from:days[0],to:days.at(-1),excluded,...(evidenceUpdates?{evidenceUpdates}:{}),...(result.operations?{operations:result.operations}:{}),
    ...(result.statementOffer?{statementOffer:result.statementOffer}:{}),...(result.inventoryGaps?.length?{inventoryGaps:result.inventoryGaps}:{}),
    ...(result.cashReview?{cashReview:result.cashReview}:{}),...(result.confirmedCredits?.length?{confirmedCredits:result.confirmedCredits}:{})});
   draft=next;
  }catch(error){
   if(error instanceof CSVPlanError||kind==='flatex'&&review?.flatexStatement)throw error;
   reports.push({...report,blocked:error.message});
   findings.push({files:report.files,reason:error.message});
  }
 }
 const priorIds=new Set(model.journalEntries.map(entry=>entry.id));
 const linkSources=new Set();
 if(review&&packages.get('bitcoin')?.files.some(f=>f.kind==='ledger'&&!f.failed)){
  if(packages.has('kraken'))linkSources.add(KRAKEN_SOURCE);
  if(packages.has('bitpanda'))linkSources.add(BITPANDA_SOURCE);
 }
 const matches=matchImportedTransfers(draft,{deferred,linkSources,
  newJournalIds:new Set(draft.journalEntries.filter(entry=>!priorIds.has(entry.id)).map(entry=>entry.id)),choices:review?.transfers});
 const priorBookings=new Set(model.bookings.map(b=>b.id));
 const sourceGroup=b=>JSON.stringify([b.importSource.sourceId,b.importSource.fileId]);
 const transfers=review?matches.proposals.filter(proposal=>proposal.independent||[...proposal.outgoingIds,...proposal.incomingIds]
  .some(id=>!priorBookings.has(id))):matches.proposals;
 if(review&&(transfers.length||matches.heldIds.length)){
  const pending=new Set([...matches.heldIds,...transfers.filter(p=>!p.independent).flatMap(proposal=>[...proposal.outgoingIds,...proposal.incomingIds])]);
  // An exchange receipt without a matching hash cannot establish a
  // transfer. It also cannot cancel a covered, confirmed wallet debit.
  // Keep the candidate selectable while holding the unproved exchange side.
  const entries=new Map(draft.journalEntries.map(e=>[e.id,e]));
  for(const proposal of transfers){
   if(proposal.outgoingIds.length!==1||!proposal.incomingIds.every(id=>!priorBookings.has(id)))continue;
   const [id]=proposal.outgoingIds;
   const debit=draft.bookings.find(b=>b.id===id);
   const entry=entries.get(debit?.journalEntryId);
   const leg=entry?.importTransfer;
   if(entry?.source!=='ledger-live-csv-v1'||entry.type!=='deliver_out'||!/^[a-f0-9]{64}$/.test(leg?.hash)||
      !sourceUnmodified(draft,debit))continue;
   const btc=leg.network==='bitcoin'&&leg.asset==='BTC'&&units(debit.quantityExact)%10n**10n===0n;
   const token=leg.network==='ethereum'&&leg.asset==='LINK'&&draft.bookings.some(b=>
    b.type==='fee'&&b.accountId===debit.accountId&&b.importSource?.sourceId===entry.source&&
    sourceGroup(b)===sourceGroup(debit)&&draft.positions.some(p=>p.id===b.positionId&&p.symbol==='ETH')&&
    sourceUnmodified(draft,b));
   if(!btc&&!token)continue;
   if(proposal.incomingIds.every(key=>{
    const candidate=draft.bookings.find(b=>b.id===key);
    const target=entries.get(candidate?.journalEntryId);
    return target?.type==='deliver_in'&&target.source!==entry.source&&target.importTransfer?.hash===null;
   })){
    pending.delete(id);
    proposal.reason+=' '+leg.asset+'-Abgang und Gebühr sind im Wallet berücksichtigt. Die Börsenzuordnung bleibt offen.';
   }
  }
  const before=held.size;
  for(const booking of draft.bookings){
   if(pending.has(booking.id)&&!priorBookings.has(booking.id))held.add(sourceGroup(booking));
  }
  if(held.size>before){
   const rest=resolveSelection(model,packages,review,runPackage);
   const bookings=draft.bookings.filter(booking=>pending.has(booking.id));
   for(const booking of bookings)if(matches.heldIds.includes(booking.id)){
    const provider=booking.importSource.sourceId===KRAKEN_SOURCE?'kraken':'bitpanda';
    rest.findings.push({id:booking.importSource.fileId,files:packages.get(provider).files.map(file=>file.name),
     reason:'Transfer-Gegenbeleg im Ledger-Verlauf offen. Zuerst Reihenfolge und Bestand der Wallet prüfen.'});
   }
   return {...rest,transferProposals:[...transfers.filter(p=>!p.independent),...rest.transferProposals],
    transferBookings:[...bookings,...(rest.transferBookings??[])],transferAccounts:[...draft.accounts,...(rest.transferAccounts??[])]};
  }
 }
 draft=matches.draft;
 if(matches.linked||matches.proposals.length)reports.push({provider:'Interne Transfers',files:[],linked:matches.linked,
  excluded:matches.proposals.map(proposal=>proposal.reason)});
 if(!ledgerQuantityAudit(draft).ok)throw Error('Gemeinsamer Journalabgleich fehlgeschlagen.');
 return {draft,reports,findings,decisions,bookingGroups,transferProposals:transfers,linkedTransfers:matches.linked,count:reports.reduce((count,r)=>count+(r.bookings??0),0),
  evidenceUpdates:reports.reduce((count,r)=>count+(r.evidenceUpdates??0),0),baseline:JSON.stringify(model)};
}
